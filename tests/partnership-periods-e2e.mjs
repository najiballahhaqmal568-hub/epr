// Real UI with a disposable local shop only. All external traffic blocked by localApp.
import assert from 'node:assert/strict'
import { businessSnapshot, localApp } from './local-app.mjs'
import { contrastFailures } from './contrast.mjs'

const app = await localApp()
const { page, origin } = app
const errors = []
page.on('pageerror', error => errors.push(error.message))
const title = 'قبل و بعد از شراکت'
const dialog = name => page.getByRole('dialog', { name, exact: true })
const sheet = dialog(title)
const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
const read = id => page.evaluate(async id => (await import('/src/lib/partnershipPeriods.ts')).readPartnershipPeriods(id), id)
try {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.clock.setFixedTime(new Date(2026, 11, 1, 10))
  const setup = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { addExpense, addPurchase, addSale, setOpeningStock } = await import('/src/lib/ops.ts')
    const { createContract } = await import('/src/lib/fixedExpenses.ts')
    const { startOfDay, addCalendarDays } = await import('/src/lib/format.ts')
    const entry = addCalendarDays(Date.now(), 1)
    await db.settings.put({ key: 'partnershipStart', value: new Date(2026, 6, 29).getTime() })
    await db.cashMovements.add({ type: 'openingSet', date: Date.now(), amount: 100000 })
    await db.cashMovements.add({ type: 'openingSet', date: Date.now(), amount: 10000, deleted: true })
    const productId = await db.products.add({ name: 'بهار', createdAt: Date.now() })
    const variantId = await db.variants.add({ productId, size: '', color: '', stockQty: 0, purchasePrice: 500, retailPrice: 1000 })
    await setOpeningStock(variantId, 100)
    const customerId = await db.customers.add({ name: 'احمد', type: 'retail', balance: 0 })
    const supplierId = await db.suppliers.add({ name: 'علی', balance: 0 })
    const item = { variantId, productName: 'بهار', size: '', color: '' }
    const order = await addPurchase({ date: Date.now(), supplierId, supplierName: 'علی', total: 1000,
      paid: 0, received: false, lines: [{ ...item, qty: 2, unitCost: 500 }] })
    await createContract({ start: startOfDay(), end: addCalendarDays(Date.now(), 364), total: 36500,
      place: 'دکان', payee: 'کریم', category: 'کرایهٔ دکان' })
    await addSale({ date: entry - 1, customerId, customerName: 'احمد', saleType: 'retail', total: 2000,
      paid: 1200, lines: [{ ...item, qty: 2, unitPrice: 1000 }] })
    await addExpense({ date: Date.now(), amount: 1500, type: 'business', categoryName: 'برق' })
    await addExpense({ date: Date.now(), amount: 100, type: 'home', categoryName: 'خانه' })
    return { order, item, entry, customerId }
  })
  await page.clock.setFixedTime(new Date(2026, 11, 2, 12))
  const id = await page.evaluate(async ({ order, item, entry, customerId }) => {
    const { addPartner } = await import('/src/lib/partnership.ts')
    const { addPartnerWithdrawal, addPayment, addExpense, receivePurchase, addSale } = await import('/src/lib/ops.ts')
    const id = await addPartner({ name: 'سلیم', capital: 40000, share: 40, bringsCash: true, profitShareStart: entry })
    await receivePurchase(order)
    await addPayment({ date: Date.now(), partyType: 'customer', partyId: customerId, partyName: 'احمد', amount: 800 })
    await addSale({ date: entry, saleType: 'retail', total: 10000, paid: 10000,
      lines: [{ ...item, qty: 10, unitPrice: 1000 }] })
    await addExpense({ date: Date.now(), amount: 500, type: 'home', categoryName: 'خانه' }, null)
    await addPartnerWithdrawal('سلیم', 200)
    return id
  }, setup)
  await page.goto(origin + '/?ui-preview=1', { waitUntil: 'domcontentloaded' })
  const original = await businessSnapshot(page)
  const report = await read(id)
  const { worth, before, after, owner } = report
  assert.deepEqual([worth.cash, worth.stock, worth.inTransit, worth.receivables, worth.payables, worth.assets],
    [99600, 49000, 1000, 800, 1100, 149300])
  assert.deepEqual(before.rows, [{ name: 'مالک', rate: 100, amount: -600 }])
  assert.deepEqual(after.rows, [{ name: 'سلیم', rate: 40, amount: 1960 }, { name: 'مالک', rate: 60, amount: 2940 }])
  assert.deepEqual([report.added, report.withdrawals, report.current, report.difference], [40000, 700, 193500, 0])
  assert.deepEqual([owner.gross, owner.debt, owner.partnerBalance, owner.current], [194700, 1200, 41760, 151740])
  assert.equal(owner.gross - owner.debt - owner.partnerBalance, owner.current)
  assert.deepEqual([report.priorDraws, report.withdrawals], [100, 700])
  await button(/^دارایی خالص تجارت/).click()
  await button('دارایی ما از کجا آمده؟').click()
  await dialog('دارایی ما از کجا آمده؟').getByText(/فقط سرمایهٔ سلیم/).waitFor()
  await button(title).click()
  await sheet.getByText(/دارایی خالص تا ختم ۱۰ قوس ۱۴۰۵/).waitFor()
  await sheet.getByText('۱۵۱٬۷۴۰ ؋', { exact: true }).waitFor()
  const summary = root => root.getByRole('region', { name: 'خلاصهٔ شراکت' })
  const checkSummary = async root => {
    const panel = summary(root)
    await panel.getByText('باقی برای ما', { exact: true }).waitFor()
    assert.deepEqual(await panel.locator('dt:visible').allTextContents(),
      ['کل دارایی تجارت', 'قرض بالای ما', 'سهم شریک', 'باقی برای ما'])
    const visible = await panel.innerText()
    assert.match(visible, /۱۹۴٬۷۰۰ ؋.*[−-]۱٬۲۰۰ ؋.*[−-]۴۱٬۷۶۰ ؋.*۱۵۱٬۷۴۰ ؋/s)
    assert.doesNotMatch(visible, /۲٬۳۴۰ ؋|باقی سهم مالک|۶۰٪/)
  }
  await checkSummary(sheet)
  await sheet.getByText('دارایی امروز با حساب دورهٔ شراکت برابر است.').waitFor()
  assert.ok(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth))
  await page.waitForTimeout(300)
  if (process.env.PERIOD_CAPTURE) await page.screenshot({ path: process.env.PERIOD_CAPTURE })
  await summary(sheet).getByText('این حساب چطور شد؟').click()
  assert.match(await summary(sheet).innerText(), /۴٬۹۰۰ ؋.*سهم سلیم · ۴۰٪.*۱٬۹۶۰ ؋.*سهم ما · ۶۰٪.*۲٬۹۴۰ ؋/s)
  assert.match(await summary(sheet).innerText(), /۴۰٬۰۰۰ ؋.*۱٬۹۶۰ ؋.*۲۰۰ ؋.*۴۱٬۷۶۰ ؋/s)
  await sheet.getByText('جزئیات مفاد و برداشت‌های هر دو دوره').click()
  await sheet.getByText('مالک · ۱۰۰٪').waitFor()
  await sheet.getByText('مالک · ۶۰٪').waitFor()
  await sheet.getByText('سلیم · ۴۰٪', { exact: true }).waitFor()
  await sheet.getByText('این رقم از کجا آمد؟', { exact: true }).click()
  await sheet.getByText('گدام · ۹۸ جوره').waitFor()
  for (const mode of ['light', 'dark', 'sun']) {
    await page.evaluate(mode => { document.documentElement.dataset.theme = mode }, mode)
    await page.waitForTimeout(350)
    assert.deepEqual(await contrastFailures(page), [], mode)
  }
  for (const modal of [sheet, dialog('دارایی ما از کجا آمده؟'), dialog('دارایی خالص تجارت')]) await button('بستن', modal).click()
  await button('شراکت').click()
  await checkSummary(page)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.getByText(/حساب تمام دوره از/).click()
  assert.match(await page.locator('main').innerText(), /پیش از شراکت.*۶۰۰ ؋.*شروع شراکت.*۴٬۹۰۰ ؋.*تمام دورهٔ دکان.*۴٬۳۰۰ ؋/s)
  // Simulate a phone closing the report's read transaction too early.
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const originalTransaction = db.transaction.bind(db)
    window.failReads = 1
    window.reportReads = 0
    db.transaction = (mode, tables, ...rest) => {
      if (mode === 'r' && Array.isArray(tables) && tables.includes(db.syncState) &&
          tables.includes(db.settings) && tables.includes(db.sales) && !tables.includes(db.reconciliations)) {
        window.reportReads++
        if (window.failReads > 0) {
          window.failReads--
          return Promise.reject(Object.assign(new Error('Transaction committed too early.'), { name: 'PrematureCommitError' }))
        }
      }
      return originalTransaction(mode, tables, ...rest)
    }
  })
  await button(title).click()
  await sheet.getByText(/شروع سهم سلیم/).waitFor()
  assert.equal(await page.evaluate(() => window.reportReads), 2)
  await button('بستن', sheet).click()
  await page.evaluate(() => { window.failReads = 2 })
  await button(title).click()
  await sheet.getByRole('alert').waitFor()
  assert.equal(await page.locator('.error-screen').count(), 0)
  await button('خواندن دوبارهٔ راپور', sheet).click()
  await sheet.getByText('۱۵۱٬۷۴۰ ؋', { exact: true }).waitFor()
  assert.deepEqual(await businessSnapshot(page), original)
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    await db.cashMovements.add({ date: Date.now(), type: 'openingSet', amount: 70 })
  })
  await sheet.getByText(/دارایی امروز ۷۰ ؋ بیشتر/).waitFor()
  assert.equal((await read(id)).worth.assets, 149300)
  // Changing a later rate must preserve the first day's allocation and the
  // previous close. The next day's rent is a loss, split at the new rate.
  await page.clock.setFixedTime(new Date(2026, 11, 3, 12))
  await page.evaluate(async id => {
    const { setPartnerShare } = await import('/src/lib/partnership.ts')
    await setPartnerShare(id, 30, 'today')
  }, id)
  const changed = await read(id)
  assert.deepEqual(changed.after.rows, [{ name: 'سلیم', rate: null, amount: 1930 }, { name: 'مالک', rate: null, amount: 2870 }])
  assert.deepEqual([changed.worth.assets, changed.owner.current, changed.difference], [149300, 151740, 70])
  await summary(sheet).getByText('این حساب چطور شد؟').click()
  await summary(sheet).getByText('۲٬۸۷۰ ؋').waitFor()
  assert.doesNotMatch(await summary(sheet).innerText(), /۷۰٪|۶۰٪/)
  await button('بستن', sheet).click()
  await summary(page).getByText('این حساب چطور شد؟').click()
  await summary(page).getByText('۲٬۸۷۰ ؋').waitFor()
  // With a net loss, keep the same dated allocation, including the old rate.
  await page.evaluate(async () => {
    const { addExpense } = await import('/src/lib/ops.ts')
    await addExpense({ date: Date.now(), type: 'business', categoryName: 'برق', amount: 6000 })
  })
  await summary(page).getByText('نقص خالص دکان').waitFor()
  const loss = await read(id)
  assert.deepEqual([loss.owner.profit, loss.owner.ownerShare, loss.owner.partnerShare], [-1200, -1330, 130])
  assert.match(await summary(page).innerText(), /سهم ما.*۱٬۳۳۰ ؋/s)
  await page.evaluate(async entry => {
    const { db } = await import('/src/db.ts')
    await db.settings.put({ key: 'partnershipClosedThrough', value: entry })
  }, setup.entry)
  assert.equal(await read(id), null)
  assert.deepEqual(errors, [])
  console.log('PASS partnership periods, split at midnight, rent, stock, transit, cash, debt, owner and read-only access')
} finally {
  await app.close()
}
