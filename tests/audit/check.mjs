// Check saved observations against the business rules. Run each fixture before rechecking a new build.
// Status 1 means at least one rule failed. Missing observations throw an error.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
function group(file){
 const records=JSON.parse(readFileSync(new URL('../../artifacts/audit/'+file+'.json',import.meta.url),'utf8'))
 return name=>{
  const obs=records.find(x=>x.name===name)
  assert(obs && obs.result && !obs.result.error,'Missing or incomplete observation '+name)
  return obs.result
 }
}
const p=group('phones'),r=group('recovery'),x=group('crosscheck'),c=group('counts'),v=group('volume')
let failed=0
function check(id,name,ok){if(!ok) failed++;console.log(ok?'PASS':'FAIL',id,name)}
const cash0=s=>s.cash===0&&s.stock[0]===1
const all=(rows,test)=>rows.length===3&&rows.every(test)
const equivalent=rows=>all(rows,t=>JSON.stringify(t)===JSON.stringify(rows[0]))
const volume=v('2000 completed sales, 10000 variants, 100 customers')
assert.deepEqual(volume.actual,volume.expected)
assert.equal(volume.worth,volume.expectedWorth)
assert.equal(volume.mismatches,0)
assert(all(p('control one sale'),s=>s.cash===1000&&s.sales===1&&s.stock[0]===0))
assert(all(p('after reconnect'),s=>s.cash===1000&&s.sales===1&&s.stock[0]===2))
assert.equal(r('duplicate adjustment when closing same count').state.stock[0],3)
const archived=p('offline sale across authoritative restore')
assert.deepEqual(archived.archived,{sales:1,cash:1000})
assert.equal(archived.after.sales,0)
assert.equal(r('stock and opening cash only').reminder?.kind,'never')
assert(all(p('two phones sell last pair'),s=>s.stock[0]===-1&&s.sales===2&&s.cash===2000))
console.log('PASS controls for volume, sale, retry and single-device count')
check('B01','one cancellation per sale or purchase',all(p('same sale cancelled twice offline'),cash0)&&all(c('two cancellations of same purchase'),s=>s.cash===5000&&s.stock[0]===0)&&all(c('two cancellations of partly paid sale'),cash0))
check('B02','one refund per pair including concurrent cancellation',all(p('same pair refunded on both phones'),s=>cash0(s)&&s.returns===1)&&all(x('cancellation collides with refund'),cash0))
check('B03','same till count posts once',all(x('both phones reconcile same 4500 till'),s=>s.cash===4500))
check('B04','same stock count posts once',all(c('two counts of three pairs from four'),s=>s.stock[0]===3))
const corrections=x('two offline corrections without rename')
assert(all(x('credit-only correction after cash correction'),s=>s.cash===5000&&s.suppliers[0]===350&&s.mismatches===0))
check('B05','expense amount, cash and label converge',equivalent(corrections)&&equivalent(p('rename category and compare prior receipts'))&&corrections.every(s=>s.expenses[0][1]===5000-s.cash))
check('B06','selling leaves revised catalog price intact',x('price after stale sale with normal clocks').after.every(n=>n===1400))
check('B07','customer sync survives clock rollback',all(p('clock moved back five minutes'),s=>s.customers.length===2))
const partial=p('interrupted sale before cash upload').second
check('B08','peer sees consistent sale and cash during interruption',partial.sales===1&&partial.cash===1000&&partial.stock[0]===2)
const merged=r('same backup with corrected transaction merged into older local copy'),cancel=r('same backup with cancelled sale merged into earlier shop')
check('B09','conflicting merge rejects the entire group without changing any record',
  [merged,cancel].every(m=>m.unchanged && m.conflict.includes('ادغام لغو شد') && JSON.stringify(m.before)===JSON.stringify(m.after)) &&
  merged.after.expenses.length===1 && merged.after.expenses[0][1]===100 && merged.after.cash===900 &&
  cancel.after.sales===1 && cancel.after.cash===1000 && cancel.after.stock[0]===0)
const malformed=r('unrelated database structure accepted as a replacement'),orphan=r('duplicate numeric links in imported record')
check('B10','reject incomplete and dangling backups before changes',!malformed.reachedStaging&&malformed.after.sales===1&&!!orphan.failure&&orphan.state.sales===0)
const restore=r('offline replacement after successful pre-sync then interrupted connection')
check('B11','pending restore cannot overwrite fresh activity',restore.pending && restore.failure.includes('interrupted before staging') && restore.accepted && restore.afterNew.sales===1 && restore.afterRetry.sales===1 && restore.afterRetry.cash===1000 && restore.completed && restore.committedSales===1 && restore.originalSales===1)
const blocked=r('cancelled backup download')
check('B12','blocked download never marks backup done',blocked.blocked===1&&!blocked.recorded)
const repair=r('stale integrity repair')
check('B13','repair uses current ledger',repair.after.stock[0]===repair.expected&&repair.after.mismatches===0)
const freight=r('late freight on sold inventory')
check('B14','profit includes freight on sold unit',freight.profit===300&&freight.profit===freight.assets&&freight.saleCost===700)
check('B15','avoid full variant scan per sale',v('encode small sync batch').scans===0)
console.log(failed+' of 15 issue groups still fail. Review JSON for individual cases and any raised conflicts.')
process.exitCode=failed?1:0
