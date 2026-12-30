import { validConsumption } from './consumptionReceipt'
import { validRentOffset } from './rentOffsetRefs'
import { SYNC_TABLES, type SyncTable } from '../db'

type Row = Record<string, unknown>
const invalid = (part: string): never => {
  throw new Error(`بکاپ ناقص یا نادرست است (${part}). معلومات فعلی تغییر نکرد.`)
}

// Version 1/2 exports may omit newer tables or UUIDs. Only a complete
// snapshot may replace the cloud. Empty arrays are distinct from absent keys.
export function validateBackup(version: unknown, data: Record<string, Row[]>, replace: boolean) {
  if (![1, 2, 3].includes(Number(version)) || typeof version !== 'number' ||
      typeof data !== 'object' || !data || Array.isArray(data)) invalid('نسخه')
  const strict = version === 3 || replace
  const ids = new Map<string, Set<unknown>>()
  const uuids = new Map<string, Set<unknown>>()
  for (const table of [...SYNC_TABLES, 'settings', 'candidates']) {
    const rows = data[table]
    if (!strict && rows === undefined) continue
    if (!Array.isArray(rows)) invalid(table)
    const keys = new Set<unknown>(), stable = new Set<unknown>()
    ids.set(table, keys)
    uuids.set(table, stable)
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) invalid(table)
      const key = table === 'settings' ? row.key : row.id
      if (keys.has(key) || (table === 'settings' ? typeof key !== 'string' : !Number.isSafeInteger(key) || Number(key) <= 0)) invalid(table)
      keys.add(key)
      if (table === 'settings' || table === 'candidates') continue
      if (row.uuid != null || version === 3) {
        if (typeof row.uuid !== 'string' || !row.uuid || stable.has(row.uuid)) invalid(table)
        stable.add(row.uuid)
      }
      if (row.deleted != null && typeof row.deleted !== 'boolean') invalid(table)
    }
  }
  if (!SYNC_TABLES.some(t => Array.isArray(data[t]))) invalid('جدول‌ها')
  const link = (table: SyncTable, value: unknown, required = false) => {
    if ((required || value != null) && !ids.get(table)?.has(value)) invalid(table)
  }
  const numeric = (value: unknown, name: string) => { if (!Number.isFinite(value)) invalid(name) }
  const isId = (value: unknown) => typeof value === 'string' && value.trim().length > 0
  const isIdList = (value: unknown) => Array.isArray(value) && value.every(isId)
  for (const table of SYNC_TABLES) for (const row of data[table] ?? []) {
    if (row.countEvidence != null) {
      const count = row.countEvidence as Row
      if ((table !== 'adjustments' && table !== 'reconciliations') ||
          !isId(count.basis) || !isIdList(count.clears) ||
          !Number.isFinite(count.counted) || Number(count.counted) < 0) invalid(table)
      if (table === 'adjustments' && !Number.isInteger(count.counted)) invalid(table)
      if (table === 'reconciliations' && (row.counted !== count.counted || !isId(row.box))) invalid(table)
    }
    if (row.countHeld != null && (typeof row.countHeld !== 'boolean' || (row.countHeld && !row.deleted))) invalid(table)
    if (row.countParent != null && !isId(row.countParent)) invalid(table)
    if (row.heldClaimUuids != null && !isIdList(row.heldClaimUuids)) invalid(table)
    for (const field of ['cancellationPosting', 'refundReversal']) {
      const posting = row[field] as Row | undefined
      if (posting == null) continue
      if (!row.deleted || !uuids.get('cashMovements')?.has(posting.uuid) ||
          !Number.isFinite(posting.date) || (field === 'cancellationPosting' && !isId(posting.box))) invalid('صندوق')
    }
    if (table === 'variants') {
      link('products', row.productId, true)
      numeric(row.stockQty, table)
      numeric(row.purchasePrice, table)
    }
    if (table === 'customers') {
      if ((row.area != null && typeof row.area !== 'string') ||
          (row.shopkeeper != null && typeof row.shopkeeper !== 'boolean')) invalid(table)
      if (row.contacts != null) {
        if (!Array.isArray(row.contacts)) invalid(table)
        for (const contact of row.contacts as Row[]) {
          if (!contact || typeof contact.id !== 'string' || !Number.isFinite(contact.at) ||
            !['call','visit','message'].includes(String(contact.channel)) ||
            !['promise','missed','noAnswer','noPhone','again'].includes(String(contact.result)) ||
            (contact.note != null && typeof contact.note !== 'string') ||
            (contact.next != null && !Number.isFinite(contact.next)) ||
            (contact.result === 'promise' && !Number.isFinite(contact.promise)) ||
            (contact.amount != null && (!Number.isSafeInteger(contact.amount) || Number(contact.amount) <= 0))) invalid(table)
        }
      }
    }
    if (table === 'customers' || table === 'suppliers') numeric(row.balance, table)
    if (['sales', 'purchases', 'adjustments', 'returns', 'payments', 'expenses', 'cashMovements'].includes(table)) numeric(row.date, table)
    if (['payments', 'expenses', 'cashMovements', 'returns'].includes(table)) numeric(row.amount, table)
    if (table === 'purchases' || table === 'sales') {
      numeric(row.total, table)
      numeric(row.paid, table)
    }
    if (table === 'adjustments') {
      numeric(row.qtyChange, table)
      link('variants', row.variantId, true)
      link('purchases', row.refId)
    }
    link('customers', row.customerId)
    link('expenseCategories', row.categoryId)
    if (table === 'payments' && row.consumption != null && !validConsumption(row)) invalid('جنس مصرفی')
    if (table === 'payments' && (row.rentOffset || row.via === 'rent' || row.contractSupplierId != null)) {
      const person = data[row.partyType === 'customer' ? 'customers' : 'suppliers']?.find(s => s.id === row.partyId)
      const account = data.suppliers?.find(s => s.id === row.contractSupplierId)
      if (!validRentOffset(row, person, account)) invalid('انتقال به کرایه')
    }
    if (table === 'expenses' && (row.contractTransfer || row.contractSupplierId != null)) {
      const account = data.suppliers?.find(s => s.id === row.contractSupplierId)
      const transfer = row.contractTransfer as Row | undefined
      if (!account?.fixedContract || !account.uuid || account.uuid !== transfer?.contractUuid ||
          row.type !== 'business' || !['cash', 'goods'].includes(String(transfer?.method))) invalid(table)
    }
    for (const k of ['supplierId','lenderId','expenseCreditorId','sarrafId','landingSarrafId','creditorId']) link('suppliers', row[k], table === 'purchases' && k === 'supplierId')
    if (table === 'payments' || table === 'returns') {
      const kind = row.partyType ?? row.kind
      if (kind !== 'customer' && kind !== 'supplier') invalid(table)
      link(kind === 'customer' ? 'customers' : 'suppliers', row.partyId, table === 'payments')
      if (table === 'returns') link(kind === 'customer' ? 'sales' : 'purchases', row.refId)
    }
    if (['sales', 'purchases', 'returns'].includes(table) && !Array.isArray(row.lines)) invalid(table)
    for (const field of ['lines', 'goodsLines']) {
      const lines = row[field]
      if (lines == null) continue
      if (!Array.isArray(lines)) throw new Error('خطوط سند در بکاپ معتبر نیست')
      for (const line of lines) {
        if (!line || !Number.isInteger(line.qty) || line.qty <= 0) invalid(table)
        link('variants', line.variantId, field === 'lines')
      }
    }
    for (const field of ['cashPostingUuid', 'cashReversalUuid', 'refundPostingUuid']) {
      if (row[field] != null && !uuids.get('cashMovements')?.has(row[field])) invalid('صندوق')
    }
  }
}
