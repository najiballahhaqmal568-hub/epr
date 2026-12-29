import { db, type Purchase, type PurchaseLine } from '../db'
import { addPurchase, addVariant } from './ops'

export type SimpleStock = {
  name: string
  qty: number
  cost: number
  retail: number
  wholesale: number
  photo?: string
}

export type PurchaseEntry = PurchaseLine & { newItem?: SimpleStock }

// A model sold by total pairs still uses one real inventory ID. No size or
// colour is invented, and existing variants are never combined.
async function createItem(item: SimpleStock, opening: number) {
  const productId = await db.products.add({ name: item.name, photo: item.photo, createdAt: Date.now() })
  if (productId === undefined) throw new Error('ثبت جنس ممکن نشد.')
  return addVariant({
    productId, size: '', color: '', purchasePrice: item.cost, retailPrice: item.retail,
    wholesalePrice: item.wholesale, stockQty: opening, lowStock: 2
  }, item.name)
}

export function addSimpleOpening(item: SimpleStock) {
  return db.transaction('rw', [db.products, db.variants, db.adjustments, db.sales, db.purchases, db.returns],
    () => createItem(item, item.qty))
}

// Draft IDs are local to the form. Only create the product when the purchase
// is posted. A rejected or cancelled invoice must not leave an empty model.
export function postPurchase(purchase: Omit<Purchase, 'lines'> & { lines: PurchaseEntry[] }) {
  if (!purchase.lines.some(line => line.newItem)) return addPurchase(purchase)
  return db.transaction('rw', [db.products, db.variants, db.adjustments, db.sales, db.purchases, db.returns,
    db.suppliers, db.cashMovements], async () => {
    const lines: PurchaseLine[] = []
    for (const { newItem, ...line } of purchase.lines) {
      if (newItem) {
        if (!Number.isSafeInteger(line.unitCost) || line.unitCost <= 0) throw new Error('قیمت خرید جنس تازه را درست بنویسید.')
        line.variantId = await createItem({ ...newItem, cost: line.unitCost }, 0)
      }
      lines.push(line)
    }
    return addPurchase({ ...purchase, lines })
  })
}
