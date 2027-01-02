// Isolated browser with only synthetic books. Reproduce same-day reporting
// and a second withdrawal between viewing and confirming the year close.
import assert from 'node:assert/strict'
import { businessSnapshot, localApp } from './local-app.mjs'

const app = await localApp()
const { page } = app
const errors = []
page.on('pageerror', error => errors.push(error.message))
try {
  const morning = new Date(2026, 8, 21, 9).getTime()
  await page.clock.setFixedTime(new Date(2026, 8, 19, 9))
  const variant = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { setOpeningStock } = await import('/src/lib/ops.ts')
    const productId = await db.products.add({ name: 'آزمایشی', createdAt: Date.now() })
    const variantId = await db.variants.add({ productId, size: '', color: '', stockQty: 0, purchasePrice: 100, retailPrice: 200 })
    await setOpeningStock(variantId, 10)
    return variantId
  })
  await page.clock.setFixedTime(morning)
  const figures = await page.evaluate(async variantId => {
    const { db } = await import('/src/db.ts')
    const { addPartner, listPartners } = await import('/src/lib/partnership.ts')
    const { addSale, addExpense } = await import('/src/lib/ops.ts')
    const { fromDateInput, toDateInput, addCalendarDays } = await import('/src/lib/format.ts')
    const { readPartnershipPeriods } = await import('/src/lib/partnershipPeriods.ts')
    const { readAssetOrigins } = await import('/src/lib/accountReview.ts')
    const { partnerStatement, partnershipOverview } = await import('/src/lib/partnershipProfit.ts')
    const entry = addCalendarDays(Date.now(), -1)
    await db.settings.put({ key: 'partnershipStart', value: addCalendarDays(entry, -1) })
    await db.cashMovements.add({ type: 'openingSet', date: entry - 1, amount: 5000 })
    const id = await addPartner({ name: 'امین', capital: 2000, share: 40, bringsCash: true, profitShareStart: entry })
    await addSale({ date: Date.now(), saleType: 'retail', total: 2000, paid: 2000,
      lines: [{ variantId, productName: 'آزمایشی', size: '', color: '', qty: 10, unitPrice: 200 }] })
    // A date picked without a clock time is stored as noon, even before lunch.
    await addExpense({ date: fromDateInput(toDateInput(Date.now())), dateOnly: true,
      amount: 100, type: 'home', categoryName: 'خانه' }, 'امین')
    const home = await readAssetOrigins()
    const report = await readPartnershipPeriods(id)
    const overview = await partnershipOverview(await listPartners())
    const statement = await partnerStatement(overview, 0, entry, addCalendarDays(Date.now(), 0))
    return { assets: home.assets, difference: report.difference, homeDraw: home.period.draws, statementDraw: statement.personal,
      reportDraw: report.withdrawals, partner: report.owner.partnerBalance, owner: report.owner.current }
  }, variant)
  console.log('Same-day reports', figures)
  const closing = morning + 4 * 3600000
  const close = async (taken, start, yearProfit = 7000) => page.evaluate(async ({ taken, start, yearProfit }) => {
    const { settleYear } = await import('/src/lib/partnership.ts')
    try {
      return await settleYear({ choices: {}, payCash: true, yearProfit, withdrawnBy: () => taken,
        expectedShares: [400], expectedStart: start })
    } catch (error) { return { error: error.message } }
  }, { taken, start, yearProfit })
  const sameDay = await businessSnapshot(page)
  assert.match((await close(100)).error ?? '', /آخرین برداشت/)
  assert.deepEqual(await businessSnapshot(page), sameDay)
  await page.clock.setFixedTime(closing)
  await page.getByRole('button', { name: 'شراکت', exact: true }).click()
  await page.getByRole('button', { name: /حساب سال شراکت/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText(/قابل پرداخت.*۳۰۰ ؋/).waitFor()
  const confirm = dialog.getByPlaceholder('بستن سال')
  const submit = dialog.getByRole('button', { name: /بستن سال و شروع سال جدید/ })
  await confirm.fill('بستن سال')
  assert.equal(await submit.isEnabled(), true)
  const start = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { addPartnerWithdrawal } = await import('/src/lib/ops.ts')
    await addPartnerWithdrawal('امین', 50)
    return (await db.settings.get('partnershipStart')).value
  })
  await dialog.getByText(/قابل پرداخت.*۲۵۰ ؋/).waitFor()
  assert.equal(await submit.isEnabled(), false, 'confirmation must expire after a live draw')
  assert.equal(await confirm.inputValue(), '')
  const before = await businessSnapshot(page)
  const stale = await close(100, start)
  console.log('Stale confirmation', stale)
  assert.deepEqual(figures, { assets: 8900, difference: 0, homeDraw: 100, statementDraw: 100, reportDraw: 100, partner: 2300, owner: 6600 })
  assert.match(stale.error ?? '', /تغییر/)
  // Trading shares can also stay the same when the asset calculation changes.
  assert.match((await close(150, start, 6999)).error ?? '', /تغییر/)
  assert.deepEqual(await businessSnapshot(page), before)
  await confirm.fill('بستن سال')
  await submit.click()
  await dialog.getByText(/سال بسته شد/).waitFor()
  const paid = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    return (await db.cashMovements.toArray()).filter(m => m.note === 'سهم فایدهٔ سال').map(m => -m.amount)
  })
  assert.deepEqual(paid, [250])
  const closed = await businessSnapshot(page)
  assert.match((await close(150, start)).error ?? '', /تغییر/)
  assert.deepEqual(await businessSnapshot(page), closed)
  await page.clock.setFixedTime(closing + 250)
  const next = await page.evaluate(async () => {
    const { addExpense } = await import('/src/lib/ops.ts')
    const { listPartners } = await import('/src/lib/partnership.ts')
    const { partnershipOverview, partnerStatement } = await import('/src/lib/partnershipProfit.ts')
    const { runIntegrityCheck } = await import('/src/lib/integrity.ts')
    const { startOfDay } = await import('/src/lib/format.ts')
    await addExpense({ date: Date.now(), type: 'business', categoryName: 'برق', amount: 100 })
    const overview = await partnershipOverview(await listPartners())
    const statement = await partnerStatement(overview, 0, startOfDay(), startOfDay())
    return [overview.netProfit, overview.rows[0].share, statement.withdrawn, (await runIntegrityCheck()).mismatches.length]
  })
  assert.deepEqual(next, [-100, -40, 0, 0])
  assert.deepEqual(errors, [])
  console.log('PASS same-day draws, stale confirmation, actual payout and next period')
} finally {
  await app.close()
}
