/**
 * آزمایش خودکار حساب‌های اپ — «سال شبیه‌سازی‌شدهٔ دکان» و ۱۳ سناریوی دیگر.
 *
 * هر سناریو با دیتابیس خالی شروع می‌شود، عملیات واقعی اپ را اجرا می‌کند،
 * و اعداد را با ارقامی که دستی حساب شده مقایسه می‌کند.
 *
 * این فایل جزو اپ نیست — فقط با `npm test` اجرا می‌شود و در نسخهٔ نصبی نمی‌آید.
 */
import { db, accessFlags, writeAsRemote, saleCashPaid, saleCreditAmount, type Payment, type Sale, type Purchase, type Expense, type ReturnDoc, type Product, type Variant } from '../src/db'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import LendersView from '../src/pages/purchases/LendersView'
import NewExpenseModal from '../src/pages/expenses/NewExpenseModal'
import AdjustModal from '../src/pages/inventory/AdjustModal'
import ReturnModal from '../src/pages/sales/ReturnModal'
import CustomerDetail from '../src/pages/customers/CustomerDetail'
import LandingCostModal from '../src/pages/purchases/LandingCostModal'
import CashView from '../src/pages/expenses/CashView'
import { RollingNumber } from '../src/components/RollingNumber'
import appCss from '../src/index.css?raw'
import { PurchaseReturnModal } from '../src/pages/purchases/ReturnModals'
import { overReturnedSales } from '../src/lib/returns'
import ExpenseCreditors from '../src/pages/expenses/ExpenseCreditors'
import PartnersCard from '../src/pages/reports/PartnersCard'
import DailyExpenseChecklist from '../src/pages/expenses/DailyExpenseChecklist'
import CategoryManager from '../src/pages/expenses/CategoryManager'
import PurchasePriceCorrectionModal from '../src/pages/purchases/PurchasePriceCorrectionModal'
import PurchaseCancelModal from '../src/pages/purchases/PurchaseCancelModal'
import { CorrectSupplierPaymentModal, PaySupplierModal } from '../src/pages/purchases/SupplierModals'
import {
  addSale,
  addPurchase,
  addLandingCost,
  payLanding,
  landingUnpaidOf,
  receivePurchase,
  correctPurchasePrices,
  correctPurchase,
  cancelPurchase,
  cancelPurchaseImpact,
  addCustomerReturn,
  addSupplierReturn,
  addExchange,
  addExpense,
  recordPriorContractPayment,
  payExpenseCreditorCash,
  payExpenseCreditorGoods,
  payExpenseWithGoods,
  addPayment,
  addOpeningDebt,
  addAdjustment,
  addVariant,
  deleteVariants,
  deleteProduct,
  setOpeningStock,
  setPurchaseCost,
  addCapital,
  addPartnerWithdrawal,
  reconcile,
  cashBalance,
  addLoan,
  repayLoan,
  giveCashToLender,
  giveGoodsToLender,
  addOpeningLenderCash,
  addOpeningLenderGoods,
  updateLender,
  deleteLender,
  convertLoanToCapital,
  transferCash,
  boxBalances,
  deleteSale,
  deleteSaleImpact,
  deletePayment,
  deletePaymentImpact,
  correctSupplierPayment,
  previewSupplierPaymentCorrection,
  correctCustomerPayment,
  previewCustomerPaymentCorrection,
  correctExpense,
  previewExpenseCorrection,
  deleteExpense,
  correctOpeningDebt,
  previewOpeningDebtCorrection,
  correctLandingTotal,
  cancelCustomerReturn,
  cancelReturnImpact,
  correctLenderPayment,
  cancelTransfer,
  cancelTransferImpact,
  cancelSupplierReturn,
  cancelSupplierReturnImpact,
  exportBackup,
  importBackup,
  SHOP_BOX
} from '../src/lib/ops'
import { allocate, afn } from '../src/lib/ops'
import { calculateShipping } from '../src/lib/shipping'
import * as shippingOps from '../src/lib/ops'
import { buildCashLedger, buildCustomerLedger, buildLenderLedger, summarizeLenderAccount, pageTotals } from '../src/lib/ledger'
import { SIDE_LABEL, SIDE_TONE, afterThis, changeWord, headline, netOfCreditor, netOfCustomer, sideOf, standing, totals, withAfter } from '../src/lib/accountWords'
import { fmtMoney, addCalendarDays } from '../src/lib/format'
import { transferExpense, transferableExpenses, undoExpenseTransfer } from '../src/lib/contractTransfers'
import { accrued, balanceToday, createContract, dailyCharges, expensesForPeriod, payableLimit, voidContract } from '../src/lib/fixedExpenses'
import { runIntegrityCheck, fixMismatch, computeCustomerBalances } from '../src/lib/integrity'
import { retailVsWholesale, byModel, byCustomer, byMonth, changePct } from '../src/lib/analytics'
import { bestMatches } from '../src/lib/search'
import { applyDocEffects, applyRemoteRow, encodeRefs, decodeRefs, shouldResetForGeneration } from '../src/lib/sync'
import { dailyFlow } from '../src/lib/cashflow'
import { mergeProducts, findDuplicateGroups, normalizeName } from '../src/lib/merge'
import { soldInPeriod, soldVariantIds } from '../src/lib/sold'
import { netWorth, computeNetWorth } from '../src/lib/networth'
import { explainCash, explainPayables, explainReceivables, explainStock } from '../src/lib/numberSources'
import { daysLeftInMonth, expenseAlert, lossPerPair, productProfits, profitSummary } from '../src/lib/profit'
import { backupNudge, noteBackupDone, readBackupNudge, snoozeBackupNudge } from '../src/lib/backupReminder'
import { fmtClock, fmtDayLabel, parseNum, pageOrder, familyPages, jalaliDateParts, jalaliMonthWindow, startOfDay, startOfMonth, startOfYear } from '../src/lib/format'
import { periodBounds } from '../src/lib/period'
import { keypadPress, quickCashOptions } from '../src/lib/quickCash'
import { overpaidSales } from '../src/lib/overpaid'
import { summarizeCollections } from '../src/lib/customerCollections'
import { ordinaryCustomerCollections } from '../src/lib/directTradeReports'
import { documentHistory, paymentHistory, saleHistory } from '../src/lib/docHistory'
import { firstDayDone, firstDaySteps } from '../src/lib/firstDay'
import { appendTiming, speedSummary, type SaleTiming } from '../src/lib/saleSpeed'
import { saleCustomerCredit, saleSettledByAccount, summarizeSales } from '../src/lib/salesFigures'
import { buildSale, checkoutRefusal, paymentFieldsFor, readPayment } from '../src/lib/checkout'
import { saleDraftTotal } from '../src/lib/saleDrafts'
import { kindFigures, per100, salesBuckets, waterfall } from '../src/lib/reportFigures'
import { ErrorBoundary } from '../src/components/ErrorBoundary'
import { rebuildCosts } from '../src/lib/costing'
import { contractCapitalAdjustment, addPartner, startYear, settleYear, listPartners, totalCapital, remainingCapital, setPartnerCapital, setPartnerShare, previewPartnerShare, setYearStart } from '../src/lib/partnership'
import { shareAt } from '../src/lib/shareSchedule'
import { partnerTradingSummaries, partnershipProfitShares, previewPartnershipProfit } from '../src/lib/partnershipProfit'
import { getServerConfig, isPasswordRecoveryUrl, passwordRecoveryRedirectUrl } from '../src/lib/supa'
import { dailyExpenseItems, dailyReminderItems, setShopClosed } from '../src/lib/dailyExpenses'
import { productReorderInfo } from '../src/lib/reorder'
import { deleteSaleDraft, readSaleDrafts, saleDraftTotal, saveSaleDraft } from '../src/lib/saleDrafts'

// ── ابزار آزمایش ────────────────────────────────────────────────
type Check = { name: string; ok: boolean; got: unknown; want: unknown }
let current: Check[] = []

const eq = (name: string, got: number, want: number) =>
  current.push({ name, ok: Math.abs(got - want) < 0.5, got, want })

const is = (name: string, got: unknown, want: unknown) =>
  current.push({ name, ok: got === want, got, want })

async function throws(name: string, fn: () => Promise<unknown>) {
  try {
    await fn()
    current.push({ name, ok: false, got: 'بدون خطا اجرا شد', want: 'باید خطا می‌داد' })
  } catch {
    current.push({ name, ok: true, got: 'خطا داد', want: 'خطا داد' })
  }
}

// ── ابزار ساختن دیتای نمونه ─────────────────────────────────────
async function fresh() {
  await db.delete()
  await db.open()
}

async function waitUntil(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const until = Date.now() + timeoutMs
  while (Date.now() < until) {
    if (check()) return
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error('رابط کاربری در وقت تعیین‌شده آماده نشد')
}

async function waitUntilAsync(check: () => Promise<boolean>, timeoutMs = 2000): Promise<void> {
  const until = Date.now() + timeoutMs
  while (Date.now() < until) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error('نتیجهٔ ذخیره‌سازی در وقت تعیین‌شده آماده نشد')
}

function fillInput(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function chooseSelect(select: HTMLSelectElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
  setter?.call(select, value)
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

async function makeVariant(over: Partial<Variant> = {}): Promise<number> {
  const productId = (await db.products.add({ name: 'اسپرتکس' })) as number
  return (await db.variants.add({
    productId,
    size: '42',
    color: 'سیاه',
    stockQty: 0,
    purchasePrice: 0,
    retailPrice: 900,
    wholesalePrice: 800,
    lowStock: 2,
    ...over
  })) as number
}

const buy = (supplierId: number, variantId: number, qty: number, unitCost: number, over: Partial<Purchase> = {}): Purchase => ({
  date: Date.now(),
  supplierId,
  supplierName: 'تأمین‌کننده',
  lines: [{ variantId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty, unitCost }],
  total: qty * unitCost,
  paid: qty * unitCost,
  ...over
})

const sell = (variantId: number, qty: number, unitPrice: number, over: Partial<Sale> = {}): Sale => ({
  date: Date.now(),
  lines: [{ variantId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty, unitPrice }],
  total: qty * unitPrice,
  paid: qty * unitPrice,
  ...over
})

/** پر کردن صندوق برای سناریوهایی که خرید نقدی دارند */
const seedCash = (amount: number) =>
  db.cashMovements.add({ date: Date.now(), type: 'capitalIn', amount, note: 'سرمایهٔ آزمایش' })

const stockOf = async (id: number) => (await db.variants.get(id))!.stockQty
const costOf = async (id: number) => (await db.variants.get(id))!.purchasePrice
const newSupplier = (name = 'تأمین‌کننده') => db.suppliers.add({ name, balance: 0 }) as Promise<number>
const newCustomer = (name = 'مشتری') => db.customers.add({ name, type: 'retail', balance: 0 }) as Promise<number>

/** جمع دفتر صندوق — باید دقیقاً با موجودی ذخیره‌شده برابر باشد */
async function cashLedgerEnd(): Promise<number> {
  const movements = await db.cashMovements.filter((m) => !m.deleted).toArray()
  const rows = buildCashLedger(movements, (t) => t)
  return rows.length ? rows[rows.length - 1].balance : 0
}

/** جمع دفتر یک مشتری — باید دقیقاً با قرض ذخیره‌شدهٔ او برابر باشد */
async function customerLedgerEnd(customerId: number): Promise<number> {
  const sales = await db.sales.filter((x) => !x.deleted && x.customerId === customerId).toArray()
  const payments = await db.payments.filter((x) => !x.deleted && x.partyType === 'customer' && x.partyId === customerId).toArray()
  const returns = await db.returns.filter((r) => !r.deleted && r.kind === 'customer' && r.partyId === customerId).toArray()
  const rows = buildCustomerLedger(sales, payments, returns)
  return rows.length ? rows[rows.length - 1].balance : 0
}

/** مفاد از راه سود و زیان — همان فورمول داشبورد و راپور */
async function profitAndLoss(): Promise<number> {
  const sales = await db.sales.filter((s) => !s.deleted).toArray()
  const returns = await db.returns.filter((r) => !r.deleted).toArray()
  const expenses = await db.expenses.filter((e) => !e.deleted).toArray()
  const salesProfit = sales.reduce(
    (sum, s) => sum + s.lines.reduce((a, l) => a + (l.unitPrice - (l.unitCost ?? 0)) * l.qty, 0) - (s.discount ?? 0),
    0
  )
  const retProfit = returns
    .filter((r) => r.kind === 'customer')
    .reduce((s, r) => s + r.lines.reduce((a, l) => a + (l.unitPrice - (l.unitCost ?? 0)) * l.qty, 0) - (r.discount ?? 0), 0)
  const bizExp = expenses.filter((e) => e.type === 'business').reduce((s, e) => s + e.amount, 0)
  return salesProfit - retProfit - bizExp
}

/** دارایی و مفاد سال — همان فورمول کارت «شرکا و سرمایه» در راپورها */
async function settlement() {
  const variants = await db.variants.filter((v) => !v.deleted).toArray()
  const movements = await db.cashMovements.filter((m) => !m.deleted).toArray()
  const customers = await db.customers.filter((c) => !c.deleted).toArray()
  const suppliers = await db.suppliers.filter((x) => !x.deleted).toArray()
  const purchases = await db.purchases.filter((p) => !p.deleted).toArray()

  // همان تابعی که خود اپ صدا می‌زند — نه یک کپیِ دستی، وگرنه اختلافشان دیده نمی‌شود
  const n = computeNetWorth({ variants, movements, customers, suppliers, purchases })
  const assets = n.assets

  const DRAW = ['withdrawal', 'homeExpense', 'personalExpense']
  const draws = movements.filter((m) => DRAW.includes(m.type))
  const wSum = draws.reduce((s, m) => s - m.amount, 0)
  const capSum = suppliers.filter((x) => x.kind === 'partner').reduce((s, p) => s + (p.capital ?? 0), 0)

  return { stockValue: n.stock, cash: n.cash, receivables: n.receivables, assets, wSum, capSum, yearProfit: assets + wSum - capSum }
}

// ── سناریوها ────────────────────────────────────────────────────
const SCENARIOS: { name: string; run: () => Promise<void> }[] = [
  {
    name: 'یادآوری بکاپ — فقط وقتی چیزی برای محافظت هست و بکاپ کهنه است',
    run: async () => {
      const DAY = 86400000
      const now = 1_800_000_000_000
      const rule = (over: Partial<Parameters<typeof backupNudge>[0]>) => backupNudge({ lastBackupAt: 0, snoozedUntil: 0, now, changes: 3, ...over })
      is('هرگز بکاپ نگرفته و سند دارد: یادآوری «هرگز»', rule({})?.kind, 'never')
      is('دکان تازه بدون سند: مزاحم نمی‌شود', rule({ changes: 0 }), null)
      is('سه روز پیش بکاپ گرفته: هنوز زود است', rule({ lastBackupAt: now - 3 * DAY }), null)
      is('شش روز و بیست‌ودو ساعت: هنوز زود است', rule({ lastBackupAt: now - 7 * DAY + 3600000 }), null)
      const stale = rule({ lastBackupAt: now - 9 * DAY - 5000 })
      eq('نه روز پیش: نه روز', stale?.days ?? -1, 9)
      is('نوع کهنه', stale?.kind, 'stale')
      eq('تعداد سندها همان است', stale?.changes ?? -1, 3)
      is('بکاپ کهنه ولی سند تازه‌ای نیست: چیزی برای محافظت نیست', rule({ lastBackupAt: now - 30 * DAY, changes: 0 }), null)
      is('«بعداً» تا فردا خاموشش می‌کند', rule({ snoozedUntil: now + 1000 }), null)
      is('پایان «بعداً»: دوباره می‌آید', rule({ snoozedUntil: now - 1000 })?.kind, 'never')

      // با دیتابیس واقعی: سند ثبت شود، یادآوری بیاید؛ بکاپ ثبت شود، برود؛ ۸ روز بگذرد و سند تازه بیاید، برگردد
      is('دیتابیس خالی: یادآوری نیست', await readBackupNudge(), null)
      const cust = await newCustomer('احمد')
      await addOpeningDebt('customer', cust, 'احمد', 1000, 'قرض قبلی')
      const vId = await makeVariant({ purchasePrice: 100 })
      await setOpeningStock(vId, 5)
      await addSale(sell(vId, 1, 300, { customerId: cust, customerName: 'احمد', paid: 100 }))
      const first = await readBackupNudge()
      is('سند هست، بکاپ نیست: «هرگز»', first?.kind, 'never')
      const wroteAt = Date.now()
      await noteBackupDone(wroteAt)
      is('بعد از بکاپ: یادآوری نیست', await readBackupNudge(), null)
      // هشت روز بعد، با همان سندها که قبل از بکاپ بودند: چیزی تازه نیست
      is('هشت روز بعد ولی سند تازه‌ای نیست', await readBackupNudge(wroteAt + 8 * DAY), null)
      await noteBackupDone(wroteAt - 8 * DAY) // مثل این‌که بکاپ هشت روز پیش بوده و فروش بعدش ثبت شده
      const later = await readBackupNudge(wroteAt)
      is('سند بعد از بکاپِ هشت‌روزه: کهنه', later?.kind, 'stale')
      eq('هشت روز', later?.days ?? -1, 8)
      await snoozeBackupNudge(wroteAt)
      is('بعداً: امروز نه', await readBackupNudge(wroteAt), null)
      is('بعداً: دو روز بعد دوباره', (await readBackupNudge(wroteAt + 2 * DAY))?.kind, 'stale')

      // «کی بکاپ گرفتم» مال همین موبایل است: در فایل بکاپ نمی‌رود، تا بکاپ قدیمی آن را به عقب نبرد
      const backup = JSON.parse(await exportBackup()) as { data: { settings: { key: string }[] } }
      const keys = backup.data.settings.map((r) => r.key)
      is('lastBackupAt در فایل بکاپ نیست', keys.includes('lastBackupAt'), false)
      is('backupSnoozeUntil در فایل بکاپ نیست', keys.includes('backupSnoozeUntil'), false)
    }
  },
  {
    name: 'خانهٔ نو — ساعت و روزِ هفته درست خوانده می‌شود',
    run: async () => {
      const t = new Date(2026, 8, 29, 14, 5).getTime() // ۷ میزان ۱۴۰۵
      is('ساعت ۲۴ ساعته با صفر پیش‌رو', fmtClock(t), '۱۴:۰۵')
      is('صبح زود', fmtClock(new Date(2026, 8, 29, 7, 30).getTime()), '۰۷:۳۰')
      is('روز هفته و تاریخ هجری', fmtDayLabel(t), 'سه‌شنبه ۷ میزان ۱۴۰۵')
    }
  },
  {
    name: 'بازبینی کامل — عدد غلتان در صفحهٔ راست‌به‌چپ برعکس دیده نمی‌شود',
    run: async () => {
      // صفحهٔ خانه ۱۳٬۷۶۰ را «۰۶۷,۳۱» نشان می‌داد: هر رقم جعبهٔ جدا بود و راست‌به‌چپ چیده می‌شد
      // همان قاعده‌های CSS اپ برای عدد غلتان — بدون آن‌ها آزمایش همان چیزی را که گوشی می‌بیند نمی‌بیند
      const style = document.createElement('style')
      style.textContent = appCss.split('\n').filter((line) => line.includes('.rolling-')).join('\n')
      document.head.append(style)
      const host = document.createElement('div')
      host.dir = 'rtl'
      host.style.fontSize = '24px'
      document.body.append(host)
      const root = createRoot(host)
      try {
        root.render(createElement('p', null, createElement(RollingNumber, { value: 13760 })))
        await waitUntil(() => Boolean(host.querySelector('.rolling-number')))
        // خواندن ارقام به ترتیبی که روی صفحه از چپ به راست دیده می‌شوند
        const digits: { x: number; ch: string }[] = []
        const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT)
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const text = n.textContent ?? ''
          for (let i = 0; i < text.length; i++) {
            if (!/[۰-۹0-9]/.test(text[i])) continue
            const range = document.createRange()
            range.setStart(n, i); range.setEnd(n, i + 1)
            digits.push({ x: range.getBoundingClientRect().left, ch: text[i] })
          }
        }
        const seen = digits.sort((a, b) => a.x - b.x).map((d) => d.ch).join('')
        is('قاعدهٔ CSS عدد غلتان خوانده شد', style.textContent.includes('.rolling-number'), true)
        is('روی صفحه ۱۳۷۶۰ خوانده می‌شود، نه ۰۶۷۳۱', seen, '۱۳۷۶۰')
      } finally { root.unmount(); host.remove(); style.remove() }
    }
  },
  {
    name: 'بازبینی کامل — «ثبت تصفیه» با خانهٔ خالی تمام صندوق را کسر حساب نمی‌کند',
    run: async () => {
      await seedCash(5000)
      const button = (text: string) => Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim().startsWith(text))
      const host = document.createElement('div')
      document.body.append(host)
      const root = createRoot(host)
      try {
        root.render(createElement(CashView))
        await waitUntil(() => Boolean(button('تصفیه «دکان»')))
        button('تصفیه «دکان»')!.click()
        await waitUntil(() => Boolean(button('ثبت تصفیه')))
        // هیچ عددی ننوشته — دکمه نباید کار کند
        button('ثبت تصفیه')!.click()
        await new Promise((r) => setTimeout(r, 300))
      } finally { root.unmount(); host.remove() }
      eq('صندوق ۵٬۰۰۰ ماند، نه صفر', await cashBalance(), 5000)
      eq('هیچ مصرف «کسر صندوق» ساخته نشد', (await db.expenses.toArray()).filter((e) => !e.deleted).length, 0)
      eq('هیچ تصفیه‌ای ثبت نشد', await db.reconciliations.count(), 0)
      await throws('شمارش منفی رد می‌شود', () => reconcile(-500))
      eq('صندوق هنوز ۵٬۰۰۰', await cashBalance(), 5000)
    }
  },
  {
    name: 'بازبینی کامل — دو لمس «ثبت دریافت» و «ثبت مصارف رسیدن» فقط یک سند می‌سازد',
    run: async () => {
      const button = (text: string) => Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === text)
      const inside = async (el: ReturnType<typeof createElement>, steps: () => Promise<void>) => {
        const host = document.createElement('div')
        document.body.append(host)
        const root = createRoot(host)
        try { root.render(el); await steps() } finally { root.unmount(); host.remove() }
      }

      // مشتری ۲٬۰۰۰ قرضدار؛ ۵۰۰ می‌دهد — دو لمس سریع روی «ثبت دریافت»
      const cId = await newCustomer('احمد')
      await addOpeningDebt('customer', cId, 'احمد', 2000, 'قرض قبلی')
      const customer = (await db.customers.get(cId))!
      await inside(createElement(CustomerDetail, { customer, onClose: () => undefined }), async () => {
        await waitUntil(() => Boolean(button('پول گرفتیم')))
        button('پول گرفتیم')!.click()
        await waitUntil(() => Boolean(button('ثبت دریافت')))
        const amount = Array.from(document.querySelectorAll('label')).find((l) => l.textContent?.includes('مبلغ دریافتی'))!.querySelector('input')!
        fillInput(amount, '500')
        await new Promise((r) => setTimeout(r, 50))
        const save = button('ثبت دریافت')!
        save.click(); save.click()
        await new Promise((r) => setTimeout(r, 400))
      })
      eq('یک دریافت ثبت شد، نه دو', (await db.payments.toArray()).filter((p) => !p.deleted && p.amount === 500).length, 1)
      eq('قرض ۱٬۵۰۰، نه ۱٬۰۰۰', (await db.customers.get(cId))!.balance, 1500)
      eq('صندوق ۵۰۰، نه ۱٬۰۰۰', await cashBalance(), 500)

      // مصارف رسیدن روی هم جمع می‌شود — دو لمس یعنی دو برابر کرایه و دو برابر قیمت تمام‌شده
      const vId = await makeVariant()
      const sId = await newSupplier()
      await addPurchase(buy(sId, vId, 10, 500, { paid: 0 }))
      await inside(createElement(LandingCostModal, { onClose: () => undefined }), async () => {
        await waitUntil(() => Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.includes('10 جوړه') || b.textContent?.includes('۱۰ جوړه')))
        Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('۱۰ جوړه') || b.textContent?.includes('10 جوړه'))!.click()
        const amount = Array.from(document.querySelectorAll('label')).find((l) => l.textContent?.includes('مجموع مصارف رسیدن'))!.querySelector('input')!
        fillInput(amount, '300')
        await new Promise((r) => setTimeout(r, 50))
        const save = button('ثبت مصارف رسیدن')!
        save.click(); save.click()
        await new Promise((r) => setTimeout(r, 400))
      })
      eq('مصارف رسیدن ۳۰۰، نه ۶۰۰', (await db.purchases.toArray())[0].landingCost ?? 0, 300)
      eq('صندوق فقط یک بار ۳۰۰ کم شد', await cashBalance(), 200)
      eq('قیمت تمام‌شده ۵۳۰، نه ۵۶۰', await costOf(vId), 530)
    }
  },
  {
    name: 'بازبینی کامل — فروش: پول منفی، تخفیف منفی یا مجموعِ نادرست ثبت نمی‌شود',
    run: async () => {
      await seedCash(1000)
      const vId = await makeVariant({ purchasePrice: 500 })
      await setOpeningStock(vId, 5)
      const cId = await newCustomer('احمد')
      // «−۵۰۰» در خانهٔ نقد: صندوق ۵۰۰ کم می‌شد و مشتری ۲٬۳۰۰ قرضدار — برای فروش ۱٬۸۰۰
      await throws('پول دریافتی منفی رد می‌شود', () => addSale(sell(vId, 2, 900, { customerId: cId, customerName: 'احمد', paid: -500 })))
      // تخفیف منفی مجموع را از قیمت جنس بیشتر می‌کرد و آن پول در هیچ مفادی نمی‌نشست
      await throws('تخفیف منفی رد می‌شود', () => addSale(sell(vId, 2, 900, { total: 1900, paid: 1900, discount: -100 })))
      await throws('تخفیف بیشتر از قیمت جنس رد می‌شود', () => addSale(sell(vId, 2, 900, { total: 0, paid: 0, discount: 2000, customerId: cId, customerName: 'احمد' })))
      await throws('مجموعی که با جنس و تخفیف نمی‌خواند رد می‌شود', () => addSale(sell(vId, 2, 900, { total: 1500, paid: 1500 })))
      await throws('قیمت منفی رد می‌شود', () => addSale(sell(vId, 1, -900, { total: -900, paid: 0, customerId: cId, customerName: 'احمد' })))
      eq('صندوق دست نخورد', await cashBalance(), 1000)
      eq('گدام دست نخورد', await stockOf(vId), 5)
      eq('قرض مشتری دست نخورد', (await db.customers.get(cId))!.balance, 0)
      await addSale(sell(vId, 2, 900, { total: 1700, paid: 1000, discount: 100, customerId: cId, customerName: 'احمد' }))
      eq('فروش درست هنوز کار می‌کند: قرض ۷۰۰', (await db.customers.get(cId))!.balance, 700)
    }
  },
  {
    name: 'بازبینی کامل — مرجوعی به تأمین‌کننده: یک خرید دو بار برنمی‌گردد و جوړه نصف نمی‌شود',
    run: async () => {
      const vId = await makeVariant({ purchasePrice: 500 })
      await setOpeningStock(vId, 10)
      const sId = await newSupplier()
      const pId = await addPurchase(buy(sId, vId, 4, 500, { paid: 0 }))
      const owed = async () => (await db.suppliers.get(sId))!.balance
      eq('قرض ما به تأمین‌کننده ۲٬۰۰۰', await owed(), 2000)
      const purchase = (await db.purchases.get(pId))!
      const back = (qty: number, amount: number) => addSupplierReturn({ date: Date.now(), kind: 'supplier', partyId: sId, partyName: 'تأمین‌کننده', refId: pId, lines: [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty, unitPrice: 500, restock: false }], reason: 'خرابی جنس', settlement: 'reduceDebt', amount })

      // صفحهٔ مرجوعی: دو لمس پشت‌سرهم فقط یک سند
      const host = document.createElement('div')
      document.body.append(host)
      const root = createRoot(host)
      try {
        root.render(createElement(PurchaseReturnModal, { purchase, onClose: () => undefined }))
        // تا برگشت‌های قبلی خوانده نشده، دکمهٔ زیاد بسته است
        await waitUntil(() => Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === '＋' && !b.disabled))
        const plus = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === '＋')!
        for (let i = 0; i < 4; i++) { plus.click(); await new Promise((r) => setTimeout(r, 30)) }
        const save = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'ثبت مرجوعی')!
        save.click(); save.click()
        await new Promise((r) => setTimeout(r, 400))
      } finally { root.unmount(); host.remove() }
      eq('یک مرجوعی ثبت شد، نه دو', (await db.returns.toArray()).filter((r) => !r.deleted).length, 1)
      eq('قرض ما صفر، نه منفی', await owed(), 0)

      await throws('همان چهار جوړه دوباره برنمی‌گردد', () => back(4, 2000))
      await throws('حتی یک جوړه بیشتر از خرید برنمی‌گردد', () => back(1, 500))
      eq('قرض ما هنوز صفر', await owed(), 0)
      eq('گدام: ۱۰ + ۴ − ۴', await stockOf(vId), 10)

      const p2 = await addPurchase(buy(sId, vId, 4, 500, { paid: 0 }))
      await throws('برگشت به قیمت بالاتر از خرید رد می‌شود', () => addSupplierReturn({ date: Date.now(), kind: 'supplier', partyId: sId, partyName: 'تأمین‌کننده', refId: p2, lines: [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 1, unitPrice: 500, restock: false }], reason: 'خرابی جنس', settlement: 'reduceDebt', amount: 900 }))
      await throws('نیم جوړه برنمی‌گردد', () => addSupplierReturn({ date: Date.now(), kind: 'supplier', partyId: sId, partyName: 'تأمین‌کننده', lines: [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 0.5, unitPrice: 500, restock: false }], reason: 'خرابی جنس', settlement: 'reduceDebt', amount: 250 }))
      await throws('نیم جوړه خریده نمی‌شود', () => addPurchase(buy(sId, vId, 1.5, 500, { paid: 0 })))
      eq('گدام: ۱۴، بدون نیم جوړه', await stockOf(vId), 14)
      eq('قرض ما فقط خرید دوم', await owed(), 2000)

      // خرید در راه هنوز در گدام نیست — از آن چیزی به تأمین‌کننده برنمی‌گردد
      const p3 = await addPurchase(buy(sId, vId, 2, 500, { paid: 0, received: false }))
      await throws('از خرید در راه مرجوعی ثبت نمی‌شود', () => addSupplierReturn({ date: Date.now(), kind: 'supplier', partyId: sId, partyName: 'تأمین‌کننده', refId: p3, lines: [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 2, unitPrice: 500, restock: false }], reason: 'خرابی جنس', settlement: 'reduceDebt', amount: 1000 }))
      eq('گدام دست نخورد', await stockOf(vId), 14)
    }
  },
  {
    name: 'بازبینی کامل — مرجوعی: بیشتر از فروخته یا بیشتر از پولِ گرفته‌شده پس داده نمی‌شود',
    run: async () => {
      const vId = await makeVariant({ purchasePrice: 500 })
      await setOpeningStock(vId, 10)
      const cId = await newCustomer('احمد')
      // دو جوړه ۹۰۰ = ۱٬۸۰۰، تخفیف ۱۰۰ ← مشتری ۱٬۷۰۰ قرضدار شد
      const saleId = await addSale(sell(vId, 2, 900, { customerId: cId, customerName: 'احمد', saleType: 'retail', total: 1700, paid: 0, discount: 100 }))
      const sale = (await db.sales.get(saleId))!
      const ret = (qty: number, amount: number) => addCustomerReturn({ date: Date.now(), kind: 'customer', partyId: cId, partyName: 'احمد', refId: saleId, saleType: 'retail', lines: [{ ...sale.lines[0], qty, restock: true }], reason: 'سایز غلط', settlement: 'reduceDebt', amount })
      const balance = async () => (await db.customers.get(cId))!.balance

      // صفحهٔ مرجوعی: دو جوړه برگشت = همان ۱٬۷۰۰ که مشتری داده بود، نه ۱٬۸۰۰
      const shown = async (taps: number) => {
        const fresh = (await db.sales.get(saleId))!
        const host = document.createElement('div')
        document.body.append(host)
        const root = createRoot(host)
        try {
          root.render(createElement(ReturnModal, { sale: fresh, onClose: () => undefined }))
          // تا مرجوعی‌های قبلی خوانده نشده، دکمهٔ زیاد بسته است — مثل کاربر واقعی صبر می‌کنیم
          await waitUntil(() => Boolean(document.querySelector<HTMLButtonElement>('[aria-label^="زیاد کردن برگشتی"]:not([disabled])')) || Boolean(document.querySelector('[role="status"]')?.textContent?.includes('قبلاً برگشت خورده')))
          const plus = document.querySelector<HTMLButtonElement>('[aria-label^="زیاد کردن برگشتی"]')!
          for (let i = 0; i < taps; i++) { plus.click(); await new Promise((r) => setTimeout(r, 30)) }
          const dd = Array.from(document.querySelectorAll('dt')).find((d) => d.textContent === 'مبلغ مرجوعی')!.nextElementSibling!
          return { amount: dd.textContent ?? '', plusDisabled: plus.disabled }
        } finally { root.unmount(); host.remove() }
      }
      is('صفحه برای دو جوړه ۱٬۷۰۰ نشان می‌دهد', (await shown(2)).amount, '۱٬۷۰۰ ؋')

      await throws('پس دادن ۱٬۸۰۰ برای فروشی که ۱٬۷۰۰ بود رد می‌شود', () => ret(2, 1800))
      eq('قرض دست نخورد', await balance(), 1700)
      await ret(1, 850)
      eq('یک جوړه برگشت: قرض ۸۵۰', await balance(), 850)
      const after = await shown(5)
      is('فقط یک جوړهٔ دیگر قابل برگشت است', after.amount, '۸۵۰ ؋')
      is('دکمهٔ زیاد بعد از یک جوړه بسته است', after.plusDisabled, true)
      await ret(1, 850)
      eq('همه برگشت: قرض صفر، نه پیشکیِ ساختگی', await balance(), 0)
      await throws('جوړهٔ سوم از فروش دو جوړه‌ای رد می‌شود', () => ret(1, 850))
      eq('گدام: ۱۰ − ۲ + ۲', await stockOf(vId), 10)
      eq('قرض هنوز صفر', await balance(), 0)
      const sales = await db.sales.toArray()
      const returns = await db.returns.toArray()
      const p = profitSummary({ sales, returns, expenses: [], variants: [], readyTradeUuids: new Set(), readyReceiptUuids: new Set() })
      eq('فروشی که کامل برگشت، مفاد صفر دارد', p.grossProfit, 0)
      eq('راه دوم مفاد هم صفر', await profitAndLoss(), 0)

      // تخفیف ۱۰۰ بر سه جوړه: سهم‌ها ۳۳ + ۳۴ + ۳۳ — جمعشان دقیقاً ۱۰۰
      const c2 = await newCustomer('کریم')
      const s2 = await addSale(sell(vId, 3, 900, { customerId: c2, customerName: 'کریم', saleType: 'retail', total: 2600, paid: 0, discount: 100 }))
      const line2 = (await db.sales.get(s2))!.lines[0]
      for (const amount of [867, 866, 867]) {
        await addCustomerReturn({ date: Date.now(), kind: 'customer', partyId: c2, partyName: 'کریم', refId: s2, saleType: 'retail', lines: [{ ...line2, qty: 1, restock: true }], reason: 'سایز غلط', settlement: 'reduceDebt', amount })
      }
      eq('سه برگشت جدا: قرض دقیقاً صفر', (await db.customers.get(c2))!.balance, 0)
      is('برگشت‌های درست در «کنترل حساب‌ها» نمی‌آیند', overReturnedSales(await db.sales.toArray(), await db.returns.toArray()).length, 0)

      // سند قدیمی (پیش از این قاعده، مستقیم در دیتابیس): فروش دو جوړه با تخفیف ۱۰۰ که سه جوړه به قیمت کامل برگشت
      const c3 = await newCustomer('ولی')
      const s3 = await addSale(sell(vId, 2, 900, { customerId: c3, customerName: 'ولی', saleType: 'retail', total: 1700, paid: 1700, discount: 100 }))
      const line3 = (await db.sales.get(s3))!.lines[0]
      await db.returns.bulkAdd([
        { date: Date.now(), kind: 'customer', partyId: c3, partyName: 'ولی', refId: s3, lines: [{ ...line3, qty: 2, restock: true }], reason: 'قدیمی', settlement: 'cashRefund', amount: 1800 },
        { date: Date.now(), kind: 'customer', partyId: c3, partyName: 'ولی', refId: s3, lines: [{ ...line3, qty: 1, restock: true }], reason: 'قدیمی', settlement: 'cashRefund', amount: 900 }
      ])
      const found = overReturnedSales(await db.sales.toArray(), await db.returns.toArray())
      eq('یک فروش پیدا شد', found.length, 1)
      eq('یک جوړه اضافه', found[0].extraPairs, 1)
      // داده بود ۱٬۷۰۰؛ پس گرفت ۲٬۷۰۰ ← ۱٬۰۰۰ بیشتر
      eq('۱٬۰۰۰ بیشتر پس داده شد', found[0].extraMoney, 1000)
    }
  },
  {
    name: 'بازبینی کامل — خرید با پرداخت بیشتر از مجموع یا منفی رد می‌شود',
    run: async () => {
      const vId = await makeVariant({ purchasePrice: 100 })
      const sId = await newSupplier()
      await seedCash(5000)
      const line = { variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 10, unitCost: 100 }
      // خرید ۱٬۰۰۰ با ۱٬۲۰۰ پرداخت: صندوق ۱٬۲۰۰ کم می‌شد و ۲۰۰ اضافه در هیچ حسابی نمی‌نشست
      await throws('پرداخت بیشتر از مجموع رد می‌شود', () => addPurchase({ date: Date.now(), supplierId: sId, supplierName: 'تأمین‌کننده', lines: [line], total: 1000, paid: 1200 }))
      await throws('پرداخت منفی رد می‌شود', () => addPurchase({ date: Date.now(), supplierId: sId, supplierName: 'تأمین‌کننده', lines: [line], total: 1000, paid: -5 }))
      await throws('پرداخت و حواله با هم بیشتر از مجموع رد می‌شود', async () => {
        const sarraf = await db.suppliers.add({ name: 'صراف', kind: 'sarraf', balance: 0 }) as number
        await addPurchase({ date: Date.now(), supplierId: sId, supplierName: 'تأمین‌کننده', lines: [line], total: 1000, paid: 600, sarrafId: sarraf, sarrafName: 'صراف', sarrafAmount: 500 })
      })
      eq('صندوق دست نخورد', await cashBalance(), 5000)
      eq('گدام دست نخورد', await stockOf(vId), 0)
      eq('هیچ خریدی ثبت نشد', await db.purchases.count(), 0)
      // مجموعی که با جنس نمی‌خواند: قرض تأمین‌کننده از مجموع می‌آید ولی قیمت گدام از جنس — دو عدد از هم جدا می‌شدند
      await throws('مجموع خرید که با جنس نمی‌خواند رد می‌شود', () => addPurchase({ date: Date.now(), supplierId: sId, supplierName: 'تأمین‌کننده', lines: [line], total: 1500, paid: 0 }))
      await throws('قیمت خرید منفی رد می‌شود', () => addPurchase({ date: Date.now(), supplierId: sId, supplierName: 'تأمین‌کننده', lines: [{ ...line, unitCost: -100 }], total: -1000, paid: 0 }))
      eq('قرض تأمین‌کننده دست نخورد', (await db.suppliers.get(sId))!.balance, 0)
      await addPurchase({ date: Date.now(), supplierId: sId, supplierName: 'تأمین‌کننده', lines: [line], total: 1000, paid: 1000 })
      eq('پرداخت پوره هنوز کار می‌کند', await cashBalance(), 4000)
    }
  },
  {
    name: 'بازبینی کامل — دو لمس پشت‌سرهم «ذخیره» فقط یک سند می‌سازد',
    run: async () => {
      await seedCash(5000)
      const catId = await db.expenseCategories.add({ name: 'نان' }) as number
      const host = document.createElement('div')
      document.body.append(host)
      const root = createRoot(host)
      try {
        root.render(createElement(NewExpenseModal, { onClose: () => undefined }))
        await waitUntil(() => Boolean(host.querySelector('select')) && Boolean(Array.from(host.querySelectorAll('option')).find((o) => o.value === String(catId))))
        chooseSelect(host.querySelector('select')!, String(catId))
        const amount = Array.from(host.querySelectorAll('label')).find((l) => l.textContent?.includes('مبلغ *'))!.querySelector('input')!
        fillInput(amount, '300')
        await new Promise((r) => setTimeout(r, 50))
        const save = Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'ذخیره')!
        save.click(); save.click()
        await new Promise((r) => setTimeout(r, 400))
      } finally { root.unmount(); host.remove() }
      eq('یک مصرف ثبت شد، نه دو', (await db.expenses.toArray()).filter((e) => !e.deleted).length, 1)
      eq('صندوق فقط یک بار کم شد', await cashBalance(), 4700)

      const vId = await makeVariant({ purchasePrice: 100 })
      await setOpeningStock(vId, 5)
      const variant = (await db.variants.get(vId))!
      const product = (await db.products.get(variant.productId))!
      const adjHost = document.createElement('div')
      document.body.append(adjHost)
      const adjRoot = createRoot(adjHost)
      try {
        adjRoot.render(createElement(AdjustModal, { variant, product, onClose: () => undefined }))
        await waitUntil(() => Boolean(Array.from(adjHost.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'ثبت تعدیل')))
        const save = Array.from(adjHost.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'ثبت تعدیل')!
        save.click(); save.click()
        await new Promise((r) => setTimeout(r, 400))
      } finally { adjRoot.unmount(); adjHost.remove() }
      eq('داغمه یک بار: موجودی ۴', await stockOf(vId), 4)
      // تعداد جوړه عدد صحیح است — ۱٫۵ جوړه وجود ندارد
      await throws('تعدیل با کسر رد می‌شود', () => addAdjustment({ date: Date.now(), variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qtyChange: 1.5, reason: 'correction' }))
      eq('موجودی دست نخورد', await stockOf(vId), 4)
      // صفحهٔ تبادله «۱٫۵» را به عنوان تعداد جنس نو می‌پذیرفت و فروش نیم جوړه ثبت می‌شد
      await throws('فروش با کسر جوړه رد می‌شود', () => addSale(sell(vId, 1.5, 900)))
      await throws('فروش با تعداد صفر یا منفی رد می‌شود', () => addSale(sell(vId, -1, 900)))
      eq('موجودی باز هم دست نخورد', await stockOf(vId), 4)
    }
  },
  {
    name: 'جمله رسید مشتریان — تفکیک نقد و کفش، حوت و حمل، حساب شخصی و سندهای ردشده',
    run: async () => {
      const day = new Date(2026, 2, 21).getTime()
      const p = (amount: number, extra: object = {}) => ({
        partyType: 'customer', partyId: 1, partyName: 'داوود', date: day, amount, ...extra
      }) as Payment
      const shoe = (receiptUuid: string) => ({ via: 'goods', goodsReceipt: { status: 'active', receiptUuid } })
      const payments = [
        p(50, { date: day - 1 }), p(120, { via: 'cash', date: day + 100 }), p(320, shoe('ready')),
        p(20, { partyId: 2, partyName: 'داوود' }), p(100, { date: addCalendarDays(day, 1) }),
        p(1000, { partyType: 'supplier' }), p(-100), p(500, { via: 'opening' }),
        p(500, { shipping: {} }), p(500, { directPayment: { route: 'customerCash' } }),
        p(500, { directPayment: { route: 'customerToSupplier' } }), p(500, { deleted: true }),
        p(500, { correctedByUuid: 'changed' }), p(500, shoe('incomplete')),
        p(500, { ...shoe('cancelled'), deleted: true })
      ]
      const customers = [{ id: 1, balance: 100 }, { id: 2, balance: -50 }, { id: 3, balance: 200, deleted: true }] as Customer[]
      const ready = new Set(['ready'])
      const report = summarizeCollections(payments, customers, ready, day)
      eq('سال شمسی', report.currentYear, 1405)
      eq('جمله از آغاز تا امروز', report.all.total, 510)
      eq('نقدی', report.all.cash, 190)
      eq('کفش تأییدشده', report.all.goods, 320)
      eq('سند ناتکمیل', report.pending, 1)
      eq('رسید امروز', report.todayTotal, 460)
      eq('باقی قرض بدون پیش‌پرداخت دیگران', report.debt, 100)
      eq('ماه قبل از حمل', report.monthAt(report.current - 1).total, 50)
      eq('سال قبلی', report.years.get(1404)!.cash, 50)
      eq('جملهٔ حمل', report.monthAt(report.current).total, 460)
      eq('ماه بدون رسید', report.monthAt(report.current - 2).total, 0)
      eq('جزئیات به ترتیب تازه‌ترین', report.monthAt(report.current).payments[0].amount, 120)
      const personal = summarizeCollections(payments, customers, ready, day, 1)
      eq('دو مشتری همنام جدا هستند', personal.all.total, 490)
      eq('ماه مشتری اول', personal.monthAt(report.current).payments.length, 2)
      eq('حساب خالی', summarizeCollections([], [], ready, day).all.total, 0)
    }
  },
  {
    name: 'بازبینی کامل — «وصول قرض مشتریان» فقط پول دریافت‌شده است',
    run: async () => {
      const p = (amount: number, extra: object = {}) => ({ date: 1, partyType: 'customer', partyId: 1, partyName: 'احمد', amount, ...extra }) as unknown as Payment
      const payments = [
        p(1000, { via: 'cash', cashDelta: 1000 }),
        p(-50000, { via: 'opening', cashDelta: 0, note: 'قرض قبلی' }),
        p(-300, { via: 'cash', cashDelta: -500, shipping: { saleUuid: 's', total: 500, customerShare: 300, received: 0 } }),
        p(-200, { note: 'کسر صندوق' })
      ]
      // قرض قبلی، قرض کرایه و کسر صندوق پولی نیست که گرفته باشیم
      eq('فقط ۱٬۰۰۰ دریافت شده', ordinaryCustomerCollections(payments), 1000)
    }
  },
  {
    name: 'بازبینی کامل — ماه‌به‌ماه و هر مشتری مرجوعی را هم کم می‌کند',
    run: async () => {
      const l = (qty: number, unitPrice: number, unitCost: number) => ({ variantId: 1, productName: 'ب', size: '40', color: 'س', qty, unitPrice, unitCost })
      const sales = [{ id: 1, date: 10, customerName: 'احمد', saleType: 'retail', lines: [l(3, 900, 500)], total: 2700, paid: 2700 }] as unknown as Sale[]
      const returns = [{ id: 1, date: 20, kind: 'customer', refId: 1, partyName: 'احمد', lines: [{ ...l(1, 900, 500), restock: true }], reason: 'r', settlement: 'cashRefund', amount: 900, saleType: 'retail' }] as unknown as ReturnDoc[]
      const month = () => ({ key: 'm', label: 'میزان ۱۴۰۵' })
      const summary = profitSummary({ sales, returns, expenses: [], variants: [], readyTradeUuids: new Set(), readyReceiptUuids: new Set() })
      const m = byMonth(sales, month, returns)[0]
      eq('مفاد ماه = مفاد همان ماه در راپور (۱٬۲۰۰ − ۴۰۰)', m.profit, summary.grossProfit)
      eq('فروش ماه پس از مرجوعی', m.sales, 1800)
      const c = byCustomer(sales, returns)[0]
      eq('مفاد مشتری پس از مرجوعی', c.profit, 800)
      eq('خرید مشتری پس از مرجوعی', c.sales, 1800)
    }
  },
  {
    name: 'بازبینی کامل — «اجناس فروخته‌شده» همان مفاد آمار را می‌گوید (با تخفیف و مرجوعی)',
    run: async () => {
      const l = (variantId: number, qty: number, unitPrice: number, unitCost: number) => ({ variantId, productName: 'ب', size: '40', color: 'س', qty, unitPrice, unitCost })
      const sales = [
        { id: 1, date: 1, saleType: 'retail', lines: [l(1, 2, 900, 500), l(2, 1, 1500, 1000)], total: 3200, paid: 3200, discount: 100 },
        { id: 2, date: 2, saleType: 'retail', lines: [l(1, 1, 900, 500)], total: 850, paid: 850, discount: 50 }
      ] as unknown as Sale[]
      const returns = [{ id: 1, date: 3, kind: 'customer', refId: 1, partyName: 'x', lines: [{ ...l(1, 1, 900, 500), restock: true }], reason: 'r', settlement: 'cashRefund', amount: 900 }] as unknown as ReturnDoc[]
      const rows = soldInPeriod(sales, returns)
      const cardProfit = rows.reduce((s, r) => s + (r.revenue - r.cost), 0)
      const cardRevenue = rows.reduce((s, r) => s + r.revenue, 0)
      const summary = profitSummary({ sales, returns, expenses: [], variants: [], readyTradeUuids: new Set(), readyReceiptUuids: new Set() })
      // (۲×۴۰۰ + ۵۰۰ − ۱۰۰) + (۴۰۰ − ۵۰) − مرجوعی ۴۰۰ = ۱٬۱۵۰
      eq('مفاد سال/دوره', summary.grossProfit, 1150)
      eq('کارت فروخته‌شده همان مفاد', cardProfit, summary.grossProfit)
      // فروش پس از تخفیف و مرجوعی: ۳٬۲۰۰ + ۸۵۰ − ۹۰۰
      eq('کارت فروخته‌شده همان فروش خالص', cardRevenue, 3150)
    }
  },
  {
    name: 'بازبینی کامل — خواندن مبلغ با جداکنندهٔ هزار دری',
    run: async () => {
      // اپ خودش مبلغ را «۱٬۵۰۰» نشان می‌دهد؛ اگر همین کاپی و paste شود، ۱ خوانده می‌شد
      eq('۱٬۵۰۰', parseNum('۱٬۵۰۰'), 1500)
      eq('۱۲٬۳۴۵٬۶۷۸', parseNum('۱۲٬۳۴۵٬۶۷۸'), 12345678)
      eq('با واحد پول', parseNum('۱٬۵۰۰ ؋'), 1500)
      eq('کامهٔ لاتین', parseNum('1,500'), 1500)
      eq('ممیز دری', parseNum('۲٫۵'), 2.5)
      eq('خالی صفر', parseNum(''), 0)
    }
  },
  {
    name: 'بازبینی کامل — دفتر مشتری با قرض ثبت‌شده یکی است، حتی با فروش قدیمیِ پول اضافه',
    run: async () => {
      const cId = await newCustomer()
      const sales = [
        // فروش قدیمی پیش از قاعدهٔ «پول اضافه در صندوق نمی‌ماند»: ۱٬۰۰۰ برای ۹۰۰
        { id: 1, date: 1, customerId: cId, saleType: 'retail', lines: [], total: 900, paid: 1000 },
        { id: 2, date: 2, customerId: cId, saleType: 'retail', lines: [], total: 500, paid: 200 }
      ] as unknown as Sale[]
      const ledger = buildCustomerLedger(sales, [], [])
      const expected = computeCustomerBalances(sales, [], []).get(cId) ?? 0
      eq('قرض مورد انتظار', expected, 300)
      eq('آخر دفتر = قرض ثبت‌شده', ledger.length ? ledger[ledger.length - 1].balance : 0, expected)
    }
  },
  {
    name: 'بازبینی کامل — جنس در راه جزء دارایی است؛ خرید در راه نقصِ ساختگی نمی‌سازد',
    run: async () => {
      const vId = await makeVariant({ purchasePrice: 100 })
      const sId = await newSupplier()
      await seedCash(5000)
      const before = (await netWorth()).assets
      // ۱۰ جوړه × ۱۰۰ نقد خریده شد، هنوز نرسیده: پول رفت، جنس از دکان ماست
      const pid = await addPurchase({ date: Date.now(), supplierId: sId, supplierName: 'تأمین‌کننده', lines: [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 10, unitCost: 100 }], total: 1000, paid: 1000, received: false })
      const inTransit = await netWorth()
      eq('دارایی خالص با خرید در راه عوض نمی‌شود', inTransit.assets, before)
      eq('ارزش جنس در راه جدا نشان داده می‌شود', inTransit.inTransit, 1000)
      await receivePurchase(pid)
      const arrived = await netWorth()
      eq('بعد از رسیدن هم همان دارایی', arrived.assets, before)
      eq('بعد از رسیدن در راه صفر', arrived.inTransit, 0)
      eq('بعد از رسیدن در گدام', arrived.stock, 1000)
    }
  },
  {
    name: 'بازبینی کامل — بستن سال: یا همه پرداخت می‌شود یا هیچ‌کدام',
    run: async () => {
      const a = await db.suppliers.add({ name: 'شریک الف', balance: 0, kind: 'partner', capital: 1000, share: 50 }) as number
      const b = await db.suppliers.add({ name: 'شریک ب', balance: 0, kind: 'partner', capital: 1000, share: 50 }) as number
      await seedCash(700)
      // هر کدام ۵۰۰ می‌گیرد؛ صندوق فقط ۷۰۰ دارد — دومی رد می‌شود و اولی هم نباید بیرون برود
      await throws('پول کافی نیست — رد', () => settleYear({ choices: { [a]: 'take', [b]: 'take' }, payCash: true, yearProfit: 1000, withdrawnBy: () => 0 }))
      eq('صندوق دست نخورد', await cashBalance(), 700)
      eq('هیچ برداشت نیمه‌کاره نماند', (await db.cashMovements.toArray()).filter(m => m.type === 'withdrawal').length, 0)
      is('سال باز ماند', (await db.settings.get('partnershipStart'))?.value, undefined)
    }
  },
  {
    name: 'بازبینی کامل — بستن سال: سهم‌ها دقیقاً برابر مفاد سال',
    run: async () => {
      const ids = [
        await db.suppliers.add({ name: 'الف', balance: 0, kind: 'partner', capital: 0, share: 50 }) as number,
        await db.suppliers.add({ name: 'ب', balance: 0, kind: 'partner', capital: 0, share: 30 }) as number,
        await db.suppliers.add({ name: 'ج', balance: 0, kind: 'partner', capital: 0, share: 20 }) as number
      ]
      // ۱٬۰۰۳ × ۵۰٪/۳۰٪/۲۰٪ = ۵۰۱٫۵ / ۳۰۰٫۹ / ۲۰۰٫۶ — گرد کردن جدا ۱٬۰۰۴ می‌ساخت
      const choices = Object.fromEntries(ids.map(id => [id, 'reinvest' as const]))
      await settleYear({ choices, payCash: false, yearProfit: 1003, withdrawnBy: () => 0 })
      const caps = await Promise.all(ids.map(async id => (await db.suppliers.get(id))!.capital ?? 0))
      eq('جمع سهم‌ها = مفاد سال', caps.reduce((x, y) => x + y, 0), 1003)
      // نقص هم دقیق تقسیم می‌شود
      for (const id of ids) await db.suppliers.update(id, { capital: 1000 })
      await settleYear({ choices, payCash: false, yearProfit: -1003, withdrawnBy: () => 0 })
      const after = await Promise.all(ids.map(async id => (await db.suppliers.get(id))!.capital ?? 0))
      eq('جمع نقص‌ها = نقص سال', after.reduce((x, y) => x + y, 0), 3000 - 1003)
    }
  },
  {
    name: 'بازبینی کامل — کسر صندوق «خانه» که مصرف شد، با حذف به همان «خانه» برمی‌گردد',
    run: async () => {
      await db.cashMovements.add({ date: Date.now(), type: 'capitalIn', amount: 1000, box: 'خانه', note: 'آزمایش' })
      await reconcile(800, '', { mode: 'expense' }, 'خانه')
      eq('کسر از «خانه» رفت', await cashBalance('خانه'), 800)
      const shortage = (await db.expenses.toArray())[0]
      await deleteExpense(shortage.id!)
      eq('حذف: پول به «خانه» برگشت', await cashBalance('خانه'), 1000)
      eq('حذف: «دکان» دست نخورد', await cashBalance(SHOP_BOX), 0)
    }
  },
  {
    name: 'بازبینی کامل — موبایل دوم: حذف پرداخت، پول را به جای همان پرداخت برمی‌گرداند',
    run: async () => {
      // در موبایل دوم: یک مصرف محلی که حرکت صندوقش refId=1 دارد
      await seedCash(1000)
      const catId = await db.expenseCategories.add({ name: 'نان' }) as number
      await addExpense({ date: Date.now(), categoryId: catId, categoryName: 'نان', amount: 100, type: 'business' })
      const cUuid = '00000000-0000-4000-8000-00000000c001'
      await db.customers.add({ name: 'احمد', type: 'retail', balance: 0, uuid: cUuid, createdAt: Date.now() })
      // رسیدِ «خانه» از موبایل اول: این‌جا شناسهٔ محلی ۱ می‌گیرد؛ حرکت صندوقش refId موبایل اول (۷) را دارد
      await applyRemoteRow('payments', { uuid: '00000000-0000-4000-8000-00000000p001', deleted: false, data: { date: Date.now(), partyType: 'customer', partyUuid: cUuid, partyName: 'احمد', amount: 300, via: 'cash', cashDelta: 300, box: 'خانه' } })
      await applyRemoteRow('cashMovements', { uuid: '00000000-0000-4000-8000-00000000m001', deleted: false, data: { date: Date.now(), type: 'customerPayment', refId: 7, amount: 300, box: 'خانه', note: 'احمد' } })
      eq('«خانه» پول رسید را دارد', await cashBalance('خانه'), 300)
      const paymentId = (await db.payments.toArray())[0].id!
      await deletePayment(paymentId)
      eq('حذف: پول از «خانه» رفت', await cashBalance('خانه'), 0)
      eq('حذف: «دکان» دست نخورد', await cashBalance(SHOP_BOX), 900)
    }
  },
  {
    name: 'جستجوی جنس — بدون نام کامل، بزرگ/کوچک، فاصله، ی/ي و یک حرف اشتباه',
    run: async () => {
      const names = ['Go pu بهاری — ۴۰ تا ۴۵ مکس', 'فوتبال مردانه 42', 'اسکچرز خاکی 40', 'بوت کوهی 41']
      const find = (q: string) => bestMatches(names, q, (n) => n).join(' | ')
      is('نیمهٔ نام', find('بها'), names[0])
      is('لاتین کوچک', find('go pu'), names[0])
      is('بدون فاصله', find('gopu'), names[0])
      is('ی عربی', find('بهاري'), names[0])
      is('نیم‌فاصله در نام یا جستجو', find('بها\u200Cری'), names[0])
      is('یک حرف اشتباه', find('فوتبل'), names[1])
      is('دو کلمه، هر کدام نیمه', find('اسک خاک'), names[2])
      is('ارقام فارسی برای سایز', find('اسکچرز ۴۰'), names[2])
      is('سایز عیناً — ۴۱ سایز ۴۰ را نمی‌گیرد', find('اسکچرز 41'), '')
      is('کلمهٔ سه حرفی اشتباه بخشیده نمی‌شود', find('بوط'), '')
      is('درست‌ترین اول', bestMatches(['کوهی بوت', 'بوت کوهی'], 'بوت', (n) => n).join(' | '), 'بوت کوهی | کوهی بوت')
      is('عیناً پیش از حدسی', bestMatches(['مردانه فوتبل', 'فوتبال'], 'فوتبال', (n) => n).join(' | '), 'فوتبال | مردانه فوتبل')
      is('جستجوی خالی هیچ', find('  '), '')
    }
  },
  {
    name: 'همگام‌سازی — سندی که هم‌زمان با دریافت از موبایل دیگر ثبت شود، باز هم فرستاده می‌شود',
    run: async () => {
      // Go pu بهاری: موجودی اولیه در موبایل اول درست وقتی ثبت شد که همگام‌سازی فروش‌های موبایل دوم را
      // می‌نوشت. مُهر «از سرور آمده» سراسری بود، سند این موبایل هم «از سرور» شمرده شد و هرگز فرستاده نشد.
      const vId = await makeVariant({ purchasePrice: 500 })
      const remote = (async () => {
        for (let i = 0; i < 40; i++) {
          await applyRemoteRow('customers', { uuid: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, deleted: false, data: { name: `مشتری ${i}`, type: 'retail', balance: 0, createdAt: 1 } })
        }
      })()
      const local = (async () => {
        for (let i = 0; i < 20; i++) {
          await setOpeningStock(vId, 10 + i)
          await new Promise((resolve) => setTimeout(resolve, 0))
        }
      })()
      await Promise.all([remote, local])
      const adjustments = await db.adjustments.toArray()
      eq('همهٔ تعدیل‌های این موبایل ثبت شد', adjustments.length, 20)
      eq('هیچ تعدیل این موبایل «از سرور» شمرده نشد', adjustments.filter((a) => !a.localUpdatedAt).length, 0)
      eq('اندازهٔ این موبایل هم فرستادنی ماند', (await db.variants.get(vId))!.localUpdatedAt ? 1 : 0, 1)
      eq('مشتری‌های رسیده «از سرور» ماندند', (await db.customers.toArray()).filter((c) => c.localUpdatedAt).length, 0)
    }
  },
  {
    name: 'بازبینی کامل — موبایل دوم: مصرفِ اصلاح‌شده رد اصلاح را نگه می‌دارد',
    run: async () => {
      const catId = await db.expenseCategories.add({ name: 'نان', uuid: '00000000-0000-4000-8000-00000000e0c1' }) as number
      const data = { date: 1000, categoryUuid: '00000000-0000-4000-8000-00000000e0c1', categoryName: 'نان', amount: 100, cashPaid: 0, creditAmount: 0, type: 'business' }
      await applyRemoteRow('expenses', { uuid: '00000000-0000-4000-8000-00000000e001', deleted: false, data })
      await applyRemoteRow('expenses', { uuid: '00000000-0000-4000-8000-00000000e001', deleted: true, data: { ...data, correctedByUuid: 'next', correctedAt: 2000, deletedBy: 'مالک', deletedAt: 2000 } })
      const local = (await db.expenses.toArray())[0]
      is('حذف رسید', local.deleted, true)
      is('کدام سند جایش را گرفت', local.correctedByUuid, 'next')
      is('چه کسی', local.deletedBy, 'مالک')
      eq('کی', local.correctedAt ?? 0, 2000)
      eq('دستهٔ مصرف همان است', local.categoryId ?? 0, catId)
    }
  },
  {
    name: 'مهر «چه کسی ثبت کرد» — فقط اسناد عادی، نه همگام‌سازی',
    run: async () => {
      const vId = await makeVariant({ purchasePrice: 500 })
      await setOpeningStock(vId, 5)
      const saleId = await addSale(sell(vId, 1, 900))
      is('فروش نام ثبت‌کننده دارد', (await db.sales.get(saleId))!.by, 'آزمایش')
      is('تعدیل گدام مهر نمی‌خورد (سند فروش/مصرف/پرداخت/مرجوعی نیست)', (await db.adjustments.toArray())[0].by, undefined)
      await deleteSale(saleId)
      const gone = (await db.sales.get(saleId))!
      is('حذف: چه کسی', gone.deletedBy, 'آزمایش')
      is('حذف: کی', typeof gone.deletedAt, 'number')
      eq('حذف اثر پول را برگرداند', await cashBalance(), 0)
      // سندی که از دستگاه دیگر می‌آید، همان‌طور که هست می‌ماند
      await writeAsRemote(['sales'], () => db.sales.add({ date: 1, saleType: 'retail', lines: [], total: 0, paid: 0, uuid: '00000000-0000-4000-8000-000000000001' }))
      is('سند همگام‌شده مهر این دستگاه را نمی‌گیرد', (await db.sales.where('uuid').equals('00000000-0000-4000-8000-000000000001').first())!.by, undefined)
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
      // سند معاملهٔ مستقیم مقایسهٔ دقیق دارد — مهر نمی‌خورد
      const directId = await db.sales.add({ date: 2, saleType: 'retail', lines: [], total: 0, paid: 0, directTrade: { uuid: 'x' } } as unknown as Sale)
      is('معاملهٔ مستقیم بدون مهر', (await db.sales.get(directId))!.by, undefined)
    }
  },
  {
    name: 'سرعت فروش — میانهٔ ثانیه و لمس، این هفته در برابر هفتهٔ گذشته',
    run: async () => {
      const now = 100 * 86_400_000
      const t = (daysAgo: number, seconds: number, taps: number): SaleTiming => ({ at: now - daysAgo * 86_400_000, ms: seconds * 1000, taps, pairs: 1 })
      const list = [t(1, 20, 6), t(2, 30, 8), t(3, 25, 7), t(1, 40 * 60, 50), t(9, 40, 11), t(10, 50, 13)]
      const s = speedSummary(list, now)
      eq('این هفته: سه فروش (سبد ۴۰ دقیقه‌ای حساب نمی‌شود)', s.thisWeek.count, 3)
      eq('میانهٔ ثانیه: ۲۵', s.thisWeek.seconds, 25)
      eq('میانهٔ لمس: ۷', s.thisWeek.taps, 7)
      eq('هفتهٔ گذشته: میانهٔ دو عدد ۴۰ و ۵۰ = ۴۵', s.lastWeek.seconds, 45)
      eq('هفتهٔ گذشته لمس: (۱۱+۱۳)/۲', s.lastWeek.taps, 12)
      let many: SaleTiming[] = []
      for (let i = 0; i < 305; i++) many = appendTiming(many, t(0, i, 1))
      eq('فقط ۳۰۰ ثبت آخر نگه داشته می‌شود', many.length, 300)
      eq('کهنه‌ترین‌ها می‌روند', many[0].ms, 5000)
    }
  },
  {
    name: 'راهنمای روز اول و صفحهٔ خطا',
    run: async () => {
      const fresh = firstDaySteps({ cashMoves: 0, products: 0, productsWithPhoto: 0, parties: 0, sales: 0 })
      is('دکان تازه: هر سه قدم باقی', fresh.map(s => s.done).join(','), 'false,false,false')
      is('دکانی که کار می‌کند راهنما نمی‌بیند', firstDayDone(firstDaySteps({ cashMoves: 40, products: 12, productsWithPhoto: 0, parties: 0, sales: 30 })), true)
      is('بعد از شمارش صندوق و جنس، فقط قرض‌ها', firstDaySteps({ cashMoves: 1, products: 3, productsWithPhoto: 1, parties: 0, sales: 0 }).filter(s => !s.done).map(s => s.id).join(','), 'debts')
      // صفحه‌ای که می‌شکند صفحهٔ سفید نمی‌شود
      const Broken = () => { throw new Error('آزمایش شکستن') }
      const host = document.createElement('div')
      document.body.appendChild(host)
      const root = createRoot(host)
      const quiet = console.error
      console.error = () => {}
      try {
        root.render(createElement(ErrorBoundary, null, createElement(Broken)))
        await waitUntil(() => host.textContent?.includes('یک صفحه درست باز نشد') === true)
        is('پیام آرام‌کننده', host.textContent?.includes('هیچ فروش، پول یا قرضی گم نشده') === true, true)
        is('راه پیش رو', host.querySelector('button')?.textContent, 'دوباره باز کردن')
      } finally { console.error = quiet; root.unmount(); host.remove() }
    }
  },
  {
    name: 'تاریخچهٔ سند — فقط آنچه اسناد ثبت کرده‌اند، به ترتیب وقت',
    run: async () => {
      const sale = { id: 7, uuid: 's-7', date: 100, by: 'کارمند', saleType: 'retail', lines: [{ variantId: 1, productName: 'کوهستان', size: '40', color: 'سیاه', qty: 2, unitPrice: 900 }], total: 1800, paid: 800 } as unknown as Sale
      const returns = [
        { id: 1, date: 300, kind: 'customer', refId: 7, partyName: 'احمد', lines: [{ qty: 1 }], reason: 'اندازه خورد نبود', settlement: 'reduceDebt', amount: 900, by: 'مالک' },
        { id: 2, date: 200, kind: 'customer', refId: 7, partyName: 'احمد', lines: [{ qty: 1 }], reason: 'تبادله', settlement: 'cashRefund', amount: 900, deleted: true, cancelledAt: 250, cancelledReason: 'اشتباه' },
        { id: 3, date: 150, kind: 'customer', refId: 99, partyName: 'دیگر', lines: [{ qty: 1 }], reason: 'x', settlement: 'none', amount: 1 }
      ] as unknown as ReturnDoc[]
      const events = saleHistory(sale, returns, [])
      is('ترتیب وقت', events.map(e => e.title).join(' | '), 'فروش ثبت شد | تبادله | لغو شد | مرجوعی')
      is('فروش: جوړه و نقد/قرض', events[0].detail, '۲ جوړه · نقد ۸۰۰ ؋ و قرض ۱٬۰۰۰ ؋')
      is('چه کسی ثبت کرد', events[0].by, 'کارمند')
      is('دلیل لغو', events[2].detail, 'دلیل: اشتباه')
      is('دلیل مرجوعی', events[3].detail, '۱ جوړه — ۹۰۰ ؋ — دلیل: اندازه خورد نبود')
      eq('مرجوعی فروش دیگر نیامد', events.length, 4)
      const fixed = documentHistory({ date: 10, correctionOfUuid: 'old', correctionReason: 'رقم اشتباه' }, { title: 'مصرف ثبت شد', detail: '۵۰۰ ؋' })
      is('سند اصلاحی دلیلش را می‌گوید', fixed[0].detail, '۵۰۰ ؋ — دلیل: رقم اشتباه')
      const gone = documentHistory({ date: 10, deleted: true }, { title: 'مصرف ثبت شد' })
      is('حذف بی‌وقت: وقت ساخته نمی‌شود', gone[1].at, undefined)
      // رسید پول: دو بار اصلاح، هر بار مبلغ قبلی ← تازه و دلیل
      const p1 = { uuid: 'p1', date: 1000, amount: 2000, by: 'کارمند', deleted: true, correctedByUuid: 'p2', correctedAt: 2000 } as unknown as Payment
      const p2 = { uuid: 'p2', date: 1000, amount: 1500, by: 'مالک', correctionOfUuid: 'p1', correctionReason: 'رقم اشتباه', correctedAt: 2000, correctionPrevious: { date: 1000, amount: 2000, cashDelta: 2000 }, deleted: true, correctedByUuid: 'p3' } as unknown as Payment
      const p3 = { uuid: 'p3', date: 1000 + 3 * 86_400_000, amount: 1500, by: 'مالک', correctionOfUuid: 'p2', correctionReason: 'تاریخ اشتباه', correctedAt: 6000, correctionPrevious: { date: 1000, amount: 1500, cashDelta: 1500 } } as unknown as Payment
      const pay = paymentHistory([p1, p2, p3], 'پول دریافت شد')
      is('زنجیرهٔ اصلاح به ترتیب', pay.map(e => e.title).join(' | '), 'پول دریافت شد | اصلاح شد | اصلاح شد')
      is('ثبت اول: چه کسی و چقدر', `${pay[0].by} ${pay[0].detail}`, 'کارمند ۲٬۰۰۰ ؋')
      is('اصلاح اول: مبلغ قبلی ← تازه و دلیل', pay[1].detail, '۲٬۰۰۰ ؋ ← ۱٬۵۰۰ ؋ — دلیل: رقم اشتباه')
      is('اصلاح دوم: تاریخ عوض شد', pay[2].detail?.includes('تاریخ') && pay[2].detail?.endsWith('دلیل: تاریخ اشتباه'), true)
      is('اصلاح اول: همان روز — خط تاریخ نمی‌آید', pay[1].detail?.includes('تاریخ'), false)
      // اگر سند اول در این موبایل نیست، مبلغش از correctionPrevious می‌آید
      const alone = paymentHistory([p3], 'پول دریافت شد')
      is('بدون سند قبلی هم مبلغ اول معلوم است', `${alone[0].detail} ${alone[0].at}`, '۱٬۵۰۰ ؋ 1000')
      const deleted = paymentHistory([{ uuid: 'x', date: 1, amount: 300, deleted: true, deletedAt: 9, deletedBy: 'مالک' } as unknown as Payment], 'پول دریافت شد')
      is('حذف با چه کسی و کی', `${deleted[1].title} ${deleted[1].by} ${deleted[1].at}`, 'حذف شد — اثر پول و قرض برعکس شد مالک 9')
    }
  },
  {
    name: 'پول اضافه در فروش — صندوق فقط مجموع را می‌گیرد',
    run: async () => {
      const vId = await makeVariant({ purchasePrice: 500 })
      await setOpeningStock(vId, 5)
      // مشتری ۱٬۰۰۰ داد برای فروش ۹۰۰ و ۱۰۰ پس گرفت — ثبت ۱٬۰۰۰ صندوق را ۱۰۰ بیشتر از پول واقعی نشان می‌داد
      await throws('فروش با پول بیشتر از مجموع رد می‌شود', () => addSale(sell(vId, 1, 900, { paid: 1000 })))
      eq('فروش ردشده گدام را کم نکرد', await stockOf(vId), 5)
      eq('فروش ردشده صندوق را تغییر نداد', await cashBalance(), 0)
      eq('هیچ فروشی ثبت نشد', await db.sales.count(), 0)
      await addSale(sell(vId, 1, 900, { paid: 900 }))
      eq('پول پوره: صندوق ۹۰۰', await cashBalance(), 900)
      eq('گدام یک جوره کم شد', await stockOf(vId), 4)
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
      // فروش‌های قدیمی که پیش از این قانون ثبت شده‌اند فقط نشان داده می‌شوند
      const old = [
        { id: 1, date: 1, total: 900, paid: 1000, customerName: 'احمد' },
        { id: 2, date: 2, total: 900, paid: 900 },
        { id: 3, date: 3, total: 500, paid: 2000, deleted: true },
        { id: 4, date: 4, total: 0, paid: 700, lenderAction: 'x' }
      ] as unknown as Sale[]
      const found = overpaidSales(old)
      eq('فقط یک فروش قدیمی پول اضافه دارد', found.length, 1)
      eq('اضافه = ثبت‌شده − مجموع', found[0].extra, 100)
    }
  },
  {
    name: 'پول آماده و صفحه‌کلید پول',
    run: async () => {
      // پوره، بعد نوت‌های گرد بعدی — هیچ‌کدام کمتر از مجموع نیست
      is('۹۰۰ → پوره، ۱٬۰۰۰، ۲٬۰۰۰', quickCashOptions(900).join(','), '900,1000,2000')
      is('۱٬۲۵۰ → ۱٬۳۰۰، ۱٬۵۰۰، ۲٬۰۰۰', quickCashOptions(1250).join(','), '1250,1300,1500,2000')
      is('گرد تکراری فقط یک بار', quickCashOptions(3800).join(','), '3800,4000,5000')
      is('مجموع گرد: فقط هزار بعدی', quickCashOptions(1000).join(','), '1000,2000')
      is('مجموع صفر: هیچ پیشنهاد', quickCashOptions(0).length, 0)
      is('افغانی صحیح', quickCashOptions(899.6)[0], 900)
      // اولین کلید پیشنهاد را عوض می‌کند؛ بعد رقم‌ها پشت هم می‌آیند
      is('کلید اول جای پیشنهاد را می‌گیرد', keypadPress('900', '1', true), '1')
      is('۰۰۰', keypadPress('1', '000', false), '1000')
      is('پاک کردن یک رقم', keypadPress('1000', 'back', false), '100')
      is('پاک کردن روی پیشنهاد همه را پاک می‌کند', keypadPress('900', 'back', true), '')
      is('صفر اول حذف می‌شود', keypadPress('0', '5', false), '5')
      is('بیشتر از ۹ رقم پذیرفته نمی‌شود', keypadPress('123456789', '1', false), '123456789')
      is('رقم دری موجود هم رقم حساب می‌شود', keypadPress('۹۰۰', '1', false), '9001')
    }
  },
  {
    name: 'مفاد هر جنس، زیان فروش زیر قیمت و روزهای باقی ماه',
    run: async () => {
      const none = new Set<string>()
      const l = (productName: string, qty: number, unitPrice: number, unitCost: number) => ({ variantId: 1, productName, size: '40', color: 'سیاه', qty, unitPrice, unitCost })
      const sales = [
        // کوهستان: 3×(900−500)=1,200؛ بامیان: 1×(1,500−1,000)=500؛ تخفیف 100 به نسبت 2,700/1,500 → 64 و 36
        { date: 1, saleType: 'retail', lines: [l('کوهستان', 3, 900, 500), l('بامیان', 1, 1500, 1000)], total: 4100, paid: 4100, discount: 100 },
        // سندل زیر قیمت: 2×(400−600) = −400
        { date: 2, saleType: 'retail', lines: [l('سندل', 2, 400, 600)], total: 800, paid: 800 },
        { date: 3, saleType: 'retail', lines: [l('حذف', 9, 900, 1)], total: 8100, paid: 8100, deleted: true }
      ] as unknown as Sale[]
      const rows = productProfits({ sales, variants: [], readyTradeUuids: none, readyReceiptUuids: none })
      is('ترتیب از بیشترین مفاد', rows.map((r) => r.name).join('،'), 'کوهستان،بامیان،سندل')
      eq('کوهستان پس از سهم تخفیف', rows[0].profit, 1200 - 64)
      eq('بامیان پس از سهم تخفیف', rows[1].profit, 500 - 36)
      eq('سندل زیان', rows[2].profit, -400)
      eq('جمع مفاد اجناس = مفاد فروش', rows.reduce((s, r) => s + r.profit, 0),
        profitSummary({ sales, returns: [], expenses: [], variants: [], readyTradeUuids: none, readyReceiptUuids: none }).salesProfit)
      eq('درصد مفاد سندل', rows[2].margin, -50)
      eq('بدون زیان', lossPerPair(900, 500), 0)
      eq('زیان هر جوړه', lossPerPair(400, 600), 200)
      // ۶ میزان ۱۴۰۵؛ میزان ۳۰ روز است → با امروز ۲۵ روز
      eq('روزهای باقی میزان', daysLeftInMonth(new Date(2026, 8, 28, 15).getTime()), 25)
      eq('روز آخر ماه یک روز', daysLeftInMonth(new Date(2026, 9, 22, 20).getTime()), 1)
    }
  },
  {
    name: '«این ماه»، «ماه گذشته» و «امسال» — از اول ماه و اول حمل هجری شمسی، نه میلادی',
    run: async () => {
      // ۶ میزان ۱۴۰۵ = ۲۸ سپتامبر ۲۰۲۶؛ اول میزان = ۲۳ سپتامبر، اول سنبله = ۲۳ اگست
      const mid = new Date(2026, 8, 28, 15, 30).getTime()
      const start = startOfMonth(mid)
      eq('اول میزان، نیمه‌شب محلی', start, new Date(2026, 8, 23).getTime())
      const parts = jalaliDateParts(start)
      eq('روز اول ماه', parts.d, 1)
      eq('همان ماه میزان', parts.m, 7)
      eq('روز اول خودش شروع ماه است', startOfMonth(start), start)
      eq('ماه گذشته = اول سنبله', startOfMonth(start - 1), new Date(2026, 7, 23).getTime())
      // سال‌گذر: ۱۰ حمل ۱۴۰۶ (۳۰ مارچ ۲۰۲۷) → اول حمل (۲۱ مارچ ۲۰۲۷)
      eq('اول حمل', startOfMonth(new Date(2027, 2, 30, 9).getTime()), new Date(2027, 2, 21).getTime())
      // ماه آخر سال: ۲۹ حوت → اول حوت
      is('آخر حوت هنوز حوت است', jalaliDateParts(startOfMonth(new Date(2027, 2, 20, 9).getTime())).m, 12)
      // هر روز ۴۰۰ روز پشت‌هم: شروع ماه روز اول همان ماه باشد و هرگز بعد از خود روز نیاید
      let bad = 0
      for (let i = 0; i < 400; i++) {
        const day = new Date(2026, 0, 1 + i, 13).getTime()
        const s0 = startOfMonth(day), p0 = jalaliDateParts(s0), pd = jalaliDateParts(day)
        if (p0.d !== 1 || p0.m !== pd.m || p0.y !== pd.y || s0 > day || new Date(s0).getHours() !== 0) bad++
      }
      eq('۴۰۰ روز پشت‌هم درست', bad, 0)
      // «امسال» از ۱ حمل: ۶ میزان ۱۴۰۵ → ۱ حمل ۱۴۰۵ = ۲۱ مارچ ۲۰۲۶
      eq('امسال از اول حمل', startOfYear(mid), new Date(2026, 2, 21).getTime())
      eq('اول حمل خودش شروع سال است', startOfYear(new Date(2026, 2, 21).getTime()), new Date(2026, 2, 21).getTime())
      eq('آخر حوت هنوز سال قبل است', startOfYear(new Date(2026, 2, 20, 23).getTime()), new Date(2025, 2, 21).getTime())
      eq('جنوری در سال شمسی قبلی است', startOfYear(new Date(2027, 0, 15).getTime()), new Date(2026, 2, 21).getTime())
      let badYear = 0
      for (let i = 0; i < 800; i++) {
        const day = new Date(2025, 0, 1 + i, 13).getTime()
        const y0 = startOfYear(day), p0 = jalaliDateParts(y0)
        if (p0.m !== 1 || p0.d !== 1 || p0.y !== jalaliDateParts(day).y || y0 > day || new Date(y0).getHours() !== 0) badYear++
      }
      eq('۸۰۰ روز پشت‌هم: سال درست', badYear, 0)
      const pm = periodBounds('prevMonth')
      eq('ماه گذشته از اول ماه قبلی', pm.from, startOfMonth(startOfMonth() - 1))
      eq('ماه گذشته تا پیش از اول این ماه', pm.to, startOfMonth() - 1)
    }
  },
  {
    name: 'مفاد خالص و هشدار مصرف — همان فورمول راپور، با عددهای حساب‌شده به دست',
    run: async () => {
      const none = new Set<string>()
      const line = (qty: number, unitPrice: number, unitCost: number) => ({ variantId: 1, productName: 'بوت', size: '40', color: 'سیاه', qty, unitPrice, unitCost })
      const sales = [
        { date: 1, saleType: 'retail', lines: [line(2, 900, 500)], total: 1800, paid: 1800 },
        { date: 2, saleType: 'retail', lines: [line(1, 1500, 1000)], total: 1400, paid: 400, discount: 100 },
        { date: 3, saleType: 'retail', lines: [line(5, 900, 500)], total: 4500, paid: 4500, deleted: true },
        { date: 4, saleType: 'wholesale', lines: [], directLines: [{ lineUuid: 'l', productName: 'x', size: '1', color: 'c', qty: 1, unitCost: 100, unitPrice: 300 }], directTrade: { uuid: 't-not-ready', revision: 'r', counterpartUuid: 'p', status: 'active' }, total: 300, paid: 0 }
      ] as unknown as Sale[]
      const returns = [{ date: 5, kind: 'customer', partyId: 1, partyName: 'x', lines: [line(1, 900, 500)], amount: 900 }] as unknown as ReturnDoc[]
      const expenses = [
        { date: 1, categoryName: 'ترانسپورت', amount: 300, type: 'business' },
        { date: 2, categoryName: 'برق', amount: 100, type: 'business' },
        { date: 2, categoryName: 'ترانسپورت', amount: 50, type: 'business' },
        { date: 3, categoryName: 'خانه', amount: 5000, type: 'home' },
        { date: 3, categoryName: 'برق', amount: 999, type: 'business', shopClosed: true },
        { date: 3, categoryName: 'برق', amount: 777, type: 'business', deleted: true }
      ] as unknown as Expense[]
      const p = profitSummary({ sales, returns, expenses, variants: [], readyTradeUuids: none, readyReceiptUuids: none })
      // فروش: (2×900 + 1500) − (2×500 + 1000) − 100 = 1,200؛ برگشتی: 900 − 500 = 400؛ ناخالص 800
      eq('مجموع فروش', p.salesTotal, 3200)
      eq('مفاد فروش', p.salesProfit, 1200)
      eq('مفاد برگشتی', p.returnedProfit, 400)
      eq('مفاد ناخالص', p.grossProfit, 800)
      // مصارف تجارت: 300 + 100 + 50 — نه خانه، نه روز بسته، نه حذف‌شده
      eq('مصارف تجارت', p.businessExpenses, 450)
      eq('مفاد خالص', p.netProfit, 350)
      is('بزرگ‌ترین کتگوری', p.expenseCategories[0].name, 'ترانسپورت')
      eq('ترانسپورت یکجا', p.expenseCategories[0].amount, 350)
      eq('فروش مستقیم آماده‌نشده حساب نمی‌شود', profitSummary({ sales, returns: [], expenses: [], variants: [], readyTradeUuids: new Set(['t-not-ready']), readyReceiptUuids: none }).salesProfit, 1400)

      const fmt = (n: number) => String(n)
      const base = (businessExpenses: number, grossProfit: number) => ({ ...p, businessExpenses, grossProfit, netProfit: grossProfit - businessExpenses, expenseCategories: [{ name: 'ترانسپورت', amount: businessExpenses }] })
      is('بدون افزایش هشدار ندارد', expenseAlert(base(3000, 10000), base(3000, 10000), fmt), null)
      is('افزایش ۲۰٪ هشدار ندارد', expenseAlert(base(3600, 10000), base(3000, 10000), fmt), null)
      is('افزایش کوچک‌تر از ۱٬۰۰۰ هشدار ندارد', expenseAlert(base(900, 10000), base(500, 10000), fmt), null)
      const up = expenseAlert(base(4500, 10000), base(3000, 10000), fmt)
      is('افزایش ۵۰٪ زرد', up?.level, 'warning')
      is('درصد و کتگوری در متن', Boolean(up?.text.includes('۵۰٪') && up.text.includes('ترانسپورت')), true)
      is('مصرف بیشتر از مفاد سرخ', expenseAlert(base(12000, 10000), base(3000, 10000), fmt)?.level, 'danger')
      is('بدون مصرف، مفاد منفی هشدار مصرف نیست', expenseAlert(base(0, -500), base(0, 0), fmt), null)
    }
  },
  {
    name: '«از کجا آمد» — جمع سطرهای هر کارت خانه دقیقاً برابر همان عدد کارت',
    run: async () => {
      // داده‌های عمداً گوناگون: سند حذف‌شده، شریک، قرض‌دهنده، صراف، طلب منفی، چند صندوق
      const c1 = await db.customers.add({ name: 'الف', type: 'retail', balance: 1200 })
      await db.customers.add({ name: 'ب', type: 'retail', balance: 300, bookPage: '۱۲' })
      await db.customers.add({ name: 'پیشکی', type: 'retail', balance: -500 })
      await db.customers.add({ name: 'حذف‌شده', type: 'retail', balance: 9999, deleted: true })
      await db.suppliers.bulkAdd([
        { name: 'تأمین', balance: 4000 }, { name: 'صراف', kind: 'sarraf', balance: 700 },
        { name: 'قرض‌دهنده', kind: 'lender', balance: 10000 }, { name: 'شریک', kind: 'partner', balance: 50000 },
        { name: 'پیشکی نزد ما', balance: -300 }, { name: 'حذف', balance: 8000, deleted: true }
      ])
      const pid = await db.products.add({ name: 'کوهستان', createdAt: 1 })
      await db.variants.bulkAdd([
        { productId: pid, size: '40', color: 'سیاه', stockQty: 5, purchasePrice: 500, retailPrice: 0, wholesalePrice: 0 },
        { productId: pid, size: '41', color: 'سیاه', stockQty: 3, purchasePrice: 600, retailPrice: 0, wholesalePrice: 0 },
        { productId: pid, size: '42', color: 'سیاه', stockQty: 9, purchasePrice: 700, retailPrice: 0, wholesalePrice: 0, deleted: true }
      ])
      await db.cashMovements.bulkAdd([
        { date: 1, type: 'capitalIn', amount: 5000 }, { date: 2, type: 'transfer', amount: -2000, box: 'دکان' },
        { date: 2, type: 'transfer', amount: 2000, box: 'خانه' }, { date: 3, type: 'capitalIn', amount: 777, deleted: true }
      ])
      const [variants, movements, customers, suppliers, purchases, products] = await Promise.all([
        db.variants.toArray(), db.cashMovements.toArray(), db.customers.toArray(), db.suppliers.toArray(), db.purchases.toArray(), db.products.toArray()
      ])
      const n = computeNetWorth({ variants, movements, customers, suppliers, purchases })
      const receivables = explainReceivables(customers)
      const cash = explainCash(movements)
      const stock = explainStock(products, variants)
      const payables = explainPayables(suppliers)
      eq('طلب = کارت', receivables.total, n.receivables)
      eq('طلب = جمع سطرها', receivables.rows.reduce((s, r) => s + r.amount, 0), n.receivables)
      is('بزرگ‌ترین قرضدار اول', receivables.rows[0].key, `c${c1}`)
      eq('صندوق = کارت', cash.total, n.cash)
      eq('صندوق = جمع جاها', cash.rows.reduce((s, r) => s + r.amount, 0), n.cash)
      eq('خانه جدا دیده شود', cash.rows.find((r) => r.label === 'خانه')?.amount ?? 0, 2000)
      eq('جوړه = کارت', stock.total, n.pairs)
      eq('ارزش = ارزش گدام', stock.value, n.stock)
      eq('جوړه = جمع اجناس', stock.rows.reduce((s, r) => s + r.amount, 0), n.pairs)
      eq('ارزش = جمع اجناس', stock.rows.reduce((s, r) => s + (r.value ?? 0), 0), n.stock)
      eq('قرض ما = کارت', payables.total, n.payables)
      eq('قرض ما = جمع سطرها', payables.rows.reduce((s, r) => s + r.amount, 0), n.payables)
      eq('قرض از اشخاص جدا = loans', payables.loans.total, n.loans)
      is('شریک در قرض نیست', payables.rows.concat(payables.loans.rows).some((r) => r.label === 'شریک'), false)
    }
  },
  {
    name: 'کرایه در فروش معطل — قبل از ثبت محفوظ و بدون اثر حسابداری',
    run: async () => {
      const drafts = await import('../src/lib/saleDrafts')
      const shipping = { total: 500, customerShare: 300, received: 100, date: Date.now(), box: SHOP_BOX, note: 'کرایه آزمایشی' }
      const input = { saleType: 'wholesale' as const, lines: [{ variantId: 1, productName: 'بوت', size: '40', color: 'سیاه', qty: 1, unitPrice: 800 }], paidStr: '', paidTouched: false, discountStr: '', promise: '', bookPage: '', shipping }
      const saved = drafts.saveSaleDraft(input)
      is('کرایه در پیش‌نویس معطل محفوظ', drafts.readSaleDrafts().find(x => x.id === saved.id)?.shipping?.note, shipping.note)
      drafts.writeWorkingSale(input)
      eq('سهم کرایه در نشست جاری محفوظ', drafts.readWorkingSale()?.shipping?.customerShare ?? -1, 300)
      eq('پیش‌نویس کرایه پول را تغییر نداد', await cashBalance(), 0)
      eq('پیش‌نویس هیچ سند حسابداری نساخت', await db.payments.count(), 0)
      drafts.deleteSaleDraft(saved.id)
      drafts.clearWorkingSale()
    }
  },
  {
    name: 'فروش همراه کرایه — شکست کرایه فروش و گدام را هم برگرداند',
    run: async () => {
      const cId = await newCustomer()
      const vId = await makeVariant({ purchasePrice: 200 })
      await setOpeningStock(vId, 10)
      await seedCash(100)
      const freight = { total: 500, customerShare: 300, received: 100, date: Date.now() }
      await throws('ثبت ناقص فروش و کرایه ممنوع', () => shippingOps.addSaleWithShipping(
        sell(vId, 2, 300, { saleType: 'wholesale', customerId: cId, paid: 0 }), freight))
      eq('فروش ناکام ذخیره نشد', await db.sales.count(), 0)
      eq('کرایه ناکام ذخیره نشد', await db.payments.count(), 0)
      eq('گدام فروش ناکام برگردانده شد', await stockOf(vId), 10)
      eq('صندوق فروش ناکام تغییر نکرد', await cashBalance(), 100)
      const saleId = await shippingOps.addSaleWithShipping(sell(vId, 2, 300, { saleType: 'wholesale', customerId: cId }), freight)
      eq('فروش و کرایه با هم ثبت شد', await db.sales.count(), 1)
      eq('خالص صندوق فروش و کرایه', await cashBalance(), 300)
      eq('قرض فقط باقی کرایه است', (await db.customers.get(cId))!.balance, 200)
      eq('گدام فقط دو جوره کم شد', await stockOf(vId), 8)
      is('فروش قابل مراجعه است', !!(await db.sales.get(saleId)), true)
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'حالت‌های کرایه و ورودی نامعتبر — صندوق انتخابی و سهم صفر درست باشد',
    run: async () => {
      const cId = await newCustomer()
      const vId = await makeVariant({ purchasePrice: 200 })
      await setOpeningStock(vId, 10)
      await db.cashMovements.add({ date: Date.now(), type: 'capitalIn', amount: 2000, box: 'صندوق دیگر' })
      const saleId = await addSale(sell(vId, 2, 300, { saleType: 'wholesale', customerId: cId, paid: 0 }))
      for (const [share, receipt, debt, expense] of [[0, 0, 0, 500], [500, 0, 500, 0], [500, 500, 0, 0]]) {
        const id = await shippingOps.addSaleShipping(saleId, { total: 500, customerShare: share, received: receipt, date: Date.now(), box: 'صندوق دیگر' })
        eq('باقی قرض مشتری در هر حالت', (await db.customers.get(cId))!.balance, 600 + debt)
        eq('مفاد پس از سهم دکان', await profitAndLoss(), 200 - expense)
        eq('کرایه فقط از صندوق انتخابی رفت', await cashBalance('صندوق دیگر'), 1500 + receipt)
        eq('صندوق دکان دست نخورد', await cashBalance(SHOP_BOX), 0)
        await shippingOps.cancelSaleShipping(id, 'پایان حالت آزمایشی')
        eq('لغو صندوق انتخابی را برگرداند', await cashBalance('صندوق دیگر'), 2000)
      }
      const base = { total: 500, customerShare: 0, received: 0, date: Date.now(), box: 'صندوق دیگر' }
      const count = await db.payments.count()
      for (const date of [0, NaN, Infinity, 9e15]) await throws('تاریخ نامعتبر رد شد', () => shippingOps.addSaleShipping(saleId, { ...base, date }))
      await throws('سهم نامعتبر رد شد', () => shippingOps.addSaleShipping(saleId, { ...base, customerShare: 501 }))
      const retail = await addSale(sell(vId, 1, 300, { saleType: 'retail', customerId: cId, paid: 0 }))
      await throws('کرایه عمده روی فروش پرچون ثبت نشود', () => shippingOps.addSaleShipping(retail, base))
      await db.customers.update(cId, { deleted: true })
      await throws('مشتری حذف‌شده رد شد', () => shippingOps.addSaleShipping(saleId, base))
      eq('ورودی نامعتبر هیچ سندی نساخت', await db.payments.count(), count)
    }
  },
  {
    name: 'کرایه در دستگاه دوم — شناسه محلی متفاوت، اصلاح همزمان و بازپخش تکراری',
    run: async () => {
      const tables = ['products', 'variants', 'customers', 'sales', 'payments', 'expenses', 'cashMovements', 'adjustments'] as const
      const snapshot = async () => {
        const rows: Array<{ table: typeof tables[number]; uuid: string; deleted: boolean; data: Record<string, unknown> }> = []
        for (const table of tables) for (const row of await db.table(table).toArray()) {
          rows.push({ table, uuid: row.uuid, deleted: !!row.deleted, data: await encodeRefs(table, row) })
        }
        return rows
      }
      const cId = await newCustomer()
      const cUuid = (await db.customers.get(cId))!.uuid!
      const vId = await makeVariant({ purchasePrice: 200 })
      await setOpeningStock(vId, 10)
      await seedCash(2000)
      const saleId = await addSale(sell(vId, 2, 300, { saleType: 'wholesale', customerId: cId, paid: 0 }))
      const input = { total: 500, customerShare: 300, received: 100, date: Date.now() }
      const oldId = await shippingOps.addSaleShipping(saleId, input)
      const oldUuid = (await db.payments.get(oldId))!.uuid!
      const initial = await snapshot()
      const aId = await shippingOps.correctSaleShipping(oldId, { ...input, total: 600, customerShare: 600, received: 200, reason: 'نسخه الف' })
      const aUuid = (await db.payments.get(aId))!.uuid!
      const winner = await snapshot()
      await fresh()
      await newCustomer('حساب محلی آزمایشی')
      await makeVariant()
      for (const row of initial) await applyRemoteRow(row.table, row)
      const localCustomer = (await db.customers.where('uuid').equals(cUuid).first())!
      is('شناسه محلی مشتری متفاوت است', localCustomer.id !== cId, true)
      eq('قرض بعد از دریافت اولیه', localCustomer.balance, 800)
      const localOld = (await db.payments.where('uuid').equals(oldUuid).first())!
      is('پرداخت به مشتری همین دستگاه وصل شد', localOld.partyId, localCustomer.id)
      const bId = await shippingOps.correctSaleShipping(localOld.id!, { ...input, total: 600, customerShare: 500, received: 200, reason: 'نسخه ب' })
      is('اصلاح همزمان همان شناسه را ساخت', (await db.payments.get(bId))!.uuid, aUuid)
      const masterWinner = winner.find((row) => row.table === 'payments' && row.uuid === aUuid)!
      await applyRemoteRow('payments', masterWinner)
      await throws('اصلاح در دریافت نیمه‌کاره متوقف شود', () => shippingOps.cancelSaleShipping(bId, 'آزمایش دریافت ناقص'))
      for (let repeat = 0; repeat < 2; repeat++) for (const row of winner) await applyRemoteRow(row.table, row)
      eq('قرض نسخه برنده فقط یکبار حساب شد', (await db.customers.get(localCustomer.id!))!.balance, 1000)
      eq('مصرف نسخه برنده صفر است', await profitAndLoss(), 200)
      eq('صندوق با بازپخش دوباره تغییر نکرد', await cashBalance(), 1600)
      await shippingOps.cancelSaleShipping(bId, 'لغو از دستگاه دوم')
      eq('لغو دستگاه دوم قرض کرایه را برداشت', (await db.customers.get(localCustomer.id!))!.balance, 600)
      eq('لغو با پیوند جهانی صندوق را درست برگرداند', await cashBalance(), 2000)
      is('حساب دستگاه دوم سالم است', (await runIntegrityCheck()).mismatches.length, 0)
      await fresh()
      for (const row of initial) await applyRemoteRow(row.table, row)
      // A new correction may arrive before the tombstone of its original.
      await applyRemoteRow('payments', masterWinner)
      const partialOld = (await db.payments.where('uuid').equals(oldUuid).first())!
      const partialCount = await db.payments.count()
      await throws('اصلاح واردشده دوباره ساخته نشود', () => shippingOps.correctSaleShipping(partialOld.id!, { ...input, reason: 'تکراری' }))
      await throws('اصل سند در دریافت ناقص لغو نشود', () => shippingOps.cancelSaleShipping(partialOld.id!, 'دریافت ناقص'))
      eq('هیچ شناسه تکراری ساخته نشد', await db.payments.count(), partialCount)
    }
  },
  {
    name: 'اصلاح و لغو کرایه — رد حساب، پرداخت بعدی مشتری و برگشت کامل حفظ شود',
    run: async () => {
      const cId = await newCustomer()
      const vId = await makeVariant({ purchasePrice: 200 })
      await setOpeningStock(vId, 10)
      await seedCash(2000)
      const saleId = await addSale(sell(vId, 2, 300, { saleType: 'wholesale', customerId: cId, paid: 0 }))
      const input = { total: 500, customerShare: 300, received: 100, date: Date.now() }
      const originalId = await shippingOps.addSaleShipping(saleId, input)
      await addPayment({ date: Date.now(), partyType: 'customer', partyId: cId, partyName: 'مشتری', amount: 50 })
      const before = await db.payments.count()
      await throws('اصلاح بدون دلیل رد شود', () => shippingOps.correctSaleShipping(originalId, { ...input, reason: '' }))
      await throws('اصلاح صندوق ناکافی کامل برگردد', () => shippingOps.correctSaleShipping(originalId, { ...input, total: 9000, reason: 'اشتباه' }))
      eq('شکست سند جدید نساخت', await db.payments.count(), before)
      eq('شکست صندوق را تغییر نداد', await cashBalance(), 1650)
      eq('شکست قرض را تغییر نداد', (await db.customers.get(cId))!.balance, 750)
      const nextId = await shippingOps.correctSaleShipping(originalId, { ...input, total: 600, customerShare: 600, received: 200, reason: 'سهم مشتری اشتباه بود' })
      const old = (await db.payments.get(originalId))!
      const next = (await db.payments.get(nextId))!
      is('اصل سند نگه داشته و باطل شد', old.deleted, true)
      is('پیوند به سند درست', old.correctedByUuid, next.uuid)
      is('پیوند به سند قبلی', next.correctionOfUuid, old.uuid)
      eq('مقدار اصلی در خلاصه حفظ شد', next.correctionPrevious!.shipping!.total, 500)
      eq('مصرف قبلی برگشت و سهم دکان صفر شد', await profitAndLoss(), 200)
      eq('قرض با پرداخت بعدی حفظ شد', (await db.customers.get(cId))!.balance, 950)
      eq('اصلاح رفت و آمد صندوق را درست نگه داشت', await cashBalance(), 1650)
      await throws('اصلاح دوباره سند قدیمی ممنوع', () => shippingOps.correctSaleShipping(originalId, { ...input, reason: 'تکراری' }))
      await shippingOps.cancelSaleShipping(nextId, 'کرایه اشتباه ثبت شده بود')
      await shippingOps.cancelSaleShipping(nextId, 'تکرار دکمه')
      eq('لغو کرایه پرداخت بعدی را پس نگرفت', (await db.customers.get(cId))!.balance, 550)
      eq('لغو فقط خروج خالص کرایه را برگرداند', await cashBalance(), 2050)
      eq('مفاد فقط همان فروش است', await profitAndLoss(), 200)
      eq('گدام در اصلاح و لغو دست نخورد', await stockOf(vId), 8)
      is('دلیل لغو نگه داشته شد', (await db.payments.get(nextId))!.cancelledReason, 'کرایه اشتباه ثبت شده بود')
      is('حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'ثبت کرایه — صندوق و قرض و مصرف اتمی، بدون تغییر جنس',
    run: async () => {
      const cId = await newCustomer()
      const vId = await makeVariant({ purchasePrice: 200 })
      await setOpeningStock(vId, 10)
      await seedCash(2000)
      const saleId = await addSale(sell(vId, 2, 300, { saleType: 'wholesale', customerId: cId, paid: 0 }))
      const id = await shippingOps.addSaleShipping(saleId, { total: 500, customerShare: 300, received: 100, date: Date.now(), box: SHOP_BOX })
      const doc = (await db.payments.get(id))!
      eq('قرض کفش و باقی کرایه', (await db.customers.get(cId))!.balance, 800)
      eq('صندوق پس از کرایه و دریافت', await cashBalance(), 1600)
      eq('مفاد کفش منهای فقط سهم دکان', await profitAndLoss(), 0)
      eq('گدام فقط بابت فروش کم شد', await stockOf(vId), 8)
      eq('دفتر مشتری با قرض برابر', await customerLedgerEnd(cId), 800)
      const shippingRow = buildCustomerLedger([], [doc], [])[0]
      is('عنوان کرایه با قرض قبلی اشتباه نشود', shippingRow.label, 'کرایهٔ بار')
      is('جزئیات سهم و دریافت در دفتر دیده شود', shippingRow.note?.includes('دریافت نقدی'), true)
      eq('دفتر صندوق برابر', await cashLedgerEnd(), 1600)
      is('پیوند فروش با شناسه پایدار', doc.shipping!.saleUuid, (await db.sales.get(saleId))!.uuid)
      const expense = (await db.expenses.filter((e) => e.shippingPaymentUuid === doc.uuid).first())!
      eq('مصرف فقط سهم دکان', expense.amount, 200)
      await throws('حذف تنها نیمه پرداخت ممنوع', () => deletePayment(id))
      await throws('حذف تنها نیمه مصرف ممنوع', () => deleteExpense(expense.id!))
      await throws('حذف فروش دارای کرایه نیاز به بررسی دارد', () => deleteSale(saleId))
      eq('رد حذف اثری بر گدام ندارد', await stockOf(vId), 8)
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
      const count = await db.payments.count()
      await throws('صندوق ناکافی همه تغییرات را رد کند', () => shippingOps.addSaleShipping(saleId, { total: 3000, customerShare: 3000, received: 0, date: Date.now() }))
      eq('سند ناکام ذخیره نشده', await db.payments.count(), count)
      eq('قرض پس از شکست همان است', (await db.customers.get(cId))!.balance, 800)
      eq('صندوق پس از شکست همان است', await cashBalance(), 1600)
    }
  },
  {
    name: 'کرایهٔ بار — سهم مشتری، مصرف دکان و دریافت نقدی جدا و متوازن باشد',
    run: async () => {
      const customer = calculateShipping({ total: 500, customerShare: 500, received: 0 })
      eq('تمام کرایه قرض مشتری', customer.customerDebt, 500)
      eq('کرایه مشتری مصرف دکان نیست', customer.shopExpense, 0)
      eq('صندوق تمام کرایه را داده', customer.cashDelta, -500)
      const shop = calculateShipping({ total: 500, customerShare: 0, received: 0 })
      eq('تمام کرایه مصرف دکان', shop.shopExpense, 500)
      eq('سهم دکان قرض مشتری ندارد', shop.customerDebt, 0)
      const split = calculateShipping({ total: 500, customerShare: 300, received: 100 })
      eq('باقی قرض کرایه', split.customerDebt, 200)
      eq('سهم مصرف دکان', split.shopExpense, 200)
      eq('خروج خالص صندوق پس از دریافت', split.cashDelta, -400)
      eq('توازن صندوق و قرض و مصرف', -split.cashDelta, split.customerDebt + split.shopExpense)
      const paid = calculateShipping({ total: 500, customerShare: 500, received: 500 })
      eq('تسویه کامل کرایه قرض نمی‌سازد', paid.customerDebt, 0)
      eq('تسویه کامل اثر خالص صندوق ندارد', paid.cashDelta, 0)
      const rounded = calculateShipping({ total: 500.6, customerShare: 300.4, received: 99.6 })
      eq('کرایه به افغانی صحیح', rounded.total, 501)
      eq('مصرف از تفاضل مبلغ‌های گرد شده', rounded.shopExpense, 201)
      eq('دریافت به افغانی صحیح', rounded.received, 100)
      for (const input of [
        { total: 0, customerShare: 0, received: 0 },
        { total: 0.1, customerShare: 0, received: 0 },
        { total: -10, customerShare: 0, received: 0 },
        { total: 500, customerShare: -1, received: 0 },
        { total: 500, customerShare: 501, received: 0 },
        { total: 500, customerShare: 300, received: 301 },
        { total: 500, customerShare: 300, received: -1 },
        { total: NaN, customerShare: 0, received: 0 },
        { total: 500, customerShare: Infinity, received: 0 },
        { total: 500, customerShare: 300, received: NaN },
        { total: Number.MAX_SAFE_INTEGER + 1, customerShare: 0, received: 0 }
      ]) await throws('کرایه یا سهم نامعتبر رد شود', async () => calculateShipping(input))
    }
  },
  {
    name: 'تقویم مصارف — ماه و روز واقعی هجری شمسی را بسازد',
    run: async () => {
      const now = new Date(2026, 7, 24, 12).getTime()
      const today = jalaliDateParts(now)
      const month = jalaliMonthWindow(now)
      eq('۲۴ آگست ۲۰۲۶ روز دوم سنبله است', today.d, 2)
      eq('ماه سنبله است', today.m, 6)
      eq('سال ۱۴۰۵ است', today.y, 1405)
      eq('ماه سنبله ۳۱ روز دارد', month.days.length, 31)
      eq('اولین خانه روز ۱ هجری شمسی است', jalaliDateParts(month.days[0]).d, 1)
      eq('آخرین خانه روز ۳۱ هجری شمسی است', jalaliDateParts(month.days[30]).d, 31)
      is('عنوان ماه سنبله را دارد', month.label.includes('سنبله'), true)
      let oldMonthsValid = true
      for (let offset = -240; offset <= 0; offset++) {
        const window = jalaliMonthWindow(now, offset)
        oldMonthsValid =
          oldMonthsValid &&
          window.days.length >= 29 &&
          window.days.length <= 31 &&
          jalaliDateParts(window.days[0]).d === 1 &&
          jalaliDateParts(window.days[window.days.length - 1]).m === window.month
      }
      is('بیست سال ماه‌های قبلی مرز کامل دارد', oldMonthsValid, true)
    }
  },
  {
    name: 'فروش معطل — فقط پیش‌نویس محلی است و هیچ اثر مالی ندارد',
    run: async () => {
      localStorage.removeItem('epr_sale_drafts_v1')
      const input = {
        saleType: 'retail' as const,
        customerId: undefined,
        lines: [{ variantId: 7, productName: 'بوت ساده', size: '42', color: 'سیاه', qty: 2, unitPrice: 900 }],
        paidStr: '',
        paidTouched: false,
        discountStr: '۱۰۰',
        promise: '',
        bookPage: ''
      }

      const first = saveSaleDraft(input)
      eq('یک پیش‌نویس ذخیره شد', readSaleDrafts().length, 1)
      eq('مجموع با تخفیف فارسی درست است', saleDraftTotal(first), 1700)
      eq('هیچ فروش واقعی ساخته نشد', await db.sales.count(), 0)
      eq('هیچ سند صندوق ساخته نشد', await db.cashMovements.count(), 0)

      const updated = saveSaleDraft({ ...input, lines: [{ ...input.lines[0], qty: 3 }] }, first)
      is('ویرایش همان شناسه را نگه می‌دارد', updated.id, first.id)
      eq('ویرایش پیش‌نویس تکثیر نمی‌شود', readSaleDrafts().length, 1)
      eq('مجموع ویرایش‌شده درست است', saleDraftTotal(updated), 2600)

      deleteSaleDraft(first.id)
      eq('حذف محلی پیش‌نویس کار می‌کند', readSaleDrafts().length, 0)
      eq('بعد از حذف هم فروش واقعی ساخته نشد', await db.sales.count(), 0)
    }
  },
  {
    name: 'حد خرید کارتنی — همهٔ رنگ‌ها و سایزهای یک جنس یکجا حساب شود',
    run: async () => {
      const product: Product = { id: 1, name: 'بوت چرمی', pairsPerCarton: 8, reorderAtCartons: 1, createdAt: 1 }
      const make = (size: string, color: string, stockQty: number): Variant => ({
        id: Number(size) + (color === 'سیاه' ? 0 : 100),
        productId: 1,
        size,
        color,
        stockQty,
        purchasePrice: 500,
        retailPrice: 900,
        wholesalePrice: 800,
        lowStock: 2
      })

      const nine = productReorderInfo(product, [make('40', 'سیاه', 2), make('41', 'نصواری', 7)])
      eq('دو رنگ یکجا ۹ جفت است', nine.stockPairs, 9)
      is('بیشتر از یک کارتن هشدار ندارد', nine.needsReorder, false)

      const eight = productReorderInfo(product, [make('40', 'سیاه', 0), make('41', 'نصواری', 8)])
      is('در یک کارتن هشدار می‌دهد', eight.needsReorder, true)
      eq('حد یک کارتن ۸ جفت است', eight.thresholdPairs, 8)

      const defaultCarton = productReorderInfo({ id: 2, name: 'جنس عادی', createdAt: 1 }, [
        { ...make('42', 'سیاه', 12), id: 42, productId: 2 }
      ])
      eq('جنس قدیمی بدون تنظیم، پیش‌فرض ۱۲ جفت است', defaultCarton.pairsPerCarton, 12)
      is('پیش‌فرض در یک درجن هشدار می‌دهد', defaultCarton.needsReorder, true)
    }
  },
  {
    name: 'تنظیم ناقص سرور — حساب و همگام‌سازی در مرورگر پنهان نشود',
    run: async () => {
      await db.settings.put({ key: 'supaUrl', value: 'https://old-project.example' })
      const onlyUrl = await getServerConfig()
      is('URL تنها به پروژهٔ پیش‌فرض برمی‌گردد', onlyUrl?.url, 'https://xkvpdeguayorxzvjgpmv.supabase.co')
      is('URL تنها کلید پیش‌فرض عمومی دارد', onlyUrl?.anonKey.startsWith('sb_publishable_'), true)

      await db.settings.clear()
      await db.settings.put({ key: 'supaKey', value: 'old-incomplete-key' })
      const onlyKey = await getServerConfig()
      is('کلید تنها به پروژهٔ پیش‌فرض برمی‌گردد', onlyKey?.url, 'https://xkvpdeguayorxzvjgpmv.supabase.co')
      is('کلید تنها با کلید پیش‌فرض عمومی جایگزین می‌شود', onlyKey?.anonKey.startsWith('sb_publishable_'), true)
    }
  },
  {
    name: 'بازیابی رمز — لینک به نسخهٔ زنده برگردد، نه localhost',
    run: async () => {
      is(
        'آدرس برگشت ریشهٔ همان اپ است',
        passwordRecoveryRedirectUrl('https://najiballahhaqmal568-hub.github.io/epr/?from=login#old'),
        'https://najiballahhaqmal568-hub.github.io/epr/'
      )
      is(
        'لینک بازیابی شناخته می‌شود',
        isPasswordRecoveryUrl('https://najiballahhaqmal568-hub.github.io/epr/#access_token=test&type=recovery'),
        true
      )
      is('لینک عادی بازیابی نیست', isPasswordRecoveryUrl('https://najiballahhaqmal568-hub.github.io/epr/'), false)
    }
  },
  {
    name: 'نسخهٔ بازگردانی سرور — دستگاه کهنه پیش از ارسال پاک شود',
    run: async () => {
      is('همان دکان و همان نسخه پاک نمی‌شود', shouldResetForGeneration('shop-a', 2, 'shop-a', 2, true), false)
      is('نسخهٔ تازهٔ سرور دستگاه را پاک می‌کند', shouldResetForGeneration('shop-a', 1, 'shop-a', 2, true), true)
      is('تعویض دکان دستگاه را پاک می‌کند', shouldResetForGeneration('shop-a', 2, 'shop-b', 2, true), true)
      is('دستگاه قدیمی با سابقهٔ همگام‌سازی پاک می‌شود', shouldResetForGeneration(undefined, undefined, 'shop-a', 1, true), true)
      is('دستگاه تازه و خالی پاک‌سازی اضافی نمی‌شود', shouldResetForGeneration(undefined, undefined, 'shop-a', 1, false), false)
    }
  },
  {
    name: 'برگرداندن بکاپ مالک قبلی — حساب نو بماند و همهٔ دیتا دوباره همگام شود',
    run: async () => {
      const currentProfile = { user_id: 'new-owner', shop_id: 'new-shop', role: 'owner', name: 'مالک نو' }
      await db.settings.bulkPut([
        { key: 'supaUrl', value: 'https://new-project.supabase.co' },
        { key: 'supaKey', value: 'new-current-anon-key-1234567890' },
        { key: 'cachedProfile', value: currentProfile }
      ])
      await db.syncState.bulkPut([
        { key: 'deviceId', value: 'new-device' },
        { key: 'push:products', value: Date.now() + 100000 },
        { key: 'pull:products', value: '2099-01-01T00:00:00Z' }
      ])

      const oldBackup = JSON.stringify({
        app: 'shoeErp',
        version: 2,
        exportedAt: Date.now(),
        data: {
          products: [{ id: 1, name: 'جنس بکاپ', uuid: '11111111-1111-4111-8111-111111111111', localUpdatedAt: 1 }],
          customers: [{ id: 1, name: 'مشتری بکاپ قدیمی', type: 'retail', balance: 0 }],
          settings: [
            { key: 'supaUrl', value: 'https://old-project.supabase.co' },
            { key: 'supaKey', value: 'old-anon-key' },
            { key: 'cachedProfile', value: { user_id: 'old-owner', shop_id: 'old-shop', role: 'owner', name: 'مالک قبلی' } },
            { key: 'pinHash', value: 'old-pin-that-should-restore' }
          ]
        }
      })

      const imported = await importBackup(oldBackup)
      is('واردکردن محلی بدون ورود، موفقیت سرور نشان ندهد', imported.cloudSynced, false)

      is('آدرس سرور حساب نو ماند', (await db.settings.get('supaUrl'))?.value, 'https://new-project.supabase.co')
      is('کلید سرور حساب نو ماند', (await db.settings.get('supaKey'))?.value, 'new-current-anon-key-1234567890')
      is(
        'پروفایل مالک نو ماند',
        ((await db.settings.get('cachedProfile'))?.value as { shop_id?: string } | undefined)?.shop_id,
        currentProfile.shop_id
      )
      is('تنظیم غیرحسابی بکاپ برگشت', (await db.settings.get('pinHash'))?.value, 'old-pin-that-should-restore')
      is('نشانگر ارسال قبلی پاک شد', await db.syncState.get('push:products'), undefined)
      is('نشانگر دریافت قبلی پاک شد', await db.syncState.get('pull:products'), undefined)
      is('شناسهٔ دستگاه قبلی پاک شد', await db.syncState.get('deviceId'), undefined)
      is('بکاپ عادی برای ادغام امن نشانه‌گذاری شد', (await db.syncState.get('restorePushMode'))?.value, 'merge')
      is('جنس بکاپ برگشت', (await db.products.get(1))?.name, 'جنس بکاپ')
      const legacyCustomer = await db.customers.get(1)
      is('مشتری بکاپ قدیمی برگشت', legacyCustomer?.name, 'مشتری بکاپ قدیمی')
      is('برای ردیف قدیمی شناسهٔ همگام‌سازی ساخته شد', Boolean(legacyCustomer?.uuid), true)
      is('برای ردیف قدیمی زمان همگام‌سازی ساخته شد', Number(legacyCustomer?.localUpdatedAt) > 0, true)

      const exported = JSON.parse(await exportBackup())
      const exportedKeys = (exported.data.settings as Array<{ key: string }>).map((row) => row.key)
      is('بکاپ نو آدرس سرور را نمی‌برد', exportedKeys.includes('supaUrl'), false)
      is('بکاپ نو کلید سرور را نمی‌برد', exportedKeys.includes('supaKey'), false)
      is('بکاپ نو پروفایل مالک را نمی‌برد', exportedKeys.includes('cachedProfile'), false)
      is('نسخهٔ بکاپ نو است', exported.version, 3)
    }
  },
  {
    name: 'سال کامل دکان — دارایی = سرمایه + مفاد − برداشت',
    run: async () => {
      // سرمایهٔ نقدی دو شریک: ۱۰۰٬۰۰۰ + ۵۰٬۰۰۰
      const aId = (await db.suppliers.add({ name: 'شریک الف', balance: 0, kind: 'partner', share: 60, capital: 0 })) as number
      const bId = (await db.suppliers.add({ name: 'شریک ب', balance: 0, kind: 'partner', share: 40, capital: 0 })) as number
      await addCapital(aId, 'شریک الف', 100000)
      await addCapital(bId, 'شریک ب', 50000)

      const supId = await newSupplier()
      const vId = await makeVariant()

      // خرید ۱۰۰ جوړه × ۵۰۰ نقد، مصارف رسیدن ۵٬۰۰۰ نقد → قیمت تمام‌شده ۵۵۰
      const pid = await addPurchase(buy(supId, vId, 100, 500))
      await addLandingCost([pid], 5000, 'cash')
      eq('قیمت تمام‌شده', await costOf(vId), 550)

      // فروش ۶۰ جوړه × ۹۰۰ = ۵۴٬۰۰۰ — نقد ۴۰٬۰۰۰، قرض ۱۴٬۰۰۰
      const cId = await newCustomer()
      await addSale(sell(vId, 60, 900, { customerId: cId, customerName: 'مشتری', paid: 40000 }))

      // مرجوعی ۵ جوړه نقدی با برگشت به گدام
      await addCustomerReturn({
        date: Date.now(),
        kind: 'customer',
        partyId: cId,
        partyName: 'مشتری',
        lines: [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 5, unitPrice: 900, restock: true }],
        amount: 4500,
        settlement: 'cashRefund',
        reason: 'خراب'
      })

      // مصرف تجارت ۳٬۰۰۰، مصرف خانهٔ مالک ۲٬۰۰۰، برداشت شریک ۵٬۰۰۰
      const catId = (await db.expenseCategories.add({ name: 'کرایه' })) as number
      await addExpense({ date: Date.now(), type: 'business', categoryId: catId, categoryName: 'کرایه', amount: 3000 } as Expense)
      await addExpense({ date: Date.now(), type: 'home', categoryId: catId, categoryName: 'کرایه', amount: 2000 } as Expense, 'شریک الف')
      await addPartnerWithdrawal('شریک الف', 5000)

      const s = await settlement()
      eq('موجودی گدام', await stockOf(vId), 45)
      eq('ارزش گدام', s.stockValue, 24750)
      eq('صندوق', s.cash, 120500)
      eq('طلب از مشتری', s.receivables, 14000)
      eq('دارایی', s.assets, 159250)
      eq('برداشت‌ها و مصارف خانه/شخصی', s.wSum, 7000)
      eq('مجموع سرمایه', s.capSum, 150000)
      eq('مفاد سال (از راه دارایی)', s.yearProfit, 16250)
      eq('مفاد سال (از راه سود و زیان)', await profitAndLoss(), 16250)
      eq('برابری دقیق دو فورمول', (await profitAndLoss()) - s.yearProfit, 0)
    }
  },
  {
    name: 'میانگین وزنی قیمت خرید',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await addPurchase(buy(supId, vId, 10, 500, { paid: 0 })) // ۱۰ × ۵۰۰
      eq('بعد از خرید اول', await costOf(vId), 500)
      await addPurchase(buy(supId, vId, 10, 600, { paid: 0 })) // ۱۰ × ۶۰۰ → میانگین ۵۵۰
      eq('بعد از خرید دوم (میانگین وزنی)', await costOf(vId), 550)
      await addPurchase(buy(supId, vId, 20, 700, { paid: 0 })) // (۲۰×۵۵۰ + ۲۰×۷۰۰) ÷ ۴۰ = ۶۲۵
      eq('بعد از خرید سوم', await costOf(vId), 625)
      eq('موجودی', await stockOf(vId), 40)
    }
  },
  {
    name: 'مصارف رسیدن فقط روی جوړه‌های همان محموله می‌نشیند',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await seedCash(200000)
      await addPurchase(buy(supId, vId, 50, 400)) // محمولهٔ کهنه — بدون مصرف رسیدن
      const pid = await addPurchase(buy(supId, vId, 50, 400)) // محمولهٔ نو
      await addLandingCost([pid], 5000, 'cash') // ۱۰۰ فی جوړه روی ۵۰ جوړه
      // ۵۰ جوړه × ۴۰۰ + ۵۰ جوړه × ۵۰۰ = ۴۵٬۰۰۰ ÷ ۱۰۰ = ۴۵۰
      eq('قیمت تمام‌شدهٔ میانگین', await costOf(vId), 450)
      eq('صندوق', await cashBalance(), 200000 - 40000 - 5000)
    }
  },
  {
    name: 'یک محموله شامل چند خرید — تقسیم مساوی فی جوړه',
    run: async () => {
      const supId = await newSupplier()
      const v1 = await makeVariant()
      const v2 = await makeVariant({ size: '43' })
      await seedCash(200000)
      const p1 = await addPurchase(buy(supId, v1, 60, 500))
      const p2 = await addPurchase(buy(supId, v2, 40, 800))
      await addLandingCost([p1, p2], 10000, 'cash') // ۱۰۰ جوړه → ۱۰۰ فی جوړه
      eq('قیمت تمام‌شدهٔ جنس اول', await costOf(v1), 600)
      eq('قیمت تمام‌شدهٔ جنس دوم', await costOf(v2), 900)
      eq('صندوق', await cashBalance(), 200000 - 62000 - 10000)
    }
  },
  {
    name: 'مصارف رسیدن قرضی — پرداخت بعدی دو بار حساب نشود',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await seedCash(200000)
      const pid = await addPurchase(buy(supId, vId, 100, 500))
      await addLandingCost([pid], 5000, 'later')
      eq('قیمت تمام‌شده بلافاصله بالا می‌رود', await costOf(vId), 550)
      eq('صندوق دست‌نخورده', await cashBalance(), 150000)
      eq('مصرف رسیدن پرداخت‌نشده', landingUnpaidOf((await db.purchases.get(pid))!), 5000)

      await payLanding(pid)
      eq('صندوق بعد از پرداخت', await cashBalance(), 145000)
      eq('قیمت تمام‌شده تغییر نکند', await costOf(vId), 550)
      eq('دیگر پرداخت‌نشده‌ای نماند', landingUnpaidOf((await db.purchases.get(pid))!), 0)
    }
  },
  {
    name: 'قیمت خرید فاکتور فروش با گران‌شدن بعدی عوض نشود',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await addPurchase(buy(supId, vId, 10, 500, { paid: 0 }))
      await addSale(sell(vId, 5, 900)) // مفاد باید ۵ × ۴۰۰ = ۲٬۰۰۰ بماند
      await addPurchase(buy(supId, vId, 10, 900, { paid: 0 })) // خرید گران بعدی
      const sale = (await db.sales.toArray())[0]
      eq('قیمت خرید ثبت‌شده در فاکتور', sale.lines[0].unitCost!, 500)
      eq('مفاد فروش گذشته دست‌نخورده', (await profitAndLoss()), 2000)
    }
  },
  {
    name: 'مرجوعی مشتری مفاد را پس می‌گیرد',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await addPurchase(buy(supId, vId, 10, 500, { paid: 0 }))
      await addSale(sell(vId, 4, 900)) // مفاد ۱٬۶۰۰
      eq('مفاد پیش از مرجوعی', await profitAndLoss(), 1600)
      await addCustomerReturn({
        date: Date.now(),
        kind: 'customer',
        partyName: 'نقدی',
        lines: [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 1, unitPrice: 900, restock: true }],
        amount: 900,
        settlement: 'cashRefund',
        reason: 'خراب'
      })
      eq('مفاد بعد از مرجوعی یک جوړه', await profitAndLoss(), 1200)
      eq('جنس به گدام برگشت', await stockOf(vId), 7)
    }
  },
  {
    name: 'حذف فروش، برگشتِ متصل را هم با اثرش برمی‌گرداند',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const custId = await newCustomer('کریم')
      await seedCash(5000)
      await addPurchase(buy(supId, vId, 10, 500))
      const saleId = await addSale(sell(vId, 4, 900, { customerId: custId, customerName: 'کریم', paid: 1800 }))
      await addCustomerReturn({
        date: Date.now(),
        kind: 'customer',
        partyId: custId,
        partyName: 'کریم',
        refId: saleId,
        lines: [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 1, unitPrice: 900, restock: true }],
        amount: 900,
        settlement: 'reduceDebt',
        reason: 'اشتباه'
      })
      eq('مفاد پیش از حذف', await profitAndLoss(), 1200)
      eq('پیش‌نمایش: یک برگشت متصل', (await deleteSaleImpact(saleId))!.linkedReturns, 1)
      await deleteSale(saleId)
      eq('گدام به اندازهٔ خرید برگشت', await stockOf(vId), 10)
      eq('قرض مشتری صفر شد', (await db.customers.get(custId))!.balance, 0)
      eq('دفتر مشتری با عدد ذخیره‌شده یکی است', await customerLedgerEnd(custId), 0)
      eq('صندوق صفر شد', await cashBalance(), 0)
      eq('مفاد صفر شد', await profitAndLoss(), 0)
      eq('سند مرجوعی زنده نماند', (await db.returns.filter((r) => !r.deleted).toArray()).length, 0)
    }
  },
  {
    name: 'حذف نیمهٔ فروش تبادله، نیمهٔ مرجوعی را هم جمع می‌کند',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const custId = await newCustomer('نیاز')
      await seedCash(6000)
      await addPurchase(buy(supId, vId, 10, 500))
      const oldSaleId = await addSale(sell(vId, 2, 900, { customerId: custId, customerName: 'نیاز' }))
      await addExchange(
        {
          date: Date.now(),
          kind: 'customer',
          partyId: custId,
          partyName: 'نیاز',
          refId: oldSaleId,
          lines: [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 1, unitPrice: 900, restock: true }],
          amount: 900,
          settlement: 'cashRefund',
          reason: 'تبادله'
        },
        sell(vId, 1, 900, { customerId: custId, customerName: 'نیاز' })
      )
      eq('صندوق پس از تبادله فقط صفر شد', await cashBalance(), 2800)
      await deleteSale(oldSaleId)
      eq('گدام: خرید منهای فروش جدیدِ تبادله', await stockOf(vId), 9)
      eq('صندوق: سرمایه − خرید + فروش جدید', await cashBalance(), 1900)
      eq('مفاد: فقط فروش جدید', await profitAndLoss(), 400)
      eq('سند مرجوعی زنده نماند', (await db.returns.filter((r) => !r.deleted).toArray()).length, 0)
      eq('حساب مشتری سالم ماند', await customerLedgerEnd(custId), 0)
    }
  },
  {
    name: 'اصلاح امن رسید مشتری — مبلغ و تاریخ و صفحه درست شود',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const custId = await newCustomer('کریم')
      await seedCash(100)
      await addPurchase(buy(supId, vId, 5, 400, { paid: 0 })) // خرید قرضی
      await addSale(sell(vId, 1, 1000, { customerId: custId, customerName: 'کریم', paid: 0 })) // قرض ۱٬۰۰۰
      const r1 = await addPayment({
        date: Date.now(),
        partyType: 'customer',
        partyId: custId,
        partyName: 'کریم',
        amount: 300
      })
      eq('قرض بعد از رسید اول', (await db.customers.get(custId))!.balance, 700)
      eq('صندوق بعد از رسید اول', await cashBalance(), 400)

      const oldDate = Date.now() - 24 * 60 * 60 * 1000 // دیروز
      const pv = await previewCustomerPaymentCorrection(r1, {
        date: oldDate,
        amount: 900,
        bookPage: '۱۲',
        reason: 'مبلغ کم نوشته شده بود'
      })
      eq('پیش‌نمایش قرض بعدی', pv.accounts[0].after, 100)

      const c1id = await correctCustomerPayment(r1, { date: oldDate, amount: 900, bookPage: '۱۲', reason: 'مبلغ کم نوشته شده بود' })
      const c1 = (await db.payments.get(c1id))!
      eq('قرض بعد از اصلاح به ۹۰۰', (await db.customers.get(custId))!.balance, 100)
      eq('صندوق بعد از اصلاح به ۹۰۰', await cashBalance(), 1000)
      eq('دفتر مشتری برابر عدد ذخیره', await customerLedgerEnd(custId), 100)
      eq('تاریخ سند جایگزین', c1.date, oldDate)
      is('صفحهٔ دفتر ثبت شد', c1.bookPage, '۱۲')
      is('دلیل اصلاح ذخیره شد', c1.correctionReason, 'مبلغ کم نوشته شده بود')
      eq('خلاصهٔ سند قبلی', c1.correctionPrevious?.amount, 300)
      const r1doc = (await db.payments.get(r1))!
      eq('سند قبلی زنده نیست', r1doc.deleted, true)
      is('سند قبلی به جایگزین پیوست', r1doc.correctedByUuid, c1.uuid)
      eq('مفاد دست‌نخورده', await profitAndLoss(), 600)

      // مصرف بزرگ تا صندوق تقریباً خالی شود؛ کاهشِ بزرگِ رسید باید رد شود و همه‌چیز برگردد
      const catId = (await db.expenseCategories.add({ name: 'کرایه' })) as number
      await addExpense({ date: Date.now(), type: 'business', categoryId: catId, categoryName: 'کرایه', amount: 950 } as Expense)
      eq('صندوق پس از مصرف', await cashBalance(), 50)
      const beforeFailBal = (await db.customers.get(custId))!.balance
      await throws(
        'کاهشِ بیشتر از پول صندوق رد شود',
        () => correctCustomerPayment(c1id, { date: Date.now(), amount: 500, reason: 'اشتباه دوم' })
      )
      eq('شکست: قرض تغییری نکرد', (await db.customers.get(custId))!.balance, beforeFailBal)
      eq('شکست: صندوق تغییری نکرد', await cashBalance(), 50)
      eq('شکست: سند قبلی زنده ماند', Boolean((await db.payments.get(c1id))!.deleted), false)
      eq(
        'شکست: سند جایگزین ساخته نشد',
        (await db.payments.filter((p) => p.correctionOfUuid === c1.uuid).toArray()).length,
        0
      )

      // کاهش کوچک‌تر که صندوق می‌کشد — باید کار کند و دفتر برابر بماند
      const c2id = await correctCustomerPayment(c1id, { date: oldDate, amount: 850, reason: 'درست شد' })
      eq('قرض پس از اصلاح دوم', (await db.customers.get(custId))!.balance, 150)
      eq('صندوق پس از اصلاح دوم', await cashBalance(), 0)
      eq('دفتر مشتری باز هم برابر عدد ذخیره', await customerLedgerEnd(custId), 150)
      eq('جریان صندوق با دفتر یکی است', await cashLedgerEnd(), 0)
      is('زنجیرهٔ اصلاح ادامه یافت', (await db.payments.get(c2id))!.correctionOfUuid, c1.uuid)
      eq('مفاد با مصرف منفی شد', await profitAndLoss(), -350)
    }
  },
  {
    name: 'حذف امن مصرف مخلوط — صندوق و طلبکار برمی‌گردد',
    run: async () => {
      const catId = (await db.expenseCategories.add({ name: 'کرایه' })) as number
      const creditorId = (await db.suppliers.add({ name: 'احمد کرایه‌دار', balance: 0, kind: 'expenseCreditor' } as never)) as number
      await seedCash(5000)
      const expId = await addExpense({
        date: Date.now(), type: 'business', categoryId: catId, categoryName: 'کرایه',
        amount: 1200, cashPaid: 200, creditAmount: 1000, creditorId, creditorName: 'احمد کرایه‌دار'
      } as Expense)
      eq('صندوق پس از مصرف مخلوط', await cashBalance(), 4800)
      eq('قرض طلبکار', (await db.suppliers.get(creditorId))!.balance, 1000)
      eq('مفاد منفی شد', await profitAndLoss(), -1200)
      await deleteExpense(expId)
      eq('صندوق برگشت', await cashBalance(), 5000)
      eq('طلبکار صفر شد', (await db.suppliers.get(creditorId))!.balance, 0)
      eq('مفاد صفر شد', await profitAndLoss(), 0)
      eq('جریان صندوق با دفتر یکی است', await cashLedgerEnd(), 5000)
    }
  },
  {
    name: 'اصلاح امن مصرف — تقسیم و طلبکار عوض شود، تسویهٔ قبلی سالم بماند',
    run: async () => {
      const catId = (await db.expenseCategories.add({ name: 'کرایه' })) as number
      const aId = (await db.suppliers.add({ name: 'احمد کرایه‌دار', balance: 0, kind: 'expenseCreditor' } as never)) as number
      const bId = (await db.suppliers.add({ name: 'کریم کرایه‌دار', balance: 0, kind: 'expenseCreditor' } as never)) as number
      await seedCash(5000)
      const expId = await addExpense({
        date: Date.now(), type: 'business', categoryId: catId, categoryName: 'کرایه',
        amount: 1200, cashPaid: 200, creditAmount: 1000, creditorId: aId, creditorName: 'احمد کرایه‌دار'
      } as Expense)
      await payExpenseCreditorCash(aId, 400) // تسویهٔ جزئی: احمد ۶۰۰ می‌ماند، صندوق ۴٬۴۰۰
      eq('تسویهٔ جزئی احمد', (await db.suppliers.get(aId))!.balance, 600)

      const pv = await previewExpenseCorrection(expId, { date: Date.now(), amount: 1500, cashPaid: 300, creditorId: bId, reason: 'اشتباه بود' })
      const ahmad = pv.accounts.find((x) => x.partyId === aId)!
      const karim = pv.accounts.find((x) => x.partyId === bId)!
      eq('پیش‌نمایش: احمد به طلب ما می‌رود', ahmad.after, -400)
      eq('پیش‌نمایش: قرض جدید کریم', karim.after, 1200)
      eq('پیش‌نمایش صندوق', pv.cash[0].after, 4300)

      const c1id = await correctExpense(expId, { date: Date.now(), amount: 1500, cashPaid: 300, creditorId: bId, note: 'درست شد', reason: 'مبلغ و طلبکار اشتباه بود' })
      eq('احمد: تسویه‌اش ماند، قرضش رفت', (await db.suppliers.get(aId))!.balance, -400)
      eq('قرض کریم ثبت شد', (await db.suppliers.get(bId))!.balance, 1200)
      eq('صندوق پس از اصلاح', await cashBalance(), 4300)
      eq('مفاد با مصرف درست', await profitAndLoss(), -1500)
      const c1 = (await db.expenses.get(c1id))!
      is('دلیل اصلاح ذخیره شد', c1.correctionReason, 'مبلغ و طلبکار اشتباه بود')
      eq('خلاصهٔ سند قبلی', c1.correctionPrevious?.amount, 1200)
      eq('سند قبلی زنده نیست', (await db.expenses.get(expId))!.deleted, true)

      await throws(
        'کمبود صندوق رد شود',
        () => correctExpense(c1id, { date: Date.now(), amount: 6000, cashPaid: 5800, creditorId: bId, reason: 'غلط دوم' })
      )
      eq('شکست: قرض کریم تغییری نکرد', (await db.suppliers.get(bId))!.balance, 1200)
      eq('شکست: صندوق تغییری نکرد', await cashBalance(), 4300)
      eq('شکست: سند زنده ماند', Boolean((await db.expenses.get(c1id))!.deleted), false)

      await payExpenseCreditorCash(bId, 500)
      eq('تسویه از قرض نو کریم', (await db.suppliers.get(bId))!.balance, 700)
      eq('جریان صندوق با دفتر یکی است', await cashLedgerEnd(), 3800)
    }
  },
  {
    name: 'اصلاح خانه و شخصی — سهم ثابت، تسویه محفوظ و بدون مصرف تجارتی',
    run: async () => {
      for (const type of ['home', 'personal'] as const) {
        await fresh()
        await seedCash(5000)
        const variantId = await makeVariant({ stockQty: 7 })
        await db.suppliers.add({ name: 'مالک آزمایشی', kind: 'partner', balance: 0, capital: 5000, share: 100 })
        const aId = await db.suppliers.add({ name: 'طلبکار اول', kind: 'expenseCreditor', balance: 0 })
        const bId = await db.suppliers.add({ name: 'طلبکار دوم', kind: 'expenseCreditor', balance: 0 })
        const originalId = await addExpense({ date: Date.now(), type, categoryName: 'مصرف آزمایشی', amount: 1200, cashPaid: 200, creditAmount: 1000, creditorId: aId }, 'مالک آزمایشی')
        await payExpenseCreditorCash(aId, 400)
        const paymentsBefore = JSON.stringify(await db.payments.toArray())
        const input = { date: Date.now() - 1000, amount: 1500, cashPaid: 300, creditorId: bId, note: 'یادداشت درست', reason: 'اصلاح رقم' }
        const preview = await previewExpenseCorrection(originalId, input)
        eq('پیش‌نمایش صندوق', preview.cash[0].after, 4300)
        is('پیش‌نمایش نوع را عوض نمی‌کند', preview.replacement.type, type)
        is('پیش‌نمایش صاحب سهم را عوض نمی‌کند', preview.replacement.partnerName, 'مالک آزمایشی')
        eq('پیش‌نمایش برداشت درست', preview.replacement.drawAmount ?? 0, 1500)
        eq('پیش‌نمایش هیچ پولی تغییر نمی‌دهد', await cashBalance(), 4400)
        const correctedId = await correctExpense(originalId, input)
        const corrected = (await db.expenses.get(correctedId))!
        const original = (await db.expenses.get(originalId))!
        eq('صندوق مطابق پیش‌نمایش', await cashBalance(), 4300)
        eq('طلبکار قبلی طلب ما شد', (await db.suppliers.get(aId))!.balance, -400)
        eq('قرض جدید', (await db.suppliers.get(bId))!.balance, 1200)
        is('تسویه قبلی دست‌نخورده', JSON.stringify(await db.payments.toArray()), paymentsBefore)
        is('صاحب سهم محفوظ', corrected.partnerName, 'مالک آزمایشی')
        is('نوع خانه/شخصی محفوظ', corrected.type, type)
        eq('کل برداشت اصلاح شد', corrected.drawAmount ?? 0, 1500)
        is('رد سند قبلی محفوظ', original.deleted, true)
        is('پیوند به سند قبلی', corrected.correctionOfUuid, original.uuid)
        is('دلیل محفوظ', corrected.correctionReason, input.reason)
        eq('مبلغ قبلی محفوظ', corrected.correctionPrevious?.amount ?? 0, 1200)
        is('تاریخ درست محفوظ', corrected.date, input.date)
        is('یادداشت درست محفوظ', corrected.note, input.note)
        eq('گدام بدون تغییر', (await db.variants.get(variantId))!.stockQty, 7)
        eq('مصرف شخصی به مصرف تجارت تبدیل نشد', await profitAndLoss(), 0)
        const host = document.createElement('div'); document.body.append(host)
        const root = createRoot(host)
        try {
          root.render(createElement(PartnersCard))
          await waitUntil(() => host.textContent?.includes('برداشت و مصارف شخصی') === true)
          const drawLine = Array.from(host.querySelectorAll('article dt')).find(p => p.textContent === 'برداشت و مصارف شخصی')?.nextElementSibling
          is('راپور واقعی شریک برداشت را دوبار جمع نمی‌کند', drawLine?.textContent?.includes('۱٬۵۰۰'), true)
        } finally { root.unmount(); host.remove() }
        const snapshot = JSON.stringify([await db.expenses.toArray(), await db.cashMovements.toArray(), await db.suppliers.toArray()])
        await throws('کمبود صندوق اصلاح را کاملاً رد می‌کند', () => correctExpense(correctedId, { ...input, amount: 6000, cashPaid: 5800 }))
        is('شکست هیچ سند یا اثر نیمه‌کاره ندارد', JSON.stringify([await db.expenses.toArray(), await db.cashMovements.toArray(), await db.suppliers.toArray()]), snapshot)
        const nextId = await correctExpense(correctedId, { ...input, amount: 100, cashPaid: 0 })
        eq('اصلاح دوم نقد را برگرداند', await cashBalance(), 4600)
        eq('اصلاح دوم قرض جدید را کم کرد', (await db.suppliers.get(bId))!.balance, 100)
        is('زنجیره اصلاح دوم', (await db.expenses.get(nextId))!.correctionOfUuid, corrected.uuid)
        await deleteExpense(nextId)
        eq('حذف سند اصلاح‌شده قرض را برگرداند', (await db.suppliers.get(bId))!.balance, 0)
        eq('حذف سند قرضی صندوق را تغییر نداد', await cashBalance(), 4600)
        eq('دفتر صندوق با موجودی برابر', await cashLedgerEnd(), 4600)
      }
    }
  },
  {
    name: 'محافظ اصلاح مصرف — سند قدیمی، برداشت و ارقام نامعتبر رد شود',
    run: async () => {
      await seedCash(1000)
      const legacyId = await db.expenses.add({ date: Date.now(), type: 'home', categoryName: 'قدیمی', amount: 100 })
      const withdrawalId = await db.expenses.add({ date: Date.now(), type: 'withdrawal', categoryName: 'برداشت', amount: 100 })
      const homeId = await addExpense({ date: Date.now(), type: 'home', categoryName: 'خانه', amount: 100, cashPaid: 100, creditAmount: 0 })
      const input = { date: Date.now(), amount: 200, cashPaid: 200, reason: 'اصلاح' }
      await throws('حساب سند قدیمی حدس زده نشود', () => correctExpense(legacyId, input))
      await throws('برداشت به مصرف بدل نشود', () => correctExpense(withdrawalId, input))
      for (const invalid of [{ amount: NaN }, { cashPaid: Infinity }, { amount: 0 }, { cashPaid: -1 }, { cashPaid: 201 }, { reason: ' ' }, { date: NaN }]) {
        await throws('ورودی نامعتبر هیچ اصلاحی نسازد', () => correctExpense(homeId, { ...input, ...invalid }))
      }
      eq('صندوق پس از خطاها ثابت', await cashBalance(), 900)
      eq('هیچ سند جایگزین ساخته نشد', await db.expenses.count(), 3)
      const newId = await correctExpense(homeId, input)
      is('مالک بی‌نام به شخص دیگری انتقال نمی‌یابد', (await db.expenses.get(newId))!.partnerName, undefined)
      eq('مصرف نقدی مالک برداشت درست دارد', (await db.expenses.get(newId))!.drawAmount ?? 0, 200)
      await throws('اصلاح دوباره سند قبلی رد شود', () => correctExpense(homeId, input))
    }
  },
  {
    name: 'قرض قبلی تأمین‌کننده — اصلاح و پاک کردن امن',
    run: async () => {
      const supId = await newSupplier()
      await addOpeningDebt('supplier', supId, 'تأمین‌کننده', 5000)
      eq('قرض قبلی ثبت شد', (await db.suppliers.get(supId))!.balance, 5000)
      const doc = (await db.payments.filter((p) => !p.deleted && p.partyType === 'supplier' && p.via === 'opening').first())!
      const pv = await previewOpeningDebtCorrection(doc.id!, { amount: 7000, reason: 'رقم غلط بود' })
      eq('پیش‌نمایش قرض بعدی', pv.after, 7000)

      const c1id = await correctOpeningDebt(doc.id!, { amount: 7000, reason: 'رقم غلط بود' })
      eq('قرض پس از اصلاح', (await db.suppliers.get(supId))!.balance, 7000)
      const c1 = (await db.payments.get(c1id))!
      eq('سند نو منفی است', c1.amount, -7000)
      is('دلیل اصلاح ذخیره شد', c1.correctionReason, 'رقم غلط بود')
      is('زنجیره به سند قبلی پیوست', c1.correctionOfUuid, doc.uuid)
      eq('سند قبلی زنده نیست', (await db.payments.get(doc.id!))!.deleted, true)

      const c2id = await correctOpeningDebt(c1id, { amount: 4500, reason: 'باز هم غلط' })
      eq('اصلاح دوم روی سندِ اصلاح‌شده', (await db.suppliers.get(supId))!.balance, 4500)
      is('زنجیرهٔ دوم درست', (await db.payments.get(c2id))!.correctionOfUuid, c1.uuid)
      await throws('مبلغ صفر رد شود', () => correctOpeningDebt(c2id, { amount: 0, reason: 'x' }))

      await deletePayment(c2id)
      eq('پاک کردن: حساب صفر شد', (await db.suppliers.get(supId))!.balance, 0)
      eq('به صندوق هیچ اثری نیست', await cashBalance(), 0)
      eq('دفتر صندوق هم خالی است', await cashLedgerEnd(), 0)
    }
  },
  {
    name: 'اصلاح مصارف رسیدن — مجموع درست، صندوق و صراف و باقی‌مانده',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const p1 = await addPurchase(buy(supId, vId, 10, 500, { paid: 0 })) // خرید قرضی
      await seedCash(3000)
      await receivePurchase(p1)
      await addLandingCost([p1], 1000, 'cash')
      eq('صندوق پس از مصارف نقدی', await cashBalance(), 2000)
      eq('قیمت تمام‌شده با مصارف', await costOf(vId), 600)
      await addSale(sell(vId, 2, 900)) // صندوق ۲٬۰۰۰+۱٬۸۰۰ · مفاد ۲×(۹۰۰−۶۰۰)
      eq('مفاد فروش', await profitAndLoss(), 600)

      // مجموع از ۱٬۰۰۰ به ۴۰۰ — مازادِ نقدی به صندوق برمی‌گردد
      await correctLandingTotal(p1, { newTotal: 400, bucket: 'cash', reason: 'کرایه اشتباه نوشته شده بود' })
      eq('صندوق: مازاد برگشت', await cashBalance(), 4400)
      eq('قیمت تمام‌شدهٔ نو', await costOf(vId), 540)
      eq('گدام دست‌نخورده', await stockOf(vId), 8)
      eq('قرض تأمین‌کننده جدا است', (await db.suppliers.get(supId))!.balance, 5000)
      // 2 × (900 − 540) after reducing freight by 60 per pair.
      eq('سهم کرایهٔ اصلاح‌شده در مفاد دو جوړه', await profitAndLoss(), 720)
      eq('مفاد با تغییر دارایی برابر است', (await settlement()).assets - 3000, 720)
      eq('ردّ اصلاح ماند', ((await db.purchases.get(p1))!.landingCorrections ?? []).length, 1)

      // تفاوت به «بعداً» رود و بعد پرداختش کنیم
      await correctLandingTotal(p1, { newTotal: 900, bucket: 'later', reason: 'باقی بعداً داده شد' })
      eq('باقی‌مانده ثبت شد', landingUnpaidOf((await db.purchases.get(p1))!), 500)
      await payLanding(p1)
      eq('پرداخت باقی‌مانده', await cashBalance(), 3900)

      // تفاوت به قرض صراف رود و کمش هم بشود؛ منفی شدنش رد گردد
      const sId = (await db.suppliers.add({ name: 'حاجی صراف', balance: 0, kind: 'sarraf' } as never)) as number
      const sarraf = { id: sId, name: 'حاجی صراف' }
      await correctLandingTotal(p1, { newTotal: 1200, bucket: 'sarraf', sarraf, reason: 'کمیشن صراف اضافه شد' })
      eq('قرض صراف ثبت شد', (await db.suppliers.get(sId))!.balance, 300)
      eq('بخش صراف مصارف', (await db.purchases.get(p1))!.landingSarrafAmount, 300)
      await correctLandingTotal(p1, { newTotal: 1100, bucket: 'sarraf', sarraf, reason: 'کمی کمتر شد' })
      eq('کاهش قرض صراف', (await db.suppliers.get(sId))!.balance, 200)
      await throws(
        'منفی شدن بخش صراف رد شود',
        () => correctLandingTotal(p1, { newTotal: 800, bucket: 'sarraf', sarraf, reason: 'x' })
      )
      eq('شکست: قرض صراف تغییری نکرد', (await db.suppliers.get(sId))!.balance, 200)
      eq('شکست: مجموع تغییری نکرد', (await db.purchases.get(p1))!.landingCost, 1100)
      eq('مفاد پس از همهٔ اصلاح‌ها', await profitAndLoss(), 580)

      eq('جریان صندوق با دفتر یکی است', await cashLedgerEnd(), await cashBalance())
    }
  },
  {
    name: 'ابطال امن برگشت مشتری — گدام، صندوق و قرض برمی‌گردد',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const custId = await newCustomer('کریم')
      await seedCash(6000)
      await addPurchase(buy(supId, vId, 10, 500))
      const saleId = await addSale(sell(vId, 4, 900, { customerId: custId, customerName: 'کریم', paid: 1000 }))
      const ret1 = await addCustomerReturn({
        date: Date.now(), kind: 'customer', partyId: custId, partyName: 'کریم', refId: saleId,
        lines: [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 1, unitPrice: 900, restock: true }],
        amount: 800, settlement: 'reduceDebt', reason: 'کمبود'
      })
      eq('گدام پس از برگشت', await stockOf(vId), 7)
      eq('قرض پس از برگشت', (await db.customers.get(custId))!.balance, 1800)

      const im = (await cancelReturnImpact(ret1))!
      eq('پیش‌نمایش: قرض برمی‌گردد', im.debtDelta, 800)
      eq('پیش‌نمایش: یک جوړه از گدام کم می‌شود', im.stockOut[0].qty, 1)

      await cancelCustomerReturn(ret1, 'مقدار اشتباه بود')
      eq('گدام: انگار چنین برگشتی نبود', await stockOf(vId), 6)
      eq('قرض کامل برگشت', (await db.customers.get(custId))!.balance, 2600)
      eq('دفتر مشتری برابر عدد ذخیره', await customerLedgerEnd(custId), 2600)
      eq('مفاد فقط از فروش', await profitAndLoss(), 1600)
      const doc = (await db.returns.get(ret1))!
      eq('سند زنده نیست', Boolean(doc.deleted), true)
      is('دلیل ابطال ماند', doc.cancelledReason, 'مقدار اشتباه بود')

      // برگشت نقدی — پولش هم به صندوق برمی‌گردد
      const ret2 = await addCustomerReturn({
        date: Date.now(), kind: 'customer', partyId: custId, partyName: 'کریم', refId: saleId,
        lines: [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 1, unitPrice: 900, restock: true }],
        amount: 500, settlement: 'cashRefund', reason: 'آزمون'
      })
      eq('صندوق پس از مرجوعی نقدی', await cashBalance(), 1500)
      await cancelCustomerReturn(ret2, 'اشتباه دوم')
      eq('صندوق: پول مرجوعی برگشت', await cashBalance(), 2000)
      eq('گدام: جنس مرجوعی دوباره بیرون رفت', await stockOf(vId), 6)

      // جنسِ برگشتی دوباره فروخته شود؛ ابطال رد گردد و همه‌چیز سالم بماند
      const ret3 = await addCustomerReturn({
        date: Date.now(), kind: 'customer', partyId: custId, partyName: 'کریم', refId: saleId,
        // هر چهار جوړهٔ فروش برمی‌گردد (پیش از این، این آزمایش پنج جوړه از فروش چهارتایی پس می‌گرفت)
        lines: [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 4, unitPrice: 900, restock: true }],
        amount: 1000, settlement: 'reduceDebt', reason: 'برگشت بزرگ'
      })
      eq('گدام با برگشت چهارتایی', await stockOf(vId), 10)
      await addSale(sell(vId, 10, 900))
      eq('گدام پس از فروش دوباره', await stockOf(vId), 0)
      await throws(
        'ابطال وقتی موجودی نمی‌رسد رد شود',
        () => cancelCustomerReturn(ret3, 'دیر شد')
      )
      eq('شکست: گدام تغییری نکرد', await stockOf(vId), 0)
      eq('شکست: قرض تغییری نکرد', (await db.customers.get(custId))!.balance, 1600)
      eq('شکست: سند زنده ماند', Boolean((await db.returns.get(ret3))!.deleted), false)
    }
  },
  {
    name: 'تبادله — ابطال برگشت و حذف فروش قدیمی همه‌چیز را جمع می‌کند',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const custId = await newCustomer('نیاز')
      await seedCash(7000)
      await addPurchase(buy(supId, vId, 10, 500))
      const oldSaleId = await addSale(sell(vId, 2, 900, { customerId: custId, customerName: 'نیاز' }))
      await addExchange(
        {
          date: Date.now(), kind: 'customer', partyId: custId, partyName: 'نیاز', refId: oldSaleId,
          lines: [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 1, unitPrice: 900, restock: true }],
          amount: 900, settlement: 'cashRefund', reason: 'تبادله'
        },
        sell(vId, 1, 900, { customerId: custId, customerName: 'نیاز' })
      )
      eq('صندوق پس از تبادله فقط تفاوت است', await cashBalance(), 3800)
      // نیمهٔ مرجوعی ابطال شود
      const exRet = (await db.returns.filter((r) => !r.deleted && r.refId === oldSaleId).first())!
      await cancelCustomerReturn(exRet.id!, 'تبادله غلط بود')
      eq('صندوق: پول مرجوعی برگشت', await cashBalance(), 4700)
      eq('گدام: جنس برگشتی دوباره بیرون رفت', await stockOf(vId), 7)
      // نیمهٔ فروش قدیمی حذف شود
      await deleteSale(oldSaleId)
      eq('گدام نهایی: فقط فروش نو', await stockOf(vId), 9)
      eq('صندوق نهایی: سرمایه − خرید + فروش نو', await cashBalance(), 2900)
      eq('مفاد نهایی', await profitAndLoss(), 400)
      eq('هیچ برگشت زنده نماند', (await db.returns.filter((r) => !r.deleted).toArray()).length, 0)
      eq('حساب مشتری سالم', await customerLedgerEnd(custId), 0)
    }
  },
  {
    name: 'اصلاح امن سند پول قرض‌دار — حساب او و صندوق هر دو درست',
    run: async () => {
      const lenderId = (await db.suppliers.add({ name: 'حاجی صاحب', balance: 0, kind: 'lender' } as never)) as number
      await seedCash(5000)
      await addLoan(lenderId, 'حاجی صاحب', 5000)
      eq('قرض ثبت شد', (await db.suppliers.get(lenderId))!.balance, 5000)
      const loanDoc = (await db.payments.filter((p) => !p.deleted && p.partyType === 'supplier' && p.amount < 0 && p.via === 'cash').first())!

      const c1id = await correctLenderPayment(loanDoc.id!, { amount: 4000, date: Date.now(), reason: 'قرض کمتر بود' })
      eq('حساب او بعد از اصلاح قرض', (await db.suppliers.get(lenderId))!.balance, 4000)
      eq('صندوق: فقط ۴٬۰۰۰ آمد', await cashBalance(), 9000)
      const c1 = (await db.payments.get(c1id))!
      eq('سند نو منفی است', c1.amount, -4000)
      is('دلیل ذخیره شد', c1.correctionReason, 'قرض کمتر بود')
      is('زنجیره درست', c1.correctionOfUuid, loanDoc.uuid)
      eq('سند قبلی زنده نیست', Boolean((await db.payments.get(loanDoc.id!))!.deleted), true)

      await giveCashToLender(lenderId, 'حاجی صاحب', 1500)
      eq('پرداخت ثبت شد', (await db.suppliers.get(lenderId))!.balance, 2500)
      eq('صندوق پس از پرداخت', await cashBalance(), 7500)
      const repayDoc = (await db.payments.filter((p) => !p.deleted && p.lenderAction === 'cashRepayment').first())!
      const c2id = await correctLenderPayment(repayDoc.id!, { amount: 2000, date: Date.now(), reason: 'پرداخت بیشتر شد' })
      eq('حساب او با پرداخت اصلاح‌شده', (await db.suppliers.get(lenderId))!.balance, 2000)
      eq('صندوق با پرداخت اصلاح‌شده', await cashBalance(), 7000)

      await throws(
        'کمبود صندوق رد شود',
        () => correctLenderPayment(c2id, { amount: 12000, date: Date.now(), reason: 'x' })
      )
      eq('شکست: حساب او تغییری نکرد', (await db.suppliers.get(lenderId))!.balance, 2000)
      eq('شکست: صندوق تغییری نکرد', await cashBalance(), 7000)
      eq('شکست: سند زنده ماند', Boolean((await db.payments.get(c2id))!.deleted), false)

      await addOpeningLenderCash(lenderId, 'حاجی صاحب', 800)
      eq('قرض قبلی پولی ثبت شد', (await db.suppliers.get(lenderId))!.balance, 1200)
      const openDoc = (await db.payments.filter((p) => !p.deleted && p.via === 'opening' && p.lenderOpening === true).first())!
      await correctLenderPayment(openDoc.id!, { amount: 300, date: Date.now(), reason: 'رقم غلط بود' })
      eq('قرض قبلی اصلاح شد — مجموع داده‌شده ۳۰۰', (await db.suppliers.get(lenderId))!.balance, 1700)
      eq('صندوق دست نخورد', await cashBalance(), 7000)
      eq('دفتر صندوق برابر است', await cashLedgerEnd(), 7000)
    }
  },
  {
    name: 'ابطال امن انتقال صندوق — هر دو نیمه با هم',
    run: async () => {
      await seedCash(5000)
      await transferCash(SHOP_BOX, 'خانه', 1200)
      eq('دکان پس از انتقال', await cashBalance(SHOP_BOX), 3800)
      eq('خانه پس از انتقال', await cashBalance('خانه'), 1200)

      // از خانه خرج شود؛ ابطال انتقال اول رد گردد
      const catId = (await db.expenseCategories.add({ name: 'چای' })) as number
      await addExpense({ date: Date.now(), type: 'business', categoryId: catId, categoryName: 'چای', amount: 500, box: 'خانه' } as Expense)
      eq('خانه بعد از مصرف', await cashBalance('خانه'), 700)
      const t1 = (await db.cashMovements.filter((m) => !m.deleted && m.type === 'transfer' && m.amount > 0).first())!
      const im1 = (await cancelTransferImpact(t1.id!))!
      eq('پیش‌نمایش: خانه منفی می‌شد', im1.toBalanceAfter, -500)
      await throws(
        'ابطال وقتی پول خرج شده رد شود',
        () => cancelTransfer(t1.id!, 'دیر شد')
      )
      eq('شکست: خانه تغییری نکرد', await cashBalance('خانه'), 700)
      eq('شکست: دکان تغییری نکرد', await cashBalance(SHOP_BOX), 3800)
      eq('شکست: سندها زنده ماندند', Boolean((await db.cashMovements.get(t1.id!))!.deleted), false)

      // انتقال دوم ابطال شود — هر دو نیمه با هم جمع شوند
      await transferCash(SHOP_BOX, 'صراف کابل', 800)
      eq('صراف کابل پس از انتقال', await cashBalance('صراف کابل'), 800)
      const t2 = (await db.cashMovements.filter((m) => !m.deleted && m.type === 'transfer' && m.box === 'صراف کابل').first())!
      await cancelTransfer(t2.id!, 'اشتباهی بود')
      eq('دکان پس از ابطال', await cashBalance(SHOP_BOX), 3800)
      eq('صراف کابل صفر شد', await cashBalance('صراف کابل'), 0)

      // سند کهنهٔ بدون پیوند — از راه جفت‌یابی پیدا شود
      await db.cashMovements.bulkAdd([
        { date: Date.now(), type: 'transfer', box: SHOP_BOX, amount: -400, note: 'کهنه' },
        { date: Date.now(), type: 'transfer', box: 'خانه', amount: 400, note: 'کهنه' }
      ])
      const legacyIn = (await db.cashMovements.filter((m) => !m.deleted && m.type === 'transfer' && m.box === 'خانه' && m.amount === 400).first())!
      await cancelTransfer(legacyIn.id!, 'سند کهنه')
      eq('کهنه: هر دو نیمه علامت خورد', Boolean((await db.cashMovements.get(legacyIn.id!))!.deleted), true)
      eq('کهنه: خانه به قبل از انتقال برگشت', await cashBalance('خانه'), 700)
      eq('کهنه: دکان به قبل از انتقال برگشت', await cashBalance(SHOP_BOX), 3800)
      eq('پول کل ثابت ماند', (await boxBalances()).total, 4500)
    }
  },
  {
    name: 'ابطال امن برگشت به تأمین‌کننده — گدام و حساب برمی‌گردد',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await seedCash(6000)
      const p1 = await addPurchase(buy(supId, vId, 10, 500, { paid: 0 }))
      await receivePurchase(p1)
      eq('شروع: قرض ما', (await db.suppliers.get(supId))!.balance, 5000)

      // برگشت قرضی — قرض ما کم و جنس از گدام بیرون می‌رود
      const ret1 = await addSupplierReturn({
        date: Date.now(), kind: 'supplier', partyId: supId, partyName: 'تأمین‌کننده',
        lines: [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 2, unitPrice: 500, restock: true }],
        amount: 1000, settlement: 'reduceDebt', reason: 'خراب'
      })
      eq('گدام پس از برگشت', await stockOf(vId), 8)
      eq('قرض پس از برگشت', (await db.suppliers.get(supId))!.balance, 4000)

      const im = (await cancelSupplierReturnImpact(ret1))!
      eq('پیش‌نمایش: دو جوړه به گدام برمی‌گردد', im.stockIn[0].qty, 2)
      eq('پیش‌نمایش: قرض برمی‌گردد', im.debtDelta, 1000)

      await cancelSupplierReturn(ret1, 'مقدار اشتباه بود')
      eq('گدام کامل برگشت', await stockOf(vId), 10)
      eq('قرض کامل برگشت', (await db.suppliers.get(supId))!.balance, 5000)
      eq('مفاد صفر ماند', await profitAndLoss(), 0)
      const doc = (await db.returns.get(ret1))!
      is('دلیل ابطال ماند', doc.cancelledReason, 'مقدار اشتباه بود')

      // برگشت نقدی — پولی که تأمین‌کننده داده بود، هنگام ابطال از صندوق می‌رود
      const ret2 = await addSupplierReturn({
        date: Date.now(), kind: 'supplier', partyId: supId, partyName: 'تأمین‌کننده',
        lines: [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 1, unitPrice: 500, restock: true }],
        amount: 600, settlement: 'cashRefund', reason: 'برگشت نقدی'
      })
      eq('صندوق پس از مرجوعی نقدی', await cashBalance(), 6600)
      await cancelSupplierReturn(ret2, 'اشتباه بود')
      eq('صندوق: پول برگشت', await cashBalance(), 6000)
      eq('گدام درست', await stockOf(vId), 10)
      eq('جریان صندوق با دفتر یکی است', await cashLedgerEnd(), 6000)
    }
  },
  {
    name: 'فیصدی سهم شریک اصلاح شود — مجموع زیر ۱۰۰٪ بماند',
    run: async () => {
      const p1 = (await db.suppliers.add({ name: 'شریک یک', balance: 0, kind: 'partner', capital: 100000, share: 20 } as never)) as number
      const p2 = (await db.suppliers.add({ name: 'شریک دو', balance: 0, kind: 'partner', capital: 150000, share: 30 } as never)) as number
      await setPartnerShare(p1, 25)
      eq('فیصدی نو ثبت شد', (await db.suppliers.get(p1))!.share, 25)
      await throws(
        'مجموع بالای ۱۰۰٪ رد شود',
        () => setPartnerShare(p2, 80)
      )
      eq('شکست: فیصدی تغییری نکرد', (await db.suppliers.get(p2))!.share, 30)
      await throws(
        'فیصدی صفر رد شود',
        () => setPartnerShare(p1, 0)
      )
    }
  },
  {
    name: 'فروش عمدهٔ کارتنی — چند کارتن بین سایزها پخش شود',
    run: async () => {
      const supId = await newSupplier()
      const productId = (await db.products.add({ name: 'کارتنی' })) as number
      const v41 = (await db.variants.add({ productId, size: '41', color: 'سیاه', stockQty: 0, purchasePrice: 0, retailPrice: 1000, wholesalePrice: 800, lowStock: 2 })) as number
      const v42 = (await db.variants.add({ productId, size: '42', color: 'سیاه', stockQty: 0, purchasePrice: 0, retailPrice: 1000, wholesalePrice: 800, lowStock: 2 })) as number
      await addPurchase(buy(supId, v41, 24, 500, { paid: 0 }))
      await addPurchase(buy(supId, v42, 24, 500, { paid: 0 }))
      const custId = await newCustomer('عمده‌دار')
      // ۳ کارتنِ ۱۲ جوړه‌ای: هر کارتن ۶+۶ میان دو سایز — همان کاری که دکمهٔ کارتنی می‌کند
      await addSale({
        date: Date.now(),
        customerId: custId,
        customerName: 'عمده‌دار',
        saleType: 'wholesale',
        lines: [
          { variantId: v41, productName: 'کارتنی', size: '41', color: 'سیاه', qty: 18, unitPrice: 800 },
          { variantId: v42, productName: 'کارتنی', size: '42', color: 'سیاه', qty: 18, unitPrice: 800 }
        ],
        total: 28800,
        paid: 8800
      })
      eq('سایز ۴۱: ۲۴ خرید − ۱۸ فروش', await stockOf(v41), 6)
      eq('سایز ۴۲ همینطور', await stockOf(v42), 6)
      eq('قرض مشتری عمده', (await db.customers.get(custId))!.balance, 20000)
      eq('نقد وارد صندوق شد', await cashBalance(), 8800)
      eq('مفاد فی جوړه ۳۰۰ × ۳۶', await profitAndLoss(), 10800)
      eq('دفتر مشتری برابر عدد ذخیره', await customerLedgerEnd(custId), 20000)
    }
  },
  {
    name: 'فروش زیر قیمت زیان نشان می‌دهد',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await addPurchase(buy(supId, vId, 10, 500, { paid: 0 }))
      await addSale(sell(vId, 3, 400)) // ۳ × (۴۰۰ − ۵۰۰) = −۳۰۰
      eq('مفاد منفی است', await profitAndLoss(), -300)
    }
  },
  {
    name: 'صندوق هرگز منفی نشود',
    run: async () => {
      const catId = (await db.expenseCategories.add({ name: 'کرایه' })) as number
      const vId = await makeVariant()
      const supId = await newSupplier()
      await addPurchase(buy(supId, vId, 2, 100, { total: 200, paid: 0 })) // قرضی — صندوق صفر
      await addSale(sell(vId, 1, 1000)) // صندوق ۱٬۰۰۰
      eq('صندوق', await cashBalance(), 1000)
      await throws('مصرف بیشتر از موجودی رد شود', () =>
        addExpense({ date: Date.now(), type: 'business', categoryId: catId, categoryName: 'کرایه', amount: 1500 } as Expense)
      )
      eq('صندوق دست‌نخورده ماند', await cashBalance(), 1000)
      await throws('برداشت بیشتر از موجودی رد شود', () => addPartnerWithdrawal('مالک', 1500))
      eq('صندوق باز هم دست‌نخورده', await cashBalance(), 1000)
    }
  },
  {
    name: 'مصرف دکان با کفش از میز فروش — مزد نجار، بی حرکت صندوق',
    run: async () => {
      const catId = (await db.expenseCategories.add({ name: 'دیکور دکان' })) as number
      await seedCash(5000)
      const variantId = await makeVariant({ purchasePrice: 1500 })
      await setOpeningStock(variantId, 3, 'فضل سلطان')
      const line = (qty: number) => [{ variantId, productName: 'فضل سلطان', size: '42', color: 'سیاه', qty, unitPrice: 1600 }]

      const r = await payExpenseWithGoods({ lines: line(2), categoryId: catId, categoryName: 'دیکور دکان', personName: 'استاد کریم نجار', note: 'جور کردن میز دکان' })
      eq('صندوق دست نخورد', await cashBalance(), 5000)
      eq('دو جوړه از گدام رفت', await stockOf(variantId), 1)
      const person = (await db.suppliers.get(r.creditorId))!
      is('برای نجار حساب طلبکار مصرف ساخته شد', person.kind, 'expenseCreditor')
      eq('حساب نجار صفر است — مزدش با کفش داده شد', person.balance, 0)
      const expense = (await db.expenses.get(r.expenseId))!
      eq('مصرف دکان به ارزش کفش ثبت شد', expense.amount, 3200)
      eq('هیچ بخش مصرف نقدی نبود', expense.cashPaid ?? -1, 0)
      is('نوع مصرف همان دیکور دکان است', expense.categoryName, 'دیکور دکان')
      const sale = (await db.sales.get(r.saleId))!
      eq('فروش کفش به ارزش کامل ثبت شد', sale.total, 3200)
      eq('از فروش هیچ پولی به صندوق نیامد', saleCashPaid(sale), 0)
      eq('هیچ کس به دکان قرض‌دار نشد', saleCreditAmount(sale), 0)
      // مفاد: فایدهٔ کفش (۲ × ۱۰۰) منهای مصرف ۳٬۲۰۰ = قیمت خرید دو جوړه که از دکان رفت
      eq('مفاد درست به اندازهٔ قیمت خرید کفش کم شد', await profitAndLoss(), -3000)
      is('کنترل حساب‌ها سالم است', (await runIntegrityCheck()).mismatches.length, 0)

      await payExpenseWithGoods({ lines: line(1), categoryName: 'دیکور دکان', personName: ' استاد کریم نجار ' })
      eq('همان شخص دوباره حساب نو نگرفت', await db.suppliers.filter((x) => x.name === 'استاد کریم نجار').count(), 1)
      eq('نوع مصرفی که با نام نوشته شد همان کتگوری قبلی است', await db.expenseCategories.filter((c) => c.name === 'دیکور دکان').count(), 1)
      eq('موجودی صفر شد', await stockOf(variantId), 0)

      const before = { expenses: await db.expenses.count(), sales: await db.sales.count(), payments: await db.payments.count() }
      await throws('بیشتر از موجودی رد شد', () => payExpenseWithGoods({ lines: line(1), categoryName: 'دیکور دکان', personName: 'استاد کریم نجار' }))
      await throws('بی نام شخص رد شد', () => payExpenseWithGoods({ lines: line(1), categoryName: 'دیکور دکان', personName: '  ' }))
      eq('رد شدن هیچ مصرفی نساخت', await db.expenses.count(), before.expenses)
      eq('رد شدن هیچ فروشی نساخت', await db.sales.count(), before.sales)
      eq('رد شدن هیچ پرداختی نساخت', await db.payments.count(), before.payments)
      eq('حساب نجار باز هم صفر است', (await db.suppliers.get(r.creditorId))!.balance, 0)

      // فروش اشتباه حذف شد: کفش برمی‌گردد، مزد هنوز طلب نجار است
      await deleteSale(r.saleId)
      eq('حذف فروش کفش را برگرداند', await stockOf(variantId), 2)
      eq('مزد نجار دوباره طلب او شد', (await db.suppliers.get(r.creditorId))!.balance, 3200)
      eq('صندوق باز هم دست نخورد', await cashBalance(), 5000)
      is('کنترل حساب‌ها بعد از حذف سالم است', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'مصرف قرضی و ترکیبی — طلبکار، پرداخت نقد و کفش با مازاد',
    run: async () => {
      const now = Date.now()
      const catId = (await db.expenseCategories.add({ name: 'کرایه دکان' })) as number
      const creditorId = (await db.suppliers.add({ name: 'احمد کرایه‌دار', balance: 0, kind: 'expenseCreditor' } as never)) as number
      await seedCash(20000)

      const expenseId = await addExpense({
        date: now,
        type: 'business',
        categoryId: catId,
        categoryName: 'کرایه دکان',
        amount: 10000,
        cashPaid: 3000,
        creditAmount: 7000,
        creditorId,
        creditorName: 'احمد کرایه‌دار',
        box: SHOP_BOX
      } as Expense)
      eq('فقط بخش نقدی از صندوق کم شد', await cashBalance(), 17000)
      eq('بخش قرضی به حساب طلبکار نشست', (await db.suppliers.get(creditorId))!.balance, 7000)
      eq('تمام مصرف همان روز از مفاد کم شد', await profitAndLoss(), -10000)

      const expenseDoc = (await db.expenses.get(expenseId))!
      await db.suppliers.update(creditorId, { balance: 0 })
      await applyDocEffects('expenses', expenseDoc as unknown as Record<string, unknown>, false)
      eq('موبایل دوم قرض مصرف را بازسازی کرد', (await db.suppliers.get(creditorId))!.balance, 7000)

      await payExpenseCreditorCash(creditorId, 2000, now, 'قسط نقدی', SHOP_BOX)
      eq('قسط نقدی قرض را کم کرد', (await db.suppliers.get(creditorId))!.balance, 5000)
      eq('قسط نقدی از صندوق کم شد', await cashBalance(), 15000)
      eq('قسط دوباره مصرف حساب نشد', await profitAndLoss(), -10000)

      const variantId = await makeVariant({ purchasePrice: 3000 })
      await setOpeningStock(variantId, 3, 'کفش تسویه')
      await payExpenseCreditorGoods(
        creditorId,
        [{ variantId, productName: 'کفش تسویه', size: '42', color: 'سیاه', qty: 2, unitPrice: 4000 }],
        now,
        'تسویه با کفش و دریافت مازاد',
        'cash',
        SHOP_BOX
      )
      eq('قرض طلبکار با کفش صفر شد', (await db.suppliers.get(creditorId))!.balance, 0)
      eq('دو جوړه از گدام کم شد', await stockOf(variantId), 1)
      eq('سه هزار مازاد نقداً وارد صندوق شد', await cashBalance(), 18000)
      eq('فایدهٔ کفش در راپور روز/ماه/سال حساب شد', await profitAndLoss(), -8000)
      const cashExcessSale = (await db.sales.filter((s) => s.expenseCreditorId === creditorId && !s.deleted).first())!
      eq('فقط مازاد نقدی در راپور نقد فروش است', cashExcessSale.cashPaid ?? 0, 3000)
      eq('قیمت کامل کفش در فروش و مفاد ثبت است', cashExcessSale.total, 8000)

      const goodsPayment = (await db.payments.filter((p) => p.expenseCreditorSettlement === 'goods' && !p.deleted).first())!
      await deletePayment(goodsPayment.id!)
      eq('حذف تسویه قرض را برگرداند', (await db.suppliers.get(creditorId))!.balance, 5000)
      eq('حذف تسویه کفش را برگرداند', await stockOf(variantId), 3)
      eq('حذف تسویه نقد مازاد را پس گرفت', await cashBalance(), 15000)
      eq('حذف تسویه مفاد کفش را پس گرفت', await profitAndLoss(), -10000)

      await payExpenseCreditorGoods(
        creditorId,
        [{ variantId, productName: 'کفش تسویه', size: '42', color: 'سیاه', qty: 2, unitPrice: 4000 }],
        now,
        'مازاد به قرض شخص',
        'credit',
        SHOP_BOX
      )
      eq('مازاد سه هزار طلب دکان از شخص شد', (await db.suppliers.get(creditorId))!.balance, -3000)
      eq('در حالت قرض مازاد صندوق تغییر نکرد', await cashBalance(), 15000)
      eq('فایدهٔ کفش در حالت قرض هم حساب شد', await profitAndLoss(), -8000)
      const creditExcessSale = (await db.sales.filter((s) => s.expenseCreditorId === creditorId && !s.deleted).first())!
      await deleteSale(creditExcessSale.id!)
      eq('حذف از روی فروش هم قرض را یک بار برگرداند', (await db.suppliers.get(creditorId))!.balance, 5000)
      eq('حذف از روی فروش گدام را برگرداند', await stockOf(variantId), 3)
      eq('حذف از روی فروش صندوق را دست نزد', await cashBalance(), 15000)
      eq('حذف از روی فروش مفاد را برگرداند', await profitAndLoss(), -10000)
      is('کنترل حساب‌ها سالم است', (await runIntegrityCheck()).mismatches.length, 0)

      const expenseHost = document.createElement('div')
      document.body.append(expenseHost)
      const expenseRoot = createRoot(expenseHost)
      try {
        expenseRoot.render(createElement(NewExpenseModal, { onClose: () => undefined }))
        await waitUntil(() => expenseHost.textContent?.includes('نقد و قرض') === true)
        is('فرم مصرف گزینه نقد و قرض دارد', expenseHost.textContent?.includes('نقد و قرض'), true)
        const creditButton = Array.from(expenseHost.querySelectorAll('button')).find((button) => button.textContent?.trim() === 'قرضی')
        creditButton?.click()
        await waitUntil(() => expenseHost.textContent?.includes('قرض به نام کی است؟') === true)
        is('در حالت قرضی نام طلبکار خواسته می‌شود', expenseHost.textContent?.includes('قرض به نام کی است؟'), true)
        is('در حالت قرضی طلبکار جدید ساخته می‌شود', expenseHost.textContent?.includes('طلبکار جدید'), true)
      } finally {
        expenseRoot.unmount()
        expenseHost.remove()
      }

      const creditorHost = document.createElement('div')
      document.body.append(creditorHost)
      const creditorRoot = createRoot(creditorHost)
      try {
        creditorRoot.render(createElement(ExpenseCreditors))
        await waitUntil(() => creditorHost.textContent?.includes('احمد کرایه‌دار') === true)
        const creditorButton = Array.from(creditorHost.querySelectorAll('button')).find((button) => button.textContent?.includes('احمد کرایه‌دار'))
        creditorButton?.click()
        await waitUntil(() => creditorHost.textContent?.includes('کفش دادیم') === true)
        is('حساب طلبکار دکمهٔ «پول دادیم» دارد', creditorHost.textContent?.includes('پول دادیم'), true)
        is('حساب طلبکار دکمهٔ «کفش دادیم» دارد', creditorHost.textContent?.includes('کفش دادیم'), true)
        is('جملهٔ سر حساب همان زبان مشترک است', creditorHost.textContent?.includes('باید بدهیم'), true)
      } finally {
        creditorRoot.unmount()
        creditorHost.remove()
      }
    }
  },
  {
    name: 'مصارف خانه و شخصی — نقدی، قرضی و ترکیبی از سهم شریک',
    run: async () => {
      const now = Date.now()
      const catId = (await db.expenseCategories.add({ name: 'مصرف خانه' })) as number
      const creditorId = (await db.suppliers.add({ name: 'دوکاندار محل', balance: 0, kind: 'expenseCreditor' } as never)) as number
      await db.suppliers.add({ name: 'مالک', balance: 0, kind: 'partner', capital: 0, share: 100 } as never)
      await seedCash(10000)

      await throws('با وجود شریک، مصرف خانهٔ بی‌نام رد می‌شود', () => addExpense({
        date: now - 1,
        type: 'home',
        categoryId: catId,
        categoryName: 'مصرف خانهٔ بی‌نام',
        amount: 100,
        cashPaid: 100,
        creditAmount: 0,
        box: SHOP_BOX
      } as Expense))

      const homeId = await addExpense({
        date: now,
        type: 'home',
        categoryId: catId,
        categoryName: 'مصرف خانه',
        amount: 5000,
        cashPaid: 2000,
        creditAmount: 3000,
        creditorId,
        box: SHOP_BOX
      } as Expense, 'مالک')
      const personalId = await addExpense({
        date: now + 1,
        type: 'personal',
        categoryId: catId,
        categoryName: 'مصرف شخصی',
        amount: 1200,
        cashPaid: 0,
        creditAmount: 1200,
        creditorId,
        box: SHOP_BOX
      } as Expense, 'مالک')

      eq('فقط بخش نقدی مصرف خانه از صندوق کم شد', await cashBalance(), 8000)
      eq('بخش‌های قرضی خانه و شخصی به حساب طلبکار نشست', (await db.suppliers.get(creditorId))!.balance, 4200)
      const home = (await db.expenses.get(homeId)) as Expense & { drawAmount?: number; partnerName?: string }
      const personal = (await db.expenses.get(personalId)) as Expense & { drawAmount?: number; partnerName?: string }
      eq('کل مصرف ترکیبی خانه از سهم شریک حساب می‌شود', home.drawAmount ?? 0, 5000)
      eq('کل مصرف قرضی شخصی از سهم شریک حساب می‌شود', personal.drawAmount ?? 0, 1200)
      is('مصرف خانه به نام شریک ذخیره شد', home.partnerName, 'مالک')
      is('مصرف شخصی به نام شریک ذخیره شد', personal.partnerName, 'مالک')

      const expenseHost = document.createElement('div')
      document.body.append(expenseHost)
      const expenseRoot = createRoot(expenseHost)
      try {
        expenseRoot.render(createElement(NewExpenseModal, { onClose: () => undefined }))
        await waitUntil(() => expenseHost.textContent?.includes('خانه') === true)
        const homeButton = Array.from(expenseHost.querySelectorAll('button')).find((button) => button.textContent?.trim() === 'خانه')
        homeButton?.click()
        await waitUntil(() => homeButton?.className.includes('bg-amber-600') === true)
        is('فرم مصرف خانه گزینه نقد و قرض دارد', expenseHost.textContent?.includes('نقد و قرض'), true)

        const personalButton = Array.from(expenseHost.querySelectorAll('button')).find((button) => button.textContent?.trim() === 'شخصی')
        personalButton?.click()
        await waitUntil(() => personalButton?.className.includes('bg-amber-600') === true)
        is('فرم مصرف شخصی گزینه نقد و قرض دارد', expenseHost.textContent?.includes('نقد و قرض'), true)
      } finally {
        expenseRoot.unmount()
        expenseHost.remove()
      }

      const partnersHost = document.createElement('div')
      document.body.append(partnersHost)
      const partnersRoot = createRoot(partnersHost)
      try {
        partnersRoot.render(createElement(PartnersCard))
        await waitUntil(() => partnersHost.textContent?.includes('برداشت و مصارف شخصی') === true)
        const drawLine = Array.from(partnersHost.querySelectorAll('article dt')).find(p => p.textContent === 'برداشت و مصارف شخصی')?.nextElementSibling
        is('راپور شریک کل ۶۲۰۰ افغانی خانه و شخصی را نشان می‌دهد', drawLine?.textContent?.includes('۶٬۲۰۰'), true)
        const detailsButton = Array.from(partnersHost.querySelectorAll('button')).find((button) => button.textContent?.includes('جزئیات'))
        detailsButton?.click()
        await waitUntil(() => partnersHost.textContent?.includes('جزئیات — مالک') === true)
        is('جزئیات شریک کل مصرف ترکیبی خانه را نشان می‌دهد', partnersHost.textContent?.includes('مصرف خانه') && partnersHost.textContent?.includes('۵٬۰۰۰'), true)
        is('جزئیات شریک کل مصرف قرضی شخصی را نشان می‌دهد', partnersHost.textContent?.includes('مصرف شخصی') && partnersHost.textContent?.includes('۱٬۲۰۰'), true)

        await db.settings.put({ key: 'partnershipStart', value: now + 1000 })
        await waitUntil(() => drawLine?.textContent === '۰ ؋')
        is('بعد از شروع سال نو، خلاصهٔ امسال صفر می‌شود', drawLine?.textContent === '۰ ؋', true)
        const historyLabels = Array.from(partnersHost.querySelectorAll('b')).map((node) => node.textContent?.trim())
        is('بعد از شروع سال نو، مصرف خانه در جزئیات تاریخی می‌ماند', historyLabels.includes('مصرف خانه'), true)
        is('بعد از شروع سال نو، مصرف شخصی در جزئیات تاریخی می‌ماند', historyLabels.includes('مصرف شخصی'), true)
        is('بعد از شروع سال نو، جزئیات تاریخی خالی نمی‌شود', partnersHost.textContent?.includes('سندی ثبت نشده.'), false)
      } finally {
        partnersRoot.unmount()
        partnersHost.remove()
      }

      await db.settings.put({ key: 'partnershipStart', value: 0 })
      await deleteExpense(personalId)
      eq('حذف مصرف قرضی شخصی، قرض طلبکار را برمی‌گرداند', (await db.suppliers.get(creditorId))!.balance, 3000)
      eq('حذف مصرف کاملاً قرضی، صندوق را تغییر نمی‌دهد', await cashBalance(), 8000)

      const legacyId = (await db.expenses.add({
        date: now - 1000,
        type: 'home',
        categoryId: catId,
        categoryName: 'مصرف قدیمی',
        amount: 700
      } as Expense)) as number
      await db.cashMovements.add({
        date: now - 1000,
        type: 'homeExpense',
        refId: legacyId,
        amount: -700,
        box: SHOP_BOX,
        partnerName: 'مالک',
        note: 'مصرف قدیمی'
      })
      const legacyHost = document.createElement('div')
      document.body.append(legacyHost)
      const legacyRoot = createRoot(legacyHost)
      try {
        legacyRoot.render(createElement(PartnersCard))
        // سطر پیش از خواندن اسناد با «۰ ؋» نشان داده می‌شود — صبر تا عدد واقعی برسد (بدون این، گاهی سرخ می‌شد)
        const drawLine = () => Array.from(legacyHost.querySelectorAll('article dt')).find(p => p.textContent === 'برداشت و مصارف شخصی')?.nextElementSibling
        await waitUntil(() => Boolean(drawLine()) && drawLine()!.textContent !== '۰ ؋')
        const legacyDrawLine = drawLine()
        is('سند قدیمی بدون نشانگر همراه سند نو یک‌بار حساب می‌شود', legacyDrawLine?.textContent?.includes('۵٬۷۰۰'), true)
      } finally {
        legacyRoot.unmount()
        legacyHost.remove()
      }
    }
  },
  {
    name: 'فرم خانه و شخصی — ثبت واقعی پرداخت ترکیبی و قرضی',
    run: async () => {
      const catId = (await db.expenseCategories.add({ name: 'خوراک خانه' })) as number
      const creditorId = (await db.suppliers.add({ name: 'فروشندهٔ محل', balance: 0, kind: 'expenseCreditor' } as never)) as number
      await db.suppliers.add({ name: 'مالک', balance: 0, kind: 'partner', capital: 0, share: 100 } as never)
      await seedCash(5000)

      async function submit(mode: 'خانه' | 'شخصی', payment: 'قرضی' | 'نقد و قرض', total: string, cash?: string) {
        const host = document.createElement('div')
        document.body.append(host)
        const root = createRoot(host)
        let closed = false
        try {
          root.render(createElement(NewExpenseModal, { onClose: () => { closed = true } }))
          await waitUntil(() => host.textContent?.includes('خوراک خانه') === true)
          Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.trim() === mode)?.click()
          await waitUntil(() => Array.from(host.querySelectorAll('button')).some((button) => button.textContent?.trim() === payment))
          const selectsBeforePayment = host.querySelectorAll('select')
          chooseSelect(selectsBeforePayment[1], String(catId))
          fillInput(host.querySelector('input[inputmode="numeric"]')!, total)
          Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.trim() === payment)?.click()
          await waitUntil(() => host.querySelectorAll('select').length === 3)
          if (cash !== undefined) {
            const moneyInputs = host.querySelectorAll<HTMLInputElement>('input[inputmode="numeric"]')
            fillInput(moneyInputs[1], cash)
          }
          chooseSelect(host.querySelectorAll('select')[2], String(creditorId))
          Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.trim() === 'ذخیره')?.click()
          await waitUntil(() => closed)
        } finally {
          root.unmount()
          host.remove()
        }
      }

      const invalidHost = document.createElement('div')
      document.body.append(invalidHost)
      const invalidRoot = createRoot(invalidHost)
      let invalidClosed = false
      try {
        invalidRoot.render(createElement(NewExpenseModal, { onClose: () => { invalidClosed = true } }))
        await waitUntil(() => invalidHost.textContent?.includes('خوراک خانه') === true)
        Array.from(invalidHost.querySelectorAll('button')).find((button) => button.textContent?.trim() === 'خانه')?.click()
        await waitUntil(() => Array.from(invalidHost.querySelectorAll('button')).some((button) => button.textContent?.trim() === 'نقد و قرض'))
        chooseSelect(invalidHost.querySelectorAll('select')[1], String(catId))
        fillInput(invalidHost.querySelector('input[inputmode="numeric"]')!, '1000')
        Array.from(invalidHost.querySelectorAll('button')).find((button) => button.textContent?.trim() === 'نقد و قرض')?.click()
        await waitUntil(() => invalidHost.querySelectorAll('select').length === 3)
        const invalidMoneyInputs = invalidHost.querySelectorAll<HTMLInputElement>('input[inputmode="numeric"]')
        fillInput(invalidMoneyInputs[1], '0')
        chooseSelect(invalidHost.querySelectorAll('select')[2], String(creditorId))
        Array.from(invalidHost.querySelectorAll('button')).find((button) => button.textContent?.trim() === 'ذخیره')?.click()
        await waitUntil(() => invalidHost.textContent?.includes('هر دو بخش باید بیشتر از صفر باشد') === true)
        is('پرداخت ترکیبی با بخش نقدی صفر رد می‌شود', invalidClosed, false)
        eq('پرداخت ترکیبی نامعتبر هیچ مصرفی نساخت', await db.expenses.count(), 0)
      } finally {
        invalidRoot.unmount()
        invalidHost.remove()
      }

      await submit('خانه', 'نقد و قرض', '1000', '400')
      await submit('شخصی', 'قرضی', '800')
      const saved = await db.expenses.orderBy('date').toArray()
      const home = saved.find((e) => e.type === 'home')!
      const personal = saved.find((e) => e.type === 'personal')!
      eq('فرم خانه بخش نقدی ترکیبی را درست ذخیره کرد', home.cashPaid ?? -1, 400)
      eq('فرم خانه بخش قرضی ترکیبی را درست ذخیره کرد', home.creditAmount ?? -1, 600)
      eq('فرم شخصی پرداخت کاملاً قرضی را درست ذخیره کرد', personal.creditAmount ?? -1, 800)
      eq('هر دو فرم فقط ۴۰۰ افغانی از صندوق کم کردند', await cashBalance(), 4600)
      eq('هر دو فرم مجموع ۱۴۰۰ افغانی قرض ساختند', (await db.suppliers.get(creditorId))!.balance, 1400)
      eq('فرم خانه کل مبلغ را از سهم مالک حساب کرد', home.drawAmount ?? 0, 1000)
      eq('فرم شخصی کل مبلغ را از سهم مالک حساب کرد', personal.drawAmount ?? 0, 800)
    }
  },
  {
    name: 'یکجا کردن سایز تکراری، رسید خرید در راه را پنهان نمی‌کند',
    run: async () => {
      const supplier = await newSupplier()
      const a = await makeVariant()
      const b = await makeVariant()
      const source = (await db.variants.get(b))!.productId
      const target = (await db.variants.get(a))!.productId
      await addPurchase(buy(supplier, b, 2, 100, { paid: 0 }))
      const pending = await addPurchase(buy(supplier, b, 4, 100, { paid: 0, received: false }))
      const before = await netWorth()
      await throws('ادغام تا رسیدن جنس رد شود', () => mergeProducts(target, [source]))
      eq('تعدیل ادغام ناتمام باقی نماند', await db.adjustments.count(), 0)
      is('سایز مبدأ هنوز فعال است', !!(await db.variants.get(b))!.deleted, false)
      eq('گدام مبدأ دست‌نخورده', await stockOf(b), 2)
      await db.variants.update(b, { deleted: true })
      await throws('رسید به سایز حذف‌شده ثبت نشود', () => receivePurchase(pending))
      is('خرید همچنان در راه است', (await db.purchases.get(pending))!.received, false)
      await db.variants.update(b, { deleted: false })
      await receivePurchase(pending)
      await mergeProducts(target, [source])
      const after = await netWorth()
      eq('هر شش جوره در گدام است', await stockOf(a), 6)
      eq('دارایی خالص ثابت ماند', after.assets, before.assets)
      eq('بدهی ثابت ماند', after.payables, before.payables)
      eq('پول ثابت ماند', after.cash, before.cash)
      eq('رسید و دو تعدیل در دفتر ماند', await db.adjustments.count(), 3)
      eq('کنترل سالم', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'سند با حساب حذف‌شده، قیمت نامعتبر یا مرجوعی حساب دیگر اثری نمی‌گذارد',
    run: async () => {
      const s = await newSupplier()
      const c = await newCustomer()
      const other = await newCustomer('دیگر')
      const v = await makeVariant()
      const purchase = await addPurchase(buy(s, v, 8, 100, { paid: 0 }))
      const sale = await addSale(sell(v, 1, 200, { customerId: c, paid: 0 }))
      const back: ReturnDoc = {
        date: Date.now(), kind: 'customer', refId: sale, partyId: c, partyName: 'مشتری',
        lines: [{ ...sell(v, 1, 200).lines[0], restock: true }], reason: 'آزمایش', settlement: 'reduceDebt', amount: 200
      }
      const snapshot = async () => JSON.stringify(await Promise.all([
        db.variants.toArray(), db.suppliers.toArray(), db.customers.toArray(), db.cashMovements.toArray(),
        db.sales.toArray(), db.purchases.toArray(), db.returns.toArray(), db.adjustments.toArray()
      ]))
      await db.customers.update(other, { deleted: true })
      const before = await snapshot()
      await throws('مشتری حذف شده', () => addSale(sell(v, 1, 200, { customerId: other, paid: 0 })))
      await throws('مشتری گمشده', () => addSale(sell(v, 1, 200, { customerId: 99999, paid: 0 })))
      await throws('نقد نامعتبر', () => addSale(sell(v, 1, 200, { paid: NaN })))
      await throws('خرید با حوالهٔ بی‌صراف', () => addPurchase(buy(s, v, 1, 100, { paid: 0, sarrafAmount: 50 })))
      await throws('فروشنده گمشده', () => addPurchase(buy(99999, v, 1, 100, { paid: 0 })))
      await throws('مرجوعی فاکتور گمشده', () => addCustomerReturn({ ...back, refId: 99999 }))
      await throws('مرجوعی به حساب دیگر', () => addCustomerReturn({ ...back, partyId: other }))
      await throws('تعداد منفی بدون فاکتور', () => addCustomerReturn({ ...back, refId: undefined, lines: [{ ...back.lines[0], qty: -1 }] }))
      const supplierBack: ReturnDoc = { ...back, kind: 'supplier', refId: purchase, amount: 100, partyId: s }
      await throws('مرجوعی با خرید گمشده', () => addSupplierReturn({ ...supplierBack, refId: 99999 }))
      await throws('مرجوعی به فروشندهٔ گمشده', () => addSupplierReturn({ ...supplierBack, refId: undefined, partyId: 99999 }))
      is('تمام حساب‌ها و سندها بدون تغییر', await snapshot(), before)
    }
  },
  {
    name: 'برداشت شریک در روز انتخاب‌شده و جلوگیری از آمیختن حساب شریک‌ها',
    run: async () => {
      const start = startOfDay(Date.now() - 3 * 86400000)
      const partner = { name: 'شریک آزمایشی', capital: 10000, share: 17, bringsCash: true, profitShareStart: start }
      await addPartner(partner)
      await throws('نام تکراری', () => addPartner({ ...partner, name: ' شریک آزمایشی ' }))
      const lender = await db.suppliers.add({ name: partner.name, kind: 'lender', balance: 500 })
      await throws('تبدیل به شریک هم‌نام', () => convertLoanToCapital(lender, 10))
      eq('قرض دست‌نخورده', (await db.suppliers.get(lender))!.balance, 500)
      await throws('برداشت پیش از شراکت', () => addPartnerWithdrawal(partner.name, 250, '', start - 1))
      const expense: Expense = { type: 'home', date: start - 1, categoryName: 'خانه', amount: 100 }
      await throws('مصرف پیش از شراکت', () => addExpense({ ...expense }, partner.name))
      const expenseId = await addExpense({ ...expense, date: start }, partner.name)
      await throws('اصلاح به پیش از شروع', () => correctExpense(expenseId, { date: start - 1, amount: 100, cashPaid: 100, reason: 'آزمایش' }))
      await addPartnerWithdrawal(partner.name, 250, 'برداشت', start + 100)
      eq('تاریخ برداشت', (await db.cashMovements.filter(m => m.type === 'withdrawal').first())!.date, start + 100)
      eq('فقط دو برداشت درست', await cashBalance(), 9650)
      eq('سند اصلی باقی ماند', await db.expenses.count(), 1)
    }
  },
  {
    name: 'سهم مالک در مصرف شخصی بر اساس فیصدی روز مصرف تعیین می‌شود',
    run: async () => {
      const id = await db.suppliers.add({ name: 'شریک', kind: 'partner', balance: 0, share: 100 })
      await seedCash(500)
      const today = startOfDay()
      await setPartnerShare(id, 80, today)
      const expense = { type: 'personal' as const, categoryName: 'شخصی', amount: 100 }
      await throws('روز پیش سهم آزاد نداشت', () => addExpense({ ...expense, date: today - 1 }, null))
      await addExpense({ ...expense, date: today }, null)
      eq('فقط مصرف امروز ثبت شد', await db.expenses.count(), 1)
      eq('فقط یک بار از صندوق کم شد', await cashBalance(), 400)
    }
  },
  {
    name: 'سهم مالک و شریک هر دو در فرم مصرف خانه و شخصی قابل انتخاب‌اند',
    run: async () => {
      const catId = await db.expenseCategories.add({ name: 'کتگوری آزمایشی' })
      const partnerId = await db.suppliers.add({ name: 'شریک آزمایشی', kind: 'lender', balance: 1000 })
      const creditorId = await db.suppliers.add({ name: 'طلبکار آزمایشی', kind: 'expenseCreditor', balance: 0 })
      await seedCash(5000)
      const variantId = await makeVariant({ stockQty: 7 })
      await convertLoanToCapital(partnerId, 30)

      const host = document.createElement('div')
      document.body.append(host)
      const root = createRoot(host)
      let saves = 0
      const click = (label: string) => Array.from(host.querySelectorAll('button'))
        .find(button => button.textContent?.trim() === label)!.click()
      try {
        root.render(createElement(NewExpenseModal, { onClose: () => { saves++ } }))
        await waitUntil(() => host.textContent?.includes('کتگوری آزمایشی') === true)
        click('خانه')
        await waitUntil(() => host.querySelectorAll('select').length === 2)
        const [recipient, category] = host.querySelectorAll('select')
        is('سهم مالک و شریک در فهرست‌اند', Array.from(recipient.options).map(option => option.text).join('، '),
          'انتخاب کنید...، سهم مالک، شریک آزمایشی')
        is('شریک یگانه پیش‌فرض نیست', recipient.value, '')
        chooseSelect(category, String(catId))
        fillInput(host.querySelector('input[inputmode="numeric"]')!, '600')
        click('ذخیره')
        await waitUntil(() => host.textContent?.includes('انتخاب کنید این پول از سهم چه کسی کم شود') === true)
        eq('بدون انتخاب سهم سندی ثبت نشد', await db.expenses.count(), 0)
        chooseSelect(recipient, 'owner')
        click('نقد و قرض')
        await waitUntil(() => host.querySelectorAll('select').length === 3)
        fillInput(host.querySelectorAll('input[inputmode="numeric"]')[1], '200')
        chooseSelect(host.querySelectorAll('select')[2], String(creditorId))
        click('ذخیره')
        await waitUntil(() => saves === 1)

        click('شخصی')
        await waitUntil(() => host.textContent?.includes('مصرف شخصی حساب می‌شود') === true)
        is('سهم مالک در فرم شخصی هم موجود است', Array.from(recipient.options).some(option => option.text === 'سهم مالک'), true)
        chooseSelect(recipient, String(partnerId))
        click('نقدی')
        await waitUntil(() => host.querySelectorAll('select').length === 2)
        fillInput(host.querySelector('input[inputmode="numeric"]')!, '100')
        click('ذخیره')
        await waitUntil(() => saves === 2)
      } finally {
        root.unmount()
        host.remove()
      }

      const expenses = await db.expenses.toArray()
      const home = expenses.find(expense => expense.type === 'home')!
      const personal = expenses.find(expense => expense.type === 'personal')!
      is('مصرف خانه به سهم مالک ثبت شد', home.partnerName, undefined)
      eq('کل مصرف خانه در برداشت مالک ثبت شد', home.drawAmount ?? 0, 600)
      is('مصرف شخصی به نام شریک ثبت شد', personal.partnerName, 'شریک آزمایشی')
      eq('صندوق فقط به اندازهٔ پرداخت نقدی کم شد', await cashBalance(), 4700)
      eq('باقی مصرف به حساب طلبکار نشست', (await db.suppliers.get(creditorId))!.balance, 400)
      eq('گدام دست نخورده ماند', (await db.variants.get(variantId))!.stockQty, 7)
      eq('مفاد تجارت تغییر نکرد', await profitAndLoss(), 0)
      const movement = (await db.cashMovements.filter(row => row.type === 'homeExpense' && row.refId === home.id).first())!
      is('سند صندوق به نام شریک نیست', movement.partnerName, undefined)
      is('مصرف مالک دوبار حساب نمی‌شود', movement.drawAccountedByExpense, true)
    }
  },
  {
    name: 'مصارف روزانه — روز باز، عقب‌مانده و روز بسته',
    run: async () => {
      const day1 = Date.parse('2026-08-10T12:00:00')
      const day2 = Date.parse('2026-08-11T12:00:00')
      const day3 = Date.parse('2026-08-12T19:00:00')
      const catId = (await db.expenseCategories.add({
        name: 'چای صبح',
        dailyEnabled: true,
        dailyFrom: day1,
        dailyDefaultAmount: 50,
        dailyDefaultPaymentMode: 'cash'
      })) as number
      await seedCash(1000)

      let missing = await dailyExpenseItems(day3)
      eq('سه روز باز سه یادآوری دارد', missing.length, 3)
      is('مبلغ پیشنهادی ذخیره است', missing[0].category.dailyDefaultAmount, 50)

      await addExpense({ date: day1, type: 'business', categoryId: catId, categoryName: 'چای صبح', amount: 60 } as Expense)
      missing = await dailyExpenseItems(day3)
      eq('ثبت مبلغ واقعی روز اول را کامل کرد', missing.length, 2)

      const cashBeforeClose = await cashBalance()
      const profitBeforeClose = await profitAndLoss()
      await setShopClosed(day2, true)
      missing = await dailyExpenseItems(day3)
      eq('روز بسته از عقب‌مانده حذف شد', missing.length, 1)
      eq('روز بسته صندوق را تغییر نداد', await cashBalance(), cashBeforeClose)
      eq('روز بسته مفاد را تغییر نداد', await profitAndLoss(), profitBeforeClose)

      const beforeHour = await dailyReminderItems(Date.parse('2026-08-12T10:00:00'), 18)
      eq('پیش از ساعت یادآوری امروز هشدار نمی‌آید', beforeHour.length, 0)
      const afterHour = await dailyReminderItems(day3, 18)
      eq('بعد از ساعت یادآوری امروز ظاهر می‌شود', afterHour.length, 1)

      await setShopClosed(day3, true)
      eq('بستن امروز یادآوری را خاموش کرد', (await dailyExpenseItems(day3)).length, 0)
      await setShopClosed(day3, false)
      eq('بازکردن دوبارهٔ روز یادآوری را برگرداند', (await dailyExpenseItems(day3)).length, 1)

      await addExpense({ date: day3, type: 'business', categoryId: catId, categoryName: 'چای صبح', amount: 75 } as Expense)
      eq('ثبت امروز همهٔ عقب‌مانده‌ها را تکمیل کرد', (await dailyExpenseItems(day3)).length, 0)
      eq('مبلغ روزانه ثابت نماند و مبلغ واقعی ثبت شد', (await db.expenses.filter((e) => e.categoryId === catId && e.date === day3).first())!.amount, 75)

      const listHost = document.createElement('div')
      document.body.append(listHost)
      const listRoot = createRoot(listHost)
      try {
        listRoot.render(createElement(DailyExpenseChecklist))
        await waitUntil(() => listHost.textContent?.includes('مصارف روزانه') === true)
        is('چک‌لیست می‌گوید ثبت خودکار نیست', listHost.textContent?.includes('ثبت خودکار نیست'), true)
        is('دکمه روز بسته دارد', listHost.textContent?.includes('امروز دکان بسته است'), true)
      } finally {
        listRoot.unmount()
        listHost.remove()
      }

      const catHost = document.createElement('div')
      document.body.append(catHost)
      const catRoot = createRoot(catHost)
      try {
        catRoot.render(createElement(CategoryManager, { onClose: () => undefined }))
        await waitUntil(() => catHost.textContent?.includes('روزانه ✓') === true)
        is('مدیریت کتگوری نشان روزانه دارد', catHost.textContent?.includes('روزانه ✓'), true)
      } finally {
        catRoot.unmount()
        catHost.remove()
      }
    }
  },
  {
    name: 'جنس در راه — پیش از رسید به گدام اضافه نشود',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const pid = await addPurchase(buy(supId, vId, 20, 500, { received: false, paid: 0 }))
      eq('گدام هنوز خالی', await stockOf(vId), 0)
      eq('قرض ما به تأمین‌کننده', (await db.suppliers.get(supId))!.balance, 10000)
      await receivePurchase(pid)
      eq('بعد از رسید، گدام پر شد', await stockOf(vId), 20)
      eq('قیمت تمام‌شده', await costOf(vId), 500)
      is('خرید به حالت رسیده رفت', (await db.purchases.get(pid))!.received, true)
    }
  },
  {
    name: 'اصلاح قیمت خرید — گدام ثابت و قرض تأمین‌کننده درست شود',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const pid = await addPurchase(buy(supId, vId, 20, 500, { paid: 0 }))

      await correctPurchasePrices(pid, [600])

      const purchase = (await db.purchases.get(pid))!
      eq('تعداد گدام تغییر نکرد', await stockOf(vId), 20)
      eq('قیمت تمام‌شده اصلاح شد', await costOf(vId), 600)
      eq('قیمت فی جوړه در فاکتور اصلاح شد', purchase.lines[0].unitCost, 600)
      eq('مجموع فاکتور اصلاح شد', purchase.total, 12000)
      eq('قرض تأمین‌کننده به اندازهٔ تفاوت اصلاح شد', (await db.suppliers.get(supId))!.balance, 12000)
      eq('صندوق تغییر نکرد', await cashBalance(), 0)
      eq('کنترل حساب‌ها اختلافی پیدا نکرد', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'اصلاح کامل خرید — جنس، تعداد و قیمت با پرداخت ثابت عوض شود',
    run: async () => {
      const supId = await newSupplier()
      const v1 = await makeVariant()
      const v2 = await makeVariant({ size: '43' })
      const pid = await addPurchase(buy(supId, v1, 10, 500, { paid: 0 }))

      await correctPurchase(pid, [{ variantId: v2, qty: 8, unitCost: 600 }])

      const purchase = (await db.purchases.get(pid))!
      eq('جنس اشتباه از گدام برگشت', await stockOf(v1), 0)
      eq('جنس درست وارد گدام شد', await stockOf(v2), 8)
      eq('قیمت جنس درست شد', await costOf(v2), 600)
      eq('مجموع فاکتور درست شد', purchase.total, 4800)
      eq('قرض تأمین‌کننده درست شد', (await db.suppliers.get(supId))!.balance, 4800)
      eq('پرداخت ثابت ماند', purchase.paid, 0)
      is('تأمین‌کننده ثابت ماند', purchase.supplierId, supId)
      eq('کنترل حساب‌ها اختلافی ندارد', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'اصلاح کامل خرید در راه — فقط سند عوض شود و هنگام رسید درست وارد شود',
    run: async () => {
      const supId = await newSupplier()
      const v1 = await makeVariant()
      const v2 = await makeVariant({ size: '44' })
      const pid = await addPurchase(buy(supId, v1, 10, 500, { received: false, paid: 0 }))

      await correctPurchase(pid, [{ variantId: v2, qty: 6, unitCost: 700 }])
      eq('جنس قبلی وارد گدام نشد', await stockOf(v1), 0)
      eq('جنس درست هنوز در راه است', await stockOf(v2), 0)
      eq('قرض خرید در راه اصلاح شد', (await db.suppliers.get(supId))!.balance, 4200)

      await receivePurchase(pid)
      eq('هنگام رسید فقط جنس درست وارد شد', await stockOf(v2), 6)
      eq('قیمت درست هنگام رسید ثبت شد', await costOf(v2), 700)
    }
  },
  {
    name: 'اصلاح کامل خرید رسیده از راه — سند رسید نیز اصلاح شود',
    run: async () => {
      const supId = await newSupplier()
      const v1 = await makeVariant()
      const v2 = await makeVariant({ size: '45' })
      const pid = await addPurchase(buy(supId, v1, 10, 500, { received: false, paid: 0 }))
      await receivePurchase(pid)

      await correctPurchase(pid, [{ variantId: v2, qty: 7, unitCost: 650 }])

      eq('رسید قبلی از گدام برگشت', await stockOf(v1), 0)
      eq('رسید درست وارد گدام شد', await stockOf(v2), 7)
      eq('قرض درست شد', (await db.suppliers.get(supId))!.balance, 4550)
      const receipts = await db.adjustments.filter((a) => !a.deleted && a.reason === 'purchaseReceived' && a.refId === pid).toArray()
      eq('یک سند رسید زنده ماند', receipts.length, 1)
      eq('سند رسید به جنس درست وصل است', receipts[0].variantId, v2)
      const encoded = await encodeRefs('adjustments', receipts[0] as unknown as Record<string, unknown>)
      is('رسید برای همگام‌سازی به uuid خرید وصل شد', encoded.purchaseUuid, (await db.purchases.get(pid))!.uuid)
      const decoded = await decodeRefs('adjustments', encoded)
      eq('uuid خرید در موبایل به id محلی برمی‌گردد', decoded.refId as number, pid)
      eq('کنترل حساب‌ها اختلافی ندارد', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'باطل‌کردن خرید اشتباهی — گدام، قرض و صندوق کامل برگردد',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await seedCash(10000)
      const pid = await addPurchase(buy(supId, vId, 10, 500, { paid: 2000 }))

      const impact = (await cancelPurchaseImpact(pid))!
      eq('پیش‌نمایش تعداد خروج از گدام', impact.stockChanges[0].qtyChange, -10)
      eq('پیش‌نمایش پول برگشتی', impact.cashReturn, 2000)
      eq('پیش‌نمایش کاهش قرض', impact.supplierDebtDecrease, 3000)

      await cancelPurchase(pid)
      eq('جنس خرید اشتباهی از گدام خارج شد', await stockOf(vId), 0)
      eq('قرض خرید اشتباهی حذف شد', (await db.suppliers.get(supId))!.balance, 0)
      eq('پول نقد به صندوق برگشت', await cashBalance(), 10000)
      is('سند برای سابقه باطل ماند', (await db.purchases.get(pid))!.deleted, true)
      eq('کنترل حساب‌ها اختلافی ندارد', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'باطل‌کردن خرید در راه و رسیده — هر دو بدون موجودی یا قرض بمانند',
    run: async () => {
      const supId = await newSupplier()
      const v1 = await makeVariant()
      const pending = await addPurchase(buy(supId, v1, 10, 500, { received: false, paid: 0 }))
      await cancelPurchase(pending)
      eq('خرید در راه موجودی نساخت', await stockOf(v1), 0)
      eq('قرض خرید در راه برگشت', (await db.suppliers.get(supId))!.balance, 0)

      const v2 = await makeVariant({ size: '46' })
      const received = await addPurchase(buy(supId, v2, 9, 600, { received: false, paid: 0 }))
      await receivePurchase(received)
      await cancelPurchase(received)
      eq('خرید رسیده از گدام برگشت', await stockOf(v2), 0)
      eq('قرض خرید رسیده برگشت', (await db.suppliers.get(supId))!.balance, 0)
      eq('سند رسید نیز باطل شد', await db.adjustments.filter((a) => !a.deleted && a.refId === received).count(), 0)
      eq('کنترل حساب‌ها اختلافی ندارد', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'باطل‌کردن خرید — مصارف رسیدن نقد، قرضی و صراف نیز برگردد',
    run: async () => {
      const supId = await newSupplier()
      const sarrafId = (await db.suppliers.add({ name: 'صراف', balance: 0, kind: 'sarraf' })) as number
      const vId = await makeVariant()
      await seedCash(1000)
      const pid = await addPurchase(buy(supId, vId, 10, 500, { paid: 0 }))
      await addLandingCost([pid], 300, 'cash')
      await addLandingCost([pid], 200, 'later')
      await addLandingCost([pid], 100, 'sarraf', { id: sarrafId, name: 'صراف' })
      eq('پیش از ابطال فقط مصرف نقدی از صندوق رفت', await cashBalance(), 700)
      eq('قرض صراف ثبت شد', (await db.suppliers.get(sarrafId))!.balance, 100)

      await cancelPurchase(pid)

      eq('مصرف نقدی رسیدن به صندوق برگشت', await cashBalance(), 1000)
      eq('قرض تأمین‌کننده برگشت', (await db.suppliers.get(supId))!.balance, 0)
      eq('قرض صراف برگشت', (await db.suppliers.get(sarrafId))!.balance, 0)
      eq('گدام برگشت', await stockOf(vId), 0)
      eq('کنترل حساب‌ها اختلافی ندارد', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'رابط اصلاح و ابطال خرید — محدوده و اثرها را واضح نشان دهد',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const pid = await addPurchase(buy(supId, vId, 10, 500, { paid: 0 }))
      const purchase = (await db.purchases.get(pid))!

      const editHost = document.createElement('div')
      document.body.append(editHost)
      const editRoot = createRoot(editHost)
      try {
        editRoot.render(createElement(PurchasePriceCorrectionModal, { purchase, onClose: () => undefined }))
        await waitUntil(() => editHost.textContent?.includes('تأمین‌کننده، پرداخت نقدی و حواله ثابت می‌مانند') === true)
        is('دکمه حذف جنس از خرید دارد', editHost.textContent?.includes('حذف از خرید'), true)
        is('بدون تغییر دوباره ثبت نمی‌کند', editHost.textContent?.includes('معلومات تغییر نکرده است'), true)
      } finally {
        editRoot.unmount()
        editHost.remove()
      }

      const cancelHost = document.createElement('div')
      document.body.append(cancelHost)
      const cancelRoot = createRoot(cancelHost)
      try {
        cancelRoot.render(createElement(PurchaseCancelModal, { purchase, onClose: () => undefined }))
        await waitUntil(() => cancelHost.textContent?.includes('کاهش قرض تأمین‌کننده') === true)
        is('ابطال اثر گدام را نشان می‌دهد', cancelHost.textContent?.includes('اثر بر گدام'), true)
        is('دکمه تأیید صریح دارد', cancelHost.textContent?.includes('این خرید اشتباهی است — باطل شود'), true)
      } finally {
        cancelRoot.unmount()
        cancelHost.remove()
      }
    }
  },
  {
    name: 'اصلاح و ابطال خرید — بعد از فروش حساب گذشته را خراب نکند',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const pid = await addPurchase(buy(supId, vId, 10, 500, { paid: 0 }))
      await addSale(sell(vId, 1, 900))

      await throws('اصلاح کامل بعد از فروش رد شود', () => correctPurchase(pid, [{ variantId: vId, qty: 8, unitCost: 600 }]))
      await throws('ابطال بعد از فروش رد شود', () => cancelPurchase(pid))
      eq('فاکتور زنده ماند', (await db.purchases.get(pid))!.total, 5000)
      eq('گدام دست‌نخورده ماند', await stockOf(vId), 9)
      eq('قرض دست‌نخورده ماند', (await db.suppliers.get(supId))!.balance, 5000)
    }
  },
  {
    name: 'اصلاح قیمت جنس در راه — هنگام رسیدن قیمت درست وارد گدام شود',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const pid = await addPurchase(buy(supId, vId, 10, 500, { received: false, paid: 0 }))

      await correctPurchasePrices(pid, [650])
      eq('پیش از رسید گدام تغییر نکرد', await stockOf(vId), 0)
      eq('قرض با قیمت درست شد', (await db.suppliers.get(supId))!.balance, 6500)

      await receivePurchase(pid)
      eq('تعداد درست وارد گدام شد', await stockOf(vId), 10)
      eq('قیمت درست وارد گدام شد', await costOf(vId), 650)
    }
  },
  {
    name: 'اصلاح قیمت خرید بعد از فروش — مفاد را اصلاح و گدام و پول را ثابت نگه دارد',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const pid = await addPurchase(buy(supId, vId, 10, 500, { paid: 0 }))
      const saleId = await addSale(sell(vId, 1, 900))
      const cashBefore = await cashBalance()

      await correctPurchasePrices(pid, [600])

      eq('قیمت فاکتور اصلاح شد', (await db.purchases.get(pid))!.lines[0].unitCost, 600)
      eq('قرض تأمین‌کننده اصلاح شد', (await db.suppliers.get(supId))!.balance, 6000)
      eq('قیمت خرید در فروش گذشته اصلاح شد', (await db.sales.get(saleId))!.lines[0].unitCost!, 600)
      eq('مفاد فروش گذشته با قیمت درست شد', await profitAndLoss(), 300)
      eq('تعداد گدام تغییر نکرد', await stockOf(vId), 9)
      eq('صندوق تغییر نکرد', await cashBalance(), cashBefore)
      eq('قیمت موجودی باقی‌مانده درست شد', await costOf(vId), 600)
      eq('کنترل حساب‌ها اختلافی پیدا نکرد', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'اصلاح قیمت خرید بعد از چند رویداد — تفاوت را با میانگین وزنی روی فروش‌های بعدی پخش کند',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const firstPurchase = await addPurchase(buy(supId, vId, 10, 500, { paid: 0, date: 1000 }))
      const firstSale = await addSale(sell(vId, 4, 900, { date: 2000 }))
      await addPurchase(buy(supId, vId, 10, 700, { paid: 0, date: 3000 }))
      const secondSale = await addSale(sell(vId, 2, 900, { date: 4000 }))

      await correctPurchasePrices(firstPurchase, [600])

      eq('فروش پیش از خرید دوم قیمت ۶۰۰ گرفت', (await db.sales.get(firstSale))!.lines[0].unitCost!, 600)
      eq('فروش بعد از خرید دوم میانگین ۶۶۲.۵ گرفت', (await db.sales.get(secondSale))!.lines[0].unitCost!, 662.5)
      eq('قیمت موجودی باقی‌مانده میانگین ۶۶۲.۵ شد', await costOf(vId), 662.5)
      eq('تعداد موجودی همان ۱۴ جوړه ماند', await stockOf(vId), 14)
      eq('مفاد هر دو فروش با قیمت‌های درست شد', await profitAndLoss(), 1675)
    }
  },
  {
    name: 'اصلاح قیمت خرید بعد از مرجوعی — قیمت فروش و مرجوعی را یکسان اصلاح کند',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const pid = await addPurchase(buy(supId, vId, 10, 500, { paid: 0, date: 1000 }))
      const saleId = await addSale(sell(vId, 2, 900, { date: 2000 }))
      const sale = (await db.sales.get(saleId))!
      const returnId = await addCustomerReturn({
        date: 3000,
        kind: 'customer',
        partyName: 'مشتری نقدی',
        refId: saleId,
        saleType: sale.saleType,
        lines: [{ ...sale.lines[0], qty: 1, restock: true }],
        reason: 'مرجوعی آزمایشی',
        settlement: 'cashRefund',
        amount: 900
      })

      await correctPurchasePrices(pid, [600])

      eq('قیمت فروش اصلاح شد', (await db.sales.get(saleId))!.lines[0].unitCost!, 600)
      eq('قیمت مرجوعی وابسته نیز اصلاح شد', (await db.returns.get(returnId))!.lines[0].unitCost!, 600)
      eq('فقط مفاد یک جوړهٔ باقی‌مانده حساب شد', await profitAndLoss(), 300)
      eq('موجودی فزیکی دست‌نخورده ماند', await stockOf(vId), 9)
    }
  },
  {
    name: 'اصلاح قیمت خرید — جمع کمتر از پرداخت قبلی رد شود',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await seedCash(5000)
      const pid = await addPurchase(buy(supId, vId, 10, 500, { paid: 5000 }))

      await throws('اضافه‌پرداخت بدون تصفیه ساخته نشود', () => correctPurchasePrices(pid, [400]))
      eq('جمع فاکتور دست‌نخورده ماند', (await db.purchases.get(pid))!.total, 5000)
      eq('قیمت گدام دست‌نخورده ماند', await costOf(vId), 500)
      eq('صندوق دوباره تغییر نکرد', await cashBalance(), 0)
    }
  },
  {
    name: 'همگام‌سازی اصلاح قیمت خرید — موبایل دوم همان حساب را بسازد',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const pid = await addPurchase(buy(supId, vId, 10, 500, { paid: 0 }))
      const original = (await db.purchases.get(pid))!
      const corrected: Purchase = {
        ...original,
        lines: original.lines.map((line) => ({ ...line, unitCost: 600 })),
        total: 6000
      }

      await applyRemoteRow('purchases', {
        uuid: original.uuid!,
        deleted: false,
        data: corrected as unknown as Record<string, unknown>
      })

      eq('موجودی موبایل دوم دوباره اضافه نشد', await stockOf(vId), 10)
      eq('قیمت تمام‌شده در موبایل دوم اصلاح شد', await costOf(vId), 600)
      eq('قرض تأمین‌کننده در موبایل دوم اصلاح شد', (await db.suppliers.get(supId))!.balance, 6000)
      eq('قیمت فاکتور در موبایل دوم اصلاح شد', (await db.purchases.get(pid))!.lines[0].unitCost, 600)

      await applyRemoteRow('purchases', { uuid: original.uuid!, deleted: false, data: corrected as unknown as Record<string, unknown> })
      eq('رسیدن دوبارهٔ همان نسخه موجودی را دو برابر نکرد', await stockOf(vId), 10)
      eq('رسیدن دوبارهٔ همان نسخه قرض را دو برابر نکرد', (await db.suppliers.get(supId))!.balance, 6000)

      await applyRemoteRow('purchases', { uuid: original.uuid!, deleted: true, data: corrected as unknown as Record<string, unknown> })
      await applyRemoteRow('purchases', { uuid: original.uuid!, deleted: true, data: corrected as unknown as Record<string, unknown> })
      eq('سند حذف‌شده حتی با تکرار، موجودی ندارد', await stockOf(vId), 0)
      eq('سند حذف‌شده حتی با تکرار، قرض ندارد', (await db.suppliers.get(supId))!.balance, 0)

      await applyRemoteRow('purchases', { uuid: original.uuid!, deleted: false, data: corrected as unknown as Record<string, unknown> })
      eq('بازگردانی سند یک‌بار موجودی را برگرداند', await stockOf(vId), 10)
      eq('بازگردانی سند یک‌بار قرض را برگرداند', (await db.suppliers.get(supId))!.balance, 6000)
    }
  },
  {
    name: 'همگام‌سازی مفاد اصلاح‌شده — فروش و مرجوعی در موبایل دوم بدون تغییر گدام تازه شوند',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await addPurchase(buy(supId, vId, 10, 500, { paid: 0, date: 1000 }))
      const saleId = await addSale(sell(vId, 2, 900, { date: 2000 }))
      const originalSale = (await db.sales.get(saleId))!
      const returnId = await addCustomerReturn({
        date: 3000,
        kind: 'customer',
        partyName: 'مشتری نقدی',
        refId: saleId,
        lines: [{ ...originalSale.lines[0], qty: 1, restock: true }],
        reason: 'مرجوعی آزمایشی',
        settlement: 'cashRefund',
        amount: 900
      })
      const originalReturn = (await db.returns.get(returnId))!
      const cashBefore = await cashBalance()

      const encoded = await encodeRefs('returns', originalReturn as unknown as Record<string, unknown>)
      is('مرجوعی با uuid به فروش اصلی وصل شد', encoded.saleUuid, originalSale.uuid)
      const decoded = await decodeRefs('returns', encoded)
      eq('uuid فروش در موبایل به id محلی برگشت', decoded.refId as number, saleId)

      const correctedSale = { ...originalSale, lines: originalSale.lines.map((line) => ({ ...line, unitCost: 600 })) }
      await applyRemoteRow('sales', {
        uuid: originalSale.uuid!,
        deleted: false,
        data: correctedSale as unknown as Record<string, unknown>
      })
      const correctedReturn = { ...originalReturn, lines: originalReturn.lines.map((line) => ({ ...line, unitCost: 600 })) }
      await applyRemoteRow('returns', {
        uuid: originalReturn.uuid!,
        deleted: false,
        data: correctedReturn as unknown as Record<string, unknown>
      })

      eq('قیمت فروش در موبایل دوم تازه شد', (await db.sales.get(saleId))!.lines[0].unitCost!, 600)
      eq('قیمت مرجوعی در موبایل دوم تازه شد', (await db.returns.get(returnId))!.lines[0].unitCost!, 600)
      eq('گدام با به‌روزرسانی سندها تغییر نکرد', await stockOf(vId), 9)
      eq('صندوق با به‌روزرسانی سندها تغییر نکرد', await cashBalance(), cashBefore)

      await applyRemoteRow('sales', { uuid: originalSale.uuid!, deleted: false, data: correctedSale as unknown as Record<string, unknown> })
      await applyRemoteRow('returns', { uuid: originalReturn.uuid!, deleted: false, data: correctedReturn as unknown as Record<string, unknown> })
      eq('تکرار پیام همگام‌سازی گدام را تغییر نداد', await stockOf(vId), 9)
    }
  },
  {
    name: 'تبادله — صندوق فقط به اندازهٔ تفاوت قیمت حرکت کند',
    run: async () => {
      const supId = await newSupplier()
      const v1 = await makeVariant()
      const v2 = await makeVariant({ size: '43' })
      await addPurchase(buy(supId, v1, 5, 500, { paid: 0 }))
      await addPurchase(buy(supId, v2, 5, 700, { paid: 0 }))
      await addSale(sell(v1, 1, 900)) // صندوق ۹۰۰
      eq('صندوق بعد از فروش', await cashBalance(), 900)

      // جنس ۹۰۰ پس آمد، جنس ۱٬۲۰۰ گرفت → مشتری ۳۰۰ می‌دهد
      await addExchange(
        {
          date: Date.now(),
          kind: 'customer',
          partyName: 'نقدی',
          lines: [{ variantId: v1, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 1, unitPrice: 900, restock: true }],
          amount: 900,
          settlement: 'cashRefund',
          reason: 'تبادله'
        },
        sell(v2, 1, 1200)
      )
      eq('صندوق فقط ۳۰۰ زیاد شد', await cashBalance(), 1200)
      eq('جنس کهنه برگشت', await stockOf(v1), 5)
      eq('جنس نو رفت', await stockOf(v2), 4)
    }
  },
  {
    name: 'مرجوعی به تأمین‌کننده قرض ما را کم کند',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await addPurchase(buy(supId, vId, 10, 500, { paid: 0 })) // قرض ۵٬۰۰۰
      eq('قرض ما', (await db.suppliers.get(supId))!.balance, 5000)
      await addSupplierReturn({
        date: Date.now(),
        kind: 'supplier',
        partyId: supId,
        partyName: 'تأمین‌کننده',
        lines: [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 2, unitPrice: 500, restock: false }],
        amount: 1000,
        settlement: 'reduceDebt',
        reason: 'خراب'
      })
      eq('قرض ما کم شد', (await db.suppliers.get(supId))!.balance, 4000)
      eq('جنس از گدام رفت', await stockOf(vId), 8)
      eq('صندوق دست‌نخورده', await cashBalance(), 0)
    }
  },
  {
    name: 'حوالهٔ صراف — صندوق فقط قسمت نقد را می‌دهد',
    run: async () => {
      const supId = await newSupplier()
      const sarrafId = (await db.suppliers.add({ name: 'صراف', balance: 0, kind: 'sarraf' })) as number
      const vId = await makeVariant()
      await seedCash(20000) // پر کردن صندوق — فروشِ بی‌جنس با پول اضافه حالا رد می‌شود
      await addPurchase(
        buy(supId, vId, 24, 500, { total: 12000, paid: 2000, sarrafId, sarrafName: 'صراف', sarrafAmount: 10000 })
      )
      eq('تأمین‌کننده تصفیه شد', (await db.suppliers.get(supId))!.balance, 0)
      eq('قرض ما به صراف', (await db.suppliers.get(sarrafId))!.balance, 10000)
      eq('صندوق فقط ۲٬۰۰۰ کم شد', await cashBalance(), 18000)

      await addPayment({ date: Date.now(), partyType: 'supplier', partyId: sarrafId, partyName: 'صراف', amount: 4000 })
      eq('قرض صراف بعد از پرداخت', (await db.suppliers.get(sarrafId))!.balance, 6000)
      eq('صندوق', await cashBalance(), 14000)
    }
  },
  {
    name: 'پرداخت ترکیبی فروشنده — صندوق و طلب نزد صراف را در یک سند حساب کند',
    run: async () => {
      const supplierId = await newSupplier()
      const sarrafId = (await db.suppliers.add({ name: 'صراف احمد', balance: 0, kind: 'sarraf' })) as number
      await seedCash(10000)
      await addOpeningDebt('supplier', supplierId, 'تأمین‌کننده', 5000)
      await addPayment({
        date: Date.now(),
        partyType: 'supplier',
        partyId: sarrafId,
        partyName: 'صراف احمد',
        amount: 2000,
        via: 'cash'
      })

      await addPayment({
        date: Date.now(),
        partyType: 'supplier',
        partyId: supplierId,
        partyName: 'تأمین‌کننده',
        amount: 5000,
        via: 'sarraf',
        sarrafId,
        sarrafName: 'صراف احمد',
        sarrafAmount: 3000
      })

      eq('قرض فروشنده به اندازهٔ کل پرداخت کم شد', (await db.suppliers.get(supplierId))!.balance, 0)
      eq('دو هزار طلب نزد صراف مصرف و فقط هزار قرض شد', (await db.suppliers.get(sarrafId))!.balance, 1000)
      eq('صندوق فقط سهم دو هزار خود را داد', await cashBalance(), 6000)
      const mixed = (await db.payments.filter((p) => p.partyId === supplierId && p.via === 'sarraf' && !p.deleted).first())!
      eq('سهم صراف داخل همان سند ذخیره شد', mixed.sarrafAmount ?? 0, 3000)
      eq('اثر صندوق داخل همان سند ذخیره شد', mixed.cashDelta ?? 0, -2000)
      const encoded = await encodeRefs('payments', mixed as unknown as Record<string, unknown>)
      eq('سهم صراف داخل دادهٔ ارسالی سرور ماند', Number(encoded.sarrafAmount), 3000)
      const decoded = await decodeRefs('payments', encoded)
      eq('موبایل دوم سهم صراف را از سرور دریافت کرد', Number(decoded.sarrafAmount), 3000)
      eq('موبایل دوم صراف درست را شناخت', Number(decoded.sarrafId), sarrafId)

      await db.suppliers.update(supplierId, { balance: 0 })
      await db.suppliers.update(sarrafId, { balance: 0 })
      const docs = await db.payments.filter((p) => !p.deleted).toArray()
      for (const payment of docs) await applyDocEffects('payments', payment as unknown as Record<string, unknown>, false)
      eq('موبایل دوم قرض فروشنده را درست بازسازی کرد', (await db.suppliers.get(supplierId))!.balance, 0)
      eq('موبایل دوم حساب صراف را درست بازسازی کرد', (await db.suppliers.get(sarrafId))!.balance, 1000)

      const impact = (await deletePaymentImpact(mixed.id!))!
      eq('پیش‌نمایش حذف سهم صندوق را برمی‌گرداند', impact.cash, 2000)
      eq('پیش‌نمایش حذف حساب صراف را به طلب قبلی برمی‌گرداند', impact.related?.after ?? 0, -2000)
      await deletePayment(mixed.id!)
      eq('حذف، قرض فروشنده را برگرداند', (await db.suppliers.get(supplierId))!.balance, 5000)
      eq('حذف، طلب قبلی نزد صراف را برگرداند', (await db.suppliers.get(sarrafId))!.balance, -2000)
      eq('حذف، سهم نقدی را به صندوق برگرداند', await cashBalance(), 8000)

      await throws('سهم صراف بیشتر از مبلغ کل ثبت نشود', () =>
        addPayment({
          date: Date.now(),
          partyType: 'supplier',
          partyId: supplierId,
          partyName: 'تأمین‌کننده',
          amount: 1000,
          via: 'sarraf',
          sarrafId,
          sarrafName: 'صراف احمد',
          sarrafAmount: 1200
        })
      )
      eq('سند ناقص قرض فروشنده را تغییر نداد', (await db.suppliers.get(supplierId))!.balance, 5000)
      eq('سند ناقص حساب صراف را تغییر نداد', (await db.suppliers.get(sarrafId))!.balance, -2000)
      eq('سند ناقص صندوق را تغییر نداد', await cashBalance(), 8000)
      is('کنترول حساب‌ها سالم است', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'اصلاح امن پرداخت فروشنده — سند قبلی را با رد حساب جایگزین کند',
    run: async () => {
      const supplierId = await newSupplier()
      const sarrafId = (await db.suppliers.add({ name: 'صراف احمد', balance: 0, kind: 'sarraf' })) as number
      await seedCash(10000)
      await addOpeningDebt('supplier', supplierId, 'تأمین‌کننده', 5000)
      await addPayment({
        date: Date.now(),
        partyType: 'supplier',
        partyId: sarrafId,
        partyName: 'صراف احمد',
        amount: 2000,
        via: 'cash'
      })
      const oldId = await addPayment({
        date: Date.now(),
        partyType: 'supplier',
        partyId: supplierId,
        partyName: 'تأمین‌کننده',
        amount: 5000,
        via: 'sarraf',
        sarrafId,
        sarrafName: 'صراف احمد',
        sarrafAmount: 3000
      })

      const input = {
        date: Date.now(),
        amount: 4000,
        via: 'cash' as const,
        reason: 'سهم صراف اشتباه بود',
        note: 'پرداخت درست'
      }
      const preview = await previewSupplierPaymentCorrection(oldId, input)
      const supplierPreview = preview.accounts.find((row) => row.partyId === supplierId)!
      const sarrafPreview = preview.accounts.find((row) => row.partyId === sarrafId)!
      eq('پیش‌نمایش قرض فروشنده را نشان داد', supplierPreview.after, 1000)
      eq('پیش‌نمایش حساب صراف را به طلب قبلی برگرداند', sarrafPreview.after, -2000)
      eq('پیش‌نمایش صندوق را درست حساب کرد', preview.cash[0].after, 4000)

      const replacementId = await correctSupplierPayment(oldId, input)
      const old = (await db.payments.get(oldId))!
      const replacement = (await db.payments.get(replacementId))!
      is('سند قبلی به‌صورت نرم باطل شد', old.deleted, true)
      is('سند قبلی به سند درست پیوند خورد', old.correctedByUuid, replacement.uuid)
      is('سند درست به سند قبلی پیوند خورد', replacement.correctionOfUuid, old.uuid)
      is('دلیل اصلاح ذخیره شد', replacement.correctionReason, 'سهم صراف اشتباه بود')
      eq('خلاصهٔ مبلغ قبلی ذخیره شد', replacement.correctionPrevious?.amount ?? 0, 5000)
      eq('قرض فروشنده بعد از اصلاح', (await db.suppliers.get(supplierId))!.balance, 1000)
      eq('طلب نزد صراف بعد از اصلاح', (await db.suppliers.get(sarrafId))!.balance, -2000)
      eq('صندوق بعد از برگشت سهم قبلی و ثبت مبلغ درست', await cashBalance(), 4000)
      is('کنترول حساب‌ها بعد از اصلاح سالم است', (await runIntegrityCheck()).mismatches.length, 0)

      await throws('اصلاحی که صندوق را منفی می‌کند کامل برگردد', () =>
        correctSupplierPayment(replacementId, { ...input, amount: 9000, reason: 'آزمایش کمبود صندوق' })
      )
      is('بعد از شکست، سند درست هنوز فعال است', (await db.payments.get(replacementId))!.deleted, undefined)
      eq('بعد از شکست، قرض فروشنده تغییر نکرد', (await db.suppliers.get(supplierId))!.balance, 1000)
      eq('بعد از شکست، حساب صراف تغییر نکرد', (await db.suppliers.get(sarrafId))!.balance, -2000)
      eq('بعد از شکست، صندوق تغییر نکرد', await cashBalance(), 4000)
      is('کنترول حساب‌ها بعد از شکست هم سالم است', (await runIntegrityCheck()).mismatches.length, 0)

      const replacementMovement = await db.cashMovements
        .filter((movement) => !movement.deleted && movement.refId === replacementId && movement.note?.startsWith('اصلاح پرداخت') === true)
        .first()
      is('حرکت صندوق سند اصلاح uuid ثابت دارد', Boolean(replacementMovement?.uuid), true)
      await applyRemoteRow('payments', {
        uuid: replacement.uuid!,
        deleted: false,
        data: {
          ...replacement,
          via: 'sarraf',
          sarrafId,
          sarrafName: 'صراف احمد',
          sarrafAmount: 4000,
          cashDelta: 0
        } as unknown as Record<string, unknown>
      })
      await applyRemoteRow('cashMovements', {
        uuid: replacementMovement!.uuid!,
        deleted: false,
        data: { ...replacementMovement, amount: 0 } as unknown as Record<string, unknown>
      })
      eq('نسخهٔ برندهٔ دستگاه دوم پرداخت تکراری نساخت', await db.payments.filter((p) => !p.deleted && p.uuid === replacement.uuid).count(), 1)
      eq('نسخهٔ برنده حساب صراف را جایگزین کرد', (await db.suppliers.get(sarrafId))!.balance, 2000)
      eq('نسخهٔ برنده حرکت صندوق قبلی را جایگزین کرد', await cashBalance(), 8000)
      is('کنترول حساب‌ها بعد از بردن نسخهٔ دستگاه دوم سالم است', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'فورم پرداخت فروشنده — گزینهٔ ترکیبی سهم صندوق و صراف را ثبت کند',
    run: async () => {
      const supplierId = (await db.suppliers.add({ name: 'شیخ', balance: 5000, kind: 'supplier' })) as number
      const sarrafId = (await db.suppliers.add({ name: 'صراف احمد', balance: -2000, kind: 'sarraf' })) as number
      await seedCash(10000)
      const host = document.createElement('div')
      document.body.append(host)
      const root = createRoot(host)
      try {
        root.render(createElement(PaySupplierModal, { supplierId, onClose: () => undefined }))
        await waitUntil(() => host.textContent?.includes('پرداخت به شیخ') === true)
        const amountInput = Array.from(host.querySelectorAll('label')).find((label) => label.textContent?.includes('مبلغ پرداختی'))?.querySelector('input') as HTMLInputElement
        fillInput(amountInput, '5000')
        // The supplier and the available money changers load independently.
        await waitUntil(() => host.querySelector('option[value="mixed"]') !== null)
        const method = Array.from(host.querySelectorAll('select')).find((select) =>
          Array.from(select.options).some((option) => option.value === 'mixed')
        )!
        method.value = 'mixed'
        method.dispatchEvent(new Event('change', { bubbles: true }))
        await waitUntil(() => host.textContent?.includes('مبلغ از صندوق') === true)

        const sarrafSelect = Array.from(host.querySelectorAll('select')).find((select) =>
          Array.from(select.options).some((option) => option.value === String(sarrafId))
        )!
        sarrafSelect.value = String(sarrafId)
        sarrafSelect.dispatchEvent(new Event('change', { bubbles: true }))
        const cashInput = Array.from(host.querySelectorAll('label')).find((label) => label.textContent?.includes('مبلغ از صندوق'))?.querySelector('input') as HTMLInputElement
        fillInput(cashInput, '2000')
        await waitUntil(() => host.textContent?.includes('از صراف') === true)

        const submit = Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.includes('ثبت پرداخت'))!
        is('دکمه با دو سهم درست فعال شد', submit.disabled, false)
        submit.click()
        await waitUntilAsync(async () => (await db.payments.filter((p) => p.partyId === supplierId && p.via === 'sarraf').count()) === 1)
        const saved = (await db.payments.filter((p) => p.partyId === supplierId && p.via === 'sarraf').first())!
        eq('فورم کل پرداخت را ذخیره کرد', saved.amount, 5000)
        eq('فورم سهم صراف را ذخیره کرد', saved.sarrafAmount ?? 0, 3000)
        eq('فورم سهم صندوق را ذخیره کرد', -(saved.cashDelta ?? 0), 2000)
        eq('فورم فقط هزار قرض جدید صراف ساخت', (await db.suppliers.get(sarrafId))!.balance, 1000)
        eq('فورم دو هزار از صندوق کم کرد', await cashBalance(), 8000)
      } finally {
        root.unmount()
        host.remove()
      }
    }
  },
  {
    name: 'فورم اصلاح پرداخت — اثر قبل و بعد را نشان دهد و سند درست بسازد',
    run: async () => {
      const supplierId = await newSupplier()
      const sarrafId = (await db.suppliers.add({ name: 'صراف احمد', balance: 0, kind: 'sarraf' })) as number
      await seedCash(8000)
      await addOpeningDebt('supplier', supplierId, 'تأمین‌کننده', 5000)
      const oldId = await addPayment({
        date: Date.now(),
        partyType: 'supplier',
        partyId: supplierId,
        partyName: 'تأمین‌کننده',
        amount: 5000,
        via: 'cash'
      })
      const payment = (await db.payments.get(oldId))!
      const host = document.createElement('div')
      document.body.append(host)
      const root = createRoot(host)
      let closed = false
      try {
        root.render(createElement(CorrectSupplierPaymentModal, { payment, onClose: () => { closed = true } }))
        await waitUntil(() => host.textContent?.includes('اصلاح پرداخت') === true)
        const amountInput = Array.from(host.querySelectorAll('label')).find((label) => label.textContent?.includes('مبلغ درست'))?.querySelector('input') as HTMLInputElement
        fillInput(amountInput, '4000')
        await waitUntil(() => Array.from(host.querySelectorAll('select')).some((select) =>
          Array.from(select.options).some((option) => option.value === 'mixed')
        ))
        const method = Array.from(host.querySelectorAll('select')).find((select) =>
          Array.from(select.options).some((option) => option.value === 'mixed')
        )!
        method.value = 'mixed'
        method.dispatchEvent(new Event('change', { bubbles: true }))
        await waitUntil(() => host.textContent?.includes('سهم درست صندوق') === true)
        await waitUntil(() => Array.from(host.querySelectorAll('select')).some((select) =>
          Array.from(select.options).some((option) => option.value === String(sarrafId))
        ))
        const sarrafSelect = Array.from(host.querySelectorAll('select')).find((select) =>
          Array.from(select.options).some((option) => option.value === String(sarrafId))
        )!
        sarrafSelect.value = String(sarrafId)
        sarrafSelect.dispatchEvent(new Event('change', { bubbles: true }))
        const cashInput = Array.from(host.querySelectorAll('label')).find((label) => label.textContent?.includes('سهم درست صندوق'))?.querySelector('input') as HTMLInputElement
        fillInput(cashInput, '1000')
        const reasonInput = Array.from(host.querySelectorAll('label')).find((label) => label.textContent?.includes('دلیل اصلاح'))?.querySelector('input') as HTMLInputElement
        fillInput(reasonInput, 'روش پرداخت اشتباه بود')
        await waitUntil(() => host.textContent?.includes('اثر قبل و بعد') === true)

        const submit = Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.includes('ثبت اصلاح سند'))!
        is('دکمه پس از محاسبهٔ اثر فعال شد', submit.disabled, false)
        submit.click()
        await waitUntilAsync(async () => (await db.payments.get(oldId))?.deleted === true)
        const replacement = await db.payments.filter((p) => !p.deleted && p.correctionOfUuid === payment.uuid).first()
        is('فورم سند جایگزین ساخت', Boolean(replacement), true)
        eq('فورم مبلغ درست را ثبت کرد', replacement?.amount ?? 0, 4000)
        eq('فورم سهم صراف را ثبت کرد', replacement?.sarrafAmount ?? 0, 3000)
        eq('فورم سهم صندوق را ثبت کرد', -(replacement?.cashDelta ?? 0), 1000)
        is('فورم بعد از موفقیت بسته شد', closed, true)
      } finally {
        root.unmount()
        host.remove()
      }
    }
  },
  {
    name: 'قرض قبلی — صندوق و مفاد را تغییر ندهد',
    run: async () => {
      const cId = await newCustomer()
      const supId = await newSupplier()
      await addOpeningDebt('customer', cId, 'مشتری', 7000, 'دفتر کهنه')
      await addOpeningDebt('supplier', supId, 'تأمین‌کننده', 3000)
      eq('قرض مشتری', (await db.customers.get(cId))!.balance, 7000)
      eq('قرض ما به تأمین‌کننده', (await db.suppliers.get(supId))!.balance, 3000)
      eq('صندوق دست‌نخورده', await cashBalance(), 0)
      eq('مفاد دست‌نخورده', await profitAndLoss(), 0)

      await addPayment({ date: Date.now(), partyType: 'customer', partyId: cId, partyName: 'مشتری', amount: 2000 })
      eq('بعد از دریافت ۲٬۰۰۰', (await db.customers.get(cId))!.balance, 5000)
      eq('صندوق', await cashBalance(), 2000)
    }
  },
  {
    name: 'کسر صندوق — هر سه راه درست کار کند',
    run: async () => {
      const vId = await makeVariant()

      // راه اول: مصرف «کسر صندوق» — از مفاد کم می‌شود
      await seedCash(10000)
      await reconcile(9700, 'شمارش شام', { mode: 'expense' })
      eq('صندوق برابر شمارش شد', await cashBalance(), 9700)
      eq('مصرف کسر صندوق ثبت شد', (await db.expenses.toArray()).reduce((s, e) => s + e.amount, 0), 300)
      eq('مفاد ۳۰۰ کم شد', await profitAndLoss(), -300)

      // راه دوم: به حساب شخص مسئول
      const cId = await newCustomer('فروشنده')
      await reconcile(9500, undefined, { mode: 'debt', customerId: cId, customerName: 'فروشنده' })
      eq('صندوق', await cashBalance(), 9500)
      eq('قرض فروشنده', (await db.customers.get(cId))!.balance, 200)
      eq('مفاد تغییر نکرد', await profitAndLoss(), -300)

      // راه سوم: فقط تنظیم
      await reconcile(9400, undefined, { mode: 'adjust' })
      eq('صندوق', await cashBalance(), 9400)
      eq('مفاد تغییر نکرد', await profitAndLoss(), -300)
    }
  },
  {
    name: 'دفتر مشتری با قرض ذخیره‌شده برابر باشد',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const cId = await newCustomer()
      await addPurchase(buy(supId, vId, 20, 500, { paid: 0 }))

      await addOpeningDebt('customer', cId, 'مشتری', 3000, 'دفتر کهنه') // قرض ۳٬۰۰۰
      await addSale(sell(vId, 2, 900, { customerId: cId, customerName: 'مشتری', paid: 0 })) // +۱٬۸۰۰ → ۴٬۸۰۰
      await addSale(sell(vId, 1, 900, { customerId: cId, customerName: 'مشتری' })) // نقدی → بی‌اثر
      await addPayment({ date: Date.now(), partyType: 'customer', partyId: cId, partyName: 'مشتری', amount: 1000 }) // → ۳٬۸۰۰
      await addCustomerReturn({
        date: Date.now(),
        kind: 'customer',
        partyId: cId,
        partyName: 'مشتری',
        lines: [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 1, unitPrice: 900, restock: true }],
        amount: 900,
        settlement: 'reduceDebt',
        reason: 'خراب'
      }) // → ۲٬۹۰۰

      eq('قرض ذخیره‌شده', (await db.customers.get(cId))!.balance, 2900)
      eq('جمع دفتر مشتری', await customerLedgerEnd(cId), 2900)
      eq('دفتر و عدد دقیقاً برابر', (await customerLedgerEnd(cId)) - (await db.customers.get(cId))!.balance, 0)

      // فروش نقدی نباید سطر قرض بسازد
      const sales = await db.sales.filter((x) => x.customerId === cId).toArray()
      const payments = await db.payments.filter((x) => x.partyType === 'customer' && x.partyId === cId).toArray()
      const returns = await db.returns.filter((r) => r.kind === 'customer' && r.partyId === cId).toArray()
      eq('تعداد سطرهای دفتر', buildCustomerLedger(sales, payments, returns).length, 4)
    }
  },
  {
    name: 'دفتر صندوق با موجودی ذخیره‌شده برابر باشد',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const cId = await newCustomer()
      await seedCash(100000)
      const pid = await addPurchase(buy(supId, vId, 40, 500))
      await addLandingCost([pid], 2000, 'cash')
      await addSale(sell(vId, 10, 900, { customerId: cId, customerName: 'مشتری', paid: 5000 }))
      const catId = (await db.expenseCategories.add({ name: 'کرایه' })) as number
      await addExpense({ date: Date.now(), type: 'business', categoryId: catId, categoryName: 'کرایه', amount: 1500 } as Expense)
      await addPayment({ date: Date.now(), partyType: 'customer', partyId: cId, partyName: 'مشتری', amount: 4000 })
      await addPartnerWithdrawal('مالک', 3000)
      await reconcile(80000, 'شمارش شام', { mode: 'adjust' })

      eq('موجودی صندوق', await cashBalance(), 80000)
      eq('جمع دفتر صندوق', await cashLedgerEnd(), 80000)
      eq('دفتر و صندوق دقیقاً برابر', (await cashLedgerEnd()) - (await cashBalance()), 0)
    }
  },
  {
    name: 'هیچ افغانی در تقسیم مصارف رسیدن گم نشود',
    run: async () => {
      const supId = await newSupplier()
      const v1 = await makeVariant()
      const v2 = await makeVariant({ size: '43' })
      const v3 = await makeVariant({ size: '44' })
      await seedCash(200000)
      // ۳ خرید با تعداد نابرابر، مصرف رسیدن ۱٬۰۰۰ که به ۳ تقسیم نمی‌شود
      const p1 = await addPurchase(buy(supId, v1, 1, 500))
      const p2 = await addPurchase(buy(supId, v2, 1, 500))
      const p3 = await addPurchase(buy(supId, v3, 1, 500))
      await addLandingCost([p1, p2, p3], 1000, 'later')

      const ps = await db.purchases.bulkGet([p1, p2, p3])
      const shares = ps.map((p) => p!.landingCost ?? 0)
      eq('جمع سهم‌ها دقیقاً برابر مبلغ کل', shares.reduce((a, b) => a + b, 0), 1000)
      is('هر سهم عدد صحیح است', shares.every((x) => Number.isInteger(x)), true)

      // ارزش گدام باید دقیقاً ۱٬۵۰۰ + ۱٬۰۰۰ شود
      const vs = await db.variants.filter((v) => !v.deleted).toArray()
      eq('ارزش گدام بعد از مصارف رسیدن', vs.reduce((s, v) => s + v.stockQty * v.purchasePrice, 0), 2500)

      // پرداخت بعدی نباید صندوق را اعشاری کند
      for (const id of [p1, p2, p3]) await payLanding(id)
      const cash = await cashBalance()
      is('صندوق عدد صحیح ماند', Number.isInteger(cash), true)
      eq('صندوق', cash, 200000 - 1500 - 1000)
    }
  },
  {
    name: 'تقسیم مبلغ به سهم‌های صحیح — بدون گم شدن و بدون اضافه شدن',
    run: async () => {
      const cases: [number, number[]][] = [
        [1000, [1, 1, 1]],
        [100, [3, 3, 3, 3]],
        [7, [1, 1, 1, 1, 1]],
        [12345, [7, 11, 13]],
        [5000, [100]],
        [1, [1, 1, 1]]
      ]
      let allOk = true
      let allInt = true
      for (const [total, weights] of cases) {
        const parts = allocate(total, weights)
        if (parts.reduce((a, b) => a + b, 0) !== total) allOk = false
        if (!parts.every((x) => Number.isInteger(x) && x >= 0)) allInt = false
      }
      is('جمع سهم‌ها همیشه دقیقاً برابر مبلغ', allOk, true)
      is('همهٔ سهم‌ها عدد صحیح و نامنفی', allInt, true)
      eq('مبلغ اعشاری هم گرد می‌شود', afn(1666.7), 1667)
      eq('تقسیم نابرابر', allocate(100, [7, 11, 13]).reduce((a, b) => a + b, 0), 100)
    }
  },
  {
    name: 'صندوق و قرض‌ها همیشه عدد صحیح بمانند',
    run: async () => {
      const supId = await newSupplier()
      const cId = await newCustomer()
      const v1 = await makeVariant()
      const v2 = await makeVariant({ size: '43' })
      await seedCash(50000)
      const p1 = await addPurchase(buy(supId, v1, 7, 333))
      const p2 = await addPurchase(buy(supId, v2, 11, 777, { paid: 0 }))
      await addLandingCost([p1, p2], 999, 'cash')
      await addSale(sell(v1, 3, 1234, { customerId: cId, customerName: 'مشتری', paid: 1000 }))
      await addPayment({ date: Date.now(), partyType: 'customer', partyId: cId, partyName: 'مشتری', amount: 333 })

      const cash = await cashBalance()
      const cBal = (await db.customers.get(cId))!.balance
      const sBal = (await db.suppliers.get(supId))!.balance
      const moves = await db.cashMovements.toArray()
      is('صندوق عدد صحیح', Number.isInteger(cash), true)
      is('قرض مشتری عدد صحیح', Number.isInteger(cBal), true)
      is('قرض تأمین‌کننده عدد صحیح', Number.isInteger(sBal), true)
      is('هر حرکت صندوق عدد صحیح', moves.every((m) => Number.isInteger(m.amount)), true)
      eq('جمع دفتر صندوق برابر صندوق', (await cashLedgerEnd()) - cash, 0)
      eq('جمع دفتر مشتری برابر قرض', (await customerLedgerEnd(cId)) - cBal, 0)
    }
  },
  {
    name: 'کنترل حساب‌ها — دکان سالم هیچ اشکالی ندهد',
    run: async () => {
      const supId = await newSupplier()
      const sarrafId = (await db.suppliers.add({ name: 'صراف', balance: 0, kind: 'sarraf' })) as number
      const cId = await newCustomer()
      const v1 = await makeVariant()
      const v2 = await makeVariant({ size: '43' })
      await seedCash(300000)

      // خرید نقدی، خرید قرضی، خرید حواله‌ای، خرید «در راه» که بعداً رسید
      const p1 = await addPurchase(buy(supId, v1, 40, 500))
      await addPurchase(buy(supId, v2, 20, 700, { paid: 0 }))
      await addPurchase(buy(supId, v1, 10, 500, { total: 5000, paid: 1000, sarrafId, sarrafName: 'صراف', sarrafAmount: 4000 }))
      const p4 = await addPurchase(buy(supId, v2, 15, 700, { received: false, paid: 0 }))
      await receivePurchase(p4)
      await addLandingCost([p1], 2000, 'cash')

      // فروش نقدی و قرضی، دریافت، مرجوعی مشتری و تأمین‌کننده، تعدیل، قرض قبلی
      await addSale(sell(v1, 5, 900))
      await addSale(sell(v1, 10, 900, { customerId: cId, customerName: 'مشتری', paid: 3000 }))
      await addPayment({ date: Date.now(), partyType: 'customer', partyId: cId, partyName: 'مشتری', amount: 2000 })
      await addOpeningDebt('customer', cId, 'مشتری', 1500)
      await addCustomerReturn({
        date: Date.now(),
        kind: 'customer',
        partyId: cId,
        partyName: 'مشتری',
        lines: [{ variantId: v1, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 2, unitPrice: 900, restock: true }],
        amount: 1800,
        settlement: 'reduceDebt',
        reason: 'خراب'
      })
      await addSupplierReturn({
        date: Date.now(),
        kind: 'supplier',
        partyId: supId,
        partyName: 'تأمین‌کننده',
        lines: [{ variantId: v2, productName: 'اسپرتکس', size: '43', color: 'سیاه', qty: 3, unitPrice: 700, restock: false }],
        amount: 2100,
        settlement: 'reduceDebt',
        reason: 'خراب'
      })
      await db.adjustments.add({
        date: Date.now(),
        variantId: v2,
        productName: 'اسپرتکس',
        size: '43',
        color: 'سیاه',
        qtyChange: -1,
        reason: 'damaged'
      })
      await db.variants.update(v2, { stockQty: (await stockOf(v2)) - 1 })
      await addPayment({ date: Date.now(), partyType: 'supplier', partyId: supId, partyName: 'تأمین‌کننده', amount: 5000 })

      const rep = await runIntegrityCheck()
      is('هیچ اشکالی پیدا نشود', rep.mismatches.length, 0)
      eq('تعداد سایزهای کنترل‌شده', rep.variants, 2)
    }
  },
  {
    name: 'کنترل حساب‌ها — عدد خراب را پیدا و اصلاح کند',
    run: async () => {
      const supId = await newSupplier()
      const cId = await newCustomer()
      const vId = await makeVariant()
      await addPurchase(buy(supId, vId, 20, 500, { paid: 0 }))
      await addSale(sell(vId, 4, 900, { customerId: cId, customerName: 'مشتری', paid: 0 }))

      is('پیش از خرابی سالم است', (await runIntegrityCheck()).mismatches.length, 0)

      // سه عدد را دستی خراب می‌کنیم — مثل باگ یا همگام‌سازی نیم‌کاره
      await db.variants.update(vId, { stockQty: 99 })
      await db.customers.update(cId, { balance: 12345 })
      await db.suppliers.update(supId, { balance: 7 })

      const bad = await runIntegrityCheck()
      is('هر سه خرابی پیدا شود', bad.mismatches.length, 3)
      const v = bad.mismatches.find((m) => m.kind === 'variant')!
      eq('موجودی درست محاسبه شود', v.computed, 16)
      eq('تفاوت گزارش شود', v.diff, 83)
      const c = bad.mismatches.find((m) => m.kind === 'customer')!
      eq('قرض درست محاسبه شود', c.computed, 3600)
      const sp = bad.mismatches.find((m) => m.kind === 'supplier')!
      eq('قرض تأمین‌کننده درست محاسبه شود', sp.computed, 10000)

      for (const m of bad.mismatches) await fixMismatch(m)
      is('بعد از اصلاح هیچ اشکالی نماند', (await runIntegrityCheck()).mismatches.length, 0)
      eq('موجودی اصلاح شد', await stockOf(vId), 16)
      eq('قرض مشتری اصلاح شد', (await db.customers.get(cId))!.balance, 3600)
    }
  },
  {
    name: 'تاریخ آخرین خرید هر سایز ثبت شود',
    run: async () => {
      const supId = await newSupplier()
      const v1 = await makeVariant()
      const v2 = await makeVariant({ size: '43' })
      const old = Date.now() - 200 * 86400000
      await addPurchase(buy(supId, v1, 10, 500, { date: old, paid: 0 }))
      is('تاریخ خرید ثبت شد', (await db.variants.get(v1))!.lastPurchaseAt, old)

      const recent = Date.now()
      await addPurchase(buy(supId, v1, 5, 500, { date: recent, paid: 0 }))
      is('تازه‌ترین تاریخ می‌ماند', (await db.variants.get(v1))!.lastPurchaseAt, recent)

      // خرید کهنه‌تر نباید تاریخ را عقب ببرد
      await addPurchase(buy(supId, v1, 5, 500, { date: old, paid: 0 }))
      is('خرید کهنه تاریخ را عقب نبرد', (await db.variants.get(v1))!.lastPurchaseAt, recent)

      // جنس «در راه» تا رسید تاریخ نگیرد
      const pid = await addPurchase(buy(supId, v2, 8, 700, { received: false, paid: 0 }))
      is('جنس در راه تاریخ ندارد', (await db.variants.get(v2))!.lastPurchaseAt, undefined)
      await receivePurchase(pid)
      is('بعد از رسید تاریخ گرفت', typeof (await db.variants.get(v2))!.lastPurchaseAt, 'number')
    }
  },
  {
    name: 'قرض از یک شخص — مفاد خیالی نسازد',
    run: async () => {
      // دکان: گدام ۴۰۰٬۰۰۰ + نقد ۱۰۰٬۰۰۰ − قرض تأمین‌کننده ۴۰۰٬۰۰۰ = دارایی خالص ۱۰۰٬۰۰۰
      const meId = (await db.suppliers.add({ name: 'مالک', balance: 0, kind: 'partner', share: 100, capital: 100000 })) as number
      await seedCash(100000)
      const supId = await newSupplier()
      const vId = await makeVariant()
      await addPurchase(buy(supId, vId, 800, 500, { paid: 0 }))

      const before = await settlement()
      eq('دارایی خالص', before.assets, 100000)
      eq('مفاد پیش از قرض صفر است', before.yearProfit, 0)

      // ۲۰۰٬۰۰۰ قرض از یک شخص، قسط‌وار
      const lenderId = (await db.suppliers.add({ name: 'حاجی صاحب', balance: 0, kind: 'lender' })) as number
      await addLoan(lenderId, 'حاجی صاحب', 120000)
      await addLoan(lenderId, 'حاجی صاحب', 80000)
      eq('قرض ما به او', (await db.suppliers.get(lenderId))!.balance, 200000)
      eq('پول وارد صندوق شد', await cashBalance(), before.cash + 200000)

      const after = await settlement()
      eq('دارایی تغییر نکرد — قرض دارایی نیست', after.assets, before.assets)
      eq('مفاد هنوز صفر است — مفاد خیالی ساخته نشد', after.yearProfit, 0)

      // با آن پول جنس خریدیم
      const v2 = await makeVariant({ size: '43' })
      await addPurchase(buy(supId, v2, 400, 500))
      const spent = await settlement()
      eq('بعد از خرید هم مفاد صفر است', spent.yearProfit, 0)

      // یک قسط پس دادیم
      await repayLoan(lenderId, 'حاجی صاحب', 50000)
      eq('قرض کم شد', (await db.suppliers.get(lenderId))!.balance, 150000)
      eq('بعد از پرداخت هم مفاد صفر است', (await settlement()).yearProfit, 0)
      is('مالک همچنان تنها شریک است', (await db.suppliers.get(meId))!.kind, 'partner')
    }
  },
  {
    name: 'انتقال مصرف نقدی و کفش به قرارداد — یک مصرف روزانه، یک فروش و یک کسر صندوق',
    run: async () => {
      const today = startOfDay()
      const id = await createContract({ place: 'دکان ۴', payee: 'جمال', category: 'کرایهٔ دکان',
        start: today, end: addCalendarDays(today, 9), total: 1000 })
      const account = async () => (await db.suppliers.get(id))!
      const target = await account()
      await seedCash(5000)
      const variantId = await makeVariant({ purchasePrice: 300 })
      await setOpeningStock(variantId, 3)
      const cashId = await addExpense({ type: 'business', categoryName: 'کرایه', amount: 400, date: today })
      const goods = await payExpenseWithGoods({ personName: 'جمال', categoryName: 'کرایه', lines: [
        { variantId, productName: 'کفش', size: '۴۳', color: 'سیاه', qty: 1, unitPrice: 500 }
      ] })
      const candidates = await transferableExpenses()
      eq('هر دو سند', candidates.length, 2)
      const cash = candidates.find(s => s.expense.id === cashId)!
      const shoes = candidates.find(s => s.expense.id === goods.expenseId)!
      await transferExpense(target, cash)
      await transferExpense(target, shoes)
      await throws('تکرار سند', () => transferExpense(target, cash))
      const linked = (await db.expenses.get(goods.expenseId))!
      const wire = await encodeRefs('expenses', linked as unknown as Record<string, unknown>)
      is('شناسهٔ محلی قرارداد فرستاده نشد', wire.contractSupplierId, undefined)
      is('بازخوانی بر اساس شناسهٔ جهانی', (await decodeRefs('expenses', { ...wire, contractSupplierId: 999 })).contractSupplierId, id)
      await throws('قرارداد هنوز نرسیده', () => decodeRefs('expenses', { ...wire, contractTransfer: { contractUuid: 'missing' } }))
      eq('باقی قرارداد', payableLimit(await account()), 100)
      eq('طلبکار قبلی', (await db.suppliers.get(goods.creditorId))!.balance, 0)
      eq('هیچ سند تکراری نماند', (await transferableExpenses()).length, 0)
      const expenses = await expensesForPeriod(today, addCalendarDays(today, 1))
      eq('تنها کرایهٔ روزانه', expenses.length, 1)
      const report = profitSummary({ sales: await db.sales.toArray(), returns: [], expenses, variants: await db.variants.toArray(),
        readyTradeUuids: new Set(), readyReceiptUuids: new Set() })
      eq('فایدهٔ کفش منهای کرایهٔ روزانه', report.netProfit, 100)
      eq('سرمایهٔ قبلی دست نخورد', await contractCapitalAdjustment(), 0)
      await throws('حذف مصرف وصل‌شده', () => deleteExpense(cashId))
      await throws('حذف فروش وصل‌شده', () => deleteSale(goods.saleId))
      await throws('حذف پرداخت وصل‌شده', () => deletePayment(goods.paymentId))
      const opening = await recordPriorContractPayment(id, 100, null, 'یک جوره', 'goods')
      is('کفش قبلی', (await db.payments.get(opening))!.openingGoods, true)
      eq('کفش قبلی مفاد نیست', await contractCapitalAdjustment(), 100)
      eq('صندوق فقط یک بار', await cashBalance(), 4600)
      eq('کفش فقط یک بار', await stockOf(variantId), 2)
      eq('یک فروش', await db.sales.count(), 1)
      eq('کنترول حساب‌ها', (await runIntegrityCheck()).mismatches.length, 0)
      await undoExpenseTransfer(target, linked)
      await throws('برگشت تکراری', () => undoExpenseTransfer(target, linked))
      eq('مصرف کفش برگشت خورد', (await expensesForPeriod(today, addCalendarDays(today, 1))).length, 2)
      eq('رد انتقال', (await db.expenses.get(goods.expenseId))!.reversedTransfers!.length, 1)
      eq('باقی قرارداد بعد از برگشت', payableLimit(await account()), 500)
      eq('موجودی تغییر نکرد', await stockOf(variantId), 2)
      eq('کنترول حساب‌ها بعد از برگشت', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'انتقال مصرف پیش از سرمایه و جلوگیری از انتقال سند نامعلوم، مازاد و دورهٔ بسته',
    run: async () => {
      await seedCash(5000)
      const today = startOfDay()
      const yesterday = addCalendarDays(today, -1)
      const id = await createContract({ place: 'گدام', payee: 'علی', category: 'کرایهٔ گدام',
        start: today, end: addCalendarDays(today, 9), total: 1000 })
      const target = (await db.suppliers.get(id))!
      const expense = { date: yesterday, type: 'business' as const, amount: 600, categoryName: 'کرایه' }
      await addExpense(expense)
      await db.expenses.add({ ...expense, cashPostingUuid: 'missing' })
      const variantId = await makeVariant({ purchasePrice: 300 })
      await setOpeningStock(variantId, 2)
      const data = { date: yesterday, categoryName: 'کرایه', personName: 'علی',
        lines: [{ variantId, productName: 'کفش', size: '۴۳', color: 'سیاه', qty: 1, unitPrice: 500 }] }
      await payExpenseWithGoods(data)
      await payExpenseWithGoods(data)
      const candidates = await transferableExpenses()
      eq('دو سند مشابه کفش و سند بی‌حرکت صندوق رد شد', candidates.length, 1)
      await startYear('مالک')
      await recordPriorContractPayment(id, 500, null)
      await throws('بیشتر از باقی قرارداد', () => transferExpense(target, candidates[0]))
      await deletePayment((await db.payments.filter(p => !!p.openingDateUnknown).first())!.id!)
      await transferExpense(target, candidates[0])
      eq('انتقال از پیش از سرمایه مفاد نیست', await contractCapitalAdjustment(), 600)
      await db.settings.put({ key: 'partnershipClosedThrough', value: today })
      const linked = (await db.expenses.get(candidates[0].expense.id!))!
      await throws('برگشت در دورهٔ بسته', () => undoExpenseTransfer(target, linked))
    }
  },
  {
    name: 'انتقال کرایه در دستگاه دوم و بکاپ — بازپخش و برگشت با شمارهٔ محلی متفاوت',
    run: async () => {
      const today = startOfDay()
      const id = await createContract({ place: 'دکان ۲', payee: 'سلیم', category: 'کرایهٔ دکان',
        start: today, end: addCalendarDays(today, 9), total: 1000 })
      const target = (await db.suppliers.get(id))!
      await seedCash(2000)
      const expenseId = await addExpense({ date: today, amount: 500, categoryName: 'کرایه', type: 'business' })
      const snapshot = async () => {
        const e = (await db.expenses.get(expenseId))!
        return { uuid: e.uuid!, deleted: false, data: await encodeRefs('expenses', { ...e }) }
      }
      const source = (await transferableExpenses())[0]
      await transferExpense(target, source)
      const transferred = await snapshot()
      const backup = await exportBackup()
      await undoExpenseTransfer(target, (await db.expenses.get(expenseId))!)
      const reversed = await snapshot()
      await fresh()
      const local = await db.suppliers.add({ name: 'شخص دیگر', kind: 'expenseCreditor', balance: 0 })
      await importBackup(backup)
      const actual = async () => (await db.suppliers.where('uuid').equals(target.uuid!).first())!
      is('شمارهٔ قرارداد تغییر کرد', (await actual()).id !== id, true)
      eq('کنترول حساب پس از بازگرداندن بکاپ', (await runIntegrityCheck()).mismatches.length, 0)
      for (const row of [transferred, transferred]) await applyRemoteRow('expenses', row)
      eq('پرداخت فقط یک بار', (await actual()).balance, -500)
      eq('حساب محلی تغییر نکرد', (await db.suppliers.get(local))!.balance, 0)
      for (const row of [reversed, reversed]) await applyRemoteRow('expenses', row)
      eq('برگشت فقط یک بار', (await actual()).balance, 0)
      eq('سند به مصارف برگشت', (await transferableExpenses()).length, 1)
      eq('صندوق دوباره کم نشد', await cashBalance(), 1500)
      eq('کنترول پس از همگام‌سازی', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'کرایهٔ پرداخت‌شده پیش از اپ — بدون کسر صندوق یا مفاد ساختگی، برگشت با رد حساب',
    run: async () => {
      const today = startOfDay()
      const yesterday = addCalendarDays(today, -1)
      const input = { place: 'دکان ۵', payee: 'داوود', category: 'کرایهٔ دکان',
        start: yesterday, end: addCalendarDays(today, 8), total: 10000 }
      const id = await createContract(input)
      const other = await createContract({ ...input, payee: 'احمد' })
      const regular = await db.suppliers.add({ name: 'کارگر', kind: 'expenseCreditor', balance: 0 })
      const account = async () => (await db.suppliers.get(id))!
      const profit = async () => (await netWorth()).assets - await totalCapital() - await contractCapitalAdjustment()
      const first = await recordPriorContractPayment(id, 3000, yesterday, 'رسید ۴')
      const doc = (await db.payments.get(first))!
      is('تاریخ واقعی', doc.date, yesterday)
      is('یادداشت', doc.note, 'رسید ۴')
      is('سند افتتاحیه', doc.via, 'opening')
      eq('بدون برداشت', doc.cashDelta!, 0)
      eq('قسط قبلی حتی با صندوق خالی', await db.cashMovements.count(), 0)
      eq('باقی قرارداد', payableLimit(await account()), 7000)
      eq('پیشکی', balanceToday(await account()), -1000)
      eq('صاحب دیگر جدا ماند', payableLimit((await db.suppliers.get(other))!), 10000)
      eq('مصرف همان دو روز', (await expensesForPeriod(yesterday, today + 86400000)).reduce((n,e) => n + e.amount, 0), 4000)
      await throws('گذشته با تاریخ آینده', () => recordPriorContractPayment(id, 1, addCalendarDays(today, 1)))
      await throws('مبلغ غیرصحیح', () => recordPriorContractPayment(id, 1.5, yesterday))
      await throws('بیش از قرارداد', () => recordPriorContractPayment(id, 7001, null))
      await throws('حساب عادی', () => recordPriorContractPayment(regular!, 1, yesterday))
      await throws('قرارداد دارای پرداخت', () => voidContract(id))
      await seedCash(5000)
      await startYear('مالک')
      eq('پرداخت در سرمایهٔ اول سال است', await contractCapitalAdjustment(), 0)
      eq('مفاد روز اول صفر', await profit(), 0)
      const second = await recordPriorContractPayment(id, 4000, null)
      is('تاریخ نامعلوم جدا است', (await db.payments.get(second))!.openingDateUnknown, true)
      eq('پرداخت فراموش‌شده مفاد نشد', await profit(), 0)
      eq('مفاد به شریک نمی‌رسد', await remainingCapital(), 0)
      await payExpenseCreditorCash(id, 3000)
      eq('فقط پرداخت عادی صندوق را تغییر داد', await cashBalance(), 2000)
      eq('تصفیه', payableLimit(await account()), 0)
      eq('پرداخت عادی مفاد را تغییر نداد', await profit(), 0)
      const movements = await db.cashMovements.count()
      await deletePayment(second)
      eq('برگشت حساب', payableLimit(await account()), 4000)
      eq('برگشت تعدیل', await contractCapitalAdjustment(), 0)
      await deletePayment(first)
      eq('برگشت پرداختِ داخل سرمایه', await profit(), 0)
      is('رد سند', (await db.payments.get(first))!.deleted, true)
      eq('حذف هم حرکت صندوق نساخت', await db.cashMovements.count(), movements)
      eq('سند فروش نساخت', await db.sales.count(), 0)
      eq('مصرف تازه نساخت', await db.expenses.count(), 0)
      eq('کنترل حساب‌ها', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'کرایهٔ ثابت — چند دکان و مالک، پیش‌پرداخت و کفش، سهم از روز ورود شریک',
    run: async () => {
      const today = startOfDay()
      const start = addCalendarDays(today, -2)
      const end = addCalendarDays(start, 364)
      await seedCash(400_000)
      const variantId = await makeVariant({ purchasePrice: 300 })
      await setOpeningStock(variantId, 3)
      await db.settings.put({ key: 'partnershipStart', value: start })
      await db.suppliers.add({ name: 'مالک تجارت', kind: 'partner', balance: 0, share: 100 })
      const partnerId = await addPartner({ name: 'شریک', share: 40, capital: 1000, bringsCash: true, profitShareStart: addCalendarDays(today, -1) })
      const partners = await listPartners()
      const before = await netWorth()
      const input = { place: 'دکان ۱', payee: 'احمد', category: 'کرایهٔ دکان', start, end, total: 365000 }
      const a = await createContract(input)
      await throws('قرارداد تکراری', () => createContract(input))
      const b = await createContract({ ...input, place: 'دکان ۲', payee: 'کریم', total: 36500 })
      const third = await createContract({ ...input, place: 'دکان ۳' })
      await voidContract(third)
      const account = async (id: number) => (await db.suppliers.get(id))!
      eq('قرض سه روز هر دو دکان', (await netWorth()).payables, 3300)
      eq('پیش از شروع', accrued((await account(a)).fixedContract!, start - 1), 0)
      eq('کرایه کامل سال', accrued((await account(a)).fixedContract!, end), 365000)
      eq('کرایه روز اول تا ختم روز', (await expensesForPeriod(start, addCalendarDays(start, 1))).reduce((n,e) => n + e.amount, 0), 1100)
      const payment = await payExpenseCreditorCash(a, 5000)
      await throws('ابطال با پرداخت ممنوع', () => voidContract(a))
      eq('پیشکی نزد احمد', (await netWorth()).supplierCredits, 2000)
      eq('به کریم بدهکاریم', (await netWorth()).payables, 300)
      eq('پول یک بار از صندوق رفت', (await netWorth()).cash, before.cash - 5000)
      eq('دارایی فقط به اندازهٔ مصرف روزهای گذشته کم شد', (await netWorth()).assets, before.assets - 3300)
      const line = { variantId, productName: 'کفش', size: '42', color: 'سیاه', qty: 1, unitPrice: 500 }
      const goods = await payExpenseCreditorGoods(b, [line])
      eq('باقی قرارداد کریم', payableLimit(await account(b)), 36000)
      eq('پیشکی با کفش', balanceToday(await account(b)), -200)
      eq('قرارداد احمد دست نخورد', payableLimit(await account(a)), 360000)
      eq('گدام', await stockOf(variantId), 2)
      eq('کفش بدون پرداخت نقدی', (await netWorth()).cash, before.cash - 5000)
      eq('دوصد مفاد کفش', (await netWorth()).assets, before.assets - 3100)
      const mate = (await partnerTradingSummaries(partners)).find(r => r.partner.id === partnerId)!
      eq('تعداد روز شریک', mate.days, 2)
      eq('سهم شریک ۴۰ فیصد از دو روز', mate.rentShare, 880)
      eq('کرایه دوبار کسر نشد', mate.share!, -800)
      const shares = await partnershipProfitShares(partners, -3100, start)
      eq('سهم سال با مفاد کفش', shares[partners.findIndex(p => p.id === partnerId)], -800)
      await throws('قسط بیش از باقی قرارداد', () => payExpenseCreditorCash(a, 360001))
      await throws('گدام ناکافی', () => payExpenseCreditorGoods(b, [line, { ...line, qty: 2 }]))
      eq('برگشت تراکنش ناموفق', await stockOf(variantId), 2)
      eq('کنترل حساب‌ها', (await runIntegrityCheck()).mismatches.length, 0)
      await deletePayment(goods.paymentId)
      await deletePayment(payment)
      eq('برگشت کفش', await stockOf(variantId), 3)
      eq('برگشت قرض', (await netWorth()).payables, 3300)
      eq('برگشت پول', (await netWorth()).cash, before.cash)
      eq('کنترل بعد از برگشت', (await runIntegrityCheck()).mismatches.length, 0)
      const other = await createContract({ ...input, category: 'معاش', total: 1000, end: today })
      const daily = dailyCharges(await account(other), start, addCalendarDays(today, 1))
      eq('جمع سه روز بدون اتلاف کسر', daily.reduce((n,e) => n + e.amount, 0), 1000)
      eq('اسناد روزانه دوباره نوشته نشد', await db.expenses.count(), 0)
      const coOwner = await createContract({ ...input, payee: 'رحیم', total: 73000 })
      await payExpenseCreditorCash(coOwner, 73000)
      eq('پیش‌پرداخت سهم صاحب دوم همان دکان', balanceToday(await account(coOwner)), -72400)
      eq('پرداخت به صاحب دوم به حساب اول نرفت', balanceToday(await account(a)), 3000)
      await setPartnerShare(partnerId, 20, today)
      const revised = (await partnerTradingSummaries(await listPartners())).find(r => r.partner.id === partnerId)!
      eq('کرایه با فیصدی هر دوره', revised.rentShare, 780)
      eq('کنترل پیش‌پرداخت', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'اصلاح فیصدی از روز شراکت یا تاریخ دلخواه با سهم کرایه، مفاد، زیان و تاریخچه',
    run: async () => {
      const today = startOfDay()
      const middle = addCalendarDays(today, -1)
      const joined = addCalendarDays(today, -2)
      const opening = addCalendarDays(today, -3)
      await seedCash(50_000)
      const variant = await makeVariant({ purchasePrice: 100 })
      await setOpeningStock(variant, 3)
      await db.settings.put({ key: 'partnershipStart', value: opening })
      await db.suppliers.add({ name: 'مالک', balance: 0, kind: 'partner', capital: 50_300, share: 100 })
      const id = await addPartner({ name: 'نصیر', share: 20, capital: 2000, bringsCash: true, profitShareStart: joined })
      await createContract({ category: 'کرایهٔ دکان', place: 'دکان الف', payee: 'احمد', start: opening, end: today, total: 400 })
      await addSale(sell(variant, 1, 1100, { date: joined }))
      await addExpense({ date: middle, categoryName: 'برق', type: 'business', amount: 400 })
      await addSale(sell(variant, 1, 2100, { date: today }))
      await addPartnerWithdrawal('نصیر', 100, '', today)
      await setPartnerShare(id, 30, 'today')
      const partner = async () => (await db.suppliers.get(id))!
      const original = await partner()
      const cash = await cashBalance()
      const movements = await db.cashMovements.count()
      const preview = await previewPartnerShare(id, 25, middle)
      eq('روز اول ۱۸۰، روز زیان منفی ۱۰۰، امروز ۵۷۰', preview.before.net, 650)
      eq('تنها دو روز آخر با فیصدی نو', preview.after.net, 530)
      eq('تفاوت مفاد خالص', preview.difference, -120)
      eq('کرایه بعد از تغییر', preview.after.rent, 70)
      eq('سهم برق', preview.after.other, 100)
      eq('پیش‌نمایش حساب را تغییر نداد', (await partner()).share!, 30)
      await throws('بدون تأیید تغییر بعدی حذف نشود', () => setPartnerShare(id, 25, middle))
      await throws('تأیید برای فیصدی دیگر معتبر نیست', () => setPartnerShare(id, 26, middle, preview.token))
      await setPartnerShare(id, 25, middle, preview.token)
      const edited = await partner()
      eq('سهم روز پیوستن محفوظ', shareAt(edited, joined), 20)
      eq('سهم از روز دلخواه', shareAt(edited, middle), 25)
      eq('فیصدی بعدی دوباره اجرا نشود', shareAt(edited, today), 25)
      eq('رد تغییر قبلی', edited.replacedShareChanges![0].share, 30)
      const initial = await previewPartnerShare(id, 25, 'start')
      eq('از روز شریک‌شدن', initial.from, joined)
      eq('اصلاح حتی با فیصدی فعلی', initial.after.net, 575)
      await setPartnerShare(id, 25, 'start', initial.token)
      const mate = await partner()
      eq('پیش از روز شراکت سهم ندارد', shareAt(mate, joined - 1), 0)
      eq('کرایه از روز پیوستن', initial.after.rent, 75)
      eq('هر دو تغییر بعدی محفوظ', mate.replacedShareChanges!.length, 2)
      eq('سرمایه محفوظ', mate.capital!, original.capital!)
      eq('صندوق محفوظ', await cashBalance(), cash)
      eq('برداشت تازه ندارد', await db.cashMovements.count(), movements)
      eq('گدام محفوظ', await stockOf(variant), 1)
      const partners = await listPartners()
      const index = partners.findIndex(p => p.id === id)
      eq('پیش‌نمایش و خانه یکسان', (await partnerTradingSummaries(partners))[index].share!, initial.after.net)
      eq('پیش‌نمایش و بستن سال یکسان', (await partnershipProfitShares(partners, 2200, opening))[index], initial.after.net)
      const unchanged = await previewPartnerShare(id, 25, middle)
      is('فیصدی تکراری نیاز به تغییر ندارد', unchanged.changed, false)
      eq('پیش‌نمایش بدون تغییر', unchanged.difference, 0)
      const stale = await previewPartnerShare(id, 35, 'today')
      await addExpense({ date: today, categoryName: 'انترنت', type: 'business', amount: 500 })
      await throws('بعد از تغییر مصارف پیش‌نمایش تازه لازم است', () => setPartnerShare(id, 35, 'today', stale.token))
      eq('فیصدی محفوظ', (await partner()).share!, 25)
      eq('حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'اصلاح سهم از آغاز، محفوظ ماندن سال بسته و بررسی فیصدی دیگران در روزهای گذشته',
    run: async () => {
      const today = startOfDay()
      const joined = addCalendarDays(today, -8)
      const yesterday = addCalendarDays(today, -1)
      const cutoff = yesterday + 5000
      const a = await addPartner({ name: 'اول', capital: 1000, share: 15, bringsCash: true, profitShareStart: joined })
      const b = await addPartner({ name: 'دوم', capital: 1000, share: 70, bringsCash: true, profitShareStart: joined })
      await setPartnerShare(a, 20, addCalendarDays(today, -4))
      await setPartnerShare(b, 10, today)
      await db.settings.put({ key: 'partnershipClosedThrough', value: cutoff })
      await db.settings.put({ key: 'partnershipStart', value: cutoff + 1 })
      await throws('فیصدی روز گذشته با شریک دیگر جا ندارد', () => previewPartnerShare(a, 30, 'start'))
      await throws('تاریخ بسته', () => previewPartnerShare(a, 23, joined))
      await throws('تاریخ آینده', () => previewPartnerShare(a, 23, addCalendarDays(today, 1)))
      const plan = await previewPartnerShare(a, 25, 'start')
      eq('آغاز از بخش باز روز', plan.from, cutoff + 1)
      await setPartnerShare(a, 25, 'start', plan.token)
      const updated = (await db.suppliers.get(a))!
      eq('روز شریک شدن در سال بسته', shareAt(updated, joined), 15)
      eq('سهم پیش از بسته‌شدن', shareAt(updated, cutoff - 1), 20)
      eq('سهم بخش باز', shareAt(updated, cutoff + 1), 25)
      const legacy = await db.suppliers.add({ name: 'شریک قبلی', balance: 0, kind: 'partner', share: 50 })
      eq('بدون تاریخ جدا از آغاز سال باز', (await previewPartnerShare(legacy!, 40, 'start')).from, cutoff + 1)
    }
  },
  {
    name: 'شریک میان سال، تغییر فیصدی و تسویه با فیصدی هر دوره',
    run: async () => {
      const day = startOfDay(Date.now() - 3 * 86_400_000)
      const beforeDay = startOfDay(day - 1)
      const changeDay = startOfDay(Date.now() - 86_400_000)
      await seedCash(50_000)
      const variant = await makeVariant({ purchasePrice: 100 })
      await setOpeningStock(variant, 2)
      await db.settings.put({ key: 'partnershipStart', value: beforeDay })
      await db.suppliers.add({ name: 'مالک', balance: 0, kind: 'partner', capital: 50_200, share: 100 })
      await addExpense({ date: beforeDay, categoryName: 'کرایه', type: 'business', amount: 10_000 })
      await addSale(sell(variant, 1, 10_100, { date: day }))
      await addSale(sell(variant, 1, 5_100, { date: changeDay }))
      await addExpense({ date: changeDay + 1, categoryName: 'کرایه', type: 'business', amount: 6_000 })
      const before = await netWorth()
      const input = { name: 'شریک نقدی', capital: 20_000, share: 17, bringsCash: true }
      await throws('روز پیش از سال رد شود', () => addPartner({ ...input, profitShareStart: beforeDay - 1 }))
      await throws('روز آینده رد شود', () => addPartner({ ...input, profitShareStart: Date.now() + 2 * 86_400_000 }))
      const now = Date.now()
      const id = await addPartner({ ...input, profitShareStart: day + 500 })
      await throws('پیش از شراکت رد شود', () => setPartnerShare(id, 20, beforeDay))
      await setPartnerShare(id, 20, changeDay + 500)
      await throws('پیش از آخرین تغییر رد شود', () => setPartnerShare(id, 21, day))
      const partners = await listPartners()
      const mate = partners.find(p => p.id === id)!
      is('آغاز سهم از نیمه‌شب است', mate.profitShareStart, day)
      is('تاریخچهٔ تغییر', mate.shareHistory?.length === 1 && mate.shareHistory[0].previous === 17 &&
        mate.shareHistory[0].from === changeDay && mate.shareHistory[0].share === 20 && mate.shareHistory[0].recordedAt >= now, true)
      const movements = await db.cashMovements.filter(m => m.partnerName === mate.name).toArray()
      is('یک ورود پول در تاریخ ثبت', movements.length === 1 && movements[0].date >= now && movements[0].type === 'capitalIn', true)
      const after = await netWorth()
      eq('ورود سرمایه', after.cash - before.cash, 20_000)
      eq('ارزش گدام ثابت است', after.stock, before.stock)
      eq('قرض ثابت است', after.payables, before.payables)
      eq('مفاد تجارت ثابت است', after.assets - await totalCapital(), -1_000)
      const row = (await partnerTradingSummaries(partners)).find(r => r.partner.id === id)!
      eq('مصرف پیش از شراکت نیامد', row.summary!.businessExpenses, 6_000)
      eq('سهم خانه از دو دوره، ۱۷۰۰ منهای ۲۰۰', row.share, 1_500)
      const shares = await partnershipProfitShares(partners, -1_000, beforeDay)
      eq('سهم همان دو دوره در حساب سال', shares[partners.indexOf(mate)], 1_500)
      eq('تمام زیان و مفاد بین مالک و شریک تقسیم شد', shares.reduce((a, b) => a + b, 0), -1_000)
      const result = await settleYear({ choices: {}, payCash: true, withdrawnBy: () => 0, yearProfit: -1_000, expectedShares: shares })
      eq('پرداخت واقعی همان سهم است', result.paid[0].amount, 1_500)
      await throws('تغییر دورهٔ بسته رد شود', () => setPartnerShare(id, 22, changeDay))
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'فیصدی گذشته در سهم جدید و تبدیل قرض هم رعایت شود',
    run: async () => {
      const day = startOfDay(Date.now() - 3 * 86_400_000)
      const input = { name: 'شریک', capital: 1_000, share: 80, bringsCash: true, profitShareStart: day }
      const id = await addPartner(input)
      await setPartnerShare(id, 10)
      await setPartnerShare(id, 15)
      await throws('در روز شروع ۸۰ + ۲۰ جا ندارد', () => addPartner({ ...input, name: 'تازه', share: 20 }))
      const lender = await db.suppliers.add({ name: 'قرض‌دهنده', kind: 'lender', balance: 1_000 })
      await throws('تبدیل سهم اضافی رد شود', () => convertLoanToCapital(lender, 20, day))
      eq('قرض دست‌نخورده', (await db.suppliers.get(lender))!.balance, 1_000)
      const second = await addPartner({ name: 'تازه', capital: 2_000, share: 20, bringsCash: true })
      is('سهم پیش‌فرض امروز', (await db.suppliers.get(second))?.profitShareStart, startOfDay())
      eq('اصلاح همان روز ثبت شد', (await db.suppliers.get(id))!.shareHistory!.length, 2)
      eq('ثبت ناکام ورود پول نداشت', await cashBalance(), 3_000)
    }
  },
  {
    name: 'شروع سهم شریک از تاریخ دلخواه و ثبت تبدیل در روز تأیید',
    run: async () => {
      const day = startOfDay(Date.now() - 2 * 86_400_000)
      const beforeDay = startOfDay(day - 1)
      const owner = await db.suppliers.add({ name: 'مالک', balance: 0, kind: 'partner', share: 100, capital: 50_000 })
      await db.settings.put({ key: 'partnershipStart', value: beforeDay })
      await seedCash(50_000)
      const l = await db.suppliers.add({ name: 'شریک آزمایشی', balance: 0, kind: 'lender' })
      await addLoan(l, 'شریک آزمایشی', 10_000, beforeDay)
      const variant = await makeVariant({ purchasePrice: 100 })
      await setOpeningStock(variant, 2)
      // Product cost is in the opening assets as well as the cash.
      await db.suppliers.update(owner, { capital: 50_200 })
      await addSale(sell(variant, 1, 3_100, { date: beforeDay + 1 }))
      await addExpense({ date: beforeDay + 2, categoryName: 'کرایه', type: 'business', amount: 500 })
      await addSale(sell(variant, 1, 10_100, { date: day }))
      await addExpense({ date: day + 1, categoryName: 'کرایه', type: 'business', amount: 2_000 })
      await addExpense({ date: day + 2, categoryName: 'خانه', type: 'home', amount: 900 }, 'مالک')
      const preview = await previewPartnershipProfit(day)
      eq('مفاد فروش در خود روز آغاز', preview?.grossProfit ?? 0, 10_000)
      eq('فقط مصارف تجارت دوره', preview?.businessExpenses ?? 0, 2_000)
      eq('مفاد خالص دوره', preview?.netProfit ?? 0, 8_000)
      await throws('تاریخ آینده رد می‌شود', () => convertLoanToCapital(l, 17, Date.now() + 2 * 86_400_000))
      await throws('تاریخ قبل از سال باز رد می‌شود', () => convertLoanToCapital(l, 17, beforeDay - 1))
      const before = await settlement()
      const conversionTime = Date.now()
      await convertLoanToCapital(l, 17, day + 40_000)
      const partner = await db.suppliers.get(l)
      is('قرض صفر و سرمایه ثبت شد', partner?.balance === 0 && partner.capital === 10_000, true)
      is('تاریخ سهم از ابتدای روز انتخاب شده', partner?.profitShareStart, day)
      const audit = await db.payments.filter(p => p.partyId === l && p.capitalConversion !== undefined).first()
      is('تاریخ سند تبدیل امروز و آغاز سهم جداست', audit !== undefined && audit.date >= conversionTime && audit.capitalConversion?.profitShareStart === day, true)
      await throws('تبدیل دوباره رد می‌شود', () => convertLoanToCapital(l, 17, day))
      await throws('حذف عادی سند تبدیل رد می‌شود', () => deletePayment(audit!.id!))
      const after = await settlement()
      eq('صندوق ثابت است', after.cash, before.cash)
      eq('گدام ثابت است', after.stockValue, before.stockValue)
      eq('مفاد کل ثابت است', after.yearProfit, before.yearProfit)
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
      const partners = await listPartners()
      const shares = await partnershipProfitShares(partners, after.yearProfit, beforeDay)
      eq('سهم شریک ۱۷٪ از ۸۰۰۰ است', shares[partners.findIndex(p => p.id === l)], 1_360)
      eq('مفاد قبل از تاریخ به مالک می‌رسد و مجموع برابر می‌ماند', shares.reduce((sum, share) => sum + share, 0), 10_500)
      const settled = await settleYear({ choices: {}, payCash: true, yearProfit: after.yearProfit, withdrawnBy: name => name === 'مالک' ? 900 : 0, expectedShares: shares })
      eq('تصفیه همان سهم را می‌پردازد', settled.paid.find(p => p.name === 'شریک آزمایشی')?.amount ?? 0, 1_360)
      is('پیش‌نمایش دورهٔ بسته رد می‌شود', await previewPartnershipProfit(day), null)
    }
  },
  {
    name: 'تبدیل قرض به سرمایهٔ شریک',
    run: async () => {
      await db.suppliers.add({ name: 'مالک', balance: 0, kind: 'partner', share: 100, capital: 500000 })
      await seedCash(500000)
      const lenderId = (await db.suppliers.add({ name: 'حاجی صاحب', balance: 0, kind: 'lender' })) as number
      await addLoan(lenderId, 'حاجی صاحب', 150000)
      await addLoan(lenderId, 'حاجی صاحب', 50000)

      const before = await settlement()
      eq('دارایی خالص پیش از تبدیل', before.assets, 500000)
      eq('مفاد صفر', before.yearProfit, 0)
      eq('صندوق', before.cash, 700000)

      // سهم عادلانه: ۲۰۰٬۰۰۰ از مجموع ۷۰۰٬۰۰۰ = ۲۸.۵٪
      const owed = await convertLoanToCapital(lenderId, 29)
      eq('مبلغ تبدیل‌شده', owed, 200000)

      const l = (await db.suppliers.get(lenderId))!
      is('حالا شریک است', l.kind, 'partner')
      eq('قرضش صفر شد', l.balance, 0)
      eq('سرمایه‌اش شد', l.capital ?? 0, 200000)
      eq('سهمش', l.share ?? 0, 29)

      const after = await settlement()
      eq('صندوق تغییر نکرد — پول قبلاً آمده بود', after.cash, 700000)
      eq('دارایی حالا شامل پول اوست', after.assets, 700000)
      eq('مجموع سرمایه‌ها', after.capSum, 700000)
      eq('مفاد باز هم صفر — تبدیل مفاد نمی‌سازد', after.yearProfit, 0)

      // کنترل حساب‌ها هم نباید اشکالی ببیند
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'شروع سال مالی — مفاد روز اول دقیقاً صفر',
    run: async () => {
      // وضعیت روز اول یک دکان واقعی: گدام، صندوق، طلب، قرض تأمین‌کننده، قرض از شخص
      const supId = await newSupplier()
      const cId = await newCustomer()
      const v1 = await makeVariant()
      const v2 = await makeVariant({ size: '43' })
      // همان تابعی که فورم گدام صدا می‌زند — نه کپیِ دستی از آن
      const openStock = async (id: number, qty: number, cost: number, _size: string) => {
        await db.variants.update(id, { purchasePrice: cost })
        await setOpeningStock(id, qty, 'اسپرتکس')
      }
      await openStock(v1, 300, 550, '42') // ۱۶۵٬۰۰۰
      await openStock(v2, 120, 700, '43') // ۸۴٬۰۰۰
      await db.cashMovements.add({ date: Date.now(), type: 'openingSet', amount: 73000, note: 'پول اول سال' })
      await addOpeningDebt('customer', cId, 'مشتری', 41000)
      await addOpeningDebt('supplier', supId, 'تأمین‌کننده', 95000)
      const lenderId = (await db.suppliers.add({ name: 'حاجی صاحب', balance: 0, kind: 'lender' })) as number
      await addLoan(lenderId, 'حاجی صاحب', 60000)

      // همان فورمول ویزارد
      const variants = await db.variants.filter((v) => !v.deleted).toArray()
      const movements = await db.cashMovements.filter((m) => !m.deleted).toArray()
      const customers = await db.customers.filter((c) => !c.deleted).toArray()
      const suppliers = await db.suppliers.filter((x) => !x.deleted).toArray()
      const others = suppliers.filter((x) => x.kind !== 'partner')
      const stock = variants.reduce((s, v) => s + v.stockQty * v.purchasePrice, 0)
      const cash = movements.reduce((s, m) => s + m.amount, 0)
      const recv = customers.reduce((s, c) => s + Math.max(0, c.balance), 0)
      const credits = customers.reduce((s, c) => s + Math.max(0, -c.balance), 0)
      const payables = others.filter((x) => x.kind !== 'lender').reduce((s, x) => s + Math.max(0, x.balance), 0)
      const loans = others.filter((x) => x.kind === 'lender').reduce((s, x) => s + Math.max(0, x.balance), 0)
      const supCredit = others.reduce((s, x) => s + Math.max(0, -x.balance), 0)
      const assets = stock + cash + recv + supCredit - payables - loans - credits

      eq('ارزش گدام', stock, 249000)
      eq('صندوق (شامل قرض دریافتی)', cash, 133000)
      eq('قرض ما از شخص', loans, 60000)
      // ۲۴۹٬۰۰۰ + ۱۳۳٬۰۰۰ + ۴۱٬۰۰۰ − ۹۵٬۰۰۰ − ۶۰٬۰۰۰
      eq('دارایی خالص', assets, 268000)

      // ویزارد سرمایهٔ مالک را برابر دارایی خالص می‌گذارد
      await db.suppliers.add({ name: 'مالک', balance: 0, kind: 'partner', capital: afn(assets), share: 100 })
      await db.settings.put({ key: 'partnershipStart', value: Date.now() })

      const s0 = await settlement()
      eq('سرمایهٔ ثبت‌شده', s0.capSum, 268000)
      eq('مفاد روز اول دقیقاً صفر است', s0.yearProfit, 0)
      is('کنترل حساب‌ها هم سالم', (await runIntegrityCheck()).mismatches.length, 0)

      // یک فروش با مفاد ۲۰۰ — از فردا مفاد درست شمرده شود
      await addSale(sell(v1, 1, 750))
      eq('مفاد بعد از یک فروش', (await settlement()).yearProfit, 200)
      eq('همان عدد از راه سود و زیان', await profitAndLoss(), 200)
    }
  },
  {
    name: 'شروع سال با شریک — پولش جنس شده، باز هم مفاد صفر',
    run: async () => {
      // حالت واقعی: با پول شریک جنس خریدیم و قرض تأمین‌کننده را خلاص کردیم.
      // پس پول او دیگر نقد نیست — ولی در گدام و در نبودِ قرض زنده است.
      const supId = await newSupplier()
      const v1 = await makeVariant()
      const openStock = async (id: number, qty: number, cost: number) => {
        await db.variants.update(id, { stockQty: qty, purchasePrice: cost, lastPurchaseAt: Date.now() })
        await db.adjustments.add({
          date: Date.now(),
          variantId: id,
          productName: 'اسپرتکس',
          size: '42',
          color: 'سیاه',
          qtyChange: qty,
          reason: 'correction',
          note: 'موجودی اولیه'
        })
      }
      await openStock(v1, 1200, 500) // گدام ۶۰۰٬۰۰۰ (شامل جنسی که با پول او خریده شد)
      await db.cashMovements.add({ date: Date.now(), type: 'openingSet', amount: 50000, note: 'پول اول سال' })
      const cId = await newCustomer()
      await addOpeningDebt('customer', cId, 'مشتری', 80000)
      await addOpeningDebt('supplier', supId, 'تأمین‌کننده', 30000)

      // دارایی خالص: ۶۰۰٬۰۰۰ + ۵۰٬۰۰۰ + ۸۰٬۰۰۰ − ۳۰٬۰۰۰
      const beforeAssets = (await settlement()).assets
      eq('دارایی خالص', beforeAssets, 700000)

      // شریک: سرمایه = همان مبلغی که داده (۲۰۰٬۰۰۰)، سهم ۲۹٪
      await db.suppliers.add({ name: 'شریک', balance: 0, kind: 'partner', capital: 200000, share: 29 })
      // مالک: باقی‌مانده — عیناً همان چیزی که ویزارد حساب می‌کند
      const partners = await db.suppliers.filter((x) => !x.deleted && x.kind === 'partner').toArray()
      const othersCapital = partners.reduce((s, p) => s + (p.capital ?? 0), 0)
      const ownerCapital = afn(beforeAssets - othersCapital)
      eq('سرمایهٔ مالک (خودکار)', ownerCapital, 500000)
      await db.suppliers.add({ name: 'مالک', balance: 0, kind: 'partner', capital: ownerCapital, share: 71 })
      await db.settings.put({ key: 'partnershipStart', value: Date.now() })

      const s0 = await settlement()
      eq('مجموع سرمایه‌ها برابر دارایی', s0.capSum, 700000)
      eq('مفاد روز اول دقیقاً صفر', s0.yearProfit, 0)

      // قسط بعدی شریک: ۵۰٬۰۰۰ نقد → سرمایه‌اش بالا، مفاد باز هم صفر
      const p = (await db.suppliers.filter((x) => !x.deleted && x.name === 'شریک').first())!
      await addCapital(p.id!, 'شریک', 50000)
      eq('سرمایهٔ شریک بعد از قسط', (await db.suppliers.get(p.id!))!.capital ?? 0, 250000)
      const s1 = await settlement()
      eq('صندوق بالا رفت', s1.cash, 100000)
      eq('دارایی بالا رفت', s1.assets, 750000)
      eq('مفاد باز هم صفر — قسط مفاد نیست', s1.yearProfit, 0)

      // حالا یک فروش با مفاد ۳۰۰
      await addSale(sell(v1, 2, 650))
      eq('مفاد بعد از فروش', (await settlement()).yearProfit, 300)
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'نمودارها — مفاد عمده و پرچون جدا و درست',
    run: async () => {
      const supId = await newSupplier()
      const v1 = await makeVariant()
      const v2 = await makeVariant({ size: '43' })
      await addPurchase(buy(supId, v1, 100, 500, { paid: 0 }))
      await addPurchase(buy(supId, v2, 100, 400, { paid: 0 }))
      const cW = await newCustomer('عمده‌فروش')
      const cR = await newCustomer('مشتری پرچون')

      // عمده: ۲۰ جوړه × ۶۰۰ = ۱۲٬۰۰۰ ، قیمت خرید ۵۰۰ → مفاد ۲٬۰۰۰ (فیصدی ۱۶.۶۷)
      await addSale(sell(v1, 20, 600, { saleType: 'wholesale', customerId: cW, customerName: 'عمده‌فروش' }))
      // پرچون: ۱۰ جوړه × ۹۰۰ = ۹٬۰۰۰ ، قیمت خرید ۵۰۰ → مفاد ۴٬۰۰۰ (فیصدی ۴۴.۴۴)
      await addSale(sell(v1, 10, 900, { saleType: 'retail', customerId: cR, customerName: 'مشتری پرچون' }))
      // پرچون از جنس دوم: ۵ × ۷۰۰ = ۳٬۵۰۰ ، خرید ۴۰۰ → مفاد ۱٬۵۰۰
      await addSale(sell(v2, 5, 700, { saleType: 'retail' }))

      const sales = await db.sales.filter((x) => !x.deleted).toArray()
      const rets = await db.returns.filter((r) => !r.deleted).toArray()
      const rw = retailVsWholesale(sales, rets)

      eq('فروش عمده', rw.wholesale.sales, 12000)
      eq('مفاد عمده', rw.wholesale.profit, 2000)
      eq('جوړهٔ عمده', rw.wholesale.pairs, 20)
      eq('فیصدی مفاد عمده', Math.round(rw.wholesale.margin), 17)

      eq('فروش پرچون', rw.retail.sales, 12500)
      eq('مفاد پرچون', rw.retail.profit, 5500)
      eq('جوړهٔ پرچون', rw.retail.pairs, 15)
      eq('فیصدی مفاد پرچون', Math.round(rw.retail.margin), 44)

      // مجموع دو نمودار باید دقیقاً برابر مفاد کل باشد
      eq('مجموع مفاد دو نمودار = مفاد کل', rw.retail.profit + rw.wholesale.profit, await profitAndLoss())

      // مرجوعی از فروش عمده باید از مفاد عمده کم شود
      await addCustomerReturn({
        date: Date.now(),
        kind: 'customer',
        partyId: cW,
        partyName: 'عمده‌فروش',
        saleType: 'wholesale',
        lines: [{ variantId: v1, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 5, unitPrice: 600, restock: true }],
        amount: 3000,
        settlement: 'reduceDebt',
        reason: 'خراب'
      })
      const rw2 = retailVsWholesale(
        await db.sales.filter((x) => !x.deleted).toArray(),
        await db.returns.filter((r) => !r.deleted).toArray()
      )
      eq('مفاد عمده بعد از مرجوعی', rw2.wholesale.profit, 1500)
      eq('مفاد پرچون دست‌نخورده', rw2.retail.profit, 5500)
      eq('باز هم برابر مفاد کل', rw2.retail.profit + rw2.wholesale.profit, await profitAndLoss())
    }
  },
  {
    name: 'نمودارها — مدل‌ها، مشتریان، ماه‌ها',
    run: async () => {
      const supId = await newSupplier()
      const v1 = await makeVariant()
      await addPurchase(buy(supId, v1, 200, 500, { paid: 0 }))
      const cId = await newCustomer('احمد')

      // ۱۰ × ۹۰۰ با تخفیف ۹۰۰ → فروش ۸٬۱۰۰، مفاد ۴٬۰۰۰ − ۹۰۰ = ۳٬۱۰۰
      await addSale(
        sell(v1, 10, 900, { customerId: cId, customerName: 'احمد', discount: 900, total: 8100, paid: 8100 })
      )
      await addSale(sell(v1, 4, 800, { customerId: cId, customerName: 'احمد' })) // مفاد ۱٬۲۰۰

      const sales = await db.sales.filter((x) => !x.deleted).toArray()

      const models = byModel(sales)
      eq('یک مدل', models.length, 1)
      eq('جوړهٔ مدل', models[0].pairs, 14)
      eq('مفاد مدل با تخفیف', models[0].profit, 4300)
      eq('فروش مدل با تخفیف', models[0].sales, 11300)
      eq('مفاد مدل = مفاد کل', models[0].profit, await profitAndLoss())

      const custs = byCustomer(sales)
      eq('یک مشتری', custs.length, 1)
      is('نام مشتری', custs[0].name, 'احمد')
      eq('خرید مشتری', custs[0].sales, 11300)
      eq('مفادی که مشتری داد', custs[0].profit, 4300)

      const months = byMonth(sales, () => ({ key: '1405-05', label: 'اسد ۱۴۰۵' }))
      eq('یک ماه', months.length, 1)
      eq('فروش ماه', months[0].sales, 11300)
      eq('مفاد ماه', months[0].profit, 4300)

      eq('تغییر ۱۰۰ به ۱۵۰ = ۵۰٪', changePct(150, 100) ?? -1, 50)
      eq('تغییر ۱۰۰ به ۵۰ = ‎−۵۰٪', changePct(50, 100) ?? -1, -50)
      is('تقسیم بر صفر خطا ندهد', changePct(50, 0), null)
    }
  },
  {
    name: 'جای پول — بردن پول به خانه برداشت حساب نشود',
    run: async () => {
      await db.suppliers.add({ name: 'مالک', balance: 0, kind: 'partner', share: 100, capital: 100000 })
      await seedCash(100000) // در دکان
      const before = await settlement()
      eq('مفاد پیش از انتقال صفر', before.yearProfit, 0)
      eq('برداشت‌ها صفر', before.wSum, 0)

      // ۳۰٬۰۰۰ به خانه و ۲۰٬۰۰۰ نزد صراف
      await transferCash(SHOP_BOX, 'خانه', 30000)
      await transferCash(SHOP_BOX, 'صراف', 20000)

      const bb = await boxBalances()
      eq('پول کل تغییر نکرد', bb.total, 100000)
      eq('دکان', bb.boxes.find((b) => b.name === SHOP_BOX)!.balance, 50000)
      eq('خانه', bb.boxes.find((b) => b.name === 'خانه')!.balance, 30000)
      eq('صراف', bb.boxes.find((b) => b.name === 'صراف')!.balance, 20000)

      const after = await settlement()
      eq('پول کل در دارایی بدون تغییر', after.cash, 100000)
      eq('برداشت‌ها هنوز صفر — انتقال برداشت نیست', after.wSum, 0)
      eq('مفاد هنوز صفر — انتقال مفاد را تغییر نمی‌دهد', after.yearProfit, 0)

      // برگرداندن پول از خانه
      await transferCash('خانه', SHOP_BOX, 10000)
      const bb2 = await boxBalances()
      eq('دکان بعد از برگشت', bb2.boxes.find((b) => b.name === SHOP_BOX)!.balance, 60000)
      eq('خانه بعد از برگشت', bb2.boxes.find((b) => b.name === 'خانه')!.balance, 20000)
      eq('پول کل باز هم همان', bb2.total, 100000)
      eq('مفاد باز هم صفر', (await settlement()).yearProfit, 0)
    }
  },
  {
    name: 'جای پول — از جایی که پول نیست خرج نشود',
    run: async () => {
      await seedCash(50000) // دکان
      await transferCash(SHOP_BOX, 'خانه', 20000)
      await throws('انتقال بیشتر از موجودی دکان رد شود', () => transferCash(SHOP_BOX, 'خانه', 40000))
      await throws('انتقال بیشتر از موجودی خانه رد شود', () => transferCash('خانه', SHOP_BOX, 30000))
      await throws('انتقال به خودش رد شود', () => transferCash('خانه', 'خانه', 1000))
      await throws('مبلغ صفر رد شود', () => transferCash(SHOP_BOX, 'خانه', 0))

      const bb = await boxBalances()
      eq('دکان دست‌نخورده', bb.boxes.find((b) => b.name === SHOP_BOX)!.balance, 30000)
      eq('خانه دست‌نخورده', bb.boxes.find((b) => b.name === 'خانه')!.balance, 20000)
      eq('پول کل', bb.total, 50000)

      // مصرف از دکان می‌رود؛ بیشتر از موجودی دکان نباید اجازه داشته باشد
      const catId = (await db.expenseCategories.add({ name: 'کرایه' })) as number
      await throws('مصرف بیشتر از موجودی دکان رد شود', () =>
        addExpense({ date: Date.now(), type: 'business', categoryId: catId, categoryName: 'کرایه', amount: 35000 } as Expense)
      )
      eq('پول کل بعد از خطا', (await boxBalances()).total, 50000)
    }
  },
  {
    name: 'جای پول — تصفیه هر جا جدا و دفتر برابر بماند',
    run: async () => {
      await seedCash(60000)
      await transferCash(SHOP_BOX, 'صراف', 25000)

      // شمارش دکان: ۳۴٬۰۰۰ به‌جای ۳۵٬۰۰۰ → کسر ۱٬۰۰۰
      await reconcile(34000, 'شمارش شام', { mode: 'expense' }, SHOP_BOX)
      eq('دکان برابر شمارش', await cashBalance(SHOP_BOX), 34000)
      eq('صراف دست‌نخورده', await cashBalance('صراف'), 25000)
      eq('پول کل', await cashBalance(), 59000)
      eq('کسر از مفاد کم شد', await profitAndLoss(), -1000)

      // شمارش صراف: ۲۵٬۵۰۰ → ۵۰۰ زیاد
      await reconcile(25500, undefined, { mode: 'adjust' }, 'صراف')
      eq('صراف برابر شمارش', await cashBalance('صراف'), 25500)
      eq('دکان دست‌نخورده', await cashBalance(SHOP_BOX), 34000)
      eq('مفاد تغییر نکرد', await profitAndLoss(), -1000)

      // دفتر صندوق باید با مجموع همهٔ جاها برابر باشد
      eq('دفتر = پول کل', await cashLedgerEnd(), await cashBalance())
      eq('جمع جاها = پول کل', (await boxBalances()).total, await cashBalance())
    }
  },
  {
    name: 'جریان پول روزانه — آمد و رفت هر روز',
    run: async () => {
      const DAY = 86400000
      const sod = (ts: number) => new Date(ts).setHours(0, 0, 0, 0)
      const now = Date.now()
      const t = (d: number) => sod(now - d * DAY) + 3600000

      const moves = [
        { date: t(9), amount: 40000 }, // پیش از دورهٔ ۷ روزه
        { date: t(5), amount: 10000 },
        { date: t(5), amount: -3000 },
        { date: t(2), amount: 7000 },
        { date: t(0), amount: -5000 }
      ]
      const rows = dailyFlow(moves, 7, (ts) => String(new Date(ts).getDate()), sod, now)

      eq('هفت روز', rows.length, 7)
      const d5 = rows.find((r) => r.day === sod(now - 5 * DAY))!
      eq('آمد روز پنجم', d5.inflow, 10000)
      eq('رفت روز پنجم', d5.outflow, 3000)
      // ۴۰٬۰۰۰ قبل از دوره + ۱۰٬۰۰۰ − ۳٬۰۰۰
      eq('موجودی پایان روز پنجم', d5.balance, 47000)

      const d4 = rows.find((r) => r.day === sod(now - 4 * DAY))!
      eq('روز بدون حرکت آمد صفر', d4.inflow, 0)
      eq('روز بدون حرکت موجودی همان می‌ماند', d4.balance, 47000)

      const last = rows[rows.length - 1]
      eq('موجودی امروز = جمع همهٔ حرکات', last.balance, 49000)
      eq('رفت امروز', last.outflow, 5000)
      eq('جمع آمد دوره', rows.reduce((s, r) => s + r.inflow, 0), 17000)
      eq('جمع رفت دوره', rows.reduce((s, r) => s + r.outflow, 0), 8000)
    }
  },
  {
    name: 'جریان پول روزانه — فقط یک جای پول',
    run: async () => {
      const sod = (ts: number) => new Date(ts).setHours(0, 0, 0, 0)
      const now = Date.now()
      await seedCash(50000)
      await transferCash(SHOP_BOX, 'خانه', 20000)
      const all = await db.cashMovements.filter((m) => !m.deleted).toArray()

      const shopRows = dailyFlow(all.filter((m) => (m.box ?? SHOP_BOX) === SHOP_BOX), 7, () => '', sod, now)
      eq('موجودی دکان در نمودار', shopRows[shopRows.length - 1].balance, 30000)
      const homeRows = dailyFlow(all.filter((m) => m.box === 'خانه'), 7, () => '', sod, now)
      eq('موجودی خانه در نمودار', homeRows[homeRows.length - 1].balance, 20000)
      const allRows = dailyFlow(all, 7, () => '', sod, now)
      eq('پول کل در نمودار', allRows[allRows.length - 1].balance, 50000)
    }
  },
  {
    name: 'حذف فروش — اثرش پیش از تأیید معلوم شود',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const cId = await newCustomer()
      await addPurchase(buy(supId, vId, 20, 500, { paid: 0 }))
      await seedCash(5000)

      // فروش نقدی ۳ × ۹۰۰ = ۲٬۷۰۰
      const saleId = await addSale(sell(vId, 3, 900))
      eq('پول بعد از فروش', await cashBalance(SHOP_BOX), 7700)

      const im1 = (await deleteSaleImpact(saleId))!
      eq('مبلغی که پس می‌رود', im1.paid, 2700)
      is('از کدام جای پول', im1.box, SHOP_BOX)
      eq('پول فعلی', im1.before, 7700)
      eq('پول بعد از حذف', im1.after, 5000)
      is('منفی نمی‌شود', im1.after < 0, false)

      // حالا پول را خرج می‌کنیم تا حذف، پول را منفی کند
      const catId = (await db.expenseCategories.add({ name: 'کرایه' })) as number
      await addExpense({ date: Date.now(), type: 'business', categoryId: catId, categoryName: 'کرایه', amount: 7000 } as Expense)
      eq('پول بعد از مصرف', await cashBalance(SHOP_BOX), 700)

      const im2 = (await deleteSaleImpact(saleId))!
      eq('پول بعد از حذف منفی می‌شود', im2.after, -2000)
      is('هشدار باید داده شود', im2.after < 0, true)

      // حذف باید باز هم ممکن باشد — اصلاح اشتباه نباید بسته شود
      await deleteSale(saleId)
      eq('پول واقعاً منفی شد', await cashBalance(SHOP_BOX), -2000)
      eq('جنس به گدام برگشت', await stockOf(vId), 20)
      eq('دفتر با پول برابر ماند', await cashLedgerEnd(), await cashBalance())

      // فروش قرضی: پولی پس نمی‌رود
      const s2 = await addSale(sell(vId, 2, 900, { customerId: cId, customerName: 'مشتری', paid: 0 }))
      const im3 = (await deleteSaleImpact(s2))!
      eq('فروش قرضی پول پس نمی‌دهد', im3.paid, 0)
      eq('پول تغییر نمی‌کند', im3.after, im3.before)

      is('فروش حذف‌شده اثری ندارد', await deleteSaleImpact(saleId), null)
    }
  },
  {
    name: 'صفحهٔ دفتر فزیکی — ترتیبش مثل ورق زدن دفتر باشد',
    run: async () => {
      const order = (ps: (string | undefined)[]) =>
        [...ps]
          .sort((a, b) => {
            const x = pageOrder(a)
            const y = pageOrder(b)
            return x.num - y.num || x.rest.localeCompare(y.rest)
          })
          .map((p) => p ?? '—')
          .join(',')

      // ۱۰ نباید پیش از ۲ بیاید (اشتباهِ چیدمانِ حرف‌به‌حرف)
      is('عدد صفحه سنجیده می‌شود، نه حرف', order(['۱۰', '۲', '۱']), '۱,۲,۱۰')
      // ارقام فارسی و لاتین یک چیز اند
      is('رقم فارسی و لاتین یکی', pageOrder('۱۲').num, pageOrder('12').num)
      // «۱۲/الف» بعد از «۱۲» می‌آید
      is('صفحهٔ فرعی بعد از اصلی', order(['۱۲/الف', '۱۲']), '۱۲,۱۲/الف')
      // بی‌صفحه‌ها آخر می‌مانند — (undefined را خودِ sort آخر می‌برد، پس اینجا با '' می‌سنجیم)
      is('بی‌صفحه آخر می‌ماند', order(['', '۳']), '۳,')
      is('بی‌صفحه عدد ندارد', pageOrder(undefined).num, pageOrder('').num)

      // ساحه فقط یادداشت است — به هیچ عددی دست نمی‌زند
      const cId = (await db.customers.add({ name: 'قندی', type: 'retail', balance: 0, bookPage: '۷' })) as number
      await addOpeningDebt('customer', cId, 'قندی', 1000)
      eq('قرض مثل همیشه', (await db.customers.get(cId))!.balance, 1000)
      is('صفحه سر جایش', (await db.customers.get(cId))!.bookPage, '۷')
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)

      // خانواده: بعضی اعضا صفحه دارند، بعضی نه
      const f1 = familyPages([{ bookPage: '۷' }, { bookPage: '۳' }, {}, { bookPage: '  ' }])
      is('صفحه‌های خانواده به ترتیب', f1.pages.join(','), '۳,۷')
      eq('بی‌صفحه‌ها شمرده می‌شوند', f1.missing, 2)
      // همه در یک صفحه — یک بار گفته شود، نه چند بار
      const f2 = familyPages([{ bookPage: '۵' }, { bookPage: '۵' }])
      is('صفحهٔ تکراری یک بار', f2.pages.join(','), '۵')
      eq('هیچ‌کس بی‌صفحه نیست', f2.missing, 0)
      // ۱۰ نباید پیش از ۲ بیاید اینجا هم
      is('ترتیب عددی در خانواده هم', familyPages([{ bookPage: '۱۰' }, { bookPage: '۲' }]).pages.join(','), '۲,۱۰')
    }
  },
  {
    name: 'مشتری عمده با چند صفحهٔ دفتر — کدام صفحه چقدر است',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await addPurchase(buy(supId, vId, 100, 500, { paid: 0 }))
      const cId = (await db.customers.add({ name: 'حاجی', type: 'wholesale', balance: 0, bookPage: '۱۲' })) as number

      // صفحهٔ ۱۲: قرض قبلی ۵٬۰۰۰ + فروش قرضی ۲×۹۰۰ = ۱٬۸۰۰ → ۶٬۸۰۰
      await addOpeningDebt('customer', cId, 'حاجی', 5000, '', '۱۲')
      await addSale({ ...sell(vId, 2, 900, { customerId: cId, customerName: 'حاجی', paid: 0 }), bookPage: '۱۲' } as Sale)
      // صفحهٔ ۱۳: فروش قرضی ۳×۹۰۰ = ۲٬۷۰۰
      await addSale({ ...sell(vId, 3, 900, { customerId: cId, customerName: 'حاجی', paid: 0 }), bookPage: '۱۳' } as Sale)
      // دریافت ۲٬۰۰۰ بابت صفحهٔ ۱۲ → ۴٬۸۰۰
      await addPayment({ date: Date.now(), partyType: 'customer', partyId: cId, partyName: 'حاجی', amount: 2000, bookPage: '۱۲' })
      // یک سند بی‌صفحه — نباید در هیچ صفحه‌ای گم شود
      await addOpeningDebt('customer', cId, 'حاجی', 700)

      const ledgerOf = async () => {
        const [sl, pm, rt] = await Promise.all([
          db.sales.filter((x) => !x.deleted && x.customerId === cId).toArray(),
          db.payments.filter((x) => !x.deleted && x.partyType === 'customer' && x.partyId === cId).toArray(),
          db.returns.filter((x) => !x.deleted && x.kind === 'customer' && x.partyId === cId).toArray()
        ])
        return buildCustomerLedger(sl, pm, rt)
      }
      let pages = pageTotals(await ledgerOf())
      const of = (p?: string) => pages.find((x) => x.page === p)?.total ?? 0

      is('صفحه‌ها به ترتیب و بی‌صفحه آخر', pages.map((p) => p.page ?? '—').join(','), '۱۲,۱۳,—')
      eq('صفحهٔ ۱۲', of('۱۲'), 4800)
      eq('صفحهٔ ۱۳', of('۱۳'), 2700)
      eq('بی‌صفحه', of(undefined), 700)

      // قانون آهنین: جمع صفحه‌ها = قرض کل مشتری
      const bal = (await db.customers.get(cId))!.balance
      eq('جمع صفحه‌ها با قرض کل برابر است', pages.reduce((s, p) => s + p.total, 0), bal)
      eq('قرض کل', bal, 8200)

      // مرجوعی به همان صفحه‌ای می‌نشیند که فروشش نوشته شده بود
      const s13 = (await db.sales.filter((x) => !x.deleted && x.bookPage === '۱۳').toArray())[0]
      await addCustomerReturn({
        date: Date.now(),
        kind: 'customer',
        partyId: cId,
        partyName: 'حاجی',
        refId: s13.id,
        lines: [{ variantId: vId, productName: 'بوت', size: '42', color: 'سیاه', qty: 1, unitPrice: 900, restock: true }],
        reason: 'خراب بود',
        settlement: 'reduceDebt',
        amount: 900
      } as ReturnDoc)
      pages = pageTotals(await ledgerOf())
      eq('مرجوعی از صفحهٔ ۱۳ کم شد', of('۱۳'), 1800)
      eq('صفحهٔ ۱۲ دست نخورد', of('۱۲'), 4800)
      eq('جمع باز هم با قرض کل برابر', pages.reduce((s, p) => s + p.total, 0), (await db.customers.get(cId))!.balance)
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)

      // صفحه فقط یادداشت است — پخش سندها روی موبایل دوم همان قرض را می‌سازد
      const live = await db.payments.filter((p) => !p.deleted && p.partyId === cId).toArray()
      const liveSales = await db.sales.filter((x) => !x.deleted && x.customerId === cId).toArray()
      const liveRet = await db.returns.filter((x) => !x.deleted && x.partyId === cId).toArray()
      const before = (await db.customers.get(cId))!.balance
      await db.customers.update(cId, { balance: 0 })
      for (const d of liveSales) await applyDocEffects('sales', d as unknown as Record<string, unknown>, false)
      for (const d of live) await applyDocEffects('payments', d as unknown as Record<string, unknown>, false)
      for (const d of liveRet) await applyDocEffects('returns', d as unknown as Record<string, unknown>, false)
      eq('موبایل نو همان قرض را می‌سازد', (await db.customers.get(cId))!.balance, before)
    }
  },
  {
    name: 'قرض‌دهنده — قرض قبلی، پرداخت مستقیم فروشنده و حذف اشتباه',
    run: async () => {
      const lenderId = (await db.suppliers.add({ name: 'حاجی قرض‌دهنده', balance: 0, kind: 'lender' })) as number
      const supplierId = await newSupplier('فروشنده')
      await seedCash(100000)
      await addOpeningDebt('supplier', supplierId, 'فروشنده', 50000)

      // این پول قبلاً برای جنسِ موجودی اولیه مصرف شده؛ نباید دوباره وارد صندوق شود.
      await addLoan(lenderId, 'حاجی قرض‌دهنده', 30000, Date.now(), 'جنس موجودی اولیه', 'opening')
      eq('قرض قبلی به حساب قرض‌دهنده نشست', (await db.suppliers.get(lenderId))!.balance, 30000)
      eq('قرض قبلی صندوق را زیاد نکرد', await cashBalance(), 100000)

      // در خرید آینده قرض‌دهنده مستقیماً فروشنده را می‌پردازد.
      await throws('پرداخت مستقیم بدون انتخاب قرض‌دهنده ثبت نمی‌شود', () =>
        addPayment({
          date: Date.now(),
          partyType: 'supplier',
          partyId: supplierId,
          partyName: 'فروشنده',
          amount: 20000,
          via: 'lender'
        })
      )
      eq('سند ناقص قرض فروشنده را تغییر نداد', (await db.suppliers.get(supplierId))!.balance, 50000)
      await addPayment({
        date: Date.now(),
        partyType: 'supplier',
        partyId: supplierId,
        partyName: 'فروشنده',
        amount: 20000,
        via: 'lender',
        lenderId,
        lenderName: 'حاجی قرض‌دهنده'
      })
      eq('قرض فروشنده کم شد', (await db.suppliers.get(supplierId))!.balance, 30000)
      eq('قرض قرض‌دهنده زیاد شد', (await db.suppliers.get(lenderId))!.balance, 50000)
      eq('پرداخت مستقیم صندوق را تغییر نداد', await cashBalance(), 100000)

      const docs = await db.payments.filter((p) => !p.deleted).toArray()
      const lenderLedger = buildLenderLedger(docs, lenderId)
      eq('دفتر قرض‌دهنده هر دو سند را نشان می‌دهد', lenderLedger.length, 2)
      eq('جمع دفتر قرض‌دهنده درست است', lenderLedger.at(-1)?.balance ?? -1, 50000)

      // عین بازپخش موبایل دوم: هر دو حساب باید از روی سندها دوباره ساخته شوند.
      await db.suppliers.update(supplierId, { balance: 0 })
      await db.suppliers.update(lenderId, { balance: 0 })
      for (const p of docs) await applyDocEffects('payments', p as unknown as Record<string, unknown>, false)
      eq('موبایل دوم قرض فروشنده را درست ساخت', (await db.suppliers.get(supplierId))!.balance, 30000)
      eq('موبایل دوم قرض قرض‌دهنده را درست ساخت', (await db.suppliers.get(lenderId))!.balance, 50000)

      await throws('قرض‌دهنده با سند زنده حذف نمی‌شود', () => deleteLender(lenderId))
      await updateLender(lenderId, { name: 'حاجی اصلاح‌شده', phone: '0700000000', note: 'قسط ماهانه' })
      is('نام قرض‌دهنده ویرایش شد', (await db.suppliers.get(lenderId))!.name, 'حاجی اصلاح‌شده')

      const direct = docs.find((p) => p.via === 'lender')!
      const directImpact = (await deletePaymentImpact(direct.id!))!
      eq('حذف پرداخت مستقیم قرض فروشنده را برمی‌گرداند', directImpact.after, 50000)
      eq('حذف پرداخت مستقیم قرض قرض‌دهنده را برمی‌گرداند', directImpact.related?.after ?? -1, 30000)
      eq('حذف پرداخت مستقیم صندوق را دست نمی‌زند', directImpact.cash, 0)
      await deletePayment(direct.id!)
      eq('بعد حذف، قرض فروشنده برگشت', (await db.suppliers.get(supplierId))!.balance, 50000)
      eq('بعد حذف، قرض قرض‌دهنده برگشت', (await db.suppliers.get(lenderId))!.balance, 30000)

      const opening = docs.find((p) => p.partyId === lenderId && p.amount < 0)!
      const openingImpact = (await deletePaymentImpact(opening.id!))!
      eq('حذف قرض قبلی صندوق را دست نمی‌زند', openingImpact.cash, 0)
      await deletePayment(opening.id!)
      eq('قرض اشتباه پاک شد', (await db.suppliers.get(lenderId))!.balance, 0)
      eq('صندوق بعد از هر دو حذف همان ماند', await cashBalance(), 100000)
      await deleteLender(lenderId)
      is('قرض‌دهندهٔ بدون سند حذف شد', (await db.suppliers.get(lenderId))!.deleted, true)

      // قرض نقدی واقعاً وارد صندوق می‌شود و حذفش همان پول را برمی‌گرداند.
      const cashLenderId = (await db.suppliers.add({ name: 'قرض‌دهنده نقدی', balance: 0, kind: 'lender' })) as number
      await addLoan(cashLenderId, 'قرض‌دهنده نقدی', 7000, Date.now(), undefined, 'cash')
      eq('قرض نقدی وارد صندوق شد', await cashBalance(), 107000)
      const cashLoan = await db.payments.filter((p) => !p.deleted && p.partyId === cashLenderId).first()
      await deletePayment(cashLoan!.id!)
      eq('حذف قرض نقدی پول را از صندوق برگرداند', await cashBalance(), 100000)
      eq('حذف قرض نقدی قرض را صفر کرد', (await db.suppliers.get(cashLenderId))!.balance, 0)
      is('کنترل حساب‌ها سالم است', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'حساب کامل قرض‌دهنده — پول و کفش، تسویه و قرض',
    run: async () => {
      const lenderId = (await db.suppliers.add({ name: 'حاجی عبدالکریم', balance: 0, kind: 'lender' })) as number
      const variantId = await makeVariant({ purchasePrice: 500 })
      await setOpeningStock(variantId, 10, 'اسپرتکس')
      await seedCash(50000)
      await addLoan(lenderId, 'حاجی عبدالکریم', 100000, Date.now(), 'قرض پیشین', 'opening')

      await giveCashToLender(lenderId, 'حاجی عبدالکریم', 20000, Date.now(), 'قسط ماه', 'cashRepayment')
      await giveCashToLender(lenderId, 'حاجی عبدالکریم', 10000, Date.now(), 'قرض برای خانه', 'cashLoan')
      eq('دو پرداخت نقدی از صندوق کم شد', await cashBalance(), 20000)
      eq('دو پرداخت نقدی در حساب خالص کم شد', (await db.suppliers.get(lenderId))!.balance, 70000)

      await giveGoodsToLender(
        lenderId,
        'حاجی عبدالکریم',
        [{ variantId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 2, unitPrice: 900 }],
        Date.now(),
        'دو جوړه بابت قسط',
        'goodsSettlement'
      )
      await giveGoodsToLender(
        lenderId,
        'حاجی عبدالکریم',
        [{ variantId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 1, unitPrice: 800 }],
        Date.now(),
        'یک جوړه برای خودش',
        'goodsCredit'
      )
      eq('سه جوړه از گدام کم شد', await stockOf(variantId), 7)
      eq('قیمت توافقی کفش از حساب خالص کم شد', (await db.suppliers.get(lenderId))!.balance, 67400)
      eq('دادن کفش صندوق را تغییر نداد', await cashBalance(), 20000)
      eq('مفاد با قیمت توافقی و قیمت خرید حساب شد', await profitAndLoss(), 1100)

      const payments = await db.payments.filter((p) => !p.deleted).toArray()
      const sales = await db.sales.filter((s) => !s.deleted).toArray()
      const summary = summarizeLenderAccount(payments, lenderId)
      eq('خلاصه قرض قبلی', summary.openingLoan, 100000)
      eq('خلاصه پرداخت نقدی قرض', summary.cashRepaid, 20000)
      eq('خلاصه قرض نقدی به قرض‌دهنده', summary.cashLoaned, 10000)
      eq('خلاصه کفش بابت تسویه', summary.goodsSettlement, 1800)
      eq('خلاصه کفش قرضی', summary.goodsCredit, 800)
      eq('خلاصه با حساب ذخیره‌شده برابر است', summary.net, 67400)
      const ledger = buildLenderLedger(payments, lenderId, sales)
      eq('دفتر پنج نوع سند را نشان می‌دهد', ledger.length, 5)
      is('جزئیات کفش در دفتر است', ledger.find((r) => r.label === 'کفش بابت تسویه')?.items, 'اسپرتکس 42 سیاه ×۲')
      eq('آخر دفتر با حساب خالص برابر است', ledger.at(-1)?.balance ?? -1, 67400)

      // بازپخش عین موبایل دوم: موجودی و حساب باید فقط از اسناد دوباره ساخته شود.
      await db.suppliers.update(lenderId, { balance: 0 })
      await db.variants.update(variantId, { stockQty: 10 })
      for (const s of sales) await applyDocEffects('sales', s as unknown as Record<string, unknown>, false)
      for (const p of payments) await applyDocEffects('payments', p as unknown as Record<string, unknown>, false)
      eq('موبایل دوم همان موجودی را می‌سازد', await stockOf(variantId), 7)
      eq('موبایل دوم همان حساب قرض‌دهنده را می‌سازد', (await db.suppliers.get(lenderId))!.balance, 67400)

      const settlementPayment = payments.find((p) => p.lenderAction === 'goodsSettlement')!
      const settlementSale = sales.find((s) => s.lenderAction === 'goodsSettlement')!
      await deletePayment(settlementPayment.id!)
      eq('حذف سند کفش، جنس را به گدام برگرداند', await stockOf(variantId), 9)
      eq('حذف سند کفش، حساب را برگرداند', (await db.suppliers.get(lenderId))!.balance, 69200)
      is('فروش پیوندشده هم حذف شد', (await db.sales.get(settlementSale.id!))!.deleted, true)
      eq('پس از حذف فقط مفاد کفش قرضی ماند', await profitAndLoss(), 300)

      const creditSale = sales.find((s) => s.lenderAction === 'goodsCredit')!
      const creditPayment = payments.find((p) => p.lenderAction === 'goodsCredit')!
      await deleteSale(creditSale.id!)
      eq('حذف از سند فروش هم جنس را برگرداند', await stockOf(variantId), 10)
      eq('حذف از سند فروش هم حساب را برگرداند', (await db.suppliers.get(lenderId))!.balance, 70000)
      is('سند حساب پیوندشده هم حذف شد', (await db.payments.get(creditPayment.id!))!.deleted, true)

      await throws('تسویه نقدی بیشتر از قرض پذیرفته نمی‌شود', () =>
        giveCashToLender(lenderId, 'حاجی عبدالکریم', 70001, Date.now(), undefined, 'cashRepayment')
      )
      await throws('تسویه با کفش بیشتر از قرض پذیرفته نمی‌شود', () =>
        giveGoodsToLender(
          lenderId,
          'حاجی عبدالکریم',
          [{ variantId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 1, unitPrice: 70001 }],
          Date.now(),
          undefined,
          'goodsSettlement'
        )
      )
      eq('سند نامعتبر حساب را تغییر نداد', (await db.suppliers.get(lenderId))!.balance, 70000)
      eq('سند نامعتبر گدام را تغییر نداد', await stockOf(variantId), 10)
      await giveGoodsToLender(
        lenderId,
        'حاجی عبدالکریم',
        [{ variantId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 1, unitPrice: 70001 }],
        Date.now(),
        'قرض بزرگ برای خودش',
        'goodsCredit'
      )
      eq('کفش قرضی می‌تواند حساب را به طلب ما تبدیل کند', (await db.suppliers.get(lenderId))!.balance, -1)
      const crossing = await db.payments.filter((p) => !p.deleted && p.lenderAction === 'goodsCredit').first()
      await deletePayment(crossing!.id!)
      eq('حذف کفش قرضی بزرگ حساب را برگرداند', (await db.suppliers.get(lenderId))!.balance, 70000)
      eq('حذف کفش قرضی بزرگ گدام را برگرداند', await stockOf(variantId), 10)
      is('کنترل حساب‌ها سالم است', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'سند قبلی قرض‌دهنده — حساب اصلاح شود، صندوق و گدام امروز نه',
    run: async () => {
      const lenderId = (await db.suppliers.add({ name: 'حاجی قدیمی', balance: 0, kind: 'lender' })) as number
      const variantId = await makeVariant({ purchasePrice: 500 })
      await setOpeningStock(variantId, 10, 'اسپرتکس')
      await seedCash(50000)
      await addLoan(lenderId, 'حاجی قدیمی', 100000, Date.now(), 'قرض دکان از قبل', 'opening')

      await addOpeningLenderCash(lenderId, 'حاجی قدیمی', 20000, Date.now(), 'پرداخت قدیمی ما', 'cashRepayment')
      await addOpeningLenderCash(lenderId, 'حاجی قدیمی', 10000, Date.now(), 'پول قدیمی برای خانه', 'cashLoan')
      await addOpeningLenderGoods(
        lenderId,
        'حاجی قدیمی',
        [{ variantId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 2, unitPrice: 900 }],
        Date.now(),
        'کفش قدیمی بابت قسط',
        'goodsSettlement'
      )
      await addOpeningLenderGoods(
        lenderId,
        'حاجی قدیمی',
        [{ variantId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 1, unitPrice: 800 }],
        Date.now(),
        'کفش قدیمی برای خودش',
        'goodsCredit'
      )

      eq('چهار سند قبلی فقط حساب خالص را ساخت', (await db.suppliers.get(lenderId))!.balance, 67400)
      eq('پول قدیمی صندوق امروز را تغییر نداد', await cashBalance(), 50000)
      eq('کفش قدیمی موجودی امروز را تغییر نداد', await stockOf(variantId), 10)
      eq('کفش قدیمی مفاد امروز نساخت', await profitAndLoss(), 0)
      eq('برای کفش قبلی فروش امروزی ساخته نشد', await db.sales.filter((s) => !s.deleted).count(), 0)

      const payments = await db.payments.filter((p) => !p.deleted).toArray()
      const summary = summarizeLenderAccount(payments, lenderId)
      eq('خلاصه پرداخت نقدی قبلی', summary.previousCashRepaid, 20000)
      eq('خلاصه قرض نقدی قبلی به او', summary.previousCashLoaned, 10000)
      eq('خلاصه کفش قبلی بابت تسویه', summary.previousGoodsSettlement, 1800)
      eq('خلاصه کفش قرضی قبلی', summary.previousGoodsCredit, 800)
      eq('سند قبلی با معامله جاری قاطی نشد', summary.cashRepaid + summary.cashLoaned + summary.goodsSettlement + summary.goodsCredit, 0)
      eq('خلاصه قبلی با حساب خالص برابر است', summary.net, 67400)

      const ledger = buildLenderLedger(payments, lenderId)
      is('عنوان سند قبلی واضح است', ledger.find((r) => r.label === 'قبلی — کفش بابت تسویه')?.label, 'قبلی — کفش بابت تسویه')
      is('جزئیات کفش قبلی در دفتر است', ledger.find((r) => r.label === 'قبلی — کفش بابت تسویه')?.items, 'اسپرتکس 42 سیاه ×۲')

      await db.suppliers.update(lenderId, { balance: 0 })
      await db.variants.update(variantId, { stockQty: 10 })
      for (const p of payments) await applyDocEffects('payments', p as unknown as Record<string, unknown>, false)
      eq('موبایل دوم حساب قبلی را بازسازی کرد', (await db.suppliers.get(lenderId))!.balance, 67400)
      eq('موبایل دوم برای کفش قبلی گدام را کم نکرد', await stockOf(variantId), 10)

      const oldGoods = payments.find((p) => p.lenderOpening && p.lenderAction === 'goodsSettlement')!
      await deletePayment(oldGoods.id!)
      eq('حذف کفش قبلی حساب را برگرداند', (await db.suppliers.get(lenderId))!.balance, 69200)
      eq('حذف کفش قبلی گدام را تغییر نداد', await stockOf(variantId), 10)
      eq('حذف کفش قبلی صندوق را تغییر نداد', await cashBalance(), 50000)
      is('کنترل حساب‌ها سالم است', (await runIntegrityCheck()).mismatches.length, 0)

      const beforeManualGoods = (await db.suppliers.get(lenderId))!.balance
      await addOpeningLenderGoods(
        lenderId,
        'حاجی قدیمی',
        [{ productName: 'مدل دیگر موجود نیست', size: '41', color: 'نصواری', qty: 2, unitPrice: 750 }],
        Date.now(),
        'کفش قدیمی بیرون از گدام فعلی',
        'goodsSettlement'
      )
      eq('کفش قدیمی ناموجود فقط از حساب کم شد', (await db.suppliers.get(lenderId))!.balance, beforeManualGoods - 1500)
      eq('کفش قدیمی ناموجود موجودی فعلی را تغییر نداد', await stockOf(variantId), 10)
      const manualGoodsPayment = (await db.payments.filter((p) => p.note === 'کفش قدیمی بیرون از گدام فعلی').first())!
      is('کفش قدیمی به موجودی فعلی وابسته نیست', manualGoodsPayment.goodsLines?.[0].variantId, undefined)
      is(
        'مشخصات دستی کفش قدیمی در دفتر دیده می‌شود',
        buildLenderLedger(await db.payments.filter((p) => !p.deleted).toArray(), lenderId).find((row) => row.note === 'کفش قدیمی بیرون از گدام فعلی')?.items,
        'مدل دیگر موجود نیست 41 نصواری ×۲'
      )
      await db.suppliers.update(lenderId, { balance: beforeManualGoods })
      await applyDocEffects('payments', manualGoodsPayment as unknown as Record<string, unknown>, false)
      eq('موبایل دوم سند کفش دستی را بازسازی کرد', (await db.suppliers.get(lenderId))!.balance, beforeManualGoods - 1500)
      eq('موبایل دوم هم گدام را برای کفش دستی تغییر نداد', await stockOf(variantId), 10)
      await deletePayment(manualGoodsPayment.id!)
      eq('حذف کفش دستی حساب را برگرداند', (await db.suppliers.get(lenderId))!.balance, beforeManualGoods)

      // همان مسیر واقعی فرم: کفش قبلی شاید دیگر در هیچ موجودی ثبت نباشد.
      const host = document.createElement('div')
      document.body.append(host)
      const root = createRoot(host)
      try {
        root.render(createElement(LendersView))
        await waitUntil(() => host.textContent?.includes('حاجی قدیمی') === true)
        const lenderRow = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('حاجی قدیمی'))
        lenderRow?.click()
        await waitUntil(() => host.textContent?.includes('سند قبلی — قبل از استفاده از اپ') === true)
        const openingButton = Array.from(host.querySelectorAll('button')).find((button) =>
          button.textContent?.includes('سند قبلی — قبل از استفاده از اپ')
        )
        openingButton?.click()
        await waitUntil(() =>
          Array.from(host.querySelectorAll('select')).some((select) =>
            Array.from(select.options).some((option) => option.value === 'goodsSettlement')
          )
        )
        const actionSelect = Array.from(host.querySelectorAll('select')).find((select) =>
          Array.from(select.options).some((option) => option.value === 'goodsSettlement')
        )!
        actionSelect.value = 'goodsSettlement'
        actionSelect.dispatchEvent(new Event('change', { bubbles: true }))
        await waitUntil(() => host.textContent?.includes('مشخصات کفش قدیمی را دستی') === true)
        is(
          'فرم کفش قبلی ورودی دستی برای جنس ناموجود دارد',
          Array.from(host.querySelectorAll('button')).some((button) => button.textContent?.includes('مشخصات کفش قدیمی را دستی')),
          true
        )
      } finally {
        root.unmount()
        host.remove()
      }
    }
  },
  {
    name: 'فورم سند قبلی — معلومات کامل را بدون دکمهٔ افزودن مستقیماً ثبت کند',
    run: async () => {
      const lenderId = (await db.suppliers.add({ name: 'نورالله', balance: 10000, kind: 'lender' })) as number
      const host = document.createElement('div')
      document.body.append(host)
      const root = createRoot(host)
      try {
        root.render(createElement(LendersView))
        await waitUntil(() => host.textContent?.includes('نورالله') === true)
        const lenderRow = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('نورالله'))
        lenderRow?.click()
        await waitUntil(() => host.textContent?.includes('سند قبلی — قبل از استفاده از اپ') === true)
        Array.from(host.querySelectorAll('button'))
          .find((button) => button.textContent?.includes('سند قبلی — قبل از استفاده از اپ'))
          ?.click()
        await waitUntil(() =>
          Array.from(host.querySelectorAll('select')).some((select) =>
            Array.from(select.options).some((option) => option.value === 'goodsSettlement')
          )
        )
        const actionSelect = Array.from(host.querySelectorAll('select')).find((select) =>
          Array.from(select.options).some((option) => option.value === 'goodsSettlement')
        )!
        actionSelect.value = 'goodsSettlement'
        actionSelect.dispatchEvent(new Event('change', { bubbles: true }))
        await waitUntil(() => host.textContent?.includes('مدل کفش قبلی') === true)

        const inputOf = (label: string) =>
          Array.from(host.querySelectorAll('label')).find((node) => node.textContent?.includes(label))?.querySelector('input') as HTMLInputElement
        fillInput(inputOf('مدل کفش قبلی'), 'اسکچرز زنانه')
        fillInput(inputOf('سایز قبلی'), '۳۹')
        fillInput(inputOf('رنگ قبلی'), 'خاکی')
        fillInput(inputOf('تعداد قبلی'), '2')
        fillInput(inputOf('قیمت توافقی قبلی'), '655')
        await waitUntil(() => inputOf('قیمت توافقی قبلی').value === '655')

        const submit = Array.from(host.querySelectorAll('button')).find((button) =>
          button.textContent?.includes('ثبت سند قبلی بدون تغییر صندوق و گدام')
        )!
        is('با معلومات کامل دکمهٔ ثبت مستقیم فعال است', submit.disabled, false)
        submit.click()
        await waitUntilAsync(async () => (await db.payments.filter((payment) => payment.partyId === lenderId && payment.lenderOpening === true).count()) === 1)

        const saved = (await db.payments.filter((payment) => payment.partyId === lenderId && payment.lenderOpening === true).first())!
        is('مدل پُرشده مستقیم در سند ذخیره شد', saved.goodsLines?.[0].productName, 'اسکچرز زنانه')
        eq('جمع دو جوړه ثبت شد', saved.amount, 1310)
        eq('فقط حساب قرض‌دهنده کم شد', (await db.suppliers.get(lenderId))!.balance, 8690)
        eq('فروش امروزی ساخته نشد', await db.sales.count(), 0)
        eq('صندوق تغییر نکرد', await cashBalance(), 0)
      } finally {
        root.unmount()
        host.remove()
      }
    }
  },
  {
    name: 'قرض اشتباهی — پاک شود و حساب به تصفیه برگردد',
    run: async () => {
      const cId = await newCustomer()
      await seedCash(10000)

      // مشتری حسابش را خلاص کرده بود؛ حالا به اشتباه ۳٬۰۰۰ قرض قبلی به نامش خورد
      await addOpeningDebt('customer', cId, 'مشتری', 3000)
      eq('قرض اشتباهی نشست', (await db.customers.get(cId))!.balance, 3000)
      const wrong = (await db.payments.where('[partyType+partyId]').equals(['customer', cId]).toArray())[0]

      const im = (await deletePaymentImpact(wrong.id!))!
      eq('قرض حالا', im.before, 3000)
      eq('قرض بعد از پاک کردن', im.after, 0)
      eq('قرض قبلی پولی جابه‌جا نکرده بود', im.cash, 0)

      await deletePayment(wrong.id!)
      eq('حساب تصفیه شد', (await db.customers.get(cId))!.balance, 0)
      eq('صندوق دست نخورد', await cashBalance(SHOP_BOX), 10000)
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
      is('دوباره پاک کردن اثری ندارد', await deletePaymentImpact(wrong.id!), null)

      // دریافت پول اشتباهی: هم قرض و هم صندوق باید برگردند
      await addOpeningDebt('customer', cId, 'مشتری', 5000)
      await addPayment({ date: Date.now(), partyType: 'customer', partyId: cId, partyName: 'مشتری', amount: 2000 })
      eq('قرض بعد از دریافت', (await db.customers.get(cId))!.balance, 3000)
      eq('صندوق بعد از دریافت', await cashBalance(SHOP_BOX), 12000)

      const recv = (await db.payments.where('[partyType+partyId]').equals(['customer', cId]).filter((p) => p.amount > 0).toArray())[0]
      const im2 = (await deletePaymentImpact(recv.id!))!
      eq('پولی که از صندوق پس می‌رود', im2.cash, -2000)
      await deletePayment(recv.id!)
      eq('قرض دوباره ۵٬۰۰۰ شد', (await db.customers.get(cId))!.balance, 5000)
      eq('صندوق هم برگشت', await cashBalance(SHOP_BOX), 10000)
      eq('دفتر پول با صندوق برابر ماند', await cashLedgerEnd(), await cashBalance())
      is('کنترل حساب‌ها باز هم سالم', (await runIntegrityCheck()).mismatches.length, 0)

      // موبایل دیگر با پخش سندها باید به همین عدد برسد
      const live = await db.payments.filter((p) => !p.deleted).toArray()
      await db.customers.update(cId, { balance: 0 })
      for (const p of live) await applyDocEffects('payments', p as unknown as Record<string, unknown>, false)
      eq('موبایل نو هم ۵٬۰۰۰ می‌سازد', (await db.customers.get(cId))!.balance, 5000)
    }
  },
  {
    name: 'حذف فروش — پول در همان جای خود برمی‌گردد',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await addPurchase(buy(supId, vId, 10, 500, { paid: 0 }))
      await seedCash(20000)
      await transferCash(SHOP_BOX, 'خانه', 15000)

      const saleId = await addSale(sell(vId, 2, 900)) // به دکان می‌آید
      eq('دکان', await cashBalance(SHOP_BOX), 6800)
      eq('خانه', await cashBalance('خانه'), 15000)

      const im = (await deleteSaleImpact(saleId))!
      is('جای پول درست شناخته شد', im.box, SHOP_BOX)
      await deleteSale(saleId)
      eq('پول از دکان پس رفت', await cashBalance(SHOP_BOX), 5000)
      eq('خانه دست‌نخورده', await cashBalance('خانه'), 15000)
      eq('پول کل', await cashBalance(), 20000)
    }
  },
  {
    name: 'همگام‌سازی — موبایل نو همان موجودی را بسازد',
    run: async () => {
      const supId = await newSupplier()
      const v1 = await makeVariant()
      const v2 = await makeVariant({ size: '43' })
      const cId = await newCustomer()
      await seedCash(200000)

      // خرید عادی، خرید «در راه» که بعداً رسید، فروش، مرجوعی، تعدیل
      await addPurchase(buy(supId, v1, 100, 500))
      const pid = await addPurchase(buy(supId, v2, 60, 700, { received: false, paid: 0 }))
      await receivePurchase(pid)
      await addSale(sell(v1, 10, 900, { customerId: cId, customerName: 'مشتری', paid: 0 }))
      await addCustomerReturn({
        date: Date.now(),
        kind: 'customer',
        partyId: cId,
        partyName: 'مشتری',
        lines: [{ variantId: v1, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 2, unitPrice: 900, restock: true }],
        amount: 1800,
        settlement: 'reduceDebt',
        reason: 'خراب'
      })
      await db.adjustments.add({
        date: Date.now(),
        variantId: v2,
        productName: 'اسپرتکس',
        size: '43',
        color: 'سیاه',
        qtyChange: -3,
        reason: 'damaged'
      })
      await db.variants.update(v2, { stockQty: (await stockOf(v2)) - 3 })

      const stock1 = await stockOf(v1)
      const stock2 = await stockOf(v2)
      const debt = (await db.customers.get(cId))!.balance
      const owed = (await db.suppliers.get(supId))!.balance
      eq('موجودی جنس اول در موبایل اول', stock1, 92)
      eq('موجودی جنس دوم در موبایل اول', stock2, 57)

      // موبایل نو: همهٔ اسناد را از نو پخش می‌کند (عیناً همان کاری که همگام‌سازی می‌کند)
      const [sales, purchases, payments, adjustments, returns] = await Promise.all([
        db.sales.filter((x) => !x.deleted).toArray(),
        db.purchases.filter((x) => !x.deleted).toArray(),
        db.payments.filter((x) => !x.deleted).toArray(),
        db.adjustments.filter((x) => !x.deleted).toArray(),
        db.returns.filter((x) => !x.deleted).toArray()
      ])
      await db.variants.update(v1, { stockQty: 0 })
      await db.variants.update(v2, { stockQty: 0 })
      await db.customers.update(cId, { balance: 0 })
      await db.suppliers.update(supId, { balance: 0 })
      for (const [table, rows] of [
        ['purchases', purchases],
        ['sales', sales],
        ['payments', payments],
        ['adjustments', adjustments],
        ['returns', returns]
      ] as const) {
        for (const r of rows) await applyDocEffects(table, r as unknown as Record<string, unknown>, false)
      }

      eq('موبایل نو — جنس اول', await stockOf(v1), stock1)
      eq('موبایل نو — جنس دوم (خرید در راه)', await stockOf(v2), stock2)
      eq('موبایل نو — قرض مشتری', (await db.customers.get(cId))!.balance, debt)
      eq('موبایل نو — قرض تأمین‌کننده', (await db.suppliers.get(supId))!.balance, owed)
      is('کنترل حساب‌ها هم سالم', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'مصرف خانه به نام شریک — از سهم خودش کم شود',
    run: async () => {
      // دو شریک، هر کدام ۵۰٪
      const meId = (await db.suppliers.add({ name: 'مالک', balance: 0, kind: 'partner', share: 50, capital: 50000 })) as number
      const heId = (await db.suppliers.add({ name: 'شریک', balance: 0, kind: 'partner', share: 50, capital: 50000 })) as number
      await seedCash(100000)
      await db.settings.put({ key: 'partnershipStart', value: 1 })
      const catId = (await db.expenseCategories.add({ name: 'خرچ خانه' })) as number

      // مالک ۱۰٬۰۰۰ مصرف خانه کرد — به نام خودش
      await addExpense(
        { date: Date.now(), type: 'home', categoryId: catId, categoryName: 'خرچ خانه', amount: 10000 } as Expense,
        'مالک'
      )

      const movements = await db.cashMovements.filter((m) => !m.deleted).toArray()
      const DRAW = ['withdrawal', 'homeExpense', 'personalExpense']
      const draws = movements.filter((m) => DRAW.includes(m.type))
      const wOf = (n: string) => draws.filter((m) => m.partnerName === n).reduce((s, m) => s - m.amount, 0)
      const untagged = draws.filter((m) => !m.partnerName).reduce((s, m) => s - m.amount, 0)

      eq('برداشت مالک', wOf('مالک'), 10000)
      eq('برداشت شریک', wOf('شریک'), 0)
      eq('برداشت بی‌نام صفر است', untagged, 0)

      const s0 = await settlement()
      eq('پول صندوق', s0.cash, 90000)
      eq('دارایی', s0.assets, 90000)
      eq('مجموع برداشت‌ها', s0.wSum, 10000)
      eq('مفاد سال صفر — مصرف خانه مفاد تجارت نیست', s0.yearProfit, 0)

      // سهم هر کس صفر است؛ ولی مالک ۱۰٬۰۰۰ گرفته پس باید همان از او کم شود
      const shareOf = (share: number) => Math.round((s0.yearProfit * share) / 100)
      eq('پرداختنی به مالک', shareOf(50) - wOf('مالک'), -10000)
      eq('پرداختنی به شریک', shareOf(50) - wOf('شریک'), 0)
      is('مالک و شریک هر دو ثبت‌اند', (await db.suppliers.bulkGet([meId, heId])).every(Boolean), true)
    }
  },
  {
    name: 'تخفیف از مفاد کم شود و قرض نسازد',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const cId = await newCustomer()
      await addPurchase(buy(supId, vId, 10, 500, { paid: 0 }))
      // ۲ × ۹۰۰ = ۱٬۸۰۰، تخفیف ۳۰۰ → قابل پرداخت ۱٬۵۰۰، همه نقد
      await addSale(sell(vId, 2, 900, { customerId: cId, customerName: 'مشتری', discount: 300, total: 1500, paid: 1500 }))
      eq('قرض مشتری صفر', (await db.customers.get(cId))!.balance, 0)
      eq('مفاد = ۸۰۰ − ۳۰۰ تخفیف', await profitAndLoss(), 500)
    }
  },
  {
    name: 'یکجا کردن یک جنس که کارتنی و جوړه‌ای جدا ثبت شده',
    run: async () => {
      // «کوهستان» کارتنی: سایز ۴۲ و ۴۳ — و «کوهستان جوړه‌ای»: سایز ۴۲ و ۴۴
      const pA = (await db.products.add({ name: 'کوهستان', createdAt: Date.now() })) as number
      const pB = (await db.products.add({ name: 'کوهستان جوړه‌ای', createdAt: Date.now() })) as number
      const mk = async (pid: number, size: string, qty: number) =>
        (await db.variants.add({
          productId: pid,
          size,
          color: 'سیاه',
          stockQty: qty,
          purchasePrice: 500,
          retailPrice: 900,
          wholesalePrice: 800,
          lowStock: 2
        })) as number
      const a42 = await mk(pA, '42', 480)
      await mk(pA, '43', 240)
      await mk(pB, '42', 12)
      await mk(pB, '44', 7)
      // اسناد «موجودی اولیه» تا کنترل حساب‌ها از ابتدا سالم باشد
      for (const v of await db.variants.toArray())
        await db.adjustments.add({
          date: Date.now(),
          variantId: v.id!,
          productName: '',
          size: v.size,
          color: v.color,
          qtyChange: v.stockQty,
          reason: 'correction',
          note: 'موجودی اولیه'
        })

      const before = (await db.variants.filter((v) => !v.deleted).toArray()).reduce((s, v) => s + v.stockQty, 0)
      eq('مجموع جوړه پیش از یکجا کردن', before, 739)
      is('کنترل حساب‌ها پیش از یکجا کردن سالم', (await runIntegrityCheck()).mismatches.length, 0)

      const groups = findDuplicateGroups(await db.products.toArray())
      eq('گروه تکراری پیدا شد', groups.length, 1)
      is('«جوړه‌ای» در نام نادیده گرفته می‌شود', normalizeName('کوهستان جوړه‌ای'), normalizeName('کوهستان'))

      const r = await mergeProducts(pA, [pB])
      eq('یک سایز جمع شد (۴۲)', r.combined, 1)
      eq('یک سایز منتقل شد (۴۴)', r.moved, 1)

      const after = (await db.variants.filter((v) => !v.deleted).toArray()).reduce((s, v) => s + v.stockQty, 0)
      eq('مجموع جوړه تغییر نکرد', after, before)
      eq('سایز ۴۲ جمع شد: ۴۸۰ + ۱۲', (await db.variants.get(a42))!.stockQty, 492)
      const kept = await db.variants.filter((v) => !v.deleted && v.productId === pA).toArray()
      eq('همه زیر یک جنس آمدند', kept.length, 3)
      is('جنس تکراری برداشته شد', (await db.products.get(pB))!.deleted, true)
      // مهم‌ترین بررسی: عددهای ذخیره‌شده هنوز با اسناد جور است
      is('کنترل حساب‌ها بعد از یکجا کردن سالم', (await runIntegrityCheck()).mismatches.length, 0)
      eq('جنس تکراری دیگر نمانده', findDuplicateGroups(await db.products.filter((p) => !p.deleted).toArray()).length, 0)

      // اگر یک جنس دو بار در لیست بیاید، نباید موجودی‌اش دو بار جمع شود
      const pC = (await db.products.add({ name: 'بامیان', createdAt: Date.now() })) as number
      const c42 = await mk(pC, '42', 30)
      await db.adjustments.add({
        date: Date.now(),
        variantId: c42,
        productName: 'بامیان',
        size: '42',
        color: 'سیاه',
        qtyChange: 30,
        reason: 'correction',
        note: 'موجودی اولیه'
      })
      const beforeDup = (await db.variants.filter((v) => !v.deleted).toArray()).reduce((s, v) => s + v.stockQty, 0)
      await mergeProducts(pA, [pC, pC, pC])
      const afterDup = (await db.variants.filter((v) => !v.deleted).toArray()).reduce((s, v) => s + v.stockQty, 0)
      eq('نام تکراری در لیست، موجودی را دو بار جمع نمی‌کند', afterDup, beforeDup)
      is('کنترل حساب‌ها بعد از لیست تکراری سالم', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'لیست اجناس فروخته‌شده — فقط همان‌ها، نه تمام گدام',
    run: async () => {
      const supId = await newSupplier()
      const sold = await makeVariant()
      const untouched = await makeVariant({ size: '44' })
      const cId = await newCustomer()
      await addPurchase(buy(supId, sold, 10, 500, { paid: 0 }))
      await addPurchase(buy(supId, untouched, 10, 500, { paid: 0 }))
      await addSale(sell(sold, 3, 900, { customerId: cId, customerName: 'مشتری' }))
      await addSale(sell(sold, 2, 900))

      const sales = await db.sales.toArray()
      const rows = soldInPeriod(sales, [])
      eq('فقط یک سایز در لیست است', rows.length, 1)
      eq('تعداد فروخته‌شده جمع می‌شود', rows[0].qty, 5)
      eq('فروش پولی', rows[0].revenue, 4500)
      is('سایز فروخته‌نشده در لیست نیست', rows.some((r) => r.variantId === untouched), false)

      // مرجوعی از تعداد کم می‌شود
      await addCustomerReturn({
        date: Date.now(),
        kind: 'customer',
        partyId: cId,
        partyName: 'مشتری',
        lines: [{ variantId: sold, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 1, unitPrice: 900, restock: true }],
        amount: 900,
        settlement: 'cash'
      })
      const after = soldInPeriod(await db.sales.toArray(), await db.returns.toArray())
      eq('مرجوعی از فروش کم شد', after[0].qty, 4)
      // ۴ جوړه × (۹۰۰ − ۵۰۰) = ۱٬۶۰۰ — قیمت خرید مرجوعی هم باید پس رفته باشد
      eq('مفاد بعد از مرجوعی درست است', after[0].revenue - after[0].cost, 1600)

      // شمارش کوتاه: فقط همین سایزها
      const ids = soldVariantIds(await db.sales.toArray(), await db.returns.toArray())
      is('سایز فروخته‌شده باید شمرده شود', ids.has(sold), true)
      is('سایز حرکت‌نکرده لازم نیست شمرده شود', ids.has(untouched), false)
    }
  },
  {
    name: 'مصارف رسیدن دو بار — یک بار نقد، یک بار از صراف',
    run: async () => {
      const supId = await newSupplier()
      const sarrafId = (await db.suppliers.add({ name: 'صراف', balance: 0, kind: 'sarraf' })) as number
      const vId = await makeVariant()
      await seedCash(100000)
      const pid = await addPurchase(buy(supId, vId, 10, 500, { paid: 0 }))

      // اول ۱٬۰۰۰ نقد، بعد ۴۰۰ از طریق صراف — روی همان خرید
      await addLandingCost([pid], 1000, 'cash')
      await addLandingCost([pid], 400, 'sarraf', { id: sarrafId, name: 'صراف' })

      // فقط ۴۰۰ قرض صراف است، نه مجموع ۱٬۴۰۰
      eq('قرض ما به صراف فقط بخش خودش است', (await db.suppliers.get(sarrafId))!.balance, 400)
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)

      // و موبایل نو هم باید همان ۴۰۰ را بسازد
      const purchases = await db.purchases.filter((p) => !p.deleted).toArray()
      await db.suppliers.update(sarrafId, { balance: 0 })
      for (const p of purchases) await applyDocEffects('purchases', p as unknown as Record<string, unknown>, false)
      eq('موبایل نو هم همان ۴۰۰ را می‌سازد', (await db.suppliers.get(sarrafId))!.balance, 400)
    }
  },
  {
    name: 'دارایی خالص — مصارف رسیدنِ پرداخت‌نشده قرض است، نه سود',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await seedCash(50000)
      // ۱۰ جوړه × ۵۰۰ = ۵٬۰۰۰ نقد پرداخت شد
      const pid = await addPurchase(buy(supId, vId, 10, 500, { paid: 5000 }))
      // ۲٬۰۰۰ مصارف رسیدن که «بعداً» پرداخت می‌شود
      await addLandingCost([pid], 2000, 'later')

      const n = await netWorth()
      // ارزش گدام حالا ۵٬۰۰۰ + ۲٬۰۰۰ = ۷٬۰۰۰ است چون مصارف رسیدن در قیمت نشسته
      eq('ارزش گدام مصارف رسیدن را در خود دارد', n.stock, 7000)
      eq('پول نقد', n.cash, 45000)
      eq('مصارف رسیدنِ پرداخت‌نشده قرض است', n.unpaidLanding, 2000)
      // ۷٬۰۰۰ + ۴۵٬۰۰۰ − ۲٬۰۰۰ = ۵۰٬۰۰۰ — همان که اول داشتیم، نه یک افغانی بیشتر
      eq('دارایی خالص تغییر نکرده — خرید سود نمی‌سازد', n.assets, 50000)

      // پرداخت قرض، دارایی را کم نمی‌کند: هم پول کم می‌شود هم قرض
      await payLanding(pid)
      const after = await netWorth()
      eq('بعد از پرداخت، قرضی نمانده', after.unpaidLanding, 0)
      eq('پول به اندازهٔ پرداخت کم شد', after.cash, 43000)
      eq('دارایی خالص دست‌نخورده — قرض دادن سود و زیان نیست', after.assets, 50000)
    }
  },
  {
    name: 'قیمت تمام‌شده — مصارف رسیدن روی موجودی قبلی پخش نشود',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await seedCash(200000)
      // ۱۰ جوړه × ۵۰۰ خرید اول
      await addPurchase(buy(supId, vId, 10, 500, { paid: 5000 }))
      eq('قیمت بعد از خرید اول', (await db.variants.get(vId))!.purchasePrice, 500)
      // ۱۰ جوړهٔ دیگر × ۵۰۰ — حالا ۲۰ جوړه به قیمت ۵۰۰
      const p2 = await addPurchase(buy(supId, vId, 10, 500, { paid: 5000 }))
      eq('قیمت بعد از خرید دوم', (await db.variants.get(vId))!.purchasePrice, 500)

      // ۱٬۰۰۰ مصارف رسیدن فقط روی حملِ دوم (۱۰ جوړه) → ۱۰۰ فی جوړه
      // میانگین درست: (۱۰×۵۰۰ + ۱۰×۶۰۰) ÷ ۲۰ = ۵۵۰ — نه ۶۰۰
      await addLandingCost([p2], 1000, 'cash')
      eq('میانگین وزنی، نه جمع ساده', (await db.variants.get(vId))!.purchasePrice, 550)
      is('کنترل حساب‌ها قیمت را هم می‌سنجد و سالم است', (await runIntegrityCheck()).mismatches.length, 0)

      // موبایل نو باید به همان ۵۵۰ برسد
      const rebuilt = await rebuildCosts()
      eq('موبایل نو همان قیمت را می‌سازد', rebuilt.get(vId)!, 550)

      // و اگر کسی قیمت را دستی خراب کند، کنترل حساب‌ها می‌گیردش
      await db.variants.update(vId, { purchasePrice: 999 })
      const bad = await runIntegrityCheck()
      eq('قیمت خرابْ گرفته می‌شود', bad.mismatches.filter((m) => m.kind === 'cost').length, 1)
      for (const m of bad.mismatches) await fixMismatch(m)
      eq('بعد از اصلاح، قیمت درست شد', (await db.variants.get(vId))!.purchasePrice, 550)
    }
  },
  {
    name: 'اثر سندها یک تعریف دارد — پخش و کنترل و ثبت هر سه یکی‌اند',
    run: async () => {
      const supId = await newSupplier()
      const sarrafId = (await db.suppliers.add({ name: 'صراف', balance: 0, kind: 'sarraf' })) as number
      const cId = await newCustomer()
      const v1 = await makeVariant()
      const v2 = await makeVariant({ size: '43' })
      await seedCash(300000)

      // هر نوع سند یک بار: خرید عادی، خرید در راه که رسید، حواله، فروش قرضی،
      // پرداخت، مرجوعی مشتری، مرجوعی به تأمین‌کننده، تعدیل
      await addPurchase(buy(supId, v1, 100, 500, { paid: 20000 }))
      const inTransit = await addPurchase(buy(supId, v2, 60, 700, { received: false, paid: 0 }))
      await receivePurchase(inTransit)
      await addPurchase(buy(supId, v1, 10, 500, { paid: 0, sarrafId, sarrafAmount: 3000 }))
      await addSale(sell(v1, 10, 900, { customerId: cId, customerName: 'مشتری', paid: 1000 }))
      await addPayment({ date: Date.now(), partyType: 'customer', partyId: cId, partyName: 'مشتری', amount: 500 })
      await addCustomerReturn({
        date: Date.now(), kind: 'customer', partyId: cId, partyName: 'مشتری',
        lines: [{ variantId: v1, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 2, unitPrice: 900, restock: true }],
        amount: 1800, settlement: 'reduceDebt'
      })
      await addSupplierReturn({
        date: Date.now(), kind: 'supplier', partyId: supId, partyName: 'تأمین‌کننده',
        lines: [{ variantId: v2, productName: 'اسپرتکس', size: '43', color: 'سیاه', qty: 5, unitPrice: 700, restock: false }],
        amount: 3500, settlement: 'reduceDebt'
      })
      await addAdjustment({
        date: Date.now(), variantId: v1, productName: 'اسپرتکس', size: '42', color: 'سیاه',
        qtyChange: -3, reason: 'damaged'
      })

      // ۱) آنچه ops.ts نوشته
      const stored = {
        v1: (await db.variants.get(v1))!.stockQty,
        v2: (await db.variants.get(v2))!.stockQty,
        cust: (await db.customers.get(cId))!.balance,
        sup: (await db.suppliers.get(supId))!.balance,
        sarraf: (await db.suppliers.get(sarrafId))!.balance
      }
      is('کنترل حساب‌ها با ثبت می‌خواند', (await runIntegrityCheck()).mismatches.length, 0)

      // ۲) موبایل نو: همه‌چیز صفر و بعد پخش دوبارهٔ اسناد
      const docs = {
        purchases: await db.purchases.filter((x) => !x.deleted).toArray(),
        sales: await db.sales.filter((x) => !x.deleted).toArray(),
        payments: await db.payments.filter((x) => !x.deleted).toArray(),
        adjustments: await db.adjustments.filter((x) => !x.deleted).toArray(),
        returns: await db.returns.filter((x) => !x.deleted).toArray()
      }
      for (const id of [v1, v2]) await db.variants.update(id, { stockQty: 0 })
      await db.customers.update(cId, { balance: 0 })
      for (const id of [supId, sarrafId]) await db.suppliers.update(id, { balance: 0 })
      for (const [table, rows] of Object.entries(docs))
        for (const r of rows) await applyDocEffects(table as 'sales', r as unknown as Record<string, unknown>, false)

      eq('موبایل نو — موجودی جنس اول', (await db.variants.get(v1))!.stockQty, stored.v1)
      eq('موبایل نو — موجودی جنس دوم (خرید در راه)', (await db.variants.get(v2))!.stockQty, stored.v2)
      eq('موبایل نو — قرض مشتری', (await db.customers.get(cId))!.balance, stored.cust)
      eq('موبایل نو — قرض تأمین‌کننده', (await db.suppliers.get(supId))!.balance, stored.sup)
      eq('موبایل نو — قرض صراف', (await db.suppliers.get(sarrafId))!.balance, stored.sarraf)

      // ۳) و پخشِ برعکس باید همه را به صفر برگرداند
      for (const [table, rows] of Object.entries(docs))
        for (const r of rows) await applyDocEffects(table as 'sales', r as unknown as Record<string, unknown>, true)
      eq('پخش برعکس — جنس اول صفر', (await db.variants.get(v1))!.stockQty, 0)
      eq('پخش برعکس — قرض مشتری صفر', (await db.customers.get(cId))!.balance, 0)
      eq('پخش برعکس — قرض صراف صفر', (await db.suppliers.get(sarrafId))!.balance, 0)
    }
  },
  {
    name: 'شراکت — شروع سال با تابع واقعی اپ، نه کپیِ آزمایش',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await seedCash(100000)
      await addPurchase(buy(supId, vId, 100, 500, { paid: 50000 }))

      // شریک ۲۰٬۰۰۰ گذاشته؛ دارایی خالص = ۵۰٬۰۰۰ نقد + ۵۰٬۰۰۰ گدام = ۱۰۰٬۰۰۰
      const n = await netWorth()
      eq('دارایی خالص', n.assets, 100000)

      await addPartner({ name: 'شریک', capital: 20000, share: 30 })
      const left = await remainingCapital()
      eq('باقی‌مانده برای مالک', left, 80000)

      await startYear('مالک')
      const partners = await listPartners()
      const owner = partners.find((p) => p.name === 'مالک')!
      eq('سرمایهٔ مالک خودکار = باقی‌ماندهٔ دارایی', owner.capital!, 80000)
      eq('فیصدی مالک = باقی‌ماندهٔ فیصدی', owner.share!, 70)
      eq('مجموع فیصدی‌ها دقیقاً ۱۰۰', partners.reduce((s, p) => s + (p.share ?? 0), 0), 100)
      eq('مجموع سرمایه‌ها = دارایی، پس مفاد روز اول صفر', await totalCapital(), 100000)

      // محافظ‌ها — دیگر فقط در ظاهرِ فورم نیستند
      await throws('سرمایهٔ بیشتر از دارایی رد می‌شود', () =>
        addPartner({ name: 'زیادی', capital: 999999, share: 10 })
      )
      await throws('فیصدی که سهمی برای مالک نگذارد رد می‌شود', () =>
        addPartner({ name: 'حریص', capital: 100, share: 95 })
      )
      await throws('اصلاح سرمایه به عددی بیشتر از دارایی رد می‌شود', () =>
        setPartnerCapital(owner.id!, 500000)
      )
    }
  },
  {
    name: 'شراکت — تاریخ شروع سال را نمی‌شود از روی برداشت رد کرد؛ عدد سال دروغ نمی‌شود',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await seedCash(100000)
      await addPurchase(buy(supId, vId, 100, 500, { paid: 50000 }))
      // برداشتی که پیش از شروع سال بود؛ سرمایهٔ روز شروع آن را در خود دارد
      const before = Date.now() - 5000
      await db.cashMovements.add({ date: before, type: 'withdrawal', amount: -700, partnerName: 'مالک', note: 'برداشت سال پیش' })
      await startYear('مالک')
      const started = Number((await db.settings.get('partnershipStart'))!.value)
      // عدد سال همان که کارت شرکا می‌خواند: دارایی + برداشت‌های از شروع − سرمایه‌ها
      const yearProfit = async (start: number) => {
        const draws = (await db.cashMovements.toArray()).filter((m) => !m.deleted && m.date >= start && m.type === 'withdrawal').reduce((s, m) => s - m.amount, 0)
        return (await netWorth()).assets + draws - (await totalCapital())
      }
      eq('روز اول مفاد صفر', await yearProfit(started), 0)

      // یک برداشت بعد از شروع: مفاد سال هنوز صفر است (دارایی کم شد و برداشت هم شمرده شد)
      await db.cashMovements.add({ date: started + 5000, type: 'withdrawal', amount: -1000, partnerName: 'مالک', note: 'برداشت' })
      eq('برداشت مفاد را عوض نمی‌کند', await yearProfit(started), 0)

      // تاریخ را از روی برداشت رد کردن رد می‌شود؛ تاریخ شروع همان می‌ماند و عدد سال هم
      await throws('جابه‌جایی به بعد از برداشت رد می‌شود', () => setYearStart(started + 10000))
      eq('تاریخ شروع دست‌نخورده', Number((await db.settings.get('partnershipStart'))!.value), started)
      eq('عدد سال دست‌نخورده', await yearProfit(started), 0)
      await throws('تاریخ آینده رد می‌شود', () => setYearStart(Date.now() + 86400000))

      // به عقب بردنِ تاریخ از روی برداشتِ پیش از شروع، آن را داخل سال می‌آورد و مفاد را ۷۰۰ بالا می‌برد
      eq('برداشت پیش از شروع، عدد سال را عوض نمی‌کند', await yearProfit(started), 0)
      eq('اگر تاریخ از روی آن رد می‌شد، مفاد ساختگی می‌شد', await yearProfit(before - 1), 700)
      await throws('پاک کردن تاریخ (۰) آن برداشت را به مفاد اضافه می‌کرد و رد می‌شود', () => setYearStart(0))
      await throws('به عقب بردن از روی آن برداشت رد می‌شود', () => setYearStart(before - 1))
      eq('تاریخ باز هم دست‌نخورده', Number((await db.settings.get('partnershipStart'))!.value), started)

      // جابه‌جایی‌ای که از روی هیچ برداشتی رد نمی‌شود (گذشتهٔ نزدیک) درست است و عدد را نمی‌شکند
      await setYearStart(started - 2000)
      eq('تاریخ بدون برداشت در میانه جابه‌جا شد', Number((await db.settings.get('partnershipStart'))!.value), started - 2000)
      eq('عدد سال باز هم صفر', await yearProfit(started - 2000), 0)
      await setYearStart(started - 2000) // بدون تغییر: خطا نمی‌دهد
    }
  },
  {
    name: 'بازبینی — امروز انتخاب می‌شود، جنسِ «در راه» حذف نمی‌شود، تبدیل قرض به سرمایه سال را از نو شروع نمی‌کند',
    run: async () => {
      const supId = await newSupplier()
      await seedCash(50000)
      await startYear('مالک')
      const started = Number((await db.settings.get('partnershipStart'))!.value)
      const yearProfit = async () => {
        const start = Number((await db.settings.get('partnershipStart'))!.value)
        const draws = (await db.cashMovements.toArray()).filter((m) => !m.deleted && m.date >= start && m.type === 'withdrawal').reduce((s, m) => s - m.amount, 0)
        return (await netWorth()).assets + draws - (await totalCapital())
      }

      // «امروز» در تاریخ‌گزین = ظهر یا هر ساعتِ امروز؛ آینده نیست
      await setYearStart(startOfDay(Date.now()) + 86400000 - 1000)
      await setYearStart(started) // برگشت؛ بین این دو برداشتی نیست
      await throws('فردا هنوز آینده است', () => setYearStart(startOfDay(Date.now()) + 86400000 + 1000))

      // سایزی که موجودی ندارد ولی خریدش «در راه» است: حذفش ارزش خرید را بعد از رسیدن غیب می‌کرد
      const pid = (await db.products.add({ name: 'کوهستان', createdAt: Date.now() })) as number
      const v = await addVariant({ productId: pid, size: '40', color: 'سیاه', purchasePrice: 500, retailPrice: 900, wholesalePrice: 800, stockQty: 0, lowStock: 2 }, 'کوهستان')
      const purchaseId = await addPurchase({ ...buy(supId, v, 10, 500, { paid: 0 }), received: false })
      const assets = (await netWorth()).assets
      await throws('سایزِ دارای خریدِ «در راه» حذف نمی‌شود', () => deleteVariants([v]))
      await throws('بوتِ دارای خریدِ «در راه» حذف نمی‌شود', () => deleteProduct(pid))
      await receivePurchase(purchaseId)
      eq('بعد از رسیدن، ارزش جنس در دارایی ماند', (await netWorth()).assets, assets)
      eq('موجودی ۱۰ رسید', (await db.variants.get(v))!.stockQty, 10)

      // تبدیل قرضِ قرض‌دهنده به سرمایه در میان سال: سال از نو شروع نمی‌شود و برداشت‌ها نمی‌افتند
      await new Promise((r) => setTimeout(r, 20))
      await addPartnerWithdrawal('مالک', 1000, 'برداشت')
      const before = await yearProfit()
      const lender = (await db.suppliers.add({ name: 'گل لالا', kind: 'lender', balance: 0 })) as number
      await addLoan(lender, 'گل لالا', 2000)
      await new Promise((r) => setTimeout(r, 20))
      await convertLoanToCapital(lender, 10)
      eq('مفاد سال بعد از تبدیل همان است (نه زیان ساختگی)', await yearProfit(), before)
      eq('تاریخ شروع سال دست نخورد', Number((await db.settings.get('partnershipStart'))!.value), started)
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'حساب‌ها — یک زبان: مشتری، تأمین‌کننده، قرض‌دهنده و طلبکار؛ «باید بگیریم» سبز و «باید بدهیم» سرخ',
    run: async () => {
      // ریشهٔ گیجی: balance مثبت در مشتری یعنی «او به ما بدهکار است» و در بقیه «ما به او» — اینجا یکی می‌شود
      is('مشتری ۵۰۰۰ بدهکار: باید بگیریم', sideOf(netOfCustomer(5000)), 'receive')
      is('قرض‌دهنده‌ای که ما ۵۰۰۰ به او بدهکاریم: باید بدهیم', sideOf(netOfCreditor(5000)), 'pay')
      is('نبی ۳۰۰۰ به ما بدهکار است (balance منفی): باید بگیریم', sideOf(netOfCreditor(-3000)), 'receive')
      is('مشتری با پیش‌پرداخت (balance منفی): باید بدهیم', sideOf(netOfCustomer(-2000)), 'pay')
      is('صفر: تصفیه', sideOf(netOfCustomer(0)), 'settled')
      is('گرد نشدهٔ ناچیز هم تصفیه است', sideOf(0.3), 'settled')
      is('هر دو سمتِ «باید بگیریم» یک رنگ دارند', SIDE_TONE[sideOf(netOfCustomer(5000))], SIDE_TONE[sideOf(netOfCreditor(-3000))])
      is('سبز = باید بگیریم', SIDE_TONE.receive, 'text-teal-700')
      is('سرخ = باید بدهیم', SIDE_TONE.pay, 'text-red-700')
      is('جملهٔ بگیریم', standing(5000), `باید ${fmtMoney(5000)} بگیریم`)
      is('جملهٔ بدهیم', standing(-12200), `باید ${fmtMoney(12200)} بدهیم`)
      is('جملهٔ تصفیه', standing(0), 'حساب تصفیه است')
      is('بعد از سند', afterThis(-12200), `بعد از این: باید ${fmtMoney(12200)} بدهیم`)
      is('پیش‌پرداخت مشتری فقط سمت «بدهیم» را توضیح می‌دهد', headline(netOfCustomer(-2000), { pay: 'پیش‌پرداخت مشتری' }).label, `${SIDE_LABEL.pay} — پیش‌پرداخت مشتری`)
      is('سمت «بگیریم» توضیح نمی‌گیرد', headline(netOfCustomer(2000), { pay: 'پیش‌پرداخت مشتری' }).label, SIDE_LABEL.receive)
      // جمع: دو سمت جدا می‌ماند و با هم خنثی نمی‌شود (۸۰۰۰ گرفتنی و ۳۹۷۰۰ دادنی، نه ۳۱۷۰۰ خالص)
      const t = totals([5000, 3000, -15000, -12200, -10000, -2500, 0])
      eq('جمع گرفتنی', t.receive, 8000)
      eq('جمع دادنی', t.pay, 39700)

      // دفتر بدون علامت: عدد بعد از هر سند فقط وقتی می‌آید که جمع دفتر با عدد حساب برابر شود
      const rows = [{ date: 3, change: 700 }, { date: 1, change: -1000 }, { date: 2, change: -200 }]
      const good = withAfter(rows, -500)
      is('ترتیب با تاریخ', good.map((r) => r.date).join(','), '1,2,3')
      is('عدد بعد از هر سند', good.map((r) => r.after).join(','), '-1000,-1200,-500')
      is('جمع با عدد حساب نمی‌خواند: هیچ عددی ساخته نمی‌شود', withAfter(rows, 0).every((r) => r.after === undefined), true)
      is('فقط جهت تغییر', changeWord(300) + '|' + changeWord(-300) + '|' + changeWord(0), 'باید بگیریم بیشتر شد|باید بگیریم کمتر شد|')

      // با حساب‌های واقعی: همان قرض، در هر دفتر، همان سمت
      const cId = await newCustomer()
      const vId = await makeVariant({ stockQty: 50, purchasePrice: 1000 })
      await seedCash(100000)
      await addSale(sell(vId, 4, 1500, { customerId: cId, customerName: 'احمد', paid: 1000 }))
      const customer = (await db.customers.get(cId))!
      eq('مشتری ۵٬۰۰۰ بدهکار', customer.balance, 5000)
      eq('جمع دفتر مشتری = حساب', await customerLedgerEnd(cId), customer.balance)
      is('مشتری: باید بگیریم', sideOf(netOfCustomer(customer.balance)), 'receive')

      const lenderId = (await db.suppliers.add({ name: 'گل لالا', kind: 'lender', balance: 0 })) as number
      await addLoan(lenderId, 'گل لالا', 15000)
      await giveGoodsToLender(lenderId, 'گل لالا', [{ variantId: vId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty: 2, unitPrice: 1400 }])
      const lender = (await db.suppliers.get(lenderId))!
      const lenderRows = buildLenderLedger(await db.payments.filter((p) => !p.deleted).toArray(), lenderId, await db.sales.filter((x) => !x.deleted).toArray())
      eq('جمع دفتر قرض‌دهنده = حساب', lenderRows[lenderRows.length - 1].balance, lender.balance)
      eq('ما ۱۲٬۲۰۰ به او بدهکاریم', lender.balance, 12200)
      is('قرض‌دهنده: باید بدهیم', sideOf(netOfCreditor(lender.balance)), 'pay')
      is('آخرین سطر دفتر همان جمله‌ای را می‌گوید که سرِ صفحه', afterThis(netOfCreditor(lenderRows[lenderRows.length - 1].balance)), `بعد از این: ${standing(netOfCreditor(lender.balance))}`)

      const nabi = (await db.suppliers.add({ name: 'نبی', kind: 'lender', balance: 0 })) as number
      await giveCashToLender(nabi, 'نبی', 3000, Date.now(), undefined, 'cashLoan')
      is('نبی به ما بدهکار است: باید بگیریم — همان سمتِ احمد', sideOf(netOfCreditor((await db.suppliers.get(nabi))!.balance)), sideOf(netOfCustomer(customer.balance)))
    }
  },
  {
    name: 'شراکت — بستن سال اتمی است و سهم درست تقسیم می‌شود',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const cId = await newCustomer()
      await seedCash(100000)
      await addPurchase(buy(supId, vId, 100, 500, { paid: 50000 }))
      await addPartner({ name: 'شریک', capital: 20000, share: 30 })
      await startYear('مالک')
      eq('مفاد روز اول صفر', (await netWorth()).assets - (await totalCapital()), 0)

      // حالا ۱۰ جوړه به ۹۰۰ فروش نقدی → مفاد ۴٬۰۰۰
      await addSale(sell(vId, 10, 900, { customerId: cId, customerName: 'مشتری' }))
      const profit = (await netWorth()).assets - (await totalCapital())
      eq('مفاد سال = ۱۰ × (۹۰۰ − ۵۰۰)', profit, 4000)

      const partners = await listPartners()
      const owner = partners.find((p) => p.name === 'مالک')!
      const mate = partners.find((p) => p.name === 'شریک')!

      // هر دو فایده را دوباره سرمایه می‌کنند → سرمایه‌ها زیاد و مفاد صفر می‌شود
      await settleYear({
        choices: { [owner.id!]: 'reinvest', [mate.id!]: 'reinvest' },
        payCash: false,
        yearProfit: profit,
        withdrawnBy: () => 0
      })

      const after = await listPartners()
      eq('سهم شریک ۳۰٪ = ۱٬۲۰۰', after.find((p) => p.name === 'شریک')!.capital!, 21200)
      eq('سهم مالک ۷۰٪ = ۲٬۸۰۰', after.find((p) => p.name === 'مالک')!.capital!, 82800)
      eq('مجموع سرمایه‌ها = دارایی، پس سال نو با مفاد صفر شروع می‌شود', await totalCapital(), (await netWorth()).assets)
      is('تاریخ سال نو ثبت شد', Number((await db.settings.get('partnershipStart'))?.value ?? 0) > 0, true)
    }
  },
  {
    name: 'ثبت جنس و موجودی اولیه — همیشه با سند، و منفی رد می‌شود',
    run: async () => {
      const pid = (await db.products.add({ name: 'کوهستان', createdAt: Date.now() })) as number

      // ساختن سایز با موجودی اولیه — عدد و سند با هم
      const vId = await addVariant(
        { productId: pid, size: '42', color: 'سیاه', purchasePrice: 500, retailPrice: 900, wholesalePrice: 800, stockQty: 24, lowStock: 2 },
        'کوهستان'
      )
      eq('موجودی ثبت شد', (await db.variants.get(vId))!.stockQty, 24)
      const docs = await db.adjustments.filter((a) => a.variantId === vId).toArray()
      eq('یک سند «موجودی اولیه» نوشته شد', docs.length, 1)
      eq('سند همان تعداد را می‌گوید', docs[0].qtyChange, 24)
      is('سند نامش «موجودی اولیه» است', docs[0].note, 'موجودی اولیه')
      is('کد جنس ساخته شد', typeof (await db.variants.get(vId))!.sku, 'string')
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)

      // اصلاح موجودی از فورم — باز هم سند می‌سازد، نه نوشتنِ مستقیم
      await setOpeningStock(vId, 20, 'کوهستان')
      eq('موجودی اصلاح شد', (await db.variants.get(vId))!.stockQty, 20)
      eq('سند دوم هم نوشته شد', (await db.adjustments.filter((a) => a.variantId === vId).toArray()).length, 2)
      is('کنترل حساب‌ها باز هم سالم', (await runIntegrityCheck()).mismatches.length, 0)

      // محافظ — دیگر فقط در ظاهر فورم نیست
      await throws('موجودی منفی رد می‌شود', () => setOpeningStock(vId, -5))
      await throws('ساختن سایز با موجودی منفی رد می‌شود', () =>
        addVariant(
          { productId: pid, size: '44', color: 'سیاه', purchasePrice: 500, retailPrice: 900, wholesalePrice: 800, stockQty: -3, lowStock: 2 },
          'کوهستان'
        )
      )
      eq('بعد از رد شدن، چیزی عوض نشد', (await db.variants.get(vId))!.stockQty, 20)

      // موبایل نو هم همان عدد را می‌سازد
      const adjustments = await db.adjustments.filter((a) => !a.deleted).toArray()
      await db.variants.update(vId, { stockQty: 0 })
      for (const a of adjustments) await applyDocEffects('adjustments', a as unknown as Record<string, unknown>, false)
      eq('موبایل نو همان ۲۰ را می‌سازد', (await db.variants.get(vId))!.stockQty, 20)
    }
  },
  {
    name: 'حذف بوت و سایز — فقط وقتی موجودی ندارد؛ وگرنه ارزش گدام بی‌سند غیب می‌شود',
    run: async () => {
      const pid = (await db.products.add({ name: 'کوهستان', createdAt: Date.now() })) as number
      const mk = (size: string, qty: number) =>
        addVariant({ productId: pid, size, color: 'سیاه', purchasePrice: 500, retailPrice: 900, wholesalePrice: 800, stockQty: qty, lowStock: 2 }, 'کوهستان')
      const held = await mk('40', 10)
      const empty = await mk('41', 0)
      eq('ارزش گدام: ۱۰ جوړه × ۵۰۰', (await netWorth()).stock, 5000)

      // بوتی که هنوز موجودی دارد حذف نمی‌شود، و پیام می‌گوید چقدر مانده و چه باید کرد
      let said = ''
      try { await deleteProduct(pid) } catch (e) { said = e instanceof Error ? e.message : String(e) }
      is('حذف بوتِ دارای موجودی رد شد', said.includes('۱۰') || said.includes('10'), true)
      is('پیام راه را می‌گوید: تنظیم موجودی', said.includes('تنظیم موجودی'), true)
      is('بوت سر جایش ماند', Boolean((await db.products.get(pid))!.deleted), false)
      eq('ارزش گدام همان ۵٬۰۰۰', (await netWorth()).stock, 5000)

      // حذف سایزِ دارای موجودی هم رد می‌شود — حتی وقتی سایز خالی هم همراهش است، هیچ‌کدام حذف نمی‌شود
      await throws('حذف سایزِ دارای موجودی رد می‌شود', () => deleteVariants([empty, held]))
      is('سایز خالی هم حذف نشد (همه‌یا‌هیچ)', Boolean((await db.variants.get(empty))!.deleted), false)
      is('سایز دارای موجودی سر جایش', Boolean((await db.variants.get(held))!.deleted), false)

      // سایز بدون موجودی راحت حذف می‌شود
      await deleteVariants([empty])
      is('سایز خالی حذف شد', Boolean((await db.variants.get(empty))!.deleted), true)
      eq('ارزش گدام تغییر نکرد', (await netWorth()).stock, 5000)

      // راه درست: اول موجودی با سند صفر شود، بعد حذف
      await setOpeningStock(held, 0, 'کوهستان')
      eq('سند صفر کردن نوشته شد (رد پا می‌ماند)', (await db.adjustments.filter((a) => a.variantId === held).toArray()).length, 2)
      await deleteProduct(pid)
      is('حالا بوت حذف شد', Boolean((await db.products.get(pid))!.deleted), true)
      is('سایز هم حذف شد', Boolean((await db.variants.get(held))!.deleted), true)
      eq('ارزش گدام صفر — و این بار با سند', (await netWorth()).stock, 0)
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'اصلاح قیمت خرید با سند می‌ماند و پاک نمی‌شود',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      await seedCash(100000)
      await addPurchase(buy(supId, vId, 10, 500, { paid: 5000 }))
      eq('قیمت از خرید', (await db.variants.get(vId))!.purchasePrice, 500)

      // مالک قیمت را اصلاح می‌کند — مثلاً ۵۰۰ اشتباه بود و ۹۰۰ درست است
      await setPurchaseCost(vId, 900, 'اسپرتکس')
      eq('قیمت اصلاح شد', (await db.variants.get(vId))!.purchasePrice, 900)

      // حالا کارهایی که بازسازی قیمت را صدا می‌زنند — نباید اصلاح را پاک کنند
      const p2 = (await db.products.add({ name: 'دیگر', createdAt: Date.now() })) as number
      await addVariant(
        { productId: p2, size: '41', color: 'سیاه', purchasePrice: 300, retailPrice: 600, wholesalePrice: 500, stockQty: 5, lowStock: 2 },
        'دیگر'
      )
      eq('بعد از افزودن جنس نو', (await db.variants.get(vId))!.purchasePrice, 900)

      await addPurchase(buy(supId, vId, 10, 900, { paid: 9000 }))
      eq('خرید نو با همان قیمت، میانگین را عوض نمی‌کند', (await db.variants.get(vId))!.purchasePrice, 900)

      // و موبایل دوم هم به همان ۹۰۰ می‌رسد
      eq('موبایل نو همان قیمت را می‌سازد', (await rebuildCosts()).get(vId)!, 900)
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)

      // سند اصلاح، تعداد را دست نزده
      const stock = (await db.variants.get(vId))!.stockQty
      eq('موجودی دست‌نخورده', stock, 20)
    }
  },
  {
    name: 'قرض پرچون — از بابت کدام بوت و کدام تاریخ',
    run: async () => {
      const supId = await newSupplier()
      const cId = await newCustomer('کریم')
      await seedCash(100000)
      const pid = (await db.products.add({ name: 'کوهستان', createdAt: Date.now() })) as number
      const v42 = await addVariant(
        { productId: pid, size: '42', color: 'سیاه', purchasePrice: 500, retailPrice: 900, wholesalePrice: 800, stockQty: 20, lowStock: 2 },
        'کوهستان'
      )
      const v40 = await addVariant(
        { productId: pid, size: '40', color: 'خاکی', purchasePrice: 500, retailPrice: 900, wholesalePrice: 800, stockQty: 20, lowStock: 2 },
        'کوهستان'
      )

      // قرض قبلی، بعد دو فروش قرضی از دو بوت مختلف، بعد یک پرداخت
      await addOpeningDebt('customer', cId, 'کریم', 1000)
      await addSale({
        date: Date.parse('2026-05-10'),
        customerId: cId,
        customerName: 'کریم',
        saleType: 'retail',
        lines: [{ variantId: v42, productName: 'کوهستان', size: '42', color: 'سیاه', qty: 2, unitPrice: 900 }],
        total: 1800,
        paid: 0
      })
      await addSale({
        date: Date.parse('2026-06-01'),
        customerId: cId,
        customerName: 'کریم',
        saleType: 'retail',
        lines: [{ variantId: v40, productName: 'کوهستان', size: '40', color: 'خاکی', qty: 1, unitPrice: 900 }],
        total: 900,
        paid: 400
      })
      await addPayment({ date: Date.parse('2026-06-05'), partyType: 'customer', partyId: cId, partyName: 'کریم', amount: 700 })

      const sales = await db.sales.filter((x) => !x.deleted && x.customerId === cId).toArray()
      const payments = await db.payments.filter((x) => !x.deleted && x.partyId === cId).toArray()
      const rows = buildCustomerLedger(sales, payments, [])

      eq('چهار سند در دفتر', rows.length, 4)
      // هر فروش قرضی باید بگوید کدام بوت
      const s1 = rows.find((r) => r.items?.includes('42'))!
      is('بوت اول با سایز و رنگ و تعداد', s1.items, 'کوهستان 42 سیاه ×۲')
      eq('قرضِ همان فروش', s1.delta, 1800)
      is('تاریخش همان روز فروش است', s1.date, Date.parse('2026-05-10'))

      const s2 = rows.find((r) => r.items?.includes('40'))!
      is('بوت دوم', s2.items, 'کوهستان 40 خاکی ×۱')
      eq('فقط باقی‌ماندهٔ آن فروش قرض شد', s2.delta, 500)

      // قرض قبلی و پرداخت، بوت ندارند
      is('قرض قبلی بوت ندارد', rows.find((r) => r.delta === 1000)!.items, undefined)
      is('دریافت پول بوت ندارد', rows.find((r) => r.delta === -700)!.items, undefined)

      // قرض نهایی: ۱٬۰۰۰ + ۱٬۸۰۰ + ۵۰۰ − ۷۰۰
      eq('قرض نهایی دفتر', rows[rows.length - 1].balance, 2600)
      eq('با عدد ذخیره‌شده هم برابر است', (await db.customers.get(cId))!.balance, 2600)
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'ارقام فروش — قرض، نقد و جوړه در همهٔ صفحه‌ها یک جواب دارد',
    run: async () => {
      const variantId = await makeVariant({ purchasePrice: 500, retailPrice: 900 })
      await setOpeningStock(variantId, 10, 'اسپرتکس')
      const customerId = (await db.customers.add({ name: 'احمد', type: 'retail', balance: 0, createdAt: Date.now() })) as number
      const lenderId = (await db.suppliers.add({ name: 'حاجی عبدالکریم', balance: 0, kind: 'lender' })) as number
      await addLoan(lenderId, 'حاجی عبدالکریم', 5000, Date.now(), 'قرض پیشین', 'opening')
      const line = (qty: number) => ({ variantId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty, unitPrice: 900 })

      // ۱) نقد کامل، ۲) نیمه‌نقد به مشتری، ۳) کفش بابت تسویهٔ قرض‌دهنده (پول نمی‌آید و کسی قرض نیست)
      await addSale({ date: Date.now(), saleType: 'retail', lines: [line(1)], total: 900, paid: 900 })
      await addSale({ date: Date.now(), customerId, customerName: 'احمد', saleType: 'retail', lines: [line(2)], total: 1800, paid: 500 })
      await giveGoodsToLender(lenderId, 'حاجی عبدالکریم', [line(2)], Date.now(), 'بابت قسط', 'goodsSettlement')
      const sales = await db.sales.filter((x) => !x.deleted).toArray()
      const settlement = sales.find((x) => x.lenderAction)!

      // نشان می‌دهد که فرمول قدیمی صفحه‌ها (کل − نقد) برای فروش تسویه عدد غلط می‌داد
      eq('فرمول قدیمی برای فروش تسویه «قرض ۱٬۸۰۰» نشان می‌داد', settlement.total - saleCashPaid(settlement), 1800)
      eq('قرض واقعی مشتری برای فروش تسویه صفر است', saleCustomerCredit(settlement), 0)

      // رسید و فاکتور «نقد» را از saleCashPaid می‌خوانند و بخش تسویه را جدا می‌نویسند: جمع نقد + قرض + تسویه = مجموع
      for (const sale of sales) {
        eq(`نقد + قرض + تسویه = مجموع (فروش ${sale.total})`, saleCashPaid(sale) + saleCustomerCredit(sale) + saleSettledByAccount(sale), sale.total)
      }
      eq('تسویهٔ قرض‌دهنده ۱٬۸۰۰ است، نه نقد', saleSettledByAccount(settlement), 1800)
      eq('و نقدش صفر است (رسید قدیمی «نقد ۱٬۸۰۰» می‌نوشت)', saleCashPaid(settlement), 0)
      eq('فروش عادی تسویه ندارد', sales.filter((x) => !x.lenderAction).reduce((n, x) => n + saleSettledByAccount(x), 0), 0)

      const f = summarizeSales(sales)
      eq('تعداد فروش', f.count, 3)
      eq('مجموع فروش', f.total, 4500)
      eq('نقد گرفته‌شده: ۹۰۰ + ۵۰۰، نه کفش تسویه', f.cash, 1400)
      eq('قرض مشتری فقط ۱٬۳۰۰ احمد است', f.credit, 1300)
      eq('جوړه: ۱ + ۲ + ۲', f.pairs, 5)
      eq('قرض ثبت‌شدهٔ احمد با همین عدد برابر است', (await db.customers.get(customerId))!.balance, f.credit)
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'میز فروش — قواعد پرداخت و ثبت بدون صفحه',
    run: async () => {
      const variantId = await makeVariant({ purchasePrice: 500, retailPrice: 900 })
      await setOpeningStock(variantId, 5, 'اسپرتکس')
      const variants = await db.variants.toArray()
      const line = (qty: number) => ({ variantId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty, unitPrice: 900 })
      const base = { lines: [line(2)], variants, saleType: 'retail' as const, customerId: '' as number | '', subtotal: 1800, discountStr: '', paidStr: '', paidTouched: false }

      // خواندن پول: دست‌نخورده = پوره؛ صفر = قرض؛ بین این دو = نیمه‌نقد؛ خالیِ لمس‌شده = نیمه‌کاره
      const mode = (over: Partial<typeof base>) => readPayment({ ...base, ...over }).mode
      is('دست‌نخورده نقد است', mode({}), 'cash')
      is('صفر قرض است', mode({ paidTouched: true, paidStr: '0' }), 'credit')
      is('۵۰۰ از ۱٬۸۰۰ نیمه‌نقد است', mode({ paidTouched: true, paidStr: '500' }), 'mixed')
      is('بیشتر از مجموع هم نقد است (باقی پس داده می‌شود)', mode({ paidTouched: true, paidStr: '2000' }), 'cash')
      is('خالیِ لمس‌شده نیمه‌کاره است', mode({ paidTouched: true, paidStr: ' ' }), 'mixed')
      for (const m of ['cash', 'credit'] as const) is(`دکمهٔ «${m}» همان حالت را می‌خواند`, mode({ ...paymentFieldsFor(m) }), m)

      // تخفیف: نه منفی (قیمت را بالا می‌برد) و نه بیشتر از اجناس
      eq('تخفیف ۳۰۰', readPayment({ ...base, discountStr: '300' }).total, 1500)
      eq('تخفیف منفی قیمت را بالا نمی‌برد', readPayment({ ...base, discountStr: '-300' }).total, 1800)
      eq('تخفیف بیشتر از اجناس مجموع را صفر می‌کند', readPayment({ ...base, discountStr: '99999' }).total, 0)
      eq('مجموع پیش‌نویس همان عدد را می‌دهد', saleDraftTotal({ lines: [line(2)], discountStr: '300' }), 1500)

      // رد کردن: به ترتیبی که فروشنده باید درست کند
      is('سبد خالی', checkoutRefusal({ ...base, lines: [], subtotal: 0 })?.message, 'حداقل یک جنس انتخاب کنید')
      is('بیشتر از گدام', checkoutRefusal({ ...base, lines: [line(6)] })?.message?.slice(0, 11), 'موجودی بعضی')
      is('نیم‌جوړه', checkoutRefusal({ ...base, lines: [line(1.5)] })?.message?.slice(0, 11), 'موجودی بعضی')
      is('دو خط یک سایز روی هم از گدام بیشتر می‌شود', checkoutRefusal({ ...base, lines: [line(3), line(3)] })?.message?.slice(0, 11), 'موجودی بعضی')
      is('خالیِ لمس‌شده رد می‌شود', checkoutRefusal({ ...base, paidTouched: true, paidStr: '' })?.message?.slice(0, 12), 'مبلغ نقد دری')
      is('«نقد» به خانهٔ خالی کاری ندارد', checkoutRefusal({ ...base, paidTouched: true, paidStr: '', cashOnly: true }), null)
      const credit = checkoutRefusal({ ...base, paidTouched: true, paidStr: '0' })
      is('قرض بدون مشتری رد می‌شود و خانهٔ مشتری را می‌خواهد', credit?.needsCustomer, true)
      is('قرض با مشتری قبول است', checkoutRefusal({ ...base, paidTouched: true, paidStr: '0', customerId: 7 }), null)
      is('کرایه برای پرچون رد می‌شود', checkoutRefusal({ ...base, customerId: 7, shipping: { total: 100, customerShare: 100, received: 0 } as never })?.message?.slice(0, 8), 'کرایه به')

      // ساختن سند: پولِ اضافه نگه داشته نمی‌شود؛ وعده و صفحه فقط برای قرض
      const cash = buildSale({ ...base, paidTouched: true, paidStr: '2000' }, { promise: '2026-10-10', bookPage: '12' })
      eq('پول اضافه: paid = مجموع', cash.paid, 1800)
      is('فروش نقد وعده ندارد', cash.promiseDate, undefined)
      is('فروش نقد صفحه ندارد', cash.bookPage, undefined)
      const part = buildSale({ ...base, customerId: 7, paidTouched: true, paidStr: '500', discountStr: '300' }, { customer: { id: 7, name: 'احمد' }, promise: '2026-10-10', bookPage: ' 12 ' })
      eq('نیمه‌نقد: مجموع بعد از تخفیف', part.total, 1500)
      eq('نیمه‌نقد: paid', part.paid, 500)
      eq('تخفیف در سند', part.discount ?? 0, 300)
      is('صفحه بی‌فاصله', part.bookPage, '12')
      is('وعده ثبت شد', typeof part.promiseDate, 'number')
      const viaButton = buildSale({ ...base, paidTouched: true, paidStr: '0', cashOnly: true }, { promise: '', bookPage: '' })
      eq('«نقد» همیشه پوره می‌گیرد', viaButton.paid, 1800)

      // و سندِ ساخته‌شده واقعاً ثبت می‌شود: گدام و صندوق درست، قرض احمد ۱٬۰۰۰
      const customerId = (await db.customers.add({ name: 'احمد', type: 'retail', balance: 0, createdAt: Date.now() })) as number
      const saleId = await addSale(buildSale({ ...base, customerId, paidTouched: true, paidStr: '500' }, { customer: { id: customerId, name: 'احمد' }, promise: '', bookPage: '' }))
      eq('گدام ۲ کم شد', await stockOf(variantId), 3)
      eq('قرض احمد', (await db.customers.get(customerId))!.balance, 1300)
      is('فروش ثبت شد', typeof saleId, 'number')
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'فروش — قرض بدون مشتری و دو خط از یک سایز',
    run: async () => {
      const variantId = await makeVariant({ purchasePrice: 500, retailPrice: 900 })
      await setOpeningStock(variantId, 5, 'اسپرتکس')
      const customerId = (await db.customers.add({ name: 'احمد', type: 'retail', balance: 0, createdAt: Date.now() })) as number
      const line = (qty: number) => ({ variantId, productName: 'اسپرتکس', size: '42', color: 'سیاه', qty, unitPrice: 900 })

      // پیش از این، قرضِ بی‌نام بی‌صدا در هیچ حسابی نمی‌نشست و گم می‌شد
      await throws('قرض بدون مشتری رد می‌شود', () => addSale({ date: Date.now(), saleType: 'retail', lines: [line(1)], total: 900, paid: 0 }))
      eq('رد شدن گدام را تغییر نداد', await stockOf(variantId), 5)
      eq('رد شدن فروشی نساخت', await db.sales.count(), 0)

      // دو خط از یک سایز روی هم حساب می‌شود: ۳ + ۳ از ۵ جوړه
      await throws('دو خط ۳ + ۳ از موجودی ۵ رد می‌شود', () => addSale({ date: Date.now(), saleType: 'retail', lines: [line(3), line(3)], total: 5400, paid: 5400 }))
      eq('گدام هنوز ۵', await stockOf(variantId), 5)
      eq('صندوق هنوز صفر', await cashBalance(), 0)

      // ۲ + ۳ = ۵ درست است و گدام را صفر می‌کند؛ حذفش همه را برمی‌گرداند
      const id = await addSale({ date: Date.now(), customerId, customerName: 'احمد', saleType: 'retail', lines: [line(2), line(3)], total: 4500, paid: 1000 })
      eq('گدام صفر شد', await stockOf(variantId), 0)
      eq('قرض احمد ۳٬۵۰۰', (await db.customers.get(customerId))!.balance, 3500)
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
      await deleteSale(id)
      eq('حذف گدام را برگرداند', await stockOf(variantId), 5)
      eq('حذف قرض را برگرداند', (await db.customers.get(customerId))!.balance, 0)
      eq('حذف صندوق را برگرداند', await cashBalance(), 0)
      is('کنترل حساب‌ها بعد از حذف سالم', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'راپور — پرچون و عمده جدا، جمع‌شان برابر همه، مرجوعی بی‌نوع حدس زده نمی‌شود',
    run: async () => {
      const day = new Date(2026, 8, 20, 10).getTime()
      const line = (qty: number, unitPrice: number, unitCost: number) => ({ variantId: 1, productName: 'کوهستان', size: '42', color: 'سیاه', qty, unitPrice, unitCost })
      const sales = [
        { id: 1, date: day, saleType: 'retail', lines: [line(2, 900, 500)], discount: 100, total: 1700, paid: 1700 },
        { id: 2, date: day + 86400000, saleType: 'wholesale', lines: [line(3, 800, 500)], total: 2400, paid: 2400 },
        { id: 3, date: day + 2 * 86400000, saleType: 'retail', lines: [line(1, 1000, 600)], total: 1000, paid: 1000 }
      ] as Sale[]
      const rl = (unitPrice: number, unitCost: number) => ({ variantId: 1, productName: 'کوهستان', size: '42', color: 'سیاه', qty: 1, unitPrice, unitCost, restock: true })
      const returns = [
        // سند کهنه بدون نوع — نوعش از فروش اصلی (پرچون) پیدا می‌شود
        { date: day, kind: 'customer', partyName: 'احمد', refId: 1, lines: [rl(900, 500)], discount: 50, reason: 'سایز', settlement: 'cashRefund', amount: 850 },
        // نه نوع دارد نه فروش اصلی — نباید به هیچ‌کدام بسته شود
        { date: day, kind: 'customer', partyName: 'نامعلوم', lines: [rl(800, 500)], reason: 'خرابی', settlement: 'cashRefund', amount: 800 },
        { date: day, kind: 'customer', partyName: 'کریم', refId: 2, saleType: 'wholesale', lines: [rl(800, 500)], reason: 'سایز', settlement: 'reduceDebt', amount: 800 }
      ] as ReturnDoc[]
      const expenses = [{ date: day, categoryName: 'کرایهٔ دکان', amount: 300, type: 'business' }] as Expense[]
      const input = { sales, returns, expenses, variants: [], salesForLookup: [], readyTradeUuids: new Set<string>(), readyReceiptUuids: new Set<string>() }
      const all = kindFigures(input, 'all'), retail = kindFigures(input, 'retail'), wholesale = kindFigures(input, 'wholesale')

      // حساب دستی: اجناس ۱٬۸۰۰ + ۲٬۴۰۰ + ۱٬۰۰۰؛ خرید ۱٬۰۰۰ + ۱٬۵۰۰ + ۶۰۰؛ تخفیف ۱۰۰؛ مرجوعی‌ها ۳۵۰ + ۳۰۰ + ۳۰۰
      eq('همه: مفاد فروش', all.summary.salesProfit, 2000)
      eq('همه: مفاد از جنس', all.summary.grossProfit, 1050)
      eq('همه: مفاد خالص = مفاد نشان‌داده‌شده', all.profit, 750)
      eq('پرچون: مفاد از جنس (مرجوعیِ بی‌نوع از فروش ۱ پیدا شد)', retail.profit, 750)
      eq('عمده: مفاد از جنس', wholesale.profit, 600)
      eq('پرچون مصارف ندارد — تقسیم مصارف حدس است', retail.summary.businessExpenses, 0)
      for (const key of ['goodsValue', 'goodsCost', 'discounts', 'salesProfit'] as const) {
        eq(`پرچون + عمده = همه: ${key}`, retail.summary[key] + wholesale.summary[key], all.summary[key])
      }
      eq('جوړه: پرچون + عمده = همه', retail.pairs + wholesale.pairs, all.pairs)
      eq('مرجوعی بی‌نوع شمرده شد', retail.unknownReturns.count, 1)
      eq('تفاوت دو نوع با همه دقیقاً همان مرجوعی بی‌نوع است', retail.summary.grossProfit + wholesale.summary.grossProfit - all.summary.grossProfit, retail.unknownReturns.profit)

      // پله‌ها: هر پله از جایی شروع می‌شود که قبلی تمام شد؛ پلهٔ آخر همان مفاد بالای صفحه است
      for (const [name, f, kind] of [['همه', all, 'all'], ['پرچون', retail, 'retail'], ['عمده', wholesale, 'wholesale']] as const) {
        const steps = waterfall(f, kind)
        const cuts = steps.filter((st) => st.kind === 'cut')
        for (let i = 1; i < cuts.length; i++) eq(`${name}: پلهٔ ${cuts[i].label} از آخر پلهٔ قبل شروع می‌شود`, cuts[i].from, cuts[i - 1].to)
        eq(`${name}: پلهٔ آخر = مفاد`, steps[steps.length - 1].to, f.profit)
        eq(`${name}: پلهٔ آخر = پایان آخرین کم‌شدن`, steps[steps.length - 1].to, cuts[cuts.length - 1].to)
      }
      is('همه ۸ پله دارد (با مصارف)', waterfall(all, 'all').length, 8)
      is('یک نوع جدا پلهٔ مصارف ندارد', waterfall(retail, 'retail').some((st) => st.key === 'expenses'), false)
      eq('از هر ۱۰۰: ۷۵۰ از ۵٬۱۰۰', per100(750, 5100) ?? -1, 15)
      is('بدون فروش عدد ساخته نمی‌شود', per100(100, 0), undefined)

      // ستون‌ها: یک ستون برای هر روز دوره، جمع ستون‌ها = جمع فروش، پرچون و عمده جدا
      const buckets = salesBuckets(sales, day - 3600000, day + 9 * 86400000, (t) => String(new Date(t).getDate()), () => '', (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() })
      eq('ده روز = ده ستون', buckets.length, 10)
      eq('جمع ستون‌های پرچون', buckets.reduce((n, b) => n + b.retail, 0), 2700)
      eq('جمع ستون‌های عمده', buckets.reduce((n, b) => n + b.wholesale, 0), 2400)
    }
  },
  {
    name: 'مصارف رسیدن — دو صراف روی یک خرید و کاهشِ بیش از آنچه نقد رفته',
    run: async () => {
      const supId = await newSupplier()
      const vId = await makeVariant()
      const newSarraf = async (name: string) => ({ id: (await db.suppliers.add({ name, balance: 0, kind: 'sarraf' } as never)) as number, name })
      const X = await newSarraf('حاجی صراف'), Y = await newSarraf('کریم صراف')
      await seedCash(6000)
      const p1 = await addPurchase(buy(supId, vId, 10, 500, { paid: 5000 }))

      // ۱) هر خرید یک صرافِ ثبت‌شده دارد؛ صرافِ دوم رد می‌شود، نه اینکه طلبِ اولی گم یا جابه‌جا شود
      await addLandingCost([p1], 100, 'sarraf', X)
      await throws('صرافِ دوم روی همان خرید رد می‌شود', () => addLandingCost([p1], 50, 'sarraf', Y))
      await throws('اصلاح با صرافِ دیگر رد می‌شود', () => correctLandingTotal(p1, { newTotal: 150, bucket: 'sarraf', sarraf: Y, reason: 'اشتباه بود' }))
      eq('طلب صرافِ اول همان ۱۰۰', (await db.suppliers.get(X.id))!.balance, 100)
      eq('صرافِ دوم چیزی ندارد', (await db.suppliers.get(Y.id))!.balance, 0)
      // با همان صراف درست است
      await correctLandingTotal(p1, { newTotal: 150, bucket: 'sarraf', sarraf: X, reason: 'کمیشن بیشتر شد' })
      eq('طلب صراف ۱۵۰', (await db.suppliers.get(X.id))!.balance, 150)
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)

      // ۲) کم کردن مصارفی که صراف داده به «بعداً» نباید پولِ ساختگی به صندوق بیاورد
      const before = await cashBalance()
      await throws('کاهش بیش از پولِ نقد رفته به صندوق رد می‌شود', () => correctLandingTotal(p1, { newTotal: 50, bucket: 'later', reason: 'کمتر شد' }))
      eq('صندوق تغییری نکرد', await cashBalance(), before)
      eq('مصارف تغییری نکرد', (await db.purchases.get(p1))!.landingCost, 150)
      // راه درست: از بخش صراف کم شود
      await correctLandingTotal(p1, { newTotal: 50, bucket: 'sarraf', sarraf: X, reason: 'کمتر شد' })
      eq('طلب صراف ۵۰', (await db.suppliers.get(X.id))!.balance, 50)
      is('کنترل حساب‌ها هنوز سالم', (await runIntegrityCheck()).mismatches.length, 0)
    }
  },
  {
    name: 'بستن سال — بدون ثبت پرداخت، سهمِ نقد یا خروج رد می‌شود؛ با پرداخت، سال نو با مفاد صفر شروع می‌شود',
    run: async () => {
      const cId = await newCustomer()
      const supId = await newSupplier()
      const vId = await makeVariant()
      await seedCash(100000)
      await addPurchase(buy(supId, vId, 100, 500, { paid: 50000 }))
      await addPartner({ name: 'شریک', capital: 20000, share: 40 })
      await startYear('مالک')
      await addSale(sell(vId, 10, 900, { customerId: cId, customerName: 'مشتری' })) // مفاد ۴٬۰۰۰
      const profit = (await netWorth()).assets - (await totalCapital())
      eq('مفاد سال', profit, 4000)
      const partners = await listPartners()
      const owner = partners.find((p) => p.name === 'مالک')!
      const mate = partners.find((p) => p.name === 'شریک')!
      const capBefore = await totalCapital()
      const startBefore = (await db.settings.get('partnershipStart'))?.value

      // بدون ثبت پرداخت، سهمی که «گرفته می‌شود» هیچ‌جا نمی‌نشست و سال بعد دوباره مفاد نشان می‌داد
      await throws('گرفتن سهم بدون ثبت پرداخت رد می‌شود', () => settleYear({ choices: { [owner.id!]: 'take', [mate.id!]: 'take' }, payCash: false, yearProfit: profit, withdrawnBy: () => 0 }))
      await throws('خروج بدون ثبت پرداخت رد می‌شود', () => settleYear({ choices: { [owner.id!]: 'reinvest', [mate.id!]: 'exit' }, payCash: false, yearProfit: profit, withdrawnBy: () => 0 }))
      eq('سرمایه‌ها دست نخورد', await totalCapital(), capBefore)
      is('سال باز ماند', (await db.settings.get('partnershipStart'))?.value, startBefore)
      is('شریک نماند حذف شود', (await listPartners()).length, 2)

      // با ثبت پرداخت: مالک ۶۰٪ = ۲٬۴۰۰ و شریک ۴۰٪ = ۱٬۶۰۰ از صندوق می‌رود؛ سال نو با مفاد صفر
      const cashBefore = await cashBalance()
      await settleYear({ choices: { [owner.id!]: 'take', [mate.id!]: 'take' }, payCash: true, yearProfit: profit, withdrawnBy: () => 0 })
      eq('صندوق ۴٬۰۰۰ کم شد', cashBefore - (await cashBalance()), 4000)
      eq('سرمایه‌ها همان ماند', await totalCapital(), capBefore)
      eq('روز اول سال نو: مفاد دقیقاً صفر', (await netWorth()).assets - (await totalCapital()), 0)
    }
  },
  {
    name: 'مرجوعی — نقد فقط تا اندازهٔ پولی که واقعاً آمده؛ باقی از قرض کم می‌شود',
    run: async () => {
      const vId = await makeVariant({ purchasePrice: 500 })
      await setOpeningStock(vId, 20)
      await seedCash(5000)
      const cId = await newCustomer('احمد')
      // ۲ جوړه ۱٬۰۰۰: مشتری ۳۰۰ نقد داد و ۱٬۷۰۰ قرضدار شد
      const saleId = await addSale(sell(vId, 2, 1000, { customerId: cId, customerName: 'احمد', saleType: 'retail', total: 2000, paid: 300 }))
      const sale = (await db.sales.get(saleId))!
      const back = (qty: number, amount: number, settlement: 'cashRefund' | 'reduceDebt') => addCustomerReturn({ date: Date.now(), kind: 'customer', partyId: cId, partyName: 'احمد', refId: saleId, saleType: 'retail', lines: [{ ...sale.lines[0], qty, restock: true }], reason: 'سایز', settlement, amount })
      const debt = async () => (await db.customers.get(cId))!.balance
      const cash0 = await cashBalance()
      eq('قرض احمد ۱٬۷۰۰', await debt(), 1700)

      // یک جوړه ۱٬۰۰۰ برگشت: ۱٬۰۰۰ نقد پس دادن یعنی ۷۰۰ که هیچ‌وقت نیامده از صندوق می‌رود
      await throws('نقد بیشتر از ۳۰۰ نقدِ رسیده رد می‌شود', () => back(1, 1000, 'cashRefund'))
      eq('رد شدن صندوق را تغییر نداد', await cashBalance(), cash0)
      eq('و قرض را', await debt(), 1700)
      // راه درست: از قرض کم شود
      await back(1, 1000, 'reduceDebt')
      eq('قرض ۷۰۰ شد', await debt(), 700)
      eq('صندوق دست نخورد', await cashBalance(), cash0)
      // جوړهٔ دوم: ۳۰۰ نقد رسیده و هنوز پس داده نشده — همان مقدار مجاز است، نه بیشتر
      await throws('باز هم بیشتر از ۳۰۰ رد می‌شود', () => back(1, 1000, 'cashRefund'))
      await back(1, 300, 'cashRefund').catch(() => undefined)
      is('کنترل حساب‌ها سالم', (await runIntegrityCheck()).mismatches.length, 0)
      is('صندوق هیچ‌وقت بیشتر از پولِ آمده بیرون نرفت', cash0 - (await cashBalance()) <= 300, true)
    }
  }
]

// ── اجرا ────────────────────────────────────────────────────────
export async function runAll(): Promise<{ pass: number; fail: number; report: string }> {
  const out: string[] = []
  let pass = 0
  let fail = 0

  // هر سناریو با نام کاربر اجرا می‌شود تا مهر «چه کسی ثبت کرد» در همهٔ راه‌ها آزموده شود
  accessFlags.actor = 'آزمایش'
  for (const s of SCENARIOS) {
    current = []
    await fresh()
    try {
      await s.run()
    } catch (e) {
      current.push({ name: 'اجرای سناریو', ok: false, got: e instanceof Error ? e.message : String(e), want: 'بدون خطا' })
    }
    const bad = current.filter((c) => !c.ok)
    pass += current.length - bad.length
    fail += bad.length
    out.push(`${bad.length === 0 ? '✅' : '❌'} ${s.name}`)
    for (const c of current) {
      if (!c.ok) out.push(`      ❌ ${c.name}: شد «${String(c.got)}» — باید «${String(c.want)}» می‌بود`)
    }
  }

  out.push('')
  out.push(fail === 0 ? `✅ همه درست — ${pass} بررسی در ${SCENARIOS.length} سناریو` : `❌ ${fail} بررسی ناکام از ${pass + fail}`)
  return { pass, fail, report: out.join('\n') }
}
