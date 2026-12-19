import {run} from './isolated.mjs'
await run('crosscheck',5295,async({device,log,backend})=>{
 const a=await device(),b=await device(),c=await device()
 const both=async fn=>[await a.evaluate(fn),await b.evaluate(fn)]
 const cycle=async()=>{await both(()=>go());await both(()=>go());await c.evaluate(()=>go());return [...await both(()=>state()),await c.evaluate(()=>state())]}
 const seed=async fn=>{
   backend.clear()
   await both(()=>clean());await c.evaluate(()=>clean())
   await a.evaluate(fn);await both(()=>go())
 }
 await seed(async()=>{await item(1)})
 const price=async()=> (await live('variants'))[0].retailPrice
 await a.evaluate(async()=>{const v=(await live('variants'))[0];await db.variants.update(v.id,{retailPrice:1400});await go()})
 const before=await both(price)
 await b.evaluate(async()=>{const v=(await live('variants'))[0];await sell({productName:'Boot',size:'42',color:'black',qty:1,unitPrice:1000,variantId:v.id});await go()})
 await cycle()
 log('price after stale sale with normal clocks',{before,after:[...await both(price),await c.evaluate(price)]})
 await seed(async()=>{await ops.reconcile(5000);const categoryId=await db.expenseCategories.add({name:'Rent'});await ops.addExpense({date:Date.now(),type:'business',amount:100,categoryId,categoryName:'Rent'})})
 for(const [p,amount] of [[a,200],[b,350]])await p.evaluate(async amount=>{const e=(await live('expenses'))[0];await ops.correctExpense(e.id,{date:e.date,amount,cashPaid:amount,reason:'correction'})},amount)
 log('two offline corrections without rename',await cycle())
 await seed(async()=>{
   await ops.reconcile(5000)
   await db.suppliers.add({name:'Landlord',balance:0,kind:'supplier'})
   await ops.addExpense({date:Date.now(),type:'business',amount:100,categoryName:'Rent'})
 })
 for(const [p,cashPaid] of [[a,350],[b,0]])await p.evaluate(async cashPaid=>{
   const e=(await live('expenses'))[0]
   const creditorId=(await live('suppliers'))[0].id
   await ops.correctExpense(e.id,{date:e.date,amount:350,cashPaid,creditorId,reason:'correction'})
 },cashPaid)
 log('credit-only correction after cash correction',await cycle())
 await seed(async()=>{await sell(await item())})
 await a.evaluate(async()=>ops.deleteSale((await live('sales'))[0].id))
 await b.evaluate(async()=>{
   const s=(await live('sales'))[0]
   await ops.addCustomerReturn({date:Date.now(),kind:'customer',refId:s.id,partyName:'Cash',lines:[{...s.lines[0],restock:true}],amount:1000,settlement:'cashRefund',reason:'size'})
 })
 log('cancellation collides with refund',await cycle())
 await seed(async()=>{await ops.reconcile(5000)})
 await both(async()=>{await ops.reconcile(4500)})
 log('both phones reconcile same 4500 till',await cycle())
})
