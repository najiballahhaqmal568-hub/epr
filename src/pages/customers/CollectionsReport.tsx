import WeeklyDebtReport from './WeeklyDebtReport'
import { AmountLink } from '../../components/AmountDetails'
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { accessFlags, type Customer } from '../../db'
import { Icon } from '../../components/Icon'
import { Modal, Skeleton } from '../../components/ui'
import { monthNumber, readCollections, type ReceiptTotals } from '../../lib/customerCollections'
import { AF_MONTHS, faDigits, fmtDateShort, fmtMoney, fmtNum } from '../../lib/format'
import { useAccountingDay } from '../../lib/useAccountingDay'

type Report = Awaited<ReturnType<typeof readCollections>>

export default function CollectionsReport({ customer }: { customer?: Customer }) {
  const [open, setOpen] = useState(false)
  if (accessFlags.isStaff) return null
  const label = customer ? 'رسیدهای این مشتری' : 'رسیدهای مشتریان'
  return <>
    <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}
      className="mb-3 flex min-h-12 w-full items-center gap-2 rounded-xl bg-[var(--action-tint)] px-3 py-2 text-right text-sm font-bold text-[var(--action)]">
      <Icon name="chart" />
      <span className="flex-1">{label}</span>
      <span className="text-xs font-normal">جمله و ماهوار</span>
      <Icon name="chevron" width={16} height={16} />
    </button>
    {open && <Modal title={customer ? 'رسیدهای ' + customer.name : label} onClose={() => setOpen(false)}>
      <CollectionsBody customerId={customer?.id} />
    </Modal>}
  </>
}

function CollectionsBody({ customerId }: { customerId?: number }) {
  const today = useAccountingDay()
  const report = useLiveQuery(() => readCollections(today, customerId), [today, customerId])
  const [selectedYear, setYear] = useState<number>()
  const [selectedMonth, setMonth] = useState<number>()
  if (!report) return <Skeleton label="در حال خواندن رسیدها…" />
  const { all, debt, pending, todayTotal, current, currentYear, years, monthAt } = report
  const receiptLines = (since = 0) => report.receipts().filter(p => p.date >= since)
    .map(p => ({ label: p.partyName, date: p.date, amount: p.amount, note: p.consumption ? p.consumption.item : p.goodsReceipt ? 'کفش' : 'پول نقد' }))
  const year = selectedYear && years.has(selectedYear) ? selectedYear : currentYear
  const annual = years.get(year)!
  const months = AF_MONTHS.map((name, i) => {
    const key = monthNumber(year, i + 1)
    return { key, name, totals: monthAt(key) }
  })
  const max = Math.max(1, ...months.map(m => m.totals.total))
  return <div className="text-sm [overflow-wrap:anywhere] [font-variant-numeric:tabular-nums]">
    <section className="surface mb-4 overflow-hidden">
      <div className="bg-[var(--action-tint)] p-4">
        <h3>{customerId === undefined ? 'جمله رسید پرچون و عمده' : 'جمله رسید این مشتری'} از آغاز تا امروز</h3>
        <p className="my-1 text-2xl font-bold text-[var(--action)]"><AmountLink title="جمله رسید" value={all.total} lines={() => receiptLines()} /></p>
        <Split totals={all} />
      </div>
      <dl className="grid grid-cols-2 gap-3 p-4">
        <div><dt>رسید امروز</dt><dd className="font-bold"><AmountLink title="رسید امروز" value={todayTotal} lines={() => receiptLines(today)} /></dd></div>
        <div><dt>باقی قرض فعلی</dt><dd className="font-bold text-red-700"><AmountLink title="باقی قرض فعلی" value={debt} lines={() => report.debtors.map(c => ({ label: c.name, note: c.phone, amount: c.balance }))} /></dd></div>
        <div><dt>این ماه تا امروز</dt><dd className="font-bold"><button className="amount-link" onClick={() => setMonth(current)}>{fmtMoney(monthAt(current).total)}</button></dd></div>
        <div><dt>تمام ماه گذشته</dt><dd className="font-bold"><button className="amount-link" onClick={() => setMonth(current - 1)}>{fmtMoney(monthAt(current - 1).total)}</button></dd></div>
      </dl>
      <div className="border-t border-[var(--border-subtle)] px-4 py-2">
        <Comparison report={report} month={current} />
      </div>
    </section>
    <p className="mb-3 text-xs leading-6 text-[var(--text-secondary)]">پول فروش نقدی و پرداخت‌های معاملهٔ مستقیم در این جمع شامل نیست.</p>
    {customerId === undefined && <WeeklyDebtReport />}
    {pending > 0 && <p role="status" className="mb-3 rounded-xl bg-amber-50 p-3 text-amber-900">
      {fmtNum(pending)} سند کفش هنوز تأیید نشده و در جمع رسیدها نیامده است.
    </p>}
    <div className="mb-2 flex items-center justify-between gap-2">
      <h3 className="font-bold">راپور ماهوار</h3>
      <label className="flex items-center gap-2">سال
        <select aria-label="سال رسیدها" value={year} onChange={e => setYear(Number(e.target.value))}
          className="min-h-11 rounded-xl border border-[var(--border-control)] bg-[var(--surface)] px-3 font-bold">
          {[...years.keys()].sort((a, b) => b - a).map(y => <option key={y} value={y}>{faDigits(y)}</option>)}
        </select>
      </label>
    </div>
    <div className="mb-3">
      <p className="mb-1 font-bold">جملهٔ سال {faDigits(year)}{year === currentYear ? ' تا امروز' : ''} · {fmtMoney(annual.total)}</p>
      <p className="text-xs text-[var(--text-secondary)]">مبلغ‌ها به افغانی است. برای دیدن سندها، روی ماه بزنید.</p>
    </div>
    <section className="surface overflow-hidden" aria-label="گراف و جدول رسیدهای ماهوار">
      <div className="grid grid-cols-[1fr_1.3fr_1.3fr_1.5fr] gap-1 bg-[var(--surface-grouped)] px-2 py-3 text-xs font-bold">
        <span>ماه</span><span className="text-[var(--action)]">نقدی</span><span className="text-[var(--success)]">با جنس</span><span>جمله</span>
      </div>
      {months.map(({ name, key, totals }) => {
        const future = key > current
        return <button key={key} type="button" disabled={future} aria-haspopup="dialog"
          className="block min-h-12 w-full border-t border-[var(--border-subtle)] px-2 py-2 text-right text-xs enabled:hover:bg-[var(--action-tint)] disabled:opacity-50 sm:text-sm"
          onClick={() => setMonth(key)}>
          <span className="grid grid-cols-[1fr_1.3fr_1.3fr_1.5fr] items-center gap-1">
            <span className={key === current ? 'font-bold text-[var(--action)]' : ''}>{name}</span>
            {future ? <span className="col-span-3">هنوز نرسیده</span> : <>
              <span>{fmtNum(totals.cash)}</span><span>{fmtNum(totals.goods)}</span>
              <strong className="flex items-center justify-between">{fmtNum(totals.total)}<Icon name="chevron" width={12} height={12} /></strong>
            </>}
          </span>
          {!future && <span aria-hidden="true" className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-[var(--surface-grouped)]">
            <span className="bg-[var(--action)]" style={{ width: 100 * totals.cash / max + '%' }} />
            <span className="bg-[var(--success)]" style={{ width: 100 * totals.goods / max + '%' }} />
          </span>}
        </button>
      })}
      <div className="grid grid-cols-[1fr_1.3fr_1.3fr_1.5fr] gap-1 bg-[var(--action-tint)] px-2 py-3 text-xs font-bold sm:text-sm">
        <span>مجموع</span><span>{fmtNum(annual.cash)}</span><span>{fmtNum(annual.goods)}</span><span>{fmtNum(annual.total)}</span>
      </div>
    </section>
    {selectedMonth !== undefined && <MonthDetails report={report} month={selectedMonth} onClose={() => setMonth(undefined)} />}
  </div>
}

function Split({ totals }: { totals: ReceiptTotals }) {
  return <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-bold">
    <span className="text-[var(--action)]">نقدی · {fmtMoney(totals.cash)}</span>
    <span className="text-[var(--success)]">با کفش · {fmtMoney(totals.goods - (totals.consumed ?? 0))}</span>
    {!!totals.consumed && <span className="text-[var(--success)]">جنس مصرفی · {fmtMoney(totals.consumed)}</span>}
  </div>
}

function Comparison({ report, month }: { report: Report; month: number }) {
  const diff = report.monthAt(month).total - report.monthAt(month - 1).total
  const before = AF_MONTHS[(month - 1) % 12] + ' ' + faDigits(Math.floor((month - 1) / 12))
  return <p className="text-xs leading-6">
    {month === report.current ? 'تا امروز' : AF_MONTHS[month % 12]} در مقایسه با تمام {before}،{' '}
    <strong>{diff ? fmtMoney(Math.abs(diff)) + (diff > 0 ? ' بیشتر' : ' کمتر') : 'بدون تغییر'}</strong>
  </p>
}

function MonthDetails({ report, month, onClose }: { report: Report; month: number; onClose: () => void }) {
  const row = report.monthAt(month)
  const [limit, setLimit] = useState(40)
  return <Modal title={'رسیدهای ' + AF_MONTHS[month % 12] + ' ' + faDigits(Math.floor(month / 12))} onClose={onClose}>
    <div className="mb-4 rounded-xl bg-[var(--action-tint)] p-3">
      <p className="mb-1 font-bold">{fmtNum(row.payments.length)} سند · {fmtMoney(row.total)}</p>
      <Split totals={row} />
      <Comparison report={report} month={month} />
    </div>
    {!row.payments.length && <p className="text-sm">در این ماه رسید ثبت نشده است.</p>}
    <ol className="divide-y divide-[var(--border-subtle)] text-sm [overflow-wrap:anywhere]">
      {row.payments.slice(0, limit).map(p => <li key={p.uuid ?? p.id} className="py-3">
        <div className="flex flex-wrap justify-between gap-2 font-bold">
          <span>{p.partyName}</span><span>{fmtMoney(p.amount)}</span>
        </div>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">{fmtDateShort(p.date)} · {p.consumption ? 'جنس مصرفی' : p.goodsReceipt
          ? 'کفش · ' + fmtNum(p.goodsReceipt.snapshot.lines.reduce((sum, l) => sum + l.qty, 0)) + ' جوره'
          : 'پول نقد'}{p.bookPage && ' · صفحهٔ ' + p.bookPage}</p>
        {p.note && <p className="mt-1 text-xs">{p.note}</p>}
      </li>)}
    </ol>
    {row.payments.length > limit && <button className="sale-secondary-action w-full" onClick={() => setLimit(limit + 40)}>دیدن رسیدهای بیشتر</button>}
  </Modal>
}
