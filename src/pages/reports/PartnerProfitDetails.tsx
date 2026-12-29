import { useState } from 'react'
import PartnerStatement from './PartnerStatement'
import { useLiveQuery } from 'dexie-react-hooks'
import { fmtClock, fmtDate, fmtDateShort, fmtMoney, fmtShare } from '../../lib/format'
import { partnerPeriodDetails, type PartnershipOverview as Overview } from '../../lib/partnershipProfit'

type TradingSummary = Overview['rows'][number]

function Amount({ label, value, strong = false, signed = false }: {
  label: string; value: number; strong?: boolean; signed?: boolean
}) {
  const color = signed && value !== 0 ? (value < 0 ? 'text-[var(--danger)]' : 'text-[var(--success)]') : ''
  return <div className={'flex flex-wrap items-baseline justify-between gap-x-2 py-1.5 ' +
    (strong ? 'mt-1 border-t border-[var(--border-subtle)] pt-2 font-bold' : '')}>
    <dt>{label}</dt>
    <dd className={'whitespace-nowrap font-bold tabular-nums ' + color}>{fmtMoney(value)}</dd>
  </div>
}

export function PartnershipSummary({ overview, capital, draws, unnamed }: {
  overview: Overview; capital: number; draws: number; unnamed: number
}) {
  return <section aria-label="خلاصهٔ شراکت" className="partner-summary mb-4 rounded-[20px] p-4">
    <h2 className="text-lg font-extrabold">خلاصهٔ شراکت</h2>
    {overview.from && <p className="mb-2 text-sm text-[#d9efdf]">از {fmtDateShort(overview.from)} تا امروز</p>}
    <dl className="text-sm">
      <Amount label="مجموع سرمایه" value={capital} />
      {overview.netProfit !== undefined && <Amount label={overview.netProfit < 0 ? 'زیان خالص تجارت' : 'مفاد خالص تجارت'}
        value={overview.netProfit} signed />}
      <Amount label="مجموع برداشت‌ها" value={draws} />
    </dl>
    {overview.from === undefined && <p className="text-sm">برای حساب مفاد، تاریخ شروع سال شراکت را تعیین کنید.</p>}
    {unnamed !== 0 && <p className="mt-1 text-xs">از این جمله {fmtMoney(unnamed)} برداشت بی‌نام مالک است.</p>}
    {overview.remaining !== 0 && <p className="mt-1 text-xs">باقی سهم مالک {fmtMoney(overview.remaining)}</p>}
  </section>
}

export function PartnerBalance({ row, draws }: { row: TradingSummary; draws: number }) {
  const { partner, start, rate, share } = row
  const capital = partner.capital ?? 0
  const balance = share === undefined ? undefined : share - draws
  return <>
    <h3 className="flex flex-wrap items-baseline justify-between gap-1 font-extrabold">
      <span className="break-words">{partner.name}</span>
      <span className="flex items-center gap-2 rounded-full bg-[var(--action-tint)] px-3 py-1 text-sm text-[var(--action)]">
        {rate >= 0 && rate <= 100 && <span aria-hidden="true" className="share-ring"
          style={{ background: `conic-gradient(currentColor ${rate}%, var(--surface) 0)` }} />}
        {fmtShare(rate)} سهم
      </span>
    </h3>
    <p className="mt-1 text-xs text-[var(--text-secondary)]">
      {start ? <>از {fmtDateShort(start)} تا امروز</> : 'تاریخ شروع سهم ثبت نشده است.'}
    </p>
    <dl className="mt-2 text-sm">
      <Amount label="سرمایهٔ شریک" value={capital} />
      {share !== undefined && <Amount label={share < 0 ? 'سهم زیان خالص' : 'سهم مفاد خالص'} value={share} signed />}
      <Amount label="برداشت و مصارف شخصی" value={-draws || 0} />
      {balance !== undefined && <>
        <Amount label={balance < 0 ? 'کسری پس از برداشت' : 'مفاد باقی‌مانده'} value={balance} signed />
        <Amount label={balance < 0 ? 'سرمایه پس از کسر' : 'سرمایه با مفاد باقی‌مانده'}
          value={capital + balance} strong signed />
      </>}
    </dl>
  </>
}

export function PartnerProfitDetails({ overview, index, today }: {
  overview: Overview; index: number; today: number
}) {
  const { partners } = overview
  const row = overview.rows[index]
  const [statement, setStatement] = useState(false)
  const { partner, start, summary, share, rentShare, otherExpenseShare } = row
  const periods = useLiveQuery(() => start ? partnerPeriodDetails(partners, index, today, start) : undefined,
    [partners, index, today, start])
  return <div className="text-sm">
    {start ? <>
      <button className="mb-3 min-h-11 w-full rounded-xl bg-[var(--action-tint)] font-bold text-[var(--action)]"
        onClick={() => setStatement(true)}>صورت‌حساب شریک</button>
      {statement && <PartnerStatement key={start} overview={overview} index={index} start={start}
        today={today} onClose={() => setStatement(false)} />}
    </> : <p>برای صورت‌حساب، تاریخ شروع سال شراکت را تعیین کنید.</p>}
    {summary && start && share !== undefined && <>
      {periods && <section aria-label="امروز و این ماه" className="mb-3 rounded-xl bg-slate-50 p-3">
        <h3 className="font-bold">امروز و این ماه</h3>
        {periods.todayFrom > today && <p className="text-xs">حساب امروز از ساعت {fmtClock(periods.todayFrom)}</p>}
        <dl>
          <Amount label="مفاد خالص امروز" value={periods.today.net} signed />
          <Amount label="سهم امروز شریک" value={periods.today.share} signed />
          <Amount label="مفاد خالص این ماه" value={periods.month.net} signed />
          <Amount label="سهم این ماه شریک" value={periods.month.share} signed />
        </dl>
        <p className="text-xs">حساب این ماه از {fmtDateShort(periods.monthFrom)} است. سهم امروز شامل همین مبلغ است.</p>
      </section>}
      <h3 className="font-bold">از {fmtDateShort(start)} تا امروز</h3>
      <dl>
        <Amount label="مفاد فروش پس از برگشتی‌ها" value={summary.grossProfit} />
        <Amount label="مصارف تجارت با کرایه" value={-summary.businessExpenses || 0} />
        <Amount label="مفاد خالص دوره" value={summary.netProfit} signed />
        <Amount label="سهم خالص شریک" value={share} strong signed />
      </dl>
      <p className="mt-2 rounded-xl bg-slate-50 p-3 leading-6">
        سهم شریک از کرایه {fmtMoney(rentShare)} و از سایر مصارف {fmtMoney(otherExpenseShare)} است.
        این مصارف قبلاً از مفاد کم شده‌اند.
      </p>
    </>}
    {row.rate !== partner.share && <p className="mt-2">فیصدی ثبت‌شده {fmtShare(partner.share ?? 0)} است.
      با در نظر گرفتن سهم شرکای تازه، سهم فعلی {fmtShare(row.rate)} است.</p>}
    {!!partner.shareHistory?.length && <section className="my-3">
      <h3 className="font-bold">تاریخچهٔ تغییر فیصدی</h3>
      <p>فیصدی فعلی از {fmtDateShort(partner.shareHistory[partner.shareHistory.length - 1].from)} است.
        سهم هر دوره با فیصدی همان دوره حساب شده است.</p>
      {partner.shareHistory.map((change, i) => (
        <p className="mt-1" key={i}>
          {fmtDateShort(change.from)}، از {fmtShare(change.previous)} به {fmtShare(change.share)}
          <span className="block text-xs text-slate-500">ثبت در {fmtDate(change.recordedAt)}</span>
        </p>
      ))}
      {partner.replacedShareChanges?.map((change, i) => (
        <p className="mt-2 border-t border-slate-200 pt-1" key={i}>
          {fmtDateShort(change.from)}، از {fmtShare(change.previous)} به {fmtShare(change.share)}
          <span className="block text-xs text-slate-500">ثبت در {fmtDate(change.recordedAt)} · در {fmtDate(change.replacedAt)} جایگزین شد و دیگر حساب نمی‌شود.</span>
        </p>
      ))}
    </section>}
  </div>
}
