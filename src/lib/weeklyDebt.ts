import { db, type Customer, type Payment, type ReturnDoc, type Sale } from '../db'
import { readyGoodsReceipts } from './customerCollections'
import { isCustomerCashReceipt, isCustomerGoodsReceipt } from './directTradeReports'
import { effectsOf } from './effects'
import { shopDay, shopWeekStart } from './paymentPromise'

const day = 86400000
export const otherLabels = {
  opening: 'ثبت قرض قبلی',
  returned: 'کفش برگشتی',
  rent: 'انتقال به کرایه',
  shipping: 'کرایهٔ انتقال جنس',
  directSale: 'فروش مستقیم',
  directCash: 'رسید نقدی معاملهٔ مستقیم',
  directSupplier: 'پرداخت مشتری به فروشنده',
  advance: 'تغییر پیش‌پرداخت مشتریان',
  pending: 'سند کفش تأییدنشده',
  other: 'سایر تغییرات حساب'
}
type Category = 'credit' | 'cash' | 'goods' | keyof typeof otherLabels
interface Entry { label: string; amount: number; date?: number; note?: string }
interface Ledger {
  customers: Customer[]; sales: Sale[]; payments: Payment[]; returns: ReturnDoc[]; ready: ReadonlySet<string>
}

function paymentCategory(p: Payment, ready: ReadonlySet<string>): Category {
  if (isCustomerCashReceipt(p)) return 'cash'
  if (isCustomerGoodsReceipt(p, ready)) return 'goods'
  if (p.goodsReceipt) return 'pending'
  if (p.shipping) return 'shipping'
  if (p.rentOffset) return 'rent'
  if (p.directPayment) return p.directPayment.route === 'customerCash' ? 'directCash' : 'directSupplier'
  return p.via === 'opening' ? 'opening' : 'other'
}

export type DebtBook = 'all' | Customer['type']

export function weeklyDebt(data: Ledger, today: number, weeksAgo: number, book: DebtBook = 'all') {
  const start = shopWeekStart(today) - weeksAgo * 7 * day
  const end = Math.min(today, start + 6 * day)
  // Receipts and balances belong to the customer's book, even if a sale used another price list.
  const customers = data.customers.filter(c => !c.deleted && (book === 'all' || (c.type ?? 'retail') === book))
  const accounts = new Map(customers.map(c =>
    [c.id!, { name: c.name, closing: c.balance, movement: 0 }]))
  const entries = new Map<Category, Entry[]>()
  function add(key: Category, entry: Entry) {
    if (!entries.has(key)) entries.set(key, [])
    entries.get(key)!.push(entry)
  }

  // Undo later postings first, including future-dated ones. The remaining
  // movement takes each customer's opening balance to their closing balance.
  function post(table: 'sales' | 'payments' | 'returns', doc: Sale | Payment | ReturnDoc, key: Category, note?: string) {
    if (doc.deleted || !Number.isFinite(doc.date) || doc.date <= 0) return
    // Skip older history before formatting time zones. Keep the full boundary day.
    if (doc.date < start - day) return
    const date = shopDay(doc.date)
    if (date < start) return
    for (const effect of effectsOf(table, doc)) {
      if (effect.table !== 'customers') continue
      const account = accounts.get(effect.id!)
      if (!account) continue
      if (date > end) {
        account.closing -= effect.delta
        continue
      }
      account.movement += effect.delta
      const amount = key === 'cash' || key === 'goods' ? -effect.delta : effect.delta
      add(key, { label: account.name, date, amount, note })
    }
  }

  for (const s of data.sales) {
    const pending = s.goodsReceiptChild && !data.ready.has(s.goodsReceiptChild.receiptUuid)
    post('sales', s, pending ? 'pending' : s.directTrade ? 'directSale' : 'credit')
  }
  for (const p of data.payments) {
    if (p.partyType !== 'customer') continue
    const key = paymentCategory(p, data.ready)
    post('payments', p, key, key === 'cash' ? 'نقد' : key === 'goods' ? p.consumption?.item || 'کفش' : undefined)
  }
  for (const r of data.returns) if (r.kind === 'customer') post('returns', r, 'returned')

  let opening = 0, closing = 0
  const changes: Entry[] = []
  for (const account of accounts.values()) {
    const before = account.closing - account.movement
    // An advance on one account cannot pay another customer's debt.
    const first = Math.max(0, before), last = Math.max(0, account.closing)
    opening += first
    closing += last
    const advance = last - first - account.movement
    if (advance) add('advance', { label: account.name, amount: advance })
    if (first !== last) changes.push({ label: account.name, amount: last - first })
  }
  const sum = (lines: Entry[]) => lines.reduce((total, line) => total + line.amount, 0)
  function group(...keys: Category[]) {
    const lines = keys.flatMap(k => entries.get(k) ?? []).sort((a,b) => (b.date ?? 0) - (a.date ?? 0))
    return { lines, total: sum(lines) }
  }
  const other = (Object.keys(otherLabels) as (keyof typeof otherLabels)[]).filter(k => entries.has(k))
    .map(k => ({ label: otherLabels[k], ...group(k) }))
  return { start, end, opening, closing, change: closing - opening, changes, credit: group('credit'),
    received: group('cash', 'goods'), cash: sum(entries.get('cash') ?? []), goods: sum(entries.get('goods') ?? []),
    other, pending: entries.has('pending') }
}

export function readDebtLedger() {
  return db.transaction('r', [db.customers, db.sales, db.payments, db.returns, db.adjustments,
    db.cashMovements, db.variants, db.products, db.syncState], async () => {
    const [customers, sales, payments, returns] = await Promise.all([
      db.customers.toArray(), db.sales.toArray(), db.payments.toArray(), db.returns.toArray()
    ])
    const ready = await readyGoodsReceipts(payments, customers, false, sales)
    return { customers, sales, payments, returns, ready }
  })
}
