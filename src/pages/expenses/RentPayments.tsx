import { AmountLink, expenseLines, type AmountLine } from '../../components/AmountDetails'
import { useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { PrimaryBtn } from '../../components/ui'
import type { Expense, FixedContract, Payment } from '../../db'
import { transferableExpenses } from '../../lib/contractTransfers'
import { fmtDateShort, fmtMoney, fmtNum, startOfDay } from '../../lib/format'
import type { ExpenseSettlementExcessMode, LenderGoodsLine } from '../../lib/ops'
import { rentDebtors } from '../../lib/rentOffset'
import { normalizeSearch } from '../../lib/search'

export interface RentHistory {
  contract: FixedContract
  payments?: Payment[]
  offsets?: Payment[]
  transfers?: Expense[]
}

function paymentMethod(p: Payment) {
  return p.expenseCreditorSettlement === 'goods' || p.openingGoods ? 'goods' : 'cash'
}

export function RentBreakdown({ rent, paid }: { rent: RentHistory; paid: number }) {
  const { contract, payments, offsets, transfers } = rent
  if (!payments || !offsets || !transfers) return null
  // Opening payments belong to one method only. The opening subtotal below the
  // breakdown is informational. A lender offset has the opposite ledger sign.
  const amounts = { cash: 0, goods: 0 }
  for (const p of payments) amounts[paymentMethod(p)] += p.amount
  const debts = offsets.reduce((sum, p) => sum + Math.abs(p.amount), 0)
  const expenses = transfers.reduce((sum, e) => sum + e.amount, 0)
  // Only a shoe delivery can leave surplus credit with the landlord.
  const goods = Math.min(amounts.goods, Math.max(0, contract.total - amounts.cash - debts - expenses))
  const direct = (method: 'cash' | 'goods'): AmountLine[] => {
    const lines: AmountLine[] = payments.filter(p => paymentMethod(p) === method).map(p => ({
      label: p.expenseCreditorSettlement === 'opening' ? 'پیش از اپ' : p.partyName,
      date: p.openingDateUnknown ? undefined : p.date, amount: p.amount, note: p.note
    }))
    if (method === 'goods' && goods < amounts.goods)
      lines.push({ label: 'طلب مازاد از شخص', amount: goods - amounts.goods })
    return lines
  }
  const rows = [
    ['پول نقد مستقیم', amounts.cash, () => direct('cash')],
    ['کفش مستقیم', goods, () => direct('goods')],
    ['انتقال از قرض‌ها', debts, () => offsets.map(p => ({ label: p.partyName, date: p.date, amount: Math.abs(p.amount), note: p.note }))],
    ['انتقال از مصارف', expenses, () => expenseLines(transfers)]
  ] as const
  return <dl aria-label="تفصیل پرداخت کرایه" className="my-2 rounded-lg bg-[var(--surface)] px-3 py-2 text-sm">
    {rows.map(([label, value, lines]) => <div key={label} className="flex flex-wrap justify-between gap-x-2 py-0.5">
      <dt>{label}</dt><dd className="font-bold"><AmountLink title={label} value={value} lines={lines} /></dd>
    </div>)}
    <div className="mt-1 flex flex-wrap justify-between gap-x-1 border-t border-teal-200 pt-1 font-bold">
      <dt>پرداخت بابت قرارداد</dt><dd><AmountLink title="پرداخت بابت قرارداد" value={paid} lines={() => rows.map(([label, amount]) => ({ label, amount }))} /></dd>
    </div>
  </dl>
}

const compact = (s: string) => normalizeSearch(s).replace(/ /g, '')

async function reviewSources(payee: string, place: string) {
  const [people, expenses] = await Promise.all([rentDebtors(), transferableExpenses()])
  const name = compact(payee)
  const terms = [payee, place, 'کرایه'].map(normalizeSearch).filter(Boolean)
  return {
    people: people.filter(p => name && compact(p.name) === name),
    expenses: expenses.filter(({ expense: e }) => {
      if (e.creditorName) return name && compact(e.creditorName) === name
      const text = ' ' + normalizeSearch([e.categoryName, e.note].join(' ')) + ' '
      return terms.some(term => text.includes(' ' + term + ' '))
    })
  }
}

interface PaymentButtonProps {
  rent?: RentHistory
  amount: number
  method: 'cash' | 'goods'
  selection?: [LenderGoodsLine[], ExpenseSettlementExcessMode]
  day: number | null | undefined
  disabled: boolean
  onClick: () => Promise<void>
  children: ReactNode
}

export function PaymentButton(props: PaymentButtonProps) {
  const { rent, disabled, onClick, children } = props
  if (!rent) return <PrimaryBtn disabled={disabled} onClick={onClick}>{children}</PrimaryBtn>
  return <RentReview {...props} rent={rent} />
}

function RentReview({ rent, amount, method, day, selection, disabled, onClick, children }: PaymentButtonProps & { rent: RentHistory }) {
  const { contract: { payee, place }, payments, transfers, offsets } = rent
  const sources = useLiveQuery(() => reviewSources(payee, place), [payee, place])
  if (disabled || day === undefined || !sources || !payments || !transfers || !offsets)
    return <PrimaryBtn disabled>{children}</PrimaryBtn>

  const expenses = sources.expenses.filter(s => s.method === method && s.expense.amount === amount)
  const sameDay = (date: number) => day === null || startOfDay(date) === startOfDay(day)
  const recorded = [
    ...payments.filter(p => paymentMethod(p) === method && p.amount === amount && (p.openingDateUnknown || sameDay(p.date))),
    ...transfers.filter(e => e.contractTransfer?.method === method && e.amount === amount && sameDay(e.date)),
    ...offsets.filter(p => Math.abs(p.amount) === amount && sameDay(p.date))
  ]
  const { people } = sources
  if (!people.length && !expenses.length && !recorded.length)
    return <PrimaryBtn onClick={onClick}>{children}</PrimaryBtn>

  // Changing the payment or its supporting evidence requires a fresh review.
  const key = JSON.stringify([place, payee, method, amount, day, selection, people,
    expenses.map(s => s.expense.uuid), recorded.map(r => r.uuid)])
  return <ConfirmPayment key={key} onClick={onClick} label={children}>
    {recorded.length > 0 && <p>در همین قرارداد پرداختی به مبلغ {fmtMoney(amount)} ثبت شده است.</p>}
    {people.length > 0 && <>
      {people.map(p => <p key={p.uuid}>
        طلب دکان از {p.name} ({p.type === 'customer' ? 'مشتری' : 'قرض‌دهنده'}) · {fmtMoney(p.outstanding)}
        {p.phone && <bdi dir="ltr"> {p.phone}</bdi>}
      </p>)}
      <p>اگر بابت کرایه بوده، «انتقال از قرض‌ها» را بزنید.</p>
    </>}
    {expenses.length > 0 && <>
      {expenses.slice(0, 2).map(({ expense: e }) => <p key={e.id}>
        {e.categoryName} · {e.creditorName || (method === 'cash' ? 'پول نقد' : 'کفش')} · {fmtMoney(e.amount)} · {fmtDateShort(e.date)}
      </p>)}
      {expenses.length > 2 && <p>و {fmtNum(expenses.length - 2)} سند مشابه دیگر</p>}
      <p>اگر همین پرداخت است، «انتقال از مصارف قبلی» را بزنید.</p>
    </>}
  </ConfirmPayment>
}

function ConfirmPayment({ onClick, label, children }: { onClick: () => Promise<void>; label: ReactNode; children: ReactNode }) {
  const [checked, setChecked] = useState(false)
  return <>
    <div className="mb-2 space-y-1 break-words rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <p role="alert" className="font-bold">ممکن است این پرداخت قبلاً ثبت شده باشد.</p>
      {children}
      <label className="flex min-h-11 items-center gap-2 font-bold">
        <input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} />
        بررسی کردم، این پرداخت جدا است
      </label>
    </div>
    <PrimaryBtn disabled={!checked} onClick={onClick}>{label}</PrimaryBtn>
  </>
}
