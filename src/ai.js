import { Hono } from 'hono';
import { SYSTEM_PROMPT } from './ai-prompt.js';
import { TOOL_DEFS, CONTACTS, runTool, parseArgs, sanitizeHistory, createRateLimiter, redact, normalizeArabic } from './ai-tools.js';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_MODEL = 'qwen/qwen3.8-27b';
const allow = createRateLimiter();

/* ───── نصوص الرد: كلها مكتوبة هنا، لا يولّدها النموذج ───── */
const contactLines = (list = CONTACTS) => list.map((c) => `- ${c.role}: ${c.phone}`).join('\n');
const UNKNOWN = () => `لا أملك المعلومة حالياً. تواصل مع خدمة العملاء:\n${contactLines()}`;
const UNAVAILABLE = () => `هذه الخدمة غير متاحة حالياً. تواصل مع:\n${contactLines()}`;
const GENERAL = {
  greeting: 'أهلاً بك في متجر جبلي. كيف أساعدك؟',
  thanks: 'على الرحب والسعة.',
  identity: 'أنا المساعد الآلي الرسمي لمتجر جبلي، أساعدك بمعلومات المنتجات والطلبات والتواصل مع المتجر.',
  order_request: 'أقدر أساعدك تختار، لكن إتمام الطلب من الموقع فقط.',
  clarify: 'هل تبحث عن منتج معين؟ اكتب اسمه من فضلك.',
};
const money = (n) => `*${Number(n).toLocaleString('en-US')} ريال يمني*`;

const productLine = (p) =>
  `- ${p.name}${p.unit ? ` (${p.unit})` : ''}: ${money(p.sale_price ?? p.price)}${p.in_stock ? '' : '، غير متوفر حالياً'}`;
const productText = (title) => (r) => r.found
  ? `${title}\n${r.products.map(productLine).join('\n')}`
  : `${UNKNOWN()}\nأو جرّب كلمة بحث أخرى.`;

const RENDER = {
  search_products: productText('هذا ما وجدته:'),
  get_cheapest: productText('الأرخص المتوفر:'),
  get_most_expensive: productText('الأغلى المتوفر:'),
  get_offers: productText('العروض الحالية:'),
  get_product_details: (r) => productText('تفاصيل المنتج:')(r) + (r.products?.[0]?.description ? `\n${r.products[0].description}` : ''),
  get_delivery_info: (r) => {
    const rows = [['delivery_info', 'التوصيل'], ['delivery_zones', 'المناطق'], ['working_hours', 'أوقات العمل']]
      .filter(([k]) => r[k]).map(([k, label]) => `- ${label}: ${r[k]}`);
    return rows.length ? rows.join('\n') : UNKNOWN();
  },
  get_payment_methods: (r) => [
    'طرق الدفع:',
    ...r.wallets.map((w) => `- محفظة ${w.for}: ${w.number}`),
    ...r.other.map((o) => `- ${o}`),
    r.note + '.',
  ].join('\n'),
  get_contact_info: (r) => `أرقام التواصل:\n${contactLines(r.contacts)}`,
  get_store_info: (r) => `متجر ${r.name}: ${r.slogan}.\n- النشاط: ${r.activity}\n- الموقع: ${r.location}\n- العملة: ${r.currency}`,
  get_order_status: (r) => {
    if (r.requires_login) return 'سجّل الدخول أولاً لعرض حالة طلبك.';
    if (r.found) return `طلبك رقم ${r.order_number}:\n- الحالة: ${r.status}\n- التاريخ: ${r.date}`;
    return r.message || 'اكتب رقم الطلب من فضلك.';
  },
};

function render(name, result) {
  if (result.error && name !== 'get_order_status') return UNKNOWN();
  if (name === 'get_order_status' && result.error === 'رقم الطلب مطلوب') return 'اكتب رقم الطلب من فضلك.';
  if (name === 'get_order_status' && result.error) return UNAVAILABLE();
  return RENDER[name](result);
}

function toCard(p) {
  return {
    id: p.id, name: p.name, image: p.image || null, price: p.sale_price ?? p.price,
    original_price: p.sale_price != null ? p.price : null, unit: p.unit || '',
    in_stock: p.in_stock, url: `/product/${encodeURIComponent(p.id)}`,
  };
}

/* ───── أسئلة واضحة تُجاب دون نموذج (تعمل حتى لو تعطل Groq) ───── */
export function directIntent(message) {
  const t = normalizeArabic(message).replace(/[؟?!.،]/g, '').replace(/\s+/g, ' ').trim();
  if (t.length <= 60 && !/طلب|سعر|بكم|محفظ|دفع/.test(t) &&
      /(^| )(ال)?(رقم|ارقام|تلفون|هاتف|جوال|واتساب|شكوي)|تواصل|اتصل|خدمه العملاء/.test(t)) {
    const food = /غذائ/.test(t), build = /بناء/.test(t);
    const list = food === build ? CONTACTS : food ? CONTACTS.slice(0, 1) : CONTACTS.slice(1);
    return { name: 'get_contact_info', result: { contacts: list } };
  }
  const exact = [
    [/^(ما هي |ما |وش |ايش )?(طرق |طريقه )(ال)?دفع$/, 'get_payment_methods'],
    [/^(كيف )?(ال)?توصيل$/, 'get_delivery_info'],
    [/^(ما هي |ما )?(ال)?عروض( الحاليه)?$/, 'get_offers'],
  ];
  const hit = exact.find(([re]) => re.test(t));
  if (hit) return { name: hit[1] };
  if (/^(ما انواع )?(ال)?ارز( المتوفره)?$/.test(t)) return { name: 'search_products', args: { query: 'ارز' } };
  return null;
}

/* ───── Groq: استدعاء واحد لاختيار الأداة ───── */
function modelParams(env) {
  const model = env.GROQ_MODEL || DEFAULT_MODEL;
  if (model.startsWith('openai/gpt-oss')) return { model, max_completion_tokens: 4000, reasoning_effort: 'low', include_reasoning: false };
  return { model, max_completion_tokens: 1500, ...(model.startsWith('qwen/') && { reasoning_effort: 'none' }) };
}

async function pickTools(env, history, message) {
  const body = JSON.stringify({
    ...modelParams(env), temperature: 0, tools: TOOL_DEFS, tool_choice: 'required',
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...history.slice(-6), { role: 'user', content: message }],
  });
  const signal = AbortSignal.timeout(25_000);
  let error;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(GROQ_URL, {
      method: 'POST', body, signal,
      headers: { Authorization: `Bearer ${env.GROQ_API_KEY}`, 'Content-Type': 'application/json' },
    });
    if (!res.ok) {
      error = `groq ${res.status}: ${(await res.text()).slice(0, 300)}`;
      if (res.status === 400) continue; // فشل توليد استدعاء الأداة: نعيد مرة
      break;
    }
    const calls = (await res.json()).choices?.[0]?.message?.tool_calls;
    if (calls?.length) return calls.slice(0, 3); // أي نص حر من النموذج يُهمل
    error = 'no tool call';
  }
  throw new Error(error);
}

export async function chat(env, ctx, history, message) {
  let calls;
  const direct = directIntent(message);
  if (direct) calls = [direct];
  else {
    if (!env.GROQ_API_KEY) throw new Error('missing GROQ_API_KEY');
    calls = (await pickTools(env, history, message)).map((c) => ({ name: c.function?.name, args: parseArgs(c.function?.arguments) || {} }));
  }

  const parts = [], products = [];
  for (const { name, args = {}, result: ready } of calls) {
    if (name === 'reply_general') {
      parts.push(Object.hasOwn(GENERAL, args.kind) ? GENERAL[args.kind] : UNKNOWN());
      continue;
    }
    if (!Object.hasOwn(RENDER, name)) { parts.push(UNKNOWN()); continue; }
    // دون قاعدة بيانات تبقى المعلومات الثابتة فقط
    const needsDb = !['get_contact_info', 'get_payment_methods', 'get_store_info'].includes(name);
    if (needsDb && !ctx.db) { parts.push(UNAVAILABLE()); continue; }
    const result = ready || await runTool(name, args, ctx);
    parts.push(render(name, result));
    if (result.products) products.push(...result.products);
  }
  const cards = [...new Map(products.map((p) => [p.id, p])).values()].slice(0, 5).map(toCard);
  return { reply: [...new Set(parts)].join('\n\n'), product_cards: cards };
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

  const db = c.env.DB || c.env.db || c.get('db') || null;
  const ctx = { db, customerId: c.get('customerId') ?? null };
  try {
    const out = await chat(c.env, ctx, sanitizeHistory(body.history), message);
    if (db && c.env.AI_LOG === '1') {
      const log = db.prepare('INSERT INTO ai_chat_logs (user_message, reply) VALUES (?, ?)')
        .bind(redact(message), out.reply).run().catch((e) => console.error('ai log', e.message));
      try { c.executionCtx.waitUntil(log); } catch { await log; }
    }
    return c.json(out);
  } catch (e) {
    console.error('ai chat failed:', e?.message);
    return c.json({ reply: UNAVAILABLE(), product_cards: [], fallback: true });
  }
});

export default ai;
