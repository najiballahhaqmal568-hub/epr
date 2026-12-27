import assert from 'node:assert/strict'
import { localApp } from './local-app.mjs'

const app = await localApp()
const { page } = app
const errors = []
page.on('pageerror', e => errors.push(e.message))
const button = (name, scope = page) => scope.getByRole('button', { name })
const dialog = name => page.getByRole('dialog', { name, exact: true })
try {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.clock.setFixedTime(new Date('2026-03-23T10:00:00Z'))
  await page.getByRole('heading', { name: 'خانه' }).waitFor()
  const before = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { addPayment, addOpeningDebt, cashBalance } = await import('/src/lib/ops.ts')
    const { createCustomerGoodsReceipt } = await import('/src/lib/customerGoodsReceiptOps.ts')
    await db.settings.put({ key: 'cachedProfile', value: { role: 'owner' } })
    await db.settings.put({ key: 'goodsReceiptCompatibilityAcknowledged', value: true })
    const ahmad = await db.customers.add({ name: 'احمد', type: 'retail', balance: 0 })
    const ali = await db.customers.add({ name: 'علی', type: 'wholesale', balance: 0 })
    await addOpeningDebt('customer', ahmad, 'احمد', 10000)
    await addOpeningDebt('customer', ali, 'علی', 5000)
    const cash = (partyId, partyName, amount, date) => addPayment({ partyType: 'customer', partyId, partyName, amount, date })
    await cash(ahmad, 'احمد', 1300, new Date(2026, 2, 20, 11).getTime())
    await cash(ahmad, 'احمد', 2200, Date.now())
    await cash(ali, 'علی', 900, Date.now())
    await createCustomerGoodsReceipt({
      receiptUuid: crypto.randomUUID(), date: Date.now(), customerId: ahmad, destination: 'warehouse',
      lines: [{ lineUuid: crypto.randomUUID(), productName: 'بهار', size: '40', color: 'سیاه', qty: 2, unitCost: 600 }]
    })
    return [await cashBalance(), (await db.variants.toArray())[0].stockQty, await db.payments.count()]
  })
  assert.deepEqual(before, [4400, 2, 6])
  await page.locator('nav').getByText('حساب‌ها').click()
  await button(/رسیدهای مشتریان/).click()
  const all = dialog('رسیدهای مشتریان')
  await all.getByText('۵٬۶۰۰ ؋', { exact: true }).waitFor()
  await all.getByText('۹٬۴۰۰ ؋', { exact: true }).waitFor()
  await all.getByText('۳٬۰۰۰ ؋ بیشتر', { exact: true }).waitFor()
  await all.getByText('با کفش · ۱٬۲۰۰ ؋', { exact: true }).waitFor()
  assert.equal(await all.evaluate(el => el.scrollWidth <= el.clientWidth), true)
  await button(/^حمل/, all).click()
  const hamal = dialog('رسیدهای حمل ۱۴۰۵')
  await hamal.getByText('۳ سند · ۴٬۳۰۰ ؋').waitFor()
  assert.equal(await hamal.getByRole('listitem').count(), 3)
  await hamal.getByText('علی', { exact: true }).waitFor()
  await hamal.getByText(/کفش · ۲ جوره/).waitFor()
  await button('بستن', hamal).click()
  await all.getByLabel('سال رسیدها').selectOption('1404')
  await button(/^حوت/, all).click()
  const hoot = dialog('رسیدهای حوت ۱۴۰۴')
  await hoot.getByText('۱ سند · ۱٬۳۰۰ ؋').waitFor()
  await button('بستن', hoot).click()
  await button(/^ثور/, all).click()
  const empty = dialog('رسیدهای ثور ۱۴۰۴')
  await empty.getByText('در این ماه رسید ثبت نشده است.').waitFor()
  await button('بستن', empty).click()
  await button('بستن', all).click()
  await page.getByText('افزودن و مدیریت حساب‌ها').click()
  await button(/^مشتریان$/).click()
  await button(/رسیدهای مشتریان/).waitFor()
  await button(/احمد/).click()
  await button(/رسیدهای این مشتری/).click()
  const single = dialog('رسیدهای احمد')
  await single.getByText('۴٬۷۰۰ ؋', { exact: true }).waitFor()
  await button(/^حمل/, single).click()
  await hamal.getByText('۲ سند · ۳٬۴۰۰ ؋').waitFor()
  assert.equal(await hamal.getByText('علی', { exact: true }).count(), 0)
  assert.deepEqual(await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { cashBalance } = await import('/src/lib/ops.ts')
    return [await cashBalance(), (await db.variants.toArray())[0].stockQty, await db.payments.count()]
  }), before)
  // Backdate an existing cash receipt and verify the open report refreshes.
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { correctCustomerPayment } = await import('/src/lib/ops.ts')
    const cash = await db.payments.filter(p => p.amount === 2200).first()
    await correctCustomerPayment(cash.id, { amount: 2200, date: new Date(2026, 2, 19).getTime(), reason: 'اصلاح تاریخ' })
  })
  await hamal.getByText('۱ سند · ۱٬۲۰۰ ؋').waitFor()
  await button('بستن', hamal).click()
  await single.getByText('۴٬۷۰۰ ؋', { exact: true }).waitFor()
  await single.getByText('۳٬۵۰۰ ؋', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS: customer receipts on mobile, cash, goods, month/year boundaries, names, personal scope and read-only totals')
} catch (e) {
  console.error(errors, (await page.locator('body').innerText()).slice(-900))
  throw e
} finally { await app.close() }
