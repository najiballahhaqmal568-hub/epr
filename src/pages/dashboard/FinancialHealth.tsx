import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Customer } from '../../db'
import { Icon } from '../../components/Icon'
import { Modal } from '../../components/ui'
import { fmtClock, fmtDate, fmtDateShort, fmtMoney, fmtNum, startOfDay } from '../../lib/format'
import { hasExpenseTime, overdueAccounts, readFinancialHealth, type HealthReport } from '../../lib/financialHealth'
import { promiseLabel, useShopDay, withCurrentPromises } from '../../lib/paymentPromise'
import { expenseCashPaid, expenseCreditAmount } from '../../lib/ops'
import CustomerDetail from '../customers/CustomerDetail'

const groups = [
  { key: 'debt', label: 'وعده‌گذشته', icon: 'clock', empty: 'هیچ مشتری با وعدهٔ گذشته و قرض باقی‌مانده پیدا نشد.' },
  { key: 'stock', label: 'گدام', icon: 'stock', empty: 'موجودی ثبت‌شده با اسناد می‌خواند و شمارش معلق ندارید.' },
  { key: 'activity', label: 'معاملات', icon: 'receipt', empty: 'در ۳۰ روز اخیر موردی با این نشانه‌ها پیدا نشد.' }
] as const
type Group = (typeof groups)[number]['key']
const movementNames = { sales: 'فروش', purchases: 'خرید', adjustments: 'تعدیل', returns: 'مرجوعی' }
const sumDebt = (rows: HealthReport['debt']) => rows.reduce((s, r) => s + r.customer.balance, 0)
const action = 'min-h-11 font-bold text-[var(--action)] text-sm'
const muted = 'text-sm text-[var(--text-secondary)] leading-6'

export default function FinancialHealth({ customers, goTo }: { customers?: Customer[]; goTo: (target: string) => void }) {
  const [open, setOpen] = useState(false)
  const [today, setToday] = useState(() => startOfDay())
  useEffect(() => {
    const update = () => setToday(startOfDay())
    const timer = window.setInterval(update, 60000)
    window.addEventListener('focus', update)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update) }
  }, [])
  const promiseToday = useShopDay()
  const resolved = useLiveQuery(() => withCurrentPromises(customers ?? []), [customers])
  const debt = resolved && overdueAccounts(resolved, promiseToday)
  return <>
    <button type="button" aria-label="بررسی مالی دکان" onClick={() => { setToday(startOfDay()); setOpen(true) }}
      className="surface mb-4 flex w-full items-center gap-3 p-3.5 text-start">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--action-tint)] text-[var(--action)]"><Icon name="chart" /></span>
      <span className="min-w-0 flex-1">
        <strong className="block">بررسی مالی دکان</strong>
        <span className={muted}>موجودی گدام، وعده‌های گذشته و معاملات غیرعادی</span>
        {!!debt?.length && <span className="mt-1 block text-sm font-bold text-[var(--danger)]">
          وعدهٔ {fmtNum(debt.length)} مشتری گذشته · {fmtMoney(sumDebt(debt))}
        </span>}
      </span>
      <Icon name="chevron" className="shrink-0 text-[var(--text-secondary)]" />
    </button>
    {open && <Review today={today} promiseToday={promiseToday} close={() => setOpen(false)} visit={target => { setOpen(false); goTo(target) }} />}
  </>
}

function Review({ today, promiseToday, close, visit }: { today: number; promiseToday: number; close: () => void; visit: (target: string) => void }) {
  const [selected, select] = useState<Group | null>(null)
  const [retry, setRetry] = useState(0)
  const [party, setParty] = useState<Customer | null>(null)
  const report = useLiveQuery(() => readFinancialHealth(today, promiseToday).catch(() => null), [today, promiseToday, retry])
  const active = selected ?? groups.find(g => report?.[g.key].length)?.key ?? 'debt'
  const group = groups.find(g => g.key === active)!
  return <Modal title="بررسی مالی دکان" onClose={close}>
    <button className="mb-3 min-h-11 w-full rounded-xl bg-[var(--action-tint)] px-3 font-bold text-[var(--action)]"
      onClick={() => visit('integrity')}>بررسی صحت حساب‌ها</button>
    {report === undefined ? <p role="status">اسناد دکان بررسی می‌شود…</p> : report === null ?
      <div role="alert">بررسی کامل نشد. <button className={action} onClick={() => setRetry(n => n + 1)}>کوشش دوباره</button></div> :
      <div className="[overflow-wrap:anywhere]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-1 text-xs text-[var(--text-secondary)]">
          <span>اسناد همین دستگاه</span><span>{fmtDateShort(today)} · {fmtClock(report.checked)}</span>
        </div>
        <div role="group" aria-label="بخش‌های بررسی مالی" className="mb-4 grid grid-cols-3 gap-2">
          {groups.map(g => <button type="button" key={g.key} aria-pressed={active === g.key} style={{transition:'none'}}
            onClick={() => select(g.key)} className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl border px-1 py-3 text-sm font-bold ${active === g.key
              ? 'border-[var(--action-fill)] bg-[var(--action-fill)] text-white'
              : 'border-[var(--border-subtle)] bg-[var(--surface)]'}`}>
            <Icon name={g.icon} /><strong className="text-xl">{fmtNum(report[g.key].length)}</strong>{g.label}
          </button>)}
        </div>
        {active === 'activity' && <details className="mb-3 rounded-xl bg-[var(--canvas)] px-3 py-2 text-sm leading-6">
          <summary className="cursor-pointer font-bold">معاملات ۳۰ روز اخیر چگونه انتخاب شدند؟</summary>
          <p>این نشانه‌ها برای بررسی است. یک سند می‌تواند چند نشانه داشته باشد.</p>
          <ul className="list-inside list-disc">
            <li>فروش عادی پس از تخفیف، پایین‌تر از قیمت تمام‌شدهٔ ثبت‌شده در همان فاکتور، پیش از مرجوعی.</li>
            <li>دو مصرف مشابه دکان با مبلغ، نوع مصرف و جزئیات پرداخت یکسان در فاصلهٔ حداکثر ۵ دقیقه.</li>
            <li>مصارف بدون ساعت برای تکرار بررسی نمی‌شوند. مصرف مشابه از دو کاربر هم نشان داده می‌شود.</li>
            <li>مصرف دکان بیشتر از سه برابر میانهٔ همان کتگوری در ۹۰ روز پیش از این دوره، با حداقل ۵ سند.</li>
          </ul>
        </details>}
        {!report[active].length ? <p role="status" className="rounded-xl bg-[var(--canvas)] p-4 text-sm">{group.empty}</p>
          : active === 'debt' ? <Debt rows={report.debt} open={setParty} />
          : active === 'stock' ? <Stock rows={report.stock} visit={visit} />
          : <Activity rows={report.activity} visit={visit} />}
      </div>}
    {party && <CustomerDetail customer={party} onClose={() => setParty(null)} />}
  </Modal>
}

function Debt({ rows, open }: { rows: HealthReport['debt']; open: (c: Customer) => void }) {
  const [range, setRange] = useState(0)
  const ages = [
    { label: 'همه', rows },
    { label: '۱ تا ۷ روز', rows: rows.filter(r => r.days <= 7) },
    { label: '۸ تا ۳۰ روز', rows: rows.filter(r => r.days > 7 && r.days <= 30) },
    { label: 'بیش از ۳۰ روز', rows: rows.filter(r => r.days > 30) }
  ]
  const filtered = ages[range].rows
  return <section aria-label="قرض‌های وعده‌گذشته">
    <p className={muted}>باقی قرض مشتریانی که وعدهٔ پرداخت‌شان به وقت کابل گذشته</p>
    <strong className="block text-2xl">{fmtMoney(sumDebt(filtered))}</strong>
    <div role="group" aria-label="مدت تأخیر" className="my-3 grid grid-cols-2 gap-2">
      {ages.map((age, i) => <button key={age.label} onClick={() => setRange(i)} aria-pressed={range === i}
        className={`flex min-h-11 items-center justify-between gap-1 rounded-lg border px-2 text-sm font-bold ${range === i
          ? 'border-[var(--action)] text-[var(--action)]' : 'border-[var(--border-subtle)]'}`}>
        {age.label}<span>{fmtNum(age.rows.length)}</span>
      </button>)}
    </div>
    {!filtered.length && <p className={muted}>در این مدت کسی وعدهٔ گذشته ندارد.</p>}
    {filtered.map(({ customer: c, days }) => <button key={c.id} onClick={() => open(c)}
      className="block w-full border-t border-[var(--border-subtle)] py-3 text-start">
      <span className="flex flex-wrap justify-between gap-1 font-bold"><span>{c.name}</span><span>{fmtMoney(c.balance)}</span></span>
      <span className="flex flex-wrap items-center justify-between gap-1 text-sm">
        <span className={muted}>وعدهٔ {promiseLabel(c.promiseDate!)}</span>
        <span className="font-bold text-[var(--danger)]">{fmtNum(days)} روز تأخیر</span>
      </span>
      <span className="text-xs font-bold text-[var(--action)]">دیدن حساب مشتری ‹</span>
    </button>)}
  </section>
}

function Stock({ rows, visit }: { rows: HealthReport['stock']; visit: (target: string) => void }) {
  return <section aria-label="تفاوت موجودی گدام">
    <p className={muted}>هر سایز و رنگ یک بار حساب شده است. پیش از اصلاح، با موبایل‌های دیگر همگام شوید و جنس را بشمارید.</p>
    {rows.map(({variant: v, name, expected, counts, recent}) => <article key={v.id} className="mt-3 rounded-xl border border-[var(--border-subtle)] p-3">
      <h3 className="font-bold">{name} · {v.size} · {v.color}</h3>
      <p className="text-sm font-bold text-[var(--danger)]">{[
        v.stockQty === undefined && 'سایز حذف‌شده یا ناموجود',
        v.stockQty !== undefined && v.stockQty < 0 && 'موجودی منفی',
        v.stockQty !== undefined && v.stockQty !== expected && 'تفاوت با اسناد', counts.length > 0 && 'شمارش معلق'
      ].filter(Boolean).join(' · ')}</p>
      {v.stockQty !== undefined && <div className="my-2 grid grid-cols-3 gap-1 rounded-lg bg-[var(--canvas)] py-2 text-center">
        {[v.stockQty, expected, v.stockQty - expected].map((qty,i) => <div key={i}>
          <span className="text-xs text-[var(--text-secondary)]">{['ثبت‌شده','از اسناد','تفاوت'][i]}</span>
          <strong dir="ltr" className="block">{fmtNum(qty)}</strong>
        </div>)}
      </div>}
      {counts.length > 0 && <p className={muted}>شمارش‌های معلق {counts.map(fmtNum).join('، ')} جوره</p>}
      {!!recent.length && <details><summary className={action}>آخرین تغییرات موجودی</summary>
        {recent.map((r,i) => <div key={i} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] py-2 text-sm">
          {r.kind === 'sales' ? <button className={action} onClick={() => visit('sale:' + r.id)}>فروش {fmtNum(r.id)} ‹</button> :
            <span>{movementNames[r.kind]} {fmtNum(r.id)}</span>}
          <span>{fmtDateShort(r.date)}</span><strong dir="ltr">{r.qty > 0 ? '+' : ''}{fmtNum(r.qty)}</strong>
        </div>)}
      </details>}
    </article>)}
    <button className={action} onClick={() => visit('inventory')}>دیدن گدام ‹</button>
  </section>
}

const medianAmount = new Intl.NumberFormat('fa-AF', { maximumFractionDigits: 1 })

function Activity({ rows, visit }: { rows: HealthReport['activity']; visit: (target: string) => void }) {
  return <section aria-label="معاملات نیازمند بررسی">
    {rows.map(row => {
      const loss = row.kind === 'loss'
      const doc = loss ? row.sale : row.expense
      return <article key={row.kind + doc.id} className="border-t border-[var(--border-subtle)] py-3">
        <p className="mb-1 flex flex-wrap justify-between gap-1 font-bold">
          <span>{loss ? 'فروش زیر قیمت تمام‌شده' : row.kind === 'repeat' ? 'احتمال مصرف تکراری' : 'مصرف بالاتر از معمول'}</span>
          <span className="text-[var(--danger)]">{loss ? 'زیان ' + fmtMoney(row.cost - row.sale.total) : fmtMoney(row.expense.amount)}</span>
        </p>
        <p className={muted}>{loss ? 'فروش' : 'مصرف'} {fmtNum(doc.id!)} · {loss || hasExpenseTime(row.expense) ? fmtDate(doc.date) : fmtDateShort(doc.date)}</p>
        {loss ? <>
          <p className="text-sm">{row.sale.customerName || 'مشتری نقدی'} · فروش {fmtMoney(row.sale.total)} · تمام‌شده {fmtMoney(row.cost)}</p>
          <button className={action} onClick={() => visit('sale:' + doc.id)}>دیدن فاکتور ‹</button>
        </> : <>
          <p className="text-sm">{row.expense.categoryName}{row.expense.note && ' · ' + row.expense.note}</p>
          <p className={muted}>{row.kind === 'repeat'
            ? ['سند مشابه ' + fmtNum(row.previous.id!), fmtDate(row.previous.date), row.previous.by].filter(Boolean).join(' · ')
            : 'میانهٔ ' + fmtNum(row.samples) + ' مصرف قبلی ' + medianAmount.format(row.median) + ' ؋'}</p>
          <details><summary className={action}>جزئیات پرداخت</summary>
            <p className={muted}>نقد {fmtMoney(expenseCashPaid(row.expense))} · قرض {fmtMoney(expenseCreditAmount(row.expense))}</p>
            <p className={muted}>{[row.expense.creditorName, row.expense.box, row.expense.by].filter(Boolean).join(' · ')}</p>
          </details>
        </>}
      </article>
    })}
  </section>
}
