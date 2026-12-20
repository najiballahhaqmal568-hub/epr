// Isolated new-installation databases and a loopback-only simulated shop.
import assert from 'node:assert/strict'
import { run } from './isolated.mjs'

await run('categories', 5387, async ({device, backend, log}) => {
  const fresh = async () => {
    const page = await device()
    await page.evaluate(async () => { await db.delete(); await db.open() })
    return page
  }
  const read = p => p.evaluate(async () => (await live('expenseCategories')).map(c => c.uuid).sort())
  const sync = p => p.evaluate(() => go())
  const cloud = backend.table('expense_categories')
  const a = await fresh(), b = await fresh()
  const original = await read(a)
  assert.equal(original.length, 8)
  assert.notDeepEqual(original, await read(b))
  backend.fail('expense_categories')
  await Promise.all([a,b].map(p => assert.rejects(sync(p), /simulated disconnect/)))
  assert.deepEqual(await read(a), await read(b))
  backend.fail('')
  await Promise.all([sync(a),sync(b)])
  assert.equal(cloud.size, 8)
  assert.deepEqual(await read(a), await read(b))
  log('Concurrent first uploads and interrupted retry', cloud.size)

  // Mimic a legacy shop with random IDs, a rename, a deletion and daily settings.
  const old = [...cloud.values()]
  cloud.clear()
  for (const [i,r] of old.entries()) {
    r.uuid = r.data.uuid = original[i]
    if (i === 0) r.data.dailyEnabled = true
    if (i === 1) r.data.name = 'Renamed'
    if (i === 2) r.deleted = true
    cloud.set(r.uuid,r)
  }
  const c = await fresh()
  const linked = await c.evaluate(async name => {
    const cat = await db.expenseCategories.where('name').equals(name).first()
    await ops.reconcile(500)
    await ops.addExpense({date: Date.now(), type:'business', categoryId:cat.id, categoryName:name, amount:100})
    return cat.id
  },old[0].data.name)
  await sync(c)
  await sync(c)
  assert.equal(cloud.size,8)
  assert.equal((await read(c)).length,7)
  assert.equal([...backend.table('expenses').values()][0].data.categoryUuid,old[0].uuid)
  const adopted = await c.evaluate(id => db.expenseCategories.get(id),linked)
  assert.equal(adopted.uuid,old[0].uuid)
  assert.equal(adopted.dailyEnabled,true)
  assert(await c.evaluate(() => db.expenseCategories.where('name').equals('Renamed').count()))
  log('Legacy UUIDs, offline expense, renamed and deleted defaults',cloud.size)

  const d = await fresh()
  await d.evaluate(async () => {
    await db.expenseCategories.update(1, {name:'My offline edit'})
    await db.expenseCategories.add({name:'My custom category'})
  })
  await sync(d)
  assert.equal(cloud.size,10)
  for (const name of ['My offline edit','My custom category']) {
    assert([...cloud.values()].some(r => r.data.name === name))
  }
  log('Offline customizations preserved',cloud.size)
})
