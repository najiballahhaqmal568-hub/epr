import { db, type Customer, type Payment, type Sale } from '../db'
import { reviewCustomerGoodsReceipt } from './customerGoodsReceiptState'
import { isCustomerCashReceipt, isCustomerGoodsReceipt } from './directTradeReports'
import { addCalendarDays, jalaliDateParts, startOfDay } from './format'

export interface ReceiptTotals { cash: number; goods: number; consumed?: number; total: number }
export interface ReceiptMonth extends ReceiptTotals { payments: Payment[] }

const empty = (): ReceiptTotals => ({ cash: 0, goods: 0, total: 0 })
function add(totals: ReceiptTotals, p: Payment) {
  if (p.consumption) totals.consumed = (totals.consumed ?? 0) + p.amount
  totals[p.goodsReceipt || p.consumption ? 'goods' : 'cash'] += p.amount
  totals.total += p.amount
}

// Consecutive month numbers make the month before Hamal the previous year's Hoot.
export const monthNumber = (year: number, month: number) => year * 12 + month - 1

export function summarizeCollections(payments: Payment[], customers: Customer[], ready: ReadonlySet<string>,
  today: number, customerId?: number) {
  const day = startOfDay(today)
  const until = addCalendarDays(day, 1)
  const { y, m } = jalaliDateParts(day)
  const current = monthNumber(y, m)
  const months = new Map<number, ReceiptMonth>()
  const years = new Map<number, ReceiptTotals>([[y, empty()]])
  const all = empty()
  let todayTotal = 0, pending = 0
  const debtors = customers.filter(c => !c.deleted && (customerId === undefined || c.id === customerId) && c.balance > 0)
  const debt = debtors.reduce((sum, c) => sum + c.balance, 0)

  for (const p of payments) {
    if (p.partyType !== 'customer' || p.deleted || (customerId !== undefined && p.partyId !== customerId) ||
        !Number.isFinite(p.date) || p.date <= 0 || p.date >= until) continue
    if (!isCustomerCashReceipt(p) && !isCustomerGoodsReceipt(p, ready)) {
      if (p.goodsReceipt?.status === 'active') pending++
      continue
    }
    const { y: year, m: month } = jalaliDateParts(p.date)
    const key = monthNumber(year, month)
    const bucket = months.get(key) ?? { ...empty(), payments: [] as Payment[] }
    const annual = years.get(year) ?? empty()
    add(all, p)
    add(annual, p)
    add(bucket, p)
    if (p.date >= day) todayTotal += p.amount
    bucket.payments.push(p)
    months.set(key, bucket)
    years.set(year, annual)
  }
  // Keep a gap year selectable even when no payments were recorded in it.
  const firstYear = Math.min(...years.keys())
  for (let year = firstYear + 1; year < y; year++) if (!years.has(year)) years.set(year, empty())
  for (const bucket of months.values()) bucket.payments.sort((a, b) => b.date - a.date || (b.id ?? 0) - (a.id ?? 0))
  const monthAt = (key: number): ReceiptMonth => months.get(key) ?? { ...empty(), payments: [] }
  const receipts = () => [...months.values()].flatMap(m => m.payments).sort((a, b) => b.date - a.date)
  return { all, debt, debtors, receipts, pending, todayTotal, current, currentYear: y, years, monthAt }
}

export function readCollections(today: number, customerId?: number) {
  return db.transaction('r', [db.payments, db.customers, db.adjustments, db.sales, db.cashMovements,
    db.variants, db.products, db.syncState], async () => {
    const [payments, customers] = await Promise.all([
      customerId === undefined ? db.payments.toArray()
        : db.payments.where('[partyType+partyId]').equals(['customer', customerId]).toArray(),
      db.customers.toArray()
    ])
    const ready = await readyGoodsReceipts(payments, customers, customerId !== undefined)
    return summarizeCollections(payments, customers, ready, today, customerId)
  })
}

// Reuse the same linked-document checks in both collection reports.
export async function readyGoodsReceipts(payments: Payment[], customers: Customer[], scoped: boolean, allSales?: Sale[]) {
  const ready = new Set<string>()
  const ids = new Set(payments.flatMap(p => !p.deleted && p.goodsReceipt?.status === 'active' ? [p.goodsReceipt.receiptUuid] : []))
  if (ids.size) {
    // Include tombstones and other parties for linked corrections and onward sales.
    const [anchors, adjustments, sales, cashMovements, variants, products, syncConflicts] = await Promise.all([
      scoped ? db.payments.toArray() : payments,
      db.adjustments.toArray(), allSales ?? db.sales.toArray(), db.cashMovements.toArray(), db.variants.toArray(), db.products.toArray(),
      db.syncState.filter(row => row.key.startsWith('goodsReceiptConflict:')).toArray()
    ])
    const rows = { payments: anchors, adjustments, sales, cashMovements, customers, variants, products, syncConflicts }
    for (const id of ids) if (reviewCustomerGoodsReceipt(id, rows).status === 'ready') ready.add(id)
  }
  return ready
}
