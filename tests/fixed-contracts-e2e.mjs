import assert from 'node:assert/strict'
import { localApp } from './local-app.mjs'

const app = await localApp()
const { page } = app
const errors = []
page.on('pageerror', e => errors.push(e.message))
const button = name => page.getByRole('button', { name })
try {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.getByRole('heading', { name: 'خانه' }).waitFor()
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { setOpeningStock } = await import('/src/lib/ops.ts')
    const productId = await db.products.add({ name: 'آفتاب', createdAt: Date.now() })
    const id = await db.variants.add({ productId, size: '42', color: 'آبی', stockQty: 0, purchasePrice: 300, retailPrice: 500, wholesalePrice: 400, lowStock: 1 })
    await setOpeningStock(id, 2)
    await db.cashMovements.add({ date: Date.now(), type: 'capitalIn', amount: 5000 })
  })
  await page.locator('nav').getByText('بیشتر').click()
  await button(/مصارف و صندوق/).click()
  await button(/قرارداد جدید/).click()
  await page.getByLabel(/نام یا شمارهٔ دکان/).fill('دکان ۳')
  await page.getByLabel(/نام صاحب ملک/).fill('حامد')
  await page.getByLabel(/مبلغ کل برای تمام دوره/).fill('365000')
  await button('امسال شمسی').click()
  await page.getByText(/میانگین روزانه/).waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await button(/ثبت قرارداد و باز/).click()
  await button('پول دادیم').click()
  await page.getByLabel(/مبلغ پرداخت/).fill('2000')
  await button('ثبت پرداخت نقدی').click()
  await page.getByText(/باقی کل قرارداد: ۳۶۳٬۰۰۰/).waitFor()
  await button('کفش دادیم').click()
  await page.getByLabel('جستجوی مدل، سایز و رنگ').fill('آفتاب')
  await button(/آفتاب.*سایز/).click()
  await page.getByLabel(/قیمت توافقی فی/).fill('500')
  await button(/افزودن کفش/).click()
  await button('ثبت پرداخت با کفش').click()
  await page.getByText(/باقی کل قرارداد: ۳۶۲٬۵۰۰/).waitFor()
  assert.deepEqual(await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { netWorth } = await import('/src/lib/networth.ts')
    return [(await netWorth()).cash, (await db.variants.toArray())[0].stockQty, await db.payments.count()]
  }), [3000, 1, 2])
  assert.deepEqual(errors, [])
  console.log('PASS: phone contract, solar year, installment, shoe settlement, cash and stock')
} catch (e) {
  console.error(errors, (await page.locator('body').innerText()).slice(-800))
  throw e
} finally { await app.close() }
