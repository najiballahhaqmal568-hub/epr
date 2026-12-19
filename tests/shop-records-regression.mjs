// Run from the epr checkout with node tests/shop-records-regression.mjs. No live backend.
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import assert from 'node:assert/strict'
const server = await createServer({server:{host:'127.0.0.1',port:5279,strictPort:true}})
let browser
try {
  await server.listen()
  browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'})
  const device = async () => {
    const page = await browser.newPage({ serviceWorkers:'block' })
    await page.route('**/*', route => {
      const u = new URL(route.request().url())
      if (u.origin !== 'http://127.0.0.1:5279') return route.abort()
      if (u.pathname === '/review') return route.fulfill({ contentType:'text/html', body:'<html><body></body></html>' })
      if (u.pathname === '/src/lib/supa.ts') return route.fulfill({contentType:'application/javascript',body:'export async function getSupa(){return window.fake};export async function getProfile(){return {shop_id:"demo",role:"owner"}}'})
      return route.continue()
    })
    await page.goto('http://127.0.0.1:5279/review')
    await page.evaluate(async () => {
      const {db,SYNC_TABLES}=await import('/src/db.ts')
      const ops=await import('/src/lib/ops.ts'), sync=await import('/src/lib/sync.ts')
      await db.open()
      const reset=async()=>{for(const t of [...SYNC_TABLES,'syncState']) await db.table(t).clear()}
      const item=async(stockQty=1)=>{
        const productId=await db.products.add({name:'Shoe',createdAt:Date.now()})
        const variantId=await ops.addVariant({productId,stockQty,purchasePrice:600,retailPrice:1000,size:'42',color:'black'},'Shoe')
        return {variantId,productName:'Shoe',size:'42',color:'black',qty:1,unitPrice:1000}
      }
      const sale=async(line)=>ops.addSale({date:Date.now(),saleType:'retail',lines:[line],total:1000,paid:1000})
      const refund=async(id,restock)=>ops.addCustomerReturn({date:Date.now(),kind:'customer',refId:id,partyName:'Cash',lines:[{...(await db.sales.get(id)).lines[0],restock}],reason:'test',settlement:'cashRefund',amount:1000})
      const exportRows=async tables=>{
        const rows=[]
        for(const t of tables)for(const r of await db.table(t).toArray())rows.push([t,{uuid:r.uuid,deleted:!!r.deleted,data:await sync.encodeRefs(t,r)}])
        return JSON.parse(JSON.stringify(rows))
      }
      const replay=async rows=>{for(const [t,row] of rows) await sync.applyRemoteRow(t,row)}
      Object.assign(window,{db,ops,sync,reset,item,sale,refund,exportRows,replay})
      await reset()
    })
    return page
  }
  const a=await device(),b=await device()
  const checks=[]
  const check=(name,actual,expected)=>{
    let pass=true
    try {assert.deepEqual(actual,expected)} catch {pass=false}
    checks.push({name,actual,expected,pass})
    console.log(JSON.stringify(checks.at(-1)))
  }
  const local=await a.evaluate(async()=>{
    const {profitSummary}=await import('/src/lib/profit.ts')
    const {computeNetWorth}=await import('/src/lib/networth.ts')
    const worth=async()=>computeNetWorth({variants:await db.variants.toArray(),purchases:[],customers:[],suppliers:[],movements:await db.cashMovements.toArray()})
    const results=[]
    for (const restock of [true,false]){
      await reset()
      const line=await item(),before=await worth(),id=await sale(line)
      await refund(id,restock)
      const summary=profitSummary({sales:await db.sales.toArray(),returns:await db.returns.toArray(),expenses:await db.expenses.toArray(),variants:await db.variants.toArray(),readyTradeUuids:new Set(),readyReceiptUuids:new Set()})
      const after=await worth()
      const impact=await ops.deleteSaleImpact(id)
      await ops.deleteSale(id)
      results.push({profit:summary.netProfit,delta:after.assets-before.assets,preview:impact.after,actual:await ops.cashBalance()})
    }
    await reset()
    const line=await item(),id=await sale(line)
    await ops.deleteVariants([line.variantId])
    await ops.deleteSale(id)
    const v=await db.variants.get(line.variantId)
    const hidden={deleted:v.deleted,stockQty:v.stockQty,pairs:(await worth()).pairs,visibleStockValue:(await worth()).stock}
    return {results,hidden}
  })
  check('Restocked control, profit vs asset change',local.results[0].profit,local.results[0].delta)
  check('Damaged refund, profit vs asset change',local.results[1].profit,local.results[1].delta)
  check('Cash after cancelling refunded sale, preview vs posted',local.results[0].preview,local.results[0].actual)
  check('Stock after cancelling last sale of archived size',local.hidden,{deleted:false,stockQty:1,pairs:1,visibleStockValue:600})
  const seed=await a.evaluate(async()=>{
    await reset()
    const line=await item(0)
    const supplierId=await db.suppliers.add({name:'Vendor',balance:0,kind:'supplier'})
    await ops.addPurchase({date:Date.now(),supplierId,supplierName:'Vendor',lines:[{...line,unitCost:600,qty:5}],total:3000,paid:0,received:false})
    return exportRows(['products','variants','suppliers','purchases'])
  })
  await b.evaluate(rows=>replay(rows),seed)
  const receive=async page=>page.evaluate(async()=>{
    await ops.receivePurchase((await db.purchases.toArray())[0].id)
    return exportRows(['purchases','adjustments'])
  })
  const first=await receive(a),second=await receive(b)
  const stock=async(page,rows)=>page.evaluate(async rows=>{
    await replay(rows)
    return (await db.variants.toArray())[0].stockQty
  },rows)
  check('Replaying same receipt control',await stock(a,first),5)
  check('Two phones receive same five pairs before sync',[await stock(a,second),await stock(b,first)],[5,5])
  const lender=await a.evaluate(async()=>{
    await reset()
    const id=await ops.addLender({name:'Lender',phone:'111',note:'Old'})
    const before=await exportRows(['suppliers'])
    await ops.updateLender(id,{name:'Updated',phone:'',note:''})
    const after=await exportRows(['suppliers'])
    const row=await db.suppliers.get(id)
    return {before,after,local:[row.name,row.phone||'',row.note||'']}
  })
  const contact=await b.evaluate(async({before,after})=>{
    await reset()
    await replay(before)
    await replay(after)
    const row=(await db.suppliers.toArray())[0]
    return [row.name,row.phone||'',row.note||'']
  },lender)
  check('Cleared lender fields after JSON replay',contact,lender.local)
  const discount=await b.evaluate(async()=>{
    await reset()
    const {returnRefund,priorReturnsOf}=await import('/src/lib/returns.ts')
    const customerId=await db.customers.add({name:'Customer',type:'retail',balance:0,createdAt:Date.now()})
    const line=await item(2)
    const id=await ops.addSale({customerId,date:Date.now(),saleType:'retail',lines:[{...line,qty:2}],total:1999,discount:1,paid:0})
    const doc=await db.sales.get(id)
    async function one(){
      const prior=priorReturnsOf(doc,await db.returns.toArray())
      const {amount}=returnRefund(doc,prior,[1])
      return ops.addCustomerReturn({date:Date.now(),kind:'customer',partyId:customerId,refId:id,partyName:'Customer',lines:[{...doc.lines[0],qty:1,restock:true}],reason:'test',settlement:'reduceDebt',amount})
    }
    const first=await one()
    await one()
    await ops.cancelCustomerReturn(first,'test')
    await one()
    return {credited:priorReturnsOf(doc,await db.returns.toArray()).reduce((s,r)=>s+r.amount,0),balance:(await db.customers.get(customerId)).balance}
  })
  check('Re-enter first of two discounted credit returns',discount,{credited:1999,balance:0})
  const partial=await b.evaluate(async()=>{
    const {returnRefund}=await import('/src/lib/returns.ts')
    const line={variantId:1,qty:1,unitPrice:1000}
    const doc={total:1999,discount:1,lines:[{...line,qty:2}]}
    const prior={lines:[line],amount:950,discount:50,invoiceDiscount:0}
    const amount=returnRefund(doc,[prior],[1]).amount
    const legacy=returnRefund(doc,[{lines:[line],amount:1000}],[1]).amount
    return [amount,legacy]
  })
  check('Withheld amount stays separate from discount and legacy returns stay capped',partial,[999,999])
  const merge=await b.evaluate(async()=>{
    await reset()
    Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false})
    const line=await item()
    const backup=await ops.exportBackup()
    await sale(line)
    const read=async()=>({sales:await db.sales.count(),cash:await ops.cashBalance(),stock:(await db.variants.get(line.variantId)).stockQty})
    const before=await read()
    const result=await ops.importBackup(backup,'merge')
    sync.stopSync()
    return {before,after:await read(),result}
  })
  check('Offline safe merge preserves unsynced sale',merge.after,merge.before)
  const merged=await b.evaluate(async()=>{
    await reset()
    const line=await item(4)
    const customerId=await db.customers.add({name:'Shared',balance:0,type:'retail'})
    const localBackup=await ops.exportBackup()
    await ops.addSale({date:Date.now(),customerId,saleType:'retail',lines:[line],total:1000,paid:300})
    const other=JSON.parse(await ops.exportBackup())
    // The other device uses different foreign keys and the same numeric sale ID.
    const {data}=other
    data.customers[0].id=444
    data.variants[0].id=555
    data.sales[0].customerId=444
    data.sales[0].lines[0].variantId=555
    data.adjustments[0].variantId=555
    await reset()
    await ops.importBackup(localBackup,'merge')
    sync.stopSync()
    await db.syncState.delete('restorePushMode')
    await sale(line)
    await db.customers.update(customerId,{name:'Newer'})
    await db.syncState.put({key:'deviceId',value:'local-device'})
    for(let i=0;i<2;i++){
      await ops.importBackup(JSON.stringify(other),'merge')
      sync.stopSync()
    }
    const customer=await db.customers.get(customerId)
    const imported=await db.sales.where('uuid').equals(data.sales[0].uuid).first()
    const cash=await db.cashMovements.where('uuid').equals(data.cashMovements[0].uuid).first()
    const {runIntegrityCheck}=await import('/src/lib/integrity.ts')
    const before=await db.products.count()
    const bad=structuredClone(other)
    bad.data.products.push({...bad.data.products[0],id:999,uuid:crypto.randomUUID()})
    bad.data.sales.push({...bad.data.sales[0],id:999,uuid:crypto.randomUUID(),customerId:987654})
    let rejected=false
    try{await ops.importBackup(JSON.stringify(bad),'merge')}catch{rejected=true}
    sync.stopSync()
    return {cash:await ops.cashBalance(),qty:(await db.variants.get(line.variantId)).stockQty,
      sales:await db.sales.count(),customer:customer.name,balance:customer.balance,
      mapped:imported.customerId===customerId&&imported.lines[0].variantId===line.variantId&&cash.refId===imported.id,
      pending:(await db.syncState.get('mergeRows:sales')).value.length,device:(await db.syncState.get('deviceId')).value,
      integrity:(await runIntegrityCheck()).mismatches.length,rollback:rejected&&before===await db.products.count()}
  })
  check('Merge twice with different IDs, preserve local edits and reject broken links atomically',merged,
    {cash:1300,qty:2,sales:2,customer:'Newer',balance:700,mapped:true,pending:1,device:'local-device',integrity:0,rollback:true})
  const archived=await b.evaluate(async()=>{
    await reset()
    const line=await item(), id=await sale(line)
    const productId=(await db.variants.get(line.variantId)).productId
    await ops.deleteProduct(productId)
    await ops.deleteSale(id)
    const product=await db.products.get(productId),variant=await db.variants.get(line.variantId)
    return [product.deleted,variant.deleted,variant.stockQty,await ops.cashBalance(),(await db.sales.get(id)).deleted]
  })
  check('Reversal reopens product and size and keeps cancelled sale',archived,[false,false,1,0,true])
  const stale=await a.evaluate(async()=>{
    await reset()
    let clock=1800000000000,remote,uploads=[],duringUpload
    Date.now=()=>clock
    window.fake={auth:{getSession:async()=>({data:{session:{}}})},from(t){
      let filters=[]
      const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,gte:(k,v)=>{filters.push(r=>r[k]>=v);return q},
        or:expr=>{const stamp=expr.split(',')[0].slice('updated_at.gt.'.length);filters.push(r=>r.updated_at>stamp);return q},
        single:async()=>({data:{restore_generation:0}}),
        upsert:async(rows,opts)=>{
          if(t==='customers'&&(!remote||!opts.ignoreDuplicates)){
            remote={...structuredClone(rows[0]),updated_at:new Date(clock).toISOString()}
            uploads.push(remote.data.name)
            if(duringUpload) {const edit=duringUpload;duringUpload=null;await edit()}
          }
          return {error:null}
        },
        then:(res,rej)=>Promise.resolve({data:t==='customers'&&remote&&filters.every(f=>f(remote))?[remote]:[],error:null}).then(res,rej)}
      return q
    }}
    await db.customers.add({name:'Original',type:'retail',balance:0,createdAt:clock})
    clock+=100
    await sync.syncNow(true)
    clock+=10000
    remote={...remote,device_id:'B',data:{...remote.data,name:'Corrected'},updated_at:new Date(clock).toISOString()}
    clock+=20000
    await sync.syncNow(true)
    const initial={uploads:[...uploads],server:remote.data.name,phone:(await db.customers.toArray())[0].name}
    const id=(await db.customers.toArray())[0].id
    clock+=100
    await db.customers.update(id,{name:'Edit 1'})
    duringUpload=()=>db.customers.update(id,{name:'Edit 2'})
    await sync.syncNow(true)
    await sync.syncNow(true)
    clock+=30000
    await sync.syncNow(true)
    return {initial,uploads}
  })
  check('Unchanged phone sync after another phone edited customer',stale.initial,{uploads:['Original'],server:'Corrected',phone:'Corrected'})
  check('Edit during upload in the same millisecond is sent exactly once',stale.uploads,['Original','Edit 1','Edit 2'])
  console.log('Mismatches:',checks.filter(c=>!c.pass).length)
  if(checks.some(c=>!c.pass))process.exitCode=1
} finally {await browser?.close();await server.close()}
