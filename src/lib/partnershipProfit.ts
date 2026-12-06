import { db, type Supplier } from '../db'
import { loadCustomerGoodsReceipt } from './customerGoodsReceiptState'
import { loadDirectTrade } from './directTradeState'
import { startOfDay } from './format'
import { allocate, afn } from './ops'
import { profitSummary } from './profit'

async function readTradingRecords(from: number, until: number) {
  const [sales, returns, expenses, variants] = await Promise.all([
    db.sales.where('date').between(from, until, true, false).filter(s => !s.deleted).toArray(),
    db.returns.where('date').between(from, until, true, false).toArray(),
    db.expenses.where('date').between(from, until, true, false).toArray(),
    db.variants.filter(v => !v.deleted).toArray()
  ])
  const tradeIds = new Set(sales.flatMap(s => s.directTrade ? [s.directTrade.uuid] : []))
  const receiptIds = new Set(sales.flatMap(s => s.goodsReceiptChild ? [s.goodsReceiptChild.receiptUuid] : []))
  const [trades, receipts] = await Promise.all([
    Promise.all([...tradeIds].map(async uuid => [uuid, (await loadDirectTrade(uuid)).status] as const)),
    Promise.all([...receiptIds].map(async uuid => [uuid, (await loadCustomerGoodsReceipt(uuid)).status] as const))
  ])
  return {
    sales, returns, expenses, variants,
    readyTradeUuids: new Set(trades.filter(([, status]) => status === 'ready').map(([uuid]) => uuid)),
    readyReceiptUuids: new Set(receipts.filter(([, status]) => status === 'ready').map(([uuid]) => uuid))
  }
}

export function datedShare(netProfit: number, share: number): number {
  return Math.sign(netProfit) * afn(Math.abs(netProfit) * share / 100)
}

export async function previewPartnershipProfit(date: number, now = Date.now()) {
  const [year, closed] = await Promise.all([db.settings.get('partnershipStart'), db.settings.get('partnershipClosedThrough')])
  const earliest = Math.max(Number(year?.value ?? 0), Number(closed?.value ?? 0))
  if (!Number.isFinite(date) || date <= 0 || date > startOfDay(now) || date < startOfDay(earliest)) return null
  const from = Math.max(date, earliest)
  const until = Math.max(from, now + 1)
  return profitSummary(await readTradingRecords(from, until))
}

/**
 * سهم تاریخ‌دار فقط از مفاد خالص اسناد دورهٔ خودش است. فیصدی‌های قبلی تا جایی
 * که در ۱۰۰٪ جا می‌شوند حفظ می‌شوند؛ بقیهٔ مفاد به نسبت میان سهم‌های قبلی تقسیم می‌شود.
 * تفاوت مفاد اسناد با محاسبهٔ دارایی سال از راه همان سهم‌های قبلی تسویه می‌شود.
 */
export async function partnershipProfitShares(
  partners: Supplier[], yearProfit: number, from: number, until = Date.now() + 1
): Promise<number[]> {
  const dates = partners.flatMap(p => p.profitShareStart === undefined ? [] : [Math.max(from, p.profitShareStart)])
  if (dates.length === 0) {
    const weights = partners.map(p => p.share ?? 0)
    return split(yearProfit, weights)
  }
  if (from >= until) return split(yearProfit, partners.map(p => p.profitShareStart === undefined ? p.share ?? 0 : 0))

  const records = await readTradingRecords(from, until)
  const legacyWeights = partners.map(p => p.profitShareStart === undefined ? p.share ?? 0 : 0)
  const boundaries = [...new Set([from, ...dates.filter(date => date < until), until])].sort((a, b) => a - b)
  const shares = partners.map(() => 0)
  let tradingProfit = 0
  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i]
    const end = boundaries[i + 1]
    const inPeriod = (row: { date: number }) => row.date >= start && row.date < end
    const { netProfit } = profitSummary({
      ...records,
      sales: records.sales.filter(inPeriod),
      returns: records.returns.filter(inPeriod),
      expenses: records.expenses.filter(inPeriod)
    })
    const net = afn(netProfit)
    tradingProfit += net
    const datedWeights = partners.map(p => p.profitShareStart !== undefined && p.profitShareStart <= start ? p.share ?? 0 : 0)
    const available = Math.max(0, 100 - datedWeights.reduce((sum, share) => sum + share, 0))
    const legacyTotal = legacyWeights.reduce((sum, share) => sum + share, 0)
    const scale = legacyTotal > available ? available / legacyTotal : 1
    const parts = split(net, datedWeights.map((weight, index) => weight + legacyWeights[index] * scale))
    parts.forEach((part, index) => { shares[index] += part })
  }
  const balanceAdjustment = split(yearProfit - tradingProfit, legacyWeights)
  return shares.map((share, index) => share + balanceAdjustment[index])
}

function split(profit: number, weights: number[]): number[] {
  const unassigned = Math.max(0, 100 - weights.reduce((sum, share) => sum + share, 0))
  return allocate(Math.abs(profit), [...weights, unassigned]).slice(0, weights.length)
    .map(amount => profit < 0 ? -amount : amount)
}
