// Run only against isolated.mjs. Two writers, plus a clean installation as an independent witness.
import assert from 'node:assert/strict'
import { run } from './isolated.mjs'

await run('device-stress', 5382, async ({device, backend, log}) => {
  const [a,b,c] = await Promise.all([device(),device(),device()])
  const phones = [a,b,c]
  const sync = p => p.evaluate(()=>go())
  const failures = []
  async function reset(kind='customer', amount=300, stock=3) {
    backend.clear()
    await Promise.all(phones.map(p=>p.evaluate(()=>clean())))
    await a.evaluate(async ({kind,amount,stock}) => {
      await ops.reconcile(5000)
      const line = await item(stock)
      const customer = await db.customers.add({name:'Buyer',type:'retail',balance:0})
      const supplier = await db.suppliers.add({name:'Vendor',kind:kind==='lender'?'lender':'supplier',balance:0})
      if (kind==='customer') await sell(line,0,customer)
      if (kind==='lender') await ops.addLoan(supplier,'Vendor',amount)
      else if (amount) await ops.addPayment({date:Date.now(),partyType:kind,partyId:kind==='customer'?customer:supplier,
        partyName:kind==='customer'?'Buyer':'Vendor',amount,via:'cash'})
    }, {kind,amount,stock})
    await sync(a)
    await sync(b)
  }
  const correct = (p,amount) => p.evaluate(async amount=>{
    const [old] = await live('payments')
    const replace = old.partyType==='customer'?ops.correctCustomerPayment:
      old.amount<0?ops.correctLenderPayment:ops.correctSupplierPayment
    await replace(old.id,{date:old.date,amount,via:'cash',reason:'correct amount'})
  },amount)
  const cancel = p => p.evaluate(async()=>ops.deletePayment((await live('payments'))[0].id))
  const collect = async amount=>ops.addPayment({date:Date.now(),partyType:'customer',
    partyId:(await live('customers'))[0].id,partyName:'Buyer',amount,via:'cash'})
  const read = async () => {
    const {validateBackup} = await import('/src/lib/backupValidation.ts')
    const {version,data} = JSON.parse(await ops.exportBackup())
    validateBackup(version,data,true)
    const s = await state()
    const rows = await live('cashMovements')
    const payments = await db.payments.toArray()
    for (const p of payments) {
      if (p.correctionOfUuid && !payments.some(old=>old.deleted && old.uuid===p.correctionOfUuid &&
          old.amount===p.correctionPrevious.amount)) throw new Error('missing original payment')
      for (const [uuid,amount] of [[p.cashPostingUuid,p.cashDelta],[p.cashReversalUuid,-p.cashDelta]]) {
        if (uuid && !rows.some(m=>m.uuid===uuid && m.refId===p.id && m.amount===amount)) throw new Error('broken payment posting')
      }
    }
    return {cash:s.cash, debt:s.customers[0][1], supplier:s.suppliers[0], stock:s.stock[0], sales:s.sales,
      payments:payments.filter(p=>!p.deleted).map(p=>p.amount).sort((a,b)=>a-b),
      cancelled:payments.filter(p=>p.deleted).length,
      postings:rows.map(m=>[m.uuid,m.amount]).sort(), mismatches:s.mismatches,
      dirty:(await Promise.all(SYNC_TABLES.map(t=>db.table(t).where('uploadDirty').equals(1).count()))).reduce((v,n)=>v+n,0)}
  }
  async function check(name, expected, order=[a,b]) {
    for (const p of [...order,...order,c]) await sync(p)
    const states = await Promise.all(phones.map(p=>p.evaluate(read)))
    const summarize = ({postings,...s}) => ({...s,amounts:postings.map(p=>p[1]).sort((a,b)=>a-b)})
    log(name,states.map(summarize))
    try {
      const server = [...backend.table('cash_movements').values()].filter(r=>!r.deleted).map(r=>[r.uuid,r.data.amount]).sort()
      assert.deepEqual(server,states[0].postings,name+' server postings')
      for (const s of states) {
        for (const [key,value] of Object.entries({mismatches:0,dirty:0,...expected})) assert.deepEqual(s[key],value,name+' '+key)
        assert.equal(new Set(s.postings.map(p=>p[0])).size,s.postings.length)
        assert.deepEqual(s,states[0],name+' replay')
      }
    } catch (e) { failures.push(e.message) }
  }
  function expected(kind,amount) {
    const sign = kind==='supplier'?-1:1
    return {cash:5000+sign*amount,debt:kind==='customer'?1000-amount:0,
      supplier:kind==='customer'?0:sign*amount, stock:kind==='customer'?2:3, sales:kind==='customer'?1:0,
      payments:[kind==='lender'?-amount:amount],cancelled:1}
  }
  for (const kind of ['customer','supplier','lender']) {
    for (const reverse of [false,true]) {
      await reset(kind)
      await Promise.all([correct(a,450),cancel(b)])
      await check(kind+' correction vs cancellation '+(reverse?'B first':'A first'),
        expected(kind,450),
        reverse?[b,a]:[a,b])
    }
  }
  // A loses connectivity between the payment and its cash posting. B's
  // replacement wins while A is disconnected, then A retries the old cash row.
  for (const kind of ['customer','supplier','lender']) {
    await reset(kind)
    await Promise.all([correct(a,400),correct(b,600)])
    backend.fail('cash_movements')
    await assert.rejects(sync(a),/simulated disconnect/)
    backend.fail('')
    await sync(b)
    await a.restartFixture()
    await check(kind+' stale cash retry after concurrent correction',expected(kind,600))
    // Simulate an old client sending the losing cash entry after both
    // document uploads. New and existing clients must trust the payment.
    const row = [...backend.table('cash_movements').values()].find(r=>Math.abs(r.data.amount)===600)
    const stale = {...row,device_id:'delayed',data:{...row.data,amount:Math.sign(row.data.amount)*400}}
    await a.evaluate(r=>window.requestFixture({t:'cash_movements',op:'upsert',rows:[r],opts:{}}),stale)
    await c.evaluate(()=>clean())
    for (const p of phones) {
      await sync(p)
      const state = await p.evaluate(read)
      assert.equal(state.cash,expected(kind,600).cash)
      assert.equal(state.mismatches,0)
    }
    log(kind+' late standalone cash replay','PASS')
  }
  // Independent payments on one debt must both survive offline work,
  // simultaneous reconnect, a restart and repeated downloads.
  await reset('customer',0)
  await Promise.all([a,b].map(async (p,i)=>{
    await p.context().setOffline(true)
    await p.evaluate(collect,i===0?200:300)
    await assert.rejects(sync(p),/اینترنت/)
    await p.context().setOffline(false)
  }))
  await b.restartFixture()
  await Promise.all([sync(a),sync(b)])
  await check('two separate offline payments',{cash:5500,debt:500,payments:[200,300],cancelled:0,stock:2,sales:1})

  // A payment posted while the download is running must not send cash
  // before the next cycle uploads the payment itself.
  await reset('customer',0)
  const startCash = backend.table('cash_movements').size
  await a.evaluate(async()=>{
    const send = window.requestFixture
    let posted = false
    window.requestFixture = async req=>{
      if (!posted && req.t==='payments' && req.op==='get') {
        posted = true
        await ops.addPayment({date:Date.now(),partyType:'customer',partyId:(await live('customers'))[0].id,
          partyName:'Buyer',amount:250,via:'cash'})
      }
      return send(req)
    }
    try { await go() } finally { window.requestFixture = send }
    if (!posted) throw new Error('missed payment download')
  })
  assert.equal(backend.table('payments').size,0)
  assert.equal(backend.table('cash_movements').size,startCash)
  await check('payment entered during download',{cash:5250,debt:750,payments:[250],cancelled:0,stock:2,sales:1})
  assert.deepEqual(failures,[])
  console.log('PASS two writers, recovery and independent replay')
})
