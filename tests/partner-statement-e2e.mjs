// Synthetic records, isolated loopback storage, simulated share sheet. No messages sent.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import { businessSnapshot, localApp } from './local-app.mjs'

const app = await localApp()
const { page, origin } = app
const errors = []
page.on('pageerror', e => errors.push(e.message))
const text = async locator => (await locator.innerText()).replace(/\s+/g, ' ')
const click = name => page.getByRole('button', { name, exact: true }).click()
try {
  await page.setViewportSize({ width: 320, height: 780 })
  await page.clock.setFixedTime(new Date(2026, 8, 29, 14))
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { addCalendarDays, startOfMonth } = await import('/src/lib/format.ts')
    const { addPartnerWithdrawal, addExpense, setOpeningStock, addSale } = await import('/src/lib/ops.ts')
    const month = startOfMonth()
    const join = addCalendarDays(month, -1) + 3600000 * 10
    const today = Date.now()
    await db.settings.put({ key: 'partnershipStart', value: join - 3600000 })
    const [creditorId] = await db.suppliers.bulkAdd([
      { kind: 'supplier', name: 'طلبکار', balance: 0 },
      { kind: 'partner', name: 'احمد', share: 30, profitShareStart: join, capital: 400000, balance: 0,
        shareHistory: [{ from: month, previous: 20, share: 30, recordedAt: today }] },
      { kind: 'partner', name: 'مالک', share: 100, capital: 1600000, balance: 0 }
    ], { allKeys: true })
    await db.cashMovements.add({ date: join, type: 'openingSet', amount: 1000000 })
    const productId = await db.products.add({ name: 'کوهستان', createdAt: join - 1000 })
    const variantId = await db.variants.add({ productId, size: '42', color: 'سیاه', stockQty: 0,
      purchasePrice: 1000, retailPrice: 2000, wholesalePrice: 1800, lowStock: 1 })
    await setOpeningStock(variantId, 300)
    const line = { variantId, productName: 'کوهستان', size: '42', color: 'سیاه', qty: 100, unitPrice: 2000 }
    for (const date of [join - 1, join, today]) {
      await addSale({ date, saleType: 'retail', lines: [line], total: 200000, paid: 200000 })
    }
    await addExpense({ date: month, type: 'business', categoryName: 'برق', amount: 1000 })
    await addExpense({ date: today, type: 'home', categoryName: 'خانه', amount: 4000,
      cashPaid: 1500, creditAmount: 2500, creditorId, note: 'خصوصی' }, 'احمد')
    await addPartnerWithdrawal('احمد', 6000, 'خصوصی', join)
    await addPartnerWithdrawal('مالک', 50000)
    await db.cashMovements.bulkAdd([
      {date: month, type: 'personalExpense', partnerName:'احمد', amount:-200},
      {date: today, type: 'withdrawal', partnerName:'احمد', amount:-9999, deleted:true}
    ])
  })
  await page.goto(origin + '/?ui-preview=1', { waitUntil: 'domcontentloaded' })
  await page.evaluate(() => Object.defineProperty(navigator, 'share', {
    configurable: true, value: async data => { window.sharedStatement = data.text }
  }))
  const before = await businessSnapshot(page)
  await click('شراکت')
  const partner = page.getByRole('article', { name: 'احمد' })
  await partner.getByRole('button', {name: 'جزئیات حساب'}).click()
  await click('صورت‌حساب شریک')
  const modal = page.getByRole('dialog', {name:'صورت‌حساب احمد'})
  const region = name => modal.getByRole('region', {name})
  const summary = region('خلاصهٔ حساب')
  await summary.waitFor()
  assert.match(await text(summary), /۳۰٪.*۴۹٬۷۰۰ ؋.*۶٬۰۰۰ ؋.*۴٬۲۰۰ ؋.*۳۹٬۵۰۰ ؋.*۴۳۹٬۵۰۰ ؋/)
  assert.match(await text(region('سهم مفاد و زیان ماه‌وار')), /سنبله ۱۴۰۵ ۲۰٬۰۰۰ ؋.*میزان ۱۴۰۵ ۲۹٬۷۰۰ ؋/)
  assert.match(await text(region('تاریخچهٔ فیصدی سهم')), /۱۰:۰۰ ۲۰٪.*۱ میزان ۱۴۰۵ ۳۰٪/)
  assert.equal(await region('تاریخچهٔ برداشت‌ها').locator('dt').count(), 3)
  assert.equal(await modal.evaluate(el => el.scrollWidth > el.clientWidth), false)
  await click('اشتراک در واتساپ')
  const shared = await page.evaluate(() => window.sharedStatement)
  assert.match(shared, /صورت‌حساب احمد[\s\S]*۴۳۹٬۵۰۰ ؋/)
  assert.doesNotMatch(shared, /مالک|خصوصی|طلبکار|۹٬۹۹۹/)
  const download = async (sample = false) => {
    const download = page.waitForEvent('download', {timeout:20000})
    await click('دریافت PDF')
    const file = await download
    assert.equal(file.suggestedFilename(), 'صورت حساب احمد.pdf')
    if (sample && process.env.STATEMENT_SAMPLE) await file.saveAs(process.env.STATEMENT_SAMPLE)
    const pdf = await PDFDocument.load(await readFile(await file.path()))
    assert.equal(pdf.getTitle(), 'صورت‌حساب احمد')
    return pdf.getPageCount()
  }
  assert.equal(await download(true), 1)
  await click('انتخاب تاریخ')
  const select = (label, value) => modal.getByLabel(label, { exact:true }).selectOption(String(value))
  await select('روز شروع', 30)
  await modal.getByRole('alert').waitFor()
  assert.equal(await modal.getByText('دریافت PDF').count(), 0)
  await select('روز شروع', 1)
  await select('ماه شروع', 7)
  await summary.getByText('۴۲۵٬۵۰۰ ؋').waitFor()
  await select('روز ختم', 1)
  await summary.getByText('۳۹۹٬۵۰۰ ؋').waitFor()
  assert.match(await text(summary), /سهم زیان خالص .*۳۰۰ ؋.*کسری این دوره .*۵۰۰ ؋/)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', {value: undefined})
    Object.defineProperty(navigator, 'clipboard', {value: {writeText: async text => { window.copiedStatement = text }}})
  })
  await click('اشتراک در واتساپ')
  const copied = await page.evaluate(() => window.copiedStatement)
  assert.match(copied, /۳۹۹٬۵۰۰ ؋/)
  assert.doesNotMatch(copied, /سنبله|۶٬۰۰۰ ؋|خصوصی/)
  await select('روز شروع', 2)
  await modal.getByText('تاریخ ختم پیش از تاریخ شروع است.').waitFor()
  await select('روز ختم', 8)
  await modal.getByText('تاریخ ختم نمی‌تواند بعد از امروز باشد.').waitFor()
  await click('تمام دوره')
  await summary.getByText('۴۳۹٬۵۰۰ ؋').waitFor()
  assert.deepEqual(await businessSnapshot(page), before)
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    await db.cashMovements.bulkAdd(Array.from({ length: 48 }, () =>
      ({ date: Date.now(), partnerName: 'احمد', amount: -10, type: 'withdrawal' })))
  })
  await summary.getByText('۴۳۹٬۰۲۰ ؋').waitFor()
  assert.ok(await download() >= 3)
  await page.keyboard.press('Escape')
  await modal.waitFor({state:'hidden'})
  await page.getByRole('dialog', {name:'جزئیات — احمد'}).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('article', { name: 'مالک' }).getByRole('button', { name: 'جزئیات حساب' }).click()
  await click('صورت‌حساب شریک')
  const owner = page.getByRole('dialog', { name: 'صورت‌حساب مالک' })
  await owner.getByText('۱٬۷۹۹٬۳۰۰ ؋').waitFor()
  assert.match(await text(owner.getByRole('region', { name: 'تاریخچهٔ فیصدی سهم' })), /۱۰۰٪.*۸۰٪.*۷۰٪/)
  assert.doesNotMatch(await text(owner), /احمد|خصوصی/)
  assert.deepEqual(errors, [])
  console.log('PASS statement: rate change, join time, months, credit, privacy, loss, selective exports, PDF pagination, no writes')
} finally {
  await app.close()
}
