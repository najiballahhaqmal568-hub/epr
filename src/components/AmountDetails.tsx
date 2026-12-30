import { createPortal } from 'react-dom'
import { useState, type ReactNode } from 'react'
import { Modal } from './ui'
import type { Expense, Sale } from '../db'
import { fmtDateShort, fmtMoney, fmtNum } from '../lib/format'
import { commercialSaleLines } from '../lib/commercialLines'
import type { ProfitSummary } from '../lib/profit'

export interface AmountLine {
  label: string
  amount: number
  note?: string
  date?: number
}

export function expenseLines(expenses: Expense[]): AmountLine[] {
  return expenses.map(e => ({ label: e.categoryName, amount: e.amount, date: e.date, note: [e.creditorName, e.note].filter(Boolean).join(' · ') }))
}

export function saleLines(sales: Sale[], value: (sale: Sale) => number = s => s.total): AmountLine[] {
  return sales.map(s => ({
    label: s.customerName || 'مشتری نقدی', date: s.date, amount: value(s),
    note: commercialSaleLines(s).map(l => l.productName + ' × ' + fmtNum(l.qty)).join('، ')
  })).filter(l => l.amount !== 0)
}

export function profitLines(p: ProfitSummary, net: boolean): AmountLine[] {
  return [
    { label: 'قیمت فروش اجناس', amount: p.goodsValue },
    { label: 'قیمت خرید همان اجناس', amount: -p.goodsCost },
    { label: 'تخفیف', amount: -p.discounts },
    { label: 'اثر جنس برگشتی', amount: -p.returnedProfit },
    ...(net ? p.expenseCategories.map(c => ({ label: c.name, amount: -c.amount })) : [])
  ].filter(l => l.amount !== 0)
}

export function AmountDetails({ title, value, lines, onClose }: {
  title: string; value: number; lines: AmountLine[]; onClose: () => void
}) {
  const [limit, setLimit] = useState(50)
  return <Modal title={title} onClose={onClose}>
    <p className="explain-total">مجموع: <strong>{fmtMoney(value)}</strong></p>
    {!lines.length ? <p className="text-sm text-slate-500">سندی در این بخش نیست.</p> :
      <div className="explain-rows">{lines.slice(0, limit).map((line, i) => <div className="explain-row" key={i}>
        <span className="min-w-0"><span>{line.label}</span>
          {line.date !== undefined && <small>{fmtDateShort(line.date)}</small>}
          {line.note && <small>{line.note}</small>}
        </span>
        <span className="explain-amount">{fmtMoney(line.amount)}</span>
      </div>)}</div>}
    {lines.length > limit && <button className="sale-secondary-action mt-2 w-full" onClick={() => setLimit(limit + 50)}>دیدن سندهای بیشتر</button>}
  </Modal>
}

// Construct the list only when the sheet opens, from the same filtered records as the amount.
export function AmountLink({ title, value, lines, children }: {
  title: string; value: number; lines: () => AmountLine[]; children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className="amount-link" aria-label={title + ' ' + fmtMoney(value) + ' — از کجا آمد'} onClick={() => setOpen(true)}>
      {children ?? fmtMoney(value)}
    </button>
    {open && createPortal(<AmountDetails title={title} value={value} lines={lines()} onClose={() => setOpen(false)} />, document.body)}
  </>
}
