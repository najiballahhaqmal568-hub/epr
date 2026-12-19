import {run} from './isolated.mjs'
await run('counts',5297,async({device,log,backend})=>{
 const a=await device(),b=await device(),c=await device()
 const both=async fn=>[await a.evaluate(fn),await b.evaluate(fn)]
 const cycle=async()=>{await both(()=>go());await both(()=>go());await c.evaluate(()=>go());return [...await both(()=>state()),await c.evaluate(()=>state())]}
 const seed=async fn=>{
   backend.clear()
   await both(()=>clean());await c.evaluate(()=>clean())
   await a.evaluate(fn);await both(()=>go())
 }
 await seed(async()=>{await item(4)})
 await both(async()=>ops.applyStocktake([{variantId:(await live('variants'))[0].id,counted:3}]))
 log('two counts of three pairs from four',await cycle())
 await seed(async()=>{
   await ops.reconcile(5000)
   const line=await item(0)
   const supplierId=await db.suppliers.add({name:'Vendor',kind:'supplier',balance:0})
   await ops.addPurchase({date:Date.now(),supplierId,supplierName:'Vendor',lines:[{...line,unitCost:600}],paid:600,total:600})
 })
 log('paid purchase control',await both(()=>state()))
 await both(async()=>ops.cancelPurchase((await live('purchases'))[0].id))
 log('two cancellations of same purchase',await cycle())
 await seed(async()=>{
   const customerId=await db.customers.add({name:'Customer',type:'retail',balance:0})
   await sell(await item(1),250,customerId)
 })
 await both(async()=>ops.deleteSale((await live('sales'))[0].id))
 log('two cancellations of partly paid sale',await cycle())
})
