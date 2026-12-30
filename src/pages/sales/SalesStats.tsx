import { AmountLink, saleLines } from '../../components/AmountDetails'
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db'
import { saleCashReceived, saleCustomerCredit, summarizeSales } from '../../lib/salesFigures'
import { fmtNum, fmtMoney } from '../../lib/format'
import { Card } from '../../components/ui'
import { STATS_PERIODS, periodBounds, periodLabel, type StatsPeriod } from '../../lib/period'
import {
  RetailWholesaleCard,
  ModelsCard,
  CustomersCard,
  MonthsCard,
  PeriodCompareCard
} from '../../components/AnalyticsCards'
import SoldListCard from '../../components/SoldListCard'
import SaleSpeedCard from './SaleSpeedCard'
import DirectTradeWarning, { useDirectTradeReview } from '../../components/DirectTradeWarning'
import { commercialSaleLines } from '../../lib/commercialLines'
import CustomerGoodsReceiptWarning, { useCustomerGoodsReceiptReview } from '../../components/CustomerGoodsReceiptWarning'

/** آمار فروش: مجموع دوره + پرفروش‌ترین اجناس + بهترین مشتریان */
export function SalesStats({ isStaff }: { isStaff?: boolean }) {
  const directReview = useDirectTradeReview()
  const receiptReview = useCustomerGoodsReceiptReview()
  const [period, setPeriod] = useState<StatsPeriod>('today')

  const { from, to } = periodBounds(period)

  const sales = useLiveQuery(() => db.sales.where('date').between(from, to, true, true).filter((s) => !s.deleted).toArray(), [from, to])
  const returns = useLiveQuery(
    () => db.returns.where('date').between(from, to, true, true).filter((r) => !r.deleted).toArray(),
    [from, to]
  )
  // دورهٔ گذشته با همان طول، برای مقایسه
  const prev = useLiveQuery(
    () => {
      const span = Math.min(to, Date.now()) - from
      return db.sales.where('date').between(from - span, from, true, false).filter((s) => !s.deleted).toArray()
    },
    [from, to]
  )

  const confirmedSales = sales?.filter(s => (!s.directTrade || directReview.readyTradeUuids.has(s.directTrade.uuid)) && (!s.goodsReceiptChild || receiptReview.readyReceiptUuids.has(s.goodsReceiptChild.receiptUuid)))
  const total = confirmedSales?.reduce((s, x) => s + x.total, 0) ?? 0
  const figures = summarizeSales(confirmedSales ?? [])
  const { cash, directTotal, pairs, credit } = figures

  const soldBy = new Map<string, { qty: number; revenue: number }>()
  confirmedSales?.forEach((s) =>
    commercialSaleLines(s).forEach((l) => {
      const key = `${l.productName} ${l.size} ${l.color}`.trim()
      const cur = soldBy.get(key) ?? { qty: 0, revenue: 0 }
      soldBy.set(key, { qty: cur.qty + l.qty, revenue: cur.revenue + l.qty * l.unitPrice })
    })
  )
  const topProducts = [...soldBy.entries()].sort((a, b) => b[1].qty - a[1].qty).slice(0, 8)

  const custBy = new Map<string, number>()
  confirmedSales?.forEach((s) => {
    if (s.customerName) custBy.set(s.customerName, (custBy.get(s.customerName) ?? 0) + s.total)
  })
  const topCustomers = [...custBy.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)

  return (
    <>
      <DirectTradeWarning review={directReview} />
      <CustomerGoodsReceiptWarning review={receiptReview} />
      <SaleSpeedCard />
      <div className="mb-3 flex gap-1 overflow-x-auto pb-1">
        {STATS_PERIODS.map((p) => (
          <button
            key={p.id}
            onClick={() => setPeriod(p.id)}
            className={`whitespace-nowrap rounded-full px-3 py-1 text-sm ${period === p.id ? 'bg-[var(--action)] text-white' : 'bg-white text-slate-600'}`}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="surface party-balance mb-3">
        <p className="text-sm text-slate-500">مجموع فروش {periodLabel(period)}</p>
        <p className="party-balance-amount inventory-money"><AmountLink title="مجموع فروش" value={total} lines={() => saleLines(confirmedSales ?? [])} /></p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
          <span>نقد فروش عادی: <AmountLink title="نقد فروش عادی" value={cash} lines={() => saleLines(confirmedSales ?? [], saleCashReceived)} /></span>
          {credit > 0 && <span>قرض فروش عادی: <AmountLink title="قرض فروش عادی" value={credit} lines={() => saleLines(confirmedSales ?? [], saleCustomerCredit)} /></span>}
          {directTotal > 0 && <span>فروش مستقیم: <AmountLink title="فروش مستقیم" value={directTotal} lines={() => saleLines((confirmedSales ?? []).filter(s => s.directTrade))} /></span>}
          <span>{fmtNum(confirmedSales?.length ?? 0)} فروش</span>
          <span>{fmtNum(pairs)} جوړه</span>
        </div>
      </div>

      <Card>
        <p className="mb-2 font-bold text-slate-700">🔥 پرفروش‌ترین اجناس</p>
        {topProducts.length === 0 && <p className="text-sm text-slate-400">فروشی در این دوره نیست.</p>}
        {topProducts.map(([name, d]) => (
          <div key={name} className="flex items-center justify-between border-b border-slate-100 py-1.5 text-sm last:border-0">
            <span className="text-slate-600">{name}</span>
            <span className="text-left">
              <span className="font-bold text-slate-800">{fmtNum(d.qty)} جوړه</span>
              <span className="block text-xs text-slate-400">{fmtMoney(d.revenue)}</span>
            </span>
          </div>
        ))}
      </Card>

      <SoldListCard sales={confirmedSales ?? []} returns={returns ?? []} showProfit={!isStaff} />

      {isStaff && (
      <Card>
        <p className="mb-2 font-bold text-slate-700">⭐ بهترین مشتریان</p>
        {topCustomers.length === 0 && <p className="text-sm text-slate-400">فروش با نام مشتری در این دوره ثبت نشده.</p>}
        {topCustomers.map(([name, t]) => (
          <div key={name} className="flex items-center justify-between border-b border-slate-100 py-1.5 text-sm last:border-0">
            <span className="text-slate-600">{name}</span>
            <span className="font-bold text-slate-800">{fmtMoney(t)}</span>
          </div>
        ))}
      </Card>
      )}

      {/* نمودارها — ارقام مفاد فقط برای مالک */}
      {!isStaff && (
        <>
          <PeriodCompareCard label="دورهٔ گذشته" now={confirmedSales ?? []} before={(prev ?? []).filter(s => (!s.directTrade || directReview.readyTradeUuids.has(s.directTrade.uuid)) && (!s.goodsReceiptChild || receiptReview.readyReceiptUuids.has(s.goodsReceiptChild.receiptUuid)))} returnsNow={returns ?? []} />
          <RetailWholesaleCard sales={confirmedSales ?? []} returns={returns ?? []} />
          <ModelsCard sales={confirmedSales ?? []} />
          <CustomersCard sales={confirmedSales ?? []} returns={returns ?? []} />
          <MonthsCard sales={confirmedSales ?? []} returns={returns ?? []} />
        </>
      )}
    </>
  )
}

export default SalesStats
