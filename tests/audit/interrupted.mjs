// Local-only regression for the eight December readiness findings.
// Run with node tests/audit/interrupted.mjs, using the same fixture as conflicts.mjs.
import assert from 'node:assert/strict'
import { run } from './isolated.mjs'

await run('interrupted', 5385, async ({ device, log, backend }) => {
  const a = await device(), b = await device(), c = await device(), d = await device()
  const all = [a, b, c, d]
  async function seed(extra) {
    backend.clear()
    for (const page of all) await page.evaluate(() => clean())
    await a.evaluate(async () => {
      await ops.reconcile(5000)
      await db.customers.add({ name: 'Buyer', type: 'retail', balance: 0 })
      await db.suppliers.add({ name: 'Vendor', kind: 'supplier', balance: 0 })
      await item(2)
    })
    if (extra) await a.evaluate(extra)
    for (const page of [a, b]) await page.evaluate(() => go())
  }
  const read = async () => {
    const { validateBackup } = await import('/src/lib/backupValidation.ts')
    const { countWarnings } = await import('/src/lib/countConflicts.ts')
    const { version, data } = JSON.parse(await ops.exportBackup())
    validateBackup(version, data, true)
    return { ...await state(), counts: (await countWarnings()).length,
      held: data.returns.filter(r => r.conflictReason).length,
      postings: data.cashMovements.filter(m => !m.deleted).map(m => [m.uuid, m.type, m.amount]).sort() }
  }
  async function retry() {
    for (const page of [a, b, c, a, b, c, d]) await page.evaluate(() => go())
  }
  const rent = () => ops.addExpense({ date: Date.now(), type: 'business', categoryName: 'Rent', amount: 300 })
  const cases = [
    ['expense', 4700, null, rent],
    ['correction', 4650, rent, async () => {
      const e = (await live('expenses'))[0]
      await ops.correctExpense(e.id, { date: e.date, amount: 350, cashPaid: 350, reason: 'correction' })
    }],
    ['customer payment', 5800, async () => {
      const v = (await live('variants'))[0]
      await sell({ variantId: v.id, productName: 'Boot', size: '42', color: 'black', qty: 1, unitPrice: 1000 },
        0, (await live('customers'))[0].id)
    }, async () => ops.addPayment({ date: Date.now(), partyType: 'customer', partyId: (await live('customers'))[0].id,
      partyName: 'Buyer', amount: 800, via: 'cash' })],
    ['purchase', 4000, null, async () => ops.addPurchase({ date: Date.now(), supplierId: (await live('suppliers'))[0].id,
      supplierName: 'Vendor', paid: 1000, total: 1200, lines: [{ variantId: (await live('variants'))[0].id,
        productName: 'Boot', size: '42', color: 'black', qty: 2, unitCost: 600 }] })],
    ['shortage', 4550, null, () => ops.reconcile(4550, '', { mode: 'expense' })],
    ['shortage debt', 4550, null, async () => ops.reconcile(4550, '', { mode: 'debt',
      customerId: (await live('customers'))[0].id, customerName: 'Buyer' })],
    ['till adjustment', 4550, null, () => ops.reconcile(4550)],
    ['cancel refunded sale', 5000, async () => {
      const variantId = (await live('variants'))[0].id
      await sell({ variantId, productName: 'Boot', size: '42', color: 'black', qty: 1, unitPrice: 1000 })
      const sale = (await live('sales'))[0]
      await ops.addCustomerReturn({ date: Date.now(), kind: 'customer', refId: sale.id, partyName: 'Cash',
        lines: [{ ...sale.lines[0], restock: true }], amount: 1000, settlement: 'cashRefund', reason: 'size' })
    }, async () => ops.deleteSale((await live('sales'))[0].id), 'returns']
  ]
  for (const [name, cash, setup, post, table = 'cash_movements'] of cases) {
    await seed(setup)
    await a.evaluate(post)
    const expected = await a.evaluate(read)
    assert.equal(expected.cash, cash)
    assert.equal(expected.mismatches, 0)
    backend.fail(table)
    await assert.rejects(a.evaluate(() => go()), /simulated disconnect/)
    for (const page of [b, c]) {
      await page.evaluate(() => go())
      const during = await page.evaluate(read)
      assert.equal(during.cash, cash, name)
      if (table === 'cash_movements') assert.deepEqual(during, expected, name)
    }
    backend.fail('')
    await retry()
    for (const page of all) assert.deepEqual(await page.evaluate(read), expected, name)
    log(name, { cash, profiles: all.length })
  }

  // Model a pre-upgrade device whose cursors already passed the reversal.
  await b.evaluate(async () => {
    const r = (await db.returns.toArray())[0]
    const debit = await db.cashMovements.where('uuid').equals(r.refundPostingUuid).first()
    const { writeAsRemote } = await import('/src/db.ts')
    await writeAsRemote(['returns', 'cashMovements', 'syncState'], async () => {
      await db.returns.update(r.id, { conflictReason: 'فروش باطل شده' })
      await db.cashMovements.update(debit.id, { deleted: true })
      await db.syncState.delete('refundPairsReviewed')
    })
  })
  assert.equal((await b.evaluate(read)).cash, 6000)
  await b.evaluate(() => go())
  assert.deepEqual(await b.evaluate(read), await a.evaluate(read))

  for (const reverse of [false, true]) {
    await seed()
    const count = async ([cash, counted]) => {
      await ops.reconcile(cash)
      await ops.applyStocktake([{ variantId: (await live('variants'))[0].id, counted }])
    }
    await a.evaluate(count, reverse ? [4600, 1] : [5000, 2])
    await b.evaluate(count, reverse ? [5000, 2] : [4600, 1])
    await retry()
    for (const page of all) {
      const held = await page.evaluate(read)
      assert.equal(held.cash, 5000)
      assert.deepEqual(held.stock, [2])
      assert.equal(held.counts, 4)
    }
    await a.evaluate(count, [5000, 2])
    await retry()
    for (const page of all) assert.equal((await page.evaluate(read)).counts, 0)
  }
  console.log('PASS interrupted journal entries, existing-device repair and baseline confirmations')
})
