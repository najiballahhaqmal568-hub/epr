import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { countWarnings } from '../lib/countConflicts'
import { fmtNum } from '../lib/format'

export function PostingWarnings() {
  const warnings = useLiveQuery(async () => {
    const stock = await db.variants.where('stockQty').below(0).filter(v => !v.deleted).toArray()
    const refunds = await db.returns.where('conflictReason').above('').toArray()
    const counts = await countWarnings()
    if (!stock.length && !refunds.length && !counts.length) return []
    const products = await db.products.bulkGet(stock.map(v => v.productId))
    return [
      ...counts.map(row => 'variantId' in row
        ? `شمارش معلق · ${row.productName} ${row.size} ${row.color} · ${fmtNum(row.countEvidence!.counted)} جوړه`
        : `شمارش معلق · صندوق ${row.box} · ${fmtNum(row.counted)} ؋`),
      ...stock.map((v, i) => `موجودی منفی · ${products[i]?.name ?? v.sku} ${v.size} ${v.color} · ${fmtNum(v.stockQty)} جوړه`),
      ...refunds.map(r => `مرجوعی معلق · ${r.partyName} · ${r.conflictReason} · ${fmtNum(r.amount)} ؋ · ${r.uuid?.slice(-8)}`)
    ]
  }, [])
  if (!warnings?.length) return null
  return <details className="mb-3 rounded-xl bg-amber-100 p-3 text-sm text-amber-950">
    <summary className="cursor-pointer font-bold">نیاز به بررسی صندوق و گدام ({fmtNum(warnings.length)})</summary>
    <p>شمارش‌های متضاد در حساب نیامده‌اند. نقد یا جنس را دوباره روی یک موبایل بشمارید. برای مرجوعی معلق پیش از پرداخت، رسیدها را بررسی کنید.</p>
    <ul>{warnings.map((line, i) => <li key={i}>{line}</li>)}</ul>
  </details>
}
