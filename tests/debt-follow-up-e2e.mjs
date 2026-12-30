// Disposable local shop with no external transport. Test reminders and both sides of a goods settlement.
import assert from 'node:assert/strict'
import { localApp, businessSnapshot } from './local-app.mjs'

const app = await localApp()
const { page } = app
const errors = []
page.on('pageerror', e => errors.push(e.message))
page.on('dialog', d => d.accept())
const button = name => page.getByRole('button', { name, exact: typeof name === 'string' })
const card = name => page.getByRole('article', { name })
const retail = card('حامد')
const action = name => retail.getByRole('button', { name })
const check = async (balance, shop, home) => {
  const state = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { netWorth } = await import('/src/lib/networth.ts')
    const { expensesForPeriod } = await import('/src/lib/fixedExpenses.ts')
    const { profitSummary } = await import('/src/lib/profit.ts')
    const { readCollections } = await import('/src/lib/customerCollections.ts')
    const { runAccountReview } = await import('/src/lib/accountReview.ts')
    const { validateBackup } = await import('/src/lib/backupValidation.ts')
    const { customerStatement } = await import('/src/lib/customerStatement.ts')
    const { readCustomerBook } = await import('/src/lib/customerBook.ts')
    const backup = Object.fromEntries(await Promise.all(db.tables.map(async t => [t.name, await t.toArray()])))
    validateBackup(3, backup, false)
    const expenses = await expensesForPeriod(0, Date.now()+1)
    const { netProfit } = profitSummary({ expenses, sales: [], returns: [], variants: [],
      readyTradeUuids: new Set(), readyReceiptUuids: new Set() })
    const { cash, stock, pairs } = await netWorth()
    const { all } = await readCollections(Date.now())
    const book = await readCustomerBook(backup.customers[0].id)
    const statement = JSON.stringify(customerStatement(book, Date.now()))
    const review = await runAccountReview()
    return { balance: book.customer.balance, cash, stock, pairs, netProfit,
      household: expenses.filter(e => e.partnerName === 'شریک').reduce((sum,e) => sum + e.drawAmount,0),
      goods: all.goods, receipts: all.cash, expenses: backup.expenses.length,
      statement: statement.includes('کاغذ'), mismatches: review.mismatches, difference: review.capital.difference, draws: review.capital.draws }
  })
  assert.deepEqual(state, { balance, cash: 5000, stock: 1200, pairs: 4, netProfit: -shop || 0,
    household: home, goods: shop+home, receipts: 0, expenses: 0, statement: shop > 0, mismatches: [], difference: 0, draws: home })
}
try {
  await page.setViewportSize({width: 320, height: 780})
  await page.clock.setFixedTime(new Date('2026-09-29T08:00Z'))
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { addOpeningDebt, setOpeningStock } = await import('/src/lib/ops.ts')
    const { promiseTimestamp } = await import('/src/lib/paymentPromise.ts')
    const date = Date.now()
    const first = await db.customers.add({ name:'حامد', type:'retail', balance:0, phone:'۰۷۰۰۱۲۳۴۵۶', area:'کارته چهار', createdAt: date })
    const second = await db.customers.add({ name:'جواد', type:'wholesale', balance:0, createdAt:date })
    await addOpeningDebt('customer', first, 'حامد', 5000)
    await addOpeningDebt('customer', second, 'جواد', 800)
    await db.customers.update(second, { promiseDate:promiseTimestamp('2026-09-27') })
    await db.suppliers.add({ name:'شریک', kind:'partner', balance:0, capital:12000, share:100 })
    await db.settings.put({key:'partnershipStart',value:date-1000})
    await db.cashMovements.add({ date, type:'capitalIn', amount:5000 })
    const productId = await db.products.add({name:'کفش',createdAt:date})
    const variant = await db.variants.add({ productId, size:'',color:'',stockQty:0,purchasePrice:300,retailPrice:500,wholesalePrice:450 })
    await setOpeningStock(variant, 4)
  })
  await check(5000,0,0)
  await page.locator('nav').getByRole('button',{name:'حساب‌ها'}).click()
  await button('پیگیری قرض‌ها').click()
  await button('پیشنهادهای امروز').click()
  await retail.waitFor()
  assert.equal(await page.getByRole('article').first().getAttribute('aria-label'),'جواد')
  assert.equal(await retail.locator('a').first().getAttribute('href'),'tel:+93700123456')
  assert.equal(await retail.locator('a').last().getAttribute('href'),'https://wa.me/93700123456')
  assert(await retail.evaluate(el => el.scrollWidth <= el.clientWidth))
  await page.getByText(/مشخصات ناقص و برنامه/).click()
  await button(/^بدون شماره ·/).click()
  await retail.waitFor({state:'hidden'})
  await button('تکمیل مشخصات').click()
  await page.getByLabel('منطقه',{exact:true}).fill('قلعه فتح‌الله')
  await page.getByLabel('شمارهٔ تیلفون').fill('0799887766')
  await page.getByLabel('مشتری دوکاندار است').check()
  await button('ذخیره').click()
  await card('جواد').waitFor({state:'hidden'})
  await button(/^کار امروز ·/).click()
  await page.getByLabel('دفتر مشتریان').selectOption('shop')
  await card('جواد').waitFor()
  assert.equal(await retail.count(),0)
  await page.getByLabel('دفتر مشتریان').selectOption('')
  await page.getByLabel('انتخاب منطقه').selectOption({label:'کارته چهار'})
  await retail.waitFor()
  assert.equal(await card('جواد').count(),0)
  await action('ثبت پیگیری').click()
  await page.getByLabel('نتیجهٔ پیگیری').selectOption('noAnswer')
  await button('ذخیرهٔ پیگیری').click()
  await retail.waitFor({state:'hidden'})
  await button(/^همه ·/).click()
  await retail.getByText(/جواب نداد/).waitFor()
  await action('ثبت پیگیری').click()
  await page.getByLabel('نتیجهٔ پیگیری').selectOption('promise')
  await page.getByLabel('روز وعدهٔ پرداخت').selectOption('10')
  await page.getByLabel(/مبلغ وعده به افغانی/).fill('۱۰۰۰')
  await button('ذخیرهٔ پیگیری').click()
  await retail.getByText(/وعدهٔ پرداخت · .*۱٬۰۰۰/).waitFor()
  await check(5000,0,0)
  await page.clock.setFixedTime(new Date('2026-09-29T08:01Z'))
  await action(/حامد/).click()
  await button('جنس گرفتیم').click()
  await page.getByLabel('نام و مقدار جنس').fill('کاغذ')
  await page.getByLabel('قیمت توافقی مجموع به افغانی').fill('۵۰۰۱')
  await button('مصرف دکان').click()
  assert(await button('ثبت جنس و کسر از قرض').isDisabled())
  await page.getByLabel('قیمت توافقی مجموع به افغانی').fill('۱٬۰۰۰')
  await button('ثبت جنس و کسر از قرض').click()
  await retail.getByText(/آخرین رسید · ۱٬۰۰۰/).waitFor()
  await retail.getByText('بدون وعدهٔ پرداخت').waitFor()
  await check(4000,1000,0)
  await action(/حامد/).click()
  await page.getByRole('dialog',{name:'حامد',exact:true}).getByText('بیشتر',{exact:true}).click()
  await button('حساب مشتری').click()
  await button('برگشت جنس مصرفی').click()
  await page.getByText('جنس مصرفی برگشت‌شده').waitFor()
  await check(5000,0,0)
  await page.keyboard.press('Escape')
  await retail.getByText(/وعدهٔ پرداخت · .*۱٬۰۰۰/).waitFor()
  await action('جنس مصرفی گرفتیم').click()
  await page.getByLabel('نام و مقدار جنس').fill('برنج')
  await page.getByLabel('قیمت توافقی مجموع به افغانی').fill('300')
  await button('مصرف خانه').click()
  const owner = page.getByLabel('از سهم کی کم شود؟')
  await owner.waitFor()
  assert(await button('ثبت جنس و کسر از قرض').isDisabled())
  await owner.selectOption({ label:'شریک' })
  await button('ثبت جنس و کسر از قرض').click()
  await retail.getByText(/آخرین رسید · ۳۰۰/).waitFor()
  await check(4700,0,300)
  const snapshot = await businessSnapshot(page)
  assert.equal(snapshot.customers[0].contacts.length,2)
  assert(snapshot.payments.find(p => p.deleted && p.consumption).cancelledAt)
  const guards = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { receiveConsumption } = await import('/src/lib/consumption.ts')
    const { deletePayment } = await import('/src/lib/ops.ts')
    const { nextContact, wholeAmount } = await import('/src/lib/debtFollowUp.ts')
    const { shopDay } = await import('/src/lib/paymentPromise.ts')
    const c = (await db.customers.toArray())[0]
    const p = await db.payments.filter(p => p.consumption && !p.deleted).first()
    const day = 86400000, today = shopDay()
    const recent = { ...c, contacts:c.contacts.slice(1), promiseDate:undefined }
    const next = (customer, weekday) => (nextContact(customer,today,undefined,weekday).next-today)/day
    const refused = fn => fn().then(() => false, () => true)
    return [next(recent),next({...recent,type:'wholesale'}),next(recent,6),next(c),
      next({...c,contacts:[{...c.contacts[0],next:today+day}]}),wholeAmount('1,0'),
      await refused(() => receiveConsumption(c,'قلم',5000,'business')),
      await refused(() => receiveConsumption(c,'برنج',300,'home')),
      await refused(() => receiveConsumption({...c,balance:5000},'برنج',300,'business')),
      await refused(() => deletePayment(p.id))]
  })
  assert.deepEqual(guards,[7,1,4,3,1,0,true,true,true,true])
  assert.deepEqual(await businessSnapshot(page), snapshot)
  const replay = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { encodeRefs, applyRemoteRow } = await import('/src/lib/sync.ts')
    const p = await db.payments.filter(p => p.consumption && p.deleted).first()
    const data = await encodeRefs('payments',p)
    delete data.cancelledAt
    delete data.cancelledReason
    const deliver = (amount, deleted = false) => applyRemoteRow('payments',
      { uuid:p.uuid, deleted, data:{...data,amount,deleted} })
    await deliver(p.amount)
    const blocked = await deliver(2000).then(() => false, () => true)
    const active = await db.payments.filter(p => p.consumption && !p.deleted).first()
    const row = {uuid:active.uuid, deleted:false, data:await encodeRefs('payments',active)}
    await applyRemoteRow('payments',row)
    return [blocked,(await db.payments.get(p.id)).deleted]
  })
  assert.deepEqual(replay,[true,true])
  await check(4700,0,300)
  assert.deepEqual(errors,[])
  console.log('PASS regions, retail calls, visits, promises, goods for shop/home, correction, cash, stock, profit, backup and integrity')
} catch(error) {
  console.error(errors,(await page.locator('body').innerText()).slice(-1200))
  throw error
} finally { await app.close() }
