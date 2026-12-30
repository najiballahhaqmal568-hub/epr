import { validConsumption } from './consumptionReceipt'
import { validRentOffset } from './rentOffsetRefs'
import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { reviewCounts } from './countConflicts'
import { reviewRefunds } from './refundConflicts'
import { applyRebuiltCosts } from './costing'
import { applyDocument, type DocTable } from './effects'
import { db, newUuid, saleCashPaid, type Sale, type ReturnDoc, type CashMovement, writeAsRemote, SYNC_TABLES, type SyncTable } from '../db'
import { getSupa, getProfile } from './supa'
import { receiptReplayDecision } from './customerGoodsReceiptSync'
import { stableUuid } from './stableUuid'
import { RECEIPT_UUID } from './customerGoodsReceiptTypes'

/** نام جدول‌ها در سرور (snake_case) */
const REMOTE: Record<SyncTable, string> = {
  products: 'products',
  variants: 'variants',
  customers: 'customers',
  suppliers: 'suppliers',
  sales: 'sales',
  purchases: 'purchases',
  payments: 'payments',
  expenseCategories: 'expense_categories',
  expenses: 'expenses',
  cashMovements: 'cash_movements',
  reconciliations: 'reconciliations',
  adjustments: 'adjustments',
  returns: 'returns'
}

export interface SyncStatus {
  state: 'off' | 'offline' | 'syncing' | 'ok' | 'error'
  lastSync: number | null
  pending: number | null
  restorePending?: boolean
  message?: string
}

let status: SyncStatus = { state: 'off', lastSync: null, pending: 0 }
const listeners = new Set<() => void>()

function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch }
  if (typeof window !== 'undefined') (window as unknown as Record<string, unknown>).__syncStatus = status
  listeners.forEach((l) => l())
}

export function useSyncStatus(): SyncStatus {
  const [, force] = useState(0)
  const [online, setOnline] = useState(() => navigator.onLine)
  const summary = useLiveQuery(async () => {
    const states = await db.syncState.toArray()
    const values = new Map(states.map(row => [row.key, row.value]))
    let pending = 0
    for (const table of SYNC_TABLES) {
      const cursor = Number(values.get(`push:${table}`) ?? 0)
      pending += await pendingRows(table, cursor, values.get(`pushAck:${table}`) as UploadAck | undefined).count()
    }
    const saved = values.get('lastSuccessfulSync')
    return { pending, lastSync: typeof saved === 'number' && Number.isFinite(saved) ? saved : null,
      restorePending: Boolean(values.get('restorePending')) }
  }, [])
  useEffect(() => {
    const l = () => force((x) => x + 1)
    const connectionChanged = () => setOnline(navigator.onLine)
    listeners.add(l)
    window.addEventListener('online', connectionChanged)
    window.addEventListener('offline', connectionChanged)
    return () => {
      listeners.delete(l)
      window.removeEventListener('online', connectionChanged)
      window.removeEventListener('offline', connectionChanged)
    }
  }, [])
  const result = { ...status, pending: summary?.pending ?? null, lastSync: summary?.lastSync ?? null,
    restorePending: summary?.restorePending ?? false }
  if (result.restorePending) return { ...result, state: 'error', message: 'جایگزینی بکاپ نیمه‌تمام است؛ اطلاعات را حذف نکنید. از بخش بکاپ و بازیابی، همان فایل را دوباره جایگزین کنید.' }
  if (!online) return { ...result, state: 'offline' }
  return result
}

async function getState(key: string): Promise<unknown> {
  return (await db.syncState.get(key))?.value
}
async function setState(key: string, value: unknown): Promise<void> {
  await db.syncState.put({ key, value })
}

async function getDeviceId(): Promise<string> {
  let id = (await getState('deviceId')) as string | undefined
  if (!id) {
    id = newUuid()
    await setState('deviceId', id)
  }
  return id
}

/** نقشهٔ uuid ↔ id محلی برای یک جدول */

/** تبدیل ارجاع‌های عددی محلی به uuid قبل از ارسال */
export async function encodeRefs(table: SyncTable, rec: Record<string, unknown>): Promise<Record<string, unknown>> {
  const out = { ...rec }
  delete out.id
  delete out.localUpdatedAt
  delete out.uploadDirty
  // A document may reach another device before the cash table is uploaded.
  // Send the exact journal entries, without device-local IDs, in the same row.
  delete out.linkedCash
  if (hasCashLinks(table)) {
    const links = [out.cashPostingUuid, out.cashReversalUuid].filter((id): id is string => typeof id === 'string')
    if (links.length) {
      out.linkedCash = await Promise.all(links.map(async uuid => {
        const cash = await db.cashMovements.where('uuid').equals(uuid).first()
        if (!cash) throw new Error('حرکت صندوق مربوط به سند یافت نشد')
        return portableCash(cash)
      }))
    }
  }
  // JSON omits undefined. Send explicit clears so patching a lender on a
  // second phone cannot retain a removed number or note.
  if (table === 'suppliers' && out.kind === 'lender') {
    out.phone ??= null
    out.note ??= null
  }
  const enc = async (field: string, refTable: SyncTable, target: string) => {
    const v = out[field]
    if (typeof v === 'number') out[target] = (await db.table(refTable).get(v))?.uuid ?? null
  }
  if (table === 'variants') await enc('productId', 'products', 'productUuid')
  if (table === 'sales') {
    await enc('customerId', 'customers', 'customerUuid')
    await enc('lenderId', 'suppliers', 'lenderUuid')
    await enc('expenseCreditorId', 'suppliers', 'expenseCreditorUuid')
  }
  if (table === 'purchases') {
    await enc('supplierId', 'suppliers', 'supplierUuid')
    await enc('sarrafId', 'suppliers', 'sarrafUuid')
    await enc('landingSarrafId', 'suppliers', 'landingSarrafUuid')
  }
  if (table === 'expenses') {
    await enc('categoryId', 'expenseCategories', 'categoryUuid')
    await enc('creditorId', 'suppliers', 'creditorUuid')
    const transfer = rec.contractTransfer as { contractUuid?: string } | undefined
    if (transfer) {
      const account = await db.suppliers.get(Number(rec.contractSupplierId))
      if (!account?.fixedContract || !account.uuid || account.uuid !== transfer.contractUuid) throw notArrived('suppliers')
    }
    delete out.contractSupplierId
  }
  if (table === 'adjustments') {
    await enc('variantId', 'variants', 'variantUuid')
    await enc('refId', 'purchases', 'purchaseUuid')
  }
  if (table === 'payments' || table === 'returns') {
    const kind = (out.partyType ?? out.kind) as string
    await enc('partyId', kind === 'customer' ? 'customers' : 'suppliers', 'partyUuid')
  }
  if (table === 'returns') {
    const kind = out.kind as string
    await enc('refId', kind === 'customer' ? 'sales' : 'purchases', kind === 'customer' ? 'saleUuid' : 'purchaseUuid')
  }
  if (table === 'payments') {
    if (out.rentOffset || out.via === 'rent') {
      const source = await db.table(out.partyType === 'customer' ? 'customers' : 'suppliers').get(Number(out.partyId))
      const contract = await db.suppliers.get(Number(out.contractSupplierId))
      if (!validRentOffset(out, source, contract)) throw notArrived('suppliers')
      delete out.partyId
      delete out.contractSupplierId
    }
    await enc('sarrafId', 'suppliers', 'sarrafUuid')
    await enc('lenderId', 'suppliers', 'lenderUuid')
    const direct = out.directPayment as Record<string, unknown> | undefined
    if (direct?.route === 'supplierPayment' && (Number(out.sarrafAmount ?? 0) > 0 || out.sarrafId !== undefined)) {
      const sarrafId = out.sarrafId
      const sarraf = typeof sarrafId === 'number' ? await db.suppliers.get(sarrafId) : undefined
      if (!sarraf || sarraf.deleted || !sarraf.uuid || sarraf.kind !== 'sarraf' || sarrafId === out.partyId) {
        throw new RecoverableSyncReferenceError('حساب صراف فعال و جدا از فروشنده یافت نشد؛ دوباره بررسی و همگام کنید.')
      }
      out.sarrafUuid = sarraf.uuid
      delete out.sarrafId
    }
    if (direct && typeof direct.supplierId === 'number') {
      const supplierUuid = (await db.suppliers.get(direct.supplierId))?.uuid
      if (!supplierUuid) throw new RecoverableSyncReferenceError('حساب فروشنده هنوز همگام نشده است؛ دوباره همگام کنید.')
      out.directPayment = { ...direct, supplierUuid, supplierId: undefined }
    }
    if (direct) {
      if (typeof out.partyUuid !== 'string') throw new RecoverableSyncReferenceError('حساب طرف معامله هنوز همگام نشده است؛ دوباره همگام کنید.')
      delete out.partyId
    }
    const receipt = out.goodsReceipt as { status?: unknown; snapshot?: { customerUuid?: unknown } } | undefined
    if (receipt) {
      const partyId = out.partyId
      const customer = typeof partyId === 'number' ? await db.customers.get(partyId) : undefined
      const allowDeletedAudit = receipt.status === 'cancelled'
      if (!customer || (!allowDeletedAudit && customer.deleted) || !customer.uuid || !RECEIPT_UUID.test(customer.uuid) || out.partyUuid !== customer.uuid || receipt.snapshot?.customerUuid !== customer.uuid) {
        throw new RecoverableSyncReferenceError('حساب مشتری دریافت هنوز همگام نشده است؛ دوباره همگام کنید.')
      }
      delete out.partyId
    }
  }
  if (table === 'sales' && out.directTrade) {
    if (typeof out.customerUuid !== 'string') throw new RecoverableSyncReferenceError('حساب مشتری هنوز همگام نشده است؛ دوباره همگام کنید.')
    delete out.customerId
  }
  if (table === 'sales' && out.goodsReceiptChild) {
    const child = out.goodsReceiptChild as { status?: unknown }
    const customerId = out.customerId
    const customer = typeof customerId === 'number' ? await db.customers.get(customerId) : undefined
    if (!customer || (child.status !== 'cancelled' && customer.deleted) || !customer.uuid || !RECEIPT_UUID.test(customer.uuid) || out.customerUuid !== customer.uuid) {
      throw new RecoverableSyncReferenceError('حساب خریدار دریافت هنوز همگام نشده است؛ دوباره همگام کنید.')
    }
    delete out.customerId
  }
  if (table === 'adjustments' && out.goodsReceiptChild) {
    const child = out.goodsReceiptChild as { status?: unknown }
    const variantId = out.variantId
    const variant = typeof variantId === 'number' ? await db.variants.get(variantId) : undefined
    const product = variant ? await db.products.get(variant.productId) : undefined
    if (!variant || !product || (child.status !== 'cancelled' && (variant.deleted || product.deleted)) || !variant.uuid || !RECEIPT_UUID.test(variant.uuid) || !product.uuid || !RECEIPT_UUID.test(product.uuid) || out.variantUuid !== variant.uuid) {
      throw new RecoverableSyncReferenceError('جنس دریافت هنوز همگام نشده است؛ دوباره همگام کنید.')
    }
    delete out.variantId
  }
  if (table === 'cashMovements' && out.goodsReceiptChild) delete out.refId
  if (table === 'purchases' && out.directTrade) {
    if (typeof out.supplierUuid !== 'string') throw new RecoverableSyncReferenceError('حساب فروشنده هنوز همگام نشده است؛ دوباره همگام کنید.')
    delete out.supplierId
  }
  for (const field of ['lines', 'goodsLines'] as const) if (field in out && Array.isArray(out[field])) {
    const ids = (out[field] as { variantId?: number }[]).map(l => l.variantId).filter((id): id is number => typeof id === 'number')
    const variants = await db.variants.bulkGet([...new Set(ids)])
    const vmap = new Map(variants.map(v => [v?.id, v?.uuid]))
    out[field] = (out[field] as Array<Record<string, unknown>>).map((l) => ({
      ...l,
      variantUuid: typeof l.variantId === 'number' ? (vmap.get(l.variantId) ?? null) : null
    }))
  }
  return out
}

const NOT_ARRIVED: Partial<Record<SyncTable, string>> = {
  products: 'جنس', variants: 'سایز جنس', customers: 'حساب مشتری', suppliers: 'حساب', expenseCategories: 'نوع مصرف', purchases: 'خرید', sales: 'فروش'
}

/** سندی که به ردیفی اشاره دارد که هنوز این‌جا نرسیده: همگام‌سازی می‌ایستد و دفعهٔ بعد همان سند دوباره خوانده می‌شود */
const notArrived = (refTable: SyncTable) =>
  new RecoverableSyncReferenceError(`${NOT_ARRIVED[refTable] ?? 'ردیف'} هنوز از موبایل دیگر نرسیده است؛ موبایل دیگر را باز کنید تا همگام شود، بعد دوباره همگام کنید.`)

/**
 * تبدیل uuid ها به id محلی هنگام دریافت.
 *
 * id عددیِ داخل سند شمارهٔ ردیف در موبایلِ فرستنده است، نه این‌جا. پیش از این اگر uuid هنوز این‌جا نبود
 * (سند زودتر از جنس یا مشتری‌اش رسید) همان شمارهٔ بیگانه می‌ماند: موجودی اولیهٔ «اسکچرز گوتکه» روی سایز دیگری
 * نشست یا گم شد، و سند ذخیره شد و دیگر هرگز درست اعمال نشد (۴۶ در یک موبایل، ۲- در دیگری). حالا strict: uuid
 * که این‌جا نیست سند را رد می‌کند تا دفعهٔ بعد، وقتی ردیفش رسید. سند حذف‌شده اثری ندارد و رد نمی‌شود.
 */
export async function decodeRefs(table: SyncTable, rec: Record<string, unknown>, strict = true): Promise<Record<string, unknown>> {
  const out = { ...rec }
  if (table === 'suppliers' && out.kind === 'lender') {
    if (out.phone === null) out.phone = undefined
    if (out.note === null) out.note = undefined
  }
  const dec = async (target: string, refTable: SyncTable, field: string) => {
    const u = out[target]
    if (typeof u === 'string') {
      const local = (await db.table(refTable).where('uuid').equals(u).first())?.id
      if (local !== undefined) out[field] = local
      else if (strict) throw notArrived(refTable)
    }
  }
  if (table === 'variants') await dec('productUuid', 'products', 'productId')
  if (table === 'sales') {
    await dec('customerUuid', 'customers', 'customerId')
    await dec('lenderUuid', 'suppliers', 'lenderId')
    await dec('expenseCreditorUuid', 'suppliers', 'expenseCreditorId')
  }
  if (table === 'purchases') {
    await dec('supplierUuid', 'suppliers', 'supplierId')
    await dec('sarrafUuid', 'suppliers', 'sarrafId')
    await dec('landingSarrafUuid', 'suppliers', 'landingSarrafId')
  }
  if (table === 'expenses') {
    await dec('categoryUuid', 'expenseCategories', 'categoryId')
    await dec('creditorUuid', 'suppliers', 'creditorId')
    delete out.contractSupplierId
    const transfer = rec.contractTransfer as { contractUuid?: string } | undefined
    if (transfer) {
      if (!transfer.contractUuid) throw notArrived('suppliers')
      const account = await db.suppliers.where('uuid').equals(transfer.contractUuid).first()
      if (!account?.fixedContract) throw notArrived('suppliers')
      out.contractSupplierId = account.id
    }
  }
  if (table === 'adjustments') {
    await dec('variantUuid', 'variants', 'variantId')
    await dec('purchaseUuid', 'purchases', 'refId')
  }
  if (table === 'payments' || table === 'returns') {
    const kind = (out.partyType ?? out.kind) as string
    await dec('partyUuid', kind === 'customer' ? 'customers' : 'suppliers', 'partyId')
  }
  if (table === 'returns') {
    const kind = out.kind as string
    await dec(kind === 'customer' ? 'saleUuid' : 'purchaseUuid', kind === 'customer' ? 'sales' : 'purchases', 'refId')
  }
  if (table === 'payments') {
    if (out.rentOffset || out.via === 'rent') {
      const link = out.rentOffset as { contractUuid?: string; sourceUuid?: string } | undefined
      if (!link?.contractUuid || !link.sourceUuid || link.sourceUuid !== out.partyUuid) throw notArrived('suppliers')
      const source = await db.table(out.partyType === 'customer' ? 'customers' : 'suppliers').where('uuid').equals(link.sourceUuid).first()
      const contract = await db.suppliers.where('uuid').equals(link.contractUuid).first()
      if (!validRentOffset(out, source, contract)) throw notArrived('suppliers')
      out.partyId = source.id
      out.contractSupplierId = contract!.id
    }
    await dec('sarrafUuid', 'suppliers', 'sarrafId')
    await dec('lenderUuid', 'suppliers', 'lenderId')
    const direct = out.directPayment as Record<string, unknown> | undefined
    if (direct) {
      const required = async (uuid: unknown, refTable: 'customers' | 'suppliers', message: string): Promise<number> => {
        if (typeof uuid !== 'string') throw new RecoverableSyncReferenceError(message)
        const row = await db.table(refTable).where('uuid').equals(uuid).first()
        if (!row || row.deleted) throw new RecoverableSyncReferenceError(message)
        return row.id
      }
      const kind = out.partyType === 'customer' ? 'customers' : 'suppliers'
      out.partyId = await required(out.partyUuid, kind, 'حساب طرف معامله هنوز همگام نشده است؛ دوباره همگام کنید.')
      if (direct.route === 'customerToSupplier') out.directPayment = { ...direct, supplierId: await required(direct.supplierUuid, 'suppliers', 'حساب فروشنده هنوز همگام نشده است؛ دوباره همگام کنید.') }
      if (direct.route === 'supplierPayment' && (Number(out.sarrafAmount ?? 0) > 0 || out.sarrafId !== undefined || out.sarrafUuid !== undefined)) {
        out.sarrafId = await required(out.sarrafUuid, 'suppliers', 'حساب صراف هنوز همگام نشده است؛ دوباره همگام کنید.')
      }
    }
    const receipt = out.goodsReceipt as { status?: unknown; snapshot?: { customerUuid?: unknown } } | undefined
    if (receipt) {
      if (typeof out.partyUuid !== 'string' || !RECEIPT_UUID.test(out.partyUuid) || receipt.snapshot?.customerUuid !== out.partyUuid) throw new RecoverableSyncReferenceError('حساب مشتری دریافت هنوز همگام نشده است؛ دوباره همگام کنید.')
      const customer = await db.customers.where('uuid').equals(out.partyUuid).first()
      if (!customer || (receipt.status !== 'cancelled' && customer.deleted)) {
        throw new RecoverableSyncReferenceError('حساب مشتری دریافت هنوز همگام نشده است؛ دوباره همگام کنید.')
      }
      out.partyId = customer.id
    }
  }
  if (table === 'sales' && out.directTrade) {
    if (typeof out.customerUuid !== 'string') throw new RecoverableSyncReferenceError('حساب مشتری هنوز همگام نشده است؛ دوباره همگام کنید.')
    const customer = await db.customers.where('uuid').equals(out.customerUuid).first()
    if (!customer || customer.deleted) throw new RecoverableSyncReferenceError('حساب مشتری هنوز همگام نشده است؛ دوباره همگام کنید.')
    out.customerId = customer.id
  }
  if (table === 'sales' && out.goodsReceiptChild) {
    const child = out.goodsReceiptChild as { status?: unknown }
    if (typeof out.customerUuid !== 'string' || !RECEIPT_UUID.test(out.customerUuid)) throw new RecoverableSyncReferenceError('حساب خریدار دریافت هنوز همگام نشده است؛ دوباره همگام کنید.')
    const customer = await db.customers.where('uuid').equals(out.customerUuid).first()
    if (!customer || (child.status !== 'cancelled' && customer.deleted)) throw new RecoverableSyncReferenceError('حساب خریدار دریافت هنوز همگام نشده است؛ دوباره همگام کنید.')
    out.customerId = customer.id
  }
  if (table === 'adjustments' && out.goodsReceiptChild) {
    const child = out.goodsReceiptChild as { status?: unknown }
    if (typeof out.variantUuid !== 'string' || !RECEIPT_UUID.test(out.variantUuid)) throw new RecoverableSyncReferenceError('جنس دریافت هنوز همگام نشده است؛ دوباره همگام کنید.')
    const variant = await db.variants.where('uuid').equals(out.variantUuid).first()
    const product = variant ? await db.products.get(variant.productId) : undefined
    if (!variant || !product || !product.uuid || !RECEIPT_UUID.test(product.uuid) || (child.status !== 'cancelled' && (variant.deleted || product.deleted))) {
      throw new RecoverableSyncReferenceError('جنس دریافت هنوز همگام نشده است؛ دوباره همگام کنید.')
    }
    out.variantId = variant.id
  }
  if (table === 'cashMovements' && out.goodsReceiptChild) delete out.refId
  if (table === 'purchases' && out.directTrade) {
    if (typeof out.supplierUuid !== 'string') throw new RecoverableSyncReferenceError('حساب فروشنده هنوز همگام نشده است؛ دوباره همگام کنید.')
    const supplier = await db.suppliers.where('uuid').equals(out.supplierUuid).first()
    if (!supplier || supplier.deleted) throw new RecoverableSyncReferenceError('حساب فروشنده هنوز همگام نشده است؛ دوباره همگام کنید.')
    out.supplierId = supplier.id
  }
  for (const field of ['lines', 'goodsLines'] as const) if (field in out && Array.isArray(out[field])) {
    const ids = (out[field] as { variantUuid?: string }[]).map(l => l.variantUuid).filter((id): id is string => typeof id === 'string')
    const variants = await db.variants.where('uuid').anyOf([...new Set(ids)]).toArray()
    const vmap = new Map(variants.map(v => [v.uuid, v.id]))
    out[field] = (out[field] as Array<Record<string, unknown>>).map((l) => {
      const local = typeof l.variantUuid === 'string' ? vmap.get(l.variantUuid) : undefined
      if (local === undefined && typeof l.variantUuid === 'string' && strict) throw notArrived('variants')
      return { ...l, variantId: local ?? l.variantId }
    })
  }
  return out
}

export class RecoverableSyncReferenceError extends Error {
  readonly recoverable = true
}

const MASTERS: SyncTable[] = ['products', 'variants', 'customers', 'suppliers', 'expenseCategories']

/**
 * یک سندِ موجود با نسخهٔ رسیده جایگزین می‌شود: اثر نسخهٔ قبلی برمی‌گردد، ردیف به‌روز می‌شود، اثر نسخهٔ تازه
 * اعمال می‌شود (اگر نسخهٔ تازه حذف‌شده نیست). قاعدهٔ اثر همچنان فقط در effects.ts است.
 */
async function replaceDocument(table: SyncTable, existing: Record<string, unknown> & { id: number; uuid?: string; deleted?: boolean }, incoming: Record<string, unknown>): Promise<Record<string, unknown>> {
  const merged = { ...existing, ...incoming, id: existing.id, uuid: existing.uuid }
  if (!existing.deleted) await applyDocEffects(table, existing, true)
  await db.table(table).update(existing.id, merged)
  if (!incoming.deleted) await applyDocEffects(table, merged, false)
  return merged
}

/**
 * اعمال اثرات جانبی یک سند دریافتی (گدام/قرض) — پول نقد سند جداگانه دارد.
 * قاعده‌ها اینجا نوشته نمی‌شوند؛ همه از lib/effects.ts می‌آیند تا با
 * «کنترل حساب‌ها» و با ops.ts هرگز فرق نکنند.
 */
export async function applyDocEffects(table: SyncTable, rec: Record<string, unknown>, reverse: boolean) {
  await applyDocument(table as DocTable, rec, reverse ? -1 : 1) // a row missing here is skipped: replay from another phone
}

async function rebuildReceiptAdjustmentCosts(receiptUuid: string): Promise<void> {
  const anchor = await db.payments.where('uuid').equals(receiptUuid).first()
  const meta = anchor?.goodsReceipt
  if (meta?.status === 'cancelled') {
    for (const member of meta.members.filter(member => member.table === 'adjustments')) {
      const adjustment = await db.adjustments.where('uuid').equals(member.uuid).first()
      if (adjustment && typeof member.priorUnitCost === 'number') {
        await db.variants.update(adjustment.variantId, { purchasePrice: member.priorUnitCost })
      }
    }
  }
  await applyRebuiltCosts()
}

// Keep a bounded window of exact acknowledged revisions. A scan can miss
// a transaction still committing, but must never resend an unchanged row
// over a newer remote edit. A legacy cursor has no revision information.
const OVERLAP = 60_000
type UploadAck = Record<string, number>
function pendingRows(table: SyncTable, cursor: number, ack?: UploadAck) {
  const lower = ack ? cursor - OVERLAP : cursor
  return db.table(table).where('uploadDirty').equals(1)
    .or('localUpdatedAt').aboveOrEqual(Math.max(1, lower))
    .filter(row => row.uploadDirty === 1 || (row.uploadDirty == null && (!ack || ack[row.uuid] !== row.localUpdatedAt)))
}

// Each new local database starts with eight temporary categories. Never publish
// those as new records when joining a shop that already has its own categories.
async function prepareInitialCategories(shopId: string, generation: number) {
  const key = 'initialExpenseCategories'
  const seeds = await getState(key) as { id: number; uuid: string; localUpdatedAt: number }[] | undefined
  if (!seeds) return
  const supa = (await getSupa())!
  const { data, error } = await supa.from(REMOTE.expenseCategories)
    .select('uuid,deleted,data').eq('generation', generation).order('uuid', { ascending: true }).limit(1000)
  if (error) throw new Error(`expenseCategories: ${error.message}`)
  const existing = data ?? []
  const tables = ['expenseCategories', 'expenses', 'syncState']
  const prepare = async () => {
    if (!(await getState(key))) return
    const insertOnly = new Set((await getState('mergeRows:expenseCategories') as string[] | undefined) ?? [])
    for (const seed of seeds) {
      const row = await db.expenseCategories.get(seed.id)
      // Recheck inside the transaction in case the user edited a default during the request.
      if (!row?.isDefault || row.deleted || row.uuid !== seed.uuid || row.localUpdatedAt !== seed.localUpdatedAt) continue
      if (!existing.length) {
        // Two installations can both see an empty shop. Give each default one
        // shop-specific identity and never overwrite the other device's edits.
        const uuid = stableUuid(JSON.stringify(['expense-category', shopId, row.name]))
        await db.expenseCategories.update(seed.id, { uuid })
        insertOnly.add(uuid)
        continue
      }
      const match = existing.find(r => !r.deleted && r.data?.isDefault && r.data.name === row.name)
      if (match && !await db.expenseCategories.where('uuid').equals(match.uuid).count()) {
        // Keep the numeric ID for offline expenses, but use the shop's UUID and daily settings.
        await db.expenseCategories.update(seed.id, { ...match.data, id: seed.id, uuid: match.uuid, deleted: false })
      } else if (!await db.expenses.where('categoryId').equals(seed.id).count()) {
        // Do not resurrect a removed/renamed default or discard an offline expense's parent.
        await db.expenseCategories.delete(seed.id)
      }
    }
    if (insertOnly.size) await setState('mergeRows:expenseCategories', [...insertOnly])
    await db.syncState.delete(key)
  }
  if (existing.length) await writeAsRemote(tables, prepare)
  else await db.transaction('rw', tables, prepare)
}

async function pushTable(
  table: SyncTable,
  shopId: string,
  deviceId: string,
  generation: number,
  mergeOnly: boolean,
  maxId?: number
): Promise<number> {
  const supa = (await getSupa())!
  const cursor = ((await getState(`push:${table}`)) as number | undefined) ?? 0
  const ackKey = `pushAck:${table}`
  const ack = await getState(ackKey) as UploadAck | undefined
  const mergeKey = `mergeRows:${table}`
  const merging = new Set((await getState(mergeKey) as string[] | undefined) ?? [])
  const scanStart = Date.now()
  const pending = pendingRows(table, cursor, ack)
  if (maxId !== undefined) pending.filter(row => row.id <= maxId)
  const rows = await pending.toArray()
  if (!rows.length) return 0
  // A new installation of the acknowledgement protocol must not widen the
  // previous cursor into a window full of already sent, untracked revisions.
  const lower = Math.max(1, scanStart - OVERLAP)
  const recent = new Map(Object.entries(ack ?? {}).filter(([,stamp]) => stamp >= lower))
  if (!ack && cursor > lower) {
    for (const row of await db.table(table).where('localUpdatedAt').between(lower, cursor).toArray()) {
      recent.set(row.uuid, row.localUpdatedAt)
    }
  }
  // Normal offline edits must not inherit the backup's insert-only policy.
  for (const ignoreDuplicates of [true, false]) {
    const batch = rows.filter(r => (mergeOnly || merging.has(r.uuid)) === ignoreDuplicates)
    if (!batch.length) continue
    const payload = []
    for (const r of batch) {
      if (!r.uuid) throw new Error(`شناسهٔ ردیف ${table} یافت نشد`)
      payload.push({ uuid: r.uuid, shop_id: shopId, generation, device_id: deviceId,
        deleted: Boolean(r.deleted), data: await encodeRefs(table, r) })
    }
    const { error } = await supa.from(REMOTE[table]).upsert(payload, { onConflict: 'uuid', ignoreDuplicates })
    if (error) throw new Error(`${table}: ${error.message}`)
    for (const r of batch) {
      if (r.localUpdatedAt >= lower) recent.set(r.uuid, r.localUpdatedAt)
    }
  }
  await writeAsRemote([table, 'syncState'], async () => {
    // A later edit (even in the same millisecond) stays pending.
    const uploaded = new Map(rows.map(row => [row.uuid, row.localUpdatedAt]))
    await db.table(table).where('id').anyOf(rows.map(row => row.id))
      .filter(row => uploaded.get(row.uuid) === row.localUpdatedAt).modify({ uploadDirty: 0 })
    await setState(`push:${table}`, scanStart)
    await setState(ackKey, Object.fromEntries(recent))
    if (merging.size) await db.syncState.delete(mergeKey)
  })
  return rows.length
}

/**
 * یک بار برای هر دستگاه: ثبت‌هایی که پرچم سراسری قدیمی «از سرور» شمرده بود و هرگز فرستاده نشدند.
 * هر ردیفی با مُهر ۰ (یعنی «از سرور آمده») که سرور ندارد، از همین دستگاه است و حالا فرستاده می‌شود؛
 * ردیفی که این‌جا حذف شده ولی در سرور هنوز زنده است، حذفش فرستاده می‌شود. نسخهٔ سرور هیچ ردیف دیگری
 * دست نمی‌خورد — ردیف‌های واقعاً رسیده همان‌جا هستند و این‌جا فقط خوانده می‌شوند.
 */
async function pushUnsentRows(shopId: string, deviceId: string, generation: number): Promise<number> {
  const key = `unsentRepair:${generation}`
  if (await getState(key)) return 0
  const supa = (await getSupa())!
  let sent = 0
  for (const table of SYNC_TABLES) {
    const rows = (await db.table(table).where('localUpdatedAt').equals(0).toArray()).filter((r) => r.uuid)
    for (let i = 0; i < rows.length; i += 150) {
      const chunk = rows.slice(i, i + 150)
      const { data, error } = await supa.from(REMOTE[table]).select('uuid,deleted').eq('generation', generation).in('uuid', chunk.map((r) => r.uuid))
      if (error) throw new Error(`${table}: ${error.message}`)
      const onServer = new Map((data ?? []).map((r: { uuid: string; deleted: boolean }) => [r.uuid, Boolean(r.deleted)]))
      const missing = chunk.filter((r) => !onServer.has(r.uuid))
      const deletedHere = chunk.filter((r) => r.deleted && onServer.get(r.uuid) === false)
      for (const [batch, ignoreDuplicates] of [[missing, true], [deletedHere, false]] as const) {
        if (!batch.length) continue
        const payload = []
        for (const r of batch) {
          payload.push({ uuid: r.uuid, shop_id: shopId, generation, device_id: deviceId, deleted: Boolean(r.deleted), data: await encodeRefs(table, r) })
        }
        const { error: upError } = await supa.from(REMOTE[table]).upsert(payload, { onConflict: 'uuid', ignoreDuplicates })
        if (upError) throw new Error(`${table}: ${upError.message}`)
        sent += payload.length
      }
    }
  }
  await setState(key, true)
  return sent
}

const ID_FIELDS = ['productId', 'customerId', 'lenderId', 'expenseCreditorId', 'supplierId', 'sarrafId', 'landingSarrafId', 'categoryId', 'creditorId', 'contractSupplierId', 'variantId', 'partyId', 'refId'] as const

function pointers(rec: Record<string, unknown>): string {
  const lines = (field: string) => Array.isArray(rec[field]) ? (rec[field] as Array<Record<string, unknown>>).map((l) => l.variantId) : null
  return JSON.stringify([ID_FIELDS.map((f) => rec[f]), lines('lines'), lines('goodsLines')])
}

/**
 * یک بار برای هر دستگاه: سندهایی که پیش از decodeRefs سخت‌گیر، زودتر از جنس یا حساب خود رسیده بودند و با شمارهٔ
 * ردیفِ موبایل دیگر ذخیره شدند. هر سند uuid ردیف درست را با خود دارد؛ اشاره‌اش به همان برمی‌گردد (سند هیچ عدد دیگری
 * عوض نمی‌کند)، و بعد موجودی و قرضِ فقط همان ردیف‌هایی که سند به آن‌ها اشاره داشت یا دارد از روی اسناد دوباره ساخته
 * می‌شود — همان عددی که «کنترل حساب‌ها» می‌سازد. سندی که در این موبایل دستی اصلاح شده (مُهرش ۰ نیست) دست نمی‌خورد.
 */
async function repairMisplacedRefs(generation: number): Promise<number> {
  const key = `refRepair:${generation}`
  if (await getState(key)) return 0
  const touched = { variant: new Set<number>(), customer: new Set<number>(), supplier: new Set<number>() }
  const mark = (table: SyncTable, rec: Record<string, unknown>) => {
    const add = (kind: keyof typeof touched, v: unknown) => { if (typeof v === 'number') touched[kind].add(v) }
    if (table === 'adjustments') add('variant', rec.variantId)
    for (const field of ['lines', 'goodsLines']) if (Array.isArray(rec[field])) for (const l of rec[field] as Array<Record<string, unknown>>) add('variant', l.variantId)
    if (table === 'sales') { add('customer', rec.customerId); add('supplier', rec.lenderId); add('supplier', rec.expenseCreditorId) }
    if (table === 'purchases') { add('supplier', rec.supplierId); add('supplier', rec.sarrafId); add('supplier', rec.landingSarrafId) }
    if (table === 'expenses') { add('supplier', rec.creditorId); add('supplier', rec.contractSupplierId) }
    if (table === 'payments' || table === 'returns') add(((rec.partyType ?? rec.kind) === 'customer') ? 'customer' : 'supplier', rec.partyId)
    if (table === 'payments') { add('supplier', rec.sarrafId); add('supplier', rec.lenderId) }
  }
  let fixed = 0
  for (const table of ['variants', 'sales', 'purchases', 'payments', 'expenses', 'adjustments', 'returns'] as const) {
    const rows = await db.table(table).where('localUpdatedAt').equals(0).toArray()
    for (const row of rows) {
      if (row.deleted) continue
      let again: Record<string, unknown>
      try {
        again = await decodeRefs(table, row, false)
      } catch {
        continue // سند دریافت/تبادله که ردیفش هنوز نیست: دست نمی‌خورد
      }
      if (pointers(again) === pointers(row)) continue
      mark(table, row)
      mark(table, again)
      const patch: Record<string, unknown> = {}
      for (const f of ID_FIELDS) if (again[f] !== row[f]) patch[f] = again[f]
      for (const f of ['lines', 'goodsLines']) if (Array.isArray(again[f])) patch[f] = again[f]
      await writeAsRemote([table], () => db.table(table).update(row.id, patch))
      fixed++
    }
  }
  if (fixed) {
    const { runIntegrityCheck, fixMismatches } = await import('./integrity')
    const report = await runIntegrityCheck()
    await writeAsRemote([...SYNC_TABLES], async () => {
      await fixMismatches(report.mismatches.filter(m => m.kind !== 'cost' && touched[m.kind].has(m.id)))
    })
    await applyRebuiltCosts()
  }
  await setState(key, true)
  return fixed
}

async function pullTable(table: SyncTable, deviceId: string, generation: number): Promise<number> {
  const supa = (await getSupa())!
  let cursor = ((await getState(`pull:${table}`)) as string | undefined) ?? '1970-01-01T00:00:00Z'
  let cursorUuid = (await getState(`pullUuid:${table}`)) as string | undefined
  let applied = 0
  // A restore can give thousands of rows the same timestamp. Timestamp-only
  // cursors permanently skip the rest of a full page; use UUID as a tie-breaker.
  // Keep the original timestamp key for compatibility with existing devices.
  while (true) {
    let query = supa.from(REMOTE[table]).select('*').eq('generation', generation)
    query = cursorUuid
      ? query.or(`updated_at.gt.${cursor},and(updated_at.eq.${cursor},uuid.gt.${cursorUuid})`)
      // Replay the boundary once for old cursors, recovering previously skipped
      // rows. applyRemoteRow is idempotent; do not clear the device's records.
      : query.gte('updated_at', cursor)
    const { data, error } = await query
      .order('updated_at', { ascending: true })
      .order('uuid', { ascending: true })
      .limit(1000)
    if (error) throw new Error(`${table}: ${error.message}`)
    if (!data?.length) return applied
    for (const row of data) {
      if (row.device_id !== deviceId) {
        await applyRemoteRow(table, row)
        applied++
      }
      // Advance only after applying the row. Persist both cursor fields together
      // so interrupted downloads resume safely, including inside timestamp ties.
      await db.syncState.bulkPut([
        { key: `pull:${table}`, value: row.updated_at },
        { key: `pullUuid:${table}`, value: row.uuid }
      ])
      cursor = row.updated_at
      cursorUuid = row.uuid
    }
  }
}

// A document can arrive before its cash row. Use the original posting UUID
// inside the same local transaction. The later cash upsert updates this row.
function cashParentTable(type: string) {
  if (type === 'purchase') return 'purchases'
  if (['customerPayment', 'supplierPayment', 'loanIn', 'lenderCashLoan', 'loanRepay'].includes(type)) return 'payments'
  if (['expense', 'homeExpense', 'personalExpense', 'withdrawal'].includes(type)) return 'expenses'
  return undefined
}

function hasCashLinks(table: SyncTable) {
  return table === 'expenses' || table === 'payments' || table === 'purchases' || table === 'reconciliations'
}

function portableCash(m: CashMovement): CashMovement {
  const { uuid, date, amount, type, box, note, partnerName, drawAccountedByExpense, countParent, countHeld, by } = m
  return { uuid, date, amount, type, box, note, partnerName, drawAccountedByExpense, countParent, countHeld, by, deleted: !!m.deleted }
}

// Only consume entries named by this document. Use the recipient's local ID
// and the same stable cash UUID the ordinary cash download will later upsert.
async function applyCashLinks(table: SyncTable, row: Record<string, unknown>, id: number) {
  if (!hasCashLinks(table) || row.linkedCash == null) return
  const links = new Set([row.cashPostingUuid, row.cashReversalUuid].filter(Boolean))
  const entries = row.linkedCash
  const invalid = () => new Error('پیوند حرکت صندوق با سند درست نیست')
  if (!Array.isArray(entries) || links.size !== entries.length) throw invalid()
  for (const entry of entries as CashMovement[]) {
    if (!entry?.uuid || !links.delete(entry.uuid) || !Number.isSafeInteger(entry.amount) ||
        !Number.isFinite(entry.date) || typeof entry.type !== 'string') throw invalid()
    const parent = cashParentTable(entry.type)
    if (entry.type === 'openingSet') {
      if (!entry.countParent || entry.countParent !== (table === 'reconciliations' ? row.uuid : row.countParent)) throw invalid()
    } else if (parent !== table) throw invalid()
    const prior = await db.cashMovements.where('uuid').equals(entry.uuid).first()
    if (prior?.countHeld) continue
    const cash = { ...portableCash(entry), refId: entry.type === 'openingSet' ? undefined : id }
    if (prior) await db.cashMovements.update(prior.id!, cash)
    else await db.cashMovements.add(cash)
  }
}

async function ensureCash(posting: CashMovement) {
  if (!posting.uuid || !posting.amount || await db.cashMovements.where('uuid').equals(posting.uuid).first()) return
  await db.cashMovements.add(posting)
}

async function applyLinkedCash(table: SyncTable, record: Record<string, unknown>, id: number) {
  if (table === 'sales') {
    const sale = record as unknown as Sale
    const amount = saleCashPaid(sale)
    if (sale.cashPostingUuid && amount > 0 && (!sale.deleted || sale.cancellationPosting)) {
      await ensureCash({ uuid: sale.cashPostingUuid, type: 'sale', date: sale.date,
        amount, refId: id, box: sale.cancellationPosting?.box ?? 'دکان', note: sale.customerName })
    }
    if (sale.deleted && sale.cancellationPosting && amount > 0) {
      const { uuid, date, box } = sale.cancellationPosting
      await ensureCash({ uuid, date, box, type: 'sale', amount: -amount, refId: id, note: 'حذف فروش' })
    }
  }
  if (table === 'returns') {
    const ret = record as unknown as ReturnDoc
    if (ret.kind !== 'customer' || ret.settlement !== 'cashRefund' || ret.amount <= 0) return
    if (ret.refundPostingUuid && (!ret.deleted || ret.refundReversal)) {
      await ensureCash({ uuid: ret.refundPostingUuid, date: ret.date, type: 'refund',
        amount: -ret.amount, box: 'دکان', note: 'مرجوعی: ' + ret.partyName })
    }
    if (ret.deleted && ret.refundReversal) {
      const { uuid, date } = ret.refundReversal
      await ensureCash({ uuid, date, type: 'refund', amount: ret.amount, refId: id, box: 'دکان', note: 'ابطال مرجوعی — ' + ret.partyName })
    }
  }
}

export async function applyRemoteRow(table: SyncTable, row: { uuid: string; deleted: boolean; data: Record<string, unknown> }) {
  const rec = await decodeRefs(table, row.data, !row.deleted)
  delete rec.linkedCash
  rec.uuid = row.uuid
  rec.deleted = row.deleted
  await writeAsRemote([...SYNC_TABLES, 'syncState'], async () => {
    const existing = await db.table(table).where('uuid').equals(row.uuid).first()
    if (table === 'payments' && (rec.consumption || existing?.consumption)) {
      if (!row.data.partyUuid || row.data.linkedCash || !validConsumption(rec, existing))
        throw new RecoverableSyncReferenceError('سند جنس مصرفی نادرست است یا در دو دستگاه فرق دارد.')
      if (existing?.deleted && !rec.deleted) return
    }
    // A rent offset is immutable. Its only later revision is cancellation.
    if (table === 'payments' && existing && (existing.rentOffset || rec.rentOffset)) {
      const link = rec.rentOffset as { sourceUuid?: string; contractUuid?: string } | undefined
      if (!link || !existing.rentOffset || existing.rentOffset.sourceUuid !== link.sourceUuid ||
          existing.rentOffset.contractUuid !== link.contractUuid || existing.amount !== rec.amount)
        throw new RecoverableSyncReferenceError('معلومات انتقال قرض به کرایه در دو دستگاه فرق دارد.')
      if (existing.deleted && !rec.deleted) return
    }
    if ((table === 'returns' && rec.saleClaim) || (table === 'sales' && row.deleted) ||
        (table === 'cashMovements' && rec.type === 'refund')) {
      // Durable across interrupted pages. Review after all linked rows arrive.
      await db.syncState.put({ key: 'reviewRefunds', value: true })
    }
    if (rec.countEvidence || rec.countParent) {
      await db.syncState.put({ key: 'reviewCounts', value: true })
    }
    const oldMeta = existing?.directTrade as { uuid?: string; revision?: string; previousRevision?: string } | undefined
    const newMeta = rec.directTrade as { uuid?: string; revision?: string; previousRevision?: string } | undefined
    // A delayed predecessor must never roll a document back after its direct successor.
    if (oldMeta?.revision && newMeta?.revision && oldMeta.previousRevision === newMeta.revision) return
    if (oldMeta?.uuid && newMeta?.uuid && oldMeta.revision !== newMeta.revision &&
        newMeta.previousRevision !== oldMeta.revision) {
      const evidence = [oldMeta.revision, newMeta.revision].filter((value): value is string => Boolean(value)).sort()
      await db.syncState.put({ key: `directConflict:${oldMeta.uuid}:${table}:${row.uuid}`, value: evidence })
      // A deterministic local winner makes repeated/reversed replay converge,
      // while the retained marker keeps the trade blocked for human review.
      if ((oldMeta.revision ?? '') > (newMeta.revision ?? '')) return
    }
    const receiptDecision = receiptReplayDecision(table, existing as Record<string, unknown> | undefined, rec)
    if (receiptDecision.conflict) {
      await db.syncState.put({
        key: `goodsReceiptConflict:${receiptDecision.conflict.receiptUuid}:${table}:${row.uuid}`,
        value: receiptDecision.conflict.evidence
      })
    }
    if (receiptDecision.keepExisting) return
    if (existing) await applyCashLinks(table, row.data, existing.id)
    if (MASTERS.includes(table)) {
      if (existing) {
        // فیلدهای مشتقی (موجودی/قرض) محلی را نگه می‌داریم — اسناد آن‌ها را اصلاح می‌کنند
        if (table === 'variants') rec.stockQty = existing.stockQty
        if (table === 'customers' || table === 'suppliers') rec.balance = existing.balance
        await db.table(table).update(existing.id, { ...rec, id: existing.id })
      } else {
        delete rec.id
        // مقادیر مشتقی همیشه از اسناد بازسازی می‌شوند
        if (table === 'variants') rec.stockQty = 0
        if (table === 'customers' || table === 'suppliers') rec.balance = 0
        await db.table(table).add(rec)
      }
    } else {
      if (!existing) {
        delete rec.id
        const wasDeleted = Boolean(rec.deleted)
        const id = await db.table(table).add(rec)
        await applyCashLinks(table, row.data, Number(id))
        await applyLinkedCash(table, rec, Number(id))
        if (!wasDeleted) await applyDocEffects(table, rec, false)
        if (table === 'adjustments' && rec.goodsReceiptChild) {
          await rebuildReceiptAdjustmentCosts((rec.goodsReceiptChild as { receiptUuid: string }).receiptUuid)
        }
        if (table === 'payments' && rec.goodsReceipt) {
          await rebuildReceiptAdjustmentCosts((rec.goodsReceipt as { receiptUuid: string }).receiptUuid)
        }
      } else if (table === 'purchases') {
        // خرید اکنون می‌تواند قیمت اصلاح‌شده داشته باشد. اثر سند قبلی را برمی‌گردانیم
        // و اثر نسخهٔ تازه را اعمال می‌کنیم تا قرض تأمین‌کننده در موبایل دوم هم درست بماند.
        await replaceDocument(table, existing, rec)
        // قیمت تمام‌شده از اسناد بازسازی می‌شود — نه با جمعِ تدریجی که با ops فرق داشت
        await applyRebuiltCosts()
      } else if (table === 'sales' || table === 'returns') {
        await applyLinkedCash(table, rec, existing.id)
        // اصلاح قیمت خرید می‌تواند فقط unitCost فروش و مرجوعی وابسته را عوض کند.
        // اثر گدام/قرض را برمی‌گردانیم و نسخهٔ تازه را اعمال می‌کنیم؛ چون در
        // اصلاح قیمت این اثرها برابر اند، تعداد و حساب‌ها خالصاً صفر تغییر می‌کنند.
        await replaceDocument(table, existing, rec)
        await applyRebuiltCosts()
      } else if (table === 'payments') {
        // دو دستگاه ممکن است همان پرداخت را همزمان اصلاح کنند. سند جایگزین
        // uuid ثابت دارد؛ نسخهٔ برنده باید اثر نسخهٔ محلی را برگرداند و اثر
        // تازه را اعمال کند، نه اینکه هر دو پرداخت در حساب بمانند.
        await replaceDocument(table, existing, rec)
        if (rec.goodsReceipt) await rebuildReceiptAdjustmentCosts((rec.goodsReceipt as { receiptUuid: string }).receiptUuid)
      } else if (table === 'adjustments' && (existing.goodsReceiptChild || rec.goodsReceiptChild)) {
        await replaceDocument(table, existing, rec)
        const child = (rec.goodsReceiptChild ?? existing.goodsReceiptChild) as { receiptUuid: string }
        await rebuildReceiptAdjustmentCosts(child.receiptUuid)
      } else if (table === 'expenses') {
        // A correction can change or clear the creditor as well as the amount.
        // Full replacement also removes optional fields omitted by JSON.
        if (!existing.deleted) await applyDocEffects(table, existing, true)
        await db.expenses.put({ ...rec, id: existing.id } as typeof existing)
        if (!rec.deleted) await applyDocEffects(table, rec, false)
      } else if (table === 'cashMovements') {
        // A correction can reuse a cash UUID with a different amount. Its
        // parent already applied the winning posting atomically. A delayed
        // standalone copy must not override it or its local reference.
        const parentTable = cashParentTable(existing.type)
        if (parentTable && existing.refId != null) {
          const parent = await db.table(parentTable).get(existing.refId)
          if (parent?.cashPostingUuid === row.uuid || parent?.cashReversalUuid === row.uuid) {
            // Older clients can send a winning payment and its cash in
            // separate rows. Accept the cash when it matches the document.
            const delta = parentTable === 'payments' ? parent.cashDelta
              : parentTable === 'expenses' && typeof parent.cashPaid === 'number' ? -parent.cashPaid : undefined
            if (typeof delta === 'number') {
              const expected = parent.cashReversalUuid === row.uuid ? -delta : delta
              if (rec.amount !== expected || (existing.amount === expected && !existing.deleted)) return
            }
            rec.refId = existing.refId
          }
        }
        await db.table(table).update(existing.id, { ...existing, ...rec, id: existing.id, uuid: existing.uuid })
      } else if (row.deleted && !existing.deleted) {
        // رد حذف/اصلاح (چه کسی، کی، کدام سند جایش را گرفت) هم با حذف می‌آید؛ اثر از نسخهٔ محلی برمی‌گردد
        await db.table(table).update(existing.id, { ...existing, ...rec, id: existing.id, uuid: existing.uuid, deleted: true })
        await applyDocEffects(table, existing as unknown as Record<string, unknown>, true)
      }
    }
  })
}

let syncing = false
let timer: ReturnType<typeof setInterval> | null = null

async function currentGeneration(shopId: string): Promise<number> {
  const supa = (await getSupa())!
  const { data, error } = await supa.from('shops').select('restore_generation').eq('id', shopId).single()
  if (error) throw new Error(`shops: ${error.message}`)
  return Number(data.restore_generation ?? 0)
}

async function clearForGeneration(shopId: string, generation: number): Promise<void> {
  const { exportBackup } = await import('./ops')
  await db.transaction('rw', [...SYNC_TABLES, 'syncState', 'settings', 'candidates', 'recoveryCopies'], async () => {
    const previous = await getState('cloudShopId')
    // Save the whole graph, including references required by offline documents.
    // If local storage is full the transaction aborts before clearing any data.
    if (previous === shopId || !previous) {
      await db.recoveryCopies.add({ shopId, savedAt: Date.now(), json: await exportBackup() })
    }
    for (const table of SYNC_TABLES) await db.table(table).clear()
    await db.syncState.clear()
    await db.syncState.bulkPut([
      { key: 'cloudShopId', value: shopId },
      { key: 'restoreGeneration', value: generation }
    ])
  })
}

export function shouldResetForGeneration(
  localShop: string | undefined,
  localGeneration: number | undefined,
  remoteShop: string,
  remoteGeneration: number,
  hasSyncHistory: boolean
): boolean {
  if (localShop && localShop !== remoteShop) return true
  if (localGeneration !== undefined) return localGeneration !== remoteGeneration

  // A device that synchronized with an older app version has cursors but no
  // stored generation. Once the server generation is above zero, its local
  // rows predate a full restore and must not be uploaded into the new snapshot.
  return remoteGeneration > 0 && hasSyncHistory
}

/**
 * A full restore increments the shop generation. Every updated device then
 * discards its stale synchronized tables before it can push them back.
 */
async function ensureGeneration(shopId: string): Promise<number> {
  const generation = await currentGeneration(shopId)
  const localShop = (await getState('cloudShopId')) as string | undefined
  const localGeneration = (await getState('restoreGeneration')) as number | undefined
  const hasSyncHistory =
    localGeneration === undefined &&
    (await db.syncState.filter((row) => row.key.startsWith('push:') || row.key.startsWith('pull:')).count()) > 0

  if (shouldResetForGeneration(localShop, localGeneration, shopId, generation, hasSyncHistory)) {
    await clearForGeneration(shopId, generation)
  } else {
    await setState('cloudShopId', shopId)
    await setState('restoreGeneration', generation)
  }
  return generation
}

export async function pauseSyncForRestore(): Promise<void> {
  stopSync()
  const deadline = Date.now() + 30_000
  while (syncing && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50))
  if (syncing) throw new Error('همگام‌سازی هنوز روان است؛ چند لحظه بعد دوباره کوشش کنید')
}

export async function hasPendingCloudRestore(): Promise<boolean> {
  return Boolean(await getState('restorePending'))
}

interface RestoreStageRow {
  batch_id: string
  shop_id: string
  table_name: string
  uuid: string
  device_id: string
  deleted: boolean
  data: Record<string, unknown>
}

/**
 * Keep PostgREST requests small enough for backups that contain product photos.
 * A single large row is still sent by itself so the server can return a useful
 * size error instead of silently omitting it.
 */
function restoreChunks(rows: RestoreStageRow[], maxBytes = 400_000, maxRows = 100): RestoreStageRow[][] {
  const chunks: RestoreStageRow[][] = []
  let chunk: RestoreStageRow[] = []
  let bytes = 2
  for (const row of rows) {
    const rowBytes = JSON.stringify(row).length + 1
    if (chunk.length && (chunk.length >= maxRows || bytes + rowBytes > maxBytes)) {
      chunks.push(chunk)
      chunk = []
      bytes = 2
    }
    chunk.push(row)
    bytes += rowBytes
  }
  if (chunk.length) chunks.push(chunk)
  return chunks
}

/**
 * Upload the complete local backup into an isolated staging area, then ask
 * PostgreSQL to verify and activate it in one transaction. Until commit, the
 * live cloud generation is untouched and other devices continue seeing the
 * previous complete snapshot.
 */
export async function replaceCloudWithLocalSnapshot(): Promise<{ shopId: string; generation: number }> {
  const supa = await getSupa()
  if (!supa) throw new Error('سرور تنظیم نشده')
  const profile = await getProfile()
  if (!profile || profile.role !== 'owner') throw new Error('فقط مالک می‌تواند همهٔ موبایل‌ها را با بکاپ عوض کند')
  const deviceId = await getDeviceId()
  const snapshotStartedAt = Date.now()
  const expectedCounts: Record<string, number> = {}
  const stagedByTable = new Map<SyncTable, RestoreStageRow[]>()

  // Build and encode the entire snapshot before creating a server batch. This
  // catches malformed local records while the old cloud copy is still live.
  const revisions = new Map<SyncTable, Map<string, number>>()
  await db.transaction('r', [...SYNC_TABLES], async () => {
    for (const table of SYNC_TABLES) {
      const staged: RestoreStageRow[] = []
      const stamps = new Map<string, number>()
      for (const row of await db.table(table).toArray()) {
        if (!row.uuid) throw new Error(`بکاپ ناقص است: شناسهٔ ${table} یافت نشد`)
        stamps.set(row.uuid, row.localUpdatedAt)
        staged.push({
          batch_id: '',
          shop_id: profile.shop_id,
          table_name: REMOTE[table],
          uuid: row.uuid,
          device_id: deviceId,
          deleted: Boolean(row.deleted),
          data: await encodeRefs(table, row)
        })
      }
      expectedCounts[REMOTE[table]] = staged.length
      stagedByTable.set(table, staged)
      revisions.set(table, stamps)
    }
  })

  let batchId: string | null = null
  try {
    const { data: begun, error: beginError } = await supa.rpc('begin_shop_restore_batch', {
      requested_counts: expectedCounts
    })
    if (beginError) throw new Error(`آماده‌سازی سرور: ${beginError.message}`)
    batchId = String(begun ?? '')
    if (!batchId) throw new Error('سرور شمارهٔ جایگزینی را نداد')

    for (const table of SYNC_TABLES) {
      const rows = (stagedByTable.get(table) ?? []).map((row) => ({ ...row, batch_id: batchId! }))
      for (const chunk of restoreChunks(rows)) {
        const { error } = await supa.from('restore_staging').insert(chunk)
        if (error) throw new Error(`فرستادن ${REMOTE[table]}: ${error.message}`)
      }
    }

    const { data: committed, error: commitError } = await supa.rpc('commit_shop_restore_batch', {
      target_batch: batchId
    })
    if (commitError) throw new Error(`فعال‌سازی بکاپ: ${commitError.message}`)
    const generation = Number(committed)
    if (!Number.isSafeInteger(generation) || generation < 0) throw new Error('نسخهٔ تازهٔ سرور معتبر نیست')

    const stateRows = [
      { key: 'cloudShopId', value: profile.shop_id },
      { key: 'restoreGeneration', value: generation },
      // Rows modified after snapshotStartedAt must still be sent normally.
      ...SYNC_TABLES.map((table) => ({ key: `push:${table}`, value: snapshotStartedAt - 1 }))
    ]
    await writeAsRemote([...SYNC_TABLES, 'syncState'], async () => {
      // Only acknowledge the exact revisions in the committed snapshot.
      // A sale entered while staging was in flight still needs to go out.
      for (const [table, stamps] of revisions) {
        await db.table(table).where('uploadDirty').equals(1)
          .filter(r => stamps.get(r.uuid) === r.localUpdatedAt).modify({ uploadDirty: 0 })
      }
      await db.syncState.bulkPut(stateRows)
      await db.syncState.bulkDelete(['restorePending', 'restoreSource'])
    })
    return { shopId: profile.shop_id, generation }
  } catch (error) {
    if (batchId) {
      // Abort only removes isolated staging rows; the previous live cloud copy
      // remains untouched even if this cleanup request itself cannot connect.
      try {
        await supa.rpc('abort_shop_restore_batch', { target_batch: batchId })
      } catch {
        // The next begin call also removes abandoned pending batches.
      }
    }
    throw error
  }
}

export async function syncNow(throwOnError = false): Promise<void> {
  if (syncing) {
    if (throwOnError) throw new Error('همگام‌سازی هنوز روان است؛ پس از پایان دوباره کوشش کنید')
    return
  }
  // Lock before the first await so two callers cannot start concurrent runs.
  syncing = true
  let failureState: SyncStatus['state'] = 'error'
  setStatus({ state: 'syncing', message: undefined })
  try {
    if (!navigator.onLine) {
      failureState = 'offline'
      throw new Error('اینترنت وصل نیست؛ تغییرات در این دستگاه مانده است')
    }
    const supa = await getSupa()
    if (!supa) {
      failureState = 'off'
      throw new Error('سرور تنظیم نشده؛ همگام‌سازی انجام نشد')
    }
    const { data: auth, error: authError } = await supa.auth.getSession()
    if (authError) throw authError
    if (!auth.session) {
      failureState = 'off'
      throw new Error('برای همگام‌سازی وارد حساب کاربری شوید')
    }
    if (await hasPendingCloudRestore()) {
      throw new Error('جایگزینی بکاپ نیمه‌تمام است؛ همان فایل بکاپ را دوباره جایگزین کنید')
    }
    const profile = await getProfile()
    if (!profile) throw new Error('پروفایل یافت نشد')
    const generation = await ensureGeneration(profile.shop_id)
    await prepareInitialCategories(profile.shop_id, generation)
    const deviceId = await getDeviceId()
    const mergeOnly = (await getState('restorePushMode')) === 'merge'
    // Resolve document winners before selecting cash for upload. If the
    // previous run stopped after uploading a correction, another device may
    // have replaced it. applyCashLinks then supersedes the pending old cash.
    const documents = SYNC_TABLES.filter(t => t !== 'cashMovements')
    // New postings made during the download must wait for their own
    // documents to upload in the next cycle.
    const lastCashId = (await db.cashMovements.orderBy('id').last())?.id ?? 0
    for (const t of documents) await pushTable(t, profile.shop_id, deviceId, generation, mergeOnly)
    await pushUnsentRows(profile.shop_id, deviceId, generation)
    for (const t of documents) await pullTable(t, deviceId, generation)
    await pushTable('cashMovements', profile.shop_id, deviceId, generation, mergeOnly, lastCashId)
    await db.syncState.delete('restorePushMode')
    await pullTable('cashMovements', deviceId, generation)
    // Also check existing installations once, even with an up-to-date cursor.
    if (await getState('reviewRefunds') || !(await getState('refundPairsReviewed'))) await reviewRefunds()
    if (await getState('reviewCounts')) await reviewCounts()
    await repairMisplacedRefs(generation)
    const lastSync = Date.now()
    await setState('lastSuccessfulSync', lastSync)
    setStatus({ state: 'ok', lastSync, message: undefined })
  } catch (e) {
    setStatus({ state: failureState, message: e instanceof Error ? e.message : String(e) })
    if (throwOnError) throw e
  } finally {
    syncing = false
  }
}

const resumeSync = () => { void syncNow() }

export function startSync(): void {
  if (timer) return
  void syncNow()
  timer = setInterval(() => void syncNow(), 30_000)
  window.addEventListener('online', resumeSync)
  window.addEventListener('focus', resumeSync)
}

export function stopSync(): void {
  if (timer) clearInterval(timer)
  timer = null
  window.removeEventListener('online', resumeSync)
  window.removeEventListener('focus', resumeSync)
}
