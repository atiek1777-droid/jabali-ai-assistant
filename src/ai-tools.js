// 10 أدوات على D1. لا يأتي أي SQL من النموذج: وسائط JSON تُفحص ثم تُمرَّر عبر bind().
import { normalizeArabic, cleanString, toInt } from './ai-crypto.js';

// ⚠️ طابِق هذه الأسماء مع جداول مشروعك الرئيسي (المكان الوحيد الذي يلزم تعديله)
export const SCHEMA = {
  products: { table: 'products', id: 'id', name: 'name', description: 'description', category: 'category',
    price: 'price', salePrice: 'sale_price', stock: 'stock', unit: 'unit', image: 'image' },
  // شرط إخفاء المنتجات المعطلة، مثال: 'active = 1'
  productsWhere: '1 = 1',
  orders: { table: 'orders', number: 'order_number', customerId: 'customer_id', status: 'status', createdAt: 'created_at' },
  settings: { table: 'settings', key: 'key', value: 'value' },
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
  tool('get_order_status', 'حالة طلب العميل المسجل', { order_number: str('رقم الطلب') }, ['order_number']),
];
