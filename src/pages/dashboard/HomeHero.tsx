import type { ReactNode } from 'react'
import { RollingNumber, type RollFlash } from '../../components/RollingNumber'
import { Skeleton } from '../../components/ui'
import { fmtMoney, fmtNum } from '../../lib/format'
import type { ProfitSummary } from '../../lib/profit'
import { Icon } from '../../components/Icon'

export type TodayView = 'sales' | 'gross' | 'costs' | 'net'

// چشمکِ عدد روی لاجورد باید روشن بماند (رنگ‌های تیرهٔ پیش‌فرض وسط چشمک ناخوانا می‌شوند)
const ON_DARK: RollFlash = { up: '#B6F0D6', down: '#FFD0C8' }

function Girih() {
  return (
    <svg aria-hidden="true" width="240" height="240" viewBox="0 0 240 240" className="pointer-events-none absolute -left-16 -top-[74px] opacity-20">
      <defs>
        <pattern id="home-girih" width="48" height="48" patternUnits="userSpaceOnUse">
          <g fill="none" stroke="#E0A43A" strokeWidth="1.3">
            <rect x="12" y="12" width="24" height="24" />
            <rect x="12" y="12" width="24" height="24" transform="rotate(45 24 24)" />
            <path d="M0 24h7M41 24h7M24 0v7M24 41v7" />
          </g>
        </pattern>
      </defs>
      <rect width="240" height="240" fill="url(#home-girih)" />
    </svg>
  )
}

function Shell({ tag, children }: { tag: string; children: ReactNode }) {
  return (
    <section aria-label="سرخط امروز" className="relative mb-4 overflow-hidden rounded-[26px] bg-[#10214D] p-[18px] text-white">
      <Girih />
      <div className="relative flex flex-col gap-3.5">
        <span className="self-start rounded-full bg-[#E0A43A]/20 px-3 py-1 text-[0.8125rem] font-extrabold text-[#F3C46B]">{tag}</span>
        {children}
      </div>
    </section>
  )
}

export default function HomeHero(p: {
  todayTotal: number
  todayCount: number
  todayCash: number
  isStaff?: boolean
  summary?: ProfitSummary
  onOpen: (view: TodayView) => void
}) {
  if (p.isStaff) {
    return (
      <Shell tag="امروز">
        <button type="button" aria-label={`فروش امروز ${fmtMoney(p.todayTotal)} — از کجا آمد`} onClick={() => p.onOpen('sales')} className="flex flex-col gap-2 text-right">
          <span className="text-[0.9375rem] text-[#C9D6E6]">فروش امروز <span className="text-xs text-[#F3C46B]">از کجا آمد ←</span></span>
          <span className="text-[2.375rem] font-extrabold leading-tight"><RollingNumber value={p.todayTotal} flash={ON_DARK} /></span>
          <span className="flex flex-wrap gap-2 text-sm text-[#E1E9F3]">
            <span className="rounded-full bg-white/10 px-3 py-1">{fmtNum(p.todayCount)} فروش</span>
            <span className="rounded-full bg-white/10 px-3 py-1">نقد {fmtMoney(p.todayCash)}</span>
          </span>
        </button>
      </Shell>
    )
  }

  const summary = p.summary
  if (!summary) return <Shell tag="حساب امروز"><Skeleton rows={4} label="در حال خواندن حساب امروز…" /></Shell>
  const rows = [
    ['sales', 'فروش امروز', p.todayTotal],
    ['gross', summary.grossProfit < 0 ? 'زیان فروش' : 'مفاد فروش', summary.grossProfit],
    ['costs', 'مصارف با کرایه', summary.businessExpenses],
    ['net', summary.netProfit < 0 ? 'زیان خالص امروز' : 'مفاد خالص امروز', summary.netProfit]
  ] as const
  return <Shell tag="حساب امروز">
    <div>
      {rows.map(([key, label, amount]) => {
        const net = key === 'net'
        return <button key={key} type="button" onClick={() => p.onOpen(key)}
          aria-label={label + ' ' + fmtMoney(Math.abs(amount)) + ' — از کجا آمد'}
          className={'explain-card flex min-h-11 w-full flex-wrap items-center justify-between gap-x-2 py-2 text-right ' +
            (net ? 'mt-1 border-t border-white/25 pt-3 text-lg font-extrabold ' +
              (amount < 0 ? 'text-[#FFB0A3]' : 'text-[#7FD8B0]') : 'font-bold text-[#E1E9F3]')}>
          <span>{label}</span>
          <span className="flex items-center gap-1">
            <span className={net ? 'text-2xl' : 'text-lg'}><RollingNumber value={Math.abs(amount)} flash={ON_DARK} /></span>
            <Icon name="chevron" width={16} height={16} />
          </span>
        </button>
      })}
    </div>
  </Shell>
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

const PROMPT_GOLD = 'flex-1 min-h-[52px] rounded-2xl bg-[#E0A43A] px-4 text-base font-extrabold text-[#151A28]'
const PROMPT_GHOST = 'min-h-[52px] rounded-2xl border border-slate-300 px-4 text-[0.9375rem] font-bold text-slate-800'

/** کارت صبح/شام: خبر، دلیلش (عدد صندوق در اپ) و یک دکمه. */
export function TimePrompt(p: PromptProps) {
  const morning = p.kind === 'morning'
  return (
    <section aria-label="پیام این ساعت" className="mb-4 rounded-[22px] border-2 border-[#E0A43A] bg-white p-4">
      <span className="rounded-full bg-[#E0A43A]/20 px-3 py-1 text-[0.8125rem] font-extrabold text-amber-800">{morning ? 'صبح' : 'شام'}</span>
      <p className="mt-2 text-[1.625rem] font-extrabold leading-snug text-slate-900">{morning ? 'صبح بخیر' : 'روز را ببندید'}</p>
      <p className="mt-1 text-base leading-8 text-slate-700">
        {morning
          ? <>{p.noSalesYet ? 'پیش از اولین فروش، صندوق را بشمارید.' : 'صندوق را بشمارید.'} در اپ باید <b className="text-slate-900">{fmtMoney(p.cash)}</b> باشد.</>
          : <>خلاصهٔ امروز را ببینید و روز را ببندید. صندوق در اپ حالا <b className="text-slate-900">{fmtMoney(p.cash)}</b> است.</>}
      </p>
      <div className="mt-3 flex gap-2.5">
        {morning ? (
          <>
            <button type="button" onClick={p.onCount} className={PROMPT_GOLD}>شمارش صندوق</button>
            {p.yesterdayPending && <button type="button" onClick={p.onYesterday} className={PROMPT_GHOST}>خلاصهٔ دیروز</button>}
            <button type="button" onClick={p.onSkip} className={PROMPT_GHOST}>بعداً</button>
          </>
        ) : (
          <>
            <button type="button" onClick={p.onCloseDay} className={PROMPT_GOLD}>بستن روز</button>
            <button type="button" onClick={p.onOpenSales} className={PROMPT_GHOST}>خلاصهٔ امروز</button>
          </>
        )}
      </div>
    </section>
  )
}
