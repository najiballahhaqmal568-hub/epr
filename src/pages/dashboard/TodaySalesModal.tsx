import type { Sale, Supplier } from '../../db'
import { Modal } from '../../components/ui'
import { commercialSaleLines } from '../../lib/commercialLines'
import { rentCategories } from '../../lib/fixedExpenses'
import { fmtClock, fmtDate, fmtMoney, fmtNum, fmtShare } from '../../lib/format'
import { dailyPartnerShares } from '../../lib/partnershipProfit'
import type { ProfitInput, ProfitSummary } from '../../lib/profit'
import { saleCustomerCredit } from '../../lib/salesFigures'

export function TodayNet({ value }: { value: number }) {
  const loss = value < 0
  return <span className={'flex flex-wrap items-center justify-between gap-x-3 font-bold ' +
    (loss ? 'text-[var(--danger)]' : 'text-[var(--success)]')}>
    <span className="text-base">{loss ? 'زیان خالص امروز' : 'مفاد خالص امروز'}</span>
    <span className="text-2xl font-extrabold tabular-nums">{fmtMoney(Math.abs(value))}</span>
  </span>
}

function Line({ label, amount, bold = false }: { label: string; amount: number; bold?: boolean }) {
  return <p className={'flex flex-wrap justify-between gap-x-2 py-1 ' + (bold ? 'font-bold' : '')}>
    <span>{label}</span>
    <span className="whitespace-nowrap tabular-nums">{amount < 0 ? '−' : ''}{fmtMoney(Math.abs(amount))}</span>
  </p>
}

function ProfitDetails({ summary, shares, partialFrom }: {
  summary: ProfitSummary
  shares: ReturnType<typeof dailyPartnerShares>
  partialFrom?: number
}) {
  const other = summary.expenseCategories.filter(c => !rentCategories.includes(c.name))
  const otherTotal = other.reduce((sum, c) => sum + c.amount, 0)
  return <>
    <section aria-label="مفاد امروز" className="my-3 rounded-xl bg-slate-50 p-3 text-sm">
      <h3 className="mb-1 font-bold">مفاد امروز قدم‌به‌قدم</h3>
      <Line label="قیمت فروش اجناس" amount={summary.goodsValue} />
      <Line label="قیمت خرید همان اجناس" amount={-summary.goodsCost} />
      {summary.discounts !== 0 && <Line label="تخفیف" amount={-summary.discounts} />}
      {summary.returnedProfit !== 0 && <Line label="اثر جنس برگشتی بر مفاد" amount={-summary.returnedProfit} />}
      <div className="my-1 border-y border-[var(--border-subtle)] py-1">
        <Line label="مفاد فروش پیش از مصارف" amount={summary.grossProfit} bold />
      </div>
      {rentCategories.map(name => <Line key={name} label={name}
        amount={-(summary.expenseCategories.find(c => c.name === name)?.amount ?? 0)} />)}
      <Line label="سایر مصارف تجارت" amount={-otherTotal} />
      {other.length > 0 && <details className="mb-1 text-xs text-[var(--text-secondary)]">
        <summary className="cursor-pointer py-2 font-bold text-[var(--action)]">تفصیل سایر مصارف</summary>
        {other.map(c => <Line key={c.name} label={c.name} amount={c.amount} />)}
      </details>}
      <div className="mt-2 border-t border-[var(--border-subtle)] pt-2">
        <TodayNet value={summary.netProfit} />
      </div>
      <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">از هر قرارداد، فقط سهم امروز حساب می‌شود. مصارف خانه و شخصی از مفاد تجارت کم نمی‌شود.</p>
    </section>
    {shares.length > 0 && <section aria-label="سهم شرکا از حساب امروز" className="surface mb-4 p-3 text-sm">
      <h3 className="mb-1 font-bold">سهم شرکا از حساب امروز</h3>
      {partialFrom !== undefined && <p className="mb-1 text-xs">فقط از شروع دورهٔ باز در ساعت {fmtClock(partialFrom)} حساب شده است.</p>}
      {shares.map(({ name, rate, amount }, index) => <p key={index} className="flex flex-wrap justify-between gap-x-2 py-1">
        <span>{name}{rate !== undefined && ' · ' + fmtShare(rate)}</span>
        <strong className={amount < 0 ? 'text-[var(--danger)]' : 'text-[var(--success)]'}>
          {fmtMoney(Math.abs(amount))}{amount < 0 ? ' زیان' : amount > 0 ? ' مفاد' : ''}
        </strong>
      </p>)}
    </section>}
  </>
}

export default function TodaySalesModal({ sales, summary, records, partners, day, openFrom, isStaff, onClose, goTo }: {
  sales: Sale[]
  summary?: ProfitSummary
  records: ProfitInput
  partners: Supplier[]
  day: number
  openFrom?: number
  isStaff?: boolean
  onClose: () => void
  goTo: (target: string) => void
}) {
  const total = sales.reduce((sum, sale) => sum + sale.total, 0)
  const rows = [...sales].sort((a, b) => b.date - a.date)
  return <Modal title="فروش امروز از کجا آمد" onClose={onClose}>
    <p className="explain-total">مجموع: <strong>{fmtMoney(total)}</strong> — {fmtNum(sales.length)} فروش</p>
    {!isStaff && summary && <ProfitDetails summary={summary}
      shares={openFrom === undefined ? [] : dailyPartnerShares(partners, records, day, openFrom)}
      partialFrom={openFrom && openFrom > day ? openFrom : undefined} />}
    {rows.length === 0 ? <p className="text-sm text-slate-500">امروز هنوز فروشی ثبت نشده.</p> : <div className="explain-rows">
      {rows.map(sale => {
        const credit = saleCustomerCredit(sale)
        return <div key={sale.id} className="explain-row">
          <span className="min-w-0">{sale.customerName || 'مشتری نقدی'}<small>{fmtDate(sale.date)} · {commercialSaleLines(sale).map(l => `${l.productName} ×${fmtNum(l.qty)}`).join('، ')}</small></span>
          <span className="explain-amount">{fmtMoney(sale.total)}{sale.directTrade ? <small>فروش مستقیم</small> : credit > 0 ? <small className="text-red-700">قرض {fmtMoney(credit)}</small> : <small>نقد</small>}</span>
        </div>
      })}
    </div>}
    <button className="primary-button mt-4" onClick={() => { onClose(); goTo('sales') }}>دیدن تاریخچهٔ فروش</button>
  </Modal>
}
