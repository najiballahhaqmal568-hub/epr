import {run} from './isolated.mjs'
await run('recovery',5293,async({device,log,backend})=>{
 const a=await device()
 const probe=async(name,fn)=>{try{log(name,await a.evaluate(fn))}catch(e){log(name,{error:e.message})}}
 await probe('cancelled backup download',async()=>{
   await clean();await sell(await item())
   const reminder=await import('/src/lib/backupReminder.ts')
   const before=await reminder.readBackupNudge()
   let blocked=0
   const cancel=e=>{if(e.target.download){e.preventDefault();blocked++}}
   const original=HTMLAnchorElement.prototype.click
   HTMLAnchorElement.prototype.click=function(){this.addEventListener('click',cancel,{once:true});original.call(this)}
   try{await reminder.downloadBackupNow()}finally{HTMLAnchorElement.prototype.click=original}
   return {before,blocked,after:await reminder.readBackupNudge(),recorded:!!await reminder.readLastBackupAt()}
 })
 await probe('stock and opening cash only',async()=>{
   await clean();await item(50);await ops.reconcile(25000)
   return {stock:50,cash:await ops.cashBalance(),reminder:await (await import('/src/lib/backupReminder.ts')).readBackupNudge()}
 })
 await probe('offline replacement after successful pre-sync then interrupted connection',async()=>{
   await clean();await go()
   const line=await item(2),prior=await ops.exportBackup()
   await sell(line);await go()
   const before=await state()
   let failure
   const real=window.fake
   window.fake={...real,rpc:async()=>({error:{message:'interrupted before staging'}})}
   try{await ops.importBackup(prior,'replace')}catch(e){failure=e.message}
   sync.stopSync();window.fake=real
   const pending=await sync.hasPendingCloudRestore(),after=await state()
   let accepted=true
   try{await sell(line)}catch{accepted=false}
   const afterNew=await state()
   window.fake={...real,rpc:async()=>({error:{message:'test retry'}})}
   try{await ops.importBackup(prior,'replace')}catch{}finally{sync.stopSync();window.fake=real}
   const afterRetry=await state()
   const priorCopy=await db.recoveryCopies.where('shopId').equals('fixture').first()
   const originalSales=JSON.parse(priorCopy.json).data.sales.length
   const staged=[]
   // Exercise successful staging after two failures, then deliberately
   // stop before ordinary sync. The fixture has no live server or real RPC.
   window.fake={...real,from(t){return t==='restore_staging'?{insert:async rows=>{staged.push(...rows);return {error:null}}}:real.from(t)},
     rpc:async name=>({data:name==='begin_shop_restore_batch'?'audit-batch':1})}
   try{await sync.replaceCloudWithLocalSnapshot()}finally{window.fake=real}
   const completed=!(await sync.hasPendingCloudRestore())
   const committedSales=staged.filter(r=>r.table_name==='sales'&&!r.deleted).length
   return {before,after,pending,failure,accepted,afterNew,afterRetry,originalSales,completed,committedSales}
 })
 await probe('unrelated database structure accepted as a replacement',async()=>{
   await clean();await sell(await item())
   const before=await state()
   const real=window.fake
   let sent=false
   window.fake={...real,rpc:async()=>{sent=true;return {error:{message:'test stop before staging'}}}}
   try{await ops.importBackup(JSON.stringify({app:'shoeErp',version:3,data:{}}),'replace')}catch{}finally{sync.stopSync();window.fake=real}
   return {before,after:await state(),pending:await sync.hasPendingCloudRestore(),reachedStaging:sent}
 })
 await probe('same backup with corrected transaction merged into older local copy',async()=>{
   await clean();Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false})
   await ops.reconcile(1000)
   const expense=await ops.addExpense({date:Date.now(),type:'business',amount:100,categoryName:'Rent'})
   const old=await ops.exportBackup()
   await ops.correctExpense(expense,{date:Date.now(),amount:200,cashPaid:200,reason:'update'})
   const updated=await ops.exportBackup(),expected=await state()
   await clean();await ops.importBackup(old,'merge');sync.stopSync()
   const before=await state(),snapshot=await ops.exportBackup()
   let conflict=''
   try{await ops.importBackup(updated,'merge')}catch(e){conflict=e.message}finally{sync.stopSync()}
   const unchanged=JSON.stringify(JSON.parse(snapshot).data)===JSON.stringify(JSON.parse(await ops.exportBackup()).data)
   return {expected,before,conflict,unchanged,after:await state()}
 })
 await probe('same backup with cancelled sale merged into earlier shop',async()=>{
   await clean()
   const id=await sell(await item())
   const previous=await ops.exportBackup()
   await ops.deleteSale(id)
   const updated=await ops.exportBackup(),expected=await state()
   await clean();await ops.importBackup(previous,'merge');sync.stopSync()
   const before=await state(),snapshot=await ops.exportBackup()
   let conflict=''
   try{await ops.importBackup(updated,'merge')}catch(e){conflict=e.message}finally{sync.stopSync()}
   const unchanged=JSON.stringify(JSON.parse(snapshot).data)===JSON.stringify(JSON.parse(await ops.exportBackup()).data)
   return {expected,before,conflict,unchanged,after:await state()}
 })
 await probe('duplicate numeric links in imported record',async()=>{
   await clean();await sell(await item())
   const snapshot=JSON.parse(await ops.exportBackup())
   snapshot.data.sales[0].lines[0].variantId=987654
   await clean()
   let failure=''
   try{await ops.importBackup(JSON.stringify(snapshot),'merge')}catch(e){failure=e.message}
   sync.stopSync()
   return {failure,state:await state(),foreignId:(await live('sales'))[0]?.lines[0].variantId}
 })
 await probe('stale integrity repair',async()=>{
   await clean();const line=await item(5)
   await db.variants.update(line.variantId,{stockQty:4})
   const stale=(await integrity.runIntegrityCheck()).mismatches.find(m=>m.kind==='variant')
   await sell(line)
   await integrity.fixMismatch(stale)
   return {stale,after:await state(),expected:4}
 })
 await probe('late freight on sold inventory',async()=>{
   await clean();const line=await item(0)
   const supplierId=await db.suppliers.add({name:'Vendor',kind:'supplier',balance:0})
   const purchase=await ops.addPurchase({date:Date.now(),supplierId,supplierName:'Vendor',lines:[{...line,unitCost:600}],paid:0,total:600})
   await sell(line)
   await ops.addLandingCost([purchase],100,'cash')
   const {netWorth}=await import('/src/lib/networth.ts')
   const {profitSummary}=await import('/src/lib/profit.ts')
   const profit=profitSummary({sales:await live('sales'),returns:[],expenses:await live('expenses'),variants:await live('variants'),readyTradeUuids:new Set(),readyReceiptUuids:new Set()})
   return {profit:profit.netProfit,assets:(await netWorth()).assets,state:await state(),saleCost:(await live('sales'))[0].lines[0].unitCost}
 })
 await probe('duplicate adjustment when closing same count',async()=>{
   await clean();const line=await item(4)
   await ops.applyStocktake([{variantId:line.variantId,counted:3}])
   await ops.applyStocktake([{variantId:line.variantId,counted:3}])
   return {state:await state(),adjustments:(await live('adjustments')).length}
 })
})
