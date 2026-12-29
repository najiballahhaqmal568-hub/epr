/** آزمایش واقعی مرورگر: ارزش هر جنس در گدام، و برابری با ویزارد شروع سال */
import { chromium } from 'playwright-core'

const URL = process.env.URL ?? 'http://localhost:4173/?ui-preview'
const page = await (
  await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium', args: ['--no-sandbox'] })
).newPage()
page.on('pageerror', (e) => console.error('خطای صفحه:', e.message))
const fail = (m) => {
  console.error('❌ ' + m)
  process.exit(1)
}

await page.goto(URL)
await page.getByRole('heading', { name: 'خانه' }).waitFor({ timeout: 30000 })

// کوهستان: ۱۰×۵۰۰ + ۵×۶۰۰ = ۸٬۰۰۰   بامیان: ۴×۱٬۰۰۰ = ۴٬۰۰۰   مجموع ۱۲٬۰۰۰
await page.evaluate(async () => {
  const open = indexedDB.open('shoeErp')
  await new Promise((r) => (open.onsuccess = r))
  const dbx = open.result
  const put = (store, obj) =>
    new Promise((res, rej) => {
      const t = dbx.transaction(store, 'readwrite')
      const q = t.objectStore(store).add(obj)
      q.onsuccess = () => res(q.result)
      q.onerror = () => rej(q.error)
    })
  const mkV = (pid, size, qty, cost) =>
    put('variants', {
      productId: pid, size, color: 'سیاه',
      stockQty: qty, purchasePrice: cost, retailPrice: cost * 2, wholesalePrice: cost * 2, lowStock: 2
    })
  const p1 = await put('products', { name: 'کوهستان', createdAt: Date.now() })
  await mkV(p1, '42', 10, 500)
  await mkV(p1, '43', 5, 600)
  const p2 = await put('products', { name: 'بامیان', createdAt: Date.now() })
  await mkV(p2, '40', 4, 1000)
})
await page.reload()
await page.getByRole('heading', { name: 'خانه' }).waitFor({ timeout: 30000 })
await page.locator('nav').getByRole('button', { name: 'بیشتر', exact: true }).click()
await page.getByRole('button', { name: /گدام و خرید/ }).click()
await page.waitForTimeout(700)

const body = await page.locator('body').innerText()
const summary = page.getByRole('region', { name: 'خلاصهٔ موجودی' })
if (!/ارزش: ۸٬۰۰۰/.test(body)) fail('ارزش کوهستان ۸٬۰۰۰ نیامد:\n' + body.slice(0, 900))
if (!/ارزش: ۴٬۰۰۰/.test(body)) fail('ارزش بامیان ۴٬۰۰۰ نیامد:\n' + body.slice(0, 900))
if (!(await summary.count())) fail('نوار مجموع نیامد')
if (!/۱۲٬۰۰۰/.test(await summary.innerText())) fail('مجموع ۱۲٬۰۰۰ نیامد:\n' + await summary.innerText())
if (!/۱۹ جوړه/.test(await summary.innerText())) fail('مجموع جوړه ۱۹ نیامد')
console.log('✅ ارزش هر جنس و مجموع گدام درست است')

// همان عدد باید در ویزارد شروع سال هم بیاید
await page.locator('nav').getByRole('button', { name: 'بیشتر', exact: true }).click()
await page.getByText('تنظیمات پیشرفته', { exact: true }).click()
await page.getByRole('button', { name: /^شروع سال مالی/ }).click()
await page.getByRole('button', { name: 'شروع سال مالی', exact: true }).click()
await page.getByText('۱) اول این‌ها را در اپ ثبت کنید', { exact: true }).waitFor()
await page.waitForTimeout(600)
const body2 = await page.locator('body').innerText()
if (!/۱۲٬۰۰۰/.test(body2)) fail('ویزارد شروع سال عدد دیگری می‌گوید:\n' + body2.slice(0, 900))
console.log('✅ همان عدد در ویزارد شروع سال هم می‌آید — ۱۲٬۰۰۰')

// ── جنسی که موجودی دارد ولی قیمت خرید ندارد ──────────────────
await page.keyboard.press('Escape')
await page.evaluate(async () => {
  const open = indexedDB.open('shoeErp')
  await new Promise((r) => (open.onsuccess = r))
  const dbx = open.result
  const put = (store, obj) =>
    new Promise((res, rej) => {
      const t = dbx.transaction(store, 'readwrite')
      const q = t.objectStore(store).add(obj)
      q.onsuccess = () => res(q.result)
      q.onerror = () => rej(q.error)
    })
  const p3 = await put('products', { name: 'چرمی شهرت', createdAt: Date.now() })
  await put('variants', {
    productId: p3, size: '35', color: 'سرخ',
    stockQty: 42, purchasePrice: 0, retailPrice: 900, wholesalePrice: 800, lowStock: 2
  })
})
await page.reload()
await page.getByRole('heading', { name: 'خانه' }).waitFor({ timeout: 30000 })
await page.locator('nav').getByRole('button', { name: 'بیشتر', exact: true }).click()
await page.getByRole('button', { name: /گدام و خرید/ }).click()
await page.waitForTimeout(700)
const body3 = await page.locator('body').innerText()
if (!/قیمت خرید ندارد/.test(body3)) fail('هشدارِ «قیمت خرید ندارد» نیامد:\n' + body3.slice(0, 900))
if (!/۴۲ جوړه هنوز قیمت خرید ندارد/.test(body3)) fail('نوار مجموع نگفت چند جوړه شمرده نشده:\n' + body3.slice(0, 900))
// مجموع نباید عوض شده باشد — چون آن ۴۲ جوړه قیمت ندارد
if (!/۱۲٬۰۰۰/.test(body3)) fail('مجموع باید همان ۱۲٬۰۰۰ بماند')
console.log('✅ جنس بدون قیمت خرید با هشدار سرخ نشان داده می‌شود، نه پنهان')

// و فورم دیگر اجازه نمی‌دهد جنس نو بدون قیمت خرید ثبت شود
await page.click('button:has-text("بوت جدید")')
await page.getByRole('button', {name:'ثبت با سایز و رنگ یا کارتن'}).click()
await page.waitForSelector('text=جنس کارتنی جدید')
await page.click('text=ثبت عادی بدون کارتن')
await page.waitForSelector('text=نام بوت', { timeout: 10000 })
await page.fill('input[placeholder="مثلاً بوت چرمی مردانه"]', 'آزمایشی')
await page.locator('input[placeholder="۴۲"]').first().fill('39')
const nums = page.locator('input[inputmode="numeric"]')
await nums.nth(1).fill('5') // موجودی ۵، ولی قیمت خرید خالی
await page.click('button:has-text("ذخیره")')
await page.waitForTimeout(800)
const body4 = await page.locator('body').innerText()
if (!/قیمت خرید ندارد/.test(body4)) fail('فورم اجازه داد جنس بدون قیمت خرید ثبت شود:\n' + body4.slice(0, 700))
console.log('✅ فورم جلوی ثبت جنسِ موجودی‌دار بدون قیمت خرید را می‌گیرد')
process.exit(0)
