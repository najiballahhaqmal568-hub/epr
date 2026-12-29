import assert from 'node:assert/strict'
import { localApp, businessSnapshot } from './local-app.mjs'

const app = await localApp()
const { page } = app
const errors = []
page.on('pageerror', e => errors.push(e.message))
const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
const fill = (name, value, scope) => scope.getByLabel(name, { exact: true }).fill(value)
const newItem = async (name, qty, action) => {
  const form = page.getByRole('dialog', { name: 'ثبت سادهٔ جنس' })
  await fill('نام جنس *', name, form)
  await fill('تعداد مجموع جوره *', qty, form)
  await fill('خرید فی جوره *', '۵۰۰', form)
  await fill('قیمت پرچون *', '۹۰۰', form)
  await button(action, form).click()
  await form.waitFor({ state: 'hidden' })
}
const item = (snapshot, name) => snapshot.variants.find(v => v.productId === snapshot.products.find(p => p.name === name).id)
const checkCart = async (width, height) => {
  await page.setViewportSize({ width, height })
  await page.waitForTimeout(400)
  if (process.env.SIMPLE_SHOTS) await page.screenshot({ path: process.env.SIMPLE_SHOTS + width + '.png' })
  const dock = await page.locator('.sale-commit-bar').boundingBox()
  const row = await page.locator('.sale-cart-line').last().boundingBox()
  assert(row.y >= 0 && row.y + row.height <= dock.y, JSON.stringify({ width, dock, row }))
  const add = await page.locator('.sale-add-another').boundingBox()
  assert(add.y >= 0 && add.y + add.height <= row.y)
  for (const name of ['نقد', 'قرض', 'نقد و قرض']) {
    const box = await button(name).boundingBox()
    assert(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height)
  }
}

try {
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    await db.suppliers.add({ name: 'تأمین آزمایشی', balance: 0 })
    for (let i = 0; i < 35; i++) {
      const productId = await db.products.add({ name: i ? 'کوهستان ' + i : 'زمرد', createdAt: Date.now() })
      await db.variants.bulkAdd([['41', 'سیاه'], ['42', 'آبی']].map(([size, color]) =>
        ({ productId, size, color, stockQty: 5, purchasePrice: 500, retailPrice: 900, wholesalePrice: 800 })))
    }
  })
  await button('گدام', page.getByRole('navigation')).click()
  await page.getByRole('button', { name: /افزودن بوت جدید/ }).click()
  await newItem('بهار', '۶', 'ثبت موجودی اولیه')
  const opening = await businessSnapshot(page)
  const v = item(opening, 'بهار')
  assert.deepEqual([v.size, v.color, v.stockQty, v.wholesalePrice], ['', '', 6, 900])
  assert.equal(opening.adjustments.length, 1)
  assert.equal(opening.cashMovements.length, 0)
  await page.locator('.inventory-product-row').filter({ hasText: 'بهار' }).click()
  await button('ویرایش مشخصات جنس').click()
  const edit = page.getByRole('dialog')
  await fill('قیمت پرچون', '950', edit)
  await button('ذخیره', edit).click()
  await edit.waitFor({ state: 'hidden' })
  const before = await businessSnapshot(page)
  assert.equal(item(before, 'بهار').retailPrice, 950)
  assert.equal(item(before, 'بهار').id, v.id)
  await button('خرید', page.getByRole('region', { name: 'مدیریت گدام' })).click()
  await button('ثبت خرید جدید').click()
  const purchase = page.getByRole('dialog', { name: 'خرید جدید', exact: true })
  await purchase.locator('select').first().selectOption({ label: 'تأمین آزمایشی' })
  await purchase.getByRole('button', { name: /جنس جدید بدون سایز/ }).click()
  await newItem('آفتاب', '۱۰', 'افزودن به خرید')
  assert.deepEqual(await businessSnapshot(page), before, 'a draft cannot affect inventory')
  await fill('مبلغ پرداختی (نقد)', '3000', purchase)
  await button('ثبت خرید', purchase).click()
  await purchase.getByText(/کافی نیست/).waitFor()
  assert.deepEqual(await businessSnapshot(page), before, 'rejected purchase must roll back item and supplier')
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    await db.cashMovements.add({ type: 'capitalIn', date: Date.now(), amount: 5000 })
  })
  await button('ثبت خرید', purchase).click()
  await purchase.waitFor({ state: 'hidden' })
  const bought = await businessSnapshot(page)
  const stock = item(bought, 'آفتاب')
  assert.deepEqual([stock.size, stock.color, stock.stockQty], ['', '', 10])
  assert.equal(bought.purchases[0].lines[0].variantId, stock.id)
  assert(!('newItem' in bought.purchases[0].lines[0]))
  assert.equal(bought.suppliers[0].balance, 2000)
  assert.equal(bought.cashMovements[1].amount, -3000)
  await button('فروش', page.getByRole('navigation')).click()
  await button('دیدن لست اجناس').waitFor()
  assert.equal(await page.locator('.sale-product-card').count(), 0)
  const search = page.getByLabel('جستجوی جنس', { exact: true })
  await search.fill('آفتاب')
  await page.locator('.sale-search-choice').filter({ hasText: 'آفتاب' }).click()
  await checkCart(390, 844)
  await page.locator('.sale-cart-line .sale-line-price').fill('850')
  await page.locator('.sale-cart-line .quantity-value').fill('2')
  await page.setViewportSize({ width: 320, height: 640 })
  await page.getByRole('button', { name: /افزودن جنس دیگر/ }).click()
  assert(await search.evaluate(el => el === document.activeElement))
  await search.fill('زمرد')
  await page.locator('.sale-search-choice').filter({ hasText: 'زمرد' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /42 آبی/ }).click()
  await checkCart(320, 640)
  await button('نقد و قرض').click()
  assert.equal(await button('نقد و قرض').getAttribute('aria-pressed'), 'true')
  await button('بازگشت به انتخاب').click()
  assert.deepEqual(await businessSnapshot(page), bought)
  await button('نقد').click()
  await page.getByText(/فروش ثبت شد/).first().waitFor()
  const after = await businessSnapshot(page)
  assert.equal(after.sales.length, 1)
  assert.deepEqual([after.sales[0].total, after.sales[0].paid], [2600, 2600])
  assert.equal(item(after, 'آفتاب').stockQty, 8)
  assert.deepEqual(after.variants.filter(row => row.productId === item(after, 'زمرد').productId).map(row => row.stockQty), [5, 4])
  assert.equal(after.cashMovements.reduce((s, entry) => s + entry.amount, 0), 4600)
  const sold = after.sales[0].lines.find(line => line.variantId === stock.id)
  assert.deepEqual([sold.qty, sold.unitPrice, sold.unitCost], [2, 850, 500])
  const receipt = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { postPurchase } = await import('/src/lib/simpleStock.ts')
    const { receivePurchase } = await import('/src/lib/ops.ts')
    const supplier = await db.suppliers.toCollection().first()
    const newItem = { name: 'باران', cost: 400, qty: 4, retail: 600, wholesale: 550 }
    const id = await postPurchase({
      date: Date.now(), supplierId: supplier.id, supplierName: supplier.name, received: false,
      lines: [{ variantId: -1, productName: newItem.name, size: '', color: '', qty: 4, unitCost: 450, newItem }],
      paid: 0, total: 1800
    })
    const variantId = (await db.purchases.get(id)).lines[0].variantId
    const initial = await db.variants.get(variantId)
    await receivePurchase(id)
    await receivePurchase(id)
    const received = await db.variants.get(variantId)
    const events = (await db.adjustments.toArray()).filter(a => a.variantId === variantId)
    return [initial.stockQty, received.stockQty, received.purchasePrice, events.length, events[0].reason]
  })
  assert.deepEqual(receipt, [0, 4, 450, 1, 'purchaseReceived'])
  assert.deepEqual(errors, [])
  console.log('PASS simple stock and purchase, compact mobile checkout, separate size and colour inventory')
} catch (error) {
  console.log((await page.locator('body').innerText()).slice(-650), errors)
  throw error
} finally {
  await app.close()
}
