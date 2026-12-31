import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { AmountLink, type AmountLine } from '../../components/AmountDetails'
import { Icon } from '../../components/Icon'
import { Modal, Skeleton } from '../../components/ui'
import { fmtMoney } from '../../lib/format'
import { promiseLabel, useShopDay } from '../../lib/paymentPromise'
import { readDebtLedger, weeklyDebt, type DebtBook } from '../../lib/weeklyDebt'

const title = 'راپور هفته‌وار قرض‌ها'
const books = { all: 'همه', retail: 'پرچون', wholesale: 'عمده' }

export default function WeeklyDebtReport({ summary }: { summary?: { cash: number; goods: number } }) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}
      className="mb-3 block w-full rounded-2xl bg-[var(--action-tint)] p-3 text-right text-sm leading-6">
      <span className="flex items-center gap-2 font-bold text-[var(--action)]">
        <Icon name="chart" /><span className="flex-1">{title}</span><Icon name="chevron" width={16} height={16} />
      </span>
      {summary && <>
        <span className="mt-2 block font-bold">وصول تمام دکان از شنبه تا امروز · {fmtMoney(summary.cash + summary.goods)}</span>
        <span>نقد {fmtMoney(summary.cash)} · جنس {fmtMoney(summary.goods)}</span>
      </>}
    </button>
    {open && <Modal title={title} onClose={() => setOpen(false)}><Week /></Modal>}
  </>
}

function AmountRow({ label, total, lines }: { label: string; total: number; lines: AmountLine[] }) {
  return <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 py-1">
    <span>{label}</span>
    <strong><AmountLink title={label} value={total} lines={() => lines.map(({ date, note, ...line }) => ({
      ...line, note: [date && promiseLabel(date), note].filter(Boolean).join(' · ')
    }))} /></strong>
  </div>
}

function Week() {
  const today = useShopDay()
  const [weeksAgo, setWeeksAgo] = useState(0)
  const [book, setBook] = useState<DebtBook>('all')
  const data = useLiveQuery(readDebtLedger, [])
  const report = useMemo(() => data && weeklyDebt(data, today, weeksAgo, book), [data, today, weeksAgo, book])
  if (!report) return <Skeleton label="در حال خواندن حساب‌ها…" />
  const { start, end, change, opening, closing, credit, received, cash, goods, other, changes } = report
  const direction = change > 0 ? 'زیاد شد' : 'کم شد'
  return <div className="text-sm [overflow-wrap:anywhere]">
    <div role="group" aria-label="دفتر مشتریان" className="segmented mb-2">
      {(Object.keys(books) as DebtBook[]).map(key =>
        <button key={key} className="min-h-11" aria-pressed={book === key} onClick={() => setBook(key)}>
          {books[key]}
        </button>)}
    </div>
    <div role="group" aria-label="انتخاب هفته" className="grid grid-cols-3 gap-1 text-[var(--action)]">
      <button className="min-h-11" onClick={() => setWeeksAgo(weeksAgo + 1)}>هفتهٔ پیش</button>
      <button className="rounded-xl bg-[var(--action-tint)] font-bold" disabled={!weeksAgo} onClick={() => setWeeksAgo(0)}>این هفته</button>
      <button className="disabled:opacity-40" disabled={!weeksAgo} onClick={() => setWeeksAgo(weeksAgo - 1)}>هفتهٔ بعد</button>
    </div>
    <p className="my-3 text-center text-[var(--text-secondary)]">{promiseLabel(start)} تا {promiseLabel(end)}</p>
    <section className="surface overflow-hidden" aria-label="تغییر قرض‌های دکان">
      <div className="bg-[var(--action-tint)] p-4 text-center">
        <p>باقی قرض مشتریان{book !== 'all' && ' ' + books[book]}</p>
        <p aria-live="polite" className="mt-1 text-xl font-bold text-[var(--action)]">
          {changes.length ? <AmountLink title="تغییر قرض هر مشتری" value={change} lines={() => changes}>
            {change ? fmtMoney(Math.abs(change)) + ' ' + direction : 'تغییر نکرد'}
          </AmountLink> : 'تغییر نکرد'}
        </p>
        <dl className="mt-4 grid grid-cols-2 gap-2">
          <div><dt>اول هفته</dt><dd className="font-bold">{fmtMoney(opening)}</dd></div>
          <div><dt>{weeksAgo ? 'آخر هفته' : 'تا امروز'}</dt><dd className="font-bold">{fmtMoney(closing)}</dd></div>
        </dl>
      </div>
      <div className="px-4 pb-3 pt-1">
        <AmountRow label="قرض تازه از فروش" {...credit} />
        <AmountRow label="وصول قرض" {...received} />
        <p className="text-xs text-[var(--text-secondary)]">نقد {fmtMoney(cash)} · جنس {fmtMoney(goods)}</p>
      </div>
      {!!other.length && <div className="border-t border-[var(--border-subtle)] px-4 py-2">
        <h3 className="mt-1 font-bold">تغییرات دیگر</h3>
        {other.map(row => <AmountRow key={row.label} {...row} />)}
      </div>}
    </section>
    {report.pending && <p role="status" className="mt-3 rounded-xl bg-amber-50 p-3 text-amber-900">
      تا تأیید سند کفش، باقی قرض قطعی نیست. این سند جدا نشان داده شده است.
    </p>}
    <p className="mt-3 text-xs leading-6 text-[var(--text-secondary)]">
      برای دیدن نام مشتریان روی مبلغ خط‌دار بزنید. هفته از شنبه تا جمعه به وقت کابل است.
    </p>
  </div>
}
