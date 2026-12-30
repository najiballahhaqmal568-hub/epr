import { AmountLink } from '../../components/AmountDetails'
import type { Sale } from '../../db'
import { Modal } from '../../components/ui'
import { commercialSaleLines } from '../../lib/commercialLines'
import { rentCategories } from '../../lib/fixedExpenses'
import { fmtDate, fmtMoney, fmtNum } from '../../lib/format'
import type { TodayView } from './HomeHero'
import type { ProfitSummary } from '../../lib/profit'
import { saleCustomerCredit, saleSettledByAccount, summarizeSales } from '../../lib/salesFigures'

function TodayNet({ value }: { value: number }) {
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

function ProfitDetails({ summary, view }: { summary: ProfitSummary; view: TodayView }) {
  const costs = view === 'costs'
  const other = summary.expenseCategories.filter(c => !rentCategories.includes(c.name))
  const otherTotal = other.reduce((sum, c) => sum + c.amount, 0)
  return (
    <section aria-label={costs ? "مصارف امروز" : "مفاد امروز"} className="my-3 rounded-xl bg-slate-50 p-3 text-sm">
      {!costs && <>
        <Line label="قیمت فروش اجناس" amount={summary.goodsValue} />
        <Line label="قیمت خرید همان اجناس" amount={-summary.goodsCost} />
        {summary.discounts !== 0 && <Line label="تخفیف" amount={-summary.discounts} />}
        {summary.returnedProfit !== 0 && <Line label="اثر جنس برگشتی بر مفاد" amount={-summary.returnedProfit} />}
        <div className="my-1 border-y border-[var(--border-subtle)] py-1">
          <Line label="مفاد فروش پیش از مصارف" amount={summary.grossProfit} bold />
        </div>
      </>}
      {view !== 'gross' && <>
        {rentCategories.map(name => <Line key={name} label={name}
          amount={(costs ? 1 : -1) * (summary.expenseCategories.find(c => c.name === name)?.amount ?? 0)} />)}
        <Line label="سایر مصارف تجارت" amount={costs ? otherTotal : -otherTotal} />
        {other.length > 0 && <details open={costs} className="mb-1 text-xs text-[var(--text-secondary)]">
          <summary className="cursor-pointer py-2 font-bold text-[var(--action)]">تفصیل سایر مصارف</summary>
          {other.map(c => <Line key={c.name} label={c.name} amount={c.amount} />)}
        </details>}
        <div className="mt-2 border-t border-[var(--border-subtle)] pt-2">
          {costs ? <Line label="مجموع مصارف با کرایه" amount={summary.businessExpenses} bold /> : <TodayNet value={summary.netProfit} />}
        </div>
        <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">از هر قرارداد، فقط سهم امروز حساب می‌شود. مصارف خانه و شخصی از مفاد تجارت کم نمی‌شود.</p>
      </>}
    </section>
  )
}

const titles = { gross: 'مفاد فروش پیش از مصارف', costs: 'مصارف تجارت با کرایه', net: 'حساب امروز قدم‌به‌قدم' }

export default function TodaySalesModal({ sales, summary, view, onClose, goTo, onOpen }: {
  sales: Sale[]
  onOpen: (view: TodayView) => void
  summary?: ProfitSummary
  view: TodayView
  onClose: () => void
  goTo: (target: string) => void
}) {
  if (view !== 'sales' && summary) {
    return <Modal title={titles[view]} onClose={onClose}>
      <ProfitDetails summary={summary} view={view} />
      {view === 'net' && <div className="grid grid-cols-2 gap-2 text-sm font-bold text-[var(--action)]">
        <button className="surface p-3" onClick={() => onOpen('gross')}>مفاد فروش ‹</button>
        <button className="surface p-3" onClick={() => onOpen('costs')}>مصارف با کرایه ‹</button>
      </div>}
      {view === 'costs' && <button className="primary-button mt-2" onClick={() => { onClose(); goTo('expenses') }}>دیدن مصارف</button>}
    </Modal>
  }
  const { total, cash, pairs, credit, directTotal } = summarizeSales(sales)
  const settled = total - cash - credit - directTotal
  const rows = [...sales].sort((a, b) => b.date - a.date)
  return <Modal title="فروش امروز از کجا آمد" onClose={onClose}>
    <p className="explain-total">مجموع: <strong>{fmtMoney(total)}</strong> — {fmtNum(sales.length)} فروش</p>
    <div className="my-3 rounded-xl bg-slate-50 p-3 text-sm">
      <p>{fmtNum(pairs)} جوره</p>
      <Line label="نقد فروش" amount={cash} />
      {credit > 0 && <Line label="فروش به قرض" amount={credit} />}
      {settled > 0 && <Line label="تصفیه با کفش" amount={settled} />}
      {directTotal > 0 && <Line label="فروش مستقیم" amount={directTotal} />}
    </div>
    {rows.length === 0 ? <p className="text-sm text-slate-500">امروز هنوز فروشی ثبت نشده.</p> : <div className="explain-rows">
      {rows.map(sale => {
        const credit = saleCustomerCredit(sale)
        return <div key={sale.id} className="explain-row">
          <span className="min-w-0">{sale.customerName || 'مشتری نقدی'}<small>{fmtDate(sale.date)} · {commercialSaleLines(sale).map(l => `${l.productName} ×${fmtNum(l.qty)}`).join('، ')}</small></span>
          <span className="explain-amount"><AmountLink title={sale.customerName || 'فروش نقدی'} value={sale.total} lines={() => [
            ...commercialSaleLines(sale).map(l => ({ label: l.productName, amount: l.unitPrice * l.qty, note: fmtNum(l.qty) + ' جوره × ' + fmtMoney(l.unitPrice) })),
            ...(sale.discount ? [{ label: 'تخفیف', amount: -sale.discount }] : [])
          ]} />{sale.directTrade ? <small>فروش مستقیم</small> : credit > 0 ? <small className="text-red-700">قرض {fmtMoney(credit)}</small> : saleSettledByAccount(sale) > 0 ? <small>تصفیه با کفش</small> : <small>نقد</small>}</span>
        </div>
      })}
    </div>}
    <button className="primary-button mt-4" onClick={() => { onClose(); goTo('sales') }}>دیدن تاریخچهٔ فروش</button>
  </Modal>
}
