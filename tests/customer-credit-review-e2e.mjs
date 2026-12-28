// Local synthetic shop only. No file or message leaves the browser.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import { businessSnapshot, localApp } from './local-app.mjs'

const app = await localApp()
const { page } = app
const errors = []
page.on('pageerror', error => errors.push(error.message))
const text = async locator => (await locator.innerText()).replace(/\s+/g, ' ')
const nav = name => page.getByRole('navigation').getByRole('button', { name, exact:true }).click()
const click = name => page.getByRole('button', {name,exact:true}).click()
const review = page.getByRole('region',{name:'بررسی قرض مشتری'})
const capture = async (element, name) => {
  await page.waitForTimeout(300)
  assert.equal(await element.evaluate(el => el.scrollWidth > el.clientWidth), false)
  if (process.env.REVIEW_SHOTS) await element.screenshot({path:process.env.REVIEW_SHOTS + '/' + name + '.png'})
}
try {
  await page.setViewportSize({width:320, height:780})
  await page.clock.setFixedTime(new Date('2026-09-29T10:00:00Z'))
  const checks = await page.evaluate(async () => {
    const {db} = await import('/src/db.ts')
    const {setOpeningStock} = await import('/src/lib/ops.ts')
    const {creditPreview} = await import('/src/pages/customers/CreditReview.tsx')
    const {creditHistory} = await import('/src/lib/customerBook.ts')
    const {shopDay} = await import('/src/lib/paymentPromise.ts')
    const {customerStatement} = await import('/src/lib/customerStatement.ts')
    const at = n => Date.now() - n * 86400000
    const productId = await db.products.add({name:'بهار',createdAt:at(60)})
    const variantId = await db.variants.add({productId,size:'42',color:'سیاه',stockQty:0,purchasePrice:613,retailPrice:900,wholesalePrice:800})
    await setOpeningStock(variantId, 10)
    const profile = {id:1,name:'حمید',type:'retail',balance:500,promiseDate:at(5),promiseSetAt:at(12),note:'خصوصی',address:'آدرس خصوصی',flag:'bad'}
    await db.customers.bulkAdd([profile,{id:2,name:'دیگری',type:'retail',balance:-300}])
    const line = {variantId,productName:'بهار',size:'42',color:'سیاه',qty:1,unitPrice:900,unitCost:613}
    const sale = (id,n,promise,paid=0) => ({id, date:at(n),customerId:1,customerName:profile.name,saleType:'retail',lines:[line],
      total:900,paid,promiseDate:promise==null?undefined:at(promise)})
    const payment = (id,n,amount) => ({id,partyId:1,partyType:'customer',partyName:profile.name,amount,date:at(n),note:'خصوصی'})
    const r = (id,settlement) => ({id,kind:'customer',partyId:1,refId:3,date:at(8),lines:[line],amount:100,settlement,reason:'خصوصی'})
    const sales = [sale(1,40,35),sale(2,30,25),sale(3,12,5,100),sale(4,4,null,900),
      {...sale(5,1,0),deleted:true},{...sale(6,2,1),customerId:2,customerName:'دیگری',total:9999}]
    const payments = [payment(1,35,900),payment(2,27,100),payment(3,21,800),payment(4,10,200),{...payment(5,1,70),deleted:true}]
    const returns = [r(1,'reduceDebt'),r(2,'cashRefund')]
    await db.sales.bulkAdd(sales)
    await db.payments.bulkAdd(payments)
    await db.returns.bulkAdd(returns)
    const history = (sales,payments,returns=[]) => {
      const h = creditHistory({sales,payments,returns,customer:{...profile,balance:0}},shopDay())
      return [h.onTime,h.late]
    }
    Object.defineProperty(navigator, 'canShare', {configurable:true, value:() => true})
    Object.defineProperty(navigator, 'share', {value: async ({files}) => { window.shared = [files[0].type,files[0].size] }})
    return {
      advance:creditPreview({balance:-300,creditLimit:0}, 900, 700),
      freight:creditPreview({balance:500,creditLimit:1250}, 900, 200,{total:150,customerShare:100,received:30}),
      uncertain:history([sale(1,20,null)],[payment(1,5,900)]),
      mixed:history([sale(1,22,8),sale(2,20,10)],[payment(1,5,1800)]),
      returned:history([sale(1,20,10)],[],[{...r(5,'reduceDebt'),amount:900}]),
      mismatch:customerStatement({customer:profile,sales:[],payments:[],returns:[]},Date.now())
    }
  })
  assert.deepEqual(checks,{advance:{goods:200,freight:0,after:-100,excess:0},freight:{goods:700,freight:70,after:1270,excess:20},
    uncertain:[0,0],mixed:[0,0],returned:[0,0],mismatch:null})
  await nav('حساب‌ها')
  await page.locator('.account-row').filter({hasText:'حمید'}).click()
  await click('ویرایش حساب')
  const limit = page.getByLabel('حد قرض به افغانی (اختیاری)')
  await limit.fill('-50')
  assert.ok(await page.getByRole('button',{name:'ذخیره', exact:true}).isDisabled())
  await limit.fill('۱٬۰۰۰')
  await click('ذخیره')
  await review.getByText('۱٬۰۰۰ ؋').waitFor()
  await review.getByText(/۱ به‌وقت/).waitFor()
  assert.match(await text(review), /۵ روز گذشته.*۲۰۰ ؋.*۱۰ روز پیش.*۱ به‌وقت، ۱ با تأخیر/)
  const before = await businessSnapshot(page)
  await click('صورت‌حساب مشتری · PDF و واتساپ')
  const modal = page.getByRole('dialog',{name:'صورت‌حساب حمید'})
  const link = modal.getByRole('link',{name:'دریافت PDF'})
  await link.waitFor()
  await capture(modal,'credit-statement')
  const body = await text(modal)
  assert.match(body,/۳٬۶۰۰ ؋.*۱٬۰۰۰ ؋.*۲٬۰۰۰ ؋.*۱۰۰ ؋.*۱۰۰ ؋.*باقی قرض ۵۰۰ ؋/)
  assert.doesNotMatch(body,/خصوصی|دیگری|۶۱۳|حد قرض|احتیاط|خوش‌حسابی|۹٬۹۹۹/)
  await click('اشتراک در واتساپ')
  const download = page.waitForEvent('download')
  await link.click()
  const file = await download
  const bytes = await readFile(await file.path())
  const pdf = await PDFDocument.load(bytes)
  assert.equal(pdf.getTitle(),'صورت‌حساب حمید')
  assert.ok(pdf.getPageCount() >= 2)
  assert.deepEqual(await page.evaluate(() => window.shared), ['application/pdf',bytes.length])
  if (process.env.REVIEW_SHOTS) await file.saveAs(process.env.REVIEW_SHOTS + '/credit.pdf')
  await page.evaluate(() => Object.defineProperty(navigator,'canShare',{value:()=>false}))
  await click('اشتراک در واتساپ')
  await modal.getByText(/سپس فایل را در واتساپ/).waitFor()
  await page.keyboard.press('Escape')
  await modal.waitFor({state:'hidden'})
  await page.keyboard.press('Escape')
  await nav('فروش')
  await page.getByRole('button',{name:/بهار 42 سیاه/}).click()
  await click('قرض')
  await page.getByPlaceholder('جستجوی نام یا تلفن مشتری...').fill('حمید')
  await page.getByRole('button',{name:/^حمید/}).click()
  await review.getByText(/۱ به‌وقت/).waitFor()
  await capture(review,'credit-check')
  assert.match(await text(review), /قرض قبلی ۵۰۰ ؋.*قرض این فروش ۹۰۰ ؋.*۱٬۴۰۰ ؋.*۴۰۰ ؋ از حد.*۵ روز گذشته/)
  await click('نقد و قرض')
  await page.getByLabel('مبلغ دریافتی (نقد)',{exact:true}).fill('400')
  assert.doesNotMatch(await text(review), /از حد تعیین‌شده/)
  assert.match(await text(review),/پس از فروش ۱٬۰۰۰ ؋/)
  assert.deepEqual(await businessSnapshot(page),before)
  await page.getByLabel('مبلغ دریافتی (نقد)',{exact:true}).fill('300')
  await review.getByText(/۱۰۰ ؋ از حد/).waitFor()
  await click('ثبت فروش')
  await page.getByText(/فروش ثبت شد/).first().waitFor()
  const after = await businessSnapshot(page)
  assert.equal(after.customers[0].balance,1100)
  assert.equal(after.customers[0].creditLimit,1000)
  assert.equal(after.variants[0].stockQty,9)
  assert.equal(after.cashMovements.at(-1).amount,300)
  assert.equal(after.sales.length,before.sales.length+1)
  assert.deepEqual(after.payments,before.payments)
  assert.deepEqual(after.returns,before.returns)
  assert.deepEqual(errors,[])
  console.log('PASS credit preview, limits, repayment history, receipts, advances, shipping, PDF privacy and sharing, no preview writes, posting')
} finally { await app.close() }
