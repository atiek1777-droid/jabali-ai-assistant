/* متجر جبلي: المساعد الذكي — ضمِّن: <script src="/ai-chat.js" defer></script> */
(() => {
  'use strict';
  const script = document.currentScript;
  const API = script?.dataset.api || '/api/ai/chat';
  const HIDE = (script?.dataset.hide || '/contact,/contact-us,/تواصل-معنا').split(',').map((s) => s.trim());
  const KEY = 'jabali-ai-chat-v2';
  const asset = (p) => new URL(p, script?.src || location.origin + '/').href;
  const LOGO = asset('brand/logo.jpg');

  const addLink = (href) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    document.head.append(link);
  };
  addLink('https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap');
  if (!document.querySelector('link[href*="ai-chat.css"]')) addLink(asset('ai-chat.css'));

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

  const logo = (cls) => {
    const s = el('span', `jb-logo ${cls}`);
    s.style.backgroundImage = `url("${LOGO}")`;
    s.setAttribute('aria-hidden', 'true');
    return s;
  };
  const root = el('div', 'jb-root');
  root.dir = 'rtl';
  root.lang = 'ar';

  const fab = button('jb-fab', undefined, () => open(), 'افتح المساعد الذكي لمتجر جبلي');
  fab.append(logo('jb-logo-fab'));

  const dialog = el('dialog', 'jb-chat');
  dialog.setAttribute('aria-label', 'متجر جبلي، مساعد ذكي');
  function open() {
    dialog.classList.remove('jb-closing');
    dialog.showModal();
    document.documentElement.classList.add('jb-lock');
    scroll();
  }
  function close() {
    if (!dialog.open) return;
    dialog.classList.add('jb-closing');
    setTimeout(() => { dialog.classList.remove('jb-closing'); dialog.close(); }, 200);
  }
  dialog.addEventListener('close', () => document.documentElement.classList.remove('jb-lock'));
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });

  const box = el('div', 'jb-box');
  const header = el('header', 'jb-head');
  const title = el('div', 'jb-title');
  const sub = el('p', '', 'مساعد ذكي ');
  sub.append(el('span', 'jb-online', '● يرد فوراً'));
  title.append(el('h2', '', 'متجر جبلي'), sub);
  header.append(
    logo('jb-logo-head'),
    title,
    button('jb-new', 'محادثة جديدة', () => {
      generation++;
      busy = false;
      messages = [];
      save();
      render();
    }),
    button('jb-close', '✕', () => close(), 'إغلاق'),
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
  input.placeholder = 'اكتب رسالتك...';
  input.setAttribute('aria-label', 'رسالتك');
  input.enterKeyHint = 'send';
  const submit = el('button', 'jb-send');
  submit.type = 'submit';
  submit.setAttribute('aria-label', 'إرسال');
  submit.append(icon('M20 12 4 4l3 8-3 8 16-8ZM7 12h13'));
  form.append(input, submit);
  form.addEventListener('submit', (e) => { e.preventDefault(); send(input.value); });

  box.append(header, list, chips, form, el('p', 'jb-note', 'يرد عليك مساعد ذكي'));
  dialog.append(box);
  root.append(fab, dialog);
  document.body.append(root);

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
    const a = el('article', 'jb-card');
    const pic = el('div', 'jb-pic');
    const src = p.image && safeSrc(p.image);
    const img = el('img');
    img.alt = p.name;
    img.src = src || LOGO;
    img.className = src ? '' : 'jb-noimg';
    img.addEventListener('error', () => { img.className = 'jb-noimg'; img.src = LOGO; }, { once: true });
    pic.append(img);
    const price = el('p', 'jb-price', money(p.price));
    if (p.original_price != null) price.append(' ', el('s', '', money(p.original_price)));
    const link = el('a', 'jb-view', 'عرض المنتج');
    link.href = `/product/${encodeURIComponent(p.id)}`;
    a.append(pic, el('h3', '', p.name), price);
    if (p.unit || !p.in_stock) a.append(el('p', 'jb-stock', [p.unit, p.in_stock ? '' : 'غير متوفر حالياً'].filter(Boolean).join('، ')));
    a.append(link);
    return a;
  }

  let shown = 0;
  function render() {
    list.textContent = '';
    let count = 0;
    const row = (role, text, cls = '') => {
      const r = el('div', `jb-row ${role === 'user' ? 'jb-me' : 'jb-them'}`);
      if (count++ >= shown) r.classList.add('jb-enter');
      const b = el('div', `jb-msg ${cls}`);
      if (role !== 'user') r.append(logo('jb-avatar'));
      if (text !== null) rich(b, text);
      r.append(b);
      list.append(r);
      return b;
    };
    row('assistant', 'أهلاً بك في متجر جبلي. اسأل عن الأسعار أو العروض أو التوصيل.');
    for (const m of messages) {
      row(m.role, m.content);
      if (m.cards?.length) {
        const wrap = el('div', 'jb-cards');
        if (count > shown) wrap.classList.add('jb-enter');
        m.cards.slice(0, 5).forEach((p) => wrap.append(card(p)));
        list.append(wrap);
      }
    }
    shown = count;
    if (busy) {
      const b = row('assistant', null, 'jb-typing');
      b.setAttribute('aria-label', 'يكتب');
      b.append(el('i'), el('i'), el('i'));
      shown = count - 1;
    }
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
        reply = { role: 'assistant', content: data.reply, cards: data.product_cards || [], error: !!data.fallback };
        if (data.fallback) userMsg.error = true;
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

  // يدعم التنقل داخل التطبيق دون إعادة تحميل (SPA)
  function visibility() {
    let path = location.pathname;
    try { path = decodeURIComponent(path); } catch { /* مسار غير صالح */ }
    path = path.replace(/\/+$/, '').replace(/\.html$/, '') || '/';
    const hidden = HIDE.includes(path) || document.body.dataset.aiChat === 'off';
    root.hidden = hidden;
    if (hidden && dialog.open) dialog.close();
  }
  for (const fn of ['pushState', 'replaceState']) {
    const original = history[fn];
    history[fn] = function (...args) { const out = original.apply(this, args); visibility(); return out; };
  }
  addEventListener('popstate', visibility);
  addEventListener('hashchange', visibility);

  render();
  visibility();
})();
