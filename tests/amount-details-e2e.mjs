import assert from 'node:assert/strict'
import { localApp, businessSnapshot } from './local-app.mjs'
const app = await localApp()
const { page } = app
const errors = []
page.on('pageerror', e => errors.push(e.message))
const button = name => page.getByRole('button', { name, exact: typeof name === 'string' })
const nav = name => page.locator('nav').getByRole('button', { name, exact: true }).click()
const esc = () => page.keyboard.press('Escape')
try {
  await page.setViewportSize({ width: 360, height: 810 })
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { addSale, addExpense } = await import('/src/lib/ops.ts')
    const productId = await db.products.add({ name: 'بوت زمرد', createdAt: Date.now() })
    const variantId = await db.variants.add({ productId, size: '42', color: 'سیاه', stockQty: 10, purchasePrice: 1000, retailPrice: 1500, wholesalePrice: 1400, lowStock: 2 })
    await addSale({ date: Date.now(), saleType: 'retail', lines: [{ variantId, productName: 'بوت زمرد', size: '42', color: 'سیاه', qty: 3, unitPrice: 1500 }], total: 4400, discount: 100, paid: 4400 })
    await addExpense({ date: Date.now(), type: 'business', categoryName: 'برق', amount: 100 })
  })
  const before = await businessSnapshot(page)
  await button(/^فروش امروز .*۴٬۴۰۰/).click()
  await button(/^فروش نقدی .*۴٬۴۰۰/).click()
  const invoice = page.getByRole('dialog', { name: 'فروش نقدی' })
  assert.match(await invoice.innerText(), /۴٬۵۰۰[\s\S]*تخفیف/)
  await esc()
  await esc()
  await button('مصارف').click()
  await button('راپور مصارف').first().click()
  await button(/^مجموع مصارف .*۱۰۰.*از کجا/).click()
  await page.getByRole('dialog').getByText('برق').waitFor()
  await esc()
  await nav('گدام')
  await button('تفصیل ارزش خرید').click()
  await page.getByRole('dialog').getByRole('button', { name: /بوت زمرد/ }).click()
  await page.getByRole('dialog', { name: 'بوت زمرد' }).getByText(/۷٬۰۰۰/).waitFor()
  await esc()
  await esc()
  await nav('فروش')
  await button('آمار').click()
  await button(/^نقد فروش عادی .*۴٬۴۰۰/).click()
  await page.getByRole('dialog').getByText(/بوت زمرد/).waitFor()
  assert.deepEqual(await businessSnapshot(page), before)
  assert.deepEqual(errors, [])
  console.log('PASS invoice with discount, expense source, stock unit costs, cash sale sources, no writes')
} catch (error) {
  console.error(errors, (await page.locator('body').innerText()).slice(-580))
  throw error
} finally { await app.close() }
