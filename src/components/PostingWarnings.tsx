import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { fmtNum } from '../lib/format'

export function PostingWarnings() {
  const warnings = useLiveQuery(async () => {
    const stock = await db.variants.where('stockQty').below(0).filter(v => !v.deleted).toArray()
    const refunds = await db.returns.where('conflictReason').above('').toArray()
    if (!stock.length && !refunds.length) return []
    const products = await db.products.bulkGet(stock.map(v => v.productId))
    return [
      ...stock.map((v, i) => `موجودی منفی · ${products[i]?.name ?? v.sku} ${v.size} ${v.color} · ${fmtNum(v.stockQty)} جوړه`),
      ...refunds.map(r => `مرجوعی معلق · ${r.partyName} · ${r.conflictReason} · ${fmtNum(r.amount)} ؋ · ${r.uuid?.slice(-8)}`)
    ]
  }, [])
  if (!warnings?.length) return null
  return <details className="mb-3 rounded-xl bg-amber-100 p-3 text-sm text-amber-950">
    <summary className="cursor-pointer font-bold">نیاز به بررسی صندوق و گدام ({fmtNum(warnings.length)})</summary>
    <p>مرجوعی معلق در حساب نیامده است. پیش از پرداخت دوباره، رسیدها و نقد واقعی را بررسی کنید.</p>
    <ul>{warnings.map((line, i) => <li key={i}>{line}</li>)}</ul>
  </details>
}
