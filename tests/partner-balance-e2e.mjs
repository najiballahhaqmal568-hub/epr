// Synthetic two-partner shop. No traffic leaves the disposable local browser.
import assert from 'node:assert/strict'
import { localApp, businessSnapshot } from './local-app.mjs'

const app = await localApp()
const { page, origin } = app
const errors = []
page.on('pageerror', error => errors.push(error.message))
const text = async locator => (await locator.innerText()).replace(/\s+/g, ' ')
try {
  await page.setViewportSize({ width: 320, height: 780 })
  await page.clock.setFixedTime(new Date(2026, 8, 29, 14, 0))
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { addCalendarDays } = await import('/src/lib/format.ts')
    const { addPartnerWithdrawal, addExpense, setOpeningStock, addSale } = await import('/src/lib/ops.ts')
    const date = Date.now()
    const start = addCalendarDays(date, -10)
    await db.settings.put({ key: 'partnershipStart', value: start })
    await db.suppliers.bulkAdd([
      { kind: 'partner', name: 'احمد', share: 20, profitShareStart: start, capital: 400000, balance: 0 },
      { kind: 'partner', name: 'مالک', share: 100, capital: 1600000, balance: 0 }
    ])
    await db.cashMovements.add({ date: start, type: 'openingSet', amount: 1000000 })
    const productId = await db.products.add({ name: 'کوهستان', createdAt: start })
    const variantId = await db.variants.add({ productId, size: '42', color: 'سیاه', stockQty: 0,
      purchasePrice: 10000, retailPrice: 13000, wholesalePrice: 12500, lowStock: 1 })
    await setOpeningStock(variantId, 100)
    const line = { variantId, productName: 'کوهستان', size: '42', color: 'سیاه', qty: 100, unitPrice: 13000 }
    await addSale({ date, saleType: 'retail', lines: [line], total: 1300000, paid: 1300000 })
    await addExpense({ date, type: 'home', categoryName: 'خانه', amount: 4000 }, 'احمد')
    await addPartnerWithdrawal('احمد', 6000)
    await addPartnerWithdrawal('مالک', 40000)
  })
  await page.goto(origin + '/?ui-preview=1', { waitUntil: 'domcontentloaded' })
  const before = await businessSnapshot(page)
  await page.getByRole('button', { name: 'شراکت', exact: true }).click()
  const summary = page.getByRole('region', { name: 'خلاصهٔ شراکت' })
  assert.match(await text(summary), /مجموع سرمایه ۲٬۰۰۰٬۰۰۰ ؋.*مفاد خالص تجارت ۳۰۰٬۰۰۰ ؋.*مجموع برداشت‌ها ۵۰٬۰۰۰ ؋/)
  const partner = page.getByRole('article', { name: 'احمد' })
  assert.match(await text(partner), /۲۰٪ سهم.*سرمایهٔ شریک ۴۰۰٬۰۰۰ ؋.*سهم مفاد خالص ۶۰٬۰۰۰ ؋.*برداشت و مصارف شخصی .{1,2}۱۰٬۰۰۰ ؋.*مفاد باقی‌مانده ۵۰٬۰۰۰ ؋.*سرمایه با مفاد باقی‌مانده ۴۵۰٬۰۰۰ ؋/)
  assert.deepEqual(await partner.getByRole('button').allTextContents(), ['افزودن سرمایه', 'برداشت', 'اصلاح فیصدی', 'جزئیات حساب'])
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await partner.getByRole('button', { name: 'جزئیات حساب' }).click()
  const modal = page.getByRole('dialog')
  await modal.getByText('امروز و این ماه').waitFor()
  assert.match(await text(modal), /سهم امروز شریک ۶۰٬۰۰۰ ؋.*سهم این ماه شریک ۶۰٬۰۰۰ ؋/)
  assert.equal(await modal.evaluate(el => el.scrollWidth > el.clientWidth), false)
  await page.keyboard.press('Escape')
  await modal.waitFor({ state: 'hidden' })
  assert.deepEqual(await businessSnapshot(page), before, 'viewing balances must not post anything')
  await partner.getByRole('button', { name: 'برداشت', exact: true }).click()
  await modal.getByLabel('مبلغ *').fill('55000')
  await modal.getByRole('button', { name: 'ثبت', exact: true }).click()
  await modal.waitFor({ state: 'hidden' })
  await partner.getByText('۳۹۵٬۰۰۰ ؋', { exact: true }).waitFor()
  assert.match(await text(partner), /کسری پس از برداشت .{1,2}۵٬۰۰۰ ؋/)
  assert.match(await text(summary), /۳۰۰٬۰۰۰ ؋.*۱۰۵٬۰۰۰ ؋/)
  const after = await businessSnapshot(page)
  assert.deepEqual(after.suppliers, before.suppliers)
  assert.deepEqual(after.variants, before.variants)
  assert.deepEqual(after.expenses, before.expenses)
  assert.equal(after.cashMovements.length, before.cashMovements.length + 1)
  assert.equal(after.cashMovements.at(-1).amount, -55000)
  assert.deepEqual(errors, [])
  console.log('PASS partnership balances: capital, net, draws, history, excess withdrawal and 320px')
} finally {
  await app.close()
}
