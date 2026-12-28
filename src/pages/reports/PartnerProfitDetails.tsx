import { useLiveQuery } from 'dexie-react-hooks'
import type { Supplier } from '../../db'
import { fmtClock, fmtDateShort, fmtMoney, fmtShare, fmtNum } from '../../lib/format'
import { readDailyShares, type partnerTradingSummaries } from '../../lib/partnershipProfit'

export function DailyShares({ partners, day, openFrom }: { partners: Supplier[]; day: number; openFrom: number }) {
  const shares = useLiveQuery(() => readDailyShares(partners, day, openFrom), [partners, day, openFrom])
  const partialFrom = openFrom > day ? openFrom : undefined
  if (!shares?.length) return null
  return (
    <section aria-label="سهم شرکا از حساب امروز" className="surface mb-4 p-3 text-sm">
      <h3 className="mb-1 font-bold">سهم شرکا از حساب امروز</h3>
      {partialFrom !== undefined && <p className="mb-1 text-xs">فقط از شروع دورهٔ باز در ساعت {fmtClock(partialFrom)} حساب شده است.</p>}
      {shares.map(({ name, rate, amount }, index) => <p key={index} className="flex flex-wrap justify-between gap-x-2 py-1">
        <span>{name}{rate !== undefined && ' · ' + fmtShare(rate)}</span>
        <strong className={amount < 0 ? 'text-[var(--danger)]' : 'text-[var(--success)]'}>
          {fmtMoney(Math.abs(amount))}{amount < 0 ? ' زیان' : amount > 0 ? ' مفاد' : ''}
        </strong>
      </p>)}
    </section>
  )
}

type TradingSummary = Awaited<ReturnType<typeof partnerTradingSummaries>>[number]

export function PartnerProfitDetails({ row }: { row: TradingSummary }) {
  const { partner, start, summary, share, days, rentShare, otherExpenseShare } = row
  if (!summary || start === undefined || share === undefined) {
    return <p className="mt-1 text-sm">تاریخ شروع سهم ثبت نشده است.</p>
  }
  return <details className="mt-2 text-sm text-slate-700">
    <summary className="cursor-pointer py-2 font-bold">
      {share < 0 ? 'سهم شریک از زیان' : 'سهم شریک از مفاد'} {fmtMoney(Math.abs(share))} · {fmtNum(days)} روز
    </summary>
    {!!partner.shareHistory?.length && <p>فیصدی فعلی از {fmtDateShort(partner.shareHistory[partner.shareHistory.length - 1].from)} است.</p>}
    <p>{partner.profitShareStart === undefined ? 'از آغاز سال شراکت، ' : 'از '}{fmtDateShort(start)} تا امروز</p>
    <dl className="my-2 space-y-1.5">
      <ProfitRow label="مفاد فروش پس از برگشتی‌ها" value={summary.grossProfit} />
      <ProfitRow label="مصارف تجارت" value={summary.businessExpenses} />
      <ProfitRow label={summary.netProfit < 0 ? 'زیان خالص دوره' : 'مفاد خالص دوره'} value={Math.abs(summary.netProfit)} />
    </dl>
    {rentShare > 0 && <p>سهم کرایهٔ قراردادها {fmtMoney(rentShare)}</p>}
    <p>سهم سایر مصارف {fmtMoney(otherExpenseShare)}</p>
    <p className="text-xs">این مصارف قبلاً از مفاد کم شده‌اند. سهم هر دوره با فیصدی همان دوره حساب شده است.</p>
  </details>
}

function ProfitRow({ label, value }: { label: string; value: number }) {
  return <div className="flex flex-wrap justify-between gap-x-2">
    <dt>{label}</dt><dd>{fmtMoney(value)}</dd>
  </div>
}
