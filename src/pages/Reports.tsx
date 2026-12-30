import { expenseLines, profitLines, saleLines } from '../components/AmountDetails'
import { readInventorySales } from '../lib/inventorySales'
import InventorySalesReview from './inventory/InventorySalesReview'
import CollectionsReport from './customers/CollectionsReport'
import { expensesForPeriod } from '../lib/fixedExpenses'
import { useAccountingDay } from '../lib/useAccountingDay'
import { useState } from 'react'
import { productProfits, profitSummary } from '../lib/profit'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Variant, type Payment, type Purchase, type Sale } from '../db'
import { saleCashReceived, summarizeSales } from '../lib/salesFigures'
import { fmtNum, fmtMoney, startOfDay, startOfMonth, startOfYear, toDateInput, fromDateInput } from '../lib/format'
import { inputCls, Card, Skeleton } from '../components/ui'
import DirectTradeWarning, { useDirectTradeReview } from '../components/DirectTradeWarning'
import { commercialPurchaseLines, commercialSaleLines } from '../lib/commercialLines'
import { customerGoodsReceiptSettlements, ordinaryCustomerCollections, isCustomerCashReceipt, isCustomerGoodsReceipt } from '../lib/directTradeReports'
import CustomerGoodsReceiptWarning, { useCustomerGoodsReceiptReview } from '../components/CustomerGoodsReceiptWarning'
import Row from './reports/Row'
import ReportStory from './reports/ReportStory'
import type { SaleKind } from '../lib/reportFigures'
import MonthlyTarget from './reports/MonthlyTarget'
import PartnersCard from './reports/PartnersCard'
import {
  RetailWholesaleCard,
  ModelsCard,
  CustomersCard,
  MonthsCard,
  PeriodCompareCard
} from '../components/AnalyticsCards'

type Period = 'today' | 'week' | 'month' | 'year' | 'custom'

const PERIODS: { id: Period; label: string }[] = [
  { id: 'today', label: 'امروز' },
  { id: 'week', label: '۷ روز' },
  { id: 'month', label: 'این ماه' },
  { id: 'year', label: 'امسال' },
  { id: 'custom', label: 'دلخواه' }
]

export default function Reports({ onBack, initialPeriod = 'month' }: { onBack: () => void; initialPeriod?: 'month' | 'year' }) {
  const [period, setPeriod] = useState<Period>(initialPeriod)
  const [showDetails, setShowDetails] = useState(false)
  const [kind, setKind] = useState<SaleKind>('all')
  const [fromStr, setFromStr] = useState(toDateInput(startOfMonth()))
  const [toStr, setToStr] = useState(toDateInput(Date.now()))

  // from/to باید بین رندرها ثابت باشند تا liveQuery درست کار کند
  let from: number
  let to = Number.MAX_SAFE_INTEGER
  switch (period) {
    case 'today':
      from = startOfDay()
      break
    case 'week':
      from = startOfDay() - 6 * 86400000
      break
    case 'month':
      from = startOfMonth()
      break
    case 'year':
      from = startOfYear()
      break
    case 'custom':
      from = fromDateInput(fromStr) - 12 * 3600000
      to = fromDateInput(toStr) + 12 * 3600000 - 1
      break
  }
  const today = useAccountingDay()
  const now = Date.now()
  const directReview = useDirectTradeReview()
  const receiptReview = useCustomerGoodsReceiptReview()

  const sales = useLiveQuery(() => db.sales.where('date').between(from, to, true, true).filter((s) => !s.deleted).toArray(), [from, to])
  const purchases = useLiveQuery(() => db.purchases.where('date').between(from, to, true, true).filter((p) => !p.deleted).toArray(), [from, to])
  const expenses = useLiveQuery(() => expensesForPeriod(from, to + 1).then(rows => rows.filter(e => !e.shopClosed)), [from, to, today])
  const payments = useLiveQuery(() => db.payments.where('date').between(from, to, true, true).filter((p) => !p.deleted).toArray(), [from, to])
  const returns = useLiveQuery(() => db.returns.where('date').between(from, to, true, true).filter((r) => !r.deleted).toArray(), [from, to])
  const variants = useLiveQuery(() => db.variants.filter((v) => !v.deleted).toArray(), [])
  const stockSales = useLiveQuery(() => readInventorySales(today).catch(() => null), [today])
  const slowest = stockSales?.slow.find(row => row.days! >= 60)
  const allSales = useLiveQuery(() => db.sales.filter((s) => !s.deleted).toArray(), [])
  // دورهٔ قبلی با همان طول — برای کارت مقایسه
  const prevSales = useLiveQuery(() => {
    const span = Math.min(to, Date.now()) - from
    return db.sales.where('date').between(from - span, from, true, false).filter((s) => !s.deleted).toArray()
  }, [from, to])
  const prevSpan = Math.max(1, Math.min(to, now) - from)
  const prevReturns = useLiveQuery(() => db.returns.where('date').between(from - prevSpan, from, true, false).filter((r) => !r.deleted).toArray(), [from, prevSpan])
  const prevExpenses = useLiveQuery(() => expensesForPeriod(from - prevSpan, from).then(rows => rows.filter(e => !e.shopClosed)), [from, prevSpan])

  const variantMap = new Map<number, Variant>()
  variants?.forEach((v) => variantMap.set(v.id!, v))

  const confirmedSales = sales?.filter(s => (!s.directTrade || directReview.readyTradeUuids.has(s.directTrade.uuid)) && (!s.goodsReceiptChild || receiptReview.readyReceiptUuids.has(s.goodsReceiptChild.receiptUuid)))
  const confirmedPurchases = purchases?.filter(p => !p.directTrade || directReview.readyTradeUuids.has(p.directTrade.uuid))
  const salesTotal = confirmedSales?.reduce((s, x) => s + x.total, 0) ?? 0
  const salesCash = summarizeSales(confirmedSales ?? []).cash
  const directReceipts = payments?.filter(p => p.directPayment?.route === 'customerCash').reduce((s, p) => s + p.amount, 0) ?? 0
  const directToSupplier = payments?.filter(p => p.directPayment?.route === 'customerToSupplier').reduce((s, p) => s + p.amount, 0) ?? 0
  const pairsSold = summarizeSales(confirmedSales ?? []).pairs
  // قیمت خرید ثبت‌شده در خود فاکتور — مفاد گذشته با تغییر قیمت عوض نمی‌شود
  const costOf = (l: { variantId?: number; unitCost?: number }) => l.unitCost ?? (l.variantId === undefined ? 0 : variantMap.get(l.variantId)?.purchasePrice) ?? 0
  // مفاد و مصرف از همان تابعی که کارت خانه می‌خواند (lib/profit.ts)
  const profit = profitSummary({ sales: sales ?? [], returns: returns ?? [], expenses: expenses ?? [], variants: variants ?? [],
    readyTradeUuids: directReview.readyTradeUuids, readyReceiptUuids: receiptReview.readyReceiptUuids })
  const { grossProfit } = profit
  // زیان فروش زیر قیمت: خطوطی که قیمت فروش‌شان از قیمت خرید کمتر بوده
  const lossOf = (sale: Sale) => commercialSaleLines(sale).reduce(
    (sum, l) => sum + Math.max(0, (costOf(l) - l.unitPrice) * l.qty), 0)
  const belowCostLoss = confirmedSales?.reduce((sum, sale) => sum + lossOf(sale), 0) ?? 0
  const paymentLines = (match: (p: Payment) => boolean) => (payments ?? []).filter(match)
    .map(p => ({ label: p.partyName, date: p.date, amount: p.amount, note: p.note }))
  const purchaseLines = (rows: Purchase[]) => rows.map(p => ({ label: p.supplierName, amount: p.total, date: p.date }))
  const purchasesTotal = confirmedPurchases?.reduce((s, x) => s + x.total, 0) ?? 0
  const { businessExpenses } = profit
  const otherSpending = expenses?.filter((e) => e.type !== 'business').reduce((s, e) => s + e.amount, 0) ?? 0
  const { netProfit } = profit
  const collected = ordinaryCustomerCollections(payments ?? [])
  const goodsSettled = customerGoodsReceiptSettlements(payments ?? [], receiptReview.readyReceiptUuids)
  const returnsTotal = returns?.filter((r) => r.kind === 'customer').reduce((s, r) => s + r.amount, 0) ?? 0

  // مصارف به تفکیک کتگوری
  const byCat = new Map<string, number>()
  expenses?.filter((e) => e.type === 'business').forEach((e) => byCat.set(e.categoryName, (byCat.get(e.categoryName) ?? 0) + e.amount))
  const catRows = [...byCat.entries()].sort((a, b) => b[1] - a[1])

  // پرفروش‌ترین‌ها در دوره
  const soldBy = new Map<string, { qty: number; revenue: number; profit: number }>()
  confirmedSales?.forEach((s) =>
    commercialSaleLines(s).forEach((l) => {
      const key = `${l.productName} ${l.size} ${l.color}`.trim()
      const cur = soldBy.get(key) ?? { qty: 0, revenue: 0, profit: 0 }
      soldBy.set(key, {
        qty: cur.qty + l.qty,
        revenue: cur.revenue + l.qty * l.unitPrice,
        profit: cur.profit + (l.unitPrice - costOf(l)) * l.qty
      })
    })
  )
  const topProducts = [...soldBy.entries()].sort((a, b) => b[1].qty - a[1].qty).slice(0, 8)
  const topProfitProduct = [...soldBy.entries()].sort((a, b) => b[1].profit - a[1].profit)[0]
  const productInput = { sales: (sales ?? []).filter((s) => kind === 'all' || s.saleType === kind), variants: variants ?? [],
    readyTradeUuids: directReview.readyTradeUuids, readyReceiptUuids: receiptReview.readyReceiptUuids }
  const productRows = productProfits(productInput)
  const productLines = (row: typeof productRows[number]) => [
    { label: 'فروش پس از تخفیف', amount: row.revenue },
    { label: 'قیمت خرید اجناس فروخته‌شده', amount: row.profit - row.revenue }
  ]

  // خرید از هر تأمین‌کننده در دوره
  const bySupplier = new Map<string, { total: number; pairs: number; count: number }>()
  confirmedPurchases?.forEach((p) => {
    const cur = bySupplier.get(p.supplierName) ?? { total: 0, pairs: 0, count: 0 }
    bySupplier.set(p.supplierName, {
      total: cur.total + p.total,
      pairs: cur.pairs + commercialPurchaseLines(p).reduce((a, l) => a + l.qty, 0),
      count: cur.count + 1
    })
  })
  const supplierRows = [...bySupplier.entries()].sort((a, b) => b[1].total - a[1].total)

  // پرفروش‌ترین سایزها
  const bySize = new Map<string, number>()
  confirmedSales?.forEach((s) => commercialSaleLines(s).forEach((l) => bySize.set(l.size, (bySize.get(l.size) ?? 0) + l.qty)))
  const sizeRows = [...bySize.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)

  return (
    <div className="p-4">
      <div className="page-heading">
        <div><h1>راپورها</h1><p>نتیجه‌های مهم تجارت در یک نگاه</p></div>
        <button onClick={onBack} className="customers-back" aria-label="برگشت">برگشت</button>
      </div>
      <DirectTradeWarning review={directReview} />
      <CustomerGoodsReceiptWarning review={receiptReview} />

      <div className="segmented mb-2" role="group" aria-label="دورهٔ راپور">
        {PERIODS.filter((item) => item.id !== 'custom').map((item) => (
          <button
            key={item.id}
            onClick={() => setPeriod(item.id)}
            aria-pressed={period === item.id}
          >
            {item.label}
          </button>
        ))}
      </div>
      <button onClick={() => setPeriod('custom')} aria-pressed={period === 'custom'} className={`mb-3 text-sm font-bold ${period === 'custom' ? 'text-[var(--action)]' : 'text-slate-500'}`}>
        انتخاب تاریخ دلخواه
      </button>
      {period === 'custom' && (
        <div className="mb-3 grid grid-cols-2 gap-2 rounded-xl bg-white p-3 shadow-sm">
          <label className="text-sm text-slate-600">از<input type="date" className={inputCls} value={fromStr} onChange={(e) => setFromStr(e.target.value)} /></label>
          <label className="text-sm text-slate-600">تا<input type="date" className={inputCls} value={toStr} onChange={(e) => setToStr(e.target.value)} /></label>
        </div>
      )}

      {period === 'month' && sales && returns && expenses && variants && <MonthlyTarget
        current={profit} from={from} today={today} variants={variants}
        readyTradeUuids={directReview.readyTradeUuids} readyReceiptUuids={receiptReview.readyReceiptUuids} />}

      {sales && returns && expenses && variants && allSales && prevSales && prevReturns && prevExpenses
        ? <ReportStory
            data={{ sales, returns, expenses, prevSales, prevReturns, prevExpenses, salesForLookup: allSales, variants,
              readyTradeUuids: directReview.readyTradeUuids, readyReceiptUuids: receiptReview.readyReceiptUuids }}
            from={from} to={to} periodKey={`${period}-${from}-${to}`}
            periodTitle={PERIODS.find((item) => item.id === period)?.label ?? ''}
            prevName={period === 'today' ? 'دیروز' : 'دورهٔ قبل با همین طول'}
            onKindChange={setKind}
          />
        : <Skeleton rows={5} label="در حال آماده کردن راپور…" />}

      <CollectionsReport />
      <div className="mb-2 flex items-center justify-between">
        <p className="font-bold text-slate-800">مهم‌ترین نتیجه‌ها</p>
      </div>
      <div className="mb-3 rounded-2xl bg-white px-3 shadow-sm">
        {topProducts[0] && <ResultRow label="پرفروش‌ترین جنس" name={topProducts[0][0]} value={`${fmtNum(topProducts[0][1].qty)} جوړه`} />}
        {topProfitProduct && <ResultRow label="بیشترین مفاد فروش" name={topProfitProduct[0]} value={fmtMoney(topProfitProduct[1].profit)} />}
        {belowCostLoss > 0 && <ResultRow label="فروش زیر قیمت" name="نیاز به بررسی" value={fmtMoney(belowCostLoss)} danger />}
        {slowest && <ResultRow label="جنس کم‌حرکت در گدام" name={`${slowest.name} ${slowest.variant.size} ${slowest.variant.color}`} value={`${fmtNum(slowest.variant.stockQty)} جوره`} />}
        {!topProducts[0] && !slowest && <p className="py-5 text-center text-sm text-slate-400">برای این دوره هنوز نتیجه‌ای نیست.</p>}
      </div>

      {productRows.length > 0 && <section aria-label="مفاد هر جنس" className="surface mb-4 p-4">
        <p className="mb-1 font-bold text-slate-800">مفاد هر جنس{kind === 'all' ? '' : ` · ${kind === 'retail' ? 'پرچون' : 'عمده'}`}</p>
        <p className="mb-3 text-xs text-slate-500">کدام جنس بیشتر پول می‌آورد و کدام کمتر (پس از تخفیف).</p>
        {productRows.slice(0, 5).map(row => <Row key={row.name} label={row.name} value={row.profit} lines={() => productLines(row)} sub={`${fmtNum(row.qty)} جوړه · مفاد ${fmtNum(row.margin)}٪`} teal={row.profit > 0} red={row.profit < 0} />)}
        {productRows.length > 5 && <>
          <p className="mb-1 mt-3 text-xs font-bold text-slate-500">کم‌مفادترین</p>
          {productRows.slice(Math.max(5, productRows.length - 3)).map(row => <Row key={row.name} label={row.name} value={row.profit} lines={() => productLines(row)} sub={`${fmtNum(row.qty)} جوړه · مفاد ${fmtNum(row.margin)}٪`} red={row.profit < 0} />)}
        </>}
        {productRows.some(row => row.profit < 0) && <p className="mt-2 text-xs font-bold text-red-700">جنس سرخ زیر قیمت خرید فروخته شده است.</p>}
      </section>}

      <button onClick={() => setShowDetails((value) => !value)} className="mb-3 flex w-full items-center justify-between rounded-xl bg-slate-100 px-3 py-2.5 text-sm font-bold text-slate-600">
        <span>جزئیات و تحلیل کامل</span>
        <span>{showDetails ? 'بستن' : 'بازکردن'}</span>
      </button>

      {showDetails && (
        <>
          <Card>
            <p className="mb-2 font-bold text-slate-700">خلاصهٔ مالی کامل</p>
            <Row label="فروش" value={salesTotal} lines={() => saleLines(confirmedSales ?? [])} sub={`${fmtNum(confirmedSales?.length ?? 0)} فروش · ${fmtNum(pairsSold)} جوړه`} />
            <Row label="نقد دریافتی از فروش" value={salesCash} lines={() => saleLines(confirmedSales ?? [], saleCashReceived)} />
            <Row label="وصول قرض مشتریان" value={collected} lines={() => paymentLines(isCustomerCashReceipt)} />
            <Row label="تصفیهٔ طلب با جنس (غیرنقدی)" value={goodsSettled} lines={() => paymentLines(p => isCustomerGoodsReceipt(p, receiptReview.readyReceiptUuids))} />
            <Row label="رسید نقدی معاملهٔ مستقیم" value={directReceipts} lines={() => paymentLines(p => p.directPayment?.route === 'customerCash')} />
            <Row label="پرداخت مستقیم مشتری به فروشنده — بدون صندوق" value={directToSupplier} lines={() => paymentLines(p => p.directPayment?.route === 'customerToSupplier')} />
            <Row label="خرید جنس" value={purchasesTotal} lines={() => purchaseLines(confirmedPurchases ?? [])} red />
            <Row label="مصارف تجارت" value={businessExpenses} lines={() => expenseLines((expenses ?? []).filter(e => e.type === 'business' && !e.contractTransfer))} red />
            <Row label="مرجوعی مشتریان" value={returnsTotal} lines={() => (returns ?? []).filter(r => r.kind === 'customer').map(r => ({ label: r.partyName, amount: r.amount, date: r.date }))} red />
            {belowCostLoss > 0 && <Row label="زیان فروش زیر قیمت" value={belowCostLoss} lines={() => saleLines(confirmedSales ?? [], lossOf)} red />}
            <Row label="مفاد ناخالص" value={grossProfit} lines={() => profitLines(profit, false)} bold />
            <Row label="مفاد خالص" value={netProfit} lines={() => profitLines(profit, true)} bold teal={netProfit >= 0} red={netProfit < 0} />
            {otherSpending > 0 && <Row label="خانه/شخصی/برداشت (خارج از مفاد)" value={otherSpending} lines={() => expenseLines((expenses ?? []).filter(e => e.type !== 'business'))} />}
          </Card>

          <PartnersCard />
          {catRows.length > 0 && <Card><p className="mb-2 font-bold text-slate-700">مصارف به تفکیک کتگوری</p>{catRows.map(([name, amount]) => <Row key={name} label={name} value={amount} lines={() => expenseLines((expenses ?? []).filter(e => e.type === 'business' && e.categoryName === name))} />)}</Card>}
          <PeriodCompareCard label="دورهٔ قبلی" now={confirmedSales ?? []} before={(prevSales ?? []).filter(s => (!s.directTrade || directReview.readyTradeUuids.has(s.directTrade.uuid)) && (!s.goodsReceiptChild || receiptReview.readyReceiptUuids.has(s.goodsReceiptChild.receiptUuid)))} returnsNow={returns ?? []} />
          <RetailWholesaleCard sales={confirmedSales ?? []} returns={returns ?? []} />
          <ModelsCard sales={confirmedSales ?? []} />
          <CustomersCard sales={confirmedSales ?? []} returns={returns ?? []} />
          <MonthsCard sales={confirmedSales ?? []} returns={returns ?? []} />

          <Card>
            <p className="mb-2 font-bold text-slate-700">خرید از تأمین‌کنندگان در دوره</p>
            {supplierRows.length === 0 && <p className="text-sm text-slate-400">خریدی در این دوره نیست.</p>}
            {supplierRows.map(([name, data]) => <Row key={name} label={name} value={data.total} lines={() => purchaseLines((confirmedPurchases ?? []).filter(p => p.supplierName === name))} sub={`${fmtNum(data.count)} خرید · ${fmtNum(data.pairs)} جوړه`} />)}
          </Card>

          {sizeRows.length > 0 && <Card><p className="mb-2 font-bold text-slate-700">پرفروش‌ترین سایزها</p>{sizeRows.map(([size, qty]) => <Row key={size} label={`سایز ${size}`} value={`${fmtNum(qty)} جوړه`} />)}</Card>}
          <Card><p className="mb-2 font-bold text-slate-700">پرفروش‌ترین اجناس دوره</p>{topProducts.length === 0 && <p className="text-sm text-slate-400">فروشی در این دوره نیست.</p>}{topProducts.map(([name, data]) => <Row key={name} label={name} value={`${fmtNum(data.qty)} جوړه`} sub={fmtMoney(data.revenue)} />)}</Card>
          <InventorySalesReview inReports preview={stockSales} />
        </>
      )}
    </div>
  )
}

function ResultRow({ label, name, value, danger = false }: { label: string; name: string; value: string; danger?: boolean }) {
  return (
    <div className="flex items-center justify-between border-b border-slate-100 py-3 last:border-0">
      <span className="min-w-0">
        <span className="block text-xs text-slate-500">{label}</span>
        <span className="block truncate text-sm font-bold text-slate-800">{name}</span>
      </span>
      <span className={`shrink-0 text-sm font-bold ${danger ? 'text-red-600' : 'text-teal-700'}`}>{value}</span>
    </div>
  )
}
