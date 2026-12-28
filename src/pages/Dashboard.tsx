import { expensesForPeriod } from '../lib/fixedExpenses'
import { useAccountingDay } from '../lib/useAccountingDay'
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { accessFlags, db, type Customer } from '../db'
import { netWorth } from '../lib/networth'
import { addCalendarDays, fmtDayLabel, fmtNum } from '../lib/format'
import { confirmedSales, profitSummary } from '../lib/profit'
import DailyCloseModal from './dashboard/DailyCloseModal'
import { reorderProducts } from '../lib/reorder'
import { syncNow, useSyncStatus } from '../lib/sync'
import { syncStatusLabel } from '../lib/syncStatusLabel'
import DirectTradeWarning, { useDirectTradeReview } from '../components/DirectTradeWarning'
import { summarizeSales } from '../lib/salesFigures'
import { Icon, type IconName } from '../components/Icon'
import CustomerGoodsReceiptWarning, { useCustomerGoodsReceiptReview } from '../components/CustomerGoodsReceiptWarning'
import ExplainModal, { type ExplainKind } from './dashboard/ExplainModal'
import TodaySalesModal from './dashboard/TodaySalesModal'
import FirstDayGuide from './dashboard/FirstDayGuide'
import HomeHero, { TimePrompt, type TodayView } from './dashboard/HomeHero'
import MoneyMap from './dashboard/MoneyMap'
import RecentSales from './dashboard/RecentSales'
import ReceivePicker from './dashboard/ReceivePicker'
import BackupNudgeCard from './dashboard/BackupNudgeCard'
import FinancialHealth from './dashboard/FinancialHealth'
import CustomerDetail from './customers/CustomerDetail'

function SyncChip() {
  const status = useSyncStatus()
  if (status.state === 'off') return null

  const label = syncStatusLabel(status)

  return (
    <button
      onClick={() => {
        if (status.state === 'error' && status.message) window.alert(`خطای همگام‌سازی:\n${status.message}`)
        void syncNow()
      }}
      aria-label="وضعیت همگام‌سازی"
      title={status.message}
      className={`rounded-full px-3 py-1.5 text-xs font-bold ${
        status.state === 'ok' && status.pending === 0
          ? 'bg-teal-50 text-teal-700'
          : status.state === 'error'
            ? 'bg-red-50 text-red-600'
            : status.state === 'offline'
              ? 'bg-amber-50 text-amber-700'
              : 'bg-slate-100 text-slate-600'
      }`}
    >
      {label}
    </button>
  )
}

const ACTIONS: { key: string; label: string; aria: string; icon: IconName; tint: string }[] = [
  { key: 'receive', label: 'دریافت پول', aria: 'دریافت پول از مشتری', icon: 'wallet', tint: 'bg-teal-50 text-teal-700' },
  { key: 'expense', label: 'مصرف', aria: 'مصرف جدید', icon: 'receipt', tint: 'bg-red-50 text-red-700' },
  { key: 'purchase', label: 'خرید', aria: 'خرید جدید', icon: 'stock', tint: 'bg-blue-50 text-blue-700' },
  { key: 'count', label: 'شمارش نقد', aria: 'شمارش نقد صندوق', icon: 'coins', tint: 'bg-amber-100 text-amber-800' }
]

export default function Dashboard({
  goTo,
  isStaff,
  pendingExpenseCount
}: {
  goTo: (tab: string) => void
  isStaff?: boolean
  pendingExpenseCount: number
}) {
  const dayStart = useAccountingDay()
  const directReview = useDirectTradeReview()
  const receiptReview = useCustomerGoodsReceiptReview()
  const variants = useLiveQuery(() => db.variants.filter((row) => !row.deleted).toArray(), [])
  const products = useLiveQuery(() => db.products.filter((row) => !row.deleted).toArray(), [])
  const customers = useLiveQuery(() => db.customers.filter((row) => !row.deleted).toArray(), [])
  // امروز صندوق شمرده شده؟ (برای کارت صبح)
  const countedToday = useLiveQuery(() => db.reconciliations.where('date').aboveOrEqual(dayStart).filter((row) => !row.deleted).count(), [dayStart])
  const worth = useLiveQuery(() => netWorth(), [dayStart])
  const tomorrow = addCalendarDays(dayStart, 1)
  const yesterday = addCalendarDays(dayStart, -1)
  const records = useLiveQuery(async () => {
    const [sales, returns, expenses, yesterdaySold] = await Promise.all([
      db.sales.where('date').between(dayStart, tomorrow).toArray(),
      db.returns.where('date').between(dayStart, tomorrow).toArray(),
      expensesForPeriod(dayStart, tomorrow),
      db.sales.where('date').between(yesterday, dayStart).filter(s => !s.deleted).first()
    ])
    return { sales, returns, expenses, yesterdaySold, dayStart }
  }, [dayStart, tomorrow, yesterday])

  const [todayView, setTodayView] = useState<TodayView | null>(null)
  const [explain, setExplain] = useState<ExplainKind | null>(null)
  const [closingDay, setClosingDay] = useState<number | null>(null)
  const [picking, setPicking] = useState(false)
  const [receiving, setReceiving] = useState<Customer | null>(null)
  // تنظیمات همین دستگاه: آخرین روز بسته‌شده و «بعداً»ی کارت صبح
  const prefs = useLiveQuery(async () => ({
    dayClosed: Number((await db.settings.get('dayClosed'))?.value ?? 0),
    morningSkip: Number((await db.settings.get('homeMorningSkip'))?.value ?? 0)
  }), [])
  const today = records?.dayStart === dayStart ? records : undefined
  const { readyTradeUuids } = directReview
  const { readyReceiptUuids } = receiptReview
  const todaySales = confirmedSales(today?.sales ?? [], readyTradeUuids, readyReceiptUuids)
  const { total: todayTotal, cash: todayCash } = summarizeSales(todaySales)
  const todaySummary = !isStaff && today && variants
    ? profitSummary({ ...today, variants, readyTradeUuids, readyReceiptUuids }) : undefined
  const lowStock = reorderProducts(products ?? [], variants ?? [])
  // «بستن روز»: شب‌ها امروز؛ صبح‌ها اگر دیروز فروش داشت و بسته نشد، دیروز
  const hour = new Date().getHours()
  const closeDay = isStaff || !prefs ? null
    : hour >= 18 && prefs.dayClosed < dayStart ? dayStart
      : hour < 12 && prefs.dayClosed < yesterday && today?.yesterdaySold ? yesterday : null
  const canAct = !accessFlags.readOnly
  const evening = canAct && closeDay === dayStart
  const morning = canAct && !isStaff && !evening && hour < 12 && countedToday === 0 && Boolean(prefs) && (prefs?.morningSkip ?? 0) < dayStart && worth !== undefined
  const yesterdayPending = closeDay !== null && closeDay !== dayStart
  const actionFor = (key: string) => () => {
    if (key === 'receive') setPicking(true)
    else if (key === 'expense') goTo('expenses-new')
    else if (key === 'purchase') goTo('purchases-new')
    else goTo('cash-count')
  }

  return (
    <div className="p-4">
      <header className="mb-4 flex items-center justify-between gap-3">
        <h1 className="sr-only">خانه</h1>
        <p className="text-[0.9375rem] font-bold text-slate-600">{fmtDayLabel(Date.now())}</p>
        <SyncChip />
      </header>
      {!isStaff && !accessFlags.readOnly && <FirstDayGuide goTo={goTo} />}
      <DirectTradeWarning review={directReview} />
      <CustomerGoodsReceiptWarning review={receiptReview} />

      {(morning || evening) && (
        <TimePrompt
          kind={morning ? 'morning' : 'evening'}
          cash={worth?.cash ?? 0}
          noSalesYet={todaySales.length === 0}
          yesterdayPending={yesterdayPending}
          onCount={() => goTo('cash-count')}
          onSkip={() => void db.settings.put({ key: 'homeMorningSkip', value: dayStart })}
          onCloseDay={() => { if (closeDay !== null) setClosingDay(closeDay) }}
          onOpenSales={() => setTodayView('net')}
          onYesterday={() => { if (closeDay !== null) setClosingDay(closeDay) }}
        />
      )}

      <HomeHero isStaff={isStaff} todayTotal={todayTotal} todayCount={todaySales.length}
        todayCash={todayCash} summary={todaySummary} onOpen={setTodayView} />
      {yesterdayPending && canAct && !morning && <button type="button" onClick={() => setClosingDay(closeDay)}
        className="mb-2 min-h-11 text-sm font-bold text-[var(--action)]">خلاصهٔ دیروز را ببینید ‹</button>}

      {canAct && (
        <div role="group" aria-label="کارهای سریع" className="mb-4 grid grid-cols-4 gap-2">
          {ACTIONS.map((a) => (
            <button key={a.key} type="button" aria-label={a.aria} onClick={actionFor(a.key)} className="flex min-h-[94px] flex-col items-center justify-center gap-2 rounded-[20px] border border-slate-200 bg-white px-1 py-2 text-[0.8125rem] font-extrabold text-slate-800">
              <span className={`flex h-[46px] w-[46px] items-center justify-center rounded-2xl ${a.tint}`}><Icon name={a.icon} /></span>
              {a.label}
            </button>
          ))}
        </div>
      )}

      <MoneyMap worth={worth} isStaff={isStaff} onOpen={setExplain} />

      {!isStaff && <div role="group" aria-label="بخش‌های حساب" className="surface mb-4 grid grid-cols-2 gap-1 p-2">
        {([
          ['reports', 'راپورها', 'chart'], ['partners', 'شراکت', 'users'],
          ['contracts', 'کرایه', 'stock'], ['expenses', 'مصارف', 'receipt']
        ] as const).map(([key, label, icon]) => (
          <button key={key} type="button" onClick={() => goTo(key)}
            className="flex min-h-12 items-center gap-2 rounded-xl px-2 font-bold text-[var(--action)]">
            <Icon name={icon} />{label}<Icon name="chevron" className="mr-auto" width={16} />
          </button>
        ))}
      </div>}
      {canAct && !isStaff && pendingExpenseCount > 0 && <button type="button" onClick={() => goTo('expenses')}
        className="mb-3 min-h-11 text-sm font-bold text-[var(--action)]">ثبت مصرف {fmtNum(pendingExpenseCount)} روز ‹</button>}
      {canAct && !isStaff && <FinancialHealth customers={customers} goTo={goTo} />}
      {canAct && !isStaff && <BackupNudgeCard />}

      {today !== undefined && variants !== undefined && todaySales.length === 0 && variants.length === 0 && (
        <div className="surface mb-4 p-4 text-sm text-slate-600">
          <p className="mb-2 font-bold text-slate-800">برای شروع فروشگاه:</p>
          <p>۱. اجناس و قیمت‌ها را در گدام ثبت کنید.</p>
          <p>۲. موجودی صندوق را در مصارف و صندوق تصفیه کنید.</p>
          <p>۳. حساب‌های قبلی مشتریان و تأمین‌کنندگان را ثبت کنید.</p>
        </div>
      )}

      <RecentSales sales={todaySales} goTo={goTo} />

      {lowStock.length > 0 && (
        <button type="button" onClick={() => goTo('inventory')} className="mb-4 flex min-h-[68px] w-full items-center gap-3 rounded-[20px] border border-slate-200 bg-white px-3.5 py-3 text-right">
          <span className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700"><Icon name="stock" /></span>
          <span className="flex flex-1 flex-col">
            <span className="text-[0.9375rem] font-bold text-slate-800">{fmtNum(lowStock.length)} جنس برای خرید مجدد</span>
            <span className="text-[0.8125rem] text-slate-500">موجودی آن‌ها به حد تعیین‌شده رسیده است.</span>
          </span>
          <Icon name="chevron" className="text-slate-400" />
        </button>
      )}

      {picking && <ReceivePicker onClose={() => setPicking(false)} onPick={(c) => { setPicking(false); setReceiving(c) }} />}
      {receiving && <CustomerDetail customer={receiving} startPay onClose={() => setReceiving(null)} />}
      {todayView && <TodaySalesModal view={todayView} sales={todaySales} goTo={goTo}
        onClose={() => setTodayView(null)} summary={todaySummary} />}
      {closingDay !== null && <DailyCloseModal day={closingDay} readyTradeUuids={directReview.readyTradeUuids} readyReceiptUuids={receiptReview.readyReceiptUuids}
        onClose={() => setClosingDay(null)}
        onClosed={() => { void db.settings.put({ key: 'dayClosed', value: Math.max(prefs?.dayClosed ?? 0, closingDay) }); setClosingDay(null) }} />}
      {explain && <ExplainModal kind={explain} isStaff={isStaff} goTo={goTo} onClose={() => setExplain(null)} />}
    </div>
  )
}
