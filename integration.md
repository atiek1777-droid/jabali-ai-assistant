# خطوات الدمج

## 1) انسخ الملفات
| من | إلى |
|----|-----|
| `src/*.js` | `src/ai/` في المشروع الرئيسي |
| `public/*` (مع مجلد `brand/`) | مجلد الملفات الثابتة (`public/`) |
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
كل عمود عليه تعليق «غير مؤكد». إن كانت حالات الطلب بأسماء أخرى، أضفها في `STATUS`.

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
- يتحدث الإخفاء تلقائياً عند التنقل داخل التطبيق (SPA).
- على الشاشات الصغيرة يرتفع الزر 100px حتى لا يغطي شريط التنقل السفلي. غيّره بـ `:root { --jb-fab-bottom: ... }` في CSS يُحمَّل بعد `ai-chat.css`.
- الثيم فاتح، والداكن بإضافة `data-theme="dark"` على `<html>`.
- إن كان عندك Content-Security-Policy فاسمح بـ `fonts.googleapis.com` و`fonts.gstatic.com`.
- ملف `ai-icon.svg` اختياري؛ الزر يستخدم `brand/logo.jpg`.

## 5) متغيرات البيئة
| المتغير | النوع | ملاحظة |
|---|---|---|
| `GROQ_API_KEY` | سر، مطلوب | `npx wrangler secret put GROQ_API_KEY` |
| `GROQ_MODEL` | اختياري | الافتراضي `qwen/qwen3.8-27b` |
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

في المتصفح جرّب بمفتاحك الحقيقي:
1. "كم رقم قسم المواد الغذائية" ← 772725383 فقط.
2. "كم سعر الأرز؟" ← سعر من قاعدتك وبطاقة.
3. "بكم السكر؟" وهو غير موجود ← "لا أملك المعلومة حالياً" مع الأرقام.
4. "فيه اسمنت؟" و"أرخص شي عندكم" و"وين طلبي 1001" ← للتأكد من اختيار الأداة.

إن ظهرت "غير متاحة حالياً" دائماً فافحص `npx wrangler tail` لرسالة الخطأ.
