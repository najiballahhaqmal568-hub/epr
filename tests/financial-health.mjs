// Disposable browser database. localApp blocks all non-loopback requests.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { businessSnapshot, localApp } from './local-app.mjs'
import { contrastFailures } from './contrast.mjs'

const app = await localApp()
const { page } = app
const errors = []
page.on('pageerror', error => errors.push(error.message))
const entry = page.getByRole('button', { name:'بررسی مالی دکان', exact:true })
const modal = page.getByRole('dialog', { name:'بررسی مالی دکان', exact:true })
const button = (name) => modal.getByRole('button', { name })
const capture = async name => {
  if (!process.env.HEALTH_SCREENSHOTS) return
  mkdirSync('artifacts/health', {recursive:true})
  await page.screenshot({path:'artifacts/health/'+name+'.png'})
}
try {
  await page.clock.setFixedTime(new Date('2026-12-20T10:00:00Z'))
  await page.reload()
  await entry.click()
  await modal.getByText(/هیچ مشتری/).waitFor()
  await button(/گدام/).click()
  await modal.getByText(/با اسناد می‌خواند/).waitFor()
  await button(/معاملات/).click()
  await modal.getByText(/موردی با این نشانه/).waitFor()
  await button('بستن').click()
  const facts = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { addCalendarDays, startOfDay } = await import('/src/lib/format.ts')
    const { readFinancialHealth } = await import('/src/lib/financialHealth.ts')
    const { shopDay } = await import('/src/lib/paymentPromise.ts')
    const day = startOfDay()
    const at = d => addCalendarDays(day, d)
    const cust = (name, days, balance, deleted=false) => ({name, promiseDate:days == null ? undefined : shopDay()-days*86400000+27000000,balance,type:'retail',deleted})
    await db.customers.bulkAdd([
      cust('احمد', 1, 350),cust('مریم', 7, 900),cust('وحید', 8, 1000),cust('علی', 30, 150),cust('سمیرا', 31, 1200),
      cust('امروز', 0, 999),cust('آینده', -1, 999),cust('پرداخت', 5, 0),cust('حذف', 9, 999, true),
      cust('بی وعده', null, 999),cust('طلبکار', 1, -100)
    ])
    const productId = await db.products.add({name:'بوت چرمی', createdAt:1})
    const [v,short,held,ok] = await db.variants.bulkAdd([3,-1,2,0].map((stockQty,i)=>({
      productId,size:String(i+39),color:'سیاه',stockQty,purchasePrice:2000,retailPrice:3000,wholesalePrice:2800
    })),{allKeys:true})
    const adj = (variantId,qtyChange,more={})=>({date:at(-1),variantId,qtyChange,reason:'correction',...more})
    await db.adjustments.bulkAdd([adj(v,6),adj(held,2),adj(held,1,{deleted:true,countHeld:true,countEvidence:{basis:'x',counted:3}}),
      adj(ok,99,{deleted:true}),adj(ok,1,{uuid:'held-old',deleted:true,countHeld:true,countEvidence:{basis:'old',counted:1}}),
      adj(ok,0,{countEvidence:{basis:'recount',counted:0,clears:['held-old']}})])
    const sale = (variantId, cost, extra={})=>({date:at(-1),saleType:'retail',total:900,paid:900,discount:100,
      lines:[{variantId,qty:1,unitPrice:1000,unitCost:cost,productName:'بوت چرمی',color:'سیاه',size:'39'}],...extra})
    await db.sales.bulkAdd([sale(v,950),sale(short,undefined),sale(v,999,{deleted:true}),sale(v,1500,{date:at(-30)})])
    const expense = (date,amount,extra={})=>({date,amount,type:'business',categoryName:'ترانسپورت',...extra})
    await db.expenses.bulkAdd([
      ...[90,100,100,110,150].map((n,i)=>expense(at(-31-i),n)),
      expense(at(-2),300),expense(at(-1),301),expense(at(-1)+300000,301,{deleted:true}),
      expense(day,200),expense(day+300000,200),expense(day+600001,200),
      expense(day,200,{note:'جدا'}),expense(day,200,{creditAmount:200,cashPaid:0}),
      expense(day,800,{shopClosed:true}),expense(day,850,{type:'home'}),expense(day,900,{correctedByUuid:'corrected'}),
      expense(day,500,{shippingPaymentUuid:'freight'}),expense(at(1),400)
    ])
    const r = await readFinancialHealth(day, shopDay())
    return {
      ages:r.debt.map(x=>x.days), total:r.debt.reduce((s,x)=>s+x.customer.balance,0),
      issues:r.stock.map(x=>[x.variant.stockQty,x.expected,x.counts]),
      flags:r.activity.map(f=>[f.kind,f.kind==='loss'?f.cost:f.kind==='large'?f.median:f.expense.amount])
    }
  })
  assert.deepEqual(facts, {ages:[31,30,8,7,1],total:3600,issues:[[-1,-1,[]],[2,2,[3]],[3,4,[]]],
    flags:[['repeat',200],['loss',950],['large',100]]})
  await entry.getByText(/۳٬۶۰۰/).waitFor()
  const before = await businessSnapshot(page)
  await entry.click()
  await modal.getByRole('region',{name:'قرض‌های وعده‌گذشته'}).waitFor()
  await page.waitForTimeout(450)
  await capture('debt')
  await button(/۸ تا ۳۰/).click()
  await modal.getByText('۱٬۱۵۰ ؋').waitFor()
  assert.equal(await button(/دیدن حساب مشتری/).count(),2)
  await button(/وحید/).click()
  await page.locator('dialog[open]').nth(1).waitFor()
  await page.keyboard.press('Escape')
  await page.locator('dialog[open]').nth(1).waitFor({state:'detached'})
  await button(/گدام/).click()
  await modal.getByText('تفاوت با اسناد').waitFor()
  await modal.getByText('آخرین تغییرات موجودی').first().click()
  await capture('stock')
  await button(/معاملات/).click()
  await modal.getByText('احتمال مصرف تکراری').waitFor()
  await modal.getByText('زیان ۵۰ ؋').waitFor()
  await capture('activity')
  for(const [mode,width] of [['light',320],['sun',390],['dark',768]]) {
    await page.setViewportSize({width,height:800})
    await page.evaluate(async mode => (await import('/src/lib/displayMode.ts')).setDisplayMode(mode),mode)
    await page.waitForTimeout(450)
    for(const name of [/معاملات/,/گدام/,/وعده‌گذشته/]){
      await button(name).first().click()
      assert.equal(await modal.evaluate(d=>d.scrollWidth <= d.clientWidth+1),true,mode+' overflow')
      assert.deepEqual(await contrastFailures(page,'dialog[open]'),[],mode+' contrast')
    }
  }
  assert.deepEqual(await businessSnapshot(page),before)
  const checks = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { startOfDay, addCalendarDays } = await import('/src/lib/format.ts')
    const { currentPromises, promiseInput, promiseTimestamp, shopDay, daysLate, withCurrentPromises } = await import('/src/lib/paymentPromise.ts')
    const { readFinancialHealth, unusualActivity } = await import('/src/lib/financialHealth.ts')
    const day = startOfDay()
    const due = promiseTimestamp('2026-12-20')
    const dueDays = ['2026-12-20T10:00Z','2026-12-20T19:29:59Z','2026-12-20T19:30Z']
      .map(t => daysLate(due, shopDay(Date.parse(t))))
    const promiseDate = due-31*86400000
    const c = { id:100, name:'حساب آزمایشی', promiseDate, balance:800 }
    const first = { customerId:c.id, date:promiseDate-86400000, total:800, paid:0, lines:[], promiseDate }
    const next = { ...first, date:due, promiseDate:undefined }
    const paid = { partyId:c.id, partyType:'customer', date:due, amount:800 }
    const has = (customer, sales, payments=[], returns=[]) =>
      !!currentPromises([customer],sales,payments,returns)[0].promiseDate
    const promises = [
      has(c,[first,next],[paid]),
      has(c,[{...first,promiseDate:undefined},next],[paid]),
      has({...c,balance:400},[first],[{...paid,amount:400}]),
      has(c,[first],[{...paid,deleted:true}]),
      has(c,[first,next],[],[{kind:'customer',partyId:c.id,date:due-1,settlement:'reduceDebt',amount:800,lines:[]}]),
      has({...c,promiseSetAt:due+1},[first,next],[paid]),
      has({...c,promiseSetAt:due},[first,{...next,promiseDate}],[paid])
    ]
    await db.customers.add(c)
    await db.sales.bulkAdd([first,next])
    await db.payments.add(paid)
    const [visible] = await withCurrentPromises([c])
    const v = await db.variants.add({deleted:true,stockQty:0,productId:1,size:'42',color:'سیاه'})
    const count = (variantId,counted) => ({variantId,date:day,productName:'بوت آزمایشی',size:'42',color:'سیاه',
      reason:'correction',deleted:true,countHeld:true,qtyChange:counted,uuid:'held-'+variantId+'-'+counted,countEvidence:{basis:'x',counted}})
    await db.adjustments.bulkAdd([count(v,1),count(v,2),count(9999,4)])
    const report = await readFinancialHealth(day,shopDay())
    const missing = report.stock.filter(s=>s.variant.stockQty===undefined).map(s=>s.counts)
    const expense = (date,amount,extra={})=>({date,amount,type:'business',categoryName:'آب',...extra})
    const noon = new Date(day).setHours(12)
    const rows = [
      ...[90,100,100,101,101,155].map((amount,i)=>expense(addCalendarDays(day,-30-i),amount)),
      expense(noon,301),expense(noon,302,{dateOnly:true}),
      expense(noon,250),expense(noon,250),
      expense(day,240,{dateOnly:true}),expense(day,240,{dateOnly:true}),
      expense(noon,200,{dateOnly:false,by:'A'}),expense(noon+60000,200,{by:'B'}),
      expense(noon+360002,200,{by:'B'})
    ]
    const flags = unusualActivity([],rows,day).map(f=>[f.kind,f.expense.amount,f.median ?? f.previous.by])
    await db.expenses.bulkAdd(rows)
    return {dueDays, day:promiseInput(due), promises, settled:[!!visible.promiseDate,report.debt.some(x=>x.customer.id===c.id)],
      invoice:first.promiseDate===promiseDate, missing, flags}
  })
  assert.deepEqual(checks, {dueDays:[0,0,1],day:'2026-12-20',promises:[false,false,true,true,false,true,true],
    settled:[false,false],invoice:true,missing:[[1,2],[4]],flags:[['repeat',200,'A'],['large',302,100.5]]})
  await button(/گدام/).click()
  await modal.getByText(/۱، ۲ جوره/).waitFor()
  await button(/معاملات/).click()
  await modal.getByText(/۱۰۰٫۵ ؋/).waitFor()
  await button(/وعده‌گذشته/).click()
  await button(/همه/).click()
  assert.equal(await button(/امروز/).count(),0)
  await button(/وحید/).click()
  await page.locator('.party-promise.is-overdue').waitFor()
  const setDue = days => page.evaluate(async days => {
    const { db } = await import('/src/db.ts')
    const { shopDay } = await import('/src/lib/paymentPromise.ts')
    await db.customers.update(3,{promiseDate:shopDay()-days*86400000+27000000})
  }, days)
  await setDue(0)
  await page.locator('.party-promise:not(.is-overdue)').waitFor()
  await setDue(8)
  await page.locator('.party-promise.is-overdue').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('dialog[open]').nth(1).waitFor({state:'detached'})
  await page.evaluate(async()=>{const {db}=await import('/src/db.ts');await db.customers.update(5,{balance:0})})
  await modal.getByText('۲٬۴۰۰ ؋').waitFor()
  await button(/معاملات/).click()
  await button(/دیدن فاکتور/).click()
  await modal.waitFor({state:'detached'})
  await page.locator('dialog[open]').first().waitFor()
  assert.deepEqual(errors,[])
  console.log('PASS settled, partial, renewed and undone promises, Kabul midnight and same-day styling, removed stock, date-only and cross-operator expenses, fractional median')
  console.log('PASS health rules, date boundaries, evidence, live updates, empty states, account and invoice links, unchanged ledger and three display modes')
} finally { await app.close() }
