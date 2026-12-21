// Real checkout and IndexedDB on two isolated devices. The shared server is in memory.
import assert from 'node:assert/strict'
import { run } from './isolated.mjs'

await run('last-stock', 5299, async ({device, backend}) => {
  const a = await device(), b = await device()
  const errors = []
  for (const p of [a,b]) {
    p.setDefaultTimeout(8000)
    p.on('pageerror', e => errors.push(e.message))
    await p.setViewportSize({width:390,height:844})
    await p.evaluate(async () => {
      const checkout = await import('/src/lib/checkoutStock.ts')
      window.line = async () => {
        const v = (await live('variants'))[0]
        return {productName:'Boot',size:'42',color:'black',qty:1,unitPrice:1000,variantId:v.id}
      }
      window.checked = async (copies=1) => {
        const lines = Array.from({length:copies}, () => ({...window.product}))
        return checkout.commitStockCheckout(lines, window.snapshot, () => ops.addSale({
          date:Date.now(),saleType:'retail',lines,total:1000*copies,paid:1000*copies
        }))
      }
      window.capture = async () => {
        window.snapshot = await live('variants')
        window.product = await window.line()
      }
      window.offline = value => Object.defineProperty(navigator,'onLine',{configurable:true,value:!value})
    })
  }
  const reset = async n => {
    backend.clear()
    for (const p of [a,b]) await p.evaluate(async () => { offline(false); await clean() })
    await a.evaluate(async n => { await item(n); await go(); await capture() }, n)
    await b.evaluate(async () => { await go(); await capture() })
  }
  const expectState = async (p, qty, sales, cash) => {
    const s = await p.evaluate(() => state())
    assert.deepEqual([s.stock[0],s.sales,s.cash,s.mismatches],[qty,sales,cash,0])
  }
  await reset(2)
  await b.evaluate(() => offline(true))
  await assert.rejects(b.evaluate(() => checked(2)), /انترنت/)
  await expectState(b,2,0,0)
  await b.evaluate(() => checked())
  await expectState(b,1,1,1000)
  // A second click with the old two-pair snapshot must not spend the last pair.
  await assert.rejects(b.evaluate(() => checked()), /موجودی/)
  await expectState(b,1,1,1000)
  await reset(1)
  await b.evaluate(() => db.syncState.put({key:'restorePending', value:true}))
  await assert.rejects(b.evaluate(() => checked()), /همگام‌سازی/)
  await expectState(b,1,0,0)
  await b.evaluate(() => db.syncState.delete('restorePending'))
  await b.evaluate(async () => {
    const {default:Refresh} = await import('/@react-refresh')
    Refresh.injectIntoGlobalHook(window)
    window.$RefreshReg$ = () => {}
    window.$RefreshSig$ = () => t => t
    window.__vite_plugin_react_preamble_installed__ = true
    await import('/src/index.css')
    const {default:React} = await import('/artifacts/audit/.vite-last-stock/deps/react.js')
    const {default:ReactDOM} = await import('/artifacts/audit/.vite-last-stock/deps/react-dom_client.js')
    const {NewSaleModal} = await import('/src/pages/sales/NewSaleModal.tsx')
    offline(true)
    const root = document.body.appendChild(document.createElement('div'))
    ReactDOM.createRoot(root).render(React.createElement(NewSaleModal,{
      embedded:true,onClose(){},draft:{id:'last',saleType:'retail',lines:[window.product]}
    }))
  })
  await b.getByText(/آخرین جوره در سبد/).waitFor()
  assert.equal(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true)
  const cash = b.getByRole('button',{name:'نقد',exact:true})
  await cash.click()
  await b.getByRole('alert').filter({hasText:'انترنت'}).waitFor()
  assert.equal(await b.getByRole('button',{name:'معطل',exact:true}).isEnabled(),true)
  await expectState(b,1,0,0)
  await a.evaluate(() => checked())
  await a.waitForFunction(() => window.__syncStatus.state === 'ok')
  await expectState(a,0,1,1000)
  assert.equal(backend.table('sales').size,1)
  // B has not yet seen A's sale. Final checkout must pull it before committing.
  await b.evaluate(() => offline(false))
  await cash.click()
  await b.getByRole('alert').filter({hasText:'موجودی تغییر'}).waitFor()
  await expectState(b,0,1,1000)
  assert.equal(backend.table('sales').size,1)
  assert.equal(await cash.isDisabled(),true)
  // A server failure after local commit must not offer a second checkout.
  await reset(1)
  backend.fail('sales')
  await a.evaluate(() => checked())
  await a.waitForFunction(() => window.__syncStatus.state === 'error')
  await expectState(a,0,1,1000)
  assert.equal(backend.table('sales').size,0)
  backend.fail('')
  await a.evaluate(() => go())
  await b.evaluate(() => go())
  await expectState(b,0,1,1000)
  assert.equal(backend.table('sales').size,1)
  assert.equal(backend.table('cash_movements').size,1)
  // Never reuse the old cart across a cloud replacement, even for the same UUID.
  await reset(1)
  backend.restore()
  await assert.rejects(a.evaluate(() => checked()), /موجودی/)
  await expectState(a,1,0,0)
  assert.deepEqual(errors,[])
  console.log('PASS last stock, split lines, offline hold, stale stock, failed refresh, interrupted upload, restore and two-device cash and stock')
})
