import { RollingNumber, type RollFlash } from '../../components/RollingNumber'
import { Skeleton } from '../../components/ui'
import { fmtMoney, fmtNum } from '../../lib/format'
import type { ProfitSummary } from '../../lib/profit'
import { Icon } from '../../components/Icon'

export type TodayView = 'sales' | 'gross' | 'costs' | 'net'

// چشمکِ عدد روی زمینهٔ یشمی باید روشن بماند (رنگ‌های تیرهٔ پیش‌فرض وسط چشمک ناخوانا می‌شوند)
const ON_DARK: RollFlash = { up: '#B6F0D6', down: '#FFD0C8' }

function Wave() {
  return <svg aria-hidden="true" className="pointer-events-none absolute left-0 top-0 opacity-25"
    width="181" height="114" viewBox="0 0 181 114" fill="none" stroke="#c6efb3" strokeWidth=".8">
    {Array.from({ length: 24 }, (_, n) => <path key={n}
      d={`M-8 ${33 + n * 3.3} C${54 + n * 2} ${133 - n * 4} ${75 + n * 3} ${2 - n * 2} ${91 + n * 4} -12`} />)}
  </svg>
}

export default function HomeHero(p: {
  todayTotal: number
  todayCount: number
  todayCash: number
  isStaff?: boolean
  summary?: ProfitSummary
  onOpen: (view: TodayView) => void
}) {
  const summary = p.isStaff ? undefined : p.summary
  const metrics = summary && [
    ['gross', summary.grossProfit < 0 ? 'زیان فروش' : 'مفاد فروش', summary.grossProfit],
    ['costs', 'مصارف با کرایه', summary.businessExpenses],
    ['net', summary.netProfit < 0 ? 'زیان خالص امروز' : 'مفاد خالص امروز', summary.netProfit]
  ] as const
  return <section aria-label="سرخط امروز" className="today-hero relative mb-4 overflow-hidden rounded-[23px] p-4">
    <Wave />
    {!p.isStaff && !metrics ? <Skeleton rows={4} label="در حال خواندن حساب امروز…" /> : <>
      <button type="button" aria-label={`فروش امروز ${fmtMoney(p.todayTotal)} — از کجا آمد`}
        onClick={() => p.onOpen('sales')} className="relative flex w-full flex-wrap items-start justify-between gap-2 text-right">
        <span className="order-last flex flex-wrap gap-2 text-sm">
          <span className="rounded-full bg-white/10 px-3 py-1">{fmtNum(p.todayCount)} فروش</span>
          {p.isStaff && <span className="rounded-full bg-white/10 px-3 py-1">نقد {fmtMoney(p.todayCash)}</span>}
        </span>
        <span>
          <span className="flex items-center gap-1">فروش امروز <Icon name="chevron" width={15} height={15} /></span>
          <strong className="today-total"><RollingNumber value={p.todayTotal} flash={ON_DARK} /></strong>
        </span>
      </button>
      {metrics && <div className="today-metrics">
        {metrics.map(([key, label, amount]) => <button key={key} type="button" onClick={() => p.onOpen(key)}
          aria-label={label + ' ' + fmtMoney(Math.abs(amount)) + ' — از کجا آمد'}>
          <span>{label}</span>
          <strong className={amount < 0 ? 'text-[#ffc5ba]' : key === 'net' ? 'text-[#d2f4a8]' : ''}>
            <RollingNumber value={Math.abs(amount)} flash={ON_DARK} />
          </strong>
        </button>)}
      </div>}
    </>}
  </section>
}

export interface PromptProps {
  kind: 'morning' | 'evening'
  cash: number
  /** امروز هنوز فروشی نشده؟ — «پیش از اولین فروش» فقط وقتی راست است */
  noSalesYet: boolean
  yesterdayPending: boolean
  onCount: () => void
  onSkip: () => void
  onCloseDay: () => void
  onOpenSales: () => void
  onYesterday: () => void
}

const PROMPT_PRIMARY = 'flex-1 min-h-[52px] rounded-2xl bg-[var(--action-fill)] px-4 text-base font-extrabold text-white'
const PROMPT_GHOST = 'min-h-[52px] rounded-2xl border border-slate-300 px-4 text-[0.9375rem] font-bold text-slate-800'

/** کارت صبح/شام: خبر، دلیلش (عدد صندوق در اپ) و یک دکمه. */
export function TimePrompt(p: PromptProps) {
  const morning = p.kind === 'morning'
  return (
    <section aria-label="پیام این ساعت" className="mb-4 rounded-[22px] surface p-4">
      <span className="rounded-full bg-[var(--action-tint)] px-3 py-1 text-[0.8125rem] font-extrabold text-[var(--action)]">{morning ? 'صبح' : 'شام'}</span>
      <p className="mt-2 text-[1.625rem] font-extrabold leading-snug text-slate-900">{morning ? 'صبح بخیر' : 'روز را ببندید'}</p>
      <p className="mt-1 text-base leading-8 text-slate-700">
        {morning
          ? <>{p.noSalesYet ? 'پیش از اولین فروش، صندوق را بشمارید.' : 'صندوق را بشمارید.'} در اپ باید <b className="text-slate-900">{fmtMoney(p.cash)}</b> باشد.</>
          : <>خلاصهٔ امروز را ببینید و روز را ببندید. صندوق در اپ حالا <b className="text-slate-900">{fmtMoney(p.cash)}</b> است.</>}
      </p>
      <div className="mt-3 flex gap-2.5">
        {morning ? (
          <>
            <button type="button" onClick={p.onCount} className={PROMPT_PRIMARY}>شمارش صندوق</button>
            {p.yesterdayPending && <button type="button" onClick={p.onYesterday} className={PROMPT_GHOST}>خلاصهٔ دیروز</button>}
            <button type="button" onClick={p.onSkip} className={PROMPT_GHOST}>بعداً</button>
          </>
        ) : (
          <>
            <button type="button" onClick={p.onCloseDay} className={PROMPT_PRIMARY}>بستن روز</button>
            <button type="button" onClick={p.onOpenSales} className={PROMPT_GHOST}>خلاصهٔ امروز</button>
          </>
        )}
      </div>
    </section>
  )
}
