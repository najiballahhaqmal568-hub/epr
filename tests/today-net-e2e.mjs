// Synthetic shop, disposable database and loopback-only browser.
import assert from 'node:assert/strict'
import { businessSnapshot, localApp } from './local-app.mjs'

const app = await localApp()
const { page, origin } = app
const errors = []
page.on('pageerror', error => errors.push(error.message))
const text = async locator => (await locator.innerText()).replace(/\s+/g, ' ')

try {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.clock.setFixedTime(new Date(2026, 8, 29, 19))
  const variantId = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { addCalendarDays, startOfDay } = await import('/src/lib/format.ts')
    const { createContract } = await import('/src/lib/fixedExpenses.ts')
    const { addExpense, payExpenseCreditorCash, setOpeningStock } = await import('/src/lib/ops.ts')
    const today = startOfDay(Date.now())
    const yesterday = addCalendarDays(today, -1)
    await db.settings.put({ key: 'partnershipStart', value: yesterday })
    await db.cashMovements.add({ date: yesterday, type: 'capitalIn', amount: 50000 })
    await db.suppliers.bulkAdd([
      { kind: 'partner', name: 'مالک', share: 100, balance: 0 },
      { kind: 'partner', name: 'احمد', share: 20, balance: 0, profitShareStart: yesterday,
        shareHistory: [{ from: today, previous: 10, share: 20, recordedAt: Date.now() }] }
    ])
    const productId = await db.products.add({ name: 'کوهستان', createdAt: yesterday })
    const id = await db.variants.add({ productId, size: '42', color: 'سیاه', stockQty: 0,
      purchasePrice: 2400, retailPrice: 3000, wholesalePrice: 2900, lowStock: 1 })
    await setOpeningStock(id, 20)
    const period = { start: today, end: addCalendarDays(today, 364) }
    const shop = await createContract({ ...period, place: 'دکان', payee: 'علی', category: 'کرایهٔ دکان', total: 182500 })
    await createContract({ ...period, place: 'گدام', payee: 'کریم', category: 'کرایهٔ گدام', total: 73000 })
    await payExpenseCreditorCash(shop, 5000)
    await addExpense({ date: yesterday, categoryName: 'برق', amount: 400, type: 'business' })
    await addExpense({ date: Date.now(), categoryName: 'برق', amount: 800, type: 'business' })
    await addExpense({ date: Date.now(), categoryName: 'خانه', amount: 300, type: 'home' }, 'احمد')
    await addExpense({ date: Date.now(), categoryName: 'شخصی', amount: 100, type: 'personal' }, 'احمد')
    return id
  })
  await page.goto(origin + '/?ui-preview=1', { waitUntil: 'domcontentloaded' })
  const card = page.getByRole('button', { name: /فروش امروز .* از کجا آمد/ })
  const details = page.getByRole('dialog', { name: 'فروش امروز از کجا آمد' })
  await card.getByText('زیان خالص امروز').waitFor()
  assert.match(await text(card), /زیان خالص امروز\s*۱٬۵۰۰ ؋/)
  await card.click()
  await details.getByText('سهم شرکا از حساب امروز').waitFor()
  const loss = await text(details)
  assert.match(loss, /کرایهٔ دکان\s*−۵۰۰ ؋/)
  assert.match(loss, /کرایهٔ گدام\s*−۲۰۰ ؋/)
  assert.match(loss, /سایر مصارف تجارت\s*−۸۰۰ ؋/)
  assert.match(loss, /احمد · ۲۰٪\s*۳۰۰ ؋ زیان/)
  assert.match(loss, /مالک · ۸۰٪\s*۱٬۲۰۰ ؋ زیان/)
  await page.keyboard.press('Escape')
  await details.waitFor({ state: 'hidden' })

  await page.evaluate(async variantId => {
    const { addSale } = await import('/src/lib/ops.ts')
    const line = { variantId, productName: 'کوهستان', size: '42', color: 'سیاه', qty: 10, unitPrice: 3000 }
    await addSale({ date: Date.now(), saleType: 'retail', lines: [line], total: 30000, paid: 30000 })
  }, variantId)
  await card.getByText('مفاد خالص امروز').waitFor()
  assert.match(await text(card), /مفاد خالص امروز\s*۴٬۵۰۰ ؋/)
  const before = await businessSnapshot(page)
  await card.click()
  await details.getByText('تفصیل سایر مصارف').click()
  const profit = await text(details)
  assert.match(profit, /مفاد فروش پیش از مصارف\s*۶٬۰۰۰ ؋/)
  assert.match(profit, /برق\s*۸۰۰ ؋/)
  assert.match(profit, /مفاد خالص امروز\s*۴٬۵۰۰ ؋/)
  assert.match(profit, /احمد · ۲۰٪\s*۹۰۰ ؋ مفاد/)
  assert.match(profit, /مالک · ۸۰٪\s*۳٬۶۰۰ ؋ مفاد/)
  assert.equal(await details.evaluate(el => el.scrollWidth > el.clientWidth), false)
  await page.keyboard.press('Escape')
  await details.waitFor({ state: 'hidden' })
  await page.getByRole('region', { name: 'پیام این ساعت' }).getByRole('button', { name: 'بستن روز' }).click()
  const closing = page.getByRole('dialog', { name: /بستن روز|خلاصه/ })
  await closing.getByText('مفاد خالص امروز').waitFor()
  assert.match(await text(closing), /مفاد خالص امروز\s*۴٬۵۰۰ ؋/)
  assert.deepEqual(await businessSnapshot(page), before, 'viewing profit must not change any business record')
  assert.deepEqual(errors, [])
  console.log('PASS daily net: two rents, prepayment, excluded draws, no sales, profit, dated shares, day close and no writes')
} finally {
  await app.close()
}
