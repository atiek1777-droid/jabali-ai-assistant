/* مساعد جبلي — ضمِّن: <script src="/ai-chat.js" defer></script> */
(() => {
  'use strict';
  const script = document.currentScript;
  const API = script?.dataset.api || '/api/ai/chat';
  const HIDE = (script?.dataset.hide || '/contact,/contact-us,/تواصل-معنا').split(',').map((s) => s.trim());
  const KEY = 'jabali-ai-chat';
  const path = decodeURIComponent(location.pathname).replace(/\/+$/, '').replace(/\.html$/, '') || '/';
  if (HIDE.includes(path) || document.body.dataset.aiChat === 'off') return;

  if (!document.querySelector('link[href*="ai-chat.css"]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = script ? new URL('ai-chat.css', script.src).href : '/ai-chat.css';
    document.head.append(link);
  }

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const button = (cls, text, onClick, label) => {
    const b = el('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    if (label) b.setAttribute('aria-label', label);
    return b;
  };
  const icon = (d) => {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    svg.append(p);
    return svg;
  };

  let messages = [];
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(saved)) messages = saved.filter((m) => m && typeof m.content === 'string').slice(-20);
  } catch { /* تخزين غير متاح أو تالف */ }
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(messages.slice(-20))); } catch { /* تجاهل */ }
  };

  let busy = false;
  let generation = 0;

  const fab = button('jb-fab', undefined, () => { dialog.showModal(); document.documentElement.classList.add('jb-lock'); scroll(); }, 'افتح مساعد جبلي');
  fab.append(icon('M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5ZM8 14l3-4 2 2.5 1.5-2 2.5 3.5'));

  const dialog = el('dialog', 'jb-chat');
  dialog.dir = 'rtl';
  dialog.lang = 'ar';
  dialog.setAttribute('aria-label', 'مساعد جبلي');
  dialog.addEventListener('close', () => document.documentElement.classList.remove('jb-lock'));
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

  const box = el('div', 'jb-box');
  const header = el('header', 'jb-head');
  header.append(
    el('h2', '', 'مساعد جبلي'),
    button('jb-new', 'محادثة جديدة', () => {
      generation++;
      busy = false;
      messages = [];
      save();
      render();
    }),
    button('jb-close', '×', () => dialog.close(), 'إغلاق'),
  );

  const list = el('div', 'jb-list');
  list.setAttribute('role', 'log');
  list.setAttribute('aria-live', 'polite');

  const chips = el('div', 'jb-chips');
  for (const [label, text] of [['الأرز', 'ما أنواع الأرز المتوفرة؟'], ['العروض', 'ما هي العروض الحالية؟'],
    ['التوصيل', 'كيف التوصيل؟'], ['طرق الدفع', 'ما طرق الدفع؟'], ['تواصل معنا', 'كيف أتواصل معكم؟']]) {
    chips.append(button('jb-chip', label, () => send(text)));
  }

  const form = el('form', 'jb-form');
  const input = el('input');
  input.maxLength = 500;
  input.placeholder = 'اسأل عن منتج أو سعر';
  input.setAttribute('aria-label', 'رسالتك');
  input.enterKeyHint = 'send';
  const submit = el('button', 'jb-send');
  submit.type = 'submit';
  submit.setAttribute('aria-label', 'إرسال');
  submit.append(icon('M20 12 4 4l3 8-3 8 16-8ZM7 12h13'));
  form.append(input, submit);
  form.addEventListener('submit', (e) => { e.preventDefault(); send(input.value); });

  box.append(header, list, chips, form);
  dialog.append(box);
  document.body.append(fab, dialog);

  // *نص* يصبح عريضاً دون استخدام innerHTML
  function rich(node, text) {
    text.split(/\*([^*\n]+)\*/).forEach((part, i) => node.append(i % 2 ? el('strong', '', part) : part));
  }

  const money = (n) => `${Number(n).toLocaleString('en-US')} ريال يمني`;
  const safeSrc = (src) => {
    try {
      const u = new URL(src, location.origin);
      return ['http:', 'https:'].includes(u.protocol) ? u.href : null;
    } catch { return null; }
  };

  function card(p) {
    const a = el('a', 'jb-card');
    a.href = `/product/${encodeURIComponent(p.id)}`;
    const pic = el('span', 'jb-pic');
    const src = p.image && safeSrc(p.image);
    if (src) {
      const img = el('img');
      img.src = src;
      img.alt = '';
      img.loading = 'lazy';
      img.addEventListener('error', () => img.remove());
      pic.append(img);
    }
    const info = el('span', 'jb-info');
    const price = el('span', 'jb-price', money(p.price));
    if (p.original_price != null) price.append(' ', el('s', '', money(p.original_price)));
    info.append(el('span', 'jb-name', p.name), price,
      el('span', p.in_stock ? 'jb-stock' : 'jb-stock jb-out', [p.unit, p.in_stock ? 'متوفر' : 'غير متوفر حالياً'].filter(Boolean).join('، ')));
    a.append(pic, info);
    return a;
  }

  function render() {
    list.textContent = '';
    const bubble = (cls, text) => {
      const b = el('div', `jb-msg ${cls}`);
      rich(b, text);
      list.append(b);
      return b;
    };
    bubble('jb-bot', 'أهلاً بك في جبلي. اسأل عن الأسعار أو العروض أو التوصيل.');
    for (const m of messages) {
      bubble(m.role === 'user' ? 'jb-user' : 'jb-bot', m.content);
      if (m.cards?.length) {
        const wrap = el('div', 'jb-cards');
        m.cards.slice(0, 5).forEach((p) => wrap.append(card(p)));
        list.append(wrap);
      }
    }
    if (busy) bubble('jb-bot jb-typing', 'يكتب...');
    submit.disabled = busy;
    chips.querySelectorAll('button').forEach((b) => { b.disabled = busy; });
    scroll();
  }
  const scroll = () => { list.scrollTop = list.scrollHeight; };

  async function send(value) {
    const text = value.trim().slice(0, 500);
    if (!text || busy) return;
    const mine = generation;
    const history = messages.filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
    const userMsg = { role: 'user', content: text };
    messages.push(userMsg);
    input.value = '';
    busy = true;
    save();
    render();

    let reply;
    try {
      const res = await fetch(API, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, history }),
        signal: AbortSignal.timeout(30000),
      });
      const data = await res.json();
      if (!res.ok || !data.reply) {
        userMsg.error = true;
        reply = { role: 'assistant', content: data.error || 'المساعد مشغول حالياً. حاول بعد قليل.', error: true };
      } else {
        reply = { role: 'assistant', content: data.reply, cards: data.product_cards || [] };
      }
    } catch {
      userMsg.error = true;
      reply = { role: 'assistant', content: 'تعذر الاتصال. تحقق من الإنترنت ثم أعد المحاولة.', error: true };
    }
    if (mine !== generation) return; // بدأ المستخدم محادثة جديدة
    messages.push(reply);
    messages = messages.slice(-20);
    busy = false;
    save();
    render();
  }

  render();
})();
