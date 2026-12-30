import type { Payment } from '../db'
import type { DirectTradeState } from './directTradeState'

export interface DirectReceiptModel {
  date: number
  customerName: string
  lines: ReadonlyArray<{ productName: string; size: string; color: string; qty: number; unitPrice: number }>
  total: number
  settled: number
  remaining: number
}

export function directReceiptModel(state: DirectTradeState): DirectReceiptModel {
  if (state.status !== 'ready' || !state.sale?.directLines) throw new Error('رسید فقط برای معاملهٔ مستقیم کامل و بدون تعارض ساخته می‌شود.')
  return {
    date: state.sale.date,
    customerName: state.sale.customerName ?? '',
    lines: state.sale.directLines.map(({ productName, size, color, qty, unitPrice }) => ({ productName, size, color, qty, unitPrice })),
    total: state.totals.sale,
    settled: state.totals.sale - state.balances.customerRemaining,
    remaining: state.balances.customerRemaining
  }
}

export interface DirectPeriodSummary {
  sales: number; purchases: number; profit: number; pairs: number
  customerCash: number; customerDirect: number; supplierCash: number; incomplete: number
}

/**
 * Ordinary debt receipts only; direct routes are reported separately and D never enters cash.
 * Negative customer documents (previous debt, freight debt, till shortage charged to a person) raise the
 * debt — they are not money collected, so they are left out.
 */
export function isCustomerCashReceipt(p: Payment): boolean {
  return p.partyType === 'customer' && !p.deleted && p.amount > 0 && !p.directPayment && !p.goodsReceipt &&
    !p.shipping && !p.consumption && !p.correctedByUuid && (p.via === undefined || p.via === 'cash')
}

export function isCustomerGoodsReceipt(p: Payment, ready: ReadonlySet<string>): boolean {
  return p.partyType === 'customer' && !p.deleted && !p.correctedByUuid &&
    ((!!p.consumption && p.via === 'goods' && p.cashDelta === 0) ||
     (p.goodsReceipt?.status === 'active' && ready.has(p.goodsReceipt.receiptUuid)))
}

export function ordinaryCustomerCollections(payments: Payment[]): number {
  return payments.filter(isCustomerCashReceipt).reduce((sum, payment) => sum + payment.amount, 0)
}

export function customerGoodsReceiptSettlements(payments: Payment[], readyReceiptUuids: ReadonlySet<string>): number {
  return payments.filter(p => isCustomerGoodsReceipt(p, readyReceiptUuids)).reduce((sum, payment) => sum + payment.amount, 0)
}

export function directPeriodSummary(states: DirectTradeState[], from: number, to: number): DirectPeriodSummary {
  const out: DirectPeriodSummary = { sales: 0, purchases: 0, profit: 0, pairs: 0, customerCash: 0, customerDirect: 0, supplierCash: 0, incomplete: 0 }
  const within = (date: number) => date >= from && date <= to
  for (const state of states) {
    const baseDate = state.sale?.date ?? state.purchase?.date
    if ((state.status === 'incomplete' || state.status === 'conflict') && baseDate !== undefined && within(baseDate)) out.incomplete++
    if (state.status === 'ready' && state.sale && within(state.sale.date)) {
      out.sales += state.totals.sale; out.purchases += state.totals.cost; out.profit += state.totals.profit; out.pairs += state.totals.pairs
    }
    for (const payment of state.payments) {
      if (!within(payment.date)) continue
      if (payment.directPayment?.route === 'customerCash') out.customerCash += payment.amount
      else if (payment.directPayment?.route === 'customerToSupplier') out.customerDirect += payment.amount
      else if (payment.directPayment?.route === 'supplierPayment') out.supplierCash += payment.cashDelta === undefined ? 0 : Math.max(0, -payment.cashDelta)
    }
  }
  return out
}
