// Local, disposable fixtures. The report must leave all postings and audit data untouched.
import assert from 'node:assert/strict'
import { businessSnapshot, localApp } from './local-app.mjs'

const app = await localApp()
const { page } = app
const errors = []
page.on('pageerror', e => errors.push(e.message))
const dialog = name => page.getByRole('dialog', { name, exact: true })
const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
const title = 'راپور هفته‌وار قرض‌ها'
const sheet = dialog(title)

try {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.clock.setFixedTime(new Date('2026-09-29T08:00:00Z'))
  const setup = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { setOpeningStock, addSale, addPayment, cashBalance } = await import('/src/lib/ops.ts')
    const { createCustomerGoodsReceipt } = await import('/src/lib/customerGoodsReceiptOps.ts')
    await db.settings.put({ key: 'cachedProfile', value: { role: 'owner' } })
    await db.settings.put({ key: 'goodsReceiptCompatibilityAcknowledged', value: true })
    const customerId = await db.customers.add({ name: 'حامد', type: 'retail', balance: 0, createdAt: Date.now() })
    const productId = await db.products.add({ name: 'زمرد', createdAt: Date.now() })
    const variantId = await db.variants.add({ productId, size: '', color: '', stockQty: 0, purchasePrice: 300, retailPrice: 500, wholesalePrice: 450 })
    await setOpeningStock(variantId, 6)
    const sell = (date, total, paid) => addSale({ date, customerId, customerName: 'حامد', saleType: 'retail', total, paid,
      lines: [{ variantId, productName: 'زمرد', size: '', color: '', qty: 1, unitPrice: total }] })
    const midnight = Date.parse('2026-09-25T19:30:00Z') // Saturday 00:00 in Kabul
    await sell(midnight - 1, 10000, 0)
    await sell(midnight, 100000, 20000)
    await sell(Date.now(), 500, 500)
    await addPayment({ date: Date.now(), partyType: 'customer', partyId: customerId, partyName: 'حامد', amount: 48000 })
    const wholesaleId = await db.customers.add({ name: 'کریم', type: 'wholesale', balance: 0, createdAt: Date.now() })
    for (const [date, total] of [[midnight - 1, 7000], [midnight, 3000]]) {
      await addSale({ date, customerId: wholesaleId, customerName: 'کریم', saleType: 'wholesale', total, paid: 0,
        lines: [{ variantId, productName: 'زمرد', size: '', color: '', qty: 1, unitPrice: total }] })
    }
    await addPayment({ date: Date.now(), partyType: 'customer', partyId: wholesaleId, partyName: 'کریم', amount: 5000 })
    await createCustomerGoodsReceipt({
      receiptUuid: crypto.randomUUID(), date: Date.now(), customerId, destination: 'warehouse',
      lines: [{ lineUuid: crypto.randomUUID(), productName: 'بهار', size: '40', color: 'سیاه', qty: 2, unitCost: 1000 }]
    })
    return [await cashBalance(), (await db.variants.get(variantId)).stockQty, (await db.customers.get(customerId)).balance]
  })
  assert.deepEqual(setup, [73500, 1, 40000])
  const before = await businessSnapshot(page)
  await button('حساب‌ها', page.locator('nav')).click()
  await button('پیگیری قرض‌ها').click()
  await button('بیشتر', dialog('لست امروز من')).click()
  await button(/راپور هفته‌وار قرض‌ها.*۵۵٬۰۰۰/, dialog('بیشتر')).click()
  await sheet.getByText('۲۸٬۰۰۰ ؋ زیاد شد').waitFor()
  await button(/قرض تازه از فروش ۸۳٬۰۰۰/, sheet).waitFor()
  await button(/وصول قرض ۵۵٬۰۰۰/, sheet).waitFor()
  await sheet.getByText('۴۵٬۰۰۰ ؋', { exact: true }).waitFor()
  await button('عمده', sheet).click()
  await sheet.getByText('۲٬۰۰۰ ؋ کم شد').waitFor()
  await sheet.getByText('۷٬۰۰۰ ؋', { exact: true }).waitFor()
  await sheet.getByText('نقد ۵٬۰۰۰ ؋ · جنس ۰ ؋').waitFor()
  await button(/قرض تازه از فروش ۳٬۰۰۰/, sheet).waitFor()
  await button(/وصول قرض ۵٬۰۰۰/, sheet).click()
  await dialog('وصول قرض').getByText('کریم').waitFor()
  assert.equal(await dialog('وصول قرض').getByText('حامد').count(), 0)
  await button('بستن', dialog('وصول قرض')).click()
  await button('پرچون', sheet).click()
  await sheet.getByText('۳۰٬۰۰۰ ؋ زیاد شد').waitFor()
  await button(/قرض تازه از فروش ۸۰٬۰۰۰/, sheet).waitFor()
  await button(/وصول قرض ۵۰٬۰۰۰/, sheet).waitFor()
  await sheet.getByText('نقد ۴۸٬۰۰۰ ؋ · جنس ۲٬۰۰۰ ؋').waitFor()
  await sheet.getByText('۴۰٬۰۰۰ ؋', { exact: true }).waitFor()
  assert.ok(await button('هفتهٔ بعد', sheet).isDisabled())
  assert.ok(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth))
  if (process.env.WEEKLY_SCREENSHOT) {
    await sheet.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
    await page.screenshot({ path: process.env.WEEKLY_SCREENSHOT })
  }
  await button(/وصول قرض ۵۰٬۰۰۰/, sheet).click()
  const details = dialog('وصول قرض')
  await details.getByText(/کفش/).waitFor()
  assert.equal(await details.getByText('حامد').count(), 2)
  assert.equal(await details.getByText('کریم').count(), 0)
  await button('بستن', details).click()
  await button('هفتهٔ پیش', sheet).click()
  await sheet.getByText('۱۰٬۰۰۰ ؋ زیاد شد').waitFor()
  await button('عمده', sheet).click()
  await sheet.getByText('۷٬۰۰۰ ؋ زیاد شد').waitFor()
  await button('پرچون', sheet).click()
  await button(/وصول قرض ۰/, sheet).waitFor()
  await button('هفتهٔ پیش', sheet).click()
  await sheet.getByText('تغییر نکرد').waitFor()
  await button('هفتهٔ بعد', sheet).click()
  await sheet.getByText('۱۰٬۰۰۰ ؋ زیاد شد').waitFor()
  await button('این هفته', sheet).click()
  await sheet.getByText('۳۰٬۰۰۰ ؋ زیاد شد').waitFor()
  await button('همه', sheet).click()
  await sheet.getByText('۲۸٬۰۰۰ ؋ زیاد شد').waitFor()
  for (const d of [sheet, dialog('بیشتر'), dialog('لست امروز من')]) await button('بستن', d).click()
  await button(/رسیدهای مشتریان/).click()
  await button(title, dialog('رسیدهای مشتریان')).click()
  await sheet.getByText('۲۸٬۰۰۰ ؋ زیاد شد').waitFor()
  await button('پرچون', sheet).click()
  await sheet.getByText('۳۰٬۰۰۰ ؋ زیاد شد').waitFor()
  assert.deepEqual(await businessSnapshot(page), before)

  const result = await page.evaluate(async () => {
    const { weeklyDebt } = await import('/src/lib/weeklyDebt.ts')
    const { shopDay } = await import('/src/lib/paymentPromise.ts')
    const date = Date.now()
    const payment = (amount, fields = {}) => ({ date, partyType: 'customer', partyId: 1, amount, ...fields })
    const report = weeklyDebt({
      customers: [{ id: 1, balance: 100 }, { id: 2, balance: -200 }, { id: 3, balance: 0 }],
      payments: [payment(-1000, { via: 'opening' }), payment(300, { via: 'rent', rentOffset: {} }),
        payment(200, { via: 'goods', consumption: { item: 'آرد' }, cashDelta: 0 }), payment(100, { deleted: true }),
        payment(250, { directPayment: { route: 'customerCash' } }),
        payment(150, { directPayment: { route: 'customerToSupplier' } }),
        payment(50, { goodsReceipt: { status: 'active', receiptUuid: 'pending' } }),
        payment(250, { date: date + 86400000 }), payment(500, { partyId: 2 }), payment(400, { partyId: 3 })],
      sales: [{ date, directTrade: {}, customerId: 1, total: 400, paid: 0, lines: [] }], ready: new Set(), returns: ['reduceDebt', 'cashRefund'].map(settlement =>
        ({ date, kind: 'customer', partyId: 1, amount: 100, settlement, lines: [] }))
    }, shopDay(), 0)
    const { credit, received, other, opening, closing, change, pending } = report
    return [credit.total, received.total, opening, closing, change, pending,
      credit.total - received.total + other.reduce((n, row) => n + row.total, 0), other.map(r => r.total)]
  })
  assert.deepEqual(result, [0, 1100, 700, 350, -350, true, -350, [1000, -100, -300, 400, -250, -150, 200, -50]])
  assert.deepEqual(errors, [])
  console.log('Weekly debt, retail and wholesale books, Kabul boundaries, receipt details, reconciliation and read-only checks passed.')
} finally {
  await app.close()
}
