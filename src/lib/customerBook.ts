import { db, type Customer, type Payment, type ReturnDoc, type Sale } from '../db'
import { currentPromises, daysLate, promiseInput, shopDay } from './paymentPromise'
import { buildCustomerLedger } from './ledger'
import { loadDirectTrade } from './directTradeState'
import { reviewCustomerGoodsReceipt } from './customerGoodsReceiptState'
import { isCustomerCashReceipt } from './directTradeReports'

export type CustomerBook = { customer: Customer; sales: Sale[]; payments: Payment[]; returns: ReturnDoc[] }

export function creditHistory(book: CustomerBook, today: number) {
  const { customer, sales, payments, returns } = book
  const ledger = buildCustomerLedger(sales, payments, returns)
  const invoices = new Map(sales.map(s => [s.id, s]))
  const receipts = new Map(payments.map(p => [p.id, p]))
  let onTime = 0, late = 0
  let last: Payment | undefined
  let due: number | undefined
  let uncertain = false
  // Payments are posted to a person, not allocated to invoices. Count one full
  // payoff per debt cycle, only if every charge has the same known due date.
  for (const row of ledger) {
    const source = row.source!
    const payment = source.table === 'payments' ? receipts.get(source.id) : undefined
    const received = payment && payment.amount > 0 && (isCustomerCashReceipt(payment) ||
      payment.goodsReceipt || payment.consumption || payment.directPayment)
    if (received && shopDay(row.date) <= today) last = payment
    if (row.delta > 0) {
      const promise = source.table === 'sales' ? invoices.get(source.id)?.promiseDate : undefined
      if (!promise || (due && promiseInput(promise) !== promiseInput(due))) uncertain = true
      due = promise
    }
    if (row.balance > 0) continue
    if (received && due && !uncertain && row.balance - row.delta > 0 && shopDay(row.date) <= today) {
      if (daysLate(due, shopDay(row.date)) > 0) late++
      else onTime++
    }
    due = undefined
    uncertain = false
  }
  const mismatch = Math.abs((ledger[ledger.length - 1]?.balance ?? 0) - customer.balance) > 0.5
  return { onTime, late, last, mismatch }
}

// Read the customer's documents together. Check linked records before showing
// a payment history or sharing an external statement.
export function readCustomerBook(id: number) {
  return db.transaction('r', [db.customers, db.sales, db.payments, db.returns, db.suppliers, db.purchases,
    db.expenses, db.cashMovements, db.adjustments, db.variants, db.products, db.syncState, db.settings], async () => {
    const [profile, sales, payments, returns] = await Promise.all([
      db.customers.get(id),
      db.sales.where('customerId').equals(id).filter(s => !s.deleted && !s.expenseCreditorId && !s.lenderAction).toArray(),
      db.payments.where('[partyType+partyId]').equals(['customer', id]).filter(p => !p.deleted).toArray(),
      db.returns.where('kind').equals('customer').filter(r => !r.deleted && r.partyId === id).toArray()
    ])
    if (!profile || profile.deleted || returns.some(r => r.conflictReason) || payments.some(p => p.correctedByUuid)) return null
    const direct = new Set<string>(), goods = new Set<string>()
    for (const sale of sales) {
      if (sale.directTrade) direct.add(sale.directTrade.uuid)
      if (sale.goodsReceiptChild) goods.add(sale.goodsReceiptChild.receiptUuid)
    }
    for (const p of payments) {
      if (p.directPayment) direct.add(p.directPayment.tradeUuid)
      if (p.goodsReceipt) goods.add(p.goodsReceipt.receiptUuid)
    }
    for (const uuid of direct) {
      const state = await loadDirectTrade(uuid)
      // Cancellation reverses the sale, but leaves real payments on the customer's account.
      if (state.status !== 'ready' && !(state.status === 'cancelled' && state.sale?.deleted)) return null
    }
    if (goods.size) {
      const [anchors, adjustments, linked, cashMovements, customers, variants, products, syncConflicts] = await Promise.all([
        db.payments.toArray(), db.adjustments.toArray(), db.sales.toArray(), db.cashMovements.toArray(),
        db.customers.toArray(), db.variants.toArray(), db.products.toArray(),
        db.syncState.filter(row => row.key.startsWith('goodsReceiptConflict:')).toArray()
      ])
      const rows = { payments: anchors, adjustments, sales: linked, cashMovements, customers, variants, products, syncConflicts }
      for (const uuid of goods) if (reviewCustomerGoodsReceipt(uuid, rows).status !== 'ready') return null
    }
    const [customer] = currentPromises([profile], sales, payments, returns)
    return { customer, sales, payments, returns }
  })
}
