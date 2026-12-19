import {run} from './isolated.mjs'
await run('volume',5292,async({device,log})=>{
 const p=await device()
 const posted=await p.evaluate(async()=>{
   const {profitSummary}=await import('/src/lib/profit.ts')
   const {netWorth}=await import('/src/lib/networth.ts')
   const count=2000,per=5
   const ids=await db.products.bulkAdd(Array.from({length:count},(_,i)=>({name:'Boot '+i,createdAt:1})),{allKeys:true})
   const variants=ids.flatMap(productId=>Array.from({length:per},(_,j)=>({productId,stockQty:2,purchasePrice:600,retailPrice:1000,wholesalePrice:950,lowStock:0,size:String(38+j),color:'black'})))
   const vids=await db.variants.bulkAdd(variants,{allKeys:true})
   await db.adjustments.bulkAdd(vids.map((variantId,i)=>({variantId,date:1,reason:'correction',qtyChange:2,unitCost:600,productName:'Boot '+Math.floor(i/per),size:variants[i].size,color:'black'})))
   const customers=await db.customers.bulkAdd(Array.from({length:100},(_,i)=>({name:'Customer '+i,type:'retail',balance:0})),{allKeys:true})
   const expected={cash:0,debt:0,profit:0,stock:20000,sales:0}
   const t=performance.now()
   for(let i=0;i<2000;i++){
     const paid=[0,250,750,1000][i%4],j=i*per
     const line={variantId:vids[j],productName:'Boot '+i,size:'38',color:'black',qty:1,unitPrice:1000}
     await sell(line,paid,customers[i%100])
     expected.cash+=paid;expected.debt+=1000-paid;expected.profit+=400;expected.stock--;expected.sales++
   }
   const salesMs=performance.now()-t
   const sales=await db.sales.toArray(),vs=await db.variants.toArray()
   const profit=profitSummary({sales,variants:vs,returns:[],expenses:[],readyTradeUuids:new Set(),readyReceiptUuids:new Set()}).netProfit
   const actual={cash:await ops.cashBalance(),debt:(await db.customers.toArray()).reduce((s,c)=>s+c.balance,0),profit,stock:vs.reduce((s,v)=>s+v.stockQty,0),sales:sales.length}
   const start=performance.now(),mismatches=(await integrity.runIntegrityCheck()).mismatches.length,integrityMs=performance.now()-start
   const worth=(await netWorth()).assets
   const exp=performance.now(),bytes=new Blob([await ops.exportBackup()]).size,backupMs=performance.now()-exp
   return {expected,actual,salesMs,integrityMs,mismatches,worth,expectedWorth:12800000,backupMs,bytes}
 })
 log('2000 completed sales, 10000 variants, 100 customers',posted)
 const encoding=await p.evaluate(async()=>{
   const sales=await db.sales.limit(25).toArray()
   const proto=Object.getPrototypeOf(db.variants)
   const original=proto.toArray
   let scans=0,rows=0
   proto.toArray=async function(...args){const out=await original.apply(this,args);if(this.name==='variants'){scans++;rows+=out.length}return out}
   const t=performance.now()
   try{for(const sale of sales)await sync.encodeRefs('sales',sale)}finally{proto.toArray=original}
   return {scans,rows,ms:performance.now()-t,documents:sales.length}
 })
 log('encode small sync batch',encoding)
})
