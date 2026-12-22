import { Hono } from 'hono';
import { SYSTEM_PROMPT } from './ai-prompt.js';
import { TOOL_DEFS, runTool } from './ai-tools.js';
import { parseArgs, sanitizeHistory, createRateLimiter, redact, normalizeArabic } from './ai-crypto.js';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_MODEL = 'qwen/qwen3.8-27b';
const BUSY = 'المساعد مشغول حالياً. حاول بعد قليل.';
const MAX_ROUNDS = 3;
const allow = createRateLimiter();

function modelParams(env) {
  const model = env.GROQ_MODEL || DEFAULT_MODEL;
  const max = Number.parseInt(env.GROQ_MAX_TOKENS, 10) || 1500;
  if (model.startsWith('openai/gpt-oss')) {
    // رموز التفكير تُحسب ضمن الحد، لذا نرفعه ولا نستلم نص التفكير
    return { model, max_completion_tokens: Math.max(max, 4000), reasoning_effort: 'low', include_reasoning: false };
  }
  if (model.startsWith('qwen/qwen3')) return { model, max_completion_tokens: max, reasoning_effort: 'none' };
  return { model, max_completion_tokens: max };
}

async function callGroq(env, messages, toolChoice, deadline) {
  const left = deadline - Date.now();
  if (left <= 0) throw new Error('deadline');
  const res = await fetch(GROQ_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.GROQ_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...modelParams(env), messages, tools: TOOL_DEFS, tool_choice: toolChoice, temperature: 0.3 }),
    signal: AbortSignal.timeout(left),
  });
  if (!res.ok) throw new Error(`groq ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const msg = (await res.json()).choices?.[0]?.message;
  if (!msg) throw new Error('groq: empty response');
  return msg;
}

function cleanReply(text) {
  let s = String(text || '')
    .replace(/<think>[\s\S]*?(<\/think>|$)/g, '')
    .replace(/[❌🚫]/gu, '')
    .replace(/\*\*/g, '*')
    .trim();
  if (s.length > 1500) s = s.slice(0, 1499).trimEnd() + '…';
  return s;
}

/** البطاقات من نتائج الأدوات فقط. تُفضَّل المنتجات المذكورة في الرد. */
function buildCards(products, reply) {
  const unique = [...new Map(products.map((p) => [p.id, p])).values()];
  const text = normalizeArabic(reply);
  const mentioned = unique.filter((p) => text.includes(normalizeArabic(p.name)));
  return (mentioned.length ? mentioned : unique).slice(0, 5).map((p) => ({
    id: p.id,
    name: p.name,
    image: p.image || null,
    price: p.sale_price ?? p.price,
    original_price: p.sale_price != null ? p.price : null,
    unit: p.unit || '',
    in_stock: p.in_stock,
    url: `/product/${encodeURIComponent(p.id)}`,
  }));
}

export async function chat(env, ctx, history, message) {
  const messages = [{ role: 'system', content: SYSTEM_PROMPT }, ...history, { role: 'user', content: message }];
  const products = [];
  const deadline = Date.now() + 25_000; // مهلة كلية لكل جولات النموذج

  for (let round = 0; round <= MAX_ROUNDS; round++) {
    const msg = await callGroq(env, messages, round === MAX_ROUNDS ? 'none' : 'auto', deadline);
    if (!msg.tool_calls?.length) {
      const reply = cleanReply(msg.content);
      if (!reply) throw new Error('empty reply');
      return { reply, product_cards: buildCards(products, reply) };
    }
    const calls = msg.tool_calls.slice(0, 4);
    // لا نعيد إرسال حقل reasoning
    messages.push({ role: 'assistant', content: msg.content || '', tool_calls: calls });
    for (const call of calls) {
      const args = parseArgs(call.function?.arguments);
      const result = args ? await runTool(call.function?.name, args, ctx) : { error: 'وسائط غير صالحة' };
      if (result.products) products.push(...result.products);
      // لا حاجة لإرسال روابط الصور للنموذج
      const forModel = result.products
        ? { ...result, products: result.products.map(({ image, ...p }) => p) }
        : result;
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(forModel) });
    }
  }
  throw new Error('too many tool rounds');
}

const ai = new Hono();

ai.post('/chat', async (c) => {
  c.header('Cache-Control', 'no-store');
  if (!allow(c.req.header('CF-Connecting-IP') || 'unknown')) {
    c.header('Retry-After', '60');
    return c.json({ error: 'رسائل كثيرة. انتظر دقيقة ثم حاول.' }, 429);
  }
  if (!c.req.header('Content-Type')?.includes('application/json')) return c.json({ error: 'طلب غير صالح' }, 415);

  const raw = await c.req.text();
  if (raw.length > 60_000) return c.json({ error: 'المحادثة طويلة، ابدأ محادثة جديدة' }, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return c.json({ error: 'طلب غير صالح' }, 400); }

  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!message) return c.json({ error: 'اكتب رسالتك أولاً' }, 400);
  if (message.length > 500) return c.json({ error: 'الرسالة أطول من 500 حرف' }, 400);

  const db = c.env.DB || c.env.db || c.get('db');
  if (!c.env.GROQ_API_KEY || !db) {
    console.error('ai: missing GROQ_API_KEY or DB binding');
    return c.json({ error: BUSY }, 503);
  }
  const ctx = { db, customerId: c.get('customerId') ?? null };

  try {
    const out = await chat(c.env, ctx, sanitizeHistory(body.history), message);
    if (c.env.AI_LOG === '1') {
      const log = db.prepare('INSERT INTO ai_chat_logs (user_message, reply) VALUES (?, ?)')
        .bind(redact(message), redact(out.reply)).run().catch((e) => console.error('ai log', e.message));
      try { c.executionCtx.waitUntil(log); } catch { await log; }
    }
    return c.json(out);
  } catch (e) {
    console.error('ai chat failed:', e?.message);
    return c.json({ error: BUSY }, 502);
  }
});

export default ai;
