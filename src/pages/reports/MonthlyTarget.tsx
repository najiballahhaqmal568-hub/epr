import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db'
import { expensesForPeriod } from '../../lib/fixedExpenses'
import { fmtMoney, fmtNum, startOfMonth } from '../../lib/format'
import { celebrate } from '../../lib/motion'
import { daysLeftInMonth, expenseAlert, profitSummary, type ProfitInput, type ProfitSummary } from '../../lib/profit'
import MonthProfitModal from '../dashboard/MonthProfitModal'

type Props = Pick<ProfitInput, 'variants' | 'readyTradeUuids' | 'readyReceiptUuids'> & {
  current: ProfitSummary
  from: number
  today: number
}

export default function MonthlyTarget({ current, from, today, variants, readyTradeUuids, readyReceiptUuids }: Props) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const prefs = useLiveQuery(async () => ({
    target: Number((await db.settings.get('monthlyProfitTarget'))?.value ?? 0),
    celebrated: Number((await db.settings.get('targetCelebrated'))?.value ?? 0)
  }), [])
  // Compare the same elapsed portion of the last calendar month.
  const start = startOfMonth(from - 1)
  const last = useLiveQuery(async () => {
    const [sales, returns, expenses] = await Promise.all([
      db.sales.where('date').between(start, from).toArray(),
      db.returns.where('date').between(start, from).toArray(),
      expensesForPeriod(start, from)
    ])
    return { sales, returns, expenses }
  }, [start, from])
  const target = prefs?.target ?? 0
  const pct = target > 0 ? Math.max(0, Math.round(current.netProfit / target * 100)) : 0
  const reached = target > 0 && current.netProfit >= target
  useEffect(() => {
    if (!reached || !prefs || prefs.celebrated >= from || !button.current) return
    void db.settings.put({ key: 'targetCelebrated', value: from })
    celebrate(button.current)
  }, [reached, prefs, from, last])

  if (!last || !prefs) return null
  const until = start + (Date.now() - from)
  const before = (row: { date: number }) => row.date < until
  const previous = profitSummary({
    sales: last.sales.filter(before), returns: last.returns.filter(before), expenses: last.expenses.filter(before),
    variants, readyTradeUuids, readyReceiptUuids
  })
  const alert = expenseAlert(current, previous, fmtMoney)
  return <>
    <button ref={button} type="button" onClick={() => setOpen(true)}
      className="surface mb-3 block w-full p-3 text-right text-sm">
      <span className="block font-bold text-[var(--action)]">مقایسه با ماه گذشته و هدف ماهانه ‹</span>
      {alert && <span className={'mt-1 block ' + (alert.level === 'danger' ? 'text-[var(--danger)]' : 'text-amber-800')}>
        {alert.text}
      </span>}
      {target > 0 && <span className="mt-2 block">
        <span className="block h-2 rounded-full bg-slate-100"><span className="block h-2 rounded-full bg-teal-700" style={{ width: Math.min(pct, 100) + '%' }} /></span>
        <span className="mt-1 block">هدف {fmtMoney(target)} — {fmtNum(pct)}٪ رسیده · {fmtNum(daysLeftInMonth(today))} روز مانده</span>
        {reached && <span className="target-reached">🎉 هدف این ماه رسید</span>}
      </span>}
    </button>
    {open && <MonthProfitModal current={current} previous={previous} from={from}
      target={target} onTarget={value => void db.settings.put({ key: 'monthlyProfitTarget', value })}
      onClose={() => setOpen(false)} />}
  </>
}
