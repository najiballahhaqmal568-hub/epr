// Disposable local shop. No production records or external requests.
import assert from 'node:assert/strict'
import { businessSnapshot, localApp } from './local-app.mjs'
import { contrastFailures } from './contrast.mjs'

const app = await localApp()
const { page } = app
const errors = []
page.on('pageerror', error => errors.push(error.message))
const review = () => page.evaluate(async () => (await import('/src/lib/accountReview.ts')).runAccountReview())
const click = name => page.getByRole('button', { name, exact: true }).click()
try {
  await page.setViewportSize({ width: 320, height: 780 })
  await page.clock.setFixedTime(new Date(2026, 8, 29, 14))
  assert.equal((await review()).capital, null)
  const ids = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { startOfDay, addCalendarDays } = await import('/src/lib/format.ts')
    const { addPurchase, addSale, addExpense, addPartnerWithdrawal, transferCash, deleteExpense } = await import('/src/lib/ops.ts')
    const { createContract } = await import('/src/lib/fixedExpenses.ts')
    const date = Date.now(), start = startOfDay()
    await db.settings.put({ key: 'partnershipStart', value: start })
    await db.cashMovements.add({ date: start - 1, type: 'openingSet', amount: 100000 })
    await db.suppliers.add({ name: 'مالک', kind: 'partner', balance: 0, share: 100, capital: 100000 })
    const supplierId = await db.suppliers.add({ name: 'علی', balance: 0 })
    const customerId = await db.customers.add({ name: 'احمد', balance: 0 })
    const productId = await db.products.add({ name: 'کوهستان', createdAt: date })
    const variantId = await db.variants.add({ productId, size: '42', color: 'سیاه', stockQty: 0,
      purchasePrice: 500, retailPrice: 1000, wholesalePrice: 900, lowStock: 1 })
    const item = { variantId, productName: 'کوهستان', size: '42', color: 'سیاه' }
    await addPurchase({ date, supplierId, supplierName: 'علی', total: 5000, paid: 2000,
      lines: [{ ...item, qty: 10, unitCost: 500 }] })
    await addSale({ date, saleType: 'retail', customerId, customerName: 'احمد', total: 2000, paid: 1200,
      lines: [{ ...item, qty: 2, unitPrice: 1000 }] })
    await createContract({ start, end: addCalendarDays(start, 364), total: 36500,
      place: 'دکان', payee: 'کریم', category: 'کرایهٔ دکان' })
    await addExpense({ date, categoryName: 'برق', type: 'business', amount: 200,
      cashPaid: 50, creditAmount: 150, creditorId: supplierId })
    await addExpense({ date, categoryName: 'خانه', type: 'home', amount: 40 }, 'مالک')
    await addPartnerWithdrawal('مالک', 60)
    await deleteExpense(await addExpense({ date, categoryName: 'لغو', type: 'business', amount: 500 }))
    await transferCash('دکان', 'خانه', 300)
    return { variantId, customerId, supplierId }
  })
  const clean = await review()
  assert.equal(clean.issueCount, 0, JSON.stringify(clean))
  assert.equal(clean.worth.assets, 100600)
  assert.equal(clean.capital.profit, 700)
  assert.equal(clean.capital.draws, 100)
  assert.equal(clean.capital.difference, 0)
  assert.ok(clean.cash.checked >= 6)

  // Break only one linked receipt. It is not an auto-fixable inventory/debt error.
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    await db.cashMovements.where('type').equals('sale').modify({ deleted: true })
  })
  const missing = await review()
  assert.equal(missing.capital.difference, -1200)
  assert.equal(missing.mismatches.length, 0)
  assert.match(missing.cash.issues.join(' '), /فروش احمد.*۱٬۲۰۰ ؋.*پیدا نشد/)
  const before = await businessSnapshot(page)
  await page.reload()
  await click('دیدن بررسی صحت حساب‌ها')
  const summary = page.getByRole('region', {name:'نتیجهٔ بررسی حساب‌ها'})
  await summary.getByText(/دارایی خالص ۱٬۲۰۰ ؋ کمتر/).waitFor()
  assert.equal(await page.getByRole('button', {name:/برابر کردن/}).count(), 0)
  assert.deepEqual(await businessSnapshot(page), before)
  await click('برگشت')
  await click('بررسی مالی دکان')
  await click('بررسی صحت حساب‌ها')
  await summary.waitFor()
  await page.evaluate(async ids => {
    const { db } = await import('/src/db.ts')
    await db.cashMovements.where('type').equals('sale').modify({ deleted: false, amount: 1100 })
    await db.variants.update(ids.variantId, { stockQty: 12 })
    await db.customers.update(ids.customerId, { balance: 900 })
    await db.suppliers.update(ids.supplierId, { balance: 3200 })
  }, ids)
  const altered = await businessSnapshot(page)
  await click('اجرای کنترل')
  await summary.getByText(/دارایی خالص ۱٬۹۵۰ ؋ بیشتر/).waitFor()
  await page.getByText('تفاوت ۴ جوره بیشتر').waitFor()
  await page.getByText('تفاوت ۱۰۰ ؋ بیشتر').waitFor()
  await page.getByText('تفاوت ۵۰ ؋ بیشتر').waitFor()
  assert.match(await summary.innerText(), /فروش احمد.*در سند ۱٬۲۰۰ ؋ و در صندوق ۱٬۱۰۰ ؋/)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  assert.deepEqual(await businessSnapshot(page), altered)
  await page.waitForTimeout(350)
  if (process.env.REVIEW_CAPTURE) await page.screenshot({path: process.env.REVIEW_CAPTURE, fullPage: true})
  for (const theme of ['light', 'dark', 'sun']) {
    await page.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
    await page.waitForTimeout(280)
    assert.deepEqual(await contrastFailures(page, 'section[aria-label="نتیجهٔ بررسی حساب‌ها"]'), [], theme)
  }
  page.once('dialog', dialog => dialog.accept())
  await click('برابر کردن ارقام گدام و اشخاص با اسناد')
  await summary.getByText(/دارایی خالص ۱۰۰ ؋ کمتر/).waitFor()
  const repaired = await businessSnapshot(page)
  assert.deepEqual(repaired.cashMovements, altered.cashMovements)
  for (const table of ['sales', 'purchases', 'expenses', 'payments', 'adjustments', 'returns']) {
    assert.deepEqual(repaired[table], altered[table])
  }
  assert.deepEqual((await review()).mismatches, [])
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { recordPriorContractPayment } = await import('/src/lib/ops.ts')
    const contract = await db.suppliers.filter(row => !!row.fixedContract).first()
    await db.cashMovements.where('type').equals('sale').modify({amount: 1200})
    await recordPriorContractPayment(contract.id, 300, null, 'کفش قبلی', 'goods')
  })
  const prior = await review()
  assert.equal(prior.capital.adjustment, 300)
  assert.equal(prior.capital.profit, 700)
  assert.equal(prior.issueCount, 0, JSON.stringify(prior))
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const purchase = await db.purchases.toCollection().first()
    await db.sales.toCollection().modify({cashPostingUuid:purchase.cashPostingUuid})
    await db.cashMovements.where('type').equals('transfer').filter(m => m.amount < 0).modify({deleted:true})
  })
  const broken = await review()
  assert.match(broken.cash.issues.join(' '), /انتقال صندوق خانه/)
  assert.match(broken.cash.issues.join(' '), /یک حرکت صندوق به چند سند/)
  assert.deepEqual(errors, [])
  console.log('PASS account review: automatic alert, books, cash, rent, capital, mixed expenses, reversals, transfers, privacy and repair scope')
} finally { await app.close() }
