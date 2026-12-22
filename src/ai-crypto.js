// مساعدات: تنظيف النصوص، التحقق من الوسائط، تحديد المعدل

/** توحيد الحروف العربية والأرقام للبحث (يطابق sqlNorm في ai-tools.js) */
export function normalizeArabic(s) {
  return String(s)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .trim();
}

export function cleanString(v, max = 60) {
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, max);
}

export function toInt(v, { min = 1, max = Number.MAX_SAFE_INTEGER, fallback = null } = {}) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : NaN;
  if (!Number.isSafeInteger(n) || n < min) return fallback;
  return Math.min(n, max);
}

export function parseArgs(raw) {
  try {
    const v = JSON.parse(raw || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return null;
  }
}

/** history من المتصفح غير موثوق: أدوار user/assistant فقط */
export function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-20)
    .map((m) => ({ role: m.role, content: m.content.slice(0, m.role === 'user' ? 500 : 1500) }));
}

export function createRateLimiter({ limit = 10, windowMs = 60_000, maxKeys = 5000 } = {}) {
  const hits = new Map();
  return function allow(key, now = Date.now()) {
    let e = hits.get(key);
    if (!e || now >= e.reset) {
      hits.delete(key);
      if (hits.size >= maxKeys) hits.delete(hits.keys().next().value);
      e = { count: 0, reset: now + windowMs };
      hits.set(key, e);
    }
    e.count++;
    return e.count <= limit;
  };
}

/** إخفاء أرقام الهواتف قبل التسجيل */
export const redact = (s) => String(s).replace(/[+]?[\d٠-٩][\d٠-٩\s-]{7,}[\d٠-٩]/g, '[رقم]');
