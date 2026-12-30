import { payableLimit } from './fixedExpenses'
import { applyRebuiltCosts, historicalCostRevision, landedUnitCost, weightedCost } from './costing'
import { hasShopRecords, mergeShopRecords } from './backupMerge'
import { applyDocument, effectsOf } from './effects'
import { GOODS_RECEIPT_ERROR } from './customerGoodsReceiptTypes'
import { reviewCounts, unresolved } from './countConflicts'
import { reviewRefunds } from './refundConflicts'
import { validateBackup } from './backupValidation'
import { validateDirectBackup } from './directTradeBackup'
import { validateCustomerGoodsReceiptBackup, validateCustomerGoodsReceiptConflictEvidence } from './customerGoodsReceiptBackup'
import { calculateShipping, type ShippingAmounts } from './shipping'
import { checkPurchaseReturn, checkReturn, priorReturnsOf, priorSupplierReturnsOf } from './returns'
import { fmtMoney, startOfDay } from './format'
import { checkPartnerName, checkShareRoom, effectiveShareDate, participatesOn, shareAt } from './shareSchedule'
import { afn, boxOf, postCashMovement as movement, SHOP_BOX } from './financialPosting'
import { db, makeSku, newUuid, SYNC_TABLES, landingUnpaidOf, landingSarrafOwed, saleCashPaid, saleCreditAmount, DEFAULT_EXPENSE_CATEGORIES, type Customer, type Variant, type Sale, type SaleLine, type HistoricalGoodsLine, type Purchase, type PurchaseLine, type Payment, type Expense, type Adjustment, type ReturnDoc, type CashMovement, type Supplier, type LenderAction } from '../db'

// خوانندهٔ مشترک، در db.ts زندگی می‌کند تا sync و integrity هم بتوانند بخوانند
export { landingUnpaidOf }

/**
 * پول همیشه به افغانی صحیح — تا در تقسیم و جمع، کسر و «پول گم‌شده» پیدا نشود.
 * قیمت تمام‌شدهٔ فی‌جوړه از این قاعده مستثنی است، چون میانگین است نه پول واقعی.
 */
export { afn, boxOf, SHOP_BOX }

const DIRECT_SALE_ERROR = 'این سند فروش مستقیم است؛ اصلاح یا لغو آن را از «جزئیات فروش مستقیم» انجام دهید.'
const DIRECT_PURCHASE_ERROR = 'این سند خرید مستقیم است؛ اصلاح یا لغو آن را از «جزئیات فروش مستقیم» انجام دهید.'
const DIRECT_PAYMENT_ERROR = 'این پرداخت مربوط به فروش مستقیم است؛ اصلاح یا لغو آن را از «جزئیات فروش مستقیم» انجام دهید.'

function assertOrdinarySale(sale: Sale): void {
  if (sale.goodsReceiptChild || sale.goodsReceiptLines) throw new Error(GOODS_RECEIPT_ERROR)
  if (sale.directTrade) throw new Error(DIRECT_SALE_ERROR)
}

function assertOrdinaryPurchase(purchase: Purchase): void {
  if (purchase.directTrade) throw new Error(DIRECT_PURCHASE_ERROR)
}

function assertOrdinaryPayment(payment: Payment): void {
  if (payment.consumption) throw new Error('جنس مصرفی را از دفتر مشتری برگشت دهید.')
  if (payment.rentOffset || payment.via === 'rent') throw new Error('انتقال قرض فقط از دفتر کرایه برگشت می‌شود.')
  if (payment.goodsReceipt) throw new Error(GOODS_RECEIPT_ERROR)
  if (payment.directPayment) throw new Error(DIRECT_PAYMENT_ERROR)
  if (payment.capitalConversion) throw new Error('سند تبدیل قرض به سرمایه جداگانه حذف یا اصلاح نمی‌شود')
}

/**
 * شناسهٔ ثابت برای سند جایگزین: اگر دو دستگاه همان سند را همزمان اصلاح کنند،
 * هر دو همان uuid را می‌سازند و سرور به‌جای دو پرداخت، فقط آخرین نسخه را نگه می‌دارد.
 */
function correctionUuid(seed: string): string {
  const hashes = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35]
  for (let i = 0; i < seed.length; i++) {
    const code = seed.charCodeAt(i)
    for (let j = 0; j < hashes.length; j++) {
      hashes[j] = Math.imul(hashes[j] ^ (code + j * 97), 0x01000193 + j * 2)
      hashes[j] ^= hashes[j] >>> 13
    }
  }
  const raw = hashes.map((value) => (value >>> 0).toString(16).padStart(8, '0')).join('')
  const versioned = `${raw.slice(0, 12)}5${raw.slice(13)}`
  const variant = ((Number.parseInt(versioned[16], 16) & 0x3) | 0x8).toString(16)
  const hex = `${versioned.slice(0, 16)}${variant}${versioned.slice(17)}`
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

/**
 * تقسیم یک مبلغ صحیح به سهم‌های صحیح، به نسبت وزن‌ها.
 * باقی‌ماندهٔ افغانی به بزرگ‌ترین کسرها داده می‌شود تا جمع سهم‌ها دقیقاً برابر مبلغ شود.
 */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0)
  if (sum <= 0) return weights.map(() => 0)
  const whole = afn(total)
  const raw = weights.map((w) => (whole * w) / sum)
  const out = raw.map((r) => Math.floor(r))
  let rest = whole - out.reduce((a, b) => a + b, 0)
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i)
  for (let k = 0; rest > 0 && k < order.length; k++, rest--) out[order[k].i]++
  return out
}


/**
 * انتقال پول بین جاها (دکان ← خانه ← صراف).
 * دو سند ثبت می‌شود و اثر خالص روی پول کل صفر است — نه مصرف است و نه برداشت،
 * پس در مفاد و در سهم شرکا هیچ تغییری نمی‌دهد.
 */
export async function transferCash(from: string, to: string, amount: number, note?: string): Promise<void> {
  amount = afn(amount)
  if (amount <= 0) throw new Error('مبلغ باید بیشتر از صفر باشد')
  if (from.trim() === to.trim()) throw new Error('مبدأ و مقصد یکی است')
  return db.transaction('rw', db.cashMovements, async () => {
    const transferUuid = newUuid()
    await movement({ date: Date.now(), type: 'transfer', box: from, amount: -amount, note: note?.trim() || `انتقال به ${to}`, transferUuid })
    await movement({ date: Date.now(), type: 'transfer', box: to, amount, note: note?.trim() || `انتقال از ${from}`, transferUuid })
  })
}

export interface CancelTransferImpact {
  amount: number
  fromBox: string
  toBox: string
  /** موجودی مقصد بعد از برداشتن ورودی — اگر منفی شود ابطال ممکن نیست */
  toBalanceAfter: number
}

async function findTransferPair(m: CashMovement): Promise<CashMovement | undefined> {
  const live = await db.cashMovements.filter((x) => !x.deleted && x.type === 'transfer' && x.id !== m.id).toArray()
  if (m.transferUuid) return live.find((x) => x.transferUuid === m.transferUuid)
  // اسناد کهنه بدون پیوند: هم‌مقدارِ مخالف در جای دیگر، نزدیک به همین وقت
  const cands = live.filter(
    (x) => boxOf(x) !== boxOf(m) && x.amount === -m.amount && Math.abs(x.date - m.date) < 60_000 && !x.cancelledReason
  )
  return cands.length === 1 ? cands[0] : undefined
}

/** اثر ابطال یک انتقال، بدون نوشتن هیچ عددی */
export async function cancelTransferImpact(
  movementId: number
): Promise<CancelTransferImpact | null> {
  const m = await db.cashMovements.get(movementId)
  if (!m || m.deleted || m.type !== 'transfer') return null
  const pair = await findTransferPair(m)
  if (!pair) return null
  const fromM = m.amount < 0 ? m : pair
  const toM = m.amount < 0 ? pair : m
  const balTo = await cashBalance(boxOf(toM))
  return {
    amount: Math.abs(m.amount),
    fromBox: boxOf(fromM),
    toBox: boxOf(toM),
    toBalanceAfter: balTo - Math.abs(m.amount)
  }
}

/**
 * ابطال امن انتقال بین جاها: هر دو نیمه علامت حذف می‌خورند و پول به مبدأ برمی‌گردد.
 * اگر پول به مقصد خرج شده و موجودی نمی‌رسد، ابطال رد می‌شود تا صندوق منفی نشود.
 */
export async function cancelTransfer(movementId: number, reason: string): Promise<void> {
  if (!reason.trim()) throw new Error('دلیل ابطال را بنویسید')
  return db.transaction('rw', db.cashMovements, async () => {
    const m = await db.cashMovements.get(movementId)
    if (!m || m.deleted) throw new Error('سند انتقال یافت نشد')
    if (m.type !== 'transfer') throw new Error('این سند انتقال نیست')
    const pair = await findTransferPair(m)
    if (!pair) throw new Error('جفت سند این انتقال پیدا نشد؛ دستی بررسی کنید')
    const toM = m.amount > 0 ? m : pair
    const toBal = await cashBalance(boxOf(toM))
    if (toBal < Math.abs(m.amount)) {
      throw new Error(
        `پول به «${boxOf(toM)}» خرج شده است و برنمی‌گردد! موجودی: ${new Intl.NumberFormat('fa-AF').format(toBal)} ؋`
      )
    }
    const now = Date.now()
    await db.cashMovements.update(m.id!, { deleted: true, cancelledReason: reason.trim(), cancelledAt: now })
    await db.cashMovements.update(pair.id!, { deleted: true, cancelledReason: reason.trim(), cancelledAt: now })
  })
}

/** موجودی هر جای پول، و مجموع کل */
export async function boxBalances(): Promise<{ boxes: { name: string; balance: number }[]; total: number }> {
  const all = await db.cashMovements.filter((m) => !m.deleted).toArray()
  const map = new Map<string, number>()
  for (const m of all) map.set(boxOf(m), (map.get(boxOf(m)) ?? 0) + m.amount)
  if (!map.has(SHOP_BOX)) map.set(SHOP_BOX, 0)
  const boxes = [...map.entries()]
    .map(([name, balance]) => ({ name, balance }))
    .sort((a, b) => (a.name === SHOP_BOX ? -1 : b.name === SHOP_BOX ? 1 : b.balance - a.balance))
  return { boxes, total: boxes.reduce((s, b) => s + b.balance, 0) }
}

/**
 * جایی که پولِ یک سند رفته بود — برای برگرداندن در همان جا.
 * جای ثبت‌شده روی خودِ سند مقدم است. refId حرکت صندوق شمارهٔ محلیِ موبایلی است که سند را ساخت؛
 * در موبایل دوم همان شمارهٔ سند دیگری است. پس حرکت فقط برای سندهای قدیمیِ بی‌جا و فقط با اثر
 * کاملش (شماره + تاریخ + مبلغ) پیدا می‌شود، وگرنه «دکان».
 */
async function documentBox(docBox: string | undefined, refId: number | undefined, fingerprint: (m: CashMovement) => boolean): Promise<string> {
  if (docBox?.trim()) return docBox.trim()
  if (refId === undefined) return SHOP_BOX
  const orig = await db.cashMovements.filter((m) => !m.deleted && m.refId === refId && fingerprint(m)).first()
  return orig ? boxOf(orig) : SHOP_BOX
}

/** ثبت فروش: کاهش گدام + قرض مشتری + ورود نقد به صندوق در یک تراکنش */
export async function addSale(sale: Sale): Promise<number> {
  assertOrdinarySale(sale)
  if (!sale.lines.length) throw new Error('حداقل یک جنس اضافه کنید')
  sale.total = afn(sale.total)
  sale.paid = afn(sale.paid)
  if (![sale.total, sale.paid, saleCashPaid(sale)].every(Number.isSafeInteger)) throw new Error('مبلغ فروش درست نیست')
  // پول اضافه (بازگشت به مشتری) در صندوق نمی‌ماند؛ اگر ثبت شود، صندوق بیشتر از پول واقعی نشان می‌دهد.
  if (saleCashPaid(sale) > sale.total) throw new Error('پول دریافتی از مجموع فروش بیشتر است؛ باقی را به مشتری پس بدهید — فقط مجموع در صندوق ثبت می‌شود.')
  if (sale.discount !== undefined) sale.discount = afn(sale.discount)
  // جوړه عدد صحیح است؛ نیم جوړه یا تعداد منفی گدام را به عدد ناممکن می‌برد
  if (sale.lines.some((l) => !Number.isInteger(l.qty) || l.qty <= 0)) throw new Error('تعداد هر جنس باید عدد صحیح و بیشتر از صفر باشد')
  sale.lines.forEach((l) => (l.unitPrice = afn(l.unitPrice)))
  // مجموع همیشه «قیمت جنس − تخفیف» است؛ ورنه پولی وارد صندوق یا قرض می‌شود که مفاد آن را نمی‌شناسد.
  // «−» اشتباهی در خانهٔ نقد، پول را از صندوق بیرون می‌برد و قرض مشتری را بیشتر از فروش می‌کرد.
  if (sale.lines.some((l) => l.unitPrice < 0)) throw new Error('قیمت جنس منفی نمی‌شود')
  const gross = sale.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0)
  const discount = sale.discount ?? 0
  if (discount < 0 || discount > gross) throw new Error('تخفیف باید بین صفر و قیمت جنس باشد')
  if (sale.total !== gross - discount) throw new Error('مجموع فروش با قیمت جنس و تخفیف نمی‌خواند')
  if (sale.paid < 0 || (sale.cashPaid ?? 0) < 0) throw new Error('پول دریافتی منفی نمی‌شود')
  // پولی که نگرفته‌اید باید به نام کسی قرض شود؛ وگرنه قرض در هیچ حسابی نمی‌نشست و گم می‌شد
  const remainder = saleCreditAmount(sale)
  if (remainder > 0 && !sale.customerId) throw new Error('برای فروش قرضی باید مشتری انتخاب شود')
  return db.transaction('rw', db.sales, db.variants, db.customers, db.cashMovements, async () => {
    const wanted = new Map<number, number>()
    for (const line of sale.lines) {
      const v = await db.variants.get(line.variantId)
      if (!v) throw new Error('جنس یافت نشد')
      // چند خط از یک سایز روی هم حساب می‌شود، نه هر خط جدا
      wanted.set(line.variantId, (wanted.get(line.variantId) ?? 0) + line.qty)
      if (v.stockQty < (wanted.get(line.variantId) ?? 0)) throw new Error(`موجودی کافی نیست: ${line.productName} ${line.size}`)
      // قیمت خرید همین لحظه در فاکتور ثبت می‌شود تا مفاد بعداً تغییر نکند
      line.unitCost = v.purchasePrice
    }
    // گدام و قرض مشتری از همان قاعدهٔ مشترک (effects.ts) کم و زیاد می‌شود، نه دستی
    await applyDocument('sales', sale, 1, {
      missing: 'جنس یا حساب مشتری یافت نشد؛ فهرست را دوباره بررسی کنید', rejectDeleted: true,
      noNegativeStock: 'موجودی کافی نیست', wholeNumbers: 'مبلغ یا تعداد فروش درست نیست'
    })
    if (remainder > 0 && sale.promiseDate && sale.customerId) {
      await db.customers.update(sale.customerId, { promiseDate: sale.promiseDate, promiseSetAt: sale.date })
    }
    const cash = saleCashPaid(sale)
    const cashPostingUuid = cash ? newUuid() : undefined
    const id = (await db.sales.add({ ...sale, cashPostingUuid })) as number
    if (cash !== 0) await movement({ uuid: cashPostingUuid, date: sale.date, type: 'sale', refId: id, amount: cash, note: sale.customerName })
    return id
  })
}

// A sold-out size (or the whole product) may have been archived since sale.
// Restore the same identities, never a duplicate SKU, in the reversal transaction.
async function restoreStockDestination(variantId: number): Promise<Variant> {
  const variant = await db.variants.get(variantId)
  if (!variant) throw new Error('سایز اصلی یافت نشد؛ اول گدام را بررسی کنید.')
  const product = await db.products.get(variant.productId)
  if (!product) throw new Error('جنس اصلی یافت نشد؛ اول گدام را بررسی کنید.')
  if (product.deleted) await db.products.update(product.id!, { deleted: false })
  if (variant.deleted) await db.variants.update(variantId, { deleted: false })
  return variant
}

async function saleReversal(sale: Sale) {
  const linkedPayment = sale.groupUuid
    ? await db.payments.filter(p => !p.deleted && p.groupUuid === sale.groupUuid).first()
    : undefined
  const linkedReturns = await db.returns.filter(r => !r.deleted && r.kind === 'customer' && r.refId === sale.id).toArray()
  const cash = linkedPayment ? paymentCashDelta(linkedPayment) : saleCashPaid(sale)
  const box = linkedPayment
    ? await documentBox(linkedPayment.box, linkedPayment.id, m => m.date === linkedPayment.date && m.amount === cash)
    : await documentBox(undefined, sale.id, m => m.type === 'sale' && m.date === sale.date && m.amount === cash)
  const refunds = linkedReturns.filter(r => r.settlement === 'cashRefund' && r.amount > 0)
  return { linkedPayment, linkedReturns, cash, box, refunds }
}

const TRANSFER_BLOCK = 'این سند به قرارداد انتقال یافته است. اول انتقال را در دفتر قرارداد برگشت بدهید.'

async function guardTransferredGoods(groupUuid?: string) {
  if (groupUuid && await db.expenses.filter(e => !e.deleted && e.contractTransfer?.groupUuid === groupUuid).first())
    throw new Error(TRANSFER_BLOCK)
}

/** حذف فروش: برگشت گدام + برگشت قرض + خروج نقد */
export async function deleteSale(saleId: number): Promise<void> {
  return db.transaction('rw', [db.sales, db.payments, db.products, db.variants, db.customers, db.suppliers, db.cashMovements, db.purchases, db.adjustments, db.returns, db.expenses], async () => {
    const sale = await db.sales.get(saleId)
    if (!sale || sale.deleted) return
    assertOrdinarySale(sale)
    await guardTransferredGoods(sale.groupUuid)
    if (sale.uuid && await db.payments.filter((p) => !p.deleted && p.shipping?.saleUuid === sale.uuid).first()) {
      throw new Error('این فروش کرایهٔ بار دارد؛ ابتدا سند کرایه را بررسی کنید. مرجوعی جنس کرایه را خودکار پس نمی‌دهد.')
    }
    const { linkedPayment, linkedReturns, cash, box, refunds } = await saleReversal(sale)
    const incoming = quantitiesByVariant(sale.lines)
    for (const r of linkedReturns) for (const line of r.lines) {
      if (line.restock) incoming.set(line.variantId, (incoming.get(line.variantId) ?? 0) - line.qty)
    }
    for (const [id, qty] of incoming) if (qty > 0) await restoreStockDestination(id)
    await applyDocument('sales', sale, -1)
    // کفشِ قرض‌دهنده دو نیمه دارد: فروش برای گدام/مفاد و پرداخت برای حساب شخص.
    // حذف هر کدام باید نیمهٔ دیگر را هم برگرداند تا سند نیمه‌تمام نماند.
    if (linkedPayment) {
      await applyDocument('payments', linkedPayment, -1)
      if (cash !== 0) {
        await movement(
          {
            date: Date.now(),
            type: 'supplierPayment',
            uuid: correctionUuid('cancel:payment:' + linkedPayment.uuid), refId: linkedPayment.id,
            amount: -cash,
            box,
            note: `حذف — ${linkedPayment.partyName}`
          },
          { allowNegative: true }
        )
      }
      await db.payments.update(linkedPayment.id!, { deleted: true })
    }
    // برگشت‌های متصل به همین فروش (مرجوعی/تبادله) هم باید همراه آن بروند
    // تا سند یتیم نماند و مفاد منفی بی‌صاحب در گزارش‌ها نمانَد.
    for (const r of linkedReturns) {
      for (const line of r.lines) {
        if (!line.restock) continue
        const v = await db.variants.get(line.variantId)
        if (v) await db.variants.update(line.variantId, { stockQty: v.stockQty - line.qty })
      }
      if (refunds.includes(r)) {
        await movement({ date: Date.now(), type: 'refund', uuid: correctionUuid('cancel:refund:' + r.uuid), refId: r.id, amount: r.amount, note: `حذف فروش — برگشت مرجوعی ${r.partyName}` })
      } else if (r.settlement === 'reduceDebt' && r.amount > 0 && r.partyId) {
        const c = await db.customers.get(r.partyId)
        if (c) await db.customers.update(r.partyId, { balance: c.balance + r.amount })
      }
      await db.returns.update(r.id!, { deleted: true, refundReversal: refunds.includes(r)
        ? { uuid: correctionUuid('cancel:refund:' + r.uuid), date: Date.now() } : undefined })
    }
    // پول در همان جایی برمی‌گردد که آمده بود
    // در تسویهٔ جفت‌شده، پول مازاد به سند Payment وصل است و همان بالا برگشت.
    const cancellationPosting = cash !== 0 && !linkedPayment
      ? { uuid: correctionUuid('cancel:sale:' + sale.uuid), date: Date.now(), box }
      : undefined
    if (cancellationPosting) {
      // حذفِ اصلاحی است — حتی اگر پول کم شود باید ثبت گردد
      await movement(
        { ...cancellationPosting, type: 'sale', refId: saleId, amount: -cash, note: 'حذف فروش' },
        { allowNegative: true }
      )
    }
    await db.sales.update(saleId, { deleted: true, cancellationPosting })
    // حذف یک سند، تاریخچه را عوض می‌کند و میانگین قیمت به ترتیب رویدادها بند است.
    // پس قیمت دوباره از روی اسنادِ باقی‌مانده ساخته می‌شود تا موبایل دوم هم به
    // همان عدد برسد.
    await applyRebuiltCosts()
  })
}

/**
 * اثر حذف یک فروش بر پول — پیش از تأیید نشان داده می‌شود.
 * حذف هرگز جلو گرفته نمی‌شود (باید بتوان اشتباه را پس گرفت)، ولی اگر پول منفی شود هشدار داده می‌شود.
 */
export async function deleteSaleImpact(
  saleId: number
) {
  const sale = await db.sales.get(saleId)
  if (!sale || sale.deleted) return null
  assertOrdinarySale(sale)
  const { cash, box, linkedReturns, refunds } = await saleReversal(sale)
  const deltas = new Map([[box, -cash]])
  for (const r of refunds) deltas.set(SHOP_BOX, (deltas.get(SHOP_BOX) ?? 0) + r.amount)
  const boxes = await Promise.all([...deltas].map(async ([box, delta]) => {
    const before = await cashBalance(box)
    return { box, before, after: before + delta }
  }))
  return { ...boxes[0], paid: cash, linkedReturns: linkedReturns.length, boxes }
}

// قاعده‌های قیمت تمام‌شده در lib/costing.ts زندگی می‌کنند تا sync و integrity هم همان را ببینند
export { landedUnitCost }

/** ثبت خرید: افزایش گدام (به قیمت تمام‌شده) + قرض ما + خروج نقد + مصارف رسیدن */
export async function addPurchase(purchase: Purchase): Promise<number> {
  assertOrdinaryPurchase(purchase)
  purchase.total = afn(purchase.total)
  purchase.paid = afn(purchase.paid)
  if (purchase.sarrafAmount !== undefined) purchase.sarrafAmount = afn(purchase.sarrafAmount)
  if (!purchase.lines.length) throw new Error('حداقل یک جنس اضافه کنید')
  if (![purchase.total, purchase.paid, purchase.sarrafAmount ?? 0].every(Number.isSafeInteger)) throw new Error('مبلغ خرید درست نیست')
  // همان قاعدهٔ اصلاح خرید: پرداخت و حواله با هم از مجموع بیشتر نمی‌شود. اضافه در هیچ حسابی
  // نمی‌نشست — صندوق کم می‌شد و طلب ما از تأمین‌کننده ثبت نمی‌شد.
  if (purchase.paid < 0 || (purchase.sarrafAmount ?? 0) < 0) throw new Error('پرداخت و حواله منفی نمی‌شود')
  if (purchase.paid + (purchase.sarrafAmount ?? 0) > purchase.total) {
    throw new Error('پرداخت و حواله از مجموع خرید بیشتر است؛ پول اضافه را جداگانه «پرداخت به تأمین‌کننده» ثبت کنید تا طلب شما بماند.')
  }
  if (purchase.lines.some((l) => !Number.isInteger(l.qty) || l.qty <= 0)) throw new Error('تعداد هر جنس باید عدد صحیح و بیشتر از صفر باشد')
  if (purchase.lines.some((l) => l.unitCost < 0)) throw new Error('قیمت خرید منفی نمی‌شود')
  // قرض تأمین‌کننده از «مجموع» می‌آید و قیمت گدام از خطوط — اگر یکی نباشند، دو عدد از هم جدا می‌شوند
  if (purchase.total !== afn(purchase.lines.reduce((s, l) => s + l.qty * l.unitCost, 0))) throw new Error('مجموع خرید با تعداد و قیمت جنس نمی‌خواند')
  return db.transaction('rw', [db.purchases, db.variants, db.suppliers, db.cashMovements, db.sales, db.adjustments, db.returns], async () => {
    // «رسیده» فقط با receivePurchase ساخته می‌شود، نه در لحظهٔ ثبت خرید.
    // اگر اینجا اجازه داده شود، موجودی‌اش نه از سند خرید می‌آید و نه از سند رسید.
    if (purchase.received === true) throw new Error('خرید نو نمی‌تواند «رسیده» ثبت شود')
    const supplier = await db.suppliers.get(purchase.supplierId)
    if (!supplier || supplier.deleted || supplier.fixedContract || supplier.kind === 'partner' || supplier.kind === 'sarraf')
      throw new Error('تأمین‌کنندهٔ فعال را انتخاب کنید')
    for (const line of purchase.lines) {
      const v = await db.variants.get(line.variantId)
      if (!v || v.deleted) throw new Error('جنس یافت نشد')
      // جنس «در راه» تا وقت رسیدن به گدام اضافه نمی‌شود — همان قاعدهٔ lib/effects.ts
      if (purchase.received === undefined) {
        await db.variants.update(line.variantId, {
          stockQty: v.stockQty + line.qty,
          // میانگین وزنی با موجودی قبلی — قیمت تمام‌شده شامل مصارف رسیدن
          purchasePrice: weightedCost(v.stockQty, v.purchasePrice, line.qty, landedUnitCost(purchase, line.unitCost)),
          lastPurchaseAt: Math.max(v.lastPurchaseAt ?? 0, purchase.date)
        })
      }
    }
    const hawala = purchase.sarrafAmount ?? 0
    const remainder = purchase.total - purchase.paid - hawala
    if (remainder > 0) {
      await db.suppliers.update(purchase.supplierId, { balance: supplier.balance + remainder })
    }
    if (hawala > 0) {
      if (!purchase.sarrafId) throw new Error('صراف را انتخاب کنید')
      const sf = await db.suppliers.get(purchase.sarrafId)
      if (!sf || sf.deleted || sf.kind !== 'sarraf') throw new Error('صراف فعال یافت نشد')
      await db.suppliers.update(purchase.sarrafId, { balance: sf.balance + hawala })
    }
    const cashPostingUuid = purchase.paid ? newUuid() : undefined
    const id = (await db.purchases.add({ ...purchase, cashPostingUuid })) as number
    await movement({ uuid: cashPostingUuid, date: purchase.date, type: 'purchase', refId: id, amount: -purchase.paid, note: purchase.supplierName })
    // قیمت تمام‌شده تابعی از اسناد است — بعد از ثبت، از نو ساخته می‌شود تا
    // این موبایل و موبایل دوم دقیقاً به یک عدد برسند
    await applyRebuiltCosts()
    return id
  })
}

/**
 * ثبت مصارف رسیدن بعد از تحویل جنس — برای یک یا چند خرید (یک حمل).
 * مبلغ کل مساوی فی جوړه بین همهٔ جوړه‌های آن خریدها پخش و در قیمت تمام‌شده می‌نشیند.
 * اگر قبلاً مصرفی ثبت شده باشد، مبلغ نو روی آن جمع می‌شود.
 */
/**
 * هر خرید فقط یک صرافِ ثبت‌شده دارد (landingSarrafId). صرافِ دوم روی همان خرید، طلبِ اولی را در
 * دفتر جا می‌گذارد ولی بازسازی از روی سند همه را به صرافِ آخر می‌بندد — دو گوشی دو عدد می‌سازند.
 * پس تا وقتی چیزی به صرافِ اول بدهکاریم، صرافِ دیگر رد می‌شود.
 */
function assertSameSarraf(p: Purchase, sarrafId: number): void {
  if (landingSarrafOwed(p) > 0 && p.landingSarrafId !== undefined && p.landingSarrafId !== sarrafId) {
    throw new Error(`مصارف رسیدن این خرید به «${p.landingSarrafName ?? 'صرافِ دیگر'}» ثبت شده؛ برای صرافِ دیگر جداگانه ثبت نمی‌شود. با همان صراف اصلاح کنید یا مبلغ را «نقد» یا «بعداً» بگیرید.`)
  }
}

/** پولِ نقدی که واقعاً بابت مصارف رسیدن رفته (نه بخش صراف، نه باقیِ «بعداً»): بیشتر از این به صندوق برنمی‌گردد */
function landingCashPart(p: Purchase): number {
  return Math.max(0, (p.landingCost ?? 0) - landingUnpaidOf(p) - landingSarrafOwed(p))
}

// Use the purchase correction replay for units already sold or returned.
async function reviseFreight(purchase: Purchase, change: number) {
  const pairs = purchase.lines.reduce((sum, line) => sum + line.qty, 0)
  if (!pairs || !change || purchase.received === false) return
  const [sales, purchases, adjustments, returns] = await Promise.all([
    db.sales.filter(s => !s.deleted).toArray(), db.purchases.filter(p => !p.deleted).toArray(),
    db.adjustments.filter(a => !a.deleted).toArray(), db.returns.filter(r => !r.deleted).toArray()
  ])
  const revised = historicalCostRevision(purchase.id!, purchase.lines.map(l => l.unitCost + change / pairs),
    sales, purchases, adjustments, returns)
  for (const [id, lines] of revised.sales) await db.sales.update(id, { lines })
  for (const [id, lines] of revised.returns) await db.returns.update(id, { lines })
}

export async function addLandingCost(
  purchaseIds: number[],
  amount: number,
  via: 'cash' | 'sarraf' | 'later',
  sarraf?: { id: number; name: string }
): Promise<void> {
  amount = afn(amount)
  if (amount <= 0 || !purchaseIds.length) return
  return db.transaction('rw', [db.purchases, db.variants, db.suppliers, db.cashMovements, db.sales, db.adjustments, db.returns], async () => {
    const list = (await db.purchases.bulkGet(purchaseIds)).filter((p): p is Purchase => Boolean(p) && !p!.deleted)
    if (!list.length) throw new Error('خریدی یافت نشد')
    for (const purchase of list) assertOrdinaryPurchase(purchase)
    if (via === 'sarraf' && sarraf) for (const purchase of list) assertSameSarraf(purchase, sarraf.id)
    const pairsOf = (p: Purchase) => p.lines.reduce((a, l) => a + l.qty, 0)
    const totalPairs = list.reduce((s, p) => s + pairsOf(p), 0)
    if (totalPairs <= 0) throw new Error('تعداد جوړه صفر است')
    // سهم هر خرید به افغانی صحیح — جمع سهم‌ها دقیقاً برابر مبلغ کل می‌شود
    const shares = allocate(amount, list.map(pairsOf))

    // قیمت تمام‌شده بعد از ثبت مصارف، یک‌جا از روی اسناد بازسازی می‌شود (پایین‌تر)
    for (const [idx, p] of list.entries()) {
      const share = shares[idx]
      await reviseFreight(p, share)
      const unpaidBefore = landingUnpaidOf(p)
      const unpaidAfter = via === 'later' ? unpaidBefore + share : unpaidBefore
      await db.purchases.update(p.id!, {
        landingCost: (p.landingCost ?? 0) + share,
        landingUnpaid: unpaidAfter,
        landingVia: via,
        landingPaid: unpaidAfter <= 0,
        ...(via === 'sarraf' && sarraf
          ? {
              landingSarrafId: sarraf.id,
              landingSarrafName: sarraf.name,
              // فقط بخشِ صراف جمع می‌شود — نه مجموع مصارف رسیدن
              landingSarrafAmount: (p.landingSarrafAmount ?? 0) + share
            }
          : { landingSarrafAmount: p.landingSarrafAmount ?? 0 })
      })
    }

    // قیمت تمام‌شده = تابعی از اسناد. بعد از تغییرِ مصارف رسیدن، دوباره ساخته می‌شود
    // تا این موبایل و موبایل دوم به یک عدد برسند.
    await applyRebuiltCosts()

    const names = list.map((p) => p.supplierName).join('، ')
    const whole = shares.reduce((a, b) => a + b, 0)
    if (via === 'cash') {
      await movement({ date: Date.now(), type: 'landing', refId: list[0].id, amount: -whole, note: `مصارف رسیدن — ${names}` })
    } else if (via === 'sarraf' && sarraf) {
      const sf = await db.suppliers.get(sarraf.id)
      if (sf) await db.suppliers.update(sarraf.id, { balance: sf.balance + whole })
    }
  })
}



/** پرداخت بخشِ «بعداً»ی مصارف رسیدن — نقد از صندوق */
export async function payLanding(purchaseId: number): Promise<void> {
  return db.transaction('rw', db.purchases, db.cashMovements, async () => {
    const p = await db.purchases.get(purchaseId)
    if (!p || p.deleted) return
    assertOrdinaryPurchase(p)
    const due = landingUnpaidOf(p)
    if (due <= 0) return
    await movement({ date: Date.now(), type: 'landing', refId: purchaseId, amount: -due, note: `مصارف رسیدن — ${p.supplierName}` })
    await db.purchases.update(purchaseId, { landingUnpaid: 0, landingPaid: true })
  })
}

export interface LandingCorrectionInput {
  /** مجموع درست مصارف رسیدن این خرید — نه تفاوت */
  newTotal: number
  bucket: 'cash' | 'sarraf' | 'later'
  sarraf?: { id: number; name: string }
  reason: string
}

/**
 * اصلاح امن مصارف رسیدن یک خرید: «مجموع درست» نوشته می‌شود و فقط تفاوتش
 * به صندوق/صراف/باقی‌مانده می‌رود. سندهای قبلی دست نمی‌خورند؛ تاریخچهٔ
 * اصلاح‌ها روی خود خرید می‌ماند و قیمت تمام‌شده از نو از اسناد ساخته می‌شود.
 */
export async function correctLandingTotal(purchaseId: number, input: LandingCorrectionInput): Promise<void> {
  const newTotal = afn(input.newTotal)
  if (newTotal < 0) throw new Error('مجموع مصارف رسیدن منفی نمی‌شود')
  if (!input.reason.trim()) throw new Error('دلیل اصلاح را بنویسید')
  if (input.bucket === 'sarraf' && !input.sarraf) throw new Error('صراف را انتخاب کنید')
  return db.transaction('rw', [db.purchases, db.variants, db.suppliers, db.cashMovements, db.sales, db.adjustments, db.returns], async () => {
    const p = await db.purchases.get(purchaseId)
    if (!p || p.deleted) throw new Error('خرید یافت نشد')
    assertOrdinaryPurchase(p)
    const delta = newTotal - afn(p.landingCost ?? 0)
    if (delta === 0) throw new Error('مجموع نو با مجموع فعلی برابر است — تغییری نیست')

    const update: Partial<Purchase> = { landingCost: newTotal }
    let sarrafRow: Supplier | undefined

    if (input.bucket === 'sarraf') {
      const sf = await db.suppliers.get(input.sarraf!.id)
      if (!sf || sf.deleted || sf.kind !== 'sarraf') throw new Error('صراف یافت نشد')
      assertSameSarraf(p, sf.id!)
      // بخش صرافِ قبلی صریح نوشته می‌شود تا قاعدهٔ کهنهٔ خواندن سر کار نیفتد
      const oldSarrafPart = p.landingSarrafAmount ?? 0
      const newSarrafPart = oldSarrafPart + delta
      if (newSarrafPart < 0) throw new Error('بخش صراف مصارف رسیدن منفی نمی‌شود؛ مجموع را بیشتر کنید یا راه دیگر را انتخاب کنید')
      update.landingSarrafAmount = newSarrafPart
      update.landingSarrafId = sf.id!
      update.landingSarrafName = sf.name
      sarrafRow = sf
    } else if (input.bucket === 'later') {
      const unpaidBefore = landingUnpaidOf(p)
      const unpaidAfter = unpaidBefore + delta
      if (unpaidAfter < 0) {
        // بیش از باقی‌مانده کم شده — مازاد به صندوق برمی‌گردد (پولی که پیش‌تر نقد رفته بود)؛
        // اما فقط تا اندازهٔ پولی که واقعاً نقد رفته، نه بخشی که صراف داده بود
        if (-unpaidAfter > landingCashPart(p)) throw new Error('این مقدار را نمی‌شود به صندوق برگرداند: پولِ نقد کمتر از این بابت مصارف رسیدن رفته. بخشِ صراف را با گزینهٔ «صراف» کم کنید.')
        await movement({ date: Date.now(), type: 'landing', refId: purchaseId, amount: -unpaidAfter, box: SHOP_BOX, note: `اصلاح مصارف رسیدن — ${p.supplierName}` })
      }
      update.landingUnpaid = Math.max(0, unpaidAfter)
    } else {
      if (delta < 0 && -delta > landingCashPart(p)) throw new Error('این مقدار را نمی‌شود به صندوق برگرداند: پولِ نقد کمتر از این بابت مصارف رسیدن رفته. بخشِ صراف را با گزینهٔ «صراف» کم کنید.')
      await movement({ date: Date.now(), type: 'landing', refId: purchaseId, amount: -delta, box: SHOP_BOX, note: `اصلاح مصارف رسیدن — ${p.supplierName}` })
    }

    const unpaidFinal = update.landingUnpaid ?? landingUnpaidOf(p)
    update.landingVia = input.bucket
    update.landingPaid = unpaidFinal <= 0
    const history = p.landingCorrections ?? []
    update.landingCorrections = [...history, { date: Date.now(), delta, bucket: input.bucket, reason: input.reason.trim() }]
    await reviseFreight(p, delta)
    await db.purchases.update(purchaseId, update)

    if (input.bucket === 'sarraf' && sarrafRow && delta !== 0) {
      await db.suppliers.update(sarrafRow.id!, { balance: sarrafRow.balance + delta })
    }

    // قیمت تمام‌شده همیشه از روی اسناد ساخته می‌شود — اینجا هم دوباره ساخته شود
    await applyRebuiltCosts()
  })
}

/** رسید جنسِ خرید «در راه»: ورود به گدام به شکل سند تعدیل (تا به دستگاه‌های دیگر هم برسد) */
export async function receivePurchase(purchaseId: number): Promise<void> {
  return db.transaction('rw', [db.purchases, db.variants, db.adjustments, db.sales, db.returns], async () => {
    const p = await db.purchases.get(purchaseId)
    if (!p || p.deleted || p.received !== false) return
    assertOrdinaryPurchase(p)
    if (!p.uuid) throw new Error('شناسهٔ خرید یافت نشد؛ پیش از رسید، خرید را بررسی کنید.')
    // The same purchase has the same ordered lines on both devices. Numeric
    // purchase/variant IDs differ, and repeated sizes still need distinct rows.
    for (const [index, line] of p.lines.entries()) {
      const v = await db.variants.get(line.variantId)
      if (!v || v.deleted) throw new Error('سایز این خرید یافت نشد؛ پیش از ثبت رسید، خرید را بررسی کنید')
      await db.variants.update(line.variantId, {
        stockQty: v.stockQty + line.qty,
        purchasePrice: weightedCost(v.stockQty, v.purchasePrice, line.qty, landedUnitCost(p, line.unitCost)),
        lastPurchaseAt: Math.max(v.lastPurchaseAt ?? 0, Date.now())
      })
      await db.adjustments.add({
        uuid: correctionUuid(`purchase-received:${p.uuid}:${index}`),
        refId: purchaseId,
        date: Date.now(),
        variantId: line.variantId,
        productName: line.productName,
        size: line.size,
        color: line.color,
        qtyChange: line.qty,
        // دلیل مشخص تا در «کنترل حساب‌ها» با خودِ خرید دوباره شمرده نشود
        reason: 'purchaseReceived',
        note: `رسید خرید — ${p.supplierName}`
      })
    }
    await db.purchases.update(purchaseId, { received: true, receivedAt: Date.now() })
    await applyRebuiltCosts()
  })
}

export interface PurchaseEditLine {
  variantId: number
  qty: number
  unitCost: number
}

export interface PurchaseCancelImpact {
  stockChanges: Array<Pick<PurchaseLine, 'variantId' | 'productName' | 'size' | 'color'> & { qtyChange: number }>
  cashReturn: number
  purchaseCashReturn: number
  landingCashReturn: number
  cashBox: string
  supplierDebtDecrease: number
  sarrafDebtDecrease: number
  blockedReason?: string
}

async function canonicalPurchaseLines(lines: PurchaseEditLine[]): Promise<PurchaseLine[]> {
  if (!lines.length) throw new Error('حداقل یک جنس در خرید باشد')
  const seen = new Set<number>()
  const out: PurchaseLine[] = []
  for (const input of lines) {
    const qty = afn(input.qty)
    const unitCost = afn(input.unitCost)
    if (qty <= 0) throw new Error('تعداد هر جنس باید بیشتر از صفر باشد')
    if (unitCost <= 0) throw new Error('قیمت خرید هر جنس باید بیشتر از صفر باشد')
    if (seen.has(input.variantId)) throw new Error('یک سایز و رنگ را دو بار اضافه نکنید')
    seen.add(input.variantId)
    const variant = await db.variants.get(input.variantId)
    if (!variant || variant.deleted) throw new Error('یکی از اجناس یافت نشد')
    const product = await db.products.get(variant.productId)
    if (!product || product.deleted) throw new Error('نام یکی از اجناس یافت نشد')
    out.push({
      variantId: input.variantId,
      productName: product.name,
      size: variant.size,
      color: variant.color,
      qty,
      unitCost
    })
  }
  return out
}

function quantitiesByVariant(lines: Array<{ variantId: number; qty: number }>): Map<number, number> {
  const out = new Map<number, number>()
  for (const line of lines) out.set(line.variantId, (out.get(line.variantId) ?? 0) + line.qty)
  return out
}

async function linkedPurchaseReceipts(purchase: Purchase): Promise<Adjustment[]> {
  if (!purchase.id) return []
  return db.adjustments
    .filter((adjustment) => !adjustment.deleted && adjustment.reason === 'purchaseReceived' && adjustment.refId === purchase.id)
    .toArray()
}

async function assertPurchaseCanChange(purchase: Purchase, nextVariantIds: number[]): Promise<Adjustment[]> {
  if (purchase.received === false) return []
  const arrivedAt = purchase.received === true ? (purchase.receivedAt ?? purchase.date) : purchase.date
  const affected = new Set([...purchase.lines.map((line) => line.variantId), ...nextVariantIds])

  const laterSale = await db.sales
    .where('date')
    .aboveOrEqual(arrivedAt)
    .filter((sale) => !sale.deleted && sale.lines.some((line) => affected.has(line.variantId)))
    .first()
  if (laterSale) throw new Error('بعد از این خرید از همین جنس فروش ثبت شده است؛ اول آن فروش را بررسی کنید.')

  const laterReturn = await db.returns
    .where('date')
    .aboveOrEqual(arrivedAt)
    .filter((ret) => !ret.deleted && ret.lines.some((line) => affected.has(line.variantId)))
    .first()
  if (laterReturn) throw new Error('بعد از این خرید برای همین جنس مرجوعی ثبت شده است؛ اول آن سند را بررسی کنید.')

  const laterAdjustment = await db.adjustments
    .where('date')
    .aboveOrEqual(arrivedAt)
    .filter(
      (adjustment) =>
        !adjustment.deleted &&
        adjustment.reason !== 'purchaseReceived' &&
        affected.has(adjustment.variantId)
    )
    .first()
  if (laterAdjustment) throw new Error('بعد از این خرید موجودی همین جنس تعدیل شده است؛ اول سند تعدیل را بررسی کنید.')

  if (purchase.received !== true) return []
  const receipts = await linkedPurchaseReceipts(purchase)
  const expected = quantitiesByVariant(purchase.lines)
  const actual = quantitiesByVariant(receipts.map((receipt) => ({ variantId: receipt.variantId, qty: receipt.qtyChange })))
  const matches =
    receipts.length > 0 &&
    expected.size === actual.size &&
    [...expected].every(([variantId, qty]) => actual.get(variantId) === qty)
  if (!matches) {
    throw new Error('این خرید از نسخهٔ قدیمی رسیده و سند رسید آن قابل تشخیص نیست؛ برای جلوگیری از خرابی گدام خودکار تغییر نمی‌کند.')
  }
  return receipts
}

async function applyLocalEffects(table: 'purchases' | 'adjustments', doc: Purchase | Adjustment, sign: 1 | -1): Promise<void> {
  await applyDocument(table, doc, sign, { missing: 'حساب مربوط به سند یافت نشد', noNegativeStock: 'موجودی برای اصلاح یا ابطال این خرید کافی نیست' })
}

async function rebuildLastPurchaseDates(variantIds: Set<number>): Promise<void> {
  if (!variantIds.size) return
  const purchases = await db.purchases.filter((purchase) => !purchase.deleted && purchase.received !== false).toArray()
  for (const variantId of variantIds) {
    let latest = 0
    for (const purchase of purchases) {
      if (purchase.lines.some((line) => line.variantId === variantId)) {
        latest = Math.max(latest, purchase.received === true ? (purchase.receivedAt ?? purchase.date) : purchase.date)
      }
    }
    await db.variants.update(variantId, { lastPurchaseAt: latest || undefined })
  }
}

/** اصلاح جنس، تعداد و قیمت خرید؛ تأمین‌کننده و پرداخت عمداً ثابت می‌مانند. */
export async function correctPurchase(purchaseId: number, inputLines: PurchaseEditLine[]): Promise<void> {
  return db.transaction(
    'rw',
    [db.purchases, db.products, db.variants, db.suppliers, db.sales, db.adjustments, db.returns],
    async () => {
      const purchase = await db.purchases.get(purchaseId)
      if (!purchase || purchase.deleted) throw new Error('خرید یافت نشد')
      assertOrdinaryPurchase(purchase)
      const lines = await canonicalPurchaseLines(inputLines)
      const total = afn(lines.reduce((sum, line) => sum + line.qty * line.unitCost, 0))
      const committed = purchase.paid + (purchase.sarrafAmount ?? 0)
      if (total < committed) {
        throw new Error(
          `مجموع درست خرید ${total} افغانی است، اما ${committed} افغانی قبلاً پرداخت/حواله ثبت شده. این خرید را باطل و دوباره درست ثبت کنید.`
        )
      }

      const receipts = await assertPurchaseCanChange(purchase, lines.map((line) => line.variantId))
      const affected = new Set([...purchase.lines.map((line) => line.variantId), ...lines.map((line) => line.variantId)])
      const revised: Purchase = { ...purchase, lines, total }

      await applyLocalEffects('purchases', purchase, -1)
      if (purchase.received === true) {
        for (const receipt of receipts) {
          await applyLocalEffects('adjustments', receipt, -1)
          await db.adjustments.update(receipt.id!, { deleted: true })
        }
      }

      await db.purchases.update(purchaseId, { lines, total })
      await applyLocalEffects('purchases', revised, 1)

      if (purchase.received === true) {
        const receiptDate = purchase.receivedAt ?? purchase.date
        for (const line of lines) {
          const receipt: Adjustment = {
            refId: purchaseId,
            date: receiptDate,
            variantId: line.variantId,
            productName: line.productName,
            size: line.size,
            color: line.color,
            qtyChange: line.qty,
            reason: 'purchaseReceived',
            note: `رسید اصلاح‌شدهٔ خرید — ${purchase.supplierName}`
          }
          await applyLocalEffects('adjustments', receipt, 1)
          await db.adjustments.add(receipt)
        }
      }

      await rebuildLastPurchaseDates(affected)
      await applyRebuiltCosts()
    }
  )
}

function purchaseLandingCashPaid(purchase: Purchase): number {
  return Math.max(0, (purchase.landingCost ?? 0) - landingSarrafOwed(purchase) - landingUnpaidOf(purchase))
}

/** اثر ابطال پیش از تأیید؛ هیچ داده‌ای تغییر نمی‌کند. */
export async function cancelPurchaseImpact(purchaseId: number): Promise<PurchaseCancelImpact | null> {
  const purchase = await db.purchases.get(purchaseId)
  if (!purchase || purchase.deleted) return null
  assertOrdinaryPurchase(purchase)
  const purchaseBox = await documentBox(undefined, purchaseId, (m) => m.type === 'purchase' && m.date === purchase.date && m.amount === -purchase.paid)
  let blockedReason: string | undefined
  try {
    await assertPurchaseCanChange(purchase, [])
  } catch (error) {
    blockedReason = error instanceof Error ? error.message : String(error)
  }
  const purchaseCashReturn = purchase.paid
  const landingCashReturn = purchaseLandingCashPaid(purchase)
  return {
    stockChanges:
      purchase.received === false
        ? []
        : purchase.lines.map((line) => ({
            variantId: line.variantId,
            productName: line.productName,
            size: line.size,
            color: line.color,
            qtyChange: -line.qty
          })),
    cashReturn: purchaseCashReturn + landingCashReturn,
    purchaseCashReturn,
    landingCashReturn,
    cashBox: purchaseBox,
    supplierDebtDecrease: Math.max(0, purchase.total - purchase.paid - (purchase.sarrafAmount ?? 0)),
    sarrafDebtDecrease: (purchase.sarrafAmount ?? 0) + landingSarrafOwed(purchase),
    blockedReason
  }
}

/** ابطال خرید اشتباهی با حفظ سابقه و برگرداندن تمام اثرها. */
export async function cancelPurchase(purchaseId: number): Promise<void> {
  return db.transaction(
    'rw',
    [db.purchases, db.variants, db.suppliers, db.sales, db.adjustments, db.returns, db.cashMovements],
    async () => {
      const purchase = await db.purchases.get(purchaseId)
      if (!purchase || purchase.deleted) return
      assertOrdinaryPurchase(purchase)
      const receipts = await assertPurchaseCanChange(purchase, [])
      const affected = new Set(purchase.lines.map((line) => line.variantId))

      await applyLocalEffects('purchases', purchase, -1)
      for (const receipt of receipts) {
        await applyLocalEffects('adjustments', receipt, -1)
        await db.adjustments.update(receipt.id!, { deleted: true })
      }
      await db.purchases.update(purchaseId, { deleted: true,
        cashReversalUuid: purchase.paid > 0 ? correctionUuid('cancel:purchase:' + purchase.uuid) : undefined })

      if (purchase.paid > 0) {
        const purchaseBox = await documentBox(undefined, purchaseId, (m) => m.type === 'purchase' && m.date === purchase.date && m.amount === -purchase.paid)
        await movement({
          date: Date.now(),
          type: 'purchase',
          uuid: correctionUuid('cancel:purchase:' + purchase.uuid), refId: purchaseId,
          amount: purchase.paid,
          box: purchaseBox,
          note: `ابطال خرید — ${purchase.supplierName}`
        })
      }

      const landingCash = purchaseLandingCashPaid(purchase)
      if (landingCash > 0) {
        const originalLanding = await db.cashMovements
          .filter((cash) => !cash.deleted && cash.type === 'landing' && cash.refId === purchaseId)
          .first()
        await movement({
          date: Date.now(),
          type: 'landing',
          uuid: correctionUuid('cancel:landing:' + purchase.uuid), refId: purchaseId,
          amount: landingCash,
          box: originalLanding ? boxOf(originalLanding) : SHOP_BOX,
          note: `ابطال مصارف رسیدن — ${purchase.supplierName}`
        })
      }

      await rebuildLastPurchaseDates(affected)
      await applyRebuiltCosts()
    }
  )
}

/**
 * اصلاح قیمت‌های یک فاکتور خرید، حتی اگر بعد از آن فروش شده باشد.
 *
 * تعداد گدام، پول پرداخت‌شده، فروش و حساب مشتری دست‌نخورده می‌ماند. تفاوت
 * قیمت از لحظهٔ ورود خرید در میانگین وزنی پخش می‌شود و فقط unitCost فروش‌های
 * بعدی (و مرجوعی وابسته) را اصلاح می‌کند؛ بنابراین راپور مفاد با قیمت واقعی
 * ساخته می‌شود و هم‌زمان سندهای اصلاح‌شده برای موبایل‌های دیگر نیز صف می‌شوند.
 */
export async function correctPurchasePrices(purchaseId: number, unitCosts: number[]): Promise<void> {
  return db.transaction(
    'rw',
    [db.purchases, db.variants, db.suppliers, db.sales, db.adjustments, db.returns],
    async () => {
      const purchase = await db.purchases.get(purchaseId)
      if (!purchase || purchase.deleted) throw new Error('خرید یافت نشد')
      assertOrdinaryPurchase(purchase)
      if (unitCosts.length !== purchase.lines.length) throw new Error('قیمت تمام اجناس این خرید را بنویسید')
      const costs = unitCosts.map(afn)
      if (costs.some((cost) => cost <= 0)) throw new Error('قیمت خرید هر جنس باید بیشتر از صفر باشد')

      const lines = purchase.lines.map((line, index) => ({ ...line, unitCost: costs[index] }))
      const total = afn(lines.reduce((sum, line) => sum + line.qty * line.unitCost, 0))
      const committed = purchase.paid + (purchase.sarrafAmount ?? 0)
      if (total < committed) {
        throw new Error(
          `مجموع درست خرید ${total} افغانی است، اما ${committed} افغانی قبلاً پرداخت/حواله ثبت شده. این خرید را باطل و دوباره درست ثبت کنید.`
        )
      }
      if (total === purchase.total && lines.every((line, index) => line.unitCost === purchase.lines[index].unitCost)) return

      const live = <T extends { deleted?: boolean }>(rows: T[]) => rows.filter((row) => !row.deleted)
      const [sales, purchases, adjustments, returns] = await Promise.all([
        db.sales.toArray().then(live),
        db.purchases.toArray().then(live),
        db.adjustments.toArray().then(live),
        db.returns.toArray().then(live)
      ])
      const revision = historicalCostRevision(purchaseId, costs, sales, purchases, adjustments, returns)

      // قیمت به تعداد گدام کاری ندارد؛ فقط تفاوت قرضِ خودِ تأمین‌کننده عوض می‌شود.
      // این روش برخلاف برگرداندن/اعمال دوبارهٔ کل خرید، در گدام کم‌موجودی نیز
      // هیچ وضعیت منفیِ موقتی نمی‌سازد.
      const hawala = purchase.sarrafAmount ?? 0
      const oldDebt = Math.max(0, purchase.total - purchase.paid - hawala)
      const newDebt = Math.max(0, total - purchase.paid - hawala)
      if (Math.abs(newDebt - oldDebt) > 0.005) {
        const supplier = await db.suppliers.get(purchase.supplierId)
        if (!supplier || supplier.deleted) throw new Error('تأمین‌کنندهٔ این خرید یافت نشد')
        await db.suppliers.update(purchase.supplierId, { balance: supplier.balance + newDebt - oldDebt })
      }

      await db.purchases.update(purchaseId, { lines, total })
      for (const [saleId, revisedLines] of revision.sales) await db.sales.update(saleId, { lines: revisedLines })
      for (const [returnId, revisedLines] of revision.returns) await db.returns.update(returnId, { lines: revisedLines })
      await applyRebuiltCosts()
    }
  )
}

// Cancelling and correcting the same original payment both undo the same
// posting. Use the cancellation key regardless of which device acted first.
function paymentReversalUuid(uuid: string): string {
  return correctionUuid('cancel:payment:' + uuid)
}

/** اثر دقیق سند پرداخت بر صندوق؛ سندهای جدید ذخیره می‌کنند و سندهای قدیمی با قاعدهٔ سازگار خوانده می‌شوند. */
function paymentCashDelta(payment: Payment, partyKind?: Supplier['kind']): number {
  if (typeof payment.cashDelta === 'number') return afn(payment.cashDelta)
  if (payment.via === 'opening' || payment.via === 'sarraf' || payment.via === 'lender' || payment.via === 'goods') return 0
  if (payment.amount < 0) return partyKind === 'lender' ? -payment.amount : 0
  return payment.partyType === 'customer' ? payment.amount : -payment.amount
}

export interface SupplierPaymentCorrectionInput {
  date: number
  amount: number
  via: 'cash' | 'sarraf' | 'lender'
  sarrafId?: number
  sarrafAmount?: number
  lenderId?: number
  note?: string
  box?: string
  reason: string
}

export interface SupplierPaymentCorrectionPreview {
  accounts: Array<{ partyId: number; partyName: string; before: number; after: number }>
  cash: Array<{ box: string; before: number; after: number }>
  replacement: Payment
}

async function supplierPaymentReplacement(
  current: Payment,
  input: SupplierPaymentCorrectionInput
): Promise<Payment> {
  assertOrdinaryPayment(current)
  if (current.partyType !== 'supplier' || current.amount <= 0 || current.expenseCreditorSettlement === 'opening' || current.lenderAction || current.groupUuid) {
    throw new Error('این نوع سند از اینجا قابل اصلاح نیست')
  }
  const supplier = await db.suppliers.get(current.partyId)
  if (!supplier || supplier.deleted) throw new Error('فروشنده یافت نشد')
  const amount = afn(input.amount)
  if (amount <= 0) throw new Error('مبلغ باید بیشتر از صفر باشد')
  if (!Number.isFinite(input.date) || input.date <= 0) throw new Error('تاریخ درست را وارد کنید')
  if (!input.reason.trim()) throw new Error('دلیل اصلاح را بنویسید')

  const replacement: Payment = {
    date: input.date,
    partyType: 'supplier',
    partyId: supplier.id!,
    partyName: supplier.name,
    amount,
    note: input.note?.trim() || undefined,
    box: input.box?.trim() || current.box,
    via: input.via
  }

  if (input.via === 'sarraf') {
    if (!input.sarrafId) throw new Error('صراف را انتخاب کنید')
    const sarrafAmount = afn(input.sarrafAmount ?? amount)
    if (sarrafAmount <= 0 || sarrafAmount > amount) {
      throw new Error('سهم صراف باید بیشتر از صفر و بیشتر از مبلغ کل نباشد')
    }
    const sarraf = await db.suppliers.get(input.sarrafId)
    if (!sarraf || sarraf.deleted || sarraf.kind !== 'sarraf' || sarraf.id === supplier.id) {
      throw new Error('صراف یافت نشد')
    }
    replacement.sarrafId = sarraf.id!
    replacement.sarrafName = sarraf.name
    replacement.sarrafAmount = sarrafAmount
    replacement.cashDelta = -(amount - sarrafAmount)
  } else if (input.via === 'lender') {
    if (!input.lenderId) throw new Error('قرض‌دهنده را انتخاب کنید')
    const lender = await db.suppliers.get(input.lenderId)
    if (!lender || lender.deleted || lender.kind !== 'lender' || lender.id === supplier.id) {
      throw new Error('قرض‌دهنده یافت نشد')
    }
    replacement.lenderId = lender.id!
    replacement.lenderName = lender.name
    replacement.cashDelta = 0
  } else {
    replacement.via = 'cash'
    replacement.cashDelta = -amount
  }
  return replacement
}

/** پیش‌نمایش اثر اصلاح، بدون نوشتن هیچ عددی. */
export async function previewSupplierPaymentCorrection(
  paymentId: number,
  input: SupplierPaymentCorrectionInput
): Promise<SupplierPaymentCorrectionPreview> {
  const current = await db.payments.get(paymentId)
  if (!current || current.deleted) throw new Error('سند پرداخت یافت نشد')
  const replacement = await supplierPaymentReplacement(current, input)

  const accountDeltas = new Map<string, { table: 'customers' | 'suppliers'; id: number; delta: number }>()
  const addEffect = (effect: ReturnType<typeof effectsOf>[number], sign: 1 | -1) => {
    const key = `${effect.table}:${effect.id}`
    const old = accountDeltas.get(key)
    accountDeltas.set(key, {
      table: effect.table === 'customers' ? 'customers' : 'suppliers',
      id: effect.id!,
      delta: (old?.delta ?? 0) + effect.delta * sign
    })
  }
  for (const effect of effectsOf('payments', current)) addEffect(effect, -1)
  for (const effect of effectsOf('payments', replacement)) addEffect(effect, 1)

  const accounts: SupplierPaymentCorrectionPreview['accounts'] = []
  for (const row of accountDeltas.values()) {
    const party = await db.table(row.table).get(row.id)
    if (!party) throw new Error('حساب مربوط به پرداخت یافت نشد')
    accounts.push({ partyId: row.id, partyName: party.name, before: party.balance, after: party.balance + row.delta })
  }

  const supplier = await db.suppliers.get(current.partyId)
  const oldCashDelta = paymentCashDelta(current, supplier?.kind)
  const newCashDelta = paymentCashDelta(replacement, supplier?.kind)
  const cashDeltas = new Map<string, number>()
  if (oldCashDelta) cashDeltas.set(boxOf(current), (cashDeltas.get(boxOf(current)) ?? 0) - oldCashDelta)
  if (newCashDelta) cashDeltas.set(boxOf(replacement), (cashDeltas.get(boxOf(replacement)) ?? 0) + newCashDelta)
  const cash: SupplierPaymentCorrectionPreview['cash'] = []
  for (const [box, delta] of cashDeltas) {
    const before = await cashBalance(box)
    cash.push({ box, before, after: before + delta })
  }
  return { accounts, cash, replacement }
}

/**
 * اصلاح امن پرداخت فروشنده: سند قبلی به‌صورت رد حساب می‌ماند، اثرش برمی‌گردد
 * و سند درست در همان تراکنش ساخته می‌شود. شکست هر بخش، همهٔ تغییرات را برمی‌گرداند.
 */
export async function correctSupplierPayment(
  paymentId: number,
  input: SupplierPaymentCorrectionInput
): Promise<number> {
  return db.transaction('rw', [db.payments, db.suppliers, db.cashMovements], async () => {
    const current = await db.payments.get(paymentId)
    if (!current || current.deleted) throw new Error('سند پرداخت یافت نشد')
    const replacement = await supplierPaymentReplacement(current, input)
    const supplier = await db.suppliers.get(current.partyId)
    if (!supplier || supplier.deleted) throw new Error('فروشنده یافت نشد')

    await applyDocument('payments', current, -1, { missing: 'حساب مربوط به سند قبلی یافت نشد' })

    const correctedAt = Date.now()
    const previousUuid = current.uuid ?? newUuid()
    const replacementUuid = correctionUuid(`supplier-payment:${previousUuid}`)
    const oldCashDelta = paymentCashDelta(current, supplier.kind)
    replacement.cashPostingUuid = correctionUuid(`supplier-payment-new-cash:${previousUuid}`)
    await db.payments.update(paymentId, {
      uuid: previousUuid,
      deleted: true,
      correctedByUuid: replacementUuid,
      cashReversalUuid: paymentReversalUuid(previousUuid),
      correctedAt
    })

    await db.cashMovements.add({
      uuid: paymentReversalUuid(previousUuid),
      date: correctedAt,
      type: 'supplierPayment',
      refId: paymentId,
      amount: -oldCashDelta,
      box: boxOf(current),
      note: `اصلاح — برگشت سند قبلی ${current.partyName}`
    })

    replacement.uuid = replacementUuid
    replacement.correctionOfUuid = previousUuid
    replacement.correctionReason = input.reason.trim()
    replacement.correctedAt = correctedAt
    replacement.correctionPrevious = {
      date: current.date,
      amount: current.amount,
      via: current.via,
      cashDelta: oldCashDelta,
      sarrafName: current.sarrafName,
      sarrafAmount: current.via === 'sarraf' ? (current.sarrafAmount ?? current.amount) : undefined,
      lenderName: current.lenderName,
      note: current.note,
      box: current.box
    }
    const replacementId = (await db.payments.add(replacement)) as number

    await applyDocument('payments', replacement, 1, { missing: 'حساب مربوط به سند اصلاح‌شده یافت نشد' })

    const newCashDelta = paymentCashDelta(replacement, supplier.kind)
    const replacementBox = boxOf(replacement)
    if (newCashDelta < 0) {
      const balance = await cashBalance(replacementBox)
      if (balance + newCashDelta < 0) {
        throw new Error(`پیسه در «${replacementBox}» کافی نیست! موجودی: ${new Intl.NumberFormat('fa-AF').format(balance)} ؋`)
      }
    }
    await db.cashMovements.add({
      uuid: correctionUuid(`supplier-payment-new-cash:${previousUuid}`),
      date: replacement.date,
      type: 'supplierPayment',
      refId: replacementId,
      amount: newCashDelta,
      box: replacementBox,
      note: `اصلاح پرداخت — ${replacement.partyName}`
    })
    return replacementId
  })
}

export interface CustomerPaymentCorrectionInput {
  date: number
  amount: number
  note?: string
  bookPage?: string
  reason: string
}

export interface CustomerPaymentCorrectionPreview {
  accounts: Array<{ partyId: number; partyName: string; before: number; after: number }>
  cash: Array<{ box: string; before: number; after: number }>
  replacement: Payment
}

async function customerPaymentReplacement(
  current: Payment,
  input: CustomerPaymentCorrectionInput
): Promise<Payment> {
  assertOrdinaryPayment(current)
  if (current.partyType !== 'customer' || current.amount <= 0 || current.groupUuid || current.lenderAction) {
    throw new Error('این نوع سند از اینجا قابل اصلاح نیست')
  }
  const customer = await db.customers.get(current.partyId)
  if (!customer || customer.deleted) throw new Error('مشتری یافت نشد')
  const amount = afn(input.amount)
  if (amount <= 0) throw new Error('مبلغ باید بیشتر از صفر باشد')
  if (!Number.isFinite(input.date) || input.date <= 0) throw new Error('تاریخ درست را وارد کنید')
  if (!input.reason.trim()) throw new Error('دلیل اصلاح را بنویسید')

  // دریافت پول مشتری همیشه نقدی است؛ صندوق همان صندوقِ سند قبلی می‌ماند.
  return {
    date: input.date,
    partyType: 'customer',
    partyId: customer.id!,
    partyName: customer.name,
    amount,
    note: input.note?.trim() || undefined,
    bookPage: input.bookPage?.trim() || current.bookPage,
    box: current.box,
    via: 'cash',
    cashDelta: amount
  }
}

/** پیش‌نمایش اثر اصلاح رسید مشتری، بدون نوشتن هیچ عددی. */
export async function previewCustomerPaymentCorrection(
  paymentId: number,
  input: CustomerPaymentCorrectionInput
): Promise<CustomerPaymentCorrectionPreview> {
  const current = await db.payments.get(paymentId)
  if (!current || current.deleted) throw new Error('سند پرداخت یافت نشد')
  const replacement = await customerPaymentReplacement(current, input)
  const customer = await db.customers.get(current.partyId)
  if (!customer) throw new Error('مشتری یافت نشد')

  const accounts: CustomerPaymentCorrectionPreview['accounts'] = [
    {
      partyId: customer.id!,
      partyName: customer.name,
      before: customer.balance,
      // اثر سند قبلی اول برمی‌گردد (+amount)، بعد سند نو می‌نشیند (−amount)
      after: customer.balance + current.amount - replacement.amount
    }
  ]

  const oldCashDelta = paymentCashDelta(current)
  const newCashDelta = paymentCashDelta(replacement)
  const cashDeltas = new Map<string, number>()
  if (oldCashDelta) cashDeltas.set(boxOf(current), (cashDeltas.get(boxOf(current)) ?? 0) - oldCashDelta)
  if (newCashDelta) cashDeltas.set(boxOf(replacement), (cashDeltas.get(boxOf(replacement)) ?? 0) + newCashDelta)
  const cash: CustomerPaymentCorrectionPreview['cash'] = []
  for (const [box, delta] of cashDeltas) {
    const before = await cashBalance(box)
    cash.push({ box, before, after: before + delta })
  }
  return { accounts, cash, replacement }
}

/**
 * اصلاح امن رسید مشتری (دریافت پول): سند قبلی به‌صورت رد حساب می‌ماند، اثرش برمی‌گردد
 * و سند درست در همان تراکنش ساخته می‌شود. کاهش مبلغ یعنی پول از صندوق بیرون می‌رود —
 * پس کافی‌بودن پول روی اثر خالص کنترل می‌شود و نبودِ آن همهٔ تغییرات را برمی‌گرداند.
 */
export async function correctCustomerPayment(
  paymentId: number,
  input: CustomerPaymentCorrectionInput
): Promise<number> {
  return db.transaction('rw', [db.payments, db.customers, db.cashMovements], async () => {
    const current = await db.payments.get(paymentId)
    if (!current || current.deleted) throw new Error('سند پرداخت یافت نشد')
    const replacement = await customerPaymentReplacement(current, input)

    await applyDocument('payments', current, -1, { missing: 'حساب مربوط به سند قبلی یافت نشد' })

    const correctedAt = Date.now()
    const previousUuid = current.uuid ?? newUuid()
    const replacementUuid = correctionUuid(`customer-payment:${previousUuid}`)
    const oldCashDelta = paymentCashDelta(current)
    replacement.cashPostingUuid = correctionUuid(`customer-payment-new-cash:${previousUuid}`)
    await db.payments.update(paymentId, {
      uuid: previousUuid,
      deleted: true,
      correctedByUuid: replacementUuid,
      cashReversalUuid: paymentReversalUuid(previousUuid),
      correctedAt
    })

    await db.cashMovements.add({
      uuid: paymentReversalUuid(previousUuid),
      date: correctedAt,
      type: 'customerPayment',
      refId: paymentId,
      amount: -oldCashDelta,
      box: boxOf(current),
      note: `اصلاح — برگشت سند قبلی ${current.partyName}`
    })

    replacement.uuid = replacementUuid
    replacement.correctionOfUuid = previousUuid
    replacement.correctionReason = input.reason.trim()
    replacement.correctedAt = correctedAt
    replacement.correctionPrevious = {
      date: current.date,
      amount: current.amount,
      via: current.via,
      cashDelta: oldCashDelta,
      note: current.note,
      box: current.box
    }
    const replacementId = (await db.payments.add(replacement)) as number

    await applyDocument('payments', replacement, 1, { missing: 'حساب مربوط به سند اصلاح‌شده یافت نشد' })

    const newCashDelta = paymentCashDelta(replacement)
    const replacementBox = boxOf(replacement)
    // بعد از برگشت سند قبلی، موجودی زندهٔ صندوق را می‌خوانیم تا اثر خالص منفی مسدود شود.
    const balanceNow = await cashBalance(replacementBox)
    if (balanceNow + newCashDelta < 0) {
      throw new Error(`پیسه در «${replacementBox}» کافی نیست! موجودی: ${new Intl.NumberFormat('fa-AF').format(balanceNow)} ؋`)
    }
    await db.cashMovements.add({
      uuid: correctionUuid(`customer-payment-new-cash:${previousUuid}`),
      date: replacement.date,
      type: 'customerPayment',
      refId: replacementId,
      amount: newCashDelta,
      box: replacementBox,
      note: `اصلاح دریافت — ${replacement.partyName}`
    })
    return replacementId
  })
}

export interface OpeningDebtCorrectionInput {
  amount: number
  note?: string
  reason: string
}

/** پیش‌نمایش اثر اصلاح «قرض قبلی»، بدون نوشتن هیچ عددی. */
export async function previewOpeningDebtCorrection(
  paymentId: number,
  input: OpeningDebtCorrectionInput
): Promise<{ partyName: string; before: number; after: number }> {
  const current = await db.payments.get(paymentId)
  if (!current || current.deleted) throw new Error('سند یافت نشد')
  const row = await openingDebtParty(current)
  const amount = afn(input.amount)
  return { partyName: row.name, before: row.balance, after: row.balance + current.amount + amount }
}

async function openingDebtParty(current: Payment): Promise<Customer | Supplier> {
  assertOrdinaryPayment(current)
  if (current.via !== 'opening' || current.amount >= 0 || current.groupUuid || current.lenderAction) {
    throw new Error('این نوع سند از اینجا قابل اصلاح نیست')
  }
  const partyTable = current.partyType === 'customer' ? db.customers : db.suppliers
  const row = await partyTable.get(current.partyId)
  if (!row || row.deleted) throw new Error('طرف حساب یافت نشد')
  return row
}

/**
 * اصلاح امن «قرض قبلی» (پیش از اپ): رقم اشتباه با یک سند نو درست می‌شود؛
 * سند قبلی رد حساب می‌ماند و هیچ پولی بین صندوق‌ها حرکت نمی‌کند.
 * برای مشتری و تأمین‌کننده هر دو کار می‌کند.
 */
export async function correctOpeningDebt(paymentId: number, input: OpeningDebtCorrectionInput): Promise<number> {
  return db.transaction('rw', [db.payments, db.customers, db.suppliers], async () => {
    const current = await db.payments.get(paymentId)
    if (!current || current.deleted) throw new Error('سند یافت نشد')
    await openingDebtParty(current)
    const amount = afn(input.amount)
    if (amount <= 0) throw new Error('مبلغ باید بیشتر از صفر باشد')
    if (!input.reason.trim()) throw new Error('دلیل اصلاح را بنویسید')

    await applyDocument('payments', current, -1, { missing: 'طرف حساب سند قبلی یافت نشد' })

    const correctedAt = Date.now()
    const previousUuid = current.uuid ?? newUuid()
    const replacementUuid = correctionUuid(`opening-debt:${previousUuid}`)
    await db.payments.update(paymentId, {
      uuid: previousUuid,
      deleted: true,
      correctedByUuid: replacementUuid,
      correctedAt
    })

    const replacement: Payment = {
      date: current.date,
      partyType: current.partyType,
      partyId: current.partyId,
      partyName: current.partyName,
      amount: -amount,
      note: input.note?.trim() ? `قرض قبلی — ${input.note.trim()}` : current.note,
      via: 'opening',
      cashDelta: 0,
      bookPage: current.bookPage,
      uuid: replacementUuid,
      correctionOfUuid: previousUuid,
      correctionReason: input.reason.trim(),
      correctedAt,
      correctionPrevious: {
        date: current.date,
        amount: current.amount,
        via: current.via,
        cashDelta: 0,
        note: current.note
      }
    }
    const replacementId = (await db.payments.add(replacement)) as number

    await applyDocument('payments', replacement, 1, { missing: 'طرف حساب سند جدید یافت نشد' })
    return replacementId
  })
}

/** Freight amounts are separate from the sale's shoe payment. */
export interface SaleShippingInput extends ShippingAmounts {
  date: number
  box?: string
  note?: string
}

async function shippingSale(saleId: number): Promise<Sale> {
  const sale = await db.sales.get(saleId)
  if (sale?.goodsReceiptChild || sale?.goodsReceiptLines) throw new Error(GOODS_RECEIPT_ERROR)
  if (!sale || sale.deleted || !sale.uuid || sale.saleType !== 'wholesale' || sale.groupUuid || sale.lenderAction || sale.expenseCreditorId) {
    throw new Error('فروش عمدهٔ مربوط به کرایه یافت نشد')
  }
  const customer = sale.customerId ? await db.customers.get(sale.customerId) : undefined
  if (!customer || customer.deleted) throw new Error('برای ثبت کرایه، فروش باید مشتری مشخص داشته باشد')
  return sale
}

/** All child rows use UUID links, not the originating device's numeric IDs. */
async function insertSaleShipping(sale: Sale, input: SaleShippingInput, uuid = newUuid()): Promise<number> {
  const amounts = calculateShipping(input)
  if (!Number.isFinite(input.date) || input.date <= 0 || !Number.isFinite(new Date(input.date).getTime())) throw new Error('تاریخ درست را وارد کنید')
  const box = boxOf(input)
  const customer = (await db.customers.get(sale.customerId!))!
  const note = input.note?.trim() || undefined
  const id = (await db.payments.add({
    uuid, date: input.date, partyType: 'customer', partyId: customer.id!, partyName: customer.name,
    amount: -amounts.customerDebt, via: 'cash', cashDelta: amounts.cashDelta, box,
    note, bookPage: sale.bookPage,
    shipping: { saleUuid: sale.uuid!, total: amounts.total, customerShare: amounts.customerShare, received: amounts.received }
  })) as number
  const payment = (await db.payments.get(id))!
  for (const effect of effectsOf('payments', payment)) {
    await db.customers.update(effect.id!, { balance: customer.balance + effect.delta })
  }
  // A zero-valued shop-share row is intentional: deterministic correction/replay
  // must replace the same set of child UUIDs when the allocation changes to zero.
  await db.expenses.add({
    uuid: correctionUuid(`shipping-expense:${uuid}`), shippingPaymentUuid: uuid,
    date: input.date, type: 'business', categoryName: 'کرایهٔ بار مشتری',
    amount: amounts.shopExpense, cashPaid: amounts.shopExpense, creditAmount: 0, box,
    note: [customer.name, note].filter(Boolean).join(' — ')
  })
  // Immediate reimbursement may fund the freight. Both gross entries stay visible,
  // including zero receipts, so replay/correction keeps a fixed set of documents.
  await db.cashMovements.add({
    uuid: correctionUuid(`shipping-received:${uuid}`), shippingPaymentUuid: uuid, shippingRole: 'received',
    date: input.date, type: 'customerPayment', refId: id, amount: amounts.received, box,
    note: `دریافت کرایه — ${customer.name}`
  })
  await movement({
    uuid: correctionUuid(`shipping-paid:${uuid}`), shippingPaymentUuid: uuid, shippingRole: 'paid',
    date: input.date, type: 'customerPayment', refId: id, amount: -amounts.total, box,
    note: `پرداخت کرایهٔ بار — ${customer.name}`
  })
  return id
}

/** Freight, customer balance, shop expense and cash commit or roll back together. */
export async function addSaleShipping(saleId: number, input: SaleShippingInput): Promise<number> {
  return db.transaction('rw', [db.sales, db.customers, db.payments, db.expenses, db.cashMovements], async () =>
    insertSaleShipping(await shippingSale(saleId), input))
}

/** Use this at checkout: no saved sale or stock deduction if freight fails. */
export async function addSaleWithShipping(sale: Sale, input: SaleShippingInput): Promise<number> {
  return db.transaction('rw', [db.sales, db.variants, db.customers, db.payments, db.expenses, db.cashMovements], async () => {
    const saleId = await addSale(sale)
    await addSaleShipping(saleId, input)
    return saleId
  })
}

/** Refuse mutation while a freight bundle is incomplete or inconsistent after sync. */
async function reverseSaleShipping(current: Payment, reason: string, replacementUuid?: string): Promise<void> {
  if (!current.shipping || !current.uuid || current.partyType !== 'customer') throw new Error('سند کرایه یافت نشد')
  // The replacement can arrive before its original's tombstone during a pull.
  // Dexie's UUID index is not unique; never insert a second copy in that window.
  if (await db.payments.where('uuid').equals(correctionUuid(`shipping-correction:${current.uuid}`)).first()) {
    throw new Error('اصلاح این کرایه قبلاً رسیده است؛ همگام‌سازی را تکمیل و سند تازه را باز کنید')
  }
  const amounts = calculateShipping(current.shipping)
  const expenses = await db.expenses.filter((e) => !e.deleted && e.shippingPaymentUuid === current.uuid).toArray()
  const cash = await db.cashMovements.filter((m) => !m.deleted && m.shippingPaymentUuid === current.uuid).toArray()
  const paid = cash.find((m) => m.shippingRole === 'paid')
  const received = cash.find((m) => m.shippingRole === 'received')
  if (current.amount !== -amounts.customerDebt || current.cashDelta !== amounts.cashDelta ||
      expenses.length !== 1 || expenses[0].amount !== amounts.shopExpense ||
      expenses[0].cashPaid !== amounts.shopExpense || (expenses[0].creditAmount ?? 0) !== 0 ||
      expenses[0].type !== 'business' || boxOf(expenses[0]) !== boxOf(current) ||
      cash.length !== 2 || paid?.amount !== -amounts.total || received?.amount !== amounts.received ||
      boxOf(paid) !== boxOf(current) || boxOf(received) !== boxOf(current)) {
    throw new Error('سندهای کرایه کامل یا هماهنگ نیستند؛ همگام‌سازی را تکمیل و دوباره بررسی کنید')
  }
  const customer = await db.customers.get(current.partyId)
  if (!customer || customer.deleted) throw new Error('حساب مشتری کرایه یافت نشد')
  for (const effect of effectsOf('payments', current)) {
    await db.customers.update(effect.id!, { balance: customer.balance - effect.delta })
  }
  const now = Date.now()
  await db.payments.update(current.id!, {
    deleted: true, correctedByUuid: replacementUuid,
    ...(replacementUuid ? { correctedAt: now } : { cancelledAt: now, cancelledReason: reason })
  })
  await db.expenses.update(expenses[0].id!, {
    deleted: true, correctedAt: now, correctionReason: reason,
    correctedByUuid: replacementUuid ? correctionUuid(`shipping-expense:${replacementUuid}`) : undefined
  })
  // One deterministic reversal serves both correction and cancellation. Original
  // cash entries remain as audit history; repeating cancellation adds nothing.
  await db.cashMovements.add({
    uuid: correctionUuid(`shipping-reverse:${current.uuid}`),
    shippingPaymentUuid: current.uuid, shippingRole: 'reversal',
    date: now, type: 'customerPayment', refId: current.id,
    amount: -amounts.cashDelta, box: boxOf(current),
    note: `${replacementUuid ? 'اصلاح' : 'لغو'} کرایه — ${reason}`
  })
}

export async function correctSaleShipping(paymentId: number, input: SaleShippingInput & { reason: string }): Promise<number> {
  if (!input.reason.trim()) throw new Error('دلیل اصلاح کرایه را بنویسید')
  return db.transaction('rw', [db.sales, db.customers, db.payments, db.expenses, db.cashMovements], async () => {
    const current = await db.payments.get(paymentId)
    if (!current || current.deleted || !current.shipping || !current.uuid) throw new Error('سند فعال کرایه یافت نشد')
    const saleRow = await db.sales.where('uuid').equals(current.shipping.saleUuid).first()
    if (!saleRow) throw new Error('فروش مربوط به کرایه یافت نشد')
    const sale = await shippingSale(saleRow.id!)
    if (sale.customerId !== current.partyId) throw new Error('مشتری فروش و کرایه یکسان نیست؛ حساب را بررسی کنید')
    const uuid = correctionUuid(`shipping-correction:${current.uuid}`)
    await reverseSaleShipping(current, input.reason.trim(), uuid)
    const id = await insertSaleShipping(sale, input, uuid)
    await db.payments.update(id, {
      correctionOfUuid: current.uuid, correctionReason: input.reason.trim(), correctedAt: Date.now(),
      correctionPrevious: {
        date: current.date, amount: current.amount, cashDelta: current.cashDelta!,
        via: current.via, box: current.box, note: current.note, shipping: current.shipping
      }
    })
    return id
  })
}

/** Cancel an erroneous entry, not a carrier refund or a customer's shoe return. */
export async function cancelSaleShipping(paymentId: number, reason: string): Promise<void> {
  if (!reason.trim()) throw new Error('دلیل لغو کرایه را بنویسید')
  return db.transaction('rw', [db.customers, db.payments, db.expenses, db.cashMovements], async () => {
    const current = await db.payments.get(paymentId)
    if (current?.deleted && current.cancelledAt) return
    if (!current || current.deleted || !current.shipping) throw new Error('سند فعال کرایه یافت نشد')
    await reverseSaleShipping(current, reason.trim())
  })
}

/** ثبت پرداخت/دریافت: کاهش قرض طرف حساب + حرکت صندوق */
export async function addPayment(payment: Payment): Promise<number> {
  assertOrdinaryPayment(payment)
  payment.amount = afn(payment.amount)
  if (payment.amount <= 0) throw new Error('مبلغ باید بیشتر از صفر باشد')
  return db.transaction('rw', db.payments, db.customers, db.suppliers, db.cashMovements, async () => {
    if (payment.partyType === 'customer') {
      const c = await db.customers.get(payment.partyId)
      if (!c || c.deleted) throw new Error('مشتری یافت نشد')
      payment.via = 'cash'
      payment.cashDelta = payment.amount
      await db.customers.update(payment.partyId, { balance: c.balance - payment.amount })
    } else {
      const s = await db.suppliers.get(payment.partyId)
      if (!s || s.deleted || s.fixedContract) throw new Error('فروشنده یافت نشد')
      await db.suppliers.update(payment.partyId, { balance: s.balance - payment.amount })
      if (payment.via === 'sarraf') {
        if (!payment.sarrafId) throw new Error('صراف را انتخاب کنید')
        const sarrafAmount = afn(payment.sarrafAmount ?? payment.amount)
        if (sarrafAmount <= 0 || sarrafAmount > payment.amount) throw new Error('سهم صراف باید بیشتر از صفر و بیشتر از مبلغ کل نباشد')
        // سهم صراف ابتدا از طلب/موجودی ما نزد او کم می‌شود و فقط مازاد آن قرض می‌گردد.
        // باقی مبلغ همان لحظه از صندوق پرداخت می‌شود؛ هر دو بخش در یک سند می‌مانند.
        const sf = await db.suppliers.get(payment.sarrafId)
        if (!sf || sf.deleted || sf.kind !== 'sarraf') throw new Error('صراف یافت نشد')
        payment.sarrafAmount = sarrafAmount
        payment.cashDelta = -(payment.amount - sarrafAmount)
        await db.suppliers.update(payment.sarrafId, { balance: sf.balance + sarrafAmount })
      } else if (payment.via === 'lender') {
        if (!payment.lenderId) throw new Error('قرض‌دهنده را انتخاب کنید')
        // قرض‌دهنده پول را مستقیم به فروشنده داده؛ صندوق اصلاً دست نمی‌خورد.
        const lender = await db.suppliers.get(payment.lenderId)
        if (!lender || lender.deleted || lender.kind !== 'lender') throw new Error('قرض‌دهنده یافت نشد')
        if (lender.id === s.id) throw new Error('فروشنده و قرض‌دهنده نمی‌تواند یک نفر باشد')
        payment.cashDelta = 0
        payment.lenderName = lender.name
        await db.suppliers.update(payment.lenderId, { balance: lender.balance + payment.amount })
      } else {
        payment.via = 'cash'
        payment.cashDelta = -payment.amount
      }
    }
    const cashPostingUuid = payment.cashDelta ? newUuid() : undefined
    const paymentId = (await db.payments.add({ ...payment, cashPostingUuid })) as number
    if (payment.cashDelta) {
      await movement({
        uuid: cashPostingUuid, date: payment.date,
        type: payment.partyType === 'customer' ? 'customerPayment' : 'supplierPayment',
        refId: paymentId,
        amount: payment.cashDelta,
        box: payment.box,
        note: payment.partyName
      })
    }
    return paymentId
  })
}

/**
 * قرض قبلی (پیش از استفاده از اپ): فقط بیلانس طرف بالا می‌رود.
 * سند پرداخت با مبلغ منفی ثبت می‌شود تا بین دستگاه‌ها همگام شود؛
 * نه فروش است، نه در مفاد می‌آید و نه صندوق را تغییر می‌دهد.
 */
/**
 * حذف یک سند پرداخت یا «قرض قبلی» که اشتباه ثبت شده.
 *
 * اثرش از روی همان تعریف مشترک (effectsOf) برعکس می‌شود، پس با «کنترل
 * حساب‌ها» و با موبایل دوم می‌خواند. اگر پولی جابه‌جا شده بود، سندِ برگشت
 * نوشته می‌شود — سند قدیم پاک نمی‌شود تا رد کار بماند.
 */
export async function deletePayment(paymentId: number): Promise<void> {
  return db.transaction('rw', [db.payments, db.sales, db.products, db.variants, db.customers, db.suppliers, db.cashMovements, db.purchases, db.adjustments, db.returns, db.expenses], async () => {
    const p = await db.payments.get(paymentId)
    if (!p || p.deleted) return
    assertOrdinaryPayment(p)
    await guardTransferredGoods(p.groupUuid)
    if (p.shipping) throw new Error('کرایه را از بخش کرایهٔ بار اصلاح یا لغو کنید تا صندوق و مصرف هم یکجا برگردد')
    await applyDocument('payments', p, -1)
    const linkedSale = p.groupUuid
      ? await db.sales.filter((s) => !s.deleted && s.groupUuid === p.groupUuid).first()
      : undefined
    if (linkedSale) {
      for (const line of linkedSale.lines) await restoreStockDestination(line.variantId)
      await applyDocument('sales', linkedSale, -1)
      await db.sales.update(linkedSale.id!, { deleted: true })
    }
    const primary = p.partyType === 'customer' ? await db.customers.get(p.partyId) : await db.suppliers.get(p.partyId)
    const primaryKind = p.partyType === 'supplier' ? (primary as Supplier | undefined)?.kind : undefined
    const cashDelta = paymentCashDelta(p, primaryKind)
    const uuid = p.uuid ?? newUuid()
    const cashReversalUuid = cashDelta ? paymentReversalUuid(uuid) : undefined
    if (cashDelta !== 0) {
      const box = await documentBox(p.box, paymentId, (m) => m.date === p.date && m.amount === cashDelta)
      await movement(
        {
          date: Date.now(),
          type: p.partyType === 'customer'
            ? 'customerPayment'
            : primaryKind === 'lender'
              ? p.amount < 0
                ? 'loanIn'
                : p.lenderAction === 'cashLoan'
                  ? 'lenderCashLoan'
                  : 'loanRepay'
              : 'supplierPayment',
          uuid: cashReversalUuid,
          refId: paymentId,
          amount: -cashDelta,
          box,
          note: `حذف — ${p.partyName}`
        },
        // اصلاح اشتباه است؛ حتی اگر پول کم شود باید ثبت گردد
        { allowNegative: true }
      )
    }
    await db.payments.update(paymentId, { uuid, deleted: true, cashReversalUuid })
    if (linkedSale) await applyRebuiltCosts()
  })
}

/**
 * اثر حذف یک سند بر حساب — پیش از تأیید نشان داده می‌شود تا مالک بداند
 * چه عددی چطور عوض می‌شود.
 */
export async function deletePaymentImpact(
  paymentId: number
): Promise<{
  label: string
  partyName: string
  before: number
  after: number
  cash: number
  related?: { partyName: string; before: number; after: number }
  goods?: { pairs: number; items: string }
} | null> {
  const p = await db.payments.get(paymentId)
  if (!p || p.deleted) return null
  assertOrdinaryPayment(p)
  const table = p.partyType === 'customer' ? db.customers : db.suppliers
  const row = await table.get(p.partyId)
  const before = row?.balance ?? 0
  // اثر پرداخت بر بیلانس «منهای مبلغ» است، پس حذفش «به‌علاوهٔ مبلغ»
  const after = before + p.amount
  const partyKind = p.partyType === 'supplier' ? (row as Supplier | undefined)?.kind : undefined
  const cashDelta = paymentCashDelta(p, partyKind)
  let related: { partyName: string; before: number; after: number } | undefined
  if (p.via === 'lender' && p.lenderId) {
    const lender = await db.suppliers.get(p.lenderId)
    if (lender) related = { partyName: lender.name, before: lender.balance, after: lender.balance - p.amount }
  } else if (p.via === 'sarraf' && p.sarrafId) {
    const sarraf = await db.suppliers.get(p.sarrafId)
    const sarrafAmount = p.sarrafAmount ?? p.amount
    if (sarraf) related = { partyName: sarraf.name, before: sarraf.balance, after: sarraf.balance - sarrafAmount }
  }
  const linkedSale = p.groupUuid
    ? await db.sales.filter((s) => !s.deleted && s.groupUuid === p.groupUuid).first()
    : undefined
  const impactLines = linkedSale?.lines ?? p.goodsLines
  const goods = impactLines
    ? {
        pairs: impactLines.reduce((sum, line) => sum + line.qty, 0),
        items: impactLines
          .map((line) => `${line.productName} ${line.size} ${line.color} ×${line.qty}`.replace(/\s+/g, ' ').trim())
          .join('، ')
      }
    : undefined
  const actionLabel: Partial<Record<LenderAction, string>> = {
    cashRepayment: 'پرداخت نقدی قرض',
    cashLoan: 'قرض نقدی به قرض‌دهنده',
    goodsSettlement: 'کفش بابت تسویه',
    goodsCredit: 'کفش قرضی به قرض‌دهنده'
  }
  return {
    label: p.via === 'lender'
      ? 'پرداخت مستقیم قرض‌دهنده به فروشنده'
      : p.lenderAction
        ? actionLabel[p.lenderAction]!
        : p.amount < 0 ? (p.note?.trim() || 'قرض قبلی') : 'دریافت/پرداخت پول',
    partyName: p.partyName,
    before,
    after,
    cash: -cashDelta,
    related,
    goods
  }
}

export async function addOpeningDebt(
  partyType: 'customer' | 'supplier',
  partyId: number,
  partyName: string,
  amount: number,
  note?: string,
  bookPage?: string
): Promise<void> {
  amount = afn(amount)
  if (amount <= 0) return
  return db.transaction('rw', db.payments, db.customers, db.suppliers, async () => {
    const table = partyType === 'customer' ? db.customers : db.suppliers
    const row = await table.get(partyId)
    if (!row) throw new Error('طرف حساب یافت نشد')
    // صفحهٔ همین قرض، «آخرین صفحهٔ» مشتری می‌شود تا قرض بعدی خودش همان را پیشنهاد کند
    const page = bookPage?.trim()
    await table.update(partyId, {
      balance: row.balance + amount,
      ...(page && partyType === 'customer' ? { bookPage: page } : {})
    })
    await db.payments.add({
      date: Date.now(),
      partyType,
      partyId,
      partyName,
      amount: -amount,
      note: note?.trim() ? `قرض قبلی — ${note.trim()}` : 'قرض قبلی',
      via: 'opening',
      cashDelta: 0,
      bookPage: page || undefined
    })
  })
}

/** سرمایه‌گذاری شریک: پول وارد صندوق و روی سرمایهٔ ثابتش جمع می‌شود؛ در فروش و مفاد حساب نمی‌شود */
export async function addCapital(partnerId: number, partnerName: string, amount: number, note?: string): Promise<void> {
  amount = afn(amount)
  if (amount <= 0) return
  if (!Number.isSafeInteger(amount)) throw new Error('مبلغ سرمایه درست نیست')
  return db.transaction('rw', db.suppliers, db.cashMovements, async () => {
    const p = await db.suppliers.get(partnerId)
    if (!p || p.deleted || p.kind !== 'partner') throw new Error('شریک فعال یافت نشد')
    const capital = (p.capital ?? 0) + amount
    if (!(Math.abs(capital) <= Number.MAX_SAFE_INTEGER)) throw new Error('مجموع سرمایه درست نیست')
    await db.suppliers.update(partnerId, { capital })
    await movement({ date: Date.now(), type: 'capitalIn', amount, partnerName, note: note?.trim() || undefined })
  })
}

/** ورود نقدِ سرمایهٔ ثبت‌شده به صندوق — عدد سرمایه را تغییر نمی‌دهد (هنگام ثبت شریک) */
export async function recordCapitalCash(partnerName: string, amount: number, note = 'سرمایهٔ اول سال'): Promise<void> {
  if (amount <= 0) return
  await movement({ date: Date.now(), type: 'capitalIn', amount, partnerName, note })
}

export async function addLender(fields: { name: string; phone?: string; note?: string }): Promise<number> {
  const name = fields.name.trim()
  if (!name) throw new Error('نام قرض‌دهنده لازم است')
  return db.transaction('rw', db.suppliers, async () =>
    (await db.suppliers.add({
      name,
      phone: fields.phone?.trim() || undefined,
      note: fields.note?.trim() || undefined,
      balance: 0,
      kind: 'lender'
    })) as number
  )
}

export async function updateLender(lenderId: number, fields: { name: string; phone?: string; note?: string }): Promise<void> {
  const name = fields.name.trim()
  if (!name) throw new Error('نام قرض‌دهنده لازم است')
  return db.transaction('rw', db.suppliers, async () => {
    const lender = await db.suppliers.get(lenderId)
    if (!lender || lender.deleted || lender.kind !== 'lender') throw new Error('قرض‌دهنده یافت نشد')
    await db.suppliers.update(lenderId, {
      name,
      phone: fields.phone?.trim() || undefined,
      note: fields.note?.trim() || undefined
    })
  })
}

export async function deleteLender(lenderId: number): Promise<void> {
  return db.transaction('rw', [db.suppliers, db.payments], async () => {
    const lender = await db.suppliers.get(lenderId)
    if (!lender || lender.deleted) return
    if (lender.kind !== 'lender') throw new Error('این شخص قرض‌دهنده نیست')
    if (lender.balance !== 0) throw new Error('اول قرض این شخص را صفر کنید')
    const hasDocs = await db.payments.filter((p) => !p.deleted && (p.partyId === lenderId || p.lenderId === lenderId)).first()
    if (hasDocs) throw new Error('اول سندهای این شخص را حذف کنید')
    await db.suppliers.update(lenderId, { deleted: true })
  })
}

export type LoanReceiptMode = 'cash' | 'opening'

/**
 * دریافت قرض از یک شخص (قرض‌دهنده) — قسط به قسط.
 * پول وارد صندوق می‌شود و قرض ما به او بالا می‌رود.
 * سند پرداخت با مبلغ منفی ثبت می‌شود تا بین دستگاه‌ها همگام شود — عین قرض قبلی.
 */
export async function addLoan(
  lenderId: number,
  lenderName: string,
  amount: number,
  date = Date.now(),
  note?: string,
  mode: LoanReceiptMode = 'cash'
): Promise<void> {
  amount = afn(amount)
  if (amount <= 0) return
  return db.transaction('rw', db.payments, db.suppliers, db.cashMovements, async () => {
    const l = await db.suppliers.get(lenderId)
    if (!l || l.deleted || l.kind !== 'lender') throw new Error('قرض‌دهنده یافت نشد')
    await db.suppliers.update(lenderId, { balance: l.balance + amount })
    const paymentId = (await db.payments.add({
      date,
      partyType: 'supplier',
      partyId: lenderId,
      partyName: lenderName,
      amount: -amount,
      note:
        mode === 'opening'
          ? note?.trim() ? `قرض قبلی — ${note.trim()}` : 'قرض قبلی — پول قبلاً مصرف شده'
          : note?.trim() ? `قرض گرفته‌شده — ${note.trim()}` : 'قرض گرفته‌شده',
      via: mode,
      cashDelta: mode === 'cash' ? amount : 0
    })) as number
    if (mode === 'cash') await movement({ date, type: 'loanIn', refId: paymentId, amount, note: `قرض از ${lenderName}` })
  })
}

export type LenderCashOutMode = Extract<LenderAction, 'cashRepayment' | 'cashLoan'>
export type LenderGoodsMode = Extract<LenderAction, 'goodsSettlement' | 'goodsCredit'>
/** کفش فعلی که واقعاً از گدام خارج می‌شود و باید variant داشته باشد. */
export type LenderGoodsLine = Omit<SaleLine, 'unitCost'>
/** کفش قبلی که شاید دیگر در گدام فعلی ثبت نباشد. */
export type OpeningLenderGoodsLine = HistoricalGoodsLine

/**
 * پولی که پیش از استفاده از اپ به قرض‌دهنده داده شده است.
 * فقط حساب افتتاحیه را می‌سازد؛ صندوق امروز حرکت نمی‌کند.
 */
export async function addOpeningLenderCash(
  lenderId: number,
  lenderName: string,
  amount: number,
  date = Date.now(),
  note?: string,
  mode: LenderCashOutMode = 'cashRepayment'
): Promise<void> {
  amount = afn(amount)
  if (amount <= 0) return
  return db.transaction('rw', db.payments, db.suppliers, async () => {
    const lender = await db.suppliers.get(lenderId)
    if (!lender || lender.deleted || lender.kind !== 'lender') throw new Error('قرض‌دهنده یافت نشد')
    await db.suppliers.update(lenderId, { balance: lender.balance - amount })
    await db.payments.add({
      date,
      partyType: 'supplier',
      partyId: lenderId,
      partyName: lender.name || lenderName,
      amount,
      note: note?.trim() || undefined,
      via: 'opening',
      cashDelta: 0,
      lenderAction: mode,
      lenderOpening: true
    })
  })
}

/**
 * کفشی که قرض‌دهنده پیش از استفاده از اپ برده است.
 * جزئیات و قیمت توافقی می‌ماند، اما فروش/مفاد و حرکت گدام امروز ساخته نمی‌شود.
 */
export async function addOpeningLenderGoods(
  lenderId: number,
  lenderName: string,
  lines: OpeningLenderGoodsLine[],
  date = Date.now(),
  note?: string,
  mode: LenderGoodsMode = 'goodsSettlement'
): Promise<void> {
  if (lines.length === 0) throw new Error('حداقل یک جنس را انتخاب کنید')
  const clean = lines.map((line) => ({ ...line, unitPrice: afn(line.unitPrice) }))
  for (const line of clean) {
    if (!line.productName.trim() || !line.size.trim() || !line.color.trim()) throw new Error('مدل، سایز و رنگ هر کفش قبلی را کامل کنید')
    if (!Number.isInteger(line.qty) || line.qty <= 0) throw new Error('تعداد هر جنس باید عدد صحیح و بیشتر از صفر باشد')
    if (line.unitPrice <= 0) throw new Error('قیمت توافقی هر جنس باید بیشتر از صفر باشد')
  }
  const total = afn(clean.reduce((sum, line) => sum + line.qty * line.unitPrice, 0))
  return db.transaction('rw', db.payments, db.suppliers, async () => {
    const lender = await db.suppliers.get(lenderId)
    if (!lender || lender.deleted || lender.kind !== 'lender') throw new Error('قرض‌دهنده یافت نشد')
    await db.suppliers.update(lenderId, { balance: lender.balance - total })
    await db.payments.add({
      date,
      partyType: 'supplier',
      partyId: lenderId,
      partyName: lender.name || lenderName,
      amount: total,
      note: note?.trim() || undefined,
      via: 'opening',
      cashDelta: 0,
      lenderAction: mode,
      lenderOpening: true,
      goodsLines: clean
    })
  })
}

/**
 * پولی که خود قرض‌دهنده می‌گیرد:
 *  - cashRepayment: پرداخت بدهی ما (بیشتر از قرض فعلی نمی‌شود)
 *  - cashLoan: پولی که او از دکان قرض می‌گیرد و می‌تواند حساب را منفی کند
 */
export async function giveCashToLender(
  lenderId: number,
  lenderName: string,
  amount: number,
  date = Date.now(),
  note?: string,
  mode: LenderCashOutMode = 'cashRepayment'
): Promise<void> {
  amount = afn(amount)
  if (amount <= 0) return
  return db.transaction('rw', db.payments, db.suppliers, db.cashMovements, async () => {
    const l = await db.suppliers.get(lenderId)
    if (!l || l.deleted || l.kind !== 'lender') throw new Error('قرض‌دهنده یافت نشد')
    if (mode === 'cashRepayment' && amount > Math.max(0, afn(l.balance))) {
      throw new Error('مبلغ تسویه بیشتر از قرض فعلی است؛ برای مبلغ اضافی «قرض نقدی به قرض‌دهنده» را انتخاب کنید')
    }
    await db.suppliers.update(lenderId, { balance: l.balance - amount })
    const paymentId = (await db.payments.add({
      date,
      partyType: 'supplier',
      partyId: lenderId,
      partyName: l.name || lenderName,
      amount,
      note: note?.trim() || undefined,
      via: 'cash',
      cashDelta: -amount,
      lenderAction: mode
    })) as number
    await movement({
      date,
      type: mode === 'cashRepayment' ? 'loanRepay' : 'lenderCashLoan',
      refId: paymentId,
      amount: -amount,
      note: note?.trim() || (mode === 'cashRepayment' ? `پرداخت قرض به ${l.name}` : `قرض نقدی به ${l.name}`)
    })
  })
}

/** سازگاری با فورم‌ها و بکاپ‌های پیشین: repayLoan همان پرداخت نقدی قرض است. */
export async function repayLoan(lenderId: number, lenderName: string, amount: number, note?: string): Promise<void> {
  return giveCashToLender(lenderId, lenderName, amount, Date.now(), note, 'cashRepayment')
}

/**
 * دادن کفش به قرض‌دهنده با قیمت توافقی. یک Sale موجودی/مفاد را نگه می‌دارد و
 * یک Payment حساب شخص را؛ groupUuid باعث می‌شود حذف و همگام‌سازی همیشه جفت بماند.
 */
export async function giveGoodsToLender(
  lenderId: number,
  lenderName: string,
  lines: LenderGoodsLine[],
  date = Date.now(),
  note?: string,
  mode: LenderGoodsMode = 'goodsSettlement'
): Promise<{ saleId: number; paymentId: number }> {
  if (lines.length === 0) throw new Error('حداقل یک جنس را انتخاب کنید')
  const clean = lines.map((line) => ({ ...line, unitPrice: afn(line.unitPrice) }))
  for (const line of clean) {
    if (!Number.isInteger(line.qty) || line.qty <= 0) throw new Error('تعداد هر جنس باید عدد صحیح و بیشتر از صفر باشد')
    if (line.unitPrice <= 0) throw new Error('قیمت توافقی هر جنس باید بیشتر از صفر باشد')
  }
  const total = afn(clean.reduce((sum, line) => sum + line.qty * line.unitPrice, 0))
  const groupUuid = newUuid()

  return db.transaction('rw', [db.sales, db.payments, db.variants, db.suppliers], async () => {
    const lender = await db.suppliers.get(lenderId)
    if (!lender || lender.deleted || lender.kind !== 'lender') throw new Error('قرض‌دهنده یافت نشد')
    if (mode === 'goodsSettlement' && total > Math.max(0, afn(lender.balance))) {
      throw new Error('ارزش کفشِ تسویه بیشتر از قرض فعلی است؛ برای اضافه «کفش قرضی» را انتخاب کنید')
    }

    const savedLines: SaleLine[] = []
    for (const line of clean) {
      const variant = await db.variants.get(line.variantId)
      if (!variant || variant.deleted) throw new Error('جنس یافت نشد')
      if (variant.stockQty < line.qty) throw new Error(`موجودی کافی نیست: ${line.productName} ${line.size}`)
      await db.variants.update(line.variantId, { stockQty: variant.stockQty - line.qty })
      savedLines.push({ ...line, unitCost: variant.purchasePrice })
    }

    const saleId = (await db.sales.add({
      date,
      customerName: lender.name || lenderName,
      saleType: 'retail',
      lines: savedLines,
      total,
      // این «پرداخت با حساب شخص» است، نه ورود نقد؛ بنابراین movement ساخته نمی‌شود.
      paid: total,
      lenderId,
      lenderName: lender.name || lenderName,
      lenderAction: mode,
      groupUuid
    })) as number
    await db.suppliers.update(lenderId, { balance: lender.balance - total })
    const paymentId = (await db.payments.add({
      date,
      partyType: 'supplier',
      partyId: lenderId,
      partyName: lender.name || lenderName,
      amount: total,
      note: note?.trim() || undefined,
      via: 'goods',
      cashDelta: 0,
      lenderAction: mode,
      groupUuid
    })) as number
    return { saleId, paymentId }
  })
}

/**
 * تبدیل قرض به سرمایهٔ شریک — روزی که قرض‌دهنده شریک می‌شود.
 * قرضش صفر و به همان اندازه سرمایه می‌شود؛ صندوق تغییر نمی‌کند چون پول قبلاً آمده بود.
 * تاریخ ثبت سند تبدیل و تاریخ آغاز سهم در مفاد جدا هستند.
 */
export async function convertLoanToCapital(lenderId: number, share: number, effectiveDate = Date.now()): Promise<number> {
  if (!Number.isFinite(share) || share <= 0 || share >= 100) throw new Error('فیصدی سهم باید بیشتر از صفر و کمتر از ۱۰۰ باشد')
  return db.transaction('rw', db.payments, db.suppliers, db.settings, async () => {
    const now = Date.now()
    const { from: profitShareStart, yearStart } = await effectiveShareDate(effectiveDate, now)
    const [partners, l] = await Promise.all([
      db.suppliers.filter(p => !p.deleted && p.kind === 'partner').toArray(),
      db.suppliers.get(lenderId)
    ])
    if (!l || l.deleted || l.kind !== 'lender') throw new Error('قرض‌دهنده یافت نشد')
    checkPartnerName(partners, l.name)
    checkShareRoom(partners.filter(p => p.profitShareStart !== undefined), share, profitShareStart)
    const owed = afn(l.balance)
    if (owed <= 0) throw new Error('قرضی برای تبدیل وجود ندارد')
    // سند صفر شدن قرض — بدون حرکت صندوق
    await db.payments.add({
      date: now,
      partyType: 'supplier',
      partyId: lenderId,
      partyName: l.name,
      amount: owed,
      note: 'تبدیل قرض به سرمایهٔ شریک',
      cashDelta: 0,
      capitalConversion: { profitShareStart }
    })
    await db.suppliers.update(lenderId, {
      kind: 'partner',
      balance: 0,
      capital: (l.capital ?? 0) + owed,
      share,
      profitShareStart
    })
    // سال شراکتِ جاری ادامه دارد: شروعِ نو برداشت‌های تا امروز را از مفاد سال می‌انداخت و زیان ساختگی می‌ساخت
    // سرمایهٔ نو و دارایی به یک اندازه زیاد می‌شوند؛ شروع سال باز حفظ می‌شود.
    if (!yearStart) await db.settings.put({ key: 'partnershipStart', value: profitShareStart })
    return owed
  })
}

/** برداشت/مصرف شخصی شریک از صندوق — با جزئیات؛ در مفاد تجارت حساب نمی‌شود و آخر سال از سهمش کم می‌شود */
export async function addPartnerWithdrawal(partnerName: string, amount: number, note?: string, date = Date.now()): Promise<void> {
  if (amount <= 0) return
  await db.transaction('rw', db.suppliers, db.cashMovements, async () => {
    const partners = await db.suppliers.filter(p => !p.deleted && p.kind === 'partner').toArray()
    if (partners.length && !partners.some(p => p.name === partnerName && participatesOn(p, date)))
      throw new Error('این شریک در تاریخ برداشت فعال نیست')
    await movement({ date, type: 'withdrawal', amount: -amount, partnerName, note: note?.trim() || `برداشت ${partnerName}` })
  })
}

export interface LenderPaymentCorrectionInput {
  /** مقدار نو — علامت از سند قبلی می‌ماند (قرض گرفته یا پرداخت به او) */
  amount: number
  date: number
  note?: string
  reason: string
}

export interface LenderPaymentCorrectionPreview {
  lenderName: string
  before: number
  after: number
  cash: Array<{ box: string; before: number; after: number }>
}

async function lenderPaymentParty(current: Payment): Promise<Supplier> {
  assertOrdinaryPayment(current)
  if (current.partyType !== 'supplier' || current.groupUuid || current.goodsLines?.length || current.via === 'goods') {
    throw new Error('این نوع سند از اینجا قابل اصلاح نیست')
  }
  const row = await db.suppliers.get(current.partyId)
  if (!row || row.deleted || row.kind !== 'lender') throw new Error('قرض‌دهنده یافت نشد')
  return row
}

function lenderMoveType(p: Payment): 'loanIn' | 'loanRepay' | 'lenderCashLoan' {
  return p.amount < 0 ? 'loanIn' : p.lenderAction === 'cashLoan' ? 'lenderCashLoan' : 'loanRepay'
}

/** پیش‌نمایش اثر اصلاح سند پولِ قرض‌دار، بدون نوشتن هیچ عددی */
export async function previewLenderPaymentCorrection(
  paymentId: number,
  input: LenderPaymentCorrectionInput
): Promise<LenderPaymentCorrectionPreview | null> {
  const current = await db.payments.get(paymentId)
  if (!current || current.deleted) return null
  const lender = await lenderPaymentParty(current)
  const mag = afn(Math.abs(input.amount))
  if (mag <= 0) throw new Error('مبلغ باید بیشتر از صفر باشد')
  const newAmount = current.amount < 0 ? -mag : mag
  const newCashDelta =
    current.via === 'opening' ? 0 : current.amount < 0 ? mag : -mag

  const accountDeltas = new Map<number, number>()
  for (const effect of effectsOf('payments', current)) {
    accountDeltas.set(effect.id!, (accountDeltas.get(effect.id!) ?? 0) - effect.delta)
  }
  const replacement: Payment = { ...current, amount: newAmount, cashDelta: newCashDelta }
  for (const effect of effectsOf('payments', replacement)) {
    accountDeltas.set(effect.id!, (accountDeltas.get(effect.id!) ?? 0) + effect.delta)
  }

  const oldCashDelta = paymentCashDelta(current, lender.kind)
  const cashDeltas = new Map<string, number>()
  if (oldCashDelta) cashDeltas.set(boxOf(current), (cashDeltas.get(boxOf(current)) ?? 0) - oldCashDelta)
  if (newCashDelta) cashDeltas.set(boxOf(current), (cashDeltas.get(boxOf(current)) ?? 0) + newCashDelta)
  const cash: LenderPaymentCorrectionPreview['cash'] = []
  for (const [box, delta] of cashDeltas) {
    const before = await cashBalance(box)
    cash.push({ box, before, after: before + delta })
  }
  return {
    lenderName: lender.name,
    before: lender.balance,
    after: lender.balance + (accountDeltas.get(current.partyId) ?? 0),
    cash
  }
}

/**
 * اصلاح امن سند پولِ قرض‌دار (قرض گرفته‌شده، پرداخت به او، قرض قبلی پولی):
 * سند قبلی رد حساب می‌ماند، اثرش بر حساب او و صندوق برمی‌گردد و سند درست
 * در همان تراکنش ثبت می‌شود. اسناد کفش از اینجا اصلاح نمی‌شوند.
 */
export async function correctLenderPayment(paymentId: number, input: LenderPaymentCorrectionInput): Promise<number> {
  return db.transaction('rw', [db.payments, db.suppliers, db.cashMovements], async () => {
    const current = await db.payments.get(paymentId)
    if (!current || current.deleted) throw new Error('سند یافت نشد')
    const lender = await lenderPaymentParty(current)
    const mag = afn(Math.abs(input.amount))
    if (mag <= 0) throw new Error('مبلغ باید بیشتر از صفر باشد')
    if (!Number.isFinite(input.date) || input.date <= 0) throw new Error('تاریخ درست را وارد کنید')
    if (!input.reason.trim()) throw new Error('دلیل اصلاح را بنویسید')

    const newAmount = current.amount < 0 ? -mag : mag
    const newCashDelta = current.via === 'opening' ? 0 : current.amount < 0 ? mag : -mag

    await applyDocument('payments', current, -1, { missing: 'حساب مربوط به سند قبلی یافت نشد' })

    const correctedAt = Date.now()
    const previousUuid = current.uuid ?? newUuid()
    const replacementUuid = correctionUuid(`lender-payment:${previousUuid}`)
    const oldCashDelta = paymentCashDelta(current, lender.kind)
    const cashPostingUuid = newCashDelta ? correctionUuid(`lender-payment-new-cash:${previousUuid}`) : undefined
    await db.payments.update(paymentId, {
      uuid: previousUuid,
      deleted: true,
      cashReversalUuid: oldCashDelta ? paymentReversalUuid(previousUuid) : undefined,
      correctedByUuid: replacementUuid,
      correctedAt
    })

    if (oldCashDelta) {
      await db.cashMovements.add({
        uuid: paymentReversalUuid(previousUuid),
        date: correctedAt,
        type: lenderMoveType(current),
        refId: paymentId,
        amount: -oldCashDelta,
        box: boxOf(current),
        note: `اصلاح — برگشت سند قبلی ${current.partyName}`
      })
    }

    // شناسهٔ محلیِ سند قبلی نباید در سند نو کپی شود — کلید تکراری می‌شود
    const { id: _oldId, ...base } = current
    const replacement: Payment = {
      ...base,
      date: input.date,
      amount: newAmount,
      cashDelta: newCashDelta,
      cashPostingUuid,
      note: input.note?.trim() || undefined,
      uuid: replacementUuid,
      correctionOfUuid: previousUuid,
      correctionReason: input.reason.trim(),
      correctedAt,
      correctionPrevious: {
        date: current.date,
        amount: current.amount,
        via: current.via,
        cashDelta: oldCashDelta,
        lenderName: current.lenderName ?? current.partyName,
        note: current.note
      }
    }
    const replacementId = (await db.payments.add(replacement)) as number

    await applyDocument('payments', replacement, 1, { missing: 'حساب مربوط به سند اصلاح‌شده یافت نشد' })

    const replacementBox = boxOf(replacement)
    const balanceNow = await cashBalance(replacementBox)
    if (balanceNow + newCashDelta < 0) {
      throw new Error(`پیسه در «${replacementBox}» کافی نیست! موجودی: ${new Intl.NumberFormat('fa-AF').format(balanceNow)} ؋`)
    }
    if (newCashDelta) {
      await db.cashMovements.add({
        uuid: cashPostingUuid,
        date: replacement.date,
        type: lenderMoveType(replacement),
        refId: replacementId,
        amount: newCashDelta,
        box: replacementBox,
        note: `اصلاح سند — ${replacement.partyName}`
      })
    }
    return replacementId
  })
}

const EXPENSE_MOVE: Record<Expense['type'], 'expense' | 'homeExpense' | 'personalExpense' | 'withdrawal'> = {
  business: 'expense',
  home: 'homeExpense',
  personal: 'personalExpense',
  withdrawal: 'withdrawal'
}

export const expenseCashPaid = (expense: Expense): number =>
  afn(expense.cashPaid ?? (expense.creditAmount === undefined ? expense.amount : expense.amount - expense.creditAmount))

export const expenseCreditAmount = (expense: Expense): number => afn(expense.creditAmount ?? 0)

/** سهمی که در تاریخ مصرف به شرکای ثبت‌شده اختصاص نیافته، سهم مالک است. */
export function hasUnlistedOwnerShare(partners: Supplier[], date: number): boolean {
  const assignedShare = partners.reduce((sum, partner) => sum + shareAt(partner, date), 0)
  return assignedShare < 100 - 1e-9
}

/** ثبت مصرف نقدی، قرضی یا ترکیبی؛ کل مصرف امروز حساب می‌شود و فقط بخش نقدی از صندوق می‌رود. */
export async function addExpense(expense: Expense, partnerName?: string | null): Promise<number> {
  expense.amount = afn(expense.amount)
  const cashPaid = expenseCashPaid(expense)
  const creditAmount = expenseCreditAmount(expense)
  if (expense.amount <= 0) throw new Error('مبلغ مصرف باید بیشتر از صفر باشد')
  if (cashPaid < 0 || creditAmount < 0 || cashPaid + creditAmount !== expense.amount) {
    throw new Error('جمع بخش نقدی و قرضی باید دقیقاً برابر مبلغ مصرف باشد')
  }
  if (expense.type === 'home' || expense.type === 'personal') {
    expense.drawAmount = expense.amount
    expense.partnerName = partnerName?.trim() || undefined
  }
  return db.transaction('rw', db.expenses, db.cashMovements, db.suppliers, async () => {
    if (expense.drawAmount !== undefined) {
      const activePartners = await db.suppliers.filter((x) => !x.deleted && x.kind === 'partner').toArray()
      // انتخاب صریح سهم مالکِ ثبت‌نشده با null انجام می‌شود.
      if (partnerName === null) {
        if (!hasUnlistedOwnerShare(activePartners, expense.date)) {
          throw new Error('سهم مالک در فهرست ثبت شده است؛ نام او را انتخاب کنید')
        }
      } else if (activePartners.length > 0) {
        const partner = activePartners.find((x) => x.name === expense.partnerName)
        if (!partner) throw new Error('انتخاب کنید این مصرف از سهم کدام شریک کم شود')
        if (!participatesOn(partner, expense.date)) throw new Error('این مصرف پیش از آغاز شراکت است')
        expense.partnerName = partner.name
      }
    }
    if (creditAmount > 0) {
      if (!expense.creditorId) throw new Error('طلبکار مصرف را انتخاب کنید')
      const creditor = await db.suppliers.get(expense.creditorId)
      if (!creditor || creditor.deleted || creditor.fixedContract || creditor.kind === 'partner') throw new Error('طلبکار مصرف یافت نشد')
      expense.creditorName = creditor.name
      await db.suppliers.update(expense.creditorId, { balance: creditor.balance + creditAmount })
    }
    expense.cashPaid = cashPaid
    expense.creditAmount = creditAmount
    const cashPostingUuid = cashPaid ? newUuid() : undefined
    const id = (await db.expenses.add({ ...expense, cashPostingUuid })) as number
    if (cashPaid > 0) {
      await movement({
        uuid: cashPostingUuid, date: expense.date,
        type: EXPENSE_MOVE[expense.type],
        refId: id,
        amount: -cashPaid,
        box: expense.box,
        drawAccountedByExpense: expense.drawAmount !== undefined,
        ...(partnerName ? { partnerName } : {}),
        note: expense.categoryName
      })
    }
    return id
  })
}

/** پول یا کفش پیش از استفاده از اپ داده شده و در موجودی فعلی نیست. */
export async function recordPriorContractPayment(
  creditorId: number, amount: number, paidOn: number | null, note?: string, method: 'cash' | 'goods' = 'cash'
): Promise<number> {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('مبلغ پرداخت قبلی را به افغانی کامل بنویسید')
  const now = Date.now()
  const date = paidOn === null ? now : startOfDay(paidOn)
  if (!Number.isFinite(date) || date <= 0 || date > now) throw new Error('تاریخ پرداخت قبلی باید تا امروز باشد')
  return db.transaction('rw', db.payments, db.suppliers, async () => {
    const creditor = await db.suppliers.get(creditorId)
    if (!creditor?.fixedContract || creditor.deleted || creditor.kind !== 'expenseCreditor')
      throw new Error('قرارداد یافت نشد')
    if (amount > payableLimit(creditor)) throw new Error('مبلغ پرداخت قبلی بیشتر از باقی قرارداد است')
    const payment: Payment = {
      date, openingDateUnknown: paidOn === null, partyType: 'supplier', partyId: creditorId,
      partyName: creditor.name, amount, note: note?.trim() || undefined,
      via: 'opening', expenseCreditorSettlement: 'opening', openingGoods: method === 'goods', cashDelta: 0
    }
    const id = await db.payments.add(payment)
    if (id === undefined) throw new Error('شمارهٔ سند پرداخت قبلی ثبت نشد')
    await applyDocument('payments', payment, 1, { missing: 'قرارداد یافت نشد', rejectDeleted: true })
    return id
  })
}

export type ExpenseSettlementExcessMode = 'cash' | 'credit'

/** پرداخت نقدیِ بعدیِ مصرف قرضی؛ مصرف تازه نیست، فقط قرض و صندوق کم می‌شود. */
export async function payExpenseCreditorCash(
  creditorId: number,
  amount: number,
  date = Date.now(),
  note?: string,
  box = SHOP_BOX
): Promise<number> {
  amount = afn(amount)
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('مبلغ پرداخت باید بیشتر از صفر باشد')
  return db.transaction('rw', db.payments, db.suppliers, db.cashMovements, async () => {
    const creditor = await db.suppliers.get(creditorId)
    if (!creditor || creditor.deleted || creditor.kind === 'partner') throw new Error('طلبکار مصرف یافت نشد')
    const debt = afn(payableLimit(creditor))
    if (debt <= 0) throw new Error('به این شخص قرض مصرف باقی نمانده است')
    if (amount > debt) throw new Error('پرداخت نقدی بیشتر از قرض باقی‌مانده است')
    await db.suppliers.update(creditorId, { balance: creditor.balance - amount })
    const paymentId = (await db.payments.add({
      date,
      partyType: 'supplier',
      partyId: creditorId,
      partyName: creditor.name,
      amount,
      note: note?.trim() || 'پرداخت نقدی مصرف قرضی',
      via: 'cash',
      cashDelta: -amount,
      box,
      expenseCreditorSettlement: 'cash'
    })) as number
    await movement({ date, type: 'supplierPayment', refId: paymentId, amount: -amount, box, note: `پرداخت مصرف قرضی به ${creditor.name}` })
    return paymentId
  })
}

/**
 * پرداخت مصرف قرضی با کفش. فروش، گدام و مفاد را نگه می‌دارد و Payment حساب شخص را.
 * اگر ارزش کفش بیشتر باشد، مازاد یا نقداً گرفته می‌شود یا طلب دکان از شخص می‌گردد.
 */
export async function payExpenseCreditorGoods(
  creditorId: number,
  lines: LenderGoodsLine[],
  date = Date.now(),
  note?: string,
  excessMode: ExpenseSettlementExcessMode = 'credit',
  box = SHOP_BOX
): Promise<{ saleId: number; paymentId: number; excess: number }> {
  if (lines.length === 0) throw new Error('حداقل یک کفش را انتخاب کنید')
  const clean = lines.map((line) => ({ ...line, unitPrice: afn(line.unitPrice) }))
  for (const line of clean) {
    if (!Number.isInteger(line.qty) || line.qty <= 0) throw new Error('تعداد هر کفش باید عدد صحیح و بیشتر از صفر باشد')
    if (line.unitPrice <= 0) throw new Error('قیمت توافقی هر کفش باید بیشتر از صفر باشد')
  }
  const total = afn(clean.reduce((sum, line) => sum + line.qty * line.unitPrice, 0))
  const groupUuid = newUuid()

  return db.transaction('rw', [db.sales, db.payments, db.variants, db.suppliers, db.cashMovements], async () => {
    const creditor = await db.suppliers.get(creditorId)
    if (!creditor || creditor.deleted || creditor.kind === 'partner') throw new Error('طلبکار مصرف یافت نشد')
    const debt = afn(payableLimit(creditor))
    if (debt <= 0) throw new Error('به این شخص قرض مصرف باقی نمانده است')
    if (!Number.isSafeInteger(total) || total <= 0) throw new Error('مبلغ کفش معتبر نیست')
    const excess = Math.max(0, total - debt)
    const paymentAmount = excess > 0 && excessMode === 'cash' ? debt : total

    const savedLines: SaleLine[] = []
    for (const line of clean) {
      const variant = await db.variants.get(line.variantId)
      if (!variant || variant.deleted) throw new Error('کفش یافت نشد')
      if (variant.stockQty < line.qty) throw new Error(`موجودی کافی نیست: ${line.productName} ${line.size}`)
      await db.variants.update(line.variantId, { stockQty: variant.stockQty - line.qty })
      savedLines.push({ ...line, unitCost: variant.purchasePrice })
    }

    const saleId = (await db.sales.add({
      date,
      customerName: creditor.name,
      saleType: 'retail',
      lines: savedLines,
      total,
      paid: total,
      cashPaid: excessMode === 'cash' ? excess : 0,
      expenseCreditorId: creditorId,
      expenseCreditorName: creditor.name,
      groupUuid
    })) as number
    await db.suppliers.update(creditorId, { balance: creditor.balance - paymentAmount })
    const paymentId = (await db.payments.add({
      date,
      partyType: 'supplier',
      partyId: creditorId,
      partyName: creditor.name,
      amount: paymentAmount,
      note: note?.trim() || 'پرداخت مصرف قرضی با کفش',
      via: 'goods',
      cashDelta: excessMode === 'cash' ? excess : 0,
      box,
      expenseCreditorSettlement: 'goods',
      settlementExcessMode: excess > 0 ? excessMode : undefined,
      groupUuid
    })) as number
    if (excess > 0 && excessMode === 'cash') {
      await movement({
        date,
        type: 'expenseCreditorReceipt',
        refId: paymentId,
        amount: excess,
        box,
        note: `دریافت مازاد کفش از ${creditor.name}`
      })
    }
    return { saleId, paymentId, excess }
  })
}

/**
 * «مصرف دکان» در میز فروش: کفش بابت مزد یک کار (مثلاً نجاری که میز دکان را ساخت) داده می‌شود.
 * همان دو سندی است که دکان‌دار با دست هم می‌ساخت، در یک تراکنش: مصرف دکان به قرض همان شخص (طلبکار
 * مصرف)، و پرداخت همان قرض با کفش (payExpenseCreditorGoods). صندوق هیچ حرکتی ندارد؛ کفش از گدام می‌رود،
 * مصرف در مصارف روز و فروش در فروش‌ها دیده می‌شود، حساب شخص صفر می‌ماند و رد کار در آن باقی است.
 * شخص نو یک حساب «طلبکار مصرف» و نوع مصرف نو یک کتگوری می‌گیرد. اگر یکی از دو سند رد شود (مثلاً موجودی کم)، هیچ کدام ثبت نمی‌شود.
 */
export async function payExpenseWithGoods(input: {
  lines: LenderGoodsLine[]
  categoryId?: number
  categoryName: string
  personId?: number
  personName?: string
  note?: string
  date?: number
}): Promise<{ expenseId: number; saleId: number; paymentId: number; creditorId: number }> {
  const date = input.date ?? Date.now()
  const categoryName = input.categoryName.trim()
  if (!categoryName) throw new Error('نوع مصرف را انتخاب کنید')
  const note = input.note?.trim() || undefined
  return db.transaction('rw', [db.sales, db.payments, db.variants, db.suppliers, db.cashMovements, db.expenses, db.expenseCategories], async () => {
    let categoryId = input.categoryId
    if (categoryId === undefined) {
      const same = await db.expenseCategories.filter((c) => !c.deleted && c.name.trim() === categoryName).first()
      categoryId = same?.id ?? ((await db.expenseCategories.add({ name: categoryName })) as number)
    }
    let creditorId = input.personId
    if (creditorId === undefined) {
      const name = input.personName?.trim()
      if (!name) throw new Error('نام کسی که کفش را بابت کارش برد بنویسید')
      const same = await db.suppliers.filter((x) => !x.deleted && x.kind === 'expenseCreditor' && !x.fixedContract && x.name.trim() === name).first()
      creditorId = same?.id ?? ((await db.suppliers.add({ name, balance: 0, kind: 'expenseCreditor' })) as number)
    }
    const creditor = await db.suppliers.get(creditorId)
    if (!creditor || creditor.deleted || creditor.fixedContract || creditor.kind !== 'expenseCreditor') throw new Error('حساب طلبکار مصرف یافت نشد')
    const amount = afn(input.lines.reduce((sum, line) => sum + line.qty * afn(line.unitPrice), 0))
    const expenseId = await addExpense({
      date,
      categoryId,
      categoryName,
      amount,
      cashPaid: 0,
      creditAmount: amount,
      creditorId,
      type: 'business',
      note: note ?? 'مزد کار، پرداخت با کفش'
    })
    const { saleId, paymentId } = await payExpenseCreditorGoods(creditorId, input.lines, date, note ?? `مزد کار (${categoryName})، پرداخت با کفش`, 'credit')
    return { expenseId, saleId, paymentId, creditorId }
  })
}

export async function deleteExpense(expenseId: number): Promise<void> {
  return db.transaction('rw', db.expenses, db.cashMovements, db.suppliers, async () => {
    const e = await db.expenses.get(expenseId)
    if (!e || e.deleted) return
    if (e.contractTransfer) throw new Error(TRANSFER_BLOCK)
    if (e.shippingPaymentUuid) throw new Error('این مصرف سهم دکان از کرایه است؛ سند کرایه را از بخش فروش اصلاح یا لغو کنید')
    const cashPaid = expenseCashPaid(e)
    const creditAmount = expenseCreditAmount(e)
    if (creditAmount > 0 && e.creditorId) {
      const creditor = await db.suppliers.get(e.creditorId)
      if (creditor) await db.suppliers.update(e.creditorId, { balance: creditor.balance - creditAmount })
    }
    if (cashPaid > 0) {
      const box = await documentBox(e.box, expenseId, (m) => m.type === EXPENSE_MOVE[e.type] && m.date === e.date && m.amount === -cashPaid)
      await movement({
        date: Date.now(),
        uuid: correctionUuid('expense-reverse-cash:' + e.uuid),
        type: EXPENSE_MOVE[e.type],
        refId: expenseId,
        amount: cashPaid,
        box,
        drawAccountedByExpense: e.drawAmount !== undefined,
        note: `حذف: ${e.categoryName}`
      })
    }
    await db.expenses.update(expenseId, { deleted: true,
      cashReversalUuid: cashPaid > 0 ? correctionUuid('expense-reverse-cash:' + e.uuid) : undefined })
  })
}

export interface ExpenseCorrectionInput {
  date: number
  dateOnly?: boolean
  amount: number
  /** بخش نقدی؛ باقی مبلغ قرض به طلبکار می‌افتد. */
  cashPaid: number
  /** طلبکارِ بخش قرضی — وقتی مصرف قبلاً طلبکار داشته و تغییر نکرده، اختیاری است. */
  creditorId?: number
  note?: string
  reason: string
}

export interface ExpenseCorrectionPreview {
  accounts: Array<{ partyId: number; partyName: string; before: number; after: number }>
  cash: Array<{ box: string; before: number; after: number }>
  draw?: { partnerName?: string; before: number; after: number }
  replacement: Expense
}

/** Legacy private expenses derive ownership from cash movements; don't guess it. */
export function expenseCorrectionBlockedReason(expense: Expense): string | null {
  if (expense.contractTransfer) return TRANSFER_BLOCK
  if (expense.shippingPaymentUuid) return 'این مصرف به کرایهٔ بار وصل است؛ اصلاح را از سند کرایه در فروش انجام دهید'
  if (expense.deleted || expense.shopClosed || !Number.isFinite(expense.amount) || expense.amount <= 0 || !['business', 'home', 'personal'].includes(expense.type)) {
    return 'این نوع مصرف از اینجا قابل اصلاح نیست'
  }
  if (expense.type !== 'business' && expense.drawAmount !== expense.amount) {
    return 'اطلاعات برداشت این سند قدیمی یا ناقص است؛ پیش از اصلاح باید حساب صاحب سهم بررسی شود.'
  }
  return null
}

async function expenseReplacement(current: Expense, input: ExpenseCorrectionInput): Promise<Expense> {
  const blocked = expenseCorrectionBlockedReason(current)
  if (blocked) throw new Error(blocked)
  if (!Number.isFinite(input.amount) || !Number.isFinite(input.cashPaid)) throw new Error('مبلغ درست را وارد کنید')
  const amount = afn(input.amount)
  const cashPaid = afn(input.cashPaid)
  if (amount <= 0) throw new Error('مبلغ مصرف باید بیشتر از صفر باشد')
  if (cashPaid < 0 || cashPaid > amount) throw new Error('بخش نقدی نمی‌تواند منفی یا بیشتر از کل مبلغ باشد')
  if (!Number.isFinite(input.date) || input.date <= 0) throw new Error('تاریخ درست را وارد کنید')
  if (!input.reason.trim()) throw new Error('دلیل اصلاح را بنویسید')
  const creditAmount = amount - cashPaid

  if (current.partnerName && current.drawAmount !== undefined && current.date !== input.date) {
    const partner = await db.suppliers.filter(p => !p.deleted && p.kind === 'partner' && p.name === current.partnerName).first()
    if (partner && !participatesOn(partner, input.date)) throw new Error('این مصرف پیش از آغاز شراکت است')
  }

  const replacement: Expense = {
    date: input.date,
    dateOnly: input.dateOnly,
    categoryId: current.categoryId,
    categoryName: current.categoryName,
    amount,
    cashPaid,
    creditAmount,
    box: current.box,
    note: input.note?.trim() || undefined,
    type: current.type,
    ...(current.type === 'home' || current.type === 'personal'
      ? { drawAmount: amount, partnerName: current.partnerName }
      : {})
  }

  if (creditAmount > 0) {
    const creditorId = input.creditorId ?? current.creditorId
    if (!creditorId) throw new Error('طلبکار مصرف را انتخاب کنید')
    const creditor = await db.suppliers.get(creditorId)
    if (!creditor || creditor.deleted || creditor.fixedContract || creditor.kind === 'partner') throw new Error('طلبکار مصرف یافت نشد')
    replacement.creditorId = creditor.id!
    replacement.creditorName = creditor.name
  }
  return replacement
}

/** پیش‌نمایش اثر اصلاح مصرف، بدون نوشتن هیچ عددی. */
export async function previewExpenseCorrection(
  expenseId: number,
  input: ExpenseCorrectionInput
): Promise<ExpenseCorrectionPreview> {
  const current = await db.expenses.get(expenseId)
  if (!current || current.deleted) throw new Error('سند مصرف یافت نشد')
  const replacement = await expenseReplacement(current, input)

  const accountDeltas = new Map<number, number>()
  for (const effect of effectsOf('expenses', current)) {
    accountDeltas.set(effect.id!, (accountDeltas.get(effect.id!) ?? 0) - effect.delta)
  }
  for (const effect of effectsOf('expenses', replacement)) {
    accountDeltas.set(effect.id!, (accountDeltas.get(effect.id!) ?? 0) + effect.delta)
  }
  const accounts: ExpenseCorrectionPreview['accounts'] = []
  for (const [id, delta] of accountDeltas) {
    const party = await db.suppliers.get(id)
    if (!party) throw new Error('طلبکار مربوط به سند یافت نشد')
    accounts.push({ partyId: id, partyName: party.name, before: party.balance, after: party.balance + delta })
  }

  const oldCashPaid = expenseCashPaid(current)
  const newCashPaid = expenseCashPaid(replacement)
  const box = boxOf(current)
  const before = await cashBalance(box)
  return {
    accounts,
    cash: [{ box, before, after: before + oldCashPaid - newCashPaid }],
    ...(replacement.drawAmount !== undefined ? {
      draw: { partnerName: current.partnerName, before: current.drawAmount!, after: replacement.drawAmount }
    } : {}),
    replacement
  }
}

/**
 * اصلاح امن مصرف (مقدار/تقسیم نقد-قرض/طلبکار/تاریخ): سند قبلی رد حساب می‌ماند، اثرش برمی‌گردد
 * و سند درست در همان تراکنش ساخته می‌شود. کمبود صندوق همهٔ تغییرات را برمی‌گرداند.
 * تسویه‌های قبلیِ طلبکار سالم می‌مانند — اگر قرض کمتر از تسویه شود، باقی به طلب ما تبدیل می‌شود.
 */
export async function correctExpense(expenseId: number, input: ExpenseCorrectionInput): Promise<number> {
  return db.transaction('rw', [db.expenses, db.suppliers, db.cashMovements], async () => {
    const current = await db.expenses.get(expenseId)
    if (!current || current.deleted) throw new Error('سند مصرف یافت نشد')
    const replacement = await expenseReplacement(current, input)

    await applyDocument('expenses', current, -1, { missing: 'طلبکار مربوط به سند قبلی یافت نشد' })

    const correctedAt = Date.now()
    const previousUuid = current.uuid ?? newUuid()
    const replacementUuid = correctionUuid(`expense:${previousUuid}`)
    const oldCashPaid = expenseCashPaid(current)
    replacement.cashPostingUuid = correctionUuid(`expense-new-cash:${previousUuid}`)
    await db.expenses.update(expenseId, {
      uuid: previousUuid,
      deleted: true,
      correctedByUuid: replacementUuid,
      cashReversalUuid: oldCashPaid > 0 ? correctionUuid(`expense-reverse-cash:${previousUuid}`) : undefined,
      correctedAt
    })

    const box = boxOf(current)
    if (oldCashPaid > 0) {
      await db.cashMovements.add({
        uuid: correctionUuid(`expense-reverse-cash:${previousUuid}`),
        date: correctedAt,
        type: EXPENSE_MOVE[current.type],
        refId: expenseId,
        amount: oldCashPaid,
        box,
        drawAccountedByExpense: current.drawAmount !== undefined,
        partnerName: current.partnerName,
        note: `اصلاح — برگشت سند قبلی ${current.categoryName}`
      })
    }

    replacement.uuid = replacementUuid
    replacement.correctionOfUuid = previousUuid
    replacement.correctionReason = input.reason.trim()
    replacement.correctedAt = correctedAt
    replacement.correctionPrevious = {
      date: current.date,
      amount: current.amount,
      cashPaid: oldCashPaid,
      creditAmount: expenseCreditAmount(current),
      creditorName: current.creditorName,
      drawAmount: current.drawAmount,
      partnerName: current.partnerName,
      note: current.note,
      box: current.box
    }
    const replacementId = (await db.expenses.add(replacement)) as number

    await applyDocument('expenses', replacement, 1, { missing: 'طلبکار مربوط به سند اصلاح‌شده یافت نشد' })

    const newCashPaid = expenseCashPaid(replacement)
    if (newCashPaid > 0) {
      const balanceNow = await cashBalance(box)
      if (balanceNow - newCashPaid < 0) {
        throw new Error(`پیسه در «${box}» کافی نیست! موجودی: ${new Intl.NumberFormat('fa-AF').format(balanceNow)} ؋`)
      }
      await db.cashMovements.add({
        uuid: correctionUuid(`expense-new-cash:${previousUuid}`),
        date: replacement.date,
        type: EXPENSE_MOVE[replacement.type],
        refId: replacementId,
        amount: -newCashPaid,
        box,
        drawAccountedByExpense: replacement.drawAmount !== undefined,
        partnerName: replacement.partnerName,
        note: `اصلاح مصرف — ${replacement.categoryName}`
      })
    } else {
      // A concurrent correction may have posted a cash portion. Its winning
      // credit-only revision must explicitly retire the same cash UUID.
      await db.cashMovements.add({
        uuid: correctionUuid(`expense-new-cash:${previousUuid}`),
        date: replacement.date, type: EXPENSE_MOVE[replacement.type],
        refId: replacementId, amount: 0, deleted: true, box
      })
    }
    return replacementId
  })
}

/** تغییر نام کتگوری در لیست و در سوابق مصارف */
export async function renameCategory(categoryId: number, newName: string): Promise<void> {
  return db.transaction('rw', db.expenseCategories, db.expenses, async () => {
    await db.expenseCategories.update(categoryId, { name: newName })
    await db.expenses.where('categoryId').equals(categoryId).modify({ categoryName: newName })
  })
}

/** تعدیل گدام با دلیل (داغمه/مفقود/تصحیح) */
export async function addAdjustment(adj: Adjustment): Promise<number> {
  if (adj.goodsReceiptChild) throw new Error(GOODS_RECEIPT_ERROR)
  // جوړه نیمه ندارد: «۱٫۵» موجودی را کسری می‌ساخت
  if (!Number.isInteger(adj.qtyChange)) throw new Error('تعداد جوړه باید عدد صحیح باشد')
  return db.transaction('rw', db.adjustments, db.variants, async () => {
    const v = await db.variants.get(adj.variantId)
    if (!v || v.deleted) throw new Error('جنس یافت نشد')
    const newQty = v.stockQty + adj.qtyChange
    if (newQty < 0) throw new Error('موجودی کافی نیست')
    await db.variants.update(adj.variantId, { stockQty: newQty })
    return (await db.adjustments.add(adj)) as number
  })
}

function validateReturn(ret: ReturnDoc, kind: ReturnDoc['kind']) {
  if (ret.kind !== kind || !ret.lines.length) throw new Error('سند مرجوعی درست نیست')
  ret.amount = afn(ret.amount)
  if (!Number.isSafeInteger(ret.amount) || ret.amount < 0) throw new Error('مبلغ مرجوعی درست نیست')
  for (const line of ret.lines) {
    if (!Number.isSafeInteger(line.qty) || line.qty <= 0) throw new Error('تعداد برگشتی باید عدد صحیح و بیشتر از صفر باشد')
    line.unitPrice = afn(line.unitPrice)
    if (!Number.isSafeInteger(line.unitPrice) || line.unitPrice < 0) throw new Error('قیمت مرجوعی درست نیست')
  }
}

/** مرجوعی مشتری: برگشت به گدام یا داغمه + تصفیه (نقد/کاهش قرض) */
/**
 * @param opts.exchange تبادله: ارزش جنسِ برگشتی همان لحظه بابت جنس نو پرداخت می‌شود (فروش نو «paid» را با آن می‌گیرد
 *   و صندوق فقط تفاوت را می‌بیند). پس «بازپرداخت نقدی»اش پولِ بیرون‌رفته نیست و سقفِ نقدِ رسیده اینجا نمی‌آید.
 */
export async function addCustomerReturn(ret: ReturnDoc, opts: { exchange?: boolean } = {}): Promise<number> {
  validateReturn(ret, 'customer')
  return db.transaction('rw', [db.returns, db.sales, db.variants, db.customers, db.adjustments, db.cashMovements, db.expenses], async () => {
    if (ret.refId !== undefined) {
      const sale = await db.sales.get(ret.refId)
      if (!sale) throw new Error('فاکتور اصلی مرجوعی یافت نشد')
      assertOrdinarySale(sale)
      await guardTransferredGoods(sale.groupUuid)
      if (ret.settlement === 'reduceDebt' && sale.customerId !== ret.partyId)
        throw new Error('مشتری مرجوعی با مشتری فاکتور یکی نیست')
      if (sale.deleted) throw new Error('این فروش حذف شده است؛ مرجوعی از آن ثبت نمی‌شود')
      // همان قاعدهٔ صفحه‌ها: بیشتر از فروخته برنمی‌گردد و بیشتر از پولِ داده‌شده پس داده نمی‌شود
      const prior = priorReturnsOf(sale, await db.returns.filter((r) => r.refId === sale.id).toArray())
      const checked = checkReturn(sale, prior, ret.lines)
      if (typeof checked === 'string') throw new Error(checked)
      if (ret.amount > checked.refund.amount) {
        throw new Error(`پول مرجوعی از پولی که مشتری برای این جوړه‌ها داده بیشتر است — حداکثر ${fmtMoney(checked.refund.amount)} (قیمت منهای سهم تخفیف فاکتور).`)
      }
      // نقد فقط تا اندازهٔ پولی که واقعاً آمده و هنوز پس داده نشده؛ باقی از قرض مشتری کم می‌شود.
      // وگرنه فروش قرضی بدون هیچ نقدی، با «بازپرداخت نقدی» از صندوق پول می‌برد و قرض هم می‌ماند.
      if (!opts.exchange && ret.settlement === 'cashRefund' && ret.amount > 0) {
        const refundedCash = prior.filter((r) => r.settlement === 'cashRefund').reduce((sum, r) => sum + r.amount, 0)
        const room = Math.max(0, saleCashPaid(sale) - refundedCash)
        if (ret.amount > room) {
          throw new Error(`نقد بیشتر از پولی که مشتری واقعاً داده پس داده نمی‌شود — حداکثر ${fmtMoney(room)}. باقی را با «کم کردن از قرض» ثبت کنید.`)
        }
      }
      // هرچه از قیمت جوړه‌ها پس داده نشد (سهم تخفیف و هرچه دکان نگه داشت) روی سند می‌ماند،
      // تا مفاد مرجوعی همان پولی باشد که واقعاً برگشت
      const kept = checked.refund.gross - ret.amount
      ret.invoiceDiscount = checked.refund.discount
      if (kept > 0) ret.discount = kept
      else delete ret.discount
    }
    for (const line of ret.lines) {
      const v = await db.variants.get(line.variantId)
      if (!v || v.deleted) throw new Error('جنس یافت نشد')
      if (line.unitCost === undefined) line.unitCost = v.purchasePrice
      if (line.restock) {
        await db.variants.update(line.variantId, { stockQty: v.stockQty + line.qty })
      } else {
        await db.adjustments.add({
          date: ret.date,
          variantId: line.variantId,
          productName: line.productName,
          size: line.size,
          color: line.color,
          qtyChange: 0,
          reason: 'returnDamaged',
          note: `مرجوعی داغمه (${ret.reason})`
        })
      }
    }
    if (ret.refId !== undefined) {
      ret.saleClaim = true
      ret.exchangeClaim = !!opts.exchange
    }
    if (ret.settlement === 'cashRefund' && ret.amount > 0) {
      ret.refundPostingUuid = newUuid()
      await movement({ uuid: ret.refundPostingUuid, date: ret.date, type: 'refund', amount: -ret.amount, note: `مرجوعی: ${ret.partyName}` })
    } else if (ret.settlement === 'reduceDebt' && ret.amount > 0) {
      const c = ret.partyId ? await db.customers.get(ret.partyId) : undefined
      if (!c || c.deleted) throw new Error('حساب مشتری برای کم کردن قرض یافت نشد')
      await db.customers.update(c.id!, { balance: c.balance - ret.amount })
    }
    return (await db.returns.add(ret)) as number
  })
}

export interface CancelReturnImpact {
  partyName: string
  /** جنس‌هایی که هنگام ابطال از گدام کم می‌شود — اگر موجودی نرسد، ابطال رد می‌شود */
  stockOut: Array<{ label: string; variantId: number; qty: number; have: number }>
  cashDelta: number
  debtDelta: number
  settlement: ReturnDoc['settlement']
  amount: number
}

/** اثر ابطال یک برگشت مشتری، بدون نوشتن هیچ عددی */
export async function cancelReturnImpact(retId: number): Promise<CancelReturnImpact | null> {
  const ret = await db.returns.get(retId)
  if (!ret || ret.deleted || ret.kind !== 'customer') return null
  const stockOut: CancelReturnImpact['stockOut'] = []
  for (const line of ret.lines) {
    if (!line.restock) continue
    const v = await db.variants.get(line.variantId)
    if (!v) continue
    stockOut.push({ label: `${line.productName} ${line.size}`, variantId: line.variantId, qty: line.qty, have: v.stockQty })
  }
  const cashDelta = ret.settlement === 'cashRefund' && ret.amount > 0 ? ret.amount : 0
  const debtDelta = ret.settlement === 'reduceDebt' && ret.amount > 0 ? ret.amount : 0
  return { partyName: ret.partyName, stockOut, cashDelta, debtDelta, settlement: ret.settlement, amount: ret.amount }
}

/**
 * ابطال امن برگشت مشتری: همهٔ اثرهایش برمی‌گردد — جنسِ برگشته دوباره از گدام کم،
 * پول مرجوعی به صندوق یا قرض به حساب مشتری برمی‌گردد. اگر جنسِ برگشتی دوباره
 * فروخته شده و موجودی نرسد، ابطال رد می‌شود تا موجودی منفی نشود.
 * سند پاک نمی‌شود؛ دلیل ابطال روی آن می‌ماند.
 */
export async function cancelCustomerReturn(retId: number, reason: string): Promise<void> {
  if (!reason.trim()) throw new Error('دلیل ابطال را بنویسید')
  return db.transaction(
    'rw',
    [db.returns, db.variants, db.customers, db.cashMovements, db.sales, db.purchases, db.adjustments],
    async () => {
      const ret = await db.returns.get(retId)
      if (!ret || ret.deleted) throw new Error('سند مرجوعی یافت نشد')
      if (ret.kind !== 'customer') throw new Error('این سند مرجوعیِ مشتری نیست')

      for (const line of ret.lines) {
        if (!line.restock) continue
        const v = await db.variants.get(line.variantId)
        if (!v) throw new Error('جنس یافت نشد')
        if (v.stockQty < line.qty) {
          throw new Error(`موجودی «${line.productName} ${line.size}» کافی نیست — این جنس دوباره فروخته شده است`)
        }
        await db.variants.update(line.variantId, { stockQty: v.stockQty - line.qty })
      }
      const refundReversal = ret.settlement === 'cashRefund' && ret.amount > 0
        ? { uuid: correctionUuid('cancel:refund:' + ret.uuid), date: Date.now() }
        : undefined
      if (refundReversal) {
        await movement({ ...refundReversal, type: 'refund', refId: retId, amount: ret.amount, note: `ابطال مرجوعی — ${ret.partyName}` })
      } else if (ret.settlement === 'reduceDebt' && ret.amount > 0 && ret.partyId) {
        const c = await db.customers.get(ret.partyId)
        if (c) await db.customers.update(ret.partyId, { balance: c.balance + ret.amount })
      }
      const heldClaimUuids = ret.refId == null ? [] : (await db.returns.where('kind').equals('customer')
        .filter(r => r.refId === ret.refId && !!r.conflictReason).toArray()).flatMap(r => r.uuid ? [r.uuid] : [])
      await db.returns.update(retId, { deleted: true, cancelledReason: reason.trim(), cancelledAt: Date.now(),
        refundReversal, heldClaimUuids })
    // حذف سند، ترتیب میانگین قیمت را عوض می‌کند — دوباره از روی اسناد ساخته شود
    await applyRebuiltCosts()
  })
}

export interface CancelSupplierReturnImpact {
  partyName: string
  /** جنس‌هایی که دوباره به گدام برمی‌گردد */
  stockIn: Array<{ label: string; variantId: number; qty: number }>
  /** قرض ما به تأمین‌کننده دوباره زیاد می‌شود */
  debtDelta: number
  /** پولی که صندوق باید پس بدهد */
  cashDelta: number
}

/** اثر ابطال یک برگشت به تأمین‌کننده، بدون نوشتن هیچ عددی */
export async function cancelSupplierReturnImpact(retId: number): Promise<CancelSupplierReturnImpact | null> {
  const ret = await db.returns.get(retId)
  if (!ret || ret.deleted || ret.kind !== 'supplier') return null
  const stockIn: CancelSupplierReturnImpact['stockIn'] = ret.lines.map((l) => ({
    label: `${l.productName} ${l.size}`,
    variantId: l.variantId,
    qty: l.qty
  }))
  const debtDelta = ret.settlement === 'reduceDebt' && ret.amount > 0 ? ret.amount : 0
  const cashDelta = ret.settlement === 'cashRefund' && ret.amount > 0 ? ret.amount : 0
  return { partyName: ret.partyName, stockIn, debtDelta, cashDelta }
}

/**
 * ابطال امن برگشت به تأمین‌کننده: جنس دوباره وارد گدام می‌شود، قرض ما به او
 * برمی‌گردد یا پولِ برگشتی از صندوق بیرون می‌رود. سند با دلیلش برای رد حساب می‌ماند.
 */
export async function cancelSupplierReturn(retId: number, reason: string): Promise<void> {
  if (!reason.trim()) throw new Error('دلیل ابطال را بنویسید')
  return db.transaction(
    'rw',
    [db.returns, db.products, db.variants, db.suppliers, db.cashMovements, db.sales, db.purchases, db.adjustments],
    async () => {
      const ret = await db.returns.get(retId)
      if (!ret || ret.deleted) throw new Error('سند مرجوعی یافت نشد')
      if (ret.kind !== 'supplier') throw new Error('این سند مرجوعیِ تأمین‌کننده نیست')

      for (const line of ret.lines) {
        const v = await restoreStockDestination(line.variantId)
        await db.variants.update(line.variantId, { stockQty: v.stockQty + line.qty })
      }
      if (ret.settlement === 'reduceDebt' && ret.amount > 0 && ret.partyId) {
        const s = await db.suppliers.get(ret.partyId)
        if (s) await db.suppliers.update(ret.partyId, { balance: s.balance + ret.amount })
      } else if (ret.settlement === 'cashRefund' && ret.amount > 0) {
        // پولی که تأمین‌کننده برگردانده بود، حالا از صندوق بیرون می‌رود
        await movement({ date: Date.now(), type: 'refund', uuid: correctionUuid('cancel:refund:' + ret.uuid), refId: retId, amount: -ret.amount, note: `ابطال مرجوعی به ${ret.partyName}` })
      }
      await db.returns.update(retId, { deleted: true, cancelledReason: reason.trim(), cancelledAt: Date.now() })
      await applyRebuiltCosts()
    }
  )
}

/**
 * تبادلهٔ جنس: مرجوعی + فروش جدید در یک تراکنش.
 * مرجوعی به شکل «بازپرداخت نقدی» و فروش با paid شامل ارزش جنس برگشتی ثبت می‌شود،
 * پس اثر خالص صندوق فقط تفاوت قیمت است و هر دو سند جداگانه همگام می‌شوند.
 */
export async function addExchange(ret: ReturnDoc, sale: Sale): Promise<void> {
  return db.transaction('rw', [db.returns, db.sales, db.variants, db.customers, db.adjustments, db.cashMovements, db.expenses], async () => {
    // اول فروش (پول وارد صندوق)، بعد مرجوعی — تا در تبادله صندوق به اشتباه «کم» حساب نشود
    await addSale(sale)
    await addCustomerReturn(ret, { exchange: true })
  })
}

/** مرجوعی به تأمین‌کننده: خروج از گدام + کاهش قرض ما */
export async function addSupplierReturn(ret: ReturnDoc): Promise<number> {
  validateReturn(ret, 'supplier')
  return db.transaction('rw', [db.returns, db.purchases, db.variants, db.suppliers, db.cashMovements], async () => {
    if (ret.refId !== undefined) {
      const purchase = await db.purchases.get(ret.refId)
      if (!purchase) throw new Error('فاکتور اصلی مرجوعی یافت نشد')
      assertOrdinaryPurchase(purchase)
      if (purchase.supplierId !== ret.partyId) throw new Error('تأمین‌کنندهٔ مرجوعی با فاکتور یکی نیست')
      if (purchase.deleted) throw new Error('این خرید باطل شده است؛ مرجوعی از آن ثبت نمی‌شود')
      // یک خرید دو بار برنمی‌گردد — ورنه قرض ما به تأمین‌کننده دو بار کم می‌شود
      const prior = priorSupplierReturnsOf(purchase, await db.returns.filter((r) => r.refId === purchase.id).toArray())
      const checked = checkPurchaseReturn(purchase, prior, ret.lines)
      if (typeof checked === 'string') throw new Error(checked)
      if (ret.amount > checked.value) throw new Error(`پول مرجوعی از قیمت همین جنس در فاکتور خرید بیشتر است — حداکثر ${fmtMoney(checked.value)}`)
    }
    for (const line of ret.lines) {
      const v = await db.variants.get(line.variantId)
      if (!v || v.deleted) throw new Error('جنس یافت نشد')
      if (v.stockQty < line.qty) throw new Error(`موجودی کافی نیست: ${line.productName} ${line.size}`)
      await db.variants.update(line.variantId, { stockQty: v.stockQty - line.qty })
    }
    const supplier = ret.partyId ? await db.suppliers.get(ret.partyId) : undefined
    if (!supplier || supplier.deleted || supplier.kind === 'partner') throw new Error('حساب تأمین‌کننده یافت نشد')
    if (ret.amount > 0 && ret.settlement === 'reduceDebt') {
      await db.suppliers.update(supplier.id!, { balance: supplier.balance - ret.amount })
    } else if (ret.amount > 0 && ret.settlement === 'cashRefund') {
      await movement({ date: ret.date, type: 'refund', amount: ret.amount, note: `مرجوعی به: ${ret.partyName}` })
    }
    return (await db.returns.add(ret)) as number
  })
}

export interface StocktakeResult {
  matched: number
  fixed: number
  valueDiff: number
}

/** شمارش فزیکی گدام: اختلاف هر جنس به شکل سند تصحیح ثبت می‌شود */
/**
 * ساختن یک سایز نو. موجودی اولیه با سند ثبت می‌شود، نه با نوشتنِ مستقیمِ عدد —
 * تا موبایل دوم همان عدد را بسازد و «کنترل حساب‌ها» راضی بماند.
 */
export async function addVariant(
  data: Omit<Variant, 'id' | 'stockQty'> & { stockQty?: number },
  productName = ''
): Promise<number> {
  return db.transaction('rw', [db.variants, db.adjustments, db.products, db.sales, db.purchases, db.returns], async () => {
    const opening = afn(data.stockQty ?? 0)
    if (opening < 0) throw new Error('موجودی اولیه منفی نمی‌شود')
    const id = (await db.variants.add({ ...data, stockQty: 0 })) as number
    await db.variants.update(id, { sku: makeSku(id, data.size) })
    if (opening !== 0) await setOpeningStock(id, opening, productName)
    return id
  })
}

/**
 * حذف سایزها — فقط سایزی که موجودی ندارد و خریدِ «در راه» هم ندارد.
 * حذف یک سایزِ دارای موجودی، ارزشش را بی‌سند از گدام، دارایی و مفاد کم می‌کند و «کنترل حساب‌ها»
 * هم آن را نمی‌بیند (ردیف حذف‌شده را نمی‌شمارد). پس اول موجودی با «تنظیم موجودی» صفر می‌شود؛ آن
 * سند دلیلش را نگه می‌دارد. سایز حذف‌شده با فروش‌های قدیمی‌اش می‌ماند و فقط از فهرست می‌رود.
 */
export async function deleteVariants(variantIds: number[]): Promise<void> {
  if (!variantIds.length) return
  return db.transaction('rw', [db.variants, db.products, db.purchases], async () => {
    const rows = (await db.variants.bulkGet(variantIds)).filter((v): v is Variant => Boolean(v) && !v!.deleted)
    const held = rows.filter((v) => v.stockQty !== 0)
    if (held.length) {
      const pairs = held.reduce((s, v) => s + v.stockQty, 0)
      throw new Error(`سایز ${held.map((v) => v.size).join('، ')} هنوز ${pairs} جوړه در گدام دارد — اول موجودی را با «تنظیم موجودی» صفر کنید (دلیلش ثبت می‌شود)، بعد حذف کنید`)
    }
    await refuseIfInTransit(rows)
    for (const v of rows) await db.variants.update(v.id!, { deleted: true })
  })
}

/**
 * خریدِ «در راه» که هنوز نرسیده: ارزشش حالا «جنس در راه» است و روز رسیدن به همین سایز می‌آید.
 * اگر سایز حذف شده باشد، موجودی روی ردیف حذف‌شده می‌نشیند و ارزشش از دارایی غیب می‌شود.
 */
export async function refuseIfInTransit(rows: Variant[]): Promise<void> {
  if (!rows.length) return
  const ids = new Set(rows.map((v) => v.id))
  const waiting = await db.purchases.filter((p) => !p.deleted && p.received === false && p.lines.some((l) => ids.has(l.variantId))).toArray()
  if (waiting.length) {
    const sizes = [...new Set(waiting.flatMap((p) => p.lines.filter((l) => ids.has(l.variantId)).map((l) => l.size)))]
    throw new Error(`سایز ${sizes.join('، ')} خریدِ «در راه» دارد (${waiting.map((p) => p.supplierName).join('، ')}) — اول جنس برسد یا خرید لغو شود، بعد دوباره کوشش کنید`)
  }
}

/** حذف یک بوت با همهٔ سایزهایش — همان قاعدهٔ deleteVariants: اگر جایی موجودی مانده، رد می‌شود. */
export async function deleteProduct(productId: number): Promise<void> {
  return db.transaction('rw', [db.variants, db.products, db.purchases], async () => {
    const variants = (await db.variants.where('productId').equals(productId).toArray()).filter((v) => !v.deleted)
    const held = variants.filter((v) => v.stockQty !== 0)
    if (held.length) {
      const pairs = held.reduce((s, v) => s + v.stockQty, 0)
      throw new Error(`این بوت هنوز ${pairs} جوړه در گدام دارد (سایز ${held.map((v) => v.size).join('، ')}) — اول موجودی را با «تنظیم موجودی» صفر کنید (دلیلش ثبت می‌شود)، بعد حذف کنید`)
    }
    await refuseIfInTransit(variants)
    for (const v of variants) await db.variants.update(v.id!, { deleted: true })
    await db.products.update(productId, { deleted: true })
  })
}

/**
 * اصلاح قیمت خرید یک سایز — با سند، نه با نوشتنِ مستقیمِ عدد.
 * قیمت از روی اسناد بازسازی می‌شود، پس تغییری که سند ندارد دفعهٔ بعد پاک می‌شود.
 */
export async function setPurchaseCost(variantId: number, cost: number, productName = ''): Promise<void> {
  if (cost < 0) throw new Error('قیمت خرید منفی نمی‌شود')
  return db.transaction('rw', [db.variants, db.adjustments, db.products, db.sales, db.purchases, db.returns], async () => {
    const v = await db.variants.get(variantId)
    if (!v || v.deleted) throw new Error('جنس یافت نشد')
    if (Math.abs(v.purchasePrice - cost) < 0.005) return
    const p = await db.products.get(v.productId)
    await db.adjustments.add({
      date: Date.now(),
      variantId,
      productName: productName || p?.name || '',
      size: v.size,
      color: v.color,
      // تعداد عوض نمی‌شود — این سند فقط قیمت را می‌گوید
      qtyChange: 0,
      reason: 'correction',
      note: 'اصلاح قیمت خرید',
      unitCost: cost
    })
    await applyRebuiltCosts()
  })
}

/**
 * گذاشتن موجودی یک سایز روی عددِ شمرده‌شده — با سند تعدیل، نه با نوشتنِ عدد.
 * همان کاری که «شمارش گدام» می‌کند، ولی برای یک سایز.
 */
export async function setOpeningStock(variantId: number, counted: number, productName = ''): Promise<void> {
  const qty = afn(counted)
  if (qty < 0) throw new Error('موجودی منفی نمی‌شود')
  return db.transaction('rw', [db.variants, db.adjustments, db.products, db.sales, db.purchases, db.returns], async () => {
    const v = await db.variants.get(variantId)
    if (!v || v.deleted) throw new Error('جنس یافت نشد')
    const delta = qty - v.stockQty
    if (delta === 0) return
    const p = await db.products.get(v.productId)
    await db.variants.update(variantId, {
      stockQty: qty,
      ...(delta > 0 ? { lastPurchaseAt: Date.now() } : {})
    })
    await db.adjustments.add({
      date: Date.now(),
      variantId,
      productName: productName || p?.name || '',
      size: v.size,
      color: v.color,
      qtyChange: delta,
      reason: 'correction',
      note: v.stockQty === 0 && delta > 0 ? 'موجودی اولیه' : 'تصحیح از فورم گدام',
      // قیمت با سند می‌رود تا بازسازیِ قیمت هم به همان عدد برسد
      ...(delta > 0 ? { unitCost: v.purchasePrice } : {})
    })
    await applyRebuiltCosts()
  })
}

export async function applyStocktake(entries: { variantId: number; counted: number }[]): Promise<StocktakeResult> {
  const stamp = `شمارش گدام ${new Intl.DateTimeFormat('fa-AF', { dateStyle: 'short' }).format(Date.now())}`
  return db.transaction('rw', db.variants, db.adjustments, db.products, async () => {
    let matched = 0
    let fixed = 0
    let valueDiff = 0
    for (const e of entries) {
      if (!Number.isInteger(e.counted) || e.counted < 0) throw new Error('شمارش هر سایز باید عدد صحیح و مثبت باشد')
      const v = await db.variants.get(e.variantId)
      if (!v || v.deleted) continue
      const diff = e.counted - v.stockQty
      const history = await db.adjustments.where('variantId').equals(v.id!).toArray()
      const clears = unresolved(history).map(r => r.uuid!).sort()
      // An explicit confirmation can disagree with another offline count.
      // Keep the measurement even when no stock moves.
      const p = await db.products.get(v.productId)
      const baseline = history.map(a => [a.uuid, a.qtyChange, !!a.deleted]).sort()
      const basis = correctionUuid(JSON.stringify(['stocktake', v.uuid, baseline, v.stockQty]))
      const uuid = correctionUuid(JSON.stringify(['stocktake', v.uuid, baseline, v.stockQty, e.counted]))
      if (diff !== 0) await db.variants.update(v.id!, { stockQty: e.counted })
      await db.adjustments.add({
        uuid, countEvidence: { basis, counted: e.counted, clears },
        date: Date.now(),
        variantId: v.id!,
        productName: p?.name ?? '',
        size: v.size,
        color: v.color,
        qtyChange: diff,
        reason: 'correction',
        note: stamp
      })
      if (diff === 0) matched++
      else fixed++
      valueDiff += diff * v.purchasePrice
    }
    return { matched, fixed, valueDiff }
  })
}

export async function cashBalance(box?: string): Promise<number> {
  const all = await db.cashMovements.filter((m) => !m.deleted && (!box || boxOf(m) === box)).toArray()
  return all.reduce((s, m) => s + m.amount, 0)
}

export type ShortageAction =
  | { mode: 'adjust' }
  | { mode: 'expense' }
  | { mode: 'debt'; customerId: number; customerName: string }

/**
 * تصفیه صندوق: مقایسهٔ شمارش با موجودی مورد انتظار.
 * برای کمبود سه راه: مصرف «کسر صندوق» (از مفاد کم می‌شود)، قرض شخص مسئول، یا فقط تنظیم.
 */
export async function reconcile(counted: number, note?: string, shortage?: ShortageAction, box = SHOP_BOX): Promise<number> {
  if (!Number.isFinite(counted) || counted < 0) throw new Error('نقد شمارش‌شده باید صفر یا بیشتر باشد')
  counted = afn(counted)
  return db.transaction(
    'rw',
    [db.cashMovements, db.reconciliations, db.expenses, db.expenseCategories, db.customers, db.payments, db.syncState, db.settings],
    async () => {
      const all = await db.cashMovements.filter((m) => !m.deleted && boxOf(m) === box).toArray()
      const expected = all.reduce((s, m) => s + m.amount, 0)
      const difference = counted - expected
      const previous = await db.reconciliations.filter(r => r.box === box && !!r.countEvidence).toArray()
      const clears = unresolved(previous).map(r => r.uuid!).sort()
      const baseline = all.map(m => [m.uuid, m.amount]).sort()
      const shop = (await db.syncState.get('cloudShopId'))?.value ??
        ((await db.settings.get('cachedProfile'))?.value as { shop_id?: string } | undefined)?.shop_id
      // The first count has no cash UUID. Scope its ID to the shop, never
      // derive a global cloud UUID from an amount and a box name alone.
      const basis = correctionUuid(JSON.stringify(['till', box, baseline, previous.map(r => r.uuid).sort()]))
      const method = difference >= 0 ? 'adjust' : shortage?.mode ?? 'adjust'
      const debtor = method === 'debt' && shortage?.mode === 'debt' ? (await db.customers.get(shortage.customerId))?.uuid : null
      const countUuid = (all.length || shop)
        ? correctionUuid(JSON.stringify(['count', all.length ? null : shop, basis, counted, method, debtor]))
        : newUuid()
      const countEvidence = { basis, counted, clears }
      const cashUuid = correctionUuid('count-cash:' + countUuid)
      if (difference < 0 && shortage?.mode === 'expense') {
        const cat = await db.expenseCategories.filter((c) => !c.deleted && c.name === 'کسر صندوق').first()
        const catId = cat?.id ?? ((await db.expenseCategories.add({ name: 'کسر صندوق' })) as number)
        // مصرف جای خودش را نگه می‌دارد و به حرکت صندوقش وصل است، تا حذف یا اصلاحش پول را به همان جا برگرداند
        const now = Date.now()
        const expenseId = (await db.expenses.add({ uuid: correctionUuid('count-expense:' + countUuid), cashPostingUuid: cashUuid, countParent: countUuid, date: now, categoryId: catId, categoryName: 'کسر صندوق', amount: -difference, cashPaid: -difference, creditAmount: 0, box, note, type: 'business' })) as number
        await movement({ uuid: cashUuid, countParent: countUuid, date: now, type: 'expense', refId: expenseId, amount: difference, box, note: `کسر صندوق — ${box}` })
      } else if (difference < 0 && shortage?.mode === 'debt') {
        await movement({ uuid: cashUuid, countParent: countUuid, date: Date.now(), type: 'openingSet', amount: difference, box, note: `کسر صندوق — به حساب ${shortage.customerName}` })
        const c = await db.customers.get(shortage.customerId)
        if (c) await db.customers.update(shortage.customerId, { balance: c.balance - difference })
        await db.payments.add({
          date: Date.now(),
          uuid: correctionUuid('count-debt:' + countUuid), countParent: countUuid, cashPostingUuid: cashUuid,
          partyType: 'customer',
          partyId: shortage.customerId,
          partyName: shortage.customerName,
          amount: difference,
          note: 'کسر صندوق'
        })
      } else if (difference !== 0) {
        await movement({ uuid: cashUuid, countParent: countUuid, date: Date.now(), type: 'openingSet', amount: difference, box, note: `تصفیه ${box}` })
      }
      const cashPostingUuid = difference && method === 'adjust' ? cashUuid : undefined
      return (await db.reconciliations.add({ uuid: countUuid, box, countEvidence, cashPostingUuid, date: Date.now(), expected, counted, difference, note: note?.trim() ? `${box} — ${note.trim()}` : box })) as number
    }
  )
}

const TABLES = [
  'products',
  'variants',
  'customers',
  'suppliers',
  'sales',
  'purchases',
  'payments',
  'expenseCategories',
  'expenses',
  'cashMovements',
  'reconciliations',
  'adjustments',
  'returns',
  'candidates',
  'settings'
] as const

// Cloud identity belongs to the account currently signed in on this device.
// A backup may come from another owner/shop, so these rows must never replace it.
const CLOUD_IDENTITY_SETTINGS = new Set(['supaUrl', 'supaKey', 'cachedProfile'])
// Compatibility acknowledgement belongs to this device, never to a backup.
// «کی بکاپ گرفتم» و «بعداً»ی یادآوری هم مال همین دستگاه‌اند: بکاپِ قدیمی نباید آن را به عقب ببرد.
const BACKUP_EXCLUDED_SETTINGS = new Set([...CLOUD_IDENTITY_SETTINGS, 'directTrades.enabled', 'goodsReceiptCompatibilityAcknowledged', 'lastBackupAt', 'backupSnoozeUntil'])

export async function exportBackup(): Promise<string> {
  return db.transaction('r', [...TABLES.map(t => db.table(t)), db.syncState], async () => {
    const data: Record<string, unknown[]> = {}
    for (const t of TABLES) {
      const rows = await db.table(t).toArray()
      for (const row of rows) delete row.uploadDirty
      data[t] =
        t === 'settings'
          ? rows.filter((row) => !BACKUP_EXCLUDED_SETTINGS.has(String((row as { key?: unknown }).key)))
          : rows
    }
    // Document rows and their local conflict evidence must describe one snapshot.
    const conflicts = await db.syncState.filter(row => row.key.startsWith('goodsReceiptConflict:')).toArray()
    const receiptConflicts = validateCustomerGoodsReceiptConflictEvidence(data, conflicts)
    return JSON.stringify({ app: 'shoeErp', version: 3, exportedAt: Date.now(), data,
      ...(receiptConflicts.length ? { customerGoodsReceiptConflicts: receiptConflicts } : {}) })
  })
}

export type BackupImportMode = 'merge' | 'replace'

export async function importBackup(json: string, mode: BackupImportMode = 'merge'): Promise<{ cloudSynced: boolean }> {
  const parsed = JSON.parse(json)
  if (parsed?.app !== 'shoeErp' || !parsed.data) throw new Error('فایل بکاپ معتبر نیست')
  validateBackup(parsed.version, parsed.data, mode === 'replace')
  validateDirectBackup(parsed.data)
  validateCustomerGoodsReceiptBackup(parsed.data)
  const receiptConflicts = validateCustomerGoodsReceiptConflictEvidence(parsed.data, parsed.customerGoodsReceiptConflicts)
  const restoreTimestamp = Date.now()

  const sync = await import('./sync')
  await sync.pauseSyncForRestore()

  try {
    // Keep the current Supabase project/profile even when the backup came from
    // another owner. Cloud ownership is never transferred by a JSON backup.
    const currentCloudIdentity = (
      await Promise.all([...CLOUD_IDENTITY_SETTINGS].map((key) => db.settings.get(key)))
    ).filter((row): row is { key: string; value: unknown } => Boolean(row))

    const owner = mode === 'replace' ? await (await import('./supa')).getProfile() : null
    if (mode === 'replace' && owner?.role !== 'owner') throw new Error('فقط مالک می‌تواند بکاپ را جایگزین کند')
    await db.transaction('rw', [...TABLES.map((t) => db.table(t)), db.syncState, db.recoveryCopies], async () => {
      if (mode === 'replace' && owner) {
        if (await sync.hasPendingCloudRestore()) {
          // Retry staging the already imported copy, including any entries
          // recorded during the outage. Never clear the tables a second time.
          const prior = await db.syncState.get('restoreSource')
          if (prior && prior.value !== json) throw new Error('همان فایل بازیابی نیمه‌تمام را انتخاب کنید.')
          const shop = await db.syncState.get('cloudShopId')
          if (shop && shop.value !== owner.shop_id) throw new Error('این بازیابی مربوط به دکان دیگری است.')
          return
        }
        if (await hasShopRecords()) {
          await db.recoveryCopies.add({ shopId: owner.shop_id, savedAt: Date.now(), json: await exportBackup() })
        }
      }
      if (mode === 'merge') {
        if (await sync.hasPendingCloudRestore()) throw new Error('جایگزینی قبلی هنوز تمام نشده است؛ اول همان را تکمیل کنید.')
        if (await hasShopRecords()) {
          await mergeShopRecords(parsed.data, receiptConflicts, BACKUP_EXCLUDED_SETTINGS)
          await reviewRefunds(true)
          await reviewCounts(true)
          return
        }
      }
      for (const t of TABLES) {
        await db.table(t).clear()
        const rows = Array.isArray(parsed.data[t]) ? parsed.data[t] : []
        const restorableRows =
          t === 'settings'
            ? rows.filter((row: { key?: unknown }) => !BACKUP_EXCLUDED_SETTINGS.has(String(row.key)))
            : rows
        if (restorableRows.length) await db.table(t).bulkAdd(restorableRows)
      }
      if (currentCloudIdentity.length) await db.settings.bulkPut(currentCloudIdentity)

      await db.syncState.clear()
      if (receiptConflicts.length) await db.syncState.bulkPut(receiptConflicts)
      if (mode === 'merge') {
        await db.syncState.put({ key: 'restorePushMode', value: 'merge' })
      } else {
        // Ordinary sync must not upload this locally imported snapshot until
        // the staging batch has been verified and atomically activated.
        await db.syncState.bulkPut([
          { key: 'restorePending', value: true },
          { key: 'restoreSource', value: json },
          { key: 'cloudShopId', value: owner!.shop_id }
        ])
      }

      // Backups made before cloud sync may not contain UUID/timestamp fields.
      // Without these fields the records appear locally but pushTable skips
      // them, which makes other devices receive only part (or none) of the
      // restored backup. Normalize every synced row before the first push.
      for (const t of SYNC_TABLES) {
        await db.table(t).toCollection().modify((row) => {
          if (!row.uuid) row.uuid = newUuid()
          row.localUpdatedAt = restoreTimestamp
        })
      }

      // بکاپ نسخهٔ ۱: کتگوری‌های پیش‌فرض و SKU را بساز
      if (!parsed.data.expenseCategories?.length) {
        for (const name of DEFAULT_EXPENSE_CATEGORIES) {
          await db.expenseCategories.add({ name, isDefault: true })
        }
      }
      const variants = await db.variants.toArray()
      for (const v of variants) {
        if (!v.sku) await db.variants.update(v.id!, { sku: makeSku(v.id!, v.size) })
      }
      await reviewRefunds(true)
      await reviewCounts(true)
    })

    if (mode === 'replace') {
      // The cloud keeps serving its previous complete copy while every table
      // is uploaded into staging. One database transaction verifies the row
      // counts, swaps all tables, and advances the generation.
      await sync.replaceCloudWithLocalSnapshot()
    }

    // Safe merge uses insert-only upserts; replace uses the fresh generation.
    try {
      await sync.syncNow(true)
      return { cloudSynced: true }
    } catch (error) {
      // Offline/local-only import remains usable, but the UI must not claim
      // that the cloud accepted it. Pending rows remain available for retry.
      if (mode === 'replace') throw error
      return { cloudSynced: false }
    }
  } finally {
    sync.startSync()
  }
}

/** ریست کامل: همهٔ اسناد و اجناس در همه‌جا حذف (نرم) می‌شوند و به دستگاه‌های دیگر هم می‌رسد */
export async function resetAllData(): Promise<void> {
  const { SYNC_TABLES, DEFAULT_EXPENSE_CATEGORIES } = await import('../db')
  await db.transaction('rw', [...SYNC_TABLES.map((t) => db.table(t))], async () => {
    for (const t of SYNC_TABLES) {
      await db.table(t).filter((r) => !r.deleted).modify({ deleted: true })
    }
    for (const name of DEFAULT_EXPENSE_CATEGORIES) {
      await db.expenseCategories.add({ name, isDefault: true })
    }
  })
  await db.syncState.delete('expenseReminderDismissed')
}

const KEEP_SETTINGS = ['supaUrl', 'supaKey', 'pinHash', 'cachedProfile', 'expenseReminderOn', 'expenseReminderHour', 'partnershipStart', 'partnershipClosedThrough']

/** ریست این دستگاه: دیتابیس محلی پاک می‌شود؛ اطلاعات با همگام‌سازی از سرور برمی‌گردد */
export async function resetLocalDevice(): Promise<void> {
  const kept: { key: string; value: unknown }[] = []
  for (const k of KEEP_SETTINGS) {
    const s = await db.settings.get(k)
    if (s) kept.push(s)
  }
  localStorage.setItem('restoreSettings', JSON.stringify(kept))
  await db.delete()
  window.location.reload()
}
