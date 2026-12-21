import { db, type Customer, type Expense, type Sale } from '../db'
import { addCalendarDays, startOfDay } from './format'
import { effectsOf } from './effects'
import { unresolved } from './countConflicts'
import { expenseCashPaid } from './ops'

export function overdueAccounts(customers: Customer[], today: number) {
  return customers.filter(c => !c.deleted && c.balance > 0 && c.promiseDate && c.promiseDate < today)
    .map(customer => ({
      customer,
      // Round the distance between local midnights across clock changes.
      days: Math.round((today - startOfDay(customer.promiseDate!)) / 86400000)
    }))
    .sort((a, b) => b.days - a.days || b.customer.balance - a.customer.balance)
}

type Flag =
  | { kind: 'loss'; sale: Sale; cost: number; date: number }
  | { kind: 'repeat'; expense: Expense; previous: Expense; date: number }
  | { kind: 'large'; expense: Expense; median: number; samples: number; date: number }

export function unusualActivity(sales: Sale[], expenses: Expense[], today: number): Flag[] {
  const from = addCalendarDays(today, -29)
  const to = addCalendarDays(today, 1)
  const history = addCalendarDays(from, -90)
  const flags: Flag[] = []
  for (const sale of sales) {
    if (sale.deleted || sale.date < from || sale.date >= to || sale.directTrade || sale.goodsReceiptChild ||
        sale.lenderId || sale.expenseCreditorId || !sale.lines.length) continue
    // Use frozen invoice costs only. Current catalog prices can change later.
    if (!sale.lines.every(line => Number.isFinite(line.unitCost) && line.unitCost! >= 0)) continue
    const cost = sale.lines.reduce((n, line) => n + line.qty * line.unitCost!, 0)
    if (Math.round(cost) > sale.total) flags.push({ kind: 'loss', sale, cost: Math.round(cost), date: sale.date })
  }
  const baseline = new Map<string, number[]>()
  const last = new Map<string, Expense>()
  const rows = expenses.filter(e => !e.deleted && !e.correctedByUuid && !e.shopClosed && !e.shippingPaymentUuid &&
    e.type === 'business' && e.amount > 0 && e.date >= history && e.date < to).sort((a, b) => a.date - b.date)
  const category = (e: Expense) => e.categoryId == null ? e.categoryName.trim() : '#' + e.categoryId
  for (const e of rows) {
    if (e.date >= from) break
    const key = category(e)
    const amounts = baseline.get(key) ?? []
    amounts.push(e.amount)
    baseline.set(key, amounts)
  }
  for (const amounts of baseline.values()) amounts.sort((a, b) => a - b)
  for (const expense of rows) {
    const { date, amount } = expense
    if (date < from - 300000) continue
    const key = JSON.stringify([category(expense), amount, expenseCashPaid(expense), expense.creditorId,
      expense.creditorName?.trim(), expense.box, expense.note?.trim() || '', expense.by])
    const previous = last.get(key)
    last.set(key, expense)
    if (date < from) continue
    if (previous && date - previous.date <= 300000) {
      flags.push({ kind: 'repeat', expense, previous, date })
    }
    const values = baseline.get(category(expense))
    if (values && values.length >= 5) {
      const mid = Math.floor(values.length / 2)
      const median = (values[mid] + values[Math.floor((values.length - 1) / 2)]) / 2
      if (amount > 3 * median) flags.push({ kind: 'large', expense, median, samples: values.length, date })
    }
  }
  return flags.sort((a, b) => b.date - a.date)
}

type Movement = { kind: 'sales' | 'purchases' | 'adjustments' | 'returns'; id: number; date: number; qty: number }

// Only read the ledger while the dashboard is open. One local snapshot keeps
// the stored quantities and the source documents consistent during sync.
export function readFinancialHealth(today: number) {
  return db.transaction('r', [db.products, db.variants, db.customers, db.sales, db.purchases,
    db.adjustments, db.returns, db.expenses], async () => {
    const [products, variants, customers, sales, purchases, adjustments, returns, expenses] = await Promise.all([
      db.products.toArray(), db.variants.toArray(), db.customers.toArray(), db.sales.toArray(),
      db.purchases.toArray(), db.adjustments.toArray(), db.returns.toArray(),
      db.expenses.where('date').aboveOrEqual(addCalendarDays(today, -119)).toArray()
    ])
    const names = new Map(products.map(p => [p.id, p.name]))
    const held = new Map<number, number[]>()
    for (const row of unresolved(adjustments)) {
      if (!('variantId' in row) || !row.countEvidence) continue
      const counts = held.get(row.variantId) ?? []
      counts.push(row.countEvidence.counted)
      held.set(row.variantId, counts)
    }
    const computed = new Map<number, number>()
    const movements = new Map<number, Movement[]>()
    const documents = { sales, purchases, adjustments, returns }
    for (const kind of ['sales', 'purchases', 'adjustments', 'returns'] as const) {
      for (const doc of documents[kind]) {
        if (doc.deleted || doc.countHeld) continue
        for (const effect of effectsOf(kind, doc)) {
          if (effect.table !== 'variants' || effect.id === undefined) continue
          const id = effect.id
          computed.set(id, (computed.get(id) ?? 0) + effect.delta)
          const list = movements.get(id) ?? []
          list.push({ kind, id: doc.id!, date: doc.date, qty: effect.delta })
          movements.set(id, list)
        }
      }
    }
    const stock = variants.filter(v => !v.deleted).flatMap(v => {
      const expected = computed.get(v.id!) ?? 0
      const counts = held.get(v.id!) ?? []
      if (v.stockQty >= 0 && Math.abs(v.stockQty - expected) < 0.5 && !counts.length) return []
      return [{
        variant: v, expected, counts, name: names.get(v.productId) ?? v.sku ?? 'جنس',
        recent: (movements.get(v.id!) ?? []).sort((a,b) => b.date - a.date).slice(0,5)
      }]
    }).sort((a,b) => a.variant.stockQty - b.variant.stockQty)
    return { stock, debt: overdueAccounts(customers, today), activity: unusualActivity(sales, expenses, today), checked: Date.now() }
  })
}

export type HealthReport = Awaited<ReturnType<typeof readFinancialHealth>>
