// Isolated, loopback-only tests for the six cross-device conflicts and
// interrupted writes. Exercise both upload orders and a fresh third profile.
import assert from 'node:assert/strict'
import { run } from './isolated.mjs'

await run('conflicts', 5374, async ({ device, log, backend }) => {
  const a = await device(), b = await device(), c = await device()
  const seed = async fn => {
    backend.clear()
    for (const page of [a, b, c]) await page.evaluate(() => clean())
    await a.evaluate(fn)
    for (const page of [a, b]) await page.evaluate(() => go())
  }
  const read = async () => {
    const { countWarnings } = await import('/src/lib/countConflicts.ts')
    return { ...await state(), warnings: (await countWarnings()).length,
      held: await db.returns.filter(r => !!r.conflictReason).count() }
  }
  const cycle = async (reverse = false) => {
    await c.evaluate(() => clean())
    for (const page of reverse ? [b,a,b,a,c] : [a,b,a,b,c]) await page.evaluate(() => go())
    return Promise.all([a,b,c].map(page => page.evaluate(read)))
  }
  function expect(label, rows, expected) {
    log(label, rows)
    for (const row of rows) {
      assert.equal(row.mismatches, 0, label)
      for (const [key, value] of Object.entries(expected)) assert.deepEqual(row[key], value, label + ' ' + key)
    }
  }
  const sale = async () => sell(await item(1))
  const refund = async () => {
    const s = (await live('sales'))[0]
    await ops.addCustomerReturn({ date: Date.now(), kind: 'customer', refId: s.id, partyName: 'Cash',
      lines: [{ ...s.lines[0], restock: true }], amount: 1000, settlement: 'cashRefund', reason: 'size' })
  }
  const stocktake = async counted => ops.applyStocktake([{ variantId: (await live('variants'))[0].id, counted }])
  const checkBackup = async () => {
    const { validateBackup } = await import('/src/lib/backupValidation.ts')
    const { version, data } = JSON.parse(await ops.exportBackup())
    validateBackup(version, data, true)
  }
  for (const rev of [false, true]) {
    await seed(async () => item(10))
    await a.evaluate(stocktake, 9)
    await b.evaluate(stocktake, 8)
    expect('stock counts held', await cycle(rev), { stock: [10], warnings: 2 })
    await c.evaluate(checkBackup)
    await assert.rejects(c.evaluate(async () => {
      const file = JSON.parse(await ops.exportBackup())
      file.data.adjustments.find(r => r.countHeld).countEvidence.clears = 'invalid'
      await ops.importBackup(JSON.stringify(file), 'merge')
    }), /بکاپ ناقص/)
    const recount = await a.evaluate(stocktake, rev ? 10 : 8)
    assert.equal(recount.matched, rev ? 1 : 0)
    assert.equal(recount.fixed, rev ? 0 : 1)
    expect('stock recount', await cycle(rev), { stock: [rev ? 10 : 8], warnings: 0 })

    await seed(async () => item(1))
    for (const page of [a, b]) await page.evaluate(() => ops.reconcile(5000))
    expect('opening cash', await cycle(rev), { cash: 5000, warnings: 0 })
    await a.evaluate(() => ops.reconcile(4500))
    await b.evaluate(() => ops.reconcile(4600))
    expect('cash counts held', await cycle(rev), { cash: 5000, warnings: 2 })
    await b.evaluate(amount => ops.reconcile(amount), rev ? 5000 : 4550)
    expect('cash recount', await cycle(rev), { cash: rev ? 5000 : 4550, warnings: 0 })

    await seed(async () => {
      await db.customers.add({ name: 'Clerk', balance: 0, type: 'retail' })
      await ops.reconcile(5000)
    })
    await a.evaluate(() => ops.reconcile(4500, '', { mode: 'expense' }))
    await b.evaluate(async () => ops.reconcile(4600, '', {
      mode: 'debt', customerId: (await live('customers'))[0].id, customerName: 'Clerk'
    }))
    expect('disputed shortage holds its expense and debt', await cycle(rev),
      { cash: 5000, expenses: [], customers: [['Clerk', 0]], warnings: 2 })
    await c.evaluate(checkBackup)

    await seed(async () => {
      await ops.reconcile(5000)
      await ops.addExpense({ date: Date.now(), type: 'business', categoryName: 'Rent', amount: 100 })
    })
    await a.evaluate(async () => ops.deleteExpense((await live('expenses'))[0].id))
    await b.evaluate(async () => {
      const e = (await live('expenses'))[0]
      await ops.correctExpense(e.id, { date: e.date, amount: 350, cashPaid: 350, reason: 'Correction' })
    })
    expect('cancel and correct', await cycle(rev), { cash: 4650, expenses: [['Rent', 350]] })
  }

  await seed(sale)
  await a.evaluate(refund)
  await b.evaluate(refund)
  const file = await b.evaluate(() => ops.exportBackup())
  const result = await a.evaluate(async file => {
    const before = JSON.parse(await ops.exportBackup()).data
    let failure = ''
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
    try { await ops.importBackup(file, 'merge') }
    catch (e) { failure = e.message }
    finally { sync.stopSync(); delete navigator.onLine }
    return { failure, unchanged: JSON.stringify(before) === JSON.stringify(JSON.parse(await ops.exportBackup()).data) }
  }, file)
  assert.match(result.failure, /مرجوعی/)
  assert(result.unchanged)
  for (const page of [a, c, a, c]) await page.evaluate(() => go())
  expect('rejected duplicate backup, source offline', await Promise.all([a,c].map(p => p.evaluate(read))),
    { cash: 0, stock: [1], returns: 1 })

  expect('refund held', await cycle(), { cash: 0, stock: [1], held: 1 })
  await a.evaluate(async () => ops.cancelCustomerReturn((await live('returns'))[0].id, 'incorrect'))
  expect('accepted refund cancelled, fresh install', await cycle(), { cash: 1000, stock: [0], held: 1, returns: 0 })
  await c.evaluate(checkBackup)

  for (const [operation, failedTable, during, after] of [
    [async () => ops.deleteSale((await live('sales'))[0].id), 'cash_movements',
      { cash: 0, stock: [1], sales: 0 }, { cash: 0, stock: [1], sales: 0 }],
    [refund, 'returns', { cash: 1000, stock: [0], returns: 0 }, { cash: 0, stock: [1], returns: 1 }],
    [refund, 'cash_movements', { cash: 0, stock: [1], returns: 1 }, { cash: 0, stock: [1], returns: 1 }]
  ]) {
    await seed(sale)
    await a.evaluate(operation)
    backend.fail(failedTable)
    await assert.rejects(a.evaluate(() => go()), /simulated disconnect/)
    for (const page of [b,c]) await page.evaluate(() => go())
    expect('disconnect at ' + failedTable, await Promise.all([b,c].map(p => p.evaluate(read))), during)
    await c.evaluate(checkBackup)
    backend.fail('')
    expect('retry', await cycle(), after)
  }
  console.log('PASS conflict, recount, refund, merge and interrupted cash regressions')
})
