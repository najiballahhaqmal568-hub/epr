import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'
import {mkdirSync,writeFileSync} from 'node:fs'
mkdirSync(new URL('../../artifacts/audit/',import.meta.url), {recursive:true})
export async function run(label,port,fn) {
 const server=await createServer({root:fileURLToPath(new URL('../../',import.meta.url)),cacheDir:fileURLToPath(new URL('../../artifacts/audit/.vite-'+label,import.meta.url)),server:{host:'127.0.0.1',port,strictPort:true}})
 const report=[]
 const log=(name,result)=>{const record={name,result};report.push(record);console.log(JSON.stringify(record));writeFileSync(new URL('../../artifacts/audit/'+label+'.json',import.meta.url),JSON.stringify(report,null,2))}
 let browser
 try {
 await server.listen()
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
 const origin='http://127.0.0.1:'+port
 const store=new Map()
 let tick=0,gen=0,failTable=''
 const table=t=>{if(!store.has(t))store.set(t,new Map());return store.get(t)}
 const backend={clear(){store.clear();gen=0;failTable=''},table,restore(){gen++;for(const t of store.values())for(const row of t.values())row.generation=gen},fail(t){failTable=t}}
 const device=async()=>{
   const p=await browser.newPage({serviceWorkers:'block'})
   await p.route('**/*',r=>{
     const u=new URL(r.request().url())
     if(u.origin!==origin)return r.abort()
     if(u.pathname==='/audit')return r.fulfill({contentType:'text/html',body:'<body></body>'})
     if(u.pathname==='/src/lib/supa.ts')return r.fulfill({contentType:'application/javascript',body:'export async function getSupa(){return window.fake};export async function getProfile(){return {shop_id:"fixture",role:"owner"}}'})
     return r.continue()
   })
   await p.exposeFunction('requestFixture',({t,op,rows,opts,filters,limit})=>{
     if(op==='generation')return {data:{restore_generation:gen}}
     if(op==='upsert'){
       if(failTable===t)return {error:{message:'simulated disconnect'}}
       for(const row of rows)if(!opts.ignoreDuplicates||!table(t).has(row.uuid))table(t).set(row.uuid,{...row,updated_at:new Date(1800000000000+(++tick)).toISOString()})
       return {error:null}
     }
     const list=[...table(t).values()].filter(row=>filters.every(([kind,k,v])=>kind==='eq'?row[k]===v:kind==='in'?v.includes(row[k]):kind==='gte'?row[k]>=v:row.updated_at>k||(row.updated_at===k&&row.uuid>v)))
     return {data:list.sort((a,b)=>a.updated_at.localeCompare(b.updated_at)||a.uuid.localeCompare(b.uuid)).slice(0,limit),error:null}
   })
   const initialize = async reset=>{
     const {db,SYNC_TABLES,accessFlags}=await import('/src/db.ts')
     const ops=await import('/src/lib/ops.ts'),sync=await import('/src/lib/sync.ts'), integrity=await import('/src/lib/integrity.ts')
     await db.open()
     const clean=async()=>{sync.stopSync();accessFlags.readOnly=false;for(const t of db.tables)await t.clear()}
     const item=async(qty=1,cost=600)=>{
       const productId=await db.products.add({name:'Boot',createdAt:Date.now()})
       const variantId=await ops.addVariant({productId,stockQty:qty,purchasePrice:cost,retailPrice:1000,wholesalePrice:950,size:'42',color:'black',lowStock:0},'Boot')
       return {productName:'Boot',size:'42',color:'black',qty:1,unitPrice:1000,variantId}
     }
     const sell=async(line,paid=1000,customerId)=>ops.addSale({date:Date.now(),lines:[line],total:1000,paid,customerId,saleType:'retail'})
     const live=async t=>(await db.table(t).toArray()).filter(r=>!r.deleted)
     const state=async()=>({stock:(await live('variants')).map(v=>v.stockQty),sales:(await live('sales')).length,cash:await ops.cashBalance(),returns:(await live('returns')).length,expenses:(await live('expenses')).map(e=>[e.categoryName,e.amount]),customers:(await live('customers')).map(c=>[c.name,c.balance]),suppliers:(await live('suppliers')).map(s=>s.balance),mismatches:(await integrity.runIntegrityCheck()).mismatches.length})
     const go=()=>sync.syncNow(true)
     const fake={auth:{getSession:async()=>({data:{session:{}}})},from(t){
       const filters=[];let limit=1000;const req=(op,extra={})=>window.requestFixture({op,t,filters,limit,...extra})
       const q={select:()=>q,order:()=>q,limit:n=>{limit=n;return q},single:()=>req('generation'),upsert:(rows,opts)=>req('upsert',{rows,opts}),
        or:expr=>{const m=/^updated_at\.gt\.(.+),and\(updated_at\.eq\.(.+),uuid\.gt\.(.+)\)$/.exec(expr);filters.push(['or',m[1],m[3]]);return q},then:(res,rej)=>req('get').then(res,rej)}
       for(const k of ['eq','in','gte'])q[k]=(col,val)=>{filters.push([k,col,val]);return q}
       return q
     }}
     Object.assign(window,{db,ops,sync,integrity,SYNC_TABLES,accessFlags,go,clean,item,sell,state,live,fake})
     if (reset) await clean()
   }
   await p.goto(origin+'/audit')
   await p.evaluate(initialize,true)
   p.restartFixture = async () => {
     await p.reload()
     await p.evaluate(initialize,false)
   }
   return p
 }
 await fn({device,log,backend})
 }finally{await browser?.close();await server.close()}
}
