import Dexie, { type EntityTable, type Transaction } from 'dexie'
import type { CustomerGoodsReceiptMeta, CustomerGoodsReceiptChild, CustomerGoodsReceiptSaleLine } from './lib/customerGoodsReceiptTypes'
import type { DirectLine, DirectPaymentRef, DirectTradeMeta } from './lib/directTradeTypes'

export interface CountEvidence {
  basis: string
  counted: number
  clears?: string[]
}

interface Synced {
  /** Links a count's financial entries to its reconciliation. */
  countParent?: string
  countHeld?: boolean
  /** شناسهٔ جهانی برای همگام‌سازی بین دستگاه‌ها */
  uuid?: string
  deleted?: boolean
  /** نام کسی که سند را ثبت کرد (از حساب واردشده) — فقط برای دیدن تاریخچه؛ در هیچ حساب دخیل نیست */
  by?: string
  /** کی و چه کسی سند را حذف/برگرداند — سند برای رد حساب می‌ماند */
  deletedBy?: string
  deletedAt?: number
  /** زمان آخرین تغییر محلی — برای ارسال به سرور */
  localUpdatedAt?: number
}

export interface CartonItem {
  size: string
  color: string
  qty: number
}

/** کارتن‌بندی: ترکیب سایزهای یک کارتن + قیمت عمدهٔ فی کارتن (اختیاری) */
export interface CartonDef {
  price?: number
  items: CartonItem[]
}

export interface Product extends Synced {
  id?: number
  name: string
  brand?: string
  category?: string
  photo?: string
  carton?: CartonDef
  /** ظرفیت کارتن برای هشدار خرید؛ اگر ثبت نشده باشد ۱۲ جفت حساب می‌شود. */
  pairsPerCarton?: number
  /** وقتی چند کارتن یا کمتر ماند هشدار بدهد؛ پیش‌فرض یک کارتن. */
  reorderAtCartons?: number
  createdAt: number
}

export interface Variant extends Synced {
  id?: number
  productId: number
  size: string
  color: string
  sku?: string
  purchasePrice: number
  retailPrice: number
  wholesalePrice: number
  stockQty: number
  /** @deprecated هشدار خرید اکنون برای کل جنس و براساس کارتن حساب می‌شود. */
  lowStock: number
  /** آخرین باری که این سایز خریداری/رسید شد — برای سن جنس در گدام */
  lastPurchaseAt?: number
  /** پیوند خریدهای سایزهای یکجاشده، بدون دست زدن به سند اصلی */
  mergedVariantUuids?: string[]
}

export interface DebtContact {
  id: string
  at: number
  channel: 'call' | 'visit' | 'message'
  result: 'promise' | 'missed' | 'noAnswer' | 'noPhone' | 'again'
  next?: number
  promise?: number
  amount?: number
  note?: string
}

export interface Customer extends Synced {
  area?: string
  shopkeeper?: boolean
  contacts?: DebtContact[]
  id?: number
  name: string
  fatherName?: string
  address?: string
  note?: string
  phone?: string
  type: 'retail' | 'wholesale'
  /** نام خانواده — اعضای یک خانواده در دفتر قرض پرچون یکجا دیده می‌شوند */
  family?: string
  /** مثبت = مشتری قرضدار است */
  balance: number
  flag?: 'good' | 'bad' | null
  /** Optional warning threshold in AFN. Zero warns on any outstanding debt. */
  creditLimit?: number | null
  /** وعدهٔ بعدی پرداخت */
  promiseDate?: number
  /** When this promise was explicitly agreed, independent of other profile edits. */
  promiseSetAt?: number
  /** تاریخ ثبت مشتری — برای چیدمان «تازه ثبت‌شده» */
  createdAt?: number
  /**
   * صفحهٔ دفترِ فزیکی — «۱۲» یا «۱۲/الف».
   * کدام دفتر را خودِ `type` می‌گوید: پرچون یا عمده.
   * فقط یادداشت است؛ به هیچ عددی (قرض، صندوق، مفاد) کاری ندارد.
   */
  bookPage?: string
}

export interface FixedContract {
  place: string
  payee: string
  category: string
  start: number
  end: number
  total: number
  recordedAt: number
}

export interface ShareChange {
  from: number
  previous: number
  share: number
  recordedAt: number
}

export interface Supplier extends Synced {
  /** حساب جدا برای هر قرارداد. balance فقط اثر پرداخت‌هاست، مصرف روزانه از قرارداد محاسبه می‌شود. */
  fixedContract?: FixedContract
  /** پرداخت‌های قبلی این قرارداد که قبلاً در سرمایهٔ افتتاح سال شمرده شده‌اند. */
  contractOpeningInCapital?: number
  id?: number
  name: string
  phone?: string
  /** مثبت = ما به تأمین‌کننده قرضدار هستیم */
  balance: number
  /** 'sarraf' = صراف، 'partner' = شریک، 'expenseCreditor' = طلبکار مصرف */
  kind?: 'supplier' | 'sarraf' | 'partner' | 'lender' | 'expenseCreditor'
  /** یادداشت — مثلاً شرایط پرداخت قرض‌دهنده */
  note?: string
  /** فیصدی سهم شریک از مفاد */
  share?: number
  /** شروع سهم شریک در مفاد و مصارف، به تاریخ روز محلی */
  profitShareStart?: number
  shareHistory?: ShareChange[]
  /** تغییراتی که اصلاح از تاریخ پیشین جای آن‌ها را گرفته است. در تقسیم سهم دخیل نیستند. */
  replacedShareChanges?: (ShareChange & { replacedAt: number })[]
  /** سرمایهٔ این شریک = ارزش جنس گدام (برای مالک) */
  stockCapital?: boolean
  /** سرمایهٔ ثبت‌شدهٔ سال جاری شراکت */
  capital?: number
}

export interface SaleLine {
  variantId: number
  productName: string
  size: string
  color: string
  qty: number
  unitPrice: number
  /** قیمت خرید در لحظهٔ فروش — مفاد از همین حساب می‌شود و با تغییر قیمت بعدی عوض نمی‌شود */
  unitCost?: number
}

/**
 * جزئیات کفشی که پیش از استفاده از اپ داده شده است.
 * ممکن است آن کفش دیگر در گدام فعلی وجود نداشته باشد، پس پیوند به variant اختیاری است.
 */
export type HistoricalGoodsLine = Omit<SaleLine, 'variantId'> & { variantId?: number }

/** نوع رفت‌وآمد میان دکان و قرض‌دهنده؛ نام‌ها عمداً جدا اند تا معنای سند گم نشود. */
export type LenderAction = 'cashRepayment' | 'cashLoan' | 'goodsSettlement' | 'goodsCredit'

export interface Sale extends Synced {
  cashPostingUuid?: string
  cancellationPosting?: { uuid: string; date: number; box: string }
  goodsReceiptChild?: CustomerGoodsReceiptChild
  goodsReceiptLines?: CustomerGoodsReceiptSaleLine[]
  cancelledReason?: string
  cancelledAt?: number
  id?: number
  date: number
  customerId?: number
  customerName?: string
  saleType: 'retail' | 'wholesale'
  lines: SaleLine[]
  directTrade?: DirectTradeMeta
  directLines?: DirectLine[]
  total: number
  paid: number
  discount?: number
  promiseDate?: number
  /**
   * صفحهٔ دفترِ فزیکی که این فروش در آن نوشته شد.
   * روی خودِ سند می‌ماند، نه روی مشتری — چون مشتری عمده چند صفحه دارد و
   * صفحهٔ فعلی‌اش عوض می‌شود؛ اگر از مشتری خوانده می‌شد، قرضِ صفحه‌های
   * گذشته هم به صفحهٔ نو می‌پرید.
   */
  bookPage?: string
  /** کفشی که قرض‌دهنده برده؛ حسابش با یک Payment هم‌گروه نگه داشته می‌شود. */
  lenderId?: number
  lenderName?: string
  lenderAction?: Extract<LenderAction, 'goodsSettlement' | 'goodsCredit'>
  /** کفشی که برای تسویهٔ مصرف قرضی داده شده است. */
  expenseCreditorId?: number
  expenseCreditorName?: string
  /** پول واقعیِ همین فروش؛ پرداخت با حساب قرض نقد نیست. */
  cashPaid?: number
  groupUuid?: string
}

/** پول واقعی که از یک فروش وارد صندوق شده است. */
export function saleCashPaid(sale: Sale): number {
  if (typeof sale.cashPaid === 'number') return sale.cashPaid
  if (sale.lenderAction || sale.expenseCreditorId) return 0
  return sale.paid
}

/** قرض مشتریِ واقعی؛ فروش‌های تسویهٔ حساب شخص مشتری عادی نیستند. */
export function saleCreditAmount(sale: Sale): number {
  if (sale.lenderAction || sale.expenseCreditorId) return 0
  return Math.max(0, sale.total - sale.paid)
}

export interface PurchaseLine {
  variantId: number
  productName: string
  size: string
  color: string
  qty: number
  unitCost: number
}

export interface Purchase extends Synced {
  cashPostingUuid?: string
  cashReversalUuid?: string
  /** Direct trades only: why and when the whole trade was cancelled; the document stays for audit. */
  cancelledReason?: string
  cancelledAt?: number
  id?: number
  date: number
  supplierId: number
  supplierName: string
  lines: PurchaseLine[]
  directTrade?: DirectTradeMeta
  directLines?: DirectLine[]
  total: number
  paid: number
  /** false = جنس هنوز نرسیده (در راه)؛ undefined/true = تحویل گدام شده */
  received?: boolean
  /** تاریخ رسیدن به گدام — قیمت تمام‌شده در همین لحظه در میانگین می‌نشیند */
  receivedAt?: number
  /** پرداخت از طریق صراف (حواله) */
  sarrafId?: number
  sarrafName?: string
  sarrafAmount?: number
  /** مصارف رسیدن جنس (کرایه/حمالی/کمیشن صراف) — در قیمت تمام‌شدهٔ هر جوړه می‌نشیند */
  landingCost?: number
  landingVia?: 'cash' | 'sarraf' | 'later'
  landingSarrafId?: number
  landingSarrafName?: string
  landingPaid?: boolean
  /** بخشی از مصارف رسیدن که هنوز پرداخت نشده (حالت «بعداً») */
  landingUnpaid?: number
  /**
   * بخشی از مصارف رسیدن که از طریق صراف پرداخت شده — جمع می‌شود.
   * `landingCost` مجموع همهٔ دفعات است و `landingVia` فقط آخرین دفعه را نگه می‌دارد،
   * پس اگر یک خرید هم نقد و هم از صراف مصارف بگیرد، از روی آن دو نمی‌توان
   * فهمید چقدرش قرضِ صراف است. این عدد همان را جدا نگه می‌دارد.
   */
  landingSarrafAmount?: number
  /** تاریخچهٔ اصلاح‌های مصارف رسیدن — برای رد حساب؛ اثر مالی در landingCost و حرکت صندوق/صراف است. */
  landingCorrections?: Array<{ date: number; delta: number; bucket: 'cash' | 'sarraf' | 'later'; reason: string }>
}

/**
 * قرض ما به صراف بابت مصارف رسیدنِ یک خرید.
 * هر سه جا (ops، sync، integrity) باید از همین یک تابع بخوانند تا فرق نکنند.
 * خریدهای قدیمی این عدد را ندارند؛ برای آن‌ها همان قاعدهٔ قبلی به کار می‌رود.
 */
export function landingSarrafOwed(p: Purchase): number {
  return p.landingSarrafAmount ?? (p.landingVia === 'sarraf' ? (p.landingCost ?? 0) : 0)
}

/**
 * مصارف رسیدنِ هنوز پرداخت‌نشدهٔ یک خرید — قرضِ ما بابت کرایه و حمالی.
 * چون این مبلغ در قیمت تمام‌شدهٔ جنس نشسته (ارزش گدام آن را دارد)،
 * هر جا «دارایی خالص» حساب می‌شود باید کم شود، وگرنه دو بار شمرده می‌شود.
 */
export function landingUnpaidOf(p: Purchase): number {
  return p.landingUnpaid ?? (p.landingPaid === false ? (p.landingCost ?? 0) : 0)
}

export interface Payment extends Synced {
  // One non-cash receipt is also the expense source. No inventory or cash entry.
  consumption?: { type: 'business' | 'home'; item: string; partnerName?: string }
  /** Non-cash setoff against a rent contract. Local IDs are resolved from UUIDs on sync. */
  rentOffset?: { contractUuid: string; contractName: string; sourceUuid: string }
  contractSupplierId?: number
  cashPostingUuid?: string
  cashReversalUuid?: string
  /** تاریخ شروع سهم؛ date تاریخ ثبت تبدیل قرض به سرمایه است. */
  capitalConversion?: { profitShareStart: number }
  goodsReceipt?: CustomerGoodsReceiptMeta
  /** Freight receipt: amount = −unpaid customer share; stable sale link, no local IDs. */
  shipping?: { saleUuid: string; total: number; customerShare: number; received: number }
  cancelledReason?: string
  cancelledAt?: number
  id?: number
  date: number
  directPayment?: DirectPaymentRef
  partyType: 'customer' | 'supplier'
  partyId: number
  partyName: string
  amount: number
  note?: string
  /** سرچشمهٔ پول: صندوق، صراف، قرض‌دهنده، یا قرض قبلیِ بدون حرکت صندوق */
  via?: 'cash' | 'sarraf' | 'lender' | 'opening' | 'goods' | 'rent'
  sarrafId?: number
  sarrafName?: string
  /** سهم همین پرداخت که صراف داده است؛ باقی مبلغ از صندوق پرداخت شده. اسناد قدیمیِ صراف بدون این فیلد کاملاً صرافی‌اند. */
  sarrafAmount?: number
  /** وقتی قرض‌دهنده مستقیماً فروشنده را پرداخت کرده است */
  lenderId?: number
  lenderName?: string
  /** معنای دقیق پول/کفشی که به خود قرض‌دهنده داده شده است. */
  lenderAction?: LenderAction
  /** این رفت‌وآمد پیش از استفاده از اپ رخ داده و فقط حساب افتتاحیه را می‌سازد. */
  lenderOpening?: boolean
  /** پرداخت بعدیِ قرض یک مصرف، با پول یا کفش. */
  expenseCreditorSettlement?: 'cash' | 'goods' | 'opening'
  /** در پرداخت قبلی بدون تاریخ، date فقط زمان ثبت سند است. */
  openingDateUnknown?: boolean
  openingGoods?: boolean
  settlementExcessMode?: 'cash' | 'credit'
  /** جزئیات کفشِ سند قبلی؛ چون نباید فروش یا حرکت گدام امروز ساخته شود. */
  goodsLines?: HistoricalGoodsLine[]
  /** پیوند پایدار میان سند کفش (Sale) و سند حساب (Payment)، حتی میان دو موبایل. */
  groupUuid?: string
  /** اثر دقیق همین سند بر صندوق هنگام ثبت؛ برای حذف امن و بدون حدس */
  cashDelta?: number
  /** جای پولِ پرداخت یا دریافت نقدی. */
  box?: string
  /** صفحهٔ دفترِ فزیکی که این سند در آن نوشته شد — مثل Sale.bookPage */
  bookPage?: string
  /** سند تازه‌ای که این پرداخت اشتباه را جایگزین کرده؛ خود سند برای رد حساب نگه داشته می‌شود. */
  correctedByUuid?: string
  /** شناسهٔ سند اشتباه قبلی که این پرداخت جای آن را گرفته است. */
  correctionOfUuid?: string
  /** دلیل قابل‌فهم اصلاح برای دفتر حساب و دستگاه دوم. */
  correctionReason?: string
  correctedAt?: number
  /** خلاصهٔ سند قبلی؛ بدون شناسه‌های محلی تا در همهٔ دستگاه‌ها قابل‌خواندن بماند. */
  correctionPrevious?: {
    date: number
    amount: number
    via?: Payment['via']
    cashDelta: number
    shipping?: Payment['shipping']
    sarrafName?: string
    sarrafAmount?: number
    lenderName?: string
    note?: string
    box?: string
  }
}

export interface ExpenseCategory extends Synced {
  id?: number
  name: string
  isDefault?: boolean
  /** این کتگوری در هر روز باز دکان باید بررسی شود. */
  dailyEnabled?: boolean
  /** عقب‌مانده‌ها فقط از روز فعال‌شدن این کتگوری ساخته می‌شوند. */
  dailyFrom?: number
  /** پیشنهاد قابل تغییر برای فورم هر روز. */
  dailyDefaultAmount?: number
  dailyDefaultPaymentMode?: 'cash' | 'credit' | 'mixed'
}

export type ExpenseType = 'business' | 'home' | 'personal' | 'withdrawal'

export interface ContractTransfer {
  contractUuid: string
  contractName: string
  at: number
  method: 'cash' | 'goods'
  groupUuid?: string
  beforeOpening?: boolean
}

export interface Expense extends Synced {
  // The original cash posting or creditor and goods sale stay intact.
  contractSupplierId?: number
  contractTransfer?: ContractTransfer
  reversedTransfers?: (ContractTransfer & { reversedAt: number })[]
  /** Calendar entries have an accounting day, but no reliable transaction time. */
  dateOnly?: boolean
  cashPostingUuid?: string
  cashReversalUuid?: string
  /** Managed together with the freight payment, never as an independent expense. */
  shippingPaymentUuid?: string
  id?: number
  date: number
  categoryId?: number
  categoryName: string
  amount: number
  /** بخشی که همان لحظه از صندوق پرداخت شده؛ سندهای قدیمی یعنی تمام مبلغ. */
  cashPaid?: number
  /** بخشی که به قرض طلبکار مصرف ثبت شده است. */
  creditAmount?: number
  creditorId?: number
  creditorName?: string
  /** کل مبلغ مصرف خانه/شخصی که از سهم مالک یا شریک حساب می‌شود. وجود این فیلد سندهای نو را از سندهای قدیمی جدا می‌کند. */
  drawAmount?: number
  /** مالک یا شریکی که کل مصرف خانه/شخصی از سهم او کم می‌شود. */
  partnerName?: string
  /** جای پول بخش نقدی. */
  box?: string
  note?: string
  type: ExpenseType
  /** سند وضعیت روز بسته؛ مصرف و حرکت صندوق نیست. */
  shopClosed?: boolean
  /** سند تازه‌ای که این مصرف اشتباه را جایگزین کرده؛ خود سند برای رد حساب نگه داشته می‌شود. */
  correctedByUuid?: string
  /** شناسهٔ سند اشتباه قبلی که این مصرف جای آن را گرفته است. */
  correctionOfUuid?: string
  /** دلیل قابل‌فهم اصلاح برای دفتر و دستگاه دوم. */
  correctionReason?: string
  correctedAt?: number
  /** خلاصهٔ سند قبلی؛ بدون شناسه‌های محلی تا در همهٔ دستگاه‌ها قابل‌خواندن بماند. */
  correctionPrevious?: {
    date: number
    amount: number
    cashPaid?: number
    creditAmount?: number
    creditorName?: string
    drawAmount?: number
    partnerName?: string
    note?: string
    box?: string
  }
}

export type CashMovementType =
  | 'sale'
  | 'purchase'
  | 'expense'
  | 'homeExpense'
  | 'personalExpense'
  | 'withdrawal'
  | 'customerPayment'
  | 'supplierPayment'
  | 'refund'
  | 'openingSet'
  | 'capitalIn'
  | 'landing'
  | 'loanIn'
  | 'loanRepay'
  | 'lenderCashLoan'
  | 'expenseCreditorReceipt'
  | 'transfer'

export interface CashMovement extends Synced {
  goodsReceiptChild?: CustomerGoodsReceiptChild
  /** Stable direct-payment link; refId alone is device-local. */
  directPaymentUuid?: string
  /** Explicit reversal of a corrected/cancelled direct payment's cash; the original row stays. */
  directPaymentReversalOfUuid?: string
  /** Stable freight link; refId alone is device-local and not sufficient. */
  shippingPaymentUuid?: string
  shippingRole?: 'paid' | 'received' | 'reversal'
  id?: number
  date: number
  type: CashMovementType
  refId?: number
  /** مثبت = ورود به صندوق، منفی = خروج */
  amount: number
  /** جای پول: دکان، خانه، صراف… — خالی یعنی «دکان» */
  box?: string
  note?: string
  /** برای سرمایه‌گذاری و برداشت شریک */
  partnerName?: string
  /** سهم شریک از روی سند مصرف حساب شده؛ این حرکت فقط صندوق را تغییر می‌دهد و در برداشت دوباره جمع نمی‌شود. */
  drawAccountedByExpense?: boolean
  /** پیوند دو نیمهٔ یک انتقال بین جاها */
  transferUuid?: string
  /** وقتی سند ابطال شده باشد: دلیل و وقتش — سند برای رد حساب می‌ماند */
  cancelledReason?: string
  cancelledAt?: number
}

export interface Reconciliation extends Synced {
  cashPostingUuid?: string
  countEvidence?: CountEvidence
  box?: string
  id?: number
  date: number
  expected: number
  counted: number
  difference: number
  note?: string
}

export type AdjustReason = 'damaged' | 'lost' | 'correction' | 'returnDamaged' | 'purchaseReceived'

export interface Adjustment extends Synced {
  countEvidence?: CountEvidence
  goodsReceiptChild?: CustomerGoodsReceiptChild
  id?: number
  /** سند خرید مربوط، برای رسیدنِ خرید در راه و اصلاح/ابطال امن آن */
  refId?: number
  date: number
  variantId: number
  productName: string
  size: string
  color: string
  qtyChange: number
  reason: AdjustReason
  note?: string
  /**
   * قیمت تمام‌شدهٔ جنسی که با این سند وارد گدام می‌شود.
   * فقط وقتی لازم است که موجودی از جای دیگری بیاید (مثلاً یکجا کردن دو جنس)،
   * تا بازسازیِ قیمت از روی اسناد همان میانگین را بسازد که خودِ عملیات ساخت.
   */
  unitCost?: number
}

export interface ReturnLine {
  variantId: number
  productName: string
  size: string
  color: string
  qty: number
  unitPrice: number
  restock: boolean
  /** قیمت خرید همان وقت — برای کم‌کردن مفاد مرجوعی */
  unitCost?: number
}

export interface ReturnDoc extends Synced {
  refundPostingUuid?: string
  /** Cancelling one accepted return must not reactivate another device's held claim. */
  heldClaimUuids?: string[]
  refundReversal?: { uuid: string; date: number }
  saleClaim?: boolean
  exchangeClaim?: boolean
  conflictReason?: string
  id?: number
  date: number
  kind: 'customer' | 'supplier'
  partyId?: number
  partyName: string
  refId?: number
  lines: ReturnLine[]
  reason: string
  settlement: 'cashRefund' | 'reduceDebt' | 'none'
  amount: number
  /**
   * بخشی از قیمت جوړه‌ها که پس داده نشد: amount = قیمت جوړه‌ها − discount.
   * بیشترش سهم همین جوړه‌ها از تخفیف فروش اصلی است (مشتری آن را نداده بود).
   * از مفاد مرجوعی کم می‌شود تا مفاد با پولِ واقعاً برگشته یکی بماند.
   */
  discount?: number
  /** سهم تخفیف فاکتور، جدا از مبلغ اضافی که دکان نگه داشت */
  invoiceDiscount?: number
  /** نوع فروشِ اصلی — تا مرجوعی از مفاد عمده یا پرچون کم شود */
  saleType?: 'retail' | 'wholesale'
  /** وقتی برگشت ابطال شده باشد: دلیل و وقتش — سند برای رد حساب می‌ماند */
  cancelledReason?: string
  cancelledAt?: number
}

/** جنس کاندید برای خرید آینده — با منبع (تلگرام/واتساپ) و مشخصات فروشگاه */
/** نشانی عکس یک بوت (embedding) — فقط در همین گوشی، برای «جستجو با عکس» */
export interface PhotoIndexRow {
  productId: number
  photoHash: string
  vector: Float32Array
}

export interface Candidate {
  id?: number
  name: string
  source?: 'telegram' | 'whatsapp' | 'market' | 'other'
  shopName?: string
  /** آدرس یا لینک کانال/چت */
  address?: string
  phone?: string
  price?: number
  note?: string
  photo?: string
  createdAt: number
}

export interface Setting {
  key: string
  value: unknown
}

/** جدول‌هایی که بین دستگاه‌ها همگام می‌شوند */
export const SYNC_TABLES = [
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
  'returns'
] as const

export type SyncTable = (typeof SYNC_TABLES)[number]

export interface OutboxRow {
  id?: number
  table: SyncTable
  uuid: string
  createdAt: number
}

export interface SyncStateRow {
  key: string
  value: unknown
}

export function newUuid(): string {
  if (crypto.randomUUID) return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

export const db = new Dexie('shoeErp') as Dexie & {
  products: EntityTable<Product, 'id'>
  variants: EntityTable<Variant, 'id'>
  customers: EntityTable<Customer, 'id'>
  suppliers: EntityTable<Supplier, 'id'>
  sales: EntityTable<Sale, 'id'>
  purchases: EntityTable<Purchase, 'id'>
  payments: EntityTable<Payment, 'id'>
  expenseCategories: EntityTable<ExpenseCategory, 'id'>
  expenses: EntityTable<Expense, 'id'>
  cashMovements: EntityTable<CashMovement, 'id'>
  reconciliations: EntityTable<Reconciliation, 'id'>
  adjustments: EntityTable<Adjustment, 'id'>
  returns: EntityTable<ReturnDoc, 'id'>
  candidates: EntityTable<Candidate, 'id'>
  photoIndex: EntityTable<PhotoIndexRow, 'productId'>
  settings: Dexie.Table<Setting, string>
  outbox: EntityTable<OutboxRow, 'id'>
  recoveryCopies: EntityTable<{ id?: number; shopId: string; savedAt: number; json: string }, 'id'>
  syncState: Dexie.Table<SyncStateRow, string>
}

db.version(1).stores({
  products: '++id, name, createdAt',
  variants: '++id, productId, size',
  customers: '++id, name',
  suppliers: '++id, name',
  sales: '++id, date, customerId',
  purchases: '++id, date, supplierId',
  payments: '++id, date, [partyType+partyId]'
})

export const DEFAULT_EXPENSE_CATEGORIES = [
  'کرایه',
  'برق',
  'انترنت',
  'ترانسپورت',
  'چای و خوراکه',
  'خریطه و بسته‌بندی',
  'ترمیم',
  'متفرقه'
]

db.version(2)
  .stores({
    products: '++id, name, createdAt',
    variants: '++id, productId, size',
    customers: '++id, name',
    suppliers: '++id, name',
    sales: '++id, date, customerId',
    purchases: '++id, date, supplierId',
    payments: '++id, date, [partyType+partyId]',
    expenseCategories: '++id, name',
    expenses: '++id, date, categoryId, type',
    cashMovements: '++id, date, type',
    reconciliations: '++id, date',
    adjustments: '++id, date, variantId',
    returns: '++id, date, kind',
    settings: 'key'
  })
  .upgrade(async (tx) => {
    for (const name of DEFAULT_EXPENSE_CATEGORIES) {
      await tx.table('expenseCategories').add({ name, isDefault: true })
    }
    const variants = await tx.table('variants').toArray()
    for (const v of variants) {
      if (!v.sku) await tx.table('variants').update(v.id, { sku: makeSku(v.id, v.size) })
    }
  })

db.version(3)
  .stores({
    products: '++id, name, createdAt, uuid, localUpdatedAt',
    variants: '++id, productId, size, uuid, localUpdatedAt',
    customers: '++id, name, uuid, localUpdatedAt',
    suppliers: '++id, name, uuid, localUpdatedAt',
    sales: '++id, date, customerId, uuid, localUpdatedAt',
    purchases: '++id, date, supplierId, uuid, localUpdatedAt',
    payments: '++id, date, [partyType+partyId], uuid, localUpdatedAt',
    expenseCategories: '++id, name, uuid, localUpdatedAt',
    expenses: '++id, date, categoryId, type, uuid, localUpdatedAt',
    cashMovements: '++id, date, type, uuid, localUpdatedAt',
    reconciliations: '++id, date, uuid, localUpdatedAt',
    adjustments: '++id, date, variantId, uuid, localUpdatedAt',
    returns: '++id, date, kind, uuid, localUpdatedAt',
    settings: 'key',
    outbox: '++id, table, createdAt',
    syncState: 'key'
  })
  .upgrade(async (tx) => {
    for (const t of SYNC_TABLES) {
      const rows = await tx.table(t).toArray()
      for (const r of rows) {
        if (!r.uuid) await tx.table(t).update(r.id, { uuid: newUuid(), localUpdatedAt: Date.now() })
      }
    }
  })

/**
 * نسخهٔ ۴: سند «موجودی/بیلانس اولیه» برای دادهٔ موجود.
 * در همگام‌سازی، موجودی گدام و قرض‌ها فقط از روی اسناد بازسازی می‌شوند؛
 * پس باید تفاوت وضعیت فعلی با مجموع اثر اسناد به شکل سند پایه ثبت شود.
 */
db.version(4).upgrade(async (tx) => {
  const sales = (await tx.table('sales').toArray()).filter((s) => !s.deleted)
  const purchases = await tx.table('purchases').toArray()
  const adjustments = await tx.table('adjustments').toArray()
  const returns = await tx.table('returns').toArray()
  const payments = await tx.table('payments').toArray()

  const stockEffect = new Map<number, number>()
  const addFx = (id: number | undefined, d: number) => {
    if (typeof id === 'number') stockEffect.set(id, (stockEffect.get(id) ?? 0) + d)
  }
  sales.forEach((s) => s.lines.forEach((l: { variantId: number; qty: number }) => addFx(l.variantId, -l.qty)))
  purchases.forEach((p) => p.lines.forEach((l: { variantId: number; qty: number }) => addFx(l.variantId, l.qty)))
  adjustments.forEach((a) => addFx(a.variantId, a.qtyChange))
  returns.forEach((r) =>
    r.lines.forEach((l: { variantId: number; qty: number; restock: boolean }) =>
      addFx(l.variantId, r.kind === 'customer' ? (l.restock ? l.qty : 0) : -l.qty)
    )
  )

  const variants = await tx.table('variants').toArray()
  for (const v of variants) {
    const baseline = (v.stockQty ?? 0) - (stockEffect.get(v.id) ?? 0)
    if (baseline !== 0) {
      await tx.table('adjustments').add({
        date: 1,
        variantId: v.id,
        productName: '',
        size: v.size,
        color: v.color,
        qtyChange: baseline,
        reason: 'correction',
        note: 'موجودی اولیه'
      })
    }
  }

  const balEffect = new Map<string, number>()
  const addBal = (t: string, id: number | undefined, d: number) => {
    if (typeof id === 'number') balEffect.set(`${t}:${id}`, (balEffect.get(`${t}:${id}`) ?? 0) + d)
  }
  sales.forEach((s) => {
    const rem = saleCreditAmount(s)
    if (rem > 0) addBal('customer', s.customerId, rem)
  })
  purchases.forEach((p) => {
    const rem = p.total - p.paid
    if (rem > 0) addBal('supplier', p.supplierId, rem)
  })
  payments.forEach((p) => addBal(p.partyType, p.partyId, -p.amount))
  returns.forEach((r) => {
    if (r.settlement === 'reduceDebt') addBal(r.kind === 'customer' ? 'customer' : 'supplier', r.partyId, -r.amount)
  })

  for (const t of ['customers', 'suppliers'] as const) {
    const rows = await tx.table(t).toArray()
    const kind = t === 'customers' ? 'customer' : 'supplier'
    for (const r of rows) {
      const baseline = (r.balance ?? 0) - (balEffect.get(`${kind}:${r.id}`) ?? 0)
      if (baseline !== 0) {
        await tx.table('payments').add({
          date: 1,
          partyType: kind,
          partyId: r.id,
          partyName: r.name,
          amount: -baseline,
          note: 'بیلانس اولیه'
        })
      }
    }
  }
})

// نسخهٔ ۵: جدول کاندیدهای خرید (محلی — همگام نمی‌شود)
db.version(5).stores({
  candidates: '++id, name, createdAt'
})

/** نسخهٔ ۶: تاریخ آخرین خرید هر سایز از روی خریدهای گذشته پر می‌شود */
db.version(6).upgrade(async (tx) => {
  const purchases = await tx.table('purchases').toArray()
  const last = new Map<number, number>()
  for (const p of purchases) {
    if (p.deleted || p.received === false) continue
    for (const l of p.lines ?? []) {
      if (!last.has(l.variantId) || p.date > last.get(l.variantId)!) last.set(l.variantId, p.date)
    }
  }
  for (const [variantId, date] of last) {
    await tx.table('variants').update(variantId, { lastPurchaseAt: date })
  }
})

/**
 * نسخهٔ ۷: نشانی عکس هر بوت برای «جستجو با عکس» در میز فروش. فقط در همین گوشی — نه همگام می‌شود
 * نه در بکاپ می‌رود؛ هر وقت لازم باشد دوباره از روی عکس ساخته می‌شود (photoHash عوض شود، دوباره).
 */
db.version(7).stores({
  photoIndex: 'productId'
})

// Indexed outbox flag is independent of the device clock. Old rows without
// the flag keep their previous cursor semantics until next edited.
db.version(8).stores({
  products: '++id, name, createdAt, uuid, localUpdatedAt, uploadDirty',
  variants: '++id, productId, size, uuid, localUpdatedAt, uploadDirty, stockQty',
  customers: '++id, name, uuid, localUpdatedAt, uploadDirty',
  suppliers: '++id, name, uuid, localUpdatedAt, uploadDirty',
  sales: '++id, date, customerId, uuid, localUpdatedAt, uploadDirty',
  purchases: '++id, date, supplierId, uuid, localUpdatedAt, uploadDirty',
  payments: '++id, date, [partyType+partyId], uuid, localUpdatedAt, uploadDirty',
  expenseCategories: '++id, name, uuid, localUpdatedAt, uploadDirty',
  expenses: '++id, date, categoryId, type, uuid, localUpdatedAt, uploadDirty',
  cashMovements: '++id, date, type, uuid, localUpdatedAt, uploadDirty',
  reconciliations: '++id, date, uuid, localUpdatedAt, uploadDirty',
  adjustments: '++id, date, variantId, uuid, localUpdatedAt, uploadDirty',
  returns: '++id, date, kind, uuid, localUpdatedAt, uploadDirty, conflictReason',
  recoveryCopies: '++id, shopId'
})

db.on('populate', async (tx) => {
  for (const name of DEFAULT_EXPENSE_CATEGORIES) {
    await tx.table('expenseCategories').add({ name, isDefault: true })
  }
  // Only the original, untouched installation defaults may be replaced on first sync.
  const seeds = await tx.table<ExpenseCategory>('expenseCategories').toArray()
  await tx.table('syncState').put({
    key: 'initialExpenseCategories',
    value: seeds.map(({ id, uuid, localUpdatedAt }) => ({ id, uuid, localUpdatedAt }))
  })
})

export function makeSku(id: number, size: string): string {
  const code = 'B' + String(id).padStart(4, '0')
  return size ? code + '-' + size.replace(/\s/g, '') : code
}

/**
 * تراکنش‌هایی که نسخهٔ رسیده از سرور را می‌نویسند؛ ردیف‌هایشان دوباره به صف ارسال نمی‌روند.
 * مُهر به خود تراکنش بسته است، نه به یک پرچم سراسری: پرچم سراسری در تمام مدت دریافت روشن می‌ماند و
 * هر سندی که کاربر در همان لحظه در این موبایل ثبت می‌کرد هم «از سرور» شمرده می‌شد و هرگز فرستاده نمی‌شد
 * (موجودی اولیهٔ Go pu بهاری در یک موبایل ۸۳ بود و در موبایل دیگر ۳-).
 */
const remoteTransactions = new WeakSet<Transaction>()

export function writeAsRemote<T>(tables: string[], scope: () => Promise<T>): Promise<T> {
  // async لازم است: Dexie فقط برای تابع async ناحیهٔ تراکنش را در طول await ها نگه می‌دارد
  return db.transaction('rw', tables, async (tx) => {
    remoteTransactions.add(tx)
    return await scope()
  })
}

function fromRemote(tx: Transaction | undefined): boolean {
  for (let t = tx; t; t = t.parent) if (remoteTransactions.has(t)) return true
  return false
}

/** حالت «فقط مشاهده» (شریک): هیچ تغییری در ارقام ثبت نمی‌شود. actor = نام کاربر واردشده برای تاریخچهٔ سند. */
export const accessFlags = { readOnly: false, isStaff: false, actor: '' }

// «چه کسی ثبت کرد» فقط روی اسناد عادی نوشته می‌شود. اسناد معاملهٔ مستقیم و جنس دریافت‌شده
// محتوای دقیق خود را با نسخهٔ مورد انتظار مقایسه می‌کنند؛ فیلد اضافه آن مقایسه را می‌شکند.
const AUTHORED_TABLES = new Set(['sales', 'expenses', 'payments', 'returns'])
function authored(table: string, obj: object): boolean {
  return AUTHORED_TABLES.has(table) && !Object.keys(obj).some((k) => /direct|goodsReceipt/i.test(k))
}

function guardReadOnly(remote: boolean) {
  // تغییرات دریافتی از سرور (همگام‌سازی) باید ثبت شوند؛ فقط تغییرات محلی کاربر بسته می‌شوند
  if (accessFlags.readOnly && !remote) {
    throw new Error('حالت فقط مشاهده: شما اجازهٔ تغییر ندارید.')
  }
}

const DERIVED_FIELDS = new Set(['stockQty', 'balance', 'purchasePrice'])

for (const t of SYNC_TABLES) {
  db.table(t).hook('creating', (_pk, obj: Record<string, unknown>, tx) => {
    const remote = fromRemote(tx)
    guardReadOnly(remote)
    if (!obj.uuid) obj.uuid = newUuid()
    obj.uploadDirty = remote ? 0 : 1
    obj.localUpdatedAt = remote ? 0 : Date.now()
    if (!remote && accessFlags.actor && obj.by === undefined && authored(t, obj)) obj.by = accessFlags.actor
  })
  db.table(t).hook('updating', (mods, _pk, obj: Record<string, unknown>, tx) => {
    const remote = fromRemote(tx)
    guardReadOnly(remote)
    // اثر یک سند رسیده فقط عدد مشتق را می‌نویسد (موجودی، قرض، قیمت تمام‌شده) — مُهر «هنوز فرستاده نشده» ردیف
    // را پاک نمی‌کند؛ ورنه قیمتی که همان لحظه در این موبایل نوشته شد هرگز فرستاده نمی‌شد
    const fields = Object.keys(mods as object)
    if (remote && fields.every(k => DERIVED_FIELDS.has(k))) return undefined
    // Posting a document must never queue a stale catalog or customer profile.
    if (!remote && ((t === 'variants' && fields.every(k => k === 'stockQty')) ||
        ((t === 'customers' || t === 'suppliers') && obj.kind !== 'partner' && fields.every(k => k === 'balance')))) return undefined
    // Dexie can include cloned arrays in the diff for a metadata-only modify.
    // An acknowledgement must keep the original timestamp for backup reminders.
    if (remote && (mods as { uploadDirty?: number }).uploadDirty === 0) return undefined
    if (remote) return { ...(mods as object), localUpdatedAt: 0, uploadDirty: 0 }
    const deleting = (mods as Record<string, unknown>).deleted === true && !obj.deleted && accessFlags.actor && authored(t, obj)
    // Two edits within a millisecond must not share an upload acknowledgement.
    const localUpdatedAt = Math.max(Date.now(), Number(obj.localUpdatedAt ?? 0) + 1)
    return { ...(mods as object), uploadDirty: 1, localUpdatedAt, ...(deleting ? { deletedBy: accessFlags.actor, deletedAt: Date.now() } : {}) }
  })
}
