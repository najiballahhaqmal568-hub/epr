import { db, type Product, type Variant, type Purchase, type Sale, type ReturnDoc, type Adjustment } from '../db'
import { addCalendarDays, startOfDay } from './format'
import { returnableQtys } from './returns'
import { normalizeSearch } from './search'

type StockBooks = {
  products: Product[]
  variants: Variant[]
  purchases: Purchase[]
  sales: Sale[]
  returns: ReturnDoc[]
  adjustments: Adjustment[]
}

export function readInventorySales(today: number) {
  return db.transaction('r', [db.products, db.variants, db.purchases, db.sales, db.returns, db.adjustments], async () => {
    const [products, variants, purchases, sales, returns, adjustments] = await Promise.all([
      db.products.filter(p => !p.deleted).toArray(), db.variants.toArray(), db.purchases.toArray(),
      db.sales.toArray(), db.returns.toArray(), db.adjustments.toArray()
    ])
    return inventorySales({ products, variants, purchases, sales, returns, adjustments }, today)
  })
}

export type StockLine = {
  variant: Variant
  name: string
  lastSale: number
  receipt: number
  days: number | null
  sold: number
  incoming: number
  need: number
  value: number
  uncertain: boolean
}

export function stockTotals(rows: StockLine[]) {
  return rows.reduce((sum, row) => ({
    pairs: sum.pairs + row.variant.stockQty,
    value: sum.value + row.value,
    unpriced: sum.unpriced + (row.variant.purchasePrice > 0 ? 0 : row.variant.stockQty)
  }), { pairs: 0, value: 0, unpriced: 0 })
}

function rankBy(rows: StockLine[], field: 'size' | 'color') {
  const counts = new Map<string, { label: string; qty: number }>()
  for (const row of rows) {
    const label = row.variant[field].trim() || 'نامعلوم'
    const key = normalizeSearch(label)
    const item = counts.get(key) ?? { label, qty: 0 }
    item.qty += row.sold
    counts.set(key, item)
  }
  return [...counts.values()].sort((a, b) => b.qty - a.qty || a.label.localeCompare(b.label, 'fa'))
}

/** Demand is the number of pairs customers kept from ordinary warehouse invoices. */
export function inventorySales(books: StockBooks, date: number) {
  const today = startOfDay(date)
  const from = addCalendarDays(today, -29)
  const until = addCalendarDays(today, 1)
  const products = new Map(books.products.filter(p => !p.deleted).map(p => [p.id, p]))
  const byId = new Map<number, StockLine>()
  const merged = new Map<string, StockLine>()
  const rows: StockLine[] = []
  for (const v of books.variants) {
    const p = products.get(v.productId)
    if (!p || v.deleted || !v.id) continue
    const row: StockLine = {
      variant: v, name: p.brand ? p.name + ' · ' + p.brand : p.name,
      lastSale: 0, receipt: v.lastPurchaseAt && v.lastPurchaseAt < until ? v.lastPurchaseAt : 0,
      days: null, sold: 0, incoming: 0, need: 0, uncertain: false,
      value: v.purchasePrice > 0 ? v.stockQty * v.purchasePrice : 0
    }
    rows.push(row)
    byId.set(v.id, row)
    for (const uuid of v.mergedVariantUuids ?? []) merged.set(uuid, row)
  }
  // Old invoices retain their original variant IDs even after two sizes are combined.
  for (const v of books.variants) {
    const target = v.deleted && v.uuid && merged.get(v.uuid)
    if (target && v.id) byId.set(v.id, target)
  }

  for (const p of books.purchases) {
    if (p.deleted || p.directTrade || p.date >= until) continue
    for (const line of p.lines) {
      const row = byId.get(line.variantId)
      if (!row || line.qty <= 0) continue
      if (p.received === false) row.incoming += line.qty
      else {
        const arrived = p.receivedAt ?? p.date
        if (arrived < until) row.receipt = Math.max(row.receipt, arrived)
      }
    }
  }
  // Opening stock and receipts without a purchase can have only an adjustment.
  const fallback = new Map<StockLine, number>()
  for (const a of books.adjustments) {
    const row = byId.get(a.variantId)
    if (row && !a.deleted && !a.countHeld && a.qtyChange > 0 && a.date < until) {
      fallback.set(row, Math.max(fallback.get(row) ?? 0, a.date))
    }
  }

  const invoices = books.sales.filter(s => !s.deleted && s.date < until && !s.directTrade &&
    !s.goodsReceiptChild && !s.lenderAction && !s.expenseCreditorId)
  const invoiceIds = new Set(invoices.map(s => s.id))
  const returns = new Map<number, ReturnDoc[]>()
  for (const r of books.returns) {
    if (r.deleted || r.kind !== 'customer' || r.conflictReason || r.date >= until) continue
    if (r.refId === undefined || !invoiceIds.has(r.refId)) {
      if (r.date >= from) for (const line of r.lines) {
        const row = byId.get(line.variantId)
        if (row) row.uncertain = true
      }
      continue
    }
    const group = returns.get(r.refId) ?? []
    group.push(r)
    returns.set(r.refId, group)
  }
  for (const sale of invoices) {
    const prior = returns.get(sale.id!)
    const retained = prior && returnableQtys(sale, prior)
    sale.lines.forEach((line, i) => {
      const row = byId.get(line.variantId)
      const qty = retained?.[i] ?? line.qty
      if (!row || qty <= 0) return
      row.lastSale = Math.max(row.lastSale, sale.date)
      if (sale.date >= from) row.sold += qty
    })
  }

  let undated = 0
  const slow: StockLine[] = []
  const popular: StockLine[] = []
  const models = new Map<number, { name: string; id: number; sold: number; rows: StockLine[] }>()
  for (const row of rows) {
    const { stockQty, productId } = row.variant
    row.receipt ||= fallback.get(row) ?? 0
    const since = Math.max(row.receipt, row.lastSale)
    if (stockQty > 0) {
      // Local midnights and rounding preserve calendar-day boundaries across DST.
      if (since > 0) row.days = Math.round((today - startOfDay(since)) / 86400000)
      else undated += stockQty
      if (row.days !== null && row.days >= 30) slow.push(row)
    }
    if (!row.sold) continue
    popular.push(row)
    if (!row.uncertain && stockQty >= 0) row.need = Math.max(0, row.sold - stockQty - row.incoming)
    const model = models.get(productId) ?? { name: row.name, id: productId, sold: 0, rows: [] }
    model.sold += row.sold
    model.rows.push(row)
    models.set(productId, model)
  }
  slow.sort((a, b) => b.days! - a.days! || b.value - a.value)
  const groups = [30, 60, 90].map(min => {
    const items = slow.filter(r => r.days! >= min && (min === 90 || r.days! < min + 30))
    return { min, items, ...stockTotals(items) }
  })
  const ranked = [...models.values()].sort((a, b) => b.sold - a.sold || a.name.localeCompare(b.name, 'fa'))
  for (const model of ranked) model.rows.sort((a, b) => b.sold - a.sold)
  const buy = popular.filter(r => r.need > 0).sort((a, b) => b.need - a.need || b.sold - a.sold)
  return {
    today, from, slow, groups, totals: stockTotals(slow), undated, models: ranked, buy,
    sizes: rankBy(popular, 'size'), colors: rankBy(popular, 'color'),
    sold: popular.reduce((n, r) => n + r.sold, 0),
    uncertain: rows.filter(r => r.uncertain).length,
    negative: rows.filter(r => r.variant.stockQty < 0).length
  }
}

export type InventorySales = ReturnType<typeof inventorySales>
