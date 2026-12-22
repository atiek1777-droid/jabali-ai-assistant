// 10 أدوات على D1 + مساعدات. لا SQL من النموذج: وسائط تُفحص ثم تُمرَّر عبر bind().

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

// ⚠️ طابِق هذه الأسماء مع جداول مشروعك الرئيسي (المكان الوحيد الذي يلزم تعديله)
export const SCHEMA = {
  products: {
    table: 'products', // غير مؤكد: اسم جدول المنتجات
    id: 'id', // غير مؤكد: المعرف
    name: 'name', // غير مؤكد: اسم المنتج
    description: 'description', // غير مؤكد: الوصف
    category: 'category', // غير مؤكد: القسم (نص، لا رقم)
    price: 'price', // غير مؤكد: السعر الأصلي
    salePrice: 'sale_price', // غير مؤكد: سعر العرض
    stock: 'stock', // غير مؤكد: الكمية
    unit: 'unit', // غير مؤكد: الوحدة
    image: 'image', // غير مؤكد: رابط الصورة (كامل أو يبدأ بـ /)
  },
  productsWhere: '1 = 1', // غير مؤكد: شرط إخفاء المعطل، مثل 'active = 1'
  orders: {
    table: 'orders', // غير مؤكد: اسم جدول الطلبات
    number: 'order_number', // غير مؤكد: رقم الطلب
    customerId: 'customer_id', // غير مؤكد: صاحب الطلب
    status: 'status', // غير مؤكد: الحالة
    createdAt: 'created_at', // غير مؤكد: التاريخ
  },
  settings: {
    table: 'settings', // غير مؤكد: اسم جدول الإعدادات
    key: 'key', // غير مؤكد: عمود المفتاح
    value: 'value', // غير مؤكد: عمود القيمة
  },
};

export const STORE = {
  name: 'جبلي',
  slogan: 'كل ما تحتاجه في مكان واحد',
  activity: 'مواد غذائية بالجملة ومواد بناء',
  location: 'عتمة، ذمار، اليمن',
  currency: 'ريال يمني',
};

export const CONTACTS = [
  { phone: '772725383', role: 'المواد الغذائية' },
  { phone: '771415763', role: 'مشتريات مواد البناء' },
  { phone: '771622685', role: 'مبيعات مواد البناء' },
];

const PAYMENTS = {
  wallets: [
    { number: '772725383', for: 'المواد الغذائية' },
    { number: '771415763', for: 'مواد البناء' },
  ],
  other: ['حوالة صرافة', 'الدفع عند الاستلام'],
  note: 'إتمام الطلب من الموقع فقط',
};

const P = SCHEMA.products;
const sqlNorm = (col) =>
  `replace(replace(replace(replace(replace(replace(lower(coalesce(${col},'')),'أ','ا'),'إ','ا'),'آ','ا'),'ة','ه'),'ى','ي'),'ـ','')`;
const OFFER = `(${P.salePrice} IS NOT NULL AND ${P.salePrice} > 0 AND ${P.salePrice} < ${P.price})`;
const EFFECTIVE = `(CASE WHEN ${OFFER} THEN ${P.salePrice} ELSE ${P.price} END)`;
const SELECT = `SELECT ${P.id} AS id, ${P.name} AS name, ${P.price} AS price, ${P.salePrice} AS sale_price,
  ${P.stock} AS stock, ${P.unit} AS unit, ${P.category} AS category, ${P.image} AS image
  FROM ${P.table} WHERE (${SCHEMA.productsWhere})`;

function shape(r) {
  const offer = r.sale_price > 0 && r.sale_price < r.price;
  return {
    id: r.id, name: r.name, price: r.price, sale_price: offer ? r.sale_price : null,
    stock: r.stock, unit: r.unit, category: r.category, image: r.image, in_stock: Number(r.stock) > 0,
  };
}

async function queryProducts(db, where, binds, order, limit) {
  const sql = `${SELECT}${where.map((w) => ` AND ${w}`).join('')} ORDER BY ${order} LIMIT ?`;
  const { results } = await db.prepare(sql).bind(...binds, limit).all();
  return results.map(shape);
}

// نستخدم instr بدل LIKE: D1 يحدّ نمط LIKE بـ50 بايت (نحو 24 حرفاً عربياً)
function filters(args) {
  const where = [], binds = [];
  for (const [key, col] of [['category', P.category], ['unit', P.unit]]) {
    const v = normalizeArabic(cleanString(args[key], 40));
    if (v) { where.push(`instr(${sqlNorm(col)}, ?) > 0`); binds.push(v); }
  }
  return { where, binds };
}

const found = (products) => products.length
  ? { found: true, products }
  : { found: false, message: 'غير متوفر حالياً', suggestion: 'اقترح على العميل كلمة بحث أخرى أو أعم' };

async function search_products(args, { db }) {
  const words = normalizeArabic(cleanString(args.query, 80))
    .split(/\s+/)
    .map((w) => (w.startsWith('ال') && w.length > 3 ? w.slice(2) : w))
    .filter((w) => w.length > 1)
    .slice(0, 5);
  if (!words.length) return { error: 'query مطلوب' };
  const { where, binds } = filters({ category: args.category });
  for (const w of words) {
    where.push(`(instr(${sqlNorm(P.name)}, ?) > 0 OR instr(${sqlNorm(P.description)}, ?) > 0)`);
    binds.push(w, w);
  }
  const limit = toInt(args.limit, { max: 5, fallback: 5 });
  return found(await queryProducts(db, where, binds, `(${P.stock} > 0) DESC, ${P.name}`, limit));
}

function byPrice(direction) {
  return async (args, { db }) => {
    const { where, binds } = filters(args);
    where.push(`${P.stock} > 0`, `${P.price} > 0`);
    return found(await queryProducts(db, where, binds, `${EFFECTIVE} ${direction}, ${P.name}`, 3));
  };
}

async function get_offers(args, { db }) {
  const limit = toInt(args.limit, { max: 10, fallback: 5 });
  return found(await queryProducts(db, [OFFER], [], `(${P.stock} > 0) DESC, ${P.name}`, limit));
}

async function get_product_details(args, { db }) {
  const id = toInt(args.product_id);
  if (!id) return { error: 'product_id غير صالح' };
  // أعمدة محددة صراحة: لا cost ولا min_stock
  const sql = `${SELECT.replace(' FROM', `, ${P.description} AS description FROM`)} AND ${P.id} = ?`;
  const row = await db.prepare(sql).bind(id).first();
  if (!row) return found([]);
  return { found: true, products: [{ ...shape(row), description: cleanString(row.description, 400) }] };
}

async function get_delivery_info(_args, { db }) {
  const S = SCHEMA.settings;
  const keys = ['delivery_info', 'delivery_zones', 'working_hours'];
  const { results } = await db
    .prepare(`SELECT ${S.key} AS k, ${S.value} AS v FROM ${S.table} WHERE ${S.key} IN (?, ?, ?)`)
    .bind(...keys).all();
  const info = Object.fromEntries(results.filter((r) => r.v).map((r) => [r.k, String(r.v).slice(0, 800)]));
  return Object.keys(info).length ? info : { found: false, message: 'معلومات التوصيل غير متوفرة حالياً', contacts: CONTACTS };
}

const STATUS = {
  new: 'جديد', pending: 'جديد', preparing: 'قيد التحضير', processing: 'قيد التحضير',
  delivering: 'قيد التوصيل', shipped: 'قيد التوصيل', delivered: 'تم التسليم', completed: 'تم التسليم',
  cancelled: 'ملغى', canceled: 'ملغى',
  'جديد': 'جديد', 'قيد التحضير': 'قيد التحضير', 'قيد التوصيل': 'قيد التوصيل', 'تم التسليم': 'تم التسليم', 'ملغى': 'ملغى',
};

async function get_order_status(args, { db, customerId }) {
  // customerId يأتي من جلسة الخادم فقط، ولا يُقبل من النموذج أو المتصفح
  if (customerId === null || customerId === undefined || customerId === '') {
    return { requires_login: true, message: 'سجّل الدخول لعرض حالة طلبك' };
  }
  const raw = typeof args.order_number === 'number' ? String(args.order_number) : args.order_number;
  const number = cleanString(raw, 40).replace(/^#/, '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  if (!number) return { error: 'رقم الطلب مطلوب' };
  const O = SCHEMA.orders;
  const row = await db
    .prepare(`SELECT ${O.number} AS n, ${O.status} AS s, ${O.createdAt} AS d FROM ${O.table}
      WHERE ${O.number} = ? AND ${O.customerId} = ?`)
    .bind(number, customerId).first();
  // نفس الرد سواء كان الطلب غير موجود أو لعميل آخر
  if (!row) return { found: false, message: 'لم أجد طلباً بهذا الرقم في حسابك' };
  return { found: true, order_number: row.n, status: STATUS[row.s] ?? 'غير محددة', date: row.d };
}

const HANDLERS = {
  search_products,
  get_cheapest: byPrice('ASC'),
  get_most_expensive: byPrice('DESC'),
  get_offers,
  get_product_details,
  get_delivery_info,
  get_payment_methods: async () => PAYMENTS,
  get_contact_info: async () => ({ contacts: CONTACTS }),
  get_store_info: async () => STORE,
  get_order_status,
};

export async function runTool(name, args, ctx) {
  if (!Object.hasOwn(HANDLERS, name)) return { error: 'أداة غير معروفة' };
  try {
    return await HANDLERS[name](args, ctx);
  } catch (e) {
    console.error('ai tool failed', name, e?.message);
    return { error: 'تعذر جلب البيانات حالياً' };
  }
}

const tool = (name, description, properties = {}, required = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
});
const str = (description) => ({ type: 'string', description });
const int = (description) => ({ type: 'integer', description });
const cat = str('القسم، مثل: غذائية أو بناء');
const unit = str('الوحدة، مثل: كيس، كرتون');

export const TOOL_DEFS = [
  tool('search_products', 'البحث عن منتجات بالاسم أو الوصف', { query: str('كلمة البحث'), category: cat, limit: int('حتى 5') }, ['query']),
  tool('get_cheapest', 'أرخص المنتجات المتوفرة', { category: cat, unit }),
  tool('get_most_expensive', 'أغلى المنتجات المتوفرة', { category: cat, unit }),
  tool('get_offers', 'المنتجات التي عليها عروض', { limit: int('حتى 10') }),
  tool('get_product_details', 'تفاصيل منتج برقمه', { product_id: int('رقم المنتج') }, ['product_id']),
  tool('get_delivery_info', 'التوصيل ومناطقه وأوقات العمل'),
  tool('get_payment_methods', 'طرق الدفع وأرقام المحافظ'),
  tool('get_contact_info', 'أرقام التواصل، وتُستخدم عند الشكاوى'),
  tool('get_store_info', 'اسم المتجر وشعاره وموقعه وعملته'),
  tool('get_order_status', 'حالة طلب العميل المسجل. اترك order_number فارغاً إن لم يذكره', { order_number: str('رقم الطلب') }),
  tool('reply_general', 'لكل ما لا تغطيه الأدوات الأخرى', {
    kind: { type: 'string', enum: ['greeting', 'thanks', 'identity', 'order_request', 'clarify', 'unknown'] },
  }, ['kind']),
];
