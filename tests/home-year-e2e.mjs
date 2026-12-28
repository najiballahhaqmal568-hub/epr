// Partner details and monthly/annual results remain accessible separately from home.
// Synthetic data only; external requests blocked by localApp.
// Numbers are worked out by hand in the comments so a wrong screen cannot pass by accident.
import assert from 'node:assert/strict'
import { localApp } from './local-app.mjs'
import { contrastFailures } from './contrast.mjs'

const app = await localApp()
const { page, origin } = app
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
const text = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ')
// 29 Sep 2026 = 7 Mizan 1405. This year began 1 Hamal 1405 = 21 Mar 2026; this month began 1 Mizan = 23 Sep.
const now = new Date(2026, 8, 29, 14, 30)

try {
  await page.clock.setFixedTime(now)
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const ops = await import('/src/lib/ops.ts')
    await db.settings.bulkPut([
      { key: 'supaUrl', value: 'https://example.invalid' },
      { key: 'supaKey', value: 'synthetic-test-key' },
      { key: 'cachedProfile', value: { user_id: 'synthetic-owner', shop_id: 'synthetic-shop', role: 'owner', name: 'مالک آزمایشی' } },
      { key: 'firstDayDone', value: true }
    ])
    const productId = await db.products.add({ name: 'کوهستان', createdAt: 1 })
    const v = await db.variants.add({ productId, size: '40', color: 'سیاه', stockQty: 0, purchasePrice: 1000, retailPrice: 3000, wholesalePrice: 2500 })
    await ops.setOpeningStock(v, 100)
    const line = (qty) => [{ variantId: v, productName: 'کوهستان', size: '40', color: 'سیاه', unitPrice: 3000, qty }]
    const day = (y, m, d) => new Date(y, m, d, 11, 0).getTime()
    const cat = await db.expenseCategories.add({ name: 'کرایهٔ دکان' })
    const expense = (date, amount) => ops.addExpense({ date, categoryId: cat, categoryName: 'کرایهٔ دکان', amount, type: 'business' })
    // last year (10 Mar 2026 = 19 Hoot 1404): not in «امسال» — 5 pairs, profit 10,000
    await ops.addSale({ date: day(2026, 2, 10), saleType: 'retail', lines: line(5), total: 15000, paid: 15000 })
    // earlier this year (10 Aug 2026 = 19 Asad 1405): 10 pairs × 2,000 = 20,000 profit, rent 3,000
    await ops.addSale({ date: day(2026, 7, 10), saleType: 'retail', lines: line(10), total: 30000, paid: 30000 })
    await expense(day(2026, 7, 11), 3000)
    // this month (25 Sep 2026 = 3 Mizan): 2 pairs × 2,000 = 4,000 profit, rent 9,000 → month −5,000
    await ops.addSale({ date: day(2026, 8, 25), saleType: 'retail', lines: line(2), total: 6000, paid: 6000 })
    await expense(day(2026, 8, 26), 9000)
    await db.settings.put({ key: 'partnershipStart', value: day(2026, 2, 21) })
    await db.suppliers.bulkAdd([
      { name: 'شریک الف', kind: 'partner', balance: 0, share: 17, capital: 402000, profitShareStart: new Date(2026, 7, 10).getTime() },
      { name: 'شریک ب', kind: 'partner', balance: 0, share: 25, profitShareStart: new Date(2026, 8, 25).getTime() },
      { name: 'مالک آزمایشی', kind: 'partner', balance: 0, share: 100 }
    ])
    await ops.addExpense({ date: day(2026, 8, 27), categoryName: 'خانه', amount: 800, type: 'home' }, 'مالک آزمایشی')
  })
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  await page.getByRole('heading', { name: 'خانه', exact: true }).waitFor()

  const open = name => page.getByRole('button', { name, exact: true }).click()
  const comparison = page.getByRole('button', { name: /مقایسه با ماه گذشته و هدف ماهانه/ })
  assert.doesNotMatch(await text(page.locator('main')), /شریک الف|شریک ب|مفاد امسال/)
  await open('شراکت')
  await page.getByRole('heading', { name: 'شراکت' }).waitFor()
  const partnerA = page.getByRole('article', { name: 'شریک الف' })
  const partnerB = page.getByRole('article', { name: 'شریک ب' })
  const owner = page.getByRole('article', { name: 'مالک آزمایشی' })
  const summary = page.getByRole('region', { name: 'خلاصهٔ شراکت' })
  assert.match(await text(summary), /مجموع سرمایه ۴۰۲٬۰۰۰ ؋.*مفاد خالص تجارت ۱۲٬۰۰۰ ؋.*مجموع برداشت‌ها ۸۰۰ ؋/)
  assert.match(await text(partnerA), /۱۷٪ سهم.*از ۱۹ اسد ۱۴۰۵ تا امروز.*سهم مفاد خالص ۲٬۰۴۰ ؋.*سرمایه با مفاد باقی‌مانده ۴۰۴٬۰۴۰ ؋/)
  assert.match(await text(partnerB), /از ۳ میزان ۱۴۰۵ تا امروز.*سهم زیان خالص .{0,2}۱٬۲۵۰ ؋/)
  assert.match(await text(owner), /۵۸٪ سهم.*از ۱ حمل ۱۴۰۵ تا امروز.*سهم مفاد خالص ۱۱٬۲۱۰ ؋.*مفاد باقی‌مانده ۱۰٬۴۱۰ ؋/)
  assert.doesNotMatch(await text(partnerA), /سهم امروز|سهم این ماه|کرایه|تاریخچه/)
  const detailCheck = async (article, pattern) => {
    await article.getByRole('button', { name: 'جزئیات حساب' }).click()
    const modal = page.getByRole('dialog')
    await modal.getByText('امروز و این ماه', { exact: true }).waitFor()
    assert.match(await text(modal), pattern)
    await page.keyboard.press('Escape')
    await modal.waitFor({ state: 'hidden' })
  }
  await detailCheck(partnerA, /سهم این ماه شریک .{0,2}۸۵۰ ؋.*مفاد فروش پس از برگشتی‌ها ۲۴٬۰۰۰ ؋ مصارف تجارت با کرایه .{0,2}۱۲٬۰۰۰ ؋ مفاد خالص دوره ۱۲٬۰۰۰ ؋/)
  await detailCheck(partnerB, /مفاد فروش پس از برگشتی‌ها ۴٬۰۰۰ ؋ مصارف تجارت با کرایه .{0,2}۹٬۰۰۰ ؋ مفاد خالص دوره .{0,2}۵٬۰۰۰ ؋/)
  for (const mode of ['light', 'sun', 'dark']) {
    await page.evaluate(async (m) => (await import('/src/lib/displayMode.ts')).setDisplayMode(m), mode)
    await page.waitForTimeout(450)
    assert.deepEqual(await contrastFailures(page, 'main'), [], `year card contrast in ${mode} mode`)
  }
  await page.evaluate(async () => (await import('/src/lib/displayMode.ts')).setDisplayMode('light'))
  const capitalAccount = () => page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { netWorth } = await import('/src/lib/networth.ts')
    const partner = await db.suppliers.filter(row => row.name === 'شریک الف').first()
    const { cash, stock, loans, payables } = await netWorth()
    const receipts = await db.cashMovements.filter(row => row.type === 'capitalIn' && row.partnerName === partner.name).toArray()
    return { capital: partner.capital, balance: partner.balance, share: partner.share, cash, stock, loans, payables, receipts }
  })
  const before = await capitalAccount()
  await partnerA.getByRole('button', { name: 'افزودن سرمایه' }).click()
  const capital = page.getByRole('dialog', { name: 'سرمایه‌گذاری — شریک الف' })
  const confirmCapital = capital.getByRole('button', { name: 'ثبت', exact: true })
  await capital.waitFor()
  assert.ok(await confirmCapital.isDisabled())
  await capital.getByLabel('مبلغ نقدی *').fill('۵۰٬۰۰۰')
  await capital.getByLabel('یادداشت (اختیاری)').fill('سرمایهٔ تازهٔ آزمایشی')
  assert.match(await text(capital.getByLabel('پیش‌نمایش سرمایه')), /سرمایهٔ فعلی ۴۰۲٬۰۰۰ ؋ سرمایهٔ تازه ۵۰٬۰۰۰ ؋ سرمایه پس از ثبت ۴۵۲٬۰۰۰ ؋/)
  assert.deepEqual(await capitalAccount(), before, 'preview makes no writes')
  await confirmCapital.click()
  await capital.waitFor({ state: 'hidden' })
  const after = await capitalAccount()
  assert.deepEqual({ ...after, receipts: [] }, { ...before, receipts: [], capital: 452000, cash: before.cash + 50000 })
  assert.equal(after.receipts.length, 1)
  assert.equal(after.receipts[0].amount, 50000)
  assert.equal(after.receipts[0].date, now.getTime())
  assert.equal(after.receipts[0].box, 'دکان')
  assert.equal(after.receipts[0].note, 'سرمایهٔ تازهٔ آزمایشی')
  assert.match(await text(partnerA), /سهم مفاد خالص ۲٬۰۴۰ ؋/)

  // tap the year → the report opens on «امسال» with the same net; back returns home
  await open('برگشت')
  await open('راپورها')
  await comparison.click()
  const steps = page.getByRole('region', { name: 'مفاد قدم‌به‌قدم' })
  assert.match(await text(steps), /مفاد فروش ۴٬۰۰۰ ؋.*مصارف تجارت −۹٬۰۰۰ ؋.*مفاد خالص .{0,2}۵٬۰۰۰ ؋/)
  await page.keyboard.press('Escape')
  await steps.waitFor({ state: 'hidden' })
  await open('امسال')
  await page.getByRole('heading', { name: 'راپورها' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'امسال', exact: true }).getAttribute('aria-pressed'), 'true')
  const year = page.getByRole('region', { name: 'مفاد', exact: true })
  await year.getByText('۱۲٬۰۰۰ ؋', { exact: true }).first().waitFor()
  assert.match(await text(year), /مفاد خالص ۱۲٬۰۰۰ ؋/)
  await page.getByRole('button', { name: /جزئیات و تحلیل کامل.*بازکردن/ }).click()
  const partnerReport = page.getByRole('article', { name: 'شریک الف' })
  await partnerReport.getByRole('button', { name: 'افزودن سرمایه' }).click()
  await capital.getByText('۴۵۲٬۰۰۰ ؋').first().waitFor()
  await capital.getByRole('button', { name: 'بستن' }).click()
  await partnerReport.getByRole('button', { name: 'جزئیات حساب' }).click()
  const history = page.getByRole('dialog', { name: 'جزئیات — شریک الف' })
  await history.getByText('— سرمایهٔ تازهٔ آزمایشی').waitFor()
  await history.getByRole('button', { name: 'بستن' }).click()
  await page.getByRole('button', { name: 'برگشت', exact: true }).click()
  await page.getByRole('heading', { name: 'خانه', exact: true }).waitFor()

  // tap the month → still the month explanation
  await open('راپورها')
  await comparison.click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')

  // the report from «بیشتر» still opens on «این ماه»
  await page.locator('nav').getByRole('button', { name: 'بیشتر', exact: true }).click()
  await page.getByRole('button').filter({ hasText: 'راپورها' }).first().click()
  await page.getByRole('heading', { name: 'راپورها' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'این ماه', exact: true }).getAttribute('aria-pressed'), 'true')

  assert.deepEqual(errors, [])
  console.log('PASS home year: partner periods and totals, cash investment preview and posting, report form and audit history')
} finally {
  await app.close()
}
