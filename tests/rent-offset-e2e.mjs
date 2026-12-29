// Isolated IndexedDB and app. localApp blocks every external request.
import assert from 'node:assert/strict'
import { localApp } from './local-app.mjs'

const app = await localApp()
const { page } = app
const failures = []
page.on('pageerror', e => failures.push(e.message))
page.on('dialog', d => d.accept())
const button = name => page.getByRole('button', { name, exact: typeof name === 'string' })
const nav = name => page.locator('nav').getByRole('button', { name, exact: true }).click()
const state = () => page.evaluate(async () => {
  const { db } = await import('/src/db.ts')
  const { netWorth } = await import('/src/lib/networth.ts')
  const { runIntegrityCheck } = await import('/src/lib/integrity.ts')
  const { readCollections } = await import('/src/lib/customerCollections.ts')
  const { expensesForPeriod } = await import('/src/lib/fixedExpenses.ts')
  const { startOfDay } = await import('/src/lib/format.ts')
  const { cash, assets, pairs } = await netWorth()
  const persons = [...await db.customers.toArray(), ...await db.suppliers.toArray()]
  const expenses = await expensesForPeriod(startOfDay(), Date.now() + 1)
  return { balances: persons.map(p => p.balance), issues: (await runIntegrityCheck()).mismatches,
    cash, assets, pairs, receipts: (await readCollections(Date.now())).all.total,
    expenses: expenses.map(e => e.amount), sales: await db.sales.toArray(), cashRows: await db.cashMovements.toArray() }
})
try {
  await page.setViewportSize({ width: 320, height: 760 })
  const ids = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { createContract } = await import('/src/lib/fixedExpenses.ts')
    const { addOpeningDebt, addLender, giveCashToLender, addSale, setOpeningStock } = await import('/src/lib/ops.ts')
    const date = Date.now()
    const customer = await db.customers.add({ name: 'حامد', type: 'retail', balance: 0, createdAt: date })
    await addOpeningDebt('customer', customer, 'حامد', 200)
    const productId = await db.products.add({ name: 'زمرد', createdAt: date })
    const variantId = await db.variants.add({ productId, size: '', color: '', stockQty: 0, purchasePrice: 300, retailPrice: 500, wholesalePrice: 450 })
    await setOpeningStock(variantId, 4)
    await addSale({ date, customerId: customer, customerName: 'حامد', saleType: 'retail', total: 1000, paid: 0,
      lines: [{ variantId, productName: 'زمرد', size: '', color: '', qty: 2, unitPrice: 500 }] })
    await db.cashMovements.add({ date, type: 'capitalIn', amount: 5000 })
    const lender = await addLender({ name: 'احمد' })
    await giveCashToLender(lender, 'احمد', 800, date, '', 'cashLoan')
    const rent = await createContract({ place: 'دکان سوم', payee: 'حامد', category: 'کرایهٔ دکان', start: date, end: date + 86400000 * 99, total: 1500 })
    return { rent: (await db.suppliers.get(rent)).uuid, lender: (await db.suppliers.get(lender)).uuid }
  })
  const initial = await state()
  assert.deepEqual(initial.balances, [1200, -800, 0])
  assert.deepEqual(initial.issues, [])
  await nav('حساب‌ها')
  await button(/حامد.*مشتری/).click()
  await button('انتقال به کرایه').click()
  const form = page.getByRole('dialog', { name: 'انتقال قرض به کرایه' })
  await form.getByLabel('قرارداد کرایه').selectOption(ids.rent)
  const input = form.getByLabel('مبلغ انتقال به افغانی')
  const submit = button('تأیید انتقال به کرایه')
  await input.fill('1e3')
  assert(await submit.isDisabled())
  await input.fill('۱۲۰۱')
  assert(await submit.isDisabled())
  await input.fill('۱۰۰۰')
  await form.getByText(/باقی قرض پس از انتقال.*۲۰۰/).waitFor()
  await form.getByText(/باقی کرایه پس از انتقال.*۵۰۰/).waitFor()
  assert(await form.evaluate(el => el.scrollWidth <= el.clientWidth))
  await submit.click()
  await form.waitFor({ state: 'detached' })
  assert.deepEqual(await state(), { ...initial, balances: [200, -800, -1000] })
  await page.keyboard.press('Escape')
  await nav('خانه')
  await button('کرایه').click()
  await button(/دکان سوم.*حامد/).click()
  await page.getByText('انتقال از قرض حامد', { exact: true }).waitFor()
  const transferred = page.getByLabel('تفصیل پرداخت کرایه').locator('dd').nth(2)
  assert.equal(await transferred.innerText(), '۱٬۰۰۰ ؋')
  await button('پول دادیم').click()
  await page.getByLabel(/مبلغ پرداخت/).fill('150')
  await page.getByText(/طلب دکان از حامد.*۲۰۰/).waitFor()
  assert.equal(await page.getByText(/طلب دکان از احمد/).count(), 0)
  assert(await button('ثبت پرداخت نقدی').isDisabled())
  assert.deepEqual(await state(), { ...initial, balances: [200, -800, -1000] })
  await button('پول دادیم').click()
  await button('انتقال از قرض‌ها').click()
  await form.getByLabel('حساب قرض').selectOption(ids.lender)
  await input.fill('501')
  assert(await submit.isDisabled())
  await button(/تمام مبلغ قابل انتقال/).click()
  await submit.click()
  await form.waitFor({ state: 'detached' })
  assert.deepEqual(await state(), { ...initial, balances: [200, -300, -1500] })
  assert.equal(await button('انتقال از قرض‌ها').count(), 0)
  assert.equal(await transferred.innerText(), '۱٬۵۰۰ ؋')
  const result = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { deletePayment } = await import('/src/lib/ops.ts')
    const { validateBackup } = await import('/src/lib/backupValidation.ts')
    const { encodeRefs, decodeRefs } = await import('/src/lib/sync.ts')
    const { summarizeLenderAccount } = await import('/src/lib/ledger.ts')
    const { readCustomerBook } = await import('/src/lib/customerBook.ts')
    const { customerStatement } = await import('/src/lib/customerStatement.ts')
    const rows = await db.payments.toArray()
    const customer = rows.find(p => p.rentOffset && p.partyType === 'customer')
    const lender = rows.find(p => p.rentOffset && p.partyType === 'supplier')
    const summary = summarizeLenderAccount(rows, lender.partyId)
    const statement = customerStatement(await readCustomerBook(customer.partyId), Date.now())
    const backup = Object.fromEntries(await Promise.all(db.tables.map(async t => [t.name, await t.toArray()])))
    validateBackup(3, backup, false)
    backup.payments.find(p => p.rentOffset).contractSupplierId = lender.partyId
    let rejected = 0
    try { validateBackup(3, backup, false) } catch { rejected++ }
    for (const p of [customer, lender]) {
      try { await deletePayment(p.id) } catch { rejected++ }
      const encoded = await encodeRefs('payments', p)
      if (encoded.partyId || encoded.contractSupplierId) throw Error('leaked local ID')
      const decoded = await decodeRefs('payments', { ...encoded, partyId: 9999, contractSupplierId: 9999 })
      if (decoded.partyId !== p.partyId || decoded.contractSupplierId !== p.contractSupplierId) throw Error('wrong reference')
      try { await decodeRefs('payments', { ...encoded, partyUuid: 'missing' }) } catch { rejected++ }
    }
    return [rejected, summary.net, summary.cashReceived, statement.sections[0].rows.find(r => r.label.includes('بابت کرایه'))?.value]
  })
  assert.deepEqual(result, [5, -300, 0, '۱٬۰۰۰ ؋'])
  await button('برگشت انتقال به قرض').first().click()
  await page.getByText('انتقال از قرض احمد', { exact: true }).waitFor({ state: 'detached' })
  await button('برگشت انتقال به قرض').click()
  await button('برگشت انتقال به قرض').waitFor({ state: 'detached' })
  assert.equal(await transferred.innerText(), '۰ ؋')
  assert.deepEqual(await state(), initial)
  const audit = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { rentDebtors, offsetRent, undoRentOffset } = await import('/src/lib/rentOffset.ts')
    const source = (await rentDebtors())[0]
    const rent = await db.suppliers.filter(s => !!s.fixedContract).first()
    const attempts = await Promise.allSettled([offsetRent(source, rent, 100), offsetRent(source, rent, 100)])
    const posted = await db.payments.filter(p => p.rentOffset && !p.deleted).first()
    await undoRentOffset(rent, posted)
    return [attempts.filter(a => a.status === 'fulfilled').length,
      await db.payments.filter(p => p.rentOffset && p.deleted && p.cancelledAt && p.cancelledReason).count()]
  })
  assert.deepEqual(audit, [1, 3])
  assert.deepEqual(await state(), initial)
  assert.deepEqual(failures, [])
  // A warning is advisory. Two genuine installments need separate confirmations.
  const reviewed = page.getByLabel(/بررسی کردم/)
  for (const remaining of ['۱٬۴۰۰', '۱٬۳۰۰']) {
    await button('پول دادیم').click()
    await page.getByLabel(/مبلغ پرداخت/).fill('100')
    await reviewed.waitFor()
    assert(!await reviewed.isChecked())
    if (remaining === '۱٬۳۰۰') await page.getByText(/در همین قرارداد پرداختی/).waitFor()
    await reviewed.check()
    await button('ثبت پرداخت نقدی').click()
    await page.getByText('باقی کل قرارداد: ' + remaining + ' ؋', { exact: true }).waitFor()
  }
  await button('کفش دادیم').click()
  await page.getByLabel('جستجوی مدل، سایز و رنگ').fill('زمرد')
  await button(/زمرد.*سایز/).click()
  await page.getByLabel(/قیمت توافقی فی/).fill('1500')
  await button(/افزودن کفش/).click()
  await reviewed.waitFor()
  assert(await button('ثبت پرداخت با کفش').isDisabled())
  await reviewed.check()
  await button('قرض او به دکان').click()
  await reviewed.waitFor()
  assert(!await reviewed.isChecked())
  await reviewed.check()
  await button('ثبت پرداخت با کفش').click()
  await page.getByText(/طلب مازاد از شخص: ۲۰۰/).waitFor()
  const breakdown = page.getByLabel('تفصیل پرداخت کرایه')
  assert.deepEqual(await breakdown.locator('dd').allTextContents(), ['۲۰۰ ؋', '۱٬۳۰۰ ؋', '۰ ؋', '۰ ؋', '۱٬۵۰۰ ؋'])
  assert(await breakdown.evaluate(el => el.scrollWidth <= el.clientWidth))
  const after = await state()
  assert.equal(after.cash, initial.cash - 200)
  assert.equal(after.pairs, initial.pairs - 1)
  assert.deepEqual(after.balances, [1200, -800, -1700])
  assert.deepEqual(after.issues, [])
  // A fresh phone resolves both accounts by UUID. Replays and a stale upload
  // after cancellation must never apply an offset a second time.
  const replay = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { applyRemoteRow, encodeRefs } = await import('/src/lib/sync.ts')
    const source = await db.customers.add({ name: 'آزمایش', balance: 900, type: 'retail', createdAt: Date.now() })
    const rent = await db.suppliers.add({ name: 'دکان', kind: 'expenseCreditor', balance: 0,
      fixedContract: { category: 'کرایهٔ دکان', place: '۳', payee: 'آزمایش', total: 900, start: Date.now(), end: Date.now(), recordedAt: Date.now() } })
    const old = await db.payments.filter(p => p.rentOffset && p.partyType === 'customer' && p.amount === 100).first()
    const packet = await encodeRefs('payments', old)
    const partyUuid = (await db.customers.get(source)).uuid
    const contractUuid = (await db.suppliers.get(rent)).uuid
    const uuid = crypto.randomUUID()
    const data = { ...packet, uuid, partyUuid, deleted: false, cancelledAt: undefined, cancelledReason: undefined,
      rentOffset: { contractUuid, sourceUuid: partyUuid, contractName: 'دکان' } }
    const states = []
    for (const deleted of [false, false, true, false]) {
      await applyRemoteRow('payments', { uuid, deleted, data })
      states.push([(await db.customers.get(source)).balance, (await db.suppliers.get(rent)).balance])
    }
    return states
  })
  assert.deepEqual(replay, [[800, -100], [800, -100], [900, 0], [900, 0]])
  console.log('PASS rent offset: credit sale, previous debt, cash loan, limits, books, reversal, stale preview, UUID refs, backup and unchanged cash/stock/assets/receipts')
} catch (err) {
  console.error(await page.locator('body').innerText().then(t => t.slice(-900)))
  throw err
} finally { await app.close() }
