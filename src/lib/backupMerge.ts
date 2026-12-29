import { db, makeSku, SYNC_TABLES, writeAsRemote, type SyncTable, type SyncStateRow, type CashMovementType } from '../db'
import { applyEffectList, effectsOf, type DocTable, type Effect } from './effects'
import { applyRebuiltCosts } from './costing'

type Row = Record<string, unknown>
type Backup = Partial<Record<SyncTable | 'candidates' | 'settings', Row[]>>
const invalid = () => new Error('شناسه یا پیوند سند در بکاپ درست نیست. ادغام انجام نشد و معلومات فعلی محفوظ است.')
const references: Partial<Record<CashMovementType, SyncTable>> = {
  sale: 'sales', purchase: 'purchases', landing: 'purchases', refund: 'returns',
  expense: 'expenses', homeExpense: 'expenses', personalExpense: 'expenses', withdrawal: 'expenses',
  customerPayment: 'payments', supplierPayment: 'payments', loanIn: 'payments', loanRepay: 'payments',
  lenderCashLoan: 'payments', expenseCreditorReceipt: 'payments'
}

export async function hasShopRecords(): Promise<boolean> {
  for (const table of SYNC_TABLES) {
    if (table !== 'expenseCategories' && await db.table(table).count()) return true
  }
  return !!(await db.candidates.count() || await db.expenseCategories.filter(c => !c.isDefault || !!c.dailyEnabled || !!c.deleted).first())
}

// Called inside the import transaction. Never match devices by numeric ID.
// Newly added masters already hold their snapshot balances. Only existing
// masters need the incremental effects of documents missing from this device.
export async function mergeShopRecords(data: Backup, conflicts: SyncStateRow[], excluded: Set<string>) {
  const ids = new Map<SyncTable, Map<number, number>>()
  const added = new Map<SyncTable, Set<number>>()
  const effects: Effect[] = []
  const remap = (row: Row, field: string, table: SyncTable) => {
    if (row[field] == null) return
    const id = ids.get(table)?.get(row[field] as number)
    if (id === undefined) throw invalid()
    row[field] = id
  }
  // Cash movement references can point to returns, so resolve them last.
  const order: SyncTable[] = [...SYNC_TABLES.filter(t => t !== 'cashMovements'), 'cashMovements']
  for (const table of order) {
    const rows = data[table] ?? []
    if (!Array.isArray(rows)) throw invalid()
    const mapping = new Map<number, number>()
    const inserted = new Set<number>()
    ids.set(table, mapping)
    added.set(table, inserted)
    const key = `mergeRows:${table}`
    const pending = new Set((await db.syncState.get(key))?.value as string[] | undefined)
    const seen = new Set<string>()
    for (const row of rows) {
      const { uuid, id } = row
      if (typeof uuid !== 'string' || !uuid || seen.has(uuid) ||
          typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || mapping.has(id)) throw invalid()
      seen.add(uuid)
      const existing = await db.table(table).where('uuid').equals(uuid).first()
      if (existing) {
        // Insert-only merge cannot take a reversal while skipping its parent
        // tombstone. Abort the entire transaction, including earlier inserts.
        const financial = ['sales','purchases','payments','expenses','returns','cashMovements','adjustments'].includes(table)
        const differs = ['amount','total','paid','cashPaid','creditAmount','qtyChange','correctedByUuid','correctionOfUuid']
          .some(k => (row[k] ?? null) !== (existing[k] ?? null))
        if (table === 'payments' && (row.rentOffset || existing.rentOffset)) {
          const link = row.rentOffset as Row | undefined
          if (link?.sourceUuid !== existing.rentOffset?.sourceUuid || link?.contractUuid !== existing.rentOffset?.contractUuid) throw invalid()
        }
        if (financial && (!!row.deleted !== !!existing.deleted || differs)) {
          throw new Error('نسخه‌های یک سند مالی با هم فرق دارند. ادغام لغو شد و هیچ تغییری ثبت نشد. هر دو بکاپ را نگه دارید و سند را بررسی کنید.')
        }
        mapping.set(id, existing.id)
        continue
      }
      delete row.id
      delete row.localUpdatedAt
      remap(row, 'productId', 'products')
      remap(row, 'variantId', 'variants')
      remap(row, 'customerId', 'customers')
      remap(row, 'categoryId', 'expenseCategories')
      for (const field of ['supplierId', 'sarrafId', 'landingSarrafId', 'lenderId', 'expenseCreditorId', 'creditorId', 'contractSupplierId']) remap(row, field, 'suppliers')
      if (row.directPayment) remap(row.directPayment as Row, 'supplierId', 'suppliers')
      if (table === 'payments' || table === 'returns') remap(row, 'partyId', (row.partyType ?? row.kind) === 'customer' ? 'customers' : 'suppliers')
      if (table === 'returns') remap(row, 'refId', row.kind === 'customer' ? 'sales' : 'purchases')
      if (table === 'adjustments') remap(row, 'refId', 'purchases')
      if (table === 'cashMovements' && row.refId != null) {
        const target = references[row.type as CashMovementType]
        // Old cash rows may carry a foreign device's ID. Never attach it to
        // an unrelated local record. Stable UUID links and cash are retained.
        const ref = target && ids.get(target)?.get(row.refId as number)
        if (ref === undefined) delete row.refId
        else row.refId = ref
      }
      for (const field of ['lines', 'goodsLines']) {
        if (Array.isArray(row[field])) for (const line of row[field]) remap(line, 'variantId', 'variants')
      }
      const localId = await db.table(table).add(row) as number
      mapping.set(id, localId)
      inserted.add(localId)
      pending.add(uuid)
      if (table === 'variants' && !row.sku) await db.variants.update(localId, { sku: makeSku(localId, String(row.size)) })
      if (!row.deleted && ['sales','purchases','payments','expenses','adjustments','returns'].includes(table)) {
        effects.push(...effectsOf(table as DocTable, row))
      }
    }
    if (inserted.size) {
      await db.syncState.put({ key, value: [...pending] })
      // An existing cloud copy may predate the last download cursor.
      await db.syncState.bulkDelete([`pull:${table}`, `pullUuid:${table}`])
    }
  }
  // Updating derived totals must not queue unchanged local master data for
  // upload or erase an earlier pending edit.
  if (effects.length) await writeAsRemote([...SYNC_TABLES], async () => {
    await applyEffectList(effects.filter(e => !added.get(e.table)?.has(e.id!)), 1, {
      missing: 'جنس یا حساب مربوط به سند بکاپ یافت نشد', rejectDeleted: true
    })
    await applyRebuiltCosts()
  })
  for (const conflict of conflicts) if (!await db.syncState.get(conflict.key)) await db.syncState.add(conflict)
  for (const setting of data.settings ?? []) {
    const key = String(setting.key)
    if (!excluded.has(key) && !await db.settings.get(key)) await db.settings.add({ key, value: setting.value })
  }
  await db.settings.bulkDelete(['directTrades.enabled', 'goodsReceiptCompatibilityAcknowledged'])
  const candidateKey = ({ id: _id, ...fields }: Row) => JSON.stringify(fields)
  const known = new Set((await db.candidates.toArray()).map(row => candidateKey({ ...row })))
  for (const candidate of data.candidates ?? []) {
    const key = candidateKey(candidate)
    if (known.has(key)) continue
    delete candidate.id
    await db.table('candidates').add(candidate)
    known.add(key)
  }
}
