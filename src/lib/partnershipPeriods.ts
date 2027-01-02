import Dexie from 'dexie'
import { db, type CashMovement, type SyncStateRow } from '../db'
import { capitalAdditions } from './accountReview'
import { computeCosts } from './costing'
import { foldEffects } from './effects'
import { consumptionExpense, dailyCharges, isConsumption } from './fixedExpenses'
import { reviewCustomerGoodsReceipt } from './customerGoodsReceiptState'
import { reviewDirectTrade } from './directTradeState'
import { addCalendarDays } from './format'
import { inspectIntegrity, readIntegrityBooks } from './integrity'
import { computeNetWorth } from './networth'
import { isCashDraw, isExpenseDraw, tradingAroundEntry } from './partnershipProfit'

type Books = Awaited<ReturnType<typeof readIntegrityBooks>> & { movements: CashMovement[] }

// Rebuild from dated documents, independently of today's asset total. A receipt
// after the cutoff must neither enter stock early nor erase goods in transit.
function worthBefore(books: Books, entry: number) {
  const prior = (doc: { date: number; deleted?: boolean }) => !doc.deleted && doc.date < entry
  const sales = books.sales.filter(prior)
  const purchases = books.purchases.filter(prior).map(p =>
    p.received && p.receivedAt !== undefined && p.receivedAt >= entry ? { ...p, received: false } : p)
  const adjustments = books.adjustments.filter(prior)
  const payments = books.payments.filter(prior)
  const expenses = books.expenses.filter(prior)
  const returns = books.returns.filter(prior)
  const movements = books.movements.filter(prior)
  const docs = { sales, purchases, adjustments, payments, expenses, returns }
  const balances = foldEffects((Object.keys(docs) as (keyof typeof docs)[]).map(table => ({ table, rows: docs[table] })))
  const costs = computeCosts(sales, purchases, adjustments, returns)
  const warnings: string[] = []
  const variants = books.variants.map(v => ({
    ...v, stockQty: balances.stockQty.get(v.id!) ?? 0, purchasePrice: costs.get(v.id!) ?? v.purchasePrice
  }))
  if (variants.some(v => !v.deleted && v.stockQty && (!costs.has(v.id!) || !v.purchasePrice))) {
    warnings.push('قیمت قبلی بعضی اجناس معلوم نیست. برای آن‌ها نرخ ثبت‌شدهٔ فعلی گدام به کار رفته است.')
  }
  if (variants.some(v => !v.deleted && v.stockQty < 0)) warnings.push('موجودی بعضی اجناس در آن تاریخ منفی است. تاریخ ورود جنس را ببینید.')
  const customers = books.customers.map(c => ({ ...c, balance: balances.customerBalance.get(c.id!) ?? 0 }))
  const convertedLater = new Set(books.payments.filter(p => !p.deleted && p.capitalConversion && p.date >= entry)
    .map(p => p.partyId))
  const suppliers = books.suppliers.map(s => ({
    ...s, kind: convertedLater.has(s.id!) ? 'lender' as const : s.kind,
    balance: balances.supplierBalance.get(s.id!) ?? 0
  }))
  if (books.payments.some(p => !p.deleted && p.openingDateUnknown)) {
    warnings.push('تاریخ بعضی پرداخت‌های قبلی معلوم نیست. آن‌ها به تاریخ ثبت حساب شده‌اند.')
  }
  if (books.adjustments.some(a => !a.deleted && a.date >= entry && a.note === 'موجودی اولیه')) {
    warnings.push('موجودی اولیه‌ای که پس از شروع شراکت ثبت شده، در گدام روز قبل نیامده است.')
  }
  if (purchases.some(p => p.landingCost) && books.movements.some(m => !m.deleted && m.date >= entry && m.type === 'landing')) {
    warnings.push('مصارف رسیدن جنس را بررسی کنید. خریدهای قبلی با آخرین معلومات ثبت‌شدهٔ این مصارف حساب شده‌اند.')
  }
  if (inspectIntegrity(books).mismatches.length) warnings.push('بعضی موجودی‌ها یا حساب‌ها با اسناد برابر نیست. «بررسی صحت حساب‌ها» را ببینید.')
  const hasHistory = movements.length || Object.values(docs).some(rows => rows.length)
  const worth = hasHistory ? computeNetWorth({ purchases, movements, variants, customers, suppliers }, entry - 1) : null
  return { worth, warnings }
}

async function confirmedDocuments(books: Awaited<ReturnType<typeof readIntegrityBooks>>, cashMovements: CashMovement[],
  conflicts: SyncStateRow[], sales: Books['sales']) {
  const readyTradeUuids = new Set<string>()
  const readyReceiptUuids = new Set<string>()
  const trades = new Set(sales.flatMap(s => s.directTrade ? [s.directTrade.uuid] : []))
  const receipts = new Set(sales.flatMap(s => s.goodsReceiptChild ? [s.goodsReceiptChild.receiptUuid] : []))
  if (trades.size) {
    const customers = new Map(books.customers.map(c => [c.id!, c]))
    const suppliers = new Map(books.suppliers.map(s => [s.id!, s]))
    for (const uuid of trades) {
      const result = await reviewDirectTrade(
        books.sales.filter(s => s.directTrade?.uuid === uuid),
        books.purchases.filter(p => p.directTrade?.uuid === uuid),
        books.payments.filter(p => !p.deleted && p.directPayment?.tradeUuid === uuid),
        conflicts.some(row => row.key.startsWith(`directConflict:${uuid}:`)), { customers, suppliers })
      if (result.status === 'ready') readyTradeUuids.add(uuid)
    }
  }
  for (const uuid of receipts) {
    const result = reviewCustomerGoodsReceipt(uuid.toLowerCase(), { ...books, cashMovements, syncConflicts: conflicts })
    if (result.status === 'ready') readyReceiptUuids.add(uuid)
  }
  return { readyTradeUuids, readyReceiptUuids }
}

// Issue every request together. The transaction ends with the last Dexie read.
// Never do valuation, share allocation or a second round of queries inside it.
function readSnapshot() {
  return db.transaction('r', [db.sales, db.purchases, db.payments, db.expenses, db.returns, db.adjustments,
    db.customers, db.variants, db.products, db.suppliers, db.cashMovements, db.settings, db.syncState], () =>
    Dexie.Promise.all([
      db.settings.get('partnershipStart'), db.settings.get('partnershipClosedThrough'),
      readIntegrityBooks(), db.cashMovements.toArray(),
      db.syncState.where('key').startsWithAnyOf('directConflict:', 'goodsReceiptConflict:').toArray()
    ]))
}

export async function readPartnershipPeriods(partnerId: number) {
  const now = Date.now()
  const [year, closed, books, cashMovements, conflicts] = await readSnapshot().catch(error => {
    // A mobile browser may suspend an active transaction. Retry the entire
    // read once with a fresh transaction, never combine partial results.
    if (error?.name === 'PrematureCommitError' || error?.name === 'TransactionInactiveError') return readSnapshot()
    throw error
  })
  const movements = cashMovements.filter(m => !m.deleted)
  const ledger = { ...books, movements }
  const start = Math.max(Number(year?.value ?? 0), Number(closed?.value ?? 0))
  const partners = books.suppliers.filter(s => !s.deleted && s.kind === 'partner')
  const partner = partners.find(p => p.id === partnerId)
  const entry = partner?.profitShareStart
  if (!partner || !entry || !(start > 0 && start < entry && entry <= now)) return null
  const { worth, warnings } = worthBefore(ledger, entry)
  const until = addCalendarDays(now, 1)
  const inPeriod = (row: { date: number; deleted?: boolean }) => !row.deleted && row.date >= start && row.date < until
  const goods = books.payments.filter(p => inPeriod(p) && isConsumption(p)).map(consumptionExpense)
  const sales = books.sales.filter(inPeriod)
  const ready = await confirmedDocuments(books, cashMovements, conflicts, sales)
  const { before, after } = tradingAroundEntry(partners, start, entry, until, {
    sales, returns: books.returns.filter(inPeriod), variants: books.variants.filter(v => !v.deleted),
    expenses: [...books.expenses.filter(e => inPeriod(e) && !e.contractTransfer), ...goods,
      ...books.suppliers.flatMap(s => dailyCharges(s, start, until, now))],
    ...ready
  })
  const draws = [
    ...movements.filter(isCashDraw).map(m => ({ date: m.date, name: m.partnerName, amount: -m.amount })),
    ...[...books.expenses, ...goods].filter(isExpenseDraw).map(e => ({ date: e.date, name: e.partnerName, amount: e.drawAmount! }))
  ].filter(row => row.date >= start && row.date <= now)
  const additions = capitalAdditions(ledger, partners, entry, now)
  const added = additions.reduce((sum, row) => sum + row.amount, 0)
  const current = computeNetWorth(ledger, now).assets
  const priorDraws = draws.reduce((sum, d) => d.date < entry ? sum + d.amount : sum, 0)
  const withdrawals = draws.reduce((sum, d) => d.date >= entry ? sum + d.amount : sum, 0)
  const expected = worth && worth.assets + added + after.profit - withdrawals
  // Only the single mid-year partner case has an unambiguous unlisted owner.
  // The residual is an estimate, never a new capital posting or a settlement.
  const share = after.shares[partners.indexOf(partner)]
  const taken = draws.reduce((sum, d) => d.name === partner.name ? sum + d.amount : sum, 0)
  const partnerBalance = (partner.capital ?? 0) + share - taken
  const owner = partners.length === 1 && Number.isFinite(partner.capital)
    ? { current: current - partnerBalance, partnerBalance } : null
  if (owner && added !== partner.capital) warnings.push('سرمایهٔ شریک با اسناد افزایش سرمایه از روز شراکت برابر نیست. تاریخ و مبلغ ورود پول را بررسی کنید.')
  return { name: partner.name, entry, before, after, worth, current, owner, warnings, additions, added,
    priorDraws, withdrawals, expected, difference: expected === null ? null : current - expected }
}

export type PartnershipPeriods = NonNullable<Awaited<ReturnType<typeof readPartnershipPeriods>>>
