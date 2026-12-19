import {run} from './isolated.mjs'
await run('phones',5291,async({device,log,backend})=>{
 const a=await device(),b=await device(),c=await device()
 const both=async fn=>[await a.evaluate(fn),await b.evaluate(fn)]
 const cycle=async()=>{await both(()=>go());await a.evaluate(()=>go());await c.evaluate(()=>go());return [...await both(()=>state()),await c.evaluate(()=>state())]}
 const seed=async fn=>{
   backend.clear()
   await both(()=>clean());await c.evaluate(()=>clean())
   await a.evaluate(fn);await both(()=>go())
 }
 const single=async()=>{await item(1)}
 await seed(single)
 await a.evaluate(async()=>sell({productName:'Boot',size:'42',color:'black',qty:1,unitPrice:1000,variantId:(await live('variants'))[0].id}))
 log('control one sale',await cycle())
 await both(async()=>ops.deleteSale((await live('sales'))[0].id))
 log('same sale cancelled twice offline',await cycle())
 await seed(single)
 await both(async()=>sell({productName:'Boot',size:'42',color:'black',qty:1,unitPrice:1000,variantId:(await live('variants'))[0].id}))
 log('two phones sell last pair',await cycle())
 await seed(async()=>{await sell(await item())})
 await both(async()=>{
   const s=(await live('sales'))[0]
   await ops.addCustomerReturn({date:Date.now(),kind:'customer',refId:s.id,partyName:'Cash',lines:[{...s.lines[0],restock:true}],amount:1000,settlement:'cashRefund',reason:'size'})
 })
 log('same pair refunded on both phones',await cycle())
 await seed(async()=>{await ops.reconcile(5000);const categoryId=await db.expenseCategories.add({name:'Rent'});await ops.addExpense({date:Date.now(),type:'business',amount:100,categoryId,categoryName:'Rent'})})
 await a.evaluate(async()=>ops.renameCategory((await live('expenseCategories'))[0].id,'Shop rent'))
 log('rename category and compare prior receipts',await cycle())
 for(const [p,amount] of [[a,200],[b,350]])await p.evaluate(async amount=>{const e=(await live('expenses'))[0];await ops.correctExpense(e.id,{date:e.date,amount,cashPaid:amount,reason:'correction'})},amount)
 log('two offline corrections of same expense',await cycle())
 await seed(async()=>{await item(3)})
 await a.evaluate(async()=>{const v=(await live('variants'))[0];await sell({productName:'Boot',size:'42',color:'black',qty:1,unitPrice:1000,variantId:v.id})})
 backend.fail('cash_movements')
 const interrupted=await a.evaluate(async()=>{try{await go()}catch(e){return e.message}})
 await b.evaluate(()=>go())
 log('interrupted sale before cash upload',{interrupted,second:await b.evaluate(()=>state())})
 backend.fail('')
 log('after reconnect',await cycle())
 await seed(async()=>{await item(2)})
 await b.evaluate(async()=>{await sell({productName:'Boot',size:'42',color:'black',qty:1,unitPrice:1000,variantId:(await live('variants'))[0].id})})
 const unsent=await b.evaluate(()=>state())
 backend.restore()
 await b.evaluate(()=>go())
 const archived=await b.evaluate(async()=>{
   const rows=await db.recoveryCopies.where('shopId').equals('fixture').toArray()
   const snapshot=JSON.parse(rows.at(-1).json).data
   return {sales:snapshot.sales.length,cash:snapshot.cashMovements.reduce((n,m)=>n+m.amount,0)}
 })
 log('offline sale across authoritative restore',{unsent,after:await b.evaluate(()=>state()),archived})
 await seed(async()=>{await db.customers.add({name:'Test',balance:0,type:'retail'})})
 await a.evaluate(async()=>{const t=Date.now();Date.now=()=>t-300000;await db.customers.add({name:'Clock moved',type:'retail',balance:0});await go()})
 log('clock moved back five minutes',await cycle())
 await seed(async()=>{await item(1)})
 await a.evaluate(async()=>{const v=(await live('variants'))[0];await db.variants.update(v.id,{retailPrice:1400});await go()})
 await b.evaluate(async()=>{const v=(await live('variants'))[0];await sell({productName:'Boot',size:'42',color:'black',qty:1,unitPrice:1000,variantId:v.id});await go()})
 await a.evaluate(()=>go())
 log('sale on stale phone after price change',await both(async()=> (await live('variants'))[0].retailPrice))
})
