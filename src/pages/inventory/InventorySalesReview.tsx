import { useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Icon } from '../../components/Icon'
import { Card, inputCls, Modal } from '../../components/ui'
import { faDigits, fmtDateShort, fmtMoney, fmtNum } from '../../lib/format'
import { readInventorySales, type InventorySales, type StockLine } from '../../lib/inventorySales'
import { searchScore } from '../../lib/search'
import { useAccountingDay } from '../../lib/useAccountingDay'

const muted = 'text-xs leading-5 text-[var(--text-secondary)]'
const panel = 'mb-3 rounded-2xl bg-[var(--action-tint)] p-3'
const line = 'border-b border-[var(--border-subtle)] py-3 last:border-0'
const between = 'flex flex-wrap items-center justify-between gap-x-2 gap-y-1'
const action = 'min-h-11 w-full rounded-xl bg-[var(--action-tint)] px-2 text-sm font-bold text-[var(--action)]'
const pairs = (n: number) => fmtNum(n) + ' جوره'
const stockValue = ({ pairs, unpriced, value }: InventorySales['totals']) =>
  pairs > 0 && unpriced === pairs ? 'قیمت نامعلوم' : fmtMoney(value)
const describe = (row: StockLine) => [row.variant.size && 'سایز ' + faDigits(row.variant.size), row.variant.color].filter(Boolean).join(' · ') || 'تمام مودل'
const searchable = (row: StockLine) => [row.name, row.variant.sku, row.variant.size, row.variant.color].join(' ')

function List<T>({ rows, keywords, render }: {
  rows: T[]; keywords: (row: T) => string; render: (row: T) => ReactNode
}) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(25)
  const matches = query.trim() ? rows.filter(r => searchScore(query, keywords(r))) : rows
  return <>
    {(rows.length > 8 || query) && <input type="search" className={inputCls + ' mt-2'} aria-label="جستجو در فهرست"
      placeholder="نام، سایز، رنگ یا کود" value={query} onChange={e => { setQuery(e.target.value); setLimit(25) }} />}
    {matches.slice(0, limit).map(render)}
    {!matches.length && <p className="py-3">چیزی پیدا نشد.</p>}
    {matches.length > limit && <button className={action} onClick={() => setLimit(limit + 25)}>نمایش بیشتر</button>}
  </>
}

function SlowLine({ row }: { row: StockLine }) {
  const fromSale = row.lastSale > row.receipt
  return <article className={line}>
    <div className={between}><b>{row.name}</b><b>{fmtNum(row.days!)} روز</b></div>
    <p>{describe(row)} · {pairs(row.variant.stockQty)}</p>
    <p className={muted}>{fromSale ? 'آخرین فروش' : 'آخرین ورود به گدام'} {fmtDateShort(Math.max(row.lastSale, row.receipt))}</p>
    <p className="mt-1 font-bold">{row.value > 0 ? 'ارزش خرید ' + fmtMoney(row.value) : 'قیمت خرید معلوم نیست'}</p>
  </article>
}

function SlowStock({ report }: { report: InventorySales }) {
  const { totals, groups, undated } = report
  return <>
    <div className={panel}>
      <p>سرمایهٔ بندمانده در اجناس کم‌فروش</p>
      <div className={between + ' mt-1 text-lg font-extrabold'}>
        <span>{pairs(totals.pairs)}</span><span>{stockValue(totals)}</span>
      </div>
      {totals.unpriced > 0 && <p className="mt-1">قیمت {pairs(totals.unpriced)} معلوم نیست و در مبلغ نیامده است.</p>}
    </div>
    <p className={muted}>برای هر جنس، روزها از آخرین فروش یا آخرین ورود به گدام، هرکدام که تازه‌تر باشد، شمرده می‌شود.</p>
    {groups.map(group => {
      const title = group.min === 90 ? '۹۰ روز و بیشتر' : fmtNum(group.min) + ' تا ' + fmtNum(group.min + 29) + ' روز'
      const label = <div className="min-w-0 flex-1">
        <b>{title}</b>
        <div className={between + ' mt-1'}>
          <span>{pairs(group.pairs)}</span>
          <b>{stockValue(group)}</b>
        </div>
      </div>
      return group.pairs ? <details key={group.min} className="group mt-2 rounded-xl border border-[var(--border-subtle)] p-3">
        <summary className="flex cursor-pointer items-center gap-2">{label}
          <Icon name="chevron" className="shrink-0 text-[var(--action)] group-open:-rotate-90" />
        </summary>
        <List rows={group.items} keywords={searchable} render={row => <SlowLine key={row.variant.id} row={row} />} />
      </details> : <div key={group.min} className="mt-2 rounded-xl bg-[var(--canvas)] p-3">{label}</div>
    })}
    {undated > 0 && <p className={muted + ' mt-2'}>تاریخ ورود و فروش {pairs(undated)} معلوم نیست. این جوره‌ها در فهرست کم‌فروش نیامده‌اند.</p>}
  </>
}

function Popular({ report }: { report: InventorySales }) {
  const [view, setView] = useState('مودل')
  return <>
    <div className={panel}>
      <p className={between}><b>فروش پس از برگشتی</b><b className="text-lg">{pairs(report.sold)}</b></p>
      <p className="mt-1">از {fmtDateShort(report.from)} تا {fmtDateShort(report.today)}</p>
    </div>
    {!report.sold ? <p>در ۳۰ روز اخیر فروش از گدام ثبت نشده است.</p> : <>
      <div className="segmented" role="group" aria-label="ترتیب پرفروش‌ها">
        {['مودل', 'سایز', 'رنگ'].map(label => <button className="min-h-11" key={label} aria-pressed={view === label}
          onClick={() => setView(label)}>{label}</button>)}
      </div>
      {view === 'مودل' ? <List rows={report.models} keywords={m => m.rows.map(searchable).join(' ')} render={m =>
        <details className={line + ' group'} key={m.id}>
          <summary className="flex cursor-pointer items-center gap-2">
            <div className="min-w-0 flex-1">
              <div className={between}><b>{m.name}</b><b>{pairs(m.sold)}</b></div>
              <p className={muted}>بیشترین فروش · {describe(m.rows[0])} · {pairs(m.rows[0].sold)}</p>
            </div>
            <Icon name="chevron" className="shrink-0 text-[var(--action)] group-open:-rotate-90" />
          </summary>
          {m.rows.map(r => <div className="mt-2 rounded-xl bg-[var(--canvas)] p-2" key={r.variant.id}>
            <p className={between}><span>{describe(r)}</span><b>فروش {fmtNum(r.sold)}</b></p>
            <p className={muted}>موجود {fmtNum(r.variant.stockQty)} · در راه {fmtNum(r.incoming)}</p>
          </div>)}
        </details>} /> :
        (view === 'سایز' ? report.sizes : report.colors).map(item => <div key={item.label} className={line}>
          <div className={between}><span>{item.label ? view + ' ' + (view === 'سایز' ? faDigits(item.label) : item.label) : 'بدون ' + view}</span><b>{pairs(item.qty)}</b></div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--surface-grouped)]">
            <div className="h-full rounded-full bg-[var(--action-fill)]" style={{width: 100 * item.qty / report.sold + '%'}} />
          </div>
        </div>)}
    </>}
  </>
}

function Buy({ report }: { report: InventorySales }) {
  return <>
    <div className={panel}>
      <p className={between}><b>پیشنهاد برای ۳۰ روز آینده</b><b className="text-lg">{pairs(report.buy.reduce((n, r) => n + r.need, 0))}</b></p>
      <p className="mt-1">اگر فروش مثل ۳۰ روز گذشته باشد، از فروش هر جنس، موجودی و جنس در راه کم می‌شود.</p>
    </div>
    <p className={muted}>این پیشنهاد به جوره است. حد خرید مجدد کارتنی جدا است و هیچ سفارشی خودکار ثبت نمی‌شود.</p>
    {report.negative > 0 && <p className="mt-2">موجودی منفی در پیشنهاد نیامده است. اول گدام را بشمارید.</p>}
    {!report.buy.length ? <p className="py-3">طبق فروش ثبت‌شده، فعلاً پیشنهاد خرید ندارید.</p> :
      <List rows={report.buy} keywords={searchable} render={r => <article key={r.variant.id} className={line}>
        <div className={between}><b>{r.name}</b><b className="text-[var(--action)]">خرید {pairs(r.need)}</b></div>
        <p>{describe(r)}</p>
        <p className={muted}>فروش {fmtNum(r.sold)} · موجود {fmtNum(r.variant.stockQty)} · در راه {fmtNum(r.incoming)}</p>
      </article>} />}
  </>
}

function Review({ report }: { report: InventorySales }) {
  const [mode, setMode] = useState('کم‌فروش')
  return <div className="text-sm leading-6 [overflow-wrap:anywhere]">
    <div role="group" aria-label="بخش‌های بررسی فروش" className="mb-3 grid grid-cols-3 gap-1 rounded-xl bg-[var(--surface-grouped)] p-1">
      {['کم‌فروش', 'پرفروش', 'پیشنهاد خرید'].map(label => <button key={label} aria-pressed={mode === label}
        onClick={() => setMode(label)} className={'min-h-11 rounded-lg px-1 font-bold ' +
          (mode === label ? 'bg-[var(--action-fill)] text-white' : 'text-[var(--text-secondary)]')}>{label}</button>)}
    </div>
    {mode === 'کم‌فروش' ? <SlowStock report={report} /> : mode === 'پرفروش' ? <Popular report={report} /> : <Buy report={report} />}
    {report.uncertain > 0 && <p className="my-3 rounded-xl bg-amber-50 p-3 text-amber-900">
      برای {fmtNum(report.uncertain)} جنس، برگشتی بدون فاکتور اصلی وجود دارد. این برگشتی‌ها از فروش کم نشده و برای آن اجناس پیشنهاد خرید داده نشده است.
    </p>}
    <p className={muted + ' mt-3'}>فقط فروش پرچون و عمده از گدام حساب می‌شود. برگشتی از فروش اصلی کم می‌شود. معاملهٔ مستقیم و کفش بابت تصفیه در فروش این راپور نمی‌آید.</p>
  </div>
}

export default function InventorySalesReview({ inReports = false, preview }: { inReports?: boolean; preview?: InventorySales | null }) {
  const [open, setOpen] = useState(false)
  const [retry, setRetry] = useState(0)
  const day = useAccountingDay()
  const active = open && !preview
  const fresh = useLiveQuery(async () => active ? readInventorySales(day).catch(() => null) : undefined, [day, active, retry])
  const report = preview ?? fresh
  const button = <button className={action + ' mt-3 flex items-center justify-center gap-2'} onClick={() => setOpen(true)}>
    <Icon name="chart" />بررسی فروش اجناس
  </button>
  const older = report?.slow.filter(r => r.days! >= 60) ?? []
  return <>
    {inReports ? <Card>
      <h3 className="font-bold">۶۰ روز یا بیشتر بدون فروش</h3>
      {report && (older.length ? older.slice(0, 10).map(r => <SlowLine key={r.variant.id} row={r} />) :
        <p className={muted}>جنسی با این مدت در اسناد پیدا نشد.</p>)}
      {button}
    </Card> : button}
    {open && <Modal title="بررسی فروش اجناس" onClose={() => setOpen(false)}>
      {report === undefined ? <p role="status">در حال بررسی گدام…</p> : report === null ?
        <button className={action} onClick={() => setRetry(n => n + 1)}>بررسی نشد. کوشش دوباره</button> :
        <Review report={report} />}
    </Modal>}
  </>
}
