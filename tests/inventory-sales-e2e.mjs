// Synthetic warehouse. Every request outside the disposable local app is blocked.
import assert from 'node:assert/strict'
import { businessSnapshot, localApp } from './local-app.mjs'
import { contrastFailures } from './contrast.mjs'

const app = await localApp()
const { page } = app
const errors = []
page.on('pageerror', e => errors.push(e.message))
const modal = page.getByRole('dialog', {name:'بررسی فروش اجناس'})
const text = async locator => (await locator.innerText()).replace(/\s+/g, ' ')
const click = name => modal.getByRole('button', {name, exact:true}).click()
const open = () => page.getByRole('button', {name:'بررسی فروش اجناس', exact:true}).click()
const capture = async name => {
  await page.waitForTimeout(330)
  if (process.env.STOCK_REVIEW_SHOTS) await page.screenshot({path:process.env.STOCK_REVIEW_SHOTS + '/' + name + '.png'})
  assert.equal(await modal.evaluate(el => el.scrollWidth > el.clientWidth), false)
}
try {
  await page.setViewportSize({ width: 320, height: 780 })
  await page.clock.setFixedTime(new Date(2026, 8, 29, 13))
  await page.getByRole('navigation').getByRole('button', {name:'گدام', exact:true}).click()
  await open()
  await click('پرفروش')
  await modal.getByText(/فروش از گدام ثبت نشده/).waitFor()
  await page.keyboard.press('Escape')
  const result = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { addCalendarDays, startOfDay } = await import('/src/lib/format.ts')
    const { inventorySales, readInventorySales } = await import('/src/lib/inventorySales.ts')
    const today = startOfDay()
    const ago = n => addCalendarDays(today, -n)
    const products = ['بهار', 'کوهستان', 'دریا'].map((name, i) => ({id:i+1, name, createdAt:ago(180)}))
    const variant = (id, age, stockQty, purchasePrice, productId=1, size=String(34+id), color='سیاه') =>
      ({id, productId, size, color, stockQty, purchasePrice, retailPrice:1000, wholesalePrice:900, lowStock:1,
        lastPurchaseAt:age === null ? undefined : ago(age)})
    const variants = [
      variant(1, 30, 2, 500), variant(2, 59, 1, 400), variant(3, 60, 3, 600), variant(4, 89, 2, 0),
      variant(5, 90, 4, 700), variant(6, 29, 9, 800), variant(7, null, 5, 200),
      { ...variant(8, 80, 1, 600, 2, '42'), mergedVariantUuids:['merged'] },
      variant(9, 65, 8, 600, 2, '41', 'سفید'),
      { ...variant(10, 100, 0, 500, 3), uuid:'merged', deleted:true },
      variant(11, 120, 2, 500, 3), variant(12, 80, 0, 500, 3, '42', 'سرخ')
    ]
    const line = (variantId,qty) => ({variantId,qty,productName:'آزمایشی',size:'42',color:'سیاه',unitPrice:1000,unitCost:500})
    const sale = (id, age, v, n) => ({id, date:ago(age), saleType:'retail', total:n*1000, paid:n*1000, lines:[line(v,n)]})
    const sales = [sale(1,29,8,7),sale(2,1,10,3),sale(3,0,9,4),sale(4,5,5,2),
      sale(5,2,12,3),sale(6,30,1,12),{...sale(7,1,2,90),deleted:true}]
    const ret = (refId,v,n) => ({date:today,kind:'customer',refId,partyName:'مشتری',amount:n*1000,
      lines:[{...line(v,n),restock:true}],settlement:'cashRefund',reason:'برگشتی'})
    const returns = [ret(1,8,2),ret(4,5,2),{...ret(3,9,1),deleted:true}]
    const purchase = (id,v,qty) => ({id,date:ago(100),supplierId:1,supplierName:'فروشنده',total:qty*500,paid:0,
      received:false,lines:[line(v,qty)]})
    const purchases = [purchase(1,8,2),{...purchase(2,11,2),received:true,receivedAt:ago(1)},
      {...purchase(3,8,80),deleted:true}]
    await db.products.bulkAdd(products)
    await db.variants.bulkAdd(variants)
    await db.sales.bulkAdd(sales)
    await db.returns.bulkAdd(returns)
    await db.purchases.bulkAdd(purchases)
    const report = await readInventorySales(today)
    const special = inventorySales({products, variants, adjustments:[], purchases, returns:[...returns,ret(undefined,12,1)],
      sales:[...sales, {...sale(8,0,1,40),directTrade:{}}, {...sale(9,0,1,40),goodsReceiptChild:{}},
        {...sale(10,0,1,40),expenseCreditorId:2}, {...sale(11,0,1,40),lenderAction:'goodsSettlement'},
        sale(12,-1,1,80)]}, today)
    return {
      groups:report.groups.map(g => [g.pairs,g.value]), totals:report.totals, undated:report.undated,
      days:report.slow.map(r=>r.days), sales:report.models.map(m=>[m.name,m.sold]),
      buy:report.buy.map(r=>[r.variant.id,r.need]), size:report.sizes[0], color:report.colors[0],
      special:[special.sold, special.uncertain, special.buy.length]
    }
  })
  assert.deepEqual(result.groups, [[3,1400],[5,1800],[4,2800]])
  assert.deepEqual(result.totals, {pairs:12,value:6000,unpriced:2})
  assert.deepEqual(result.days, [90,89,60,59,30])
  assert.equal(result.undated, 5)
  assert.deepEqual(result.sales, [['کوهستان',12],['دریا',3]])
  assert.deepEqual(result.buy, [[8,5],[12,3]])
  assert.deepEqual(result.size,{label:'42',qty:11})
  assert.deepEqual(result.color,{label:'سیاه',qty:8})
  assert.deepEqual(result.special,[15,1,1])
  const before = await businessSnapshot(page)
  await open()
  await modal.getByText('۶٬۰۰۰ ؋').waitFor()
  await capture('slow')
  assert.match(await text(modal), /۱۲ جوره.*۶٬۰۰۰ ؋.*قیمت ۲ جوره.*تاریخ ورود و فروش ۵ جوره/)
  await modal.getByText('۹۰ روز و بیشتر').click()
  await modal.getByText('ارزش خرید ۲٬۸۰۰ ؋').waitFor()
  for (const theme of ['light','dark','sun']) {
    await page.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
    await page.waitForTimeout(270)
    assert.deepEqual(await contrastFailures(page,'dialog[open]'), [], theme)
  }
  await page.evaluate(() => { delete document.documentElement.dataset.theme })
  await click('پرفروش')
  await modal.getByText('کوهستان',{exact:true}).click()
  await capture('popular')
  assert.match(await text(modal), /کوهستان ۱۲ جوره.*فروش ۸.*موجود ۱ · در راه ۲/)
  await click('سایز')
  assert.match(await text(modal), /سایز ۴۲ ۱۱ جوره/)
  await click('رنگ')
  assert.match(await text(modal), /رنگ سیاه ۸ جوره/)
  await click('پیشنهاد خرید')
  await capture('buy')
  assert.match(await text(modal), /۸ جوره.*کوهستان خرید ۵ جوره.*دریا خرید ۳ جوره/)
  await page.keyboard.press('Escape')
  await page.getByRole('navigation').getByRole('button',{name:'بیشتر',exact:true}).click()
  await page.getByRole('button',{name:/^راپورها/}).click()
  await page.getByRole('button',{name:/جزئیات و تحلیل کامل/}).click()
  await page.getByRole('heading',{name:'۶۰ روز یا بیشتر بدون فروش'}).waitFor()
  await open()
  await modal.getByText('۶٬۰۰۰ ؋').waitFor()
  assert.deepEqual(await businessSnapshot(page),before)
  await click('پیشنهاد خرید')
  await page.evaluate(async () => {
    const {db} = await import('/src/db.ts')
    const order = await db.purchases.get(1)
    await db.purchases.update(1,{lines:[{...order.lines[0],qty:7}]})
  })
  await modal.getByText('خرید ۵ جوره').waitFor({state:'hidden'})
  assert.doesNotMatch(await text(modal), /کوهستان/)
  assert.deepEqual(errors,[])
  console.log('PASS inventory sales: 30/60/90 boundaries, unknown costs, net demand, merged items, receipts, live incoming quantities, layouts, no writes')
} finally { await app.close() }
