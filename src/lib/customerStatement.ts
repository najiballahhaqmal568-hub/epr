import { effectsOf } from './effects'
import { commercialSaleLines } from './commercialLines'
import { faDigits, fmtDateShort, fmtMoney, fmtNum } from './format'
import { promiseLabel } from './paymentPromise'
import type { CustomerBook } from './customerBook'
import type { StatementDocument } from './partnerStatementDocument'

type Section = StatementDocument['sections'][number]
type Line = Section['rows'][number]
const amount = (label: string, n: number): Line => ({ label, value: fmtMoney(n) })
const balance = (n: number): Line => ({
  label: n < 0 ? 'پیش‌پرداخت باقی‌مانده' : n === 0 ? 'حساب تصفیه است' : 'باقی قرض',
  value: fmtMoney(Math.abs(n)), strong: true
})

function items(lines: ReadonlyArray<{ productName: string; size: string; color: string; qty: number }>): Line[] {
  return lines.map(l => ({
    label: [l.productName, faDigits(l.size), l.color].filter(Boolean).join(' · '),
    value: fmtNum(l.qty) + ' جوره'
  }))
}

// Only explicitly customer-facing fields may enter the PDF. Ledger notes can
// contain staff comments, costs, other parties or a reason for a correction.
export function customerStatement(book: CustomerBook, today: number): StatementDocument | null {
  const { customer: c, sales, payments, returns } = book
  const events: { date: number; delta: number; section: Section }[] = []
  const change = (table: 'sales' | 'payments' | 'returns', source: unknown) =>
    effectsOf(table, source).find(e => e.table === 'customers' && e.id === c.id)?.delta ?? 0
  let rent = 0, purchases = 0, paid = 0, receipts = 0, returned = 0, refund = 0, previous = 0, freight = 0
  for (const s of sales) {
    if (s.deleted || s.customerId !== c.id || s.directTrade?.status === 'cancelled') continue
    const delta = change('sales', s)
    const lines = commercialSaleLines(s)
    const rows = items(lines)
    lines.forEach((l, i) => { rows[i].value += ' × ' + fmtMoney(l.unitPrice) })
    if (s.discount) rows.push(amount('تخفیف', s.discount))
    rows.push(amount('مجموع خرید', s.total), amount('پرداخت هنگام خرید', s.total - delta))
    if (delta > 0) rows.push(amount('قرض این خرید', delta))
    purchases += s.total
    paid += s.total - delta
    events.push({ date: s.date, delta, section: { heading: s.directTrade ? 'خرید مستقیم' : 'خرید', rows } })
  }
  for (const p of payments) {
    if (p.deleted || p.partyType !== 'customer' || p.partyId !== c.id) continue
    const delta = change('payments', p)
    const rows: Line[] = []
    let heading: string
    if (p.rentOffset) {
      heading = 'انتقال به کرایه'
      rent -= delta
      rows.push(amount('کسر از قرض', -delta))
    } else if (p.shipping) {
      heading = 'کرایهٔ بار'
      freight += delta
      rows.push(amount('سهم مشتری', p.shipping.customerShare), amount('پرداخت کرایه', p.shipping.received), amount('قرض کرایه', delta))
    } else if (delta > 0) {
      heading = p.via === 'opening' ? 'قرض قبلی' : 'افزایش قرض'
      previous += delta
      rows.push(amount(heading, delta))
    } else {
      heading = p.consumption ? 'رسید جنس · ' + p.consumption.item : p.goodsReceipt ? 'رسید جنس' : p.directPayment?.route === 'customerToSupplier' ? 'پرداخت مستقیم به فروشنده' : 'رسید پول'
      if (p.goodsReceipt) rows.push(...items(p.goodsReceipt.snapshot.lines))
      receipts -= delta
      rows.push(amount('مبلغ رسید', -delta))
    }
    events.push({ date: p.date, delta, section: { heading, rows } })
  }
  for (const r of returns) {
    if (r.deleted || r.kind !== 'customer' || r.partyId !== c.id || r.conflictReason) continue
    const delta = change('returns', r)
    const label = r.settlement === 'reduceDebt' ? 'کسر از قرض' : r.settlement === 'cashRefund' ? 'پول پس داده شد' : 'بدون تغییر قرض'
    returned -= delta
    if (r.settlement === 'cashRefund') refund += r.amount
    events.push({ date: r.date, delta, section: { heading: 'برگشتی', rows: [...items(r.lines), amount(label, r.amount)] } })
  }
  events.sort((a, b) => a.date - b.date)
  let running = 0
  const sections = events.map(({ date, delta, section }) => {
    running += delta
    section.rows.push(balance(running))
    return { ...section, heading: section.heading + ' · ' + fmtDateShort(date) }
  })
  if (!Number.isFinite(running) || Math.abs(running - c.balance) > 0.5) return null
  const summary = [amount('مجموع خرید پس از تخفیف', purchases), amount('پرداخت هنگام خرید', paid)]
  if (previous) summary.push(amount('قرض قبلی و افزایش‌های دیگر', previous))
  if (rent) summary.push(amount('کسر از قرض بابت کرایه', rent))
  if (freight) summary.push(amount('باقی کرایهٔ بار', freight))
  summary.push(amount('رسید پول و جنس بابت قرض', receipts), amount('برگشتی کسرشده از قرض', returned))
  if (refund) summary.push(amount('برگشتی با بازپرداخت نقدی', refund))
  summary.push(balance(c.balance))
  if (c.balance > 0 && c.promiseDate) summary.push({ label: 'وعدهٔ پرداخت', value: promiseLabel(c.promiseDate) })
  return {
    title: 'صورت‌حساب ' + c.name, period: 'تمام اسناد ثبت‌شده · تاریخ تهیه ' + fmtDateShort(today),
    note: 'مبلغ‌ها به افغانی است. برگشتی نقدی دوباره از قرض کم نمی‌شود.',
    sections: [{ heading: 'خلاصهٔ حساب', rows: summary }, ...sections]
  }
}
