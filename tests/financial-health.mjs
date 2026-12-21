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
  await page.clock.setFixedTime(new Date(2026, 11, 20, 13, 45))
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
    const day = startOfDay()
    const at = d => addCalendarDays(day, d)
    const cust = (name, days, balance, deleted=false) => ({name, promiseDate:days == null ? undefined : at(-days),balance,type:'retail',deleted})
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
    const r = await readFinancialHealth(day)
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
  await page.evaluate(async()=>{const {db}=await import('/src/db.ts');await db.customers.update(5,{balance:0})})
  await modal.getByText('۲٬۴۰۰ ؋').waitFor()
  await button(/معاملات/).click()
  await button(/دیدن فاکتور/).click()
  await modal.waitFor({state:'detached'})
  await page.locator('dialog[open]').first().waitFor()
  assert.deepEqual(errors,[])
  console.log('PASS health rules, date boundaries, evidence, live updates, empty states, account and invoice links, unchanged ledger and three display modes')
} finally { await app.close() }
