// Synthetic local shop only. Check capital independently of assets and verify no postings are made.
import assert from 'node:assert/strict'
import { businessSnapshot, localApp } from './local-app.mjs'
import { contrastFailures } from './contrast.mjs'

const app = await localApp()
const { page } = app
const errors = []
page.on('pageerror', e => errors.push(e.message))
const title = 'دارایی ما از کجا آمده؟'
const dialog = name => page.getByRole('dialog', { name, exact: true })
const sheet = dialog(title)
const button = (name, root = sheet) => root.getByRole('button', { name, exact: typeof name === 'string' })
const read = () => page.evaluate(async () => (await import('/src/lib/accountReview.ts')).readAssetOrigins())

try {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.clock.setFixedTime(new Date(2026, 8, 29, 14))
  await button(/^دارایی خالص تجارت/, page).click()
  const worth = dialog('دارایی خالص تجارت')
  await button(title, worth).click()
  await sheet.getByText(/تاریخ شروع سال مالی باید معلوم باشد/).waitFor()
  await button('بستن').click()

  const owner = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { startOfDay, addCalendarDays } = await import('/src/lib/format.ts')
    const { addCapital, addLender, addLoan, convertLoanToCapital, addPurchase, addSale,
      addExpense, addPartnerWithdrawal, recordPriorContractPayment } = await import('/src/lib/ops.ts')
    const { createContract } = await import('/src/lib/fixedExpenses.ts')
    const date = Date.now(), start = startOfDay()
    await db.settings.put({ key: 'partnershipStart', value: start })
    await db.cashMovements.add({ date: start - 2, type: 'openingSet', amount: 95000 })
    await db.cashMovements.add({ date: start - 1, type: 'capitalIn', amount: 5000, partnerName: 'مالک' })
    await db.cashMovements.add({ date, type: 'capitalIn', amount: 1200, deleted: true, partnerName: 'مالک' })
    const owner = await db.suppliers.add({ name: 'مالک', kind: 'partner', balance: 0, capital: 100000, share: 100 })
    await addCapital(owner, 'مالک', 5000)
    const lender = await addLender({ name: 'سلیم' })
    await addLoan(lender, 'سلیم', 10000)
    await convertLoanToCapital(lender, 20)
    const supplierId = await db.suppliers.add({ name: 'علی', balance: 0 })
    const customerId = await db.customers.add({ name: 'احمد', balance: 0 })
    const productId = await db.products.add({ name: 'کوهستان', createdAt: date })
    const variantId = await db.variants.add({ productId, size: '', color: '', stockQty: 0,
      purchasePrice: 500, retailPrice: 1000, wholesalePrice: 900 })
    const item = { variantId, productName: 'کوهستان', size: '', color: '' }
    await addPurchase({ date, supplierId, supplierName: 'علی', total: 5000, paid: 2000,
      lines: [{ ...item, qty: 10, unitCost: 500 }] })
    await addSale({ date, saleType: 'retail', customerId, customerName: 'احمد', total: 2000, paid: 1200,
      lines: [{ ...item, qty: 2, unitPrice: 1000 }] })
    await createContract({ start, end: addCalendarDays(start, 364), total: 36500,
      place: 'دکان', payee: 'کریم', category: 'کرایهٔ دکان' })
    const contract = await db.suppliers.filter(s => !!s.fixedContract).first()
    await recordPriorContractPayment(contract.id, 300, null, 'کفش قبلی', 'goods')
    await addExpense({ date, categoryName: 'برق', type: 'business', amount: 200 })
    await addExpense({ date, categoryName: 'خانه', type: 'home', amount: 40 }, 'مالک')
    await addPartnerWithdrawal('مالک', 60)
    return owner
  })
  const before = await businessSnapshot(page)
  const { assets, period: p } = await read()
  assert.deepEqual([assets, p.opening, p.added, p.adjustment, p.profit, p.draws, p.expected, p.difference],
    [115900, 100000, 15000, 300, 700, 100, 115900, 0])
  await button(title, worth).click()
  await sheet.getByText('دارایی فعلی با حساب سرمایه برابر است.').waitFor()
  assert.equal(await sheet.getByText('۱۱۵٬۹۰۰ ؋', { exact: true }).count(), 2)
  assert.ok(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth))
  for (const theme of ['light', 'dark', 'sun']) {
    await page.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
    await page.waitForTimeout(350)
    assert.deepEqual(await contrastFailures(page), [], theme)
    if (theme === 'light' && process.env.ORIGINS_CAPTURE) await page.screenshot({ path: process.env.ORIGINS_CAPTURE })
  }
  for (const [label, pattern, items] of [
    ['سرمایهٔ اول دوره', /سرمایهٔ اول دوره ۱۰۰٬۰۰۰/, ['۱۰۵٬۰۰۰ ؋', 'تبدیل قرض به سرمایه']],
    ['سرمایهٔ اضافه‌شده', /سرمایهٔ اضافه‌شده ۱۵٬۰۰۰/, ['تبدیل قرض به سرمایه', 'سرمایهٔ نقدی', 'سلیم']],
    ['مفاد خالص', /مفاد خالص ۷۰۰/, ['کرایهٔ دکان', 'برق']],
    ['برداشت و مصارف شخصی', /برداشت و مصارف شخصی/, ['خانه', 'برداشت نقدی']]
  ]) {
    await button(pattern).click()
    for (const item of items) await dialog(label).getByText(item, { exact: true }).first().waitFor()
    await button('بستن', dialog(label)).click()
  }
  assert.deepEqual(await businessSnapshot(page), before)
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    await db.cashMovements.where('type').equals('openingSet').modify({ amount: 94900 })
  })
  await sheet.getByText(/دارایی فعلی ۱۰۰ ؋ کمتر/).waitFor()
  assert.equal((await read()).period.profit, 700)
  await page.evaluate(async id => {
    const { db } = await import('/src/db.ts')
    await db.suppliers.update(id, { capital: 3000 })
  }, owner)
  await sheet.getByText(/سرمایهٔ اول دوره معلوم نیست/).waitFor()
  assert.equal((await read()).period.opening, null)
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    await db.settings.put({ key: 'partnershipClosedThrough', value: Date.now() + 1 })
  })
  assert.equal((await read()).period, null)
  await page.clock.setFixedTime(new Date(2026, 8, 30, 14))
  const next = await read()
  assert.deepEqual([next.period.added, next.period.draws, next.period.profit], [0, 0, -100])
  assert.deepEqual(errors, [])
  console.log('PASS asset origins, opening capital, cash, conversion, rent, profit, draws, gaps, period cutoff and read-only mobile UI')
} finally {
  await app.close()
}
