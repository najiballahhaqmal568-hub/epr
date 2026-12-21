import { db, type SaleLine, type Variant } from '../db'
import { syncNow } from './sync'

type Quantities = ReadonlyMap<number, number>

export function checkoutQuantities(lines: readonly SaleLine[]) {
  const quantities = new Map<number, number>()
  for (const line of lines) quantities.set(line.variantId, (quantities.get(line.variantId) ?? 0) + line.qty)
  return quantities
}

export function takesLastStock(quantities: Quantities, variants: readonly Variant[]) {
  return variants.some(v => v.id !== undefined && v.stockQty > 0 && quantities.get(v.id) === v.stockQty)
}

export async function linkedCheckoutShop() {
  const profile = (await db.settings.get('cachedProfile'))?.value as { shop_id?: string } | undefined
  return profile?.shop_id || ((await db.syncState.get('cloudShopId'))?.value as string | undefined)
}

const changed = 'موجودی تغییر کرده است. سبد را دوباره بررسی کنید.'
const offline = 'برای ثبت آخرین جوره به انترنت وصل شوید. هنوز چیزی ثبت نشده است.'

async function refreshStock() {
  if (!navigator.onLine) throw new Error(offline)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    // A slow sync may finish later, but must never submit the cart after timeout.
    await Promise.race([
      syncNow(true),
      new Promise<never>((_, reject) => { timer = setTimeout(reject, 20000) })
    ])
  } catch {
    throw new Error('همگام‌سازی کامل نشد. چیزی ثبت نشده است. پس از همگام‌سازی دوباره کوشش کنید.')
  } finally {
    clearTimeout(timer)
  }
}

// This is a checkout rule, not a sync replay rule. Preserve every real sale
// received from another phone, even if two sellers checked out concurrently.
export async function commitStockCheckout<T>(
  lines: readonly SaleLine[], variants: readonly Variant[] | undefined, commit: () => Promise<T>
): Promise<T> {
  const shop = await linkedCheckoutShop()
  if (!shop) return commit()
  if (!variants) throw new Error(changed)
  const qty = checkoutQuantities(lines)
  const selected = variants.filter(v => v.id !== undefined && qty.has(v.id))
  if (selected.length !== qty.size) throw new Error(changed)
  const generation = (await db.syncState.get('restoreGeneration'))?.value
  const refresh = takesLastStock(qty, selected)
  if (refresh) await refreshStock()

  // Keep the final stock check and each existing posting transaction under
  // the same IndexedDB lock. The network request must stay outside this lock.
  const result = await db.transaction('rw', [
    db.variants, db.syncState, db.settings, db.sales, db.customers, db.cashMovements,
    db.payments, db.expenses, db.expenseCategories, db.suppliers, db.returns, db.adjustments
  ], async () => {
    const currentShop = (await db.syncState.get('cloudShopId'))?.value
    if (await linkedCheckoutShop() !== shop || (currentShop && currentShop !== shop) || (generation !== undefined &&
        generation !== (await db.syncState.get('restoreGeneration'))?.value)) throw new Error(changed)
    const current = await db.variants.bulkGet(selected.map(v => v.id!))
    for (const [i, v] of current.entries()) {
      const requested = qty.get(selected[i].id!)!
      if (!v || v.deleted || v.uuid !== selected[i].uuid || v.stockQty < requested ||
          (!refresh && v.stockQty === requested)) throw new Error(changed)
    }
    if (refresh && !navigator.onLine) throw new Error(offline)
    return commit()
  })
  // A failed upload after commit is retryable sync work, never a failed sale.
  if (refresh) void syncNow()
  return result
}
