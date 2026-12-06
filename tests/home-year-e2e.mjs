// Home shows partner summaries first, then shop totals for the year and month. A heavy-expense
// month can show a loss while the year is in profit. The year opens «امسال» with the same figures.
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

  // year: profit 20,000 + 4,000 = 24,000; expenses 3,000 + 9,000 = 12,000; net +12,000 (last year's sale excluded)
  const hero = page.getByRole('region', { name: 'سرخط امروز' })
  const year = hero.getByRole('button', { name: /^مفاد خالص امسال .*۱۲٬۰۰۰ ؋ — از کجا آمد$/ })
  await year.waitFor()
  const yearText = await text(year)
  assert.match(yearText, /▲ ۱۲٬۰۰۰ ؋ مفاد/)
  assert.match(yearText, /مفاد فروش امسال ۲۴٬۰۰۰ ؋/)
  assert.match(yearText, /مصرف امسال ۱۲٬۰۰۰ ؋/)
  assert.match(await text(hero), /امسال تا امروز · از ۱ حمل/)

  // month: 4,000 − 9,000 = −5,000, still said plainly, below the year
  const month = hero.getByRole('button', { name: /^مفاد خالص این ماه .*−?۵٬۰۰۰ ؋ — از کجا آمد$/ })
  const monthText = await text(month)
  assert.match(monthText, /این ماه تا امروز ▼ ۵٬۰۰۰ ؋ زیان/)
  assert.match(monthText, /مفاد فروش ۴٬۰۰۰ ؋ · مصرف ۹٬۰۰۰ ؋/)

  // Partners see trading totals from their own start day, including that day's sale.
  // A's share: 17% × 12,000 = 2,040. B's share: 25% × −5,000 = −1,250.
  const details = hero.locator('summary', { hasText: 'سهم شرکا تا امروز' })
  const partnerA = hero.getByRole('article', { name: 'شریک الف' })
  const partnerB = hero.getByRole('article', { name: 'شریک ب' })
  await partnerA.waitFor()
  const [partnerBox, yBox, mBox] = await Promise.all([partnerA.boundingBox(), year.boundingBox(), month.boundingBox()])
  assert.ok(partnerBox.y < yBox.y, 'partner results are open by default, above shop totals')
  assert.ok(yBox.y < mBox.y, 'year totals precede month totals')
  assert.match(await text(partnerA), /از ۱۹ اسد ۱۴۰۵ تا امروز/)
  assert.match(await text(partnerA), /مفاد فروش پس از برگشتی‌ها ۲۴٬۰۰۰ ؋ مصارف تجارت ۱۲٬۰۰۰ ؋ مفاد خالص دوره ۱۲٬۰۰۰ ؋ سهم شریک از مفاد ۲٬۰۴۰ ؋/)
  assert.match(await text(partnerB), /از ۳ میزان ۱۴۰۵ تا امروز/)
  assert.match(await text(partnerB), /مفاد فروش پس از برگشتی‌ها ۴٬۰۰۰ ؋ مصارف تجارت ۹٬۰۰۰ ؋ زیان خالص دوره ۵٬۰۰۰ ؋ سهم شریک از زیان ۱٬۲۵۰ ؋/)
  assert.match(await text(hero.getByRole('article', { name: 'مالک آزمایشی' })), /از آغاز سال شراکت، ۱ حمل ۱۴۰۵ تا امروز.*سهم شریک از مفاد ۱۱٬۲۱۰ ؋/)

  for (const mode of ['light', 'sun', 'dark']) {
    await page.evaluate(async (m) => (await import('/src/lib/displayMode.ts')).setDisplayMode(m), mode)
    await page.waitForTimeout(450)
    assert.deepEqual(await contrastFailures(page, 'main'), [], `year card contrast in ${mode} mode`)
  }
  await page.evaluate(async () => (await import('/src/lib/displayMode.ts')).setDisplayMode('light'))
  await details.click()
  await partnerA.waitFor({ state: 'hidden' })
  await details.click()
  await partnerA.waitFor()

  const capitalAccount = () => page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { netWorth } = await import('/src/lib/networth.ts')
    const partner = await db.suppliers.filter(row => row.name === 'شریک الف').first()
    const { cash, stock, loans, payables } = await netWorth()
    const receipts = await db.cashMovements.filter(row => row.type === 'capitalIn' && row.partnerName === partner.name).toArray()
    return { capital: partner.capital, balance: partner.balance, share: partner.share, cash, stock, loans, payables, receipts }
  })
  const before = await capitalAccount()
  await partnerA.getByRole('button', { name: '＋ افزودن سرمایه' }).click()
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
  assert.match(await text(partnerA), /سهم شریک از مفاد ۲٬۰۴۰ ؋/)

  // tap the year → the report opens on «امسال» with the same net; back returns home
  await year.click()
  await page.getByRole('heading', { name: 'راپورها' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'امسال', exact: true }).getAttribute('aria-pressed'), 'true')
  assert.match(await text(page.getByRole('region', { name: 'مفاد', exact: true })), /مفاد خالص ۱۲٬۰۰۰ ؋/)
  await page.getByRole('button', { name: /جزئیات و تحلیل کامل.*بازکردن/ }).click()
  const partnerReport = page.getByText('شریک الف', { exact: false }).filter({ hasText: /۱۷/ }).first().locator('../..')
  await partnerReport.getByRole('button', { name: '＋ سرمایه‌گذاری' }).click()
  await capital.getByText('۴۵۲٬۰۰۰ ؋').first().waitFor()
  await capital.getByRole('button', { name: 'بستن' }).click()
  await partnerReport.getByRole('button', { name: 'جزئیات ←' }).click()
  const history = page.getByRole('dialog', { name: 'جزئیات — شریک الف' })
  await history.getByText('— سرمایهٔ تازهٔ آزمایشی').waitFor()
  await history.getByRole('button', { name: 'بستن' }).click()
  await page.getByRole('button', { name: 'برگشت', exact: true }).click()
  await page.getByRole('heading', { name: 'خانه', exact: true }).waitFor()

  // tap the month → still the month explanation
  await hero.getByRole('button', { name: /^مفاد خالص این ماه/ }).click()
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
