import { consumptionExpenses } from './fixedExpenses'
import { db, saleCashPaid, type CashMovement } from '../db'
import { unresolved } from './countConflicts'
import { boxOf } from './financialPosting'
import { addCalendarDays, fmtDate, fmtMoney, fmtNum } from './format'
import { inspectIntegrity, readIntegrityBooks } from './integrity'
import { computeNetWorth } from './networth'
import { afn, expenseCashPaid } from './ops'
import { overpaidSales } from './overpaid'
import { contractCapitalAdjustment } from './partnership'
import { isCashDraw, isExpenseDraw, partnershipOverview } from './partnershipProfit'
import { overReturnedSales } from './returns'

// This report is deliberately separate from integrity.ts's repair and sync paths.
// A difference between the asset and trading methods is evidence to review, not a posting.
async function readBooks() {
  const [books, movements, counts] = await Promise.all([
    readIntegrityBooks(), db.cashMovements.filter(m => !m.deleted).toArray(), db.reconciliations.toArray()
  ])
  return { ...books, movements, counts }
}
type Books = Awaited<ReturnType<typeof readBooks>>

function checkCash(books: Books) {
  const issues: string[] = []
  const byId = new Map<string, CashMovement>()
  const boxes = new Map<string, number>()
  const transfers = new Map<string, CashMovement[]>()
  for (const m of books.movements) {
    boxes.set(boxOf(m), (boxes.get(boxOf(m)) ?? 0) + m.amount)
    if (m.uuid) {
      if (byId.has(m.uuid)) issues.push(`حرکت صندوق ${boxOf(m)} در ${fmtDate(m.date)} با یک شناسه چند بار ثبت شده است.`)
      byId.set(m.uuid, m)
    }
    if (m.type === 'transfer' && m.transferUuid) {
      const group = transfers.get(m.transferUuid) ?? []
      group.push(m)
      transfers.set(m.transferUuid, group)
    }
  }
  for (const [name, balance] of boxes) {
    if (balance < 0) issues.push(`صندوق ${name} به اندازهٔ ${fmtMoney(-balance)} کسر دارد. پول اول روز و انتقال‌ها را ببینید.`)
  }
  for (const rows of transfers.values()) {
    if (rows.length !== 2 || rows[0].amount + rows[1].amount !== 0 || boxOf(rows[0]) === boxOf(rows[1])) {
      issues.push(`انتقال صندوق ${boxOf(rows[0])} در ${fmtDate(rows[0].date)} به مبلغ ${fmtMoney(Math.abs(rows[0].amount))} دو طرف برابر ندارد. ورود و خروج را مقایسه کنید.`)
    }
  }

  // refId is device-local. Only compare documents carrying a stable cash link.
  const used = new Set<string>()
  let checked = 0
  let unlinked = 0
  function compare(id: string | undefined, amount: number, label: string, box?: string) {
    if (!id) {
      if (amount) unlinked++
      return
    }
    checked++
    const entry = byId.get(id)
    if (used.has(id)) issues.push(label + ' — یک حرکت صندوق به چند سند وصل است.')
    else if (!entry) issues.push(`${label} — حرکت صندوق به مبلغ ${fmtMoney(amount)} پیدا نشد. همگام‌سازی را بررسی کنید.`)
    else if (entry.amount !== amount) issues.push(`${label} — در سند ${fmtMoney(amount)} و در صندوق ${fmtMoney(entry.amount)} ثبت شده است.`)
    else if (box && boxOf(entry) !== box) issues.push(`${label} — پول در صندوق ${boxOf(entry)} ثبت شده، در سند صندوق ${box} آمده است.`)
    used.add(id)
  }
  function posting(doc: { date: number; deleted?: boolean; countHeld?: boolean; cashPostingUuid?: string; cashReversalUuid?: string },
    amount: number, name: string, box?: string) {
    if (doc.countHeld || (doc.deleted && !doc.cashReversalUuid)) return
    const label = name + ' · ' + fmtDate(doc.date)
    compare(doc.cashPostingUuid, afn(amount), label, box)
    if (doc.deleted && doc.cashReversalUuid && amount) compare(doc.cashReversalUuid, -afn(amount), 'برگشت ' + label, box)
  }
  for (const s of books.sales) posting({ ...s, cashReversalUuid: s.cancellationPosting?.uuid },
    saleCashPaid(s), 'فروش ' + (s.customerName || 'نقدی'))
  for (const p of books.purchases) posting(p, -p.paid, 'خرید از ' + p.supplierName)
  for (const e of books.expenses) posting(e, -expenseCashPaid(e), 'مصرف ' + e.categoryName, e.box?.trim())
  for (const p of books.payments) {
    const delta = p.countParent ? p.amount : p.cashDelta
    if (delta !== undefined) posting(p, delta, 'حساب ' + p.partyName, p.box?.trim())
  }
  for (const r of books.returns) if (r.kind === 'customer' && r.settlement === 'cashRefund') {
    posting({ ...r, cashPostingUuid: r.refundPostingUuid, cashReversalUuid: r.refundReversal?.uuid },
      -r.amount, 'برگشتی ' + r.partyName)
  }
  for (const r of books.counts) if (r.cashPostingUuid) posting(r, r.difference, 'شمارش صندوق', r.box?.trim())
  return { checked, unlinked, issues }
}

async function reviewCapital(books: Books, assets: number, now: number) {
  const partners = books.suppliers.filter(p => !p.deleted && p.kind === 'partner')
  const [year, closed] = await Promise.all([db.settings.get('partnershipStart'), db.settings.get('partnershipClosedThrough')])
  const start = Math.max(Number(year?.value ?? 0), Number(closed?.value ?? 0))
  if (!partners.length || partners.some(p => !Number.isFinite(p.capital)) || !Number.isFinite(start) || start <= 0 || start > now) return null

  const until = addCalendarDays(now, 1)
  const [overview, adjustment, goods] = await Promise.all([
    partnershipOverview(partners, now), contractCapitalAdjustment(), consumptionExpenses(start, until)
  ])
  if (overview.netProfit === undefined) return null
  const capital = partners.reduce((sum, p) => sum + (p.capital ?? 0), 0)
  const names = new Set(partners.map(p => p.name))
  const inYear = (row: { date: number; partnerName?: string }) =>
    row.date >= start && row.date < until && (!row.partnerName || names.has(row.partnerName))
  const drawLines = [
    ...books.movements.filter(m => inYear(m) && isCashDraw(m)).map(m => ({
      label: m.partnerName || 'بدون نام شریک', amount: m.amount, date: m.date,
      note: m.type === 'withdrawal' ? 'برداشت نقدی' : m.type === 'homeExpense' ? 'مصرف خانه' : 'مصرف شخصی'
    })),
    ...[...books.expenses, ...goods].filter(e => inYear(e) && isExpenseDraw(e)).map(e => ({
      label: e.partnerName || 'بدون نام شریک', amount: -e.drawAmount!, date: e.date, note: e.categoryName
    }))
  ]
  const draws = drawLines.reduce((sum, line) => sum - line.amount, 0)
  const expected = afn(capital + adjustment + overview.netProfit - draws)
  const difference = assets - expected
  const hints: string[] = []
  if (difference !== 0) {
    const stock = books.adjustments.filter(a => !a.deleted && a.date >= start && !a.goodsReceiptChild &&
      a.reason !== 'purchaseReceived' && a.qtyChange !== 0)
    if (stock.length) hints.push(`${fmtNum(stock.length)} سند تغییر موجودی گدام در این دوره ثبت شده است. جنس خراب، گم‌شده و نتیجهٔ شمارش را ببینید.`)
    const counts = books.counts.filter(r => !r.deleted && r.date >= start && r.difference)
    if (counts.length) hints.push(`در ${fmtNum(counts.length)} شمارش صندوق تفاوت ثبت شده است. ببینید کسر یا اضافه چگونه حساب شده است.`)
    if (!hints.length) hints.push('سرمایه و تاریخ شروع سال، قرض‌های قبلی و تغییر قیمت تمام‌شدهٔ جنس را بررسی کنید.')
  }
  const summary = overview.rows.find(row => row.start === start)?.summary
  return { start, capital, adjustment, profit: overview.netProfit, summary, draws, drawLines, expected, difference, hints }
}

export function capitalAdditions(books: Pick<Books, 'movements' | 'payments'>, partners: Books['suppliers'], start: number, now: number) {
  const names = new Set(partners.map(p => p.name))
  const ids = new Set(partners.map(p => p.id))
  // Capital already includes both new money and loans converted to equity.
  // Use the conversion posting date, not the effective profit-sharing date.
  return [
    ...books.movements.filter(m => !m.deleted && m.type === 'capitalIn' && m.partnerName && names.has(m.partnerName))
      .map(m => ({ label: m.partnerName!, date: m.date, amount: m.amount, note: 'سرمایهٔ نقدی' })),
    ...books.payments.filter(p => !p.deleted && p.capitalConversion && p.partyType === 'supplier' && ids.has(p.partyId))
      .map(p => ({ label: p.partyName, date: p.date, amount: p.amount, note: 'تبدیل قرض به سرمایه' }))
  ].filter(row => row.date >= start && row.date <= now).sort((a, b) => b.date - a.date)
}

const reviewTables = [db.sales, db.purchases, db.payments, db.expenses, db.returns,
  db.variants, db.customers, db.suppliers, db.products, db.cashMovements, db.reconciliations,
  db.adjustments, db.settings, db.syncState]

// Use the same snapshot and trading result as the account review. Never derive
// profit from assets, since that would make any difference disappear.
export function readAssetOrigins() {
  return db.transaction('r', reviewTables, async () => {
    const now = Date.now()
    const books = await readBooks()
    const { assets } = computeNetWorth(books)
    const review = await reviewCapital(books, assets, now)
    if (!review) return { assets, period: null }

    const partners = books.suppliers.filter(p => !p.deleted && p.kind === 'partner')
    const registered = partners.map(p => ({ label: p.name, amount: p.capital! }))
    const additions = capitalAdditions(books, partners, review.start, now)
    const added = additions.reduce((sum, row) => sum + row.amount, 0)
    // The app stores current capital, not an immutable opening snapshot.
    const opening = added <= review.capital ? review.capital - added : null
    return { assets, period: { ...review, registered, additions, added, opening, partners } }
  })
}

export function runAccountReview() {
  return db.transaction('r', reviewTables, async () => {
    const now = Date.now()
    const books = await readBooks()
    const report = inspectIntegrity(books)
    const worth = computeNetWorth(books)
    const capital = await reviewCapital(books, worth.assets, now)
    const cash = checkCash(books)
    const overpaid = overpaidSales(books.sales)
    const overReturned = overReturnedSales(books.sales, books.returns)
    const warnings = unresolved([...books.adjustments, ...books.counts].filter(r => r.countEvidence))
      .map(r => 'variantId' in r ? `شمارش ${r.productName} ${r.size} معلق است. جنس را دوباره بشمارید.`
        : `شمارش صندوق ${boxOf(r)} معلق است. پول را دوباره بشمارید.`)
    const names = new Map(books.products.map(p => [p.id, p.name]))
    for (const v of books.variants) if (!v.deleted && v.stockQty < 0) {
      warnings.push(`موجودی ${names.get(v.productId) ?? 'جنس'} ${v.size} ${v.color} منفی است. رسید خرید و فروش ${fmtNum(-v.stockQty)} جوره را بررسی کنید.`)
    }
    const issueCount = report.mismatches.length + cash.issues.length + warnings.length +
      overpaid.length + overReturned.length + (capital?.difference ? 1 : 0)
    return { ...report, issueCount, worth, capital, cash, warnings, overpaid, overReturned }
  })
}
export type AccountReview = Awaited<ReturnType<typeof runAccountReview>>
