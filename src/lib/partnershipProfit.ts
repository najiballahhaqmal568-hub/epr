import { expensesForPeriod, rentCategories, calendarDays } from './fixedExpenses'
import { db, type CashMovement, type Expense, type Supplier } from '../db'
import { loadCustomerGoodsReceipt } from './customerGoodsReceiptState'
import { loadDirectTrade } from './directTradeState'
import { addCalendarDays, startOfDay, startOfMonth } from './format'
import { shareAt, shareBoundaries } from './shareSchedule'
import { allocate, afn, hasUnlistedOwnerShare } from './ops'
import { totalDebt, type NetWorth } from './networth'
import { profitSummary, type ProfitInput } from './profit'

async function readTradingRecords(from: number, until: number, now = Date.now()) {
  const [sales, returns, expenses, variants] = await Promise.all([
    db.sales.where('date').between(from, until, true, false).filter(s => !s.deleted).toArray(),
    db.returns.where('date').between(from, until, true, false).toArray(),
    expensesForPeriod(from, until, now),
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
  return profitSummary(await readTradingRecords(from, until, now))
}

/**
 * سهم تاریخ‌دار فقط از مفاد خالص اسناد دورهٔ خودش است. فیصدی‌های قبلی تا جایی
 * که در ۱۰۰٪ جا می‌شوند حفظ می‌شوند؛ بقیهٔ مفاد به نسبت میان سهم‌های قبلی تقسیم می‌شود.
 * تفاوت مفاد اسناد با محاسبهٔ دارایی سال از راه همان سهم‌های قبلی تسویه می‌شود.
 */
export async function partnershipProfitShares(
  partners: Supplier[], yearProfit: number, from: number, until = Date.now() + 1
): Promise<number[]> {
  if (!partners.some(p => p.profitShareStart !== undefined || p.shareHistory?.some(change => change.from > from))) {
    const weights = partners.map(p => p.share ?? 0)
    return split(yearProfit, weights)
  }
  if (from >= until) return split(yearProfit, partners.map(p => p.profitShareStart === undefined ? p.share ?? 0 : 0))

  const records = await readTradingRecords(from, until)
  const { shares, tradingProfit, legacyWeights } = tradingShares(partners, records, from, until, from)
  const balanceAdjustment = split(yearProfit - tradingProfit, legacyWeights)
  return shares.map((share, index) => share + balanceAdjustment[index])
}

export async function partnerTradingSummaries(partners: Supplier[], now = Date.now()) {
  return (await partnershipOverview(partners, now)).rows
}

/** All totals use the same documents. The shop's full period can predate every listed partner. */
export async function partnershipOverview(partners: Supplier[], now = Date.now()) {
  const [year, closed] = await Promise.all([db.settings.get('partnershipStart'), db.settings.get('partnershipClosedThrough')])
  const openYear = Math.max(Number(year?.value ?? 0), Number(closed?.value ?? 0))
  const until = addCalendarDays(now, 1)
  const yearStart = openYear > 0 && openYear < until ? openYear : until
  const starts = partners.map(p => {
    const start = Math.max(p.profitShareStart ?? yearStart, openYear)
    return Number.isFinite(start) && start > 0 && start < until ? start : undefined
  })
  const from = Math.min(yearStart, ...starts.map(t => t ?? until))
  const records = from < until ? await readTradingRecords(from, until, now) : undefined
  const shares = records && tradingShares(partners, records, from, until, yearStart)
  const rates = weightsAt(partners, until - 1, yearStart)
  const rows = partners.map((partner, index) => {
    const start = starts[index]
    const summary = records && start !== undefined ? profitForPeriod(records, start, until) : undefined
    return { partner, start, summary, rate: start ? rates[index] : partner.share ?? 0,
      share: summary ? shares?.shares[index] : undefined, days: start ? calendarDays(start, now) : 0,
      rentShare: shares?.rentShares[index] ?? 0, otherExpenseShare: shares?.otherExpenseShares[index] ?? 0 }
  })
  const remaining = shares ? shares.tradingProfit - shares.shares.reduce((a, b) => a + b, 0) : 0
  const ownerSplit = shares && rows[0]?.start
    ? singlePartnerSplit(partners, rows[0].start, until, shares.tradingProfit - shares.beforeEntry, shares.shares[0])
    : null
  return { rows, partners, yearStart, from: records ? from : undefined, netProfit: shares?.tradingProfit, remaining, ownerSplit }
}

// Both screens use the same dated, rounded allocations. The owner's old
// business result belongs outside the split, even when it was a loss.
export function singlePartnerSplit(partners: Supplier[], start: number, until: number, profit: number, share: number) {
  if (partners.length !== 1 || !partners[0].profitShareStart || !hasUnlistedOwnerShare(partners, until - 1)) return null
  const partner = partners[0]
  if (!Number.isFinite(partner.capital) || !Number.isFinite(partner.share)) return null
  const rate = shareAt(partner, start)
  const changed = shareBoundaries(partners).some(t => t > start && t < until && shareAt(partner, t) !== rate)
  return { name: partner.name, start, profit, rate: changed ? null : rate, capital: partner.capital!,
    partnerShare: share, ownerShare: profit - share }
}

export function ownerAccount(split: NonNullable<ReturnType<typeof singlePartnerSplit>>, worth: NetWorth, taken: number) {
  // Both parties' drawings already reduced assets. Only the partner's
  // withdrawals reduce the partner's claim on what is left today.
  const partnerBalance = split.capital + split.partnerShare - taken
  // Net worth already deducts debt. Add it back only for the gross display,
  // keeping the same whole-afghani rounding as the home page.
  const debt = totalDebt(worth)
  return { ...split, taken, gross: worth.assets + debt, debt, partnerBalance, current: worth.assets - partnerBalance }
}

/** The two schedules must use exactly the same documents, costs and rounding. */
export async function compareTradingShares(partners: Supplier[], index: number, updated: Supplier,
  openFrom: number, now: number) {
  const until = addCalendarDays(now, 1)
  const records = await readTradingRecords(openFrom, until, now)
  const calculate = (schedule: Supplier[]) => {
    const parts = tradingShares(schedule, records, openFrom, until, openFrom)
    return { net: parts.shares[index], rent: parts.rentShares[index], other: parts.otherExpenseShares[index] }
  }
  const before = calculate(partners)
  const after = updated === partners[index] ? before : calculate(partners.map((p, i) => i === index ? updated : p))
  return { before, after, difference: after.net - before.net }
}

function profitForPeriod(records: ProfitInput, from: number, until: number) {
  const inPeriod = (row: { date: number }) => row.date >= from && row.date < until
  return profitSummary({
    ...records,
    sales: records.sales.filter(inPeriod),
    returns: records.returns.filter(inPeriod),
    expenses: records.expenses.filter(inPeriod)
  })
}

function legacyAt(partners: Supplier[], date: number) {
  return partners.map(p => p.profitShareStart === undefined ? shareAt(p, date) : 0)
}

function weightsAt(partners: Supplier[], start: number, legacyStart: number) {
  const datedWeights = partners.map(p => p.profitShareStart !== undefined ? shareAt(p, start) : 0)
  const legacyWeights = legacyAt(partners, start)
  const legacyTotal = legacyWeights.reduce((sum, share) => sum + share, 0)
  const available = Math.max(0, 100 - datedWeights.reduce((sum, share) => sum + share, 0))
  const scale = start < legacyStart ? 0 : legacyTotal > available ? available / legacyTotal : 1
  return datedWeights.map((weight, index) => weight + legacyWeights[index] * scale)
}

// Only load the shorter periods when the partner's details are open.
// Each slice is rounded on its own, never used to reconstruct the year.
export async function partnerPeriodDetails(partners: Supplier[], index: number, day: number, openFrom: number) {
  const until = addCalendarDays(day, 1)
  const month = Math.max(openFrom, startOfMonth(day))
  const today = Math.max(openFrom, day)
  if (index < 0 || month >= until) return undefined
  const records = await readTradingRecords(month, until)
  const portion = (from: number) => {
    const summary = profitForPeriod(records, from, until)
    const { shares } = tradingShares(partners, records, from, until, openFrom)
    return { net: summary.netProfit, share: shares[index] }
  }
  return { today: portion(today), month: portion(month), todayFrom: today, monthFrom: month }
}

function tradingShares(partners: Supplier[], records: ProfitInput, from: number, until: number, legacyStart: number) {
  const dates = [legacyStart, ...shareBoundaries(partners)]
  const boundaries = [...new Set([from, ...dates.filter(date => date > from && date < until), until])].sort((a, b) => a - b)
  const shares = partners.map(() => 0)
  const rentShares = partners.map(() => 0)
  const otherExpenseShares = partners.map(() => 0)
  const entry = partners.length === 1 ? partners[0].profitShareStart : undefined
  let beforeEntry = 0
  let tradingProfit = 0
  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i]
    const end = boundaries[i + 1]
    const { netProfit, businessExpenses } = profitForPeriod(records, start, end)
    const net = afn(netProfit)
    if (entry && start < entry) beforeEntry += net
    tradingProfit += net
    const weights = weightsAt(partners, start, legacyStart)
    // Informational only. The net above already includes all business expenses.
    const rent = records.expenses.reduce((sum, row) =>
      row.date >= start && row.date < end && 'contractId' in row && rentCategories.includes(row.categoryName)
        ? sum + row.amount : sum, 0)
    const rentParts = split(rent, weights)
    const otherParts = split(businessExpenses - rent, weights)
    split(net, weights).forEach((part, index) => {
      shares[index] += part
      rentShares[index] += rentParts[index]
      otherExpenseShares[index] += otherParts[index]
    })
  }
  return { shares, rentShares, otherExpenseShares, tradingProfit, beforeEntry, legacyWeights: legacyAt(partners, until - 1) }
}

function split(profit: number, weights: number[]): number[] {
  const unassigned = Math.max(0, 100 - weights.reduce((sum, share) => sum + share, 0))
  return allocate(Math.abs(profit), [...weights, unassigned]).slice(0, weights.length)
    .map(amount => profit < 0 ? -amount : amount)
}

// A home/personal expense can also have a cash leg. Count the full document once.
export function isCashDraw(m: CashMovement) {
  return !m.deleted && (m.type === 'withdrawal' ||
    ((m.type === 'homeExpense' || m.type === 'personalExpense') && !m.drawAccountedByExpense))
}

export function isExpenseDraw(e: Expense) {
  return !e.deleted && (e.type === 'home' || e.type === 'personal') && typeof e.drawAmount === 'number'
}

// A date-only document can be stored at noon while the shop opens earlier.
// Include the same whole accounting day as the trading report and statement.
export function partnershipDraws(cash: CashMovement[], expenses: Expense[], from: number, until: number) {
  const rows = [
    ...cash.filter(isCashDraw).map(m => ({ date: m.date, name: m.partnerName, amount: -m.amount })),
    ...expenses.filter(isExpenseDraw).map(e => ({ date: e.date, name: e.partnerName, amount: e.drawAmount! }))
  ].filter(row => row.date >= from && row.date < until)
  const totals = new Map<string, number>()
  for (const { name, amount } of rows) totals.set(name || '', (totals.get(name || '') ?? 0) + amount)
  return { rows, taken: (name: string) => totals.get(name) ?? 0 }
}

export type PartnershipOverview = Awaited<ReturnType<typeof partnershipOverview>>

export async function partnerStatement(overview: PartnershipOverview, index: number, firstDay: number, lastDay: number) {
  const { partners, yearStart } = overview
  const { partner, start } = overview.rows[index]
  if (!start || !Number.isFinite(firstDay) || !Number.isFinite(lastDay) ||
      firstDay < startOfDay(start) || lastDay < firstDay || lastDay > startOfDay())
    throw new Error('دورهٔ صورت‌حساب درست نیست.')
  const from = Math.max(start, firstDay)
  const until = addCalendarDays(lastDay, 1)
  const [records, cash] = await Promise.all([
    readTradingRecords(from, until),
    db.cashMovements.where('date').between(from, until, true, false)
      .filter(m => m.partnerName === partner.name && isCashDraw(m)).toArray()
  ])
  const draws = [
    ...cash.map(m => ({ date: m.date, amount: -m.amount, cash: m.type === 'withdrawal',
      label: m.type === 'withdrawal' ? 'برداشت نقدی' : m.type === 'homeExpense' ? 'مصرف خانه' : 'مصرف شخصی' })),
    ...records.expenses.filter(e => e.partnerName === partner.name && isExpenseDraw(e))
      .map(e => ({ date: e.date, amount: e.drawAmount!, cash: false,
        label: e.type === 'home' ? 'مصرف خانه' : 'مصرف شخصی' }))
  ].sort((a, b) => a.date - b.date)
  const withdrawn = draws.reduce((sum, d) => sum + (d.cash ? d.amount : 0), 0)
  const personal = draws.reduce((sum, d) => sum + (d.cash ? 0 : d.amount), 0)

  // Include effective changes to the owner's percentage when another partner joins.
  const dates = [from, ...shareBoundaries(partners).filter(d => d > from && d < until)]
  const rates = [...new Set(dates)].sort((a, b) => a - b)
    .map(date => ({ date, rate: weightsAt(partners, date, yearStart)[index] }))
    .filter((item, i, all) => !i || item.rate !== all[i - 1].rate)

  // Differences of cumulative allocations preserve the whole-afghani period total.
  const ends = [until]
  for (let end = startOfMonth(lastDay); end > from; end = startOfMonth(end - 1)) ends.push(end)
  let share = 0
  const months = ends.reverse().map(end => {
    const cumulative = tradingShares(partners, records, from, end, yearStart).shares[index]
    const amount = cumulative - share
    share = cumulative
    return { date: end - 1, amount }
  })
  return { name: partner.name, capital: partner.capital ?? 0, from, lastDay, share, withdrawn, personal,
    balance: share - withdrawn - personal, draws, months, rates }
}

// The join date is already a share boundary. Splitting there preserves the
// whole-afghani allocations used by the partner cards, including past rates.
export function tradingAroundEntry(partners: Supplier[], start: number, entry: number, until: number, records: ProfitInput) {
  const period = (from: number, to: number) => {
    const { shares, tradingProfit } = tradingShares(partners, records, from, to, start)
    const dates = [from, ...shareBoundaries(partners).filter(t => t > from && t < to)]
    const rates = dates.map(t => {
      const weights = weightsAt(partners, t, start)
      return [...weights, Math.max(0, 100 - weights.reduce((a, b) => a + b, 0))]
    })
    const owner = tradingProfit - shares.reduce((sum, n) => sum + n, 0)
    const rows = [...shares, owner].flatMap((amount, i) => {
      const rate = rates[0][i]
      const varies = rates.some(r => r[i] !== rate)
      return varies || rate || amount ? [{
        name: partners[i]?.name ?? 'مالک', amount, rate: varies ? null : rate
      }] : []
    })
    return { from, to, rows, shares, profit: tradingProfit, summary: profitForPeriod(records, from, to) }
  }
  return { before: period(start, entry), after: period(entry, until) }
}
