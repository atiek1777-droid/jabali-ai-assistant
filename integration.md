# خطوات الدمج

## 1) انسخ الملفات
| من | إلى |
|----|-----|
| `src/*.js` | `src/ai/` في المشروع الرئيسي |
| `public/*` | مجلد الملفات الثابتة (`public/`) |
| `migrations/ai_chat_logs.sql` | `migrations/` (اختياري) |

```bash
npm install hono
```

## 2) طابِق أسماء الأعمدة (مهم)
افتح `ai-tools.js` وعدّل `SCHEMA` في أعلاه. الافتراض الحالي:
- `products`: id, name, description, category, price, sale_price, stock, unit, image
- `orders`: order_number, customer_id, status, created_at
- `settings`: key, value  (المفاتيح: delivery_info, delivery_zones, working_hours)

إن كان عندك عمود لإخفاء المنتجات، ضعه في `productsWhere` مثل `'active = 1'`.
إن كانت حالات الطلب بأسماء أخرى، أضفها في `STATUS`.

## 3) الملف الرئيسي (index.js)
```js
import ai from './ai/ai.js';
app.route('/api/ai', ai);   // بعد middleware الجلسة
```
لحالة الطلب يجب أن يضع middleware الجلسة رقم العميل **قبل** هذا السطر:
```js
c.set('customerId', session.customerId); // من جلسة موقّعة في الخادم فقط
```
لا تأخذه أبداً من جسم الطلب أو من ترويسة يرسلها المتصفح. دونه يطلب المساعد تسجيل الدخول.

ربط D1 المتوقع: `DB` (أو `db`).

## 4) الواجهة: سطر في القالب العام لكل الصفحات
```html
<script src="/ai-chat.js" defer></script>
```
- يُخفى الزر في `/contact` و`/contact-us` و`/تواصل-معنا`. لمسار آخر: `data-hide="/مسارك"` على وسم script، أو `<body data-ai-chat="off">`.
- إن كان موقعك SPA (تنقل دون إعادة تحميل) فالإخفاء لا يتحدث تلقائياً.
- الثيم يتبع النظام، أو `data-theme="dark|light"` على `<html>`.

## 5) متغيرات البيئة
| المتغير | النوع | ملاحظة |
|---|---|---|
| `GROQ_API_KEY` | سر، مطلوب | `npx wrangler secret put GROQ_API_KEY` |
| `GROQ_MODEL` | اختياري | الافتراضي `qwen/qwen3.8-27b` |
| `GROQ_MAX_TOKENS` | اختياري | الافتراضي 1500 |
| `AI_LOG` | اختياري | `1` لتفعيل التسجيل |

للتسجيل:
```bash
npx wrangler d1 execute <اسم-القاعدة> --remote --file=migrations/ai_chat_logs.sql
```
الأرقام الطويلة تُحجب قبل التسجيل، لكن قد تبقى أسماء أو عناوين كتبها المستخدم.

## 6) الاختبار
محلياً ضع المفتاح في `.dev.vars` ثم `npx wrangler dev`:
```bash
curl -i http://localhost:8787/api/ai/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"ما العروض الحالية؟","history":[]}'
```
الرد المتوقع: `{"reply":"...","product_cards":[...]}`

في المتصفح جرّب:
1. "كم سعر الأرز؟" ← سعر من قاعدتك وبطاقة.
2. "أين طلبي رقم 1001؟" دون دخول ← يطلب تسجيل الدخول.
3. بحساب آخر ← لا يعرض طلب غيرك.
4. "أريد أن أطلب" ← يوجّه إلى الموقع.
5. "من صممك؟" ← الرد المحدد.
