import SaleLineTotal from './SaleLineTotal'
import CreditReview from '../customers/CreditReview'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import CustomerModal from '../customers/CustomerModal'
import PromiseDateField, { usePromiseDate } from '../customers/PromiseDateField'
import { matchesPhone } from '../../lib/customerContact'
import { db, type Customer, type Sale, type SaleLine, type Variant, type Product } from '../../db'
import { addSale, addSaleWithShipping, payExpenseWithGoods, type SaleShippingInput } from '../../lib/ops'
import { ShippingEditor } from './SaleShipping'
import { fmtNum, fmtMoney, parseNum } from '../../lib/format'
import { lossPerPair } from '../../lib/profit'
import { flyToCart, saleCheck } from '../../lib/motion'
import { keypadPress, quickCashOptions } from '../../lib/quickCash'
import { buildSale, checkoutRefusal, expenseCheckoutRefusal, paymentFieldsFor, readPayment, saleSubtotal, stockProblem, type PaymentMode } from '../../lib/checkout'
import { MoneyKeypad } from '../../components/MoneyKeypad'
import { RollingNumber } from '../../components/RollingNumber'
import { useFlipList } from '../../lib/useFlipList'
import { recordSaleTiming } from '../../lib/saleSpeed'
import { saveSaleDraft, deleteSaleDraft, readWorkingSale, writeWorkingSale, clearWorkingSale, type SaleDraft } from '../../lib/saleDrafts'
import { Modal, Field, inputCls, PrimaryBtn, Skeleton } from '../../components/ui'
import { Icon } from '../../components/Icon'
import StockSelectionSummary from './StockSelectionSummary'
import BulkSalePrice from './BulkSalePrice'
import PhotoSearch from './PhotoSearch'
import { bestMatches } from '../../lib/search'
import { checkoutQuantities, commitStockCheckout, linkedCheckoutShop, takesLastStock } from '../../lib/checkoutStock'

type ModelEntry = { p: Product; vs: Variant[]; sold: number; stock: number }

function EmbeddedSale({ children }: { children: ReactNode; title: string; onClose: () => void }) {
  return <div className="sale-embedded">{children}</div>
}

export function NewSaleModal({
  onClose,
  onSaved,
  onHeld,
  onPendingChange,
  onStageChange,
  draft: suppliedDraft,
  embedded = false,
  isStaff = false
}: {
  onClose: () => void
  onSaved?: (sale: Sale) => void
  onHeld?: (draft: SaleDraft) => void
  onPendingChange?: (pending: boolean) => void
  onStageChange?: (stage: 'selection' | 'payment') => void
  draft?: SaleDraft
  embedded?: boolean
  /** کارگر قیمت خرید را نمی‌بیند؛ فقط هشدار فروش زیر قیمت را. */
  isStaff?: boolean
}) {
  const [draft] = useState(() => suppliedDraft ?? (embedded ? readWorkingSale() ?? undefined : undefined))
  const pendingRef = useRef(false)
  const completedRef = useRef(false)
  const [pending, setPending] = useState(false)
  const [stage, setStage] = useState<'selection' | 'payment'>('selection')
  const stageHeading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { onStageChange?.(stage) }, [stage, onStageChange])
  function changeStage(next: 'selection' | 'payment') {
    if (pendingRef.current) return
    setStage(next)
    setError('')
    requestAnimationFrame(() => { stageHeading.current?.focus(); stageHeading.current?.scrollIntoView({ block: 'start' }) })
  }
  useEffect(() => { onPendingChange?.(pending) }, [pending, onPendingChange])
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (pendingRef.current && !completedRef.current) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])
  const [draftStatus, setDraftStatus] = useState(draft ? 'پیش‌نویس بازیابی شد' : 'آماده برای فروش جدید')
  const Shell = embedded ? EmbeddedSale : Modal
  const [saleType, setSaleType] = useState<'retail' | 'wholesale'>(draft?.saleType ?? 'retail')
  const [shipping, setShipping] = useState<SaleShippingInput | undefined>(draft?.shipping)
  const [showShipping, setShowShipping] = useState(false)
  const [customerId, setCustomerId] = useState<number | ''>(draft?.customerId ?? '')
  const [custSearch, setCustSearch] = useState('')
  const [showCust, setShowCust] = useState(false)
  const [lines, setLines] = useState<SaleLine[]>(draft?.lines ?? [])
  const [paidStr, setPaidStr] = useState(draft?.paidStr ?? '')
  const [paidTouched, setPaidTouched] = useState(draft?.paidTouched ?? false)
  const [discountStr, setDiscountStr] = useState(draft?.discountStr ?? '')
  const [showDiscount, setShowDiscount] = useState(Boolean(draft?.discountStr))
  const paymentDate = usePromiseDate(draft?.promise ?? '')
  const promise = paymentDate.value
  const [keypadOpen, setKeypadOpen] = useState(false)
  /** «مصرف دکان»: کفش بابت مزد کار — نه پول به صندوق، نه قرض مشتری */
  const [expenseMode, setExpenseMode] = useState(false)
  const [expenseCategory, setExpenseCategory] = useState('')
  const [expensePerson, setExpensePerson] = useState('')
  const [expenseNote, setExpenseNote] = useState('')
  // true while the amount field still shows a suggestion: the first key replaces it
  const freshPaid = useRef(true)
  const cartRef = useRef<HTMLDivElement>(null)
  useFlipList(cartRef)
  // «سرعت فروش»: from the first pair in the cart to «ثبت فروش», and the taps in between
  const startedAt = useRef<number | null>(null)
  const taps = useRef(0)
  // صفحهٔ دفتر فزیکی — با انتخاب مشتری، صفحهٔ فعلی خودش پیشنهاد می‌شود
  const [bookPage, setBookPage] = useState(draft?.bookPage ?? '')
  const [newCustomer, setNewCustomer] = useState(false)
  const [search, setSearch] = useState('')
  const searchInput = useRef<HTMLInputElement>(null)
  const [showList, setShowList] = useState<boolean | null>(null)
  // بوتی که با عکس پیدا و لمس شد و بیش از یک سایز موجود دارد — کارتش باز می‌ماند تا سایز انتخاب شود
  const [photoPick, setPhotoPick] = useState<number | null>(null)
  const [error, setError] = useState('')
  const errorRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ block: 'center' }) }, [error])
  const [pickerFor, setPickerFor] = useState<number | null>(null)
  // در عمده اول می‌پرسد: کارتن کامل یا نیم کارتن (خانه‌پری سایزها تا نصف کارتن)
  const [pickerMode, setPickerMode] = useState<'choice' | 'single' | 'half'>('single')
  const [halfQtys, setHalfQtys] = useState<Record<number, number>>({})
  // چند کارتن یک‌جا — مثل فاکتور عمدهٔ کاغذی (۳ کارتن ECCO…)
  const [cartonCounts, setCartonCounts] = useState<Record<number, number>>({})
  const cartonCountOf = (id: number) => Math.max(1, Math.floor(cartonCounts[id] ?? 1))
  const setCartonCount = (id: number, n: number) => setCartonCounts((c) => ({ ...c, [id]: Math.max(1, n) }))

  const customers = useLiveQuery(() => db.customers.orderBy('name').filter((c) => !c.deleted).toArray(), [])
  const products = useLiveQuery(() => db.products.filter((p) => !p.deleted).toArray(), [])
  const variants = useLiveQuery(() => db.variants.filter((v) => !v.deleted).toArray(), [])
  const expenseCategories = useLiveQuery(() => db.expenseCategories.filter((c) => !c.deleted).toArray(), [])
  const expenseCreditors = useLiveQuery(() => db.suppliers.filter((x) => !x.deleted && x.kind === 'expenseCreditor').toArray(), [])
  const reserved = checkoutQuantities(lines)
  const linkedShop = useLiveQuery(linkedCheckoutShop, [])
  const needsStockCheck = linkedShop && variants && lines.length > 0 && takesLastStock(reserved, variants)
  const selectedQty = (id: number) => reserved.get(id) ?? 0
  const remainingQty = (v: Variant) => Math.max(0, v.stockQty - selectedQty(v.id!))
  const stockInvalid = stockProblem(lines, variants)
  // فروش‌های ۳۰ روز اخیر برای کاشی‌های «پرفروش‌ها»
  const recentSales = useLiveQuery(
    () => db.sales.where('date').aboveOrEqual(Date.now() - 30 * 86400000).filter((s) => !s.deleted).toArray(),
    []
  )

  const productMap = new Map<number, Product>()
  products?.forEach((p) => productMap.set(p.id!, p))

  // پرفروش‌ترین مدل‌های ۳۰ روز اخیر — هر مدل یک کاشی؛ سایز/رنگ بعد از ضربه انتخاب می‌شود
  const soldCount = new Map<number, number>()
  recentSales?.forEach((s) => s.lines.forEach((l) => soldCount.set(l.variantId, (soldCount.get(l.variantId) ?? 0) + l.qty)))
  const byProd = new Map<number, ModelEntry>()
  variants?.forEach((v) => {
    const p = productMap.get(v.productId)
    if (!p) return
    const e = byProd.get(p.id!) ?? { p, vs: [], sold: 0, stock: 0 }
    e.vs.push(v)
    e.sold += soldCount.get(v.id!) ?? 0
    e.stock += v.stockQty
    byProd.set(p.id!, e)
  })
  const quickProducts = [...byProd.values()]
    .filter((e) => e.stock > 0)
    .sort((a, b) => (b.sold !== a.sold ? b.sold - a.sold : b.stock - a.stock))
    .slice(0, 24)

  // A short shelf is useful for repeat taps. A long catalogue must never push the cart away.
  const compactShelf = quickProducts.length <= 2 && quickProducts.every(e => e.vs.length <= 4)
  const listOpen = showList ?? compactShelf
  const matches =
    search.trim() && variants && products
      ? bestMatches(variants, search, (v) => {
          const p = productMap.get(v.productId)
          return p ? `${p.name} ${p.brand ?? ''} ${v.size} ${v.color} ${v.sku ?? ''}` : null
        }, variants.length)
      : []
  const grouped = new Map<number, Variant[]>()
  for (const v of matches) {
    const group = grouped.get(v.productId)
    if (group) group.push(v)
    else if (grouped.size < 12) grouped.set(v.productId, [v])
  }

  // جنس‌های کارتن‌دارِ مطابق جستجو — برای فروش کارتنی
  const cartonProducts = [...grouped.keys()].map(id => productMap.get(id)!).filter(p => p.carton?.items.length)

  function choosePayment(mode: PaymentMode) {
    const fields = paymentFieldsFor(mode)
    setExpenseMode(false)
    setPaidTouched(fields.paidTouched)
    setPaidStr(fields.paidStr)
    if (mode !== 'cash') setShowCust(true)
  }

  function showCart(id?: number) {
    requestAnimationFrame(() => {
      const cart = cartRef.current
      if (!cart) return
      const row = id && cart.querySelector<HTMLElement>(`[data-flip-key="${id}"]`)
      const target = row || cart
      target.scrollIntoView({ block: 'start' })
      target.focus({ preventScroll: true })
    })
  }

  function finishSelection(id?: number) {
    const collapse = Boolean(search.trim()) || !compactShelf || photoPick !== null
    if (collapse) setShowList(false)
    if (collapse || pickerFor !== null) {
      showCart(id)
      // Closing a picker pops its history entry. Browsers may restore the
      // search scroll position after the cart has already received focus.
      if (pickerFor !== null) {
        const afterPicker = () => requestAnimationFrame(() => {
          const active = document.activeElement
          if (active instanceof HTMLElement && cartRef.current?.contains(active) && active.tabIndex === -1) {
            active.scrollIntoView({ block: 'start' })
          }
        })
        window.addEventListener('popstate', afterPicker, { once: true })
        window.setTimeout(() => window.removeEventListener('popstate', afterPicker), 1000)
      }
    }
    setSearch('')
    setPhotoPick(null)
    setPickerFor(null)
  }

  /** چند کارتن کامل از این جنس در گدام موجود است؟ */
  function cartonsInStock(p: Product): number {
    const vs = variants?.filter((v) => v.productId === p.id) ?? []
    const required = new Map<Variant, number>()
    for (const it of p.carton!.items) {
      const v = vs.find(x => x.size === it.size && x.color === it.color)
      if (!v || !Number.isInteger(it.qty) || it.qty <= 0) return 0
      required.set(v, (required.get(v) ?? 0) + it.qty)
    }
    return required.size ? Math.min(...[...required].map(([v, qty]) => Math.floor(remainingQty(v) / qty))) : 0
  }

  function addCartonSale(p: Product, count = 1) {
    if (!Number.isInteger(count) || count <= 0 || count > cartonsInStock(p)) return setError('برای این تعداد کارتن، موجودی باقی‌مانده کافی نیست')
    const vs = variants?.filter((v) => v.productId === p.id) ?? []
    setLines((ls) => {
      let out = [...ls]
      for (const it of p.carton!.items) {
        const v = vs.find((x) => x.size === it.size && x.color === it.color)
        if (!v) continue
        const q = it.qty * count
        const price = saleType === 'retail' ? v.retailPrice : v.wholesalePrice
        const i = out.findIndex((l) => l.variantId === v.id)
        if (i >= 0) out = out.map((l, j) => (j === i ? { ...l, qty: l.qty + q } : l))
        else out.push({ variantId: v.id!, productName: p.name, size: v.size, color: v.color, qty: q, unitPrice: price })
      }
      return out
    })
    finishSelection()
    // قیمت کارتنی: تفاوت با مجموع فی‌جوړه به شکل تخفیف ثبت می‌شود تا مجموع دقیقاً قیمت کارتن شود
    if (saleType === 'wholesale' && p.carton?.price) {
      const vs2 = variants?.filter((v) => v.productId === p.id) ?? []
      const pairSum = p.carton.items.reduce((s, it) => {
        const v = vs2.find((x) => x.size === it.size && x.color === it.color)
        return s + it.qty * (v?.wholesalePrice ?? 0)
      }, 0)
      const diff = (pairSum - p.carton.price) * count
      if (diff > 0) setDiscountStr((prev) => String(parseNum(prev) + diff))
    }
  }

  const selectedCustomer = customers?.find((c) => c.id === customerId)
  const query = custSearch.trim()
  const custMatches = query && customers
    ? customers.filter(c => c.name.includes(query) || c.fatherName?.includes(query) || matchesPhone(c.phone, query)).slice(0, 8)
    : []

  function selectCustomer(c: Customer, terms?: { bookPage: string; promise: string }) {
    setCustomerId(c.id!)
    setCustSearch('')
    setBookPage(terms?.bookPage ?? c.bookPage?.trim() ?? '')
    if (terms) paymentDate.reset(terms.promise)
    setError('')
  }

  const lineCost = (l: SaleLine) => variants?.find((v) => v.id === l.variantId)?.purchasePrice ?? 0
  /** Loss per pair when the price is under cost; 0 when cost is unknown. */
  const lineLoss = (l: SaleLine) => (lineCost(l) > 0 ? lossPerPair(l.unitPrice, lineCost(l)) : 0)
  /** پرچون/عمده: قیمت هر جوړه از قیمت همان نوع دوباره خوانده می‌شود */
  const chooseSaleType = (t: 'retail' | 'wholesale') => {
    setSaleType(t)
    setLines((ls) =>
      ls.map((l) => {
        const v = variants?.find((v) => v.id === l.variantId)
        return v ? { ...l, unitPrice: t === 'retail' ? v.retailPrice : v.wholesalePrice } : l
      })
    )
  }
  const saleTypeToggle = () => (
    <div className="segmented mb-4" role="group" aria-label="نوع فروش">
      {(['retail', 'wholesale'] as const).map((t) => (
        <button key={t} type="button" aria-pressed={saleType === t} onClick={() => chooseSaleType(t)} className="font-bold">
          {t === 'retail' ? 'پرچون' : 'عمده'}
        </button>
      ))}
    </div>
  )
  const setLinePrice = (i: number, text: string) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, unitPrice: parseNum(text) } : x)))
  /** هشدار فروش زیر قیمت خرید — کارگر قیمت خرید را نمی‌بیند، فقط هشدار را */
  const lossWarning = (l: SaleLine) => {
    const loss = lineLoss(l)
    if (!loss) return null
    return <p role="alert" className="sale-loss-warning">
      {isStaff ? 'این قیمت از قیمت خرید کمتر است — پیش از فروش با مالک مشوره کنید.' : `زیر قیمت خرید (${fmtMoney(lineCost(l))}) — زیان ${fmtMoney(loss * l.qty)}`}
    </p>
  }
  useEffect(() => {
    if (lines.length && startedAt.current === null) { startedAt.current = Date.now(); taps.current = 1 }
    if (!lines.length) startedAt.current = null
  }, [lines.length])
  const pairCount = lines.reduce((sum, line) => sum + line.qty, 0)
  const subtotal = saleSubtotal(lines)
  const { discount, total, paid, remainder, mode: paymentMode } = readPayment({ subtotal, discountStr, paidStr, paidTouched })

  useEffect(() => {
    if (!embedded || completedRef.current) return
    try {
      writeWorkingSale({ saleType, customerId: customerId || undefined, lines, paidStr, paidTouched, discountStr, promise, bookPage, shipping }, draft)
      setDraftStatus(lines.length ? 'پیش‌نویس در همین نشست محفوظ است' : 'آماده برای فروش جدید')
    } catch {
      setDraftStatus('پیش‌نویس محفوظ نشد؛ پیش از خروج ثبت یا معطل کنید')
    }
  }, [embedded, saleType, customerId, lines, paidStr, paidTouched, discountStr, promise, bookPage, shipping, draft])

  function discard() {
    if (pendingRef.current || !confirm('این سبد پاک شود؟ فروش ثبت نشده از گدام یا صندوق کم نمی‌شود.')) return
    try {
      if (draft && draft.id !== 'working') deleteSaleDraft(draft.id)
      clearWorkingSale()
      completedRef.current = true
      onClose()
    } catch {
      setError('پیش‌نویس پاک نشد؛ دوباره کوشش کنید')
    }
  }

  function addLine(v: Variant, n = 1) {
    if (n > remainingQty(v)) return setError('تمام موجودی این جنس انتخاب شده است')
    const p = productMap.get(v.productId)!
    const price = saleType === 'retail' ? v.retailPrice : v.wholesalePrice
    setLines((ls) => {
      const i = ls.findIndex((l) => l.variantId === v.id)
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, qty: l.qty + n } : l))
      return [...ls, { variantId: v.id!, productName: p.name, size: v.size, color: v.color, qty: n, unitPrice: price }]
    })
    finishSelection(v.id)
  }

  /** با لمس فروشنده: اگر فقط یک سایز موجود دارد همان به سبد می‌رود، وگرنه کارت سایزهایش باز می‌شود */
  function pickPhotoMatch(e: ModelEntry, el: HTMLElement) {
    const open = e.vs.filter((v) => remainingQty(v) > 0)
    if (open.length === 1) {
      flyToCart(el, open[0].size)
      addLine(open[0])
      setPhotoPick(null)
    } else setPhotoPick(e.p.id!)
  }

  function hold() {
    if (pendingRef.current) return
    if (!lines.length) return setError('برای معطل‌کردن، حداقل یک جنس انتخاب کنید')
    try {
      const held = saveSaleDraft(
        {
          saleType,
          customerId: customerId || undefined,
          lines,
          paidStr,
          paidTouched,
          discountStr,
          promise,
          bookPage,
          shipping
        },
        draft?.id === 'working' ? undefined : draft
      )
      completedRef.current = true
      try { clearWorkingSale() } catch { /* Explicit held copy is already durable. */ }
      onHeld?.(held)
      onClose()
    } catch {
      setError('پیش‌نویس در این دستگاه ذخیره نشد؛ فضای مرورگر را بررسی کنید')
    }
  }

  async function save(cashOnly = false) {
    if (pendingRef.current) return
    if (!cashOnly && remainder > 0 && paymentDate.invalid) return setError('روز وعدهٔ پرداخت را دوباره انتخاب کنید.')
    const form = { lines, variants, saleType, customerId, shipping, subtotal, discountStr, paidStr, paidTouched, cashOnly }
    const refusal = checkoutRefusal(form)
    if (refusal) {
      if (refusal.needsCustomer) setShowCust(true)
      return setError(refusal.message)
    }
    const customer = customers?.find((c) => c.id === customerId)
    const sale: Sale = buildSale(form, { customer, promise, bookPage })
    pendingRef.current = true
    setPending(true)
    setError('')
    try {
      const id = await commitStockCheckout(lines, variants, () =>
        shipping ? addSaleWithShipping(sale, shipping) : addSale(sale))
      sale.id = id
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      pendingRef.current = false
      setPending(false)
      return
    }
    // The transaction has committed. Ancillary preference/storage errors must
    // never present the sale as failed or offer a retry that duplicates it.
    completedRef.current = true
    saleCheck()
    if (startedAt.current !== null) void recordSaleTiming({ at: Date.now(), ms: Date.now() - startedAt.current, taps: taps.current, pairs: pairCount })
    const warnings: string[] = []
    try {
      clearWorkingSale()
    } catch { warnings.push('پیش‌نویس پاک نشد؛ آن را دوباره ثبت نکنید.') }
    if (draft && draft.id !== 'working') {
      try { deleteSaleDraft(draft.id) }
      catch { warnings.push('فروش معطل پاک نشد؛ آن را دوباره ثبت نکنید.') }
    }
    if (sale.bookPage && customer?.id && customer.bookPage?.trim() !== sale.bookPage) {
      try { await db.customers.update(customer.id, { bookPage: sale.bookPage }) }
      catch { warnings.push('صفحهٔ پیش‌فرض مشتری تغییر نکرد؛ صفحه در خود فروش محفوظ است.') }
    }
    if (warnings.length) alert(`فروش ثبت شد. ${warnings.join(' ')}`)
    if (onSaved) onSaved(sale)
    else onClose()
  }

  /** کفش بابت مزد کار: یک مصرف دکان و پرداخت همان با کفش — ops.payExpenseWithGoods */
  async function saveExpense() {
    if (pendingRef.current) return
    const refusal = expenseCheckoutRefusal({ lines, variants, discount, shipping, categoryName: expenseCategory, personName: expensePerson })
    if (refusal) return setError(refusal.message)
    const category = expenseCategories?.find((c) => c.name.trim() === expenseCategory.trim())
    const person = expenseCreditors?.find((x) => x.name.trim() === expensePerson.trim())
    pendingRef.current = true
    setPending(true)
    setError('')
    let saleId: number
    try {
      ;({ saleId } = await commitStockCheckout(lines, variants, () => payExpenseWithGoods({
        lines,
        categoryId: category?.id,
        categoryName: expenseCategory,
        personId: person?.id,
        personName: expensePerson,
        note: expenseNote
      })))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      pendingRef.current = false
      setPending(false)
      return
    }
    completedRef.current = true
    saleCheck()
    const warnings: string[] = []
    try { clearWorkingSale() } catch { warnings.push('پیش‌نویس پاک نشد؛ آن را دوباره ثبت نکنید.') }
    if (draft && draft.id !== 'working') {
      try { deleteSaleDraft(draft.id) }
      catch { warnings.push('فروش معطل پاک نشد؛ آن را دوباره ثبت نکنید.') }
    }
    if (warnings.length) alert(`مصرف ثبت شد. ${warnings.join(' ')}`)
    const sale = await db.sales.get(saleId).catch(() => undefined)
    if (onSaved && sale) onSaved(sale)
    else onClose()
  }

  /** کارت یک مدل با کاشی‌های سایز — هم در «اجناس موجود» و هم برای بوتی که با عکس پیدا شد */
  const modelCard = (e: ModelEntry) => {
    const vs = [...e.vs].sort((x, y) => x.color.localeCompare(y.color) || parseNum(x.size) - parseNum(y.size))
    const single = vs[0]
    if (vs.length === 1 && !single.size && !single.color) {
      return <button key={single.id} type="button" className="sale-product-card sale-simple-row"
        disabled={!remainingQty(single)} onClick={() => addLine(single)}>
        <span><b>{e.p.name}</b><small>{fmtNum(remainingQty(single))} جوره</small></span>
        <b>{fmtMoney(saleType === 'retail' ? single.retailPrice : single.wholesalePrice)}</b>
      </button>
    }
    const byColor = new Map<string, Variant[]>()
    for (const v of vs) byColor.set(v.color, [...(byColor.get(v.color) ?? []), v])
    const inStock = vs.filter((v) => v.stockQty > 0)
    const priceOf = (v: Variant) => (saleType === 'retail' ? v.retailPrice : v.wholesalePrice)
    const minPrice = Math.min(...(inStock.length ? inStock : vs).map(priceOf))
    const inCart = vs.reduce((n, v) => n + selectedQty(v.id!), 0)
    const hasCartons = saleType === 'wholesale' && (e.p.carton?.items.length ?? 0) > 0
    return (
      <section key={e.p.id} className="sale-product-card sale-model-card" data-in-cart={inCart > 0} aria-label={e.p.name}>
        <div className="sale-model-head">
          <div className="min-w-0">
            <p className="sale-product-name">{e.p.name}</p>
            <p className="sale-model-meta">{fmtNum(e.stock)} جوړه{inCart > 0 ? ` · ${fmtNum(inCart)} در سبد` : ''}</p>
          </div>
          <div className="sale-model-side">
            <p className="sale-product-price">{fmtMoney(minPrice)}</p>
            {hasCartons && <button type="button" className="sale-model-carton" onClick={() => { setPickerFor(e.p.id!); setPickerMode('choice'); setHalfQtys({}) }}>کارتن</button>}
          </div>
        </div>
        {[...byColor].map(([color, list]) => {
          const prices = new Set(list.map(priceOf))
          return (
            <div key={color} className="sale-model-color" role="group" aria-label={`رنگ ${color || 'بی‌رنگ'}`}>
              <p className="sale-model-color-name">{color || 'بی‌رنگ'}{prices.size === 1 && list.length > 0 && priceOf(list[0]) !== minPrice ? <span>{fmtMoney(priceOf(list[0]))}</span> : null}</p>
              <div className="sale-size-row">
                {list.map((v) => {
                  const left = remainingQty(v)
                  const mine = selectedQty(v.id!)
                  return (
                    <button
                      key={v.id}
                      type="button"
                      disabled={left <= 0}
                      data-low={left > 0 && left <= 2}
                      data-in-cart={mine > 0}
                      aria-label={`${e.p.name} ${v.size} ${v.color} — ${left > 0 ? `${fmtNum(left)} جوړه باقی` : 'ختم شده'} — ${fmtMoney(priceOf(v))}${mine ? ` — ${fmtNum(mine)} در سبد` : ''}`}
                      onClick={(ev) => { flyToCart(ev.currentTarget, v.size); addLine(v) }}
                      className="size-tile sale-size-tile"
                    >
                      {mine > 0 && <span className="size-tile-in-cart">{fmtNum(mine)}</span>}
                      <b className="size-tile-size">{v.size}</b>
                      <span className="size-tile-stock">{left > 0 ? fmtNum(left) : 'ختم'}</span>
                      {prices.size > 1 && <span className="size-tile-price">{fmtNum(priceOf(v))}</span>}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </section>
    )
  }

  return (
    <Shell title="فروش جدید" onClose={() => { if (!pendingRef.current) onClose() }}>
      <div onPointerDownCapture={() => { if (startedAt.current !== null) taps.current++ }}>
      {error && <p ref={errorRef} role="alert" className="mb-3 rounded-xl bg-red-50 p-2.5 text-sm font-bold text-red-700">{error}</p>}
      <div className="sale-draft-status mb-3 flex items-center justify-between gap-3 text-xs text-slate-500">
        <span role="status">{pending ? needsStockCheck ? 'در حال بررسی موجودی دکان…' : 'در حال ثبت؛ لطفاً منتظر بمانید' : draftStatus}</span>
        {lines.length > 0 && <button disabled={pending} onClick={discard} className="text-red-600">پاک‌کردن سبد</button>}
      </div>
      <fieldset disabled={pending} className="min-w-0">
      <div className="sale-stage-heading">
        <div><p className="text-xs text-slate-500">{stage === 'selection' ? '۱ از ۲ · انتخاب جنس' : '۲ از ۲ · پرداخت'}</p><h2 ref={stageHeading} tabIndex={-1} className="text-xl font-bold">{stage === 'selection' ? 'جنس و تعداد را انتخاب کنید' : 'پرداخت فروش'}</h2></div>
        {stage === 'payment' && <button onClick={() => changeStage('selection')} className="sale-secondary-action">بازگشت به انتخاب</button>}
      </div>
      <div className={embedded ? 'sale-workspace' : ''} data-stage={stage}>
      <section className="sale-finder" hidden={stage !== 'selection'}>
      {saleTypeToggle()}

      <Field label="جستجوی جنس">
        <div className="relative"><span className="pointer-events-none absolute right-3 top-3 text-slate-400"><Icon name="search" /></span><input
          className={`${inputCls} pr-10`}
          ref={searchInput}
          autoFocus={!embedded}
          value={search}
          onChange={(e) => { setPhotoPick(null); setSearch(e.target.value) }}
          placeholder="نام، سایز، رنگ یا کود..."
        /></div>
      </Field>
      <PhotoSearch entries={[...byProd.values()]} saleType={saleType} onPick={pickPhotoMatch} />
      {photoPick !== null && byProd.has(photoPick) && (
        <div className="sale-model-list sale-photo-pick mb-3" aria-label="بوتی که با عکس پیدا شد">
          {modelCard(byProd.get(photoPick)!)}
          <button type="button" className="sale-secondary-action justify-self-start" onClick={() => setPhotoPick(null)}>بستن</button>
        </div>
      )}
      {products === undefined && <Skeleton rows={4} label="در حال بارگذاری اجناس…" />}
      {products?.length === 0 && <p className="py-8 text-center text-slate-500">هنوز جنسی در گدام نیست. نخست جنس اضافه کنید.</p>}
      {search.trim() && products && matches.length === 0 && <p className="py-8 text-center text-slate-500">جنسی با این جستجو پیدا نشد.</p>}
      {quickProducts.length > 0 && !search.trim() && photoPick === null && (!compactShelf || showList !== null) &&
        <button className="sale-secondary-action mb-2 w-full" type="button" aria-expanded={listOpen}
          onClick={() => setShowList(!listOpen)}>{listOpen ? 'بستن لست' : 'دیدن لست اجناس'}</button>}
      {quickProducts.length > 0 && !search.trim() && photoPick === null && listOpen && (
        <div className="sale-model-list mb-3" aria-label="اجناس موجود">
          {quickProducts.map(modelCard)}
        </div>
      )}

      {saleType === 'wholesale' &&
        cartonProducts.map((p) => {
          const pairs = p.carton!.items.reduce((s, it) => s + it.qty, 0)
          const avail = cartonsInStock(p)
          const n = cartonCountOf(p.id!)
          return (
            <div
              key={`c${p.id}`}
              className="sale-carton-result mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-right"
            >
              <div className="min-w-0 flex-1">
                <p className="break-words font-bold">{p.name}</p>
                <p className="block text-xs font-normal">
                  هر کارتن {fmtNum(pairs)} جوړه
                  {p.carton!.price ? ` · کارتنی: ${fmtMoney(p.carton!.price)}` : ''} ·{' '}
                  {avail > 0 ? `${fmtNum(avail)} کارتن باقی‌مانده پس از سبد` : 'کارتن کامل دیگری موجود نیست'}
                  <span className="block">پس از این انتخاب: {fmtNum(Math.max(0, avail - n))} کارتن باقی می‌ماند</span>
                  {n > avail && <span role="alert" className="block text-red-700">تعداد کارتن از باقی‌مانده بیشتر است</span>}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  className="h-8 w-8 rounded-full bg-white font-bold"
                  onClick={() => setCartonCount(p.id!, n - 1)}
                  disabled={n <= 1}
                >
                  −
                </button>
                <span className="w-8 text-center">{fmtNum(n)}</span>
                <button
                  className="h-8 w-8 rounded-full bg-white font-bold"
                  onClick={() => setCartonCount(p.id!, Math.min(n + 1, avail))}
                  disabled={avail <= 0 || n >= avail}
                >
                  ＋
                </button>
                <button
                  onClick={() => addCartonSale(p, n)}
                  disabled={avail <= 0 || n > avail}
                  className="rounded-xl bg-[var(--action)] px-4 py-2 text-white disabled:opacity-40"
                >
                  ＋ افزودن
                </button>
              </div>
            </div>
          )
        })}
      {matches.length > 0 && (
        <div className="mb-3 overflow-hidden rounded-xl border border-slate-200">
          {[...grouped.values()].map((choices) => {
            const v = choices[0]
            const p = productMap.get(v.productId)!
            if (choices.length > 1) {
              const left = choices.reduce((sum, item) => sum + remainingQty(item), 0)
              return <button key={`model-${p.id}`} type="button" className="sale-search-choice sale-simple-row" disabled={!left}
                onClick={() => { setPickerMode('single'); setPickerFor(p.id!) }}>
                <span><b>{p.name}</b><small>{fmtNum(left)} جوره</small></span>
                <b>{left ? 'انتخاب سایز و رنگ' : 'ختم شده'}</b>
              </button>
            }
            return (
              <div key={v.id} className="sale-search-row flex flex-wrap items-stretch border-b border-slate-100 bg-white last:border-0">
                <button
                  onClick={(e) => { if (remainingQty(v) > 0) flyToCart(e.currentTarget, v.size); addLine(v) }}
                  disabled={remainingQty(v) <= 0}
                  className="sale-search-choice flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2 px-3 py-3 text-right disabled:opacity-40"
                >
                  <span>
                    {p.name}{(v.size || v.color) && ' — ' + [v.size, v.color].filter(Boolean).join(' ')}
                  </span>
                  <span className="text-sm text-slate-500">
                    <StockSelectionSummary stock={v.stockQty} selected={selectedQty(v.id!)} />
                    {fmtMoney(saleType === 'retail' ? v.retailPrice : v.wholesalePrice)}
                  </span>
                </button>
                {/* تعداد مستقیم از نتیجهٔ جستجو — بدون باز کردن سطر */}
                {[2, 3].map((n) => (
                  <button
                    key={n}
                    onClick={(e) => { if (remainingQty(v) >= n) flyToCart(e.currentTarget, `×${fmtNum(n)}`); addLine(v, n) }}
                    disabled={remainingQty(v) < n}
                    className="w-10 shrink-0 border-r border-slate-100 text-sm font-bold text-teal-700 active:bg-teal-50 disabled:opacity-30"
                  >
                    ×{fmtNum(n)}
                  </button>
                ))}
              </div>
            )
          })}
        </div>
      )}

      </section>
      <section className="sale-checkout">
      <div ref={cartRef} tabIndex={-1} hidden={stage !== 'selection'}>
      <div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-bold">سبد فروش</h2><span className="rounded-full bg-teal-50 px-3 py-1 text-sm font-bold text-teal-700">{fmtNum(pairCount)} جوړه</span></div>
      {lines.length > 0 && <button type="button" className="sale-secondary-action sale-add-another mb-2 w-full" onClick={() => {
        searchInput.current?.focus({ preventScroll: true })
        searchInput.current?.scrollIntoView({ block: 'start' })
      }}>＋ افزودن جنس دیگر</button>}
      {!lines.length && <div className="sale-empty-cart rounded-xl border border-dashed border-slate-300 p-8 text-center"><Icon name="sale" className="mx-auto mb-3 text-slate-400" /><p className="font-bold text-slate-600">سبد هنوز خالی است</p><p className="mt-2 text-sm text-slate-500">یک جنس انتخاب کنید تا فروش را شروع کنیم.</p></div>}
      {saleType === 'wholesale' && variants && <BulkSalePrice lines={lines} variants={variants} setLines={setLines} disabled={pending} />}
      {lines.map((l, i) => {
        const variant = variants?.find(v => v.id === l.variantId)
        const photo = variant && productMap.get(variant.productId)?.photo
        return (
          <div key={l.variantId} data-flip-key={l.variantId} tabIndex={-1} className="sale-cart-line sale-item">
            <div className="sale-item-heading">
              <span className="sale-item-photo">{photo ? <img src={photo} alt="" /> : <Icon name="shoe" width={33} height={33} />}</span>
              <div className="min-w-0 flex-1">
                <p className="font-bold">
                  {l.productName} {l.size} {l.color}
                </p>
                <label className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-600">
                  قیمت فی جوره
                  <input
                    className="sale-line-price rounded-xl border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900"
                    inputMode="numeric"
                    aria-label={`قیمت ${l.productName} ${l.size}`}
                    aria-invalid={lineLoss(l) > 0}
                    value={l.unitPrice}
                    onFocus={e => e.currentTarget.select()}
                    onChange={(e) => setLinePrice(i, e.target.value)}
                  />
                </label>
                {lossWarning(l)}
              </div>
            </div>
            <div className="sale-quantity-actions">
              <button aria-label={`کاهش تعداد ${l.productName}`} disabled={l.qty <= 1} className="quantity-step" onClick={() => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: Math.max(1, x.qty - 1) } : x)))}>
                −
              </button>
              <input
                className="quantity-value"
                inputMode="numeric"
                value={l.qty}
                onFocus={e => e.currentTarget.select()}
                aria-label={`تعداد ${l.productName} ${l.size}`}
                onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: Math.max(1, parseNum(e.target.value) || 1) } : x)))}
              />
              <button aria-label={`افزایش تعداد ${l.productName}`} disabled={!variants || selectedQty(l.variantId) >= (variant?.stockQty ?? 0)} className="quantity-step" onClick={() => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: x.qty + 1 } : x)))}>
                ＋
              </button>
              <button aria-label={`حذف ${l.productName} از سبد`} className="sale-remove-line" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                <Icon name="trash" />
              </button>
            </div>
            <SaleLineTotal qty={l.qty} unitPrice={l.unitPrice} />
            <div className="w-full"><StockSelectionSummary stock={variants ? variant?.stockQty ?? 0 : undefined} selected={selectedQty(l.variantId)} /></div>
          </div>
        )
      })}
      </div>

      <div hidden={stage !== 'payment'}>
      <div className="sale-payment-summary"><div><span>{fmtNum(pairCount)} جوړه · {saleType === 'retail' ? 'پرچون' : 'عمده'}</span><p className="mt-1 font-bold text-slate-800">{expenseMode ? `مصرف دکان${expensePerson.trim() ? ` · ${expensePerson.trim()}` : ''}` : selectedCustomer?.name ?? (remainder > 0 ? 'مشتری را انتخاب کنید' : 'مشتری نقدی')}</p></div><div><span className="block text-xs">{expenseMode ? 'ارزش کفش' : 'قابل پرداخت'}</span><strong>{fmtMoney(total)}</strong></div></div>
      {/* قیمت هر جوره در هنگام پرداخت هم قابل تغییر است */}
      {saleTypeToggle()}
      <div className="sale-payment-lines mb-3">
        {lines.map((l, i) => (
          <div key={l.variantId} className="border-b border-slate-100 py-2 last:border-0">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 flex-1 text-sm font-bold">{l.productName} {l.size} {l.color} <span className="font-normal text-slate-500">× {fmtNum(l.qty)}</span></span>
              <label className="flex shrink-0 items-center gap-1 text-xs text-slate-500">
                فی جوړه
                <input
                  className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-2 text-base text-slate-900"
                  inputMode="numeric"
                  aria-label={`قیمت فی جوړه ${l.productName} ${l.size}`}
                  aria-invalid={lineLoss(l) > 0}
                  value={l.unitPrice}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setLinePrice(i, e.target.value)}
                />
              </label>
            </div>
            <SaleLineTotal qty={l.qty} unitPrice={l.unitPrice} />
            {lossWarning(l)}
          </div>
        ))}
      </div>
      {stockInvalid && <p role="alert" className="mb-3 text-sm text-red-700">موجودی یا تعداد سبد درست نیست؛ به انتخاب برگردید و سبد را اصلاح کنید.</p>}
      <div className="sale-payment-fields">
      {/* مصرف دکان مشتری ندارد: شخصِ کار در خود فورم مصرف نوشته می‌شود */}
      <div className="sale-payment-customer" style={expenseMode ? { display: 'none' } : undefined}>
      {selectedCustomer ? (
        <div className="mb-3 flex items-center justify-between rounded-xl bg-teal-50 p-2.5">
          <div>
            <p className="font-bold text-teal-800">{selectedCustomer.name}</p>
            {selectedCustomer.phone && <p dir="ltr" className="text-right text-sm">{selectedCustomer.phone}</p>}
            {selectedCustomer.balance > 0 && remainder <= 0 && !shipping && (
              <p className="text-xs text-red-600">قرض فعلی: {fmtMoney(selectedCustomer.balance)}</p>
            )}
          </div>
          <button
            className="rounded-full bg-white px-3 py-1 text-sm font-bold text-slate-500"
            onClick={() => {
              setCustomerId('')
              setBookPage('')
              paymentDate.reset('')
              setShowCust(true)
            }}
            aria-label="حذف مشتری"
          >
            ✕
          </button>
        </div>
      ) : showCust ? (
        <Field label="مشتری (خالی = نقدی؛ برای قرضی لازمی)">
          <input
            className={inputCls}
            autoFocus
            value={custSearch}
            onChange={(e) => setCustSearch(e.target.value)}
            placeholder="جستجوی نام یا تلفن مشتری..."
          />
        </Field>
      ) : (
        // فروش نقدی پیش‌فرض است — خانهٔ مشتری فقط وقتی لازم شود باز می‌شود
        <div className="mb-3 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
          <span className="text-sm font-bold text-slate-600">{remainder > 0 ? 'انتخاب مشتری برای قرض' : 'مشتری نقدی'}</span>
          <button onClick={() => setShowCust(true)} className="rounded-full bg-amber-100 px-4 py-1.5 text-sm font-bold text-amber-800">
            قرضی؟ انتخاب مشتری
          </button>
        </div>
      )}
      {!selectedCustomer && showCust && (
        <div className="-mt-2 mb-3 overflow-hidden rounded-xl border border-slate-200">
          {custMatches.map((c) => (
            <button
              key={c.id}
              onClick={() => selectCustomer(c)}
              className="flex w-full items-center justify-between border-b border-slate-100 bg-white px-3 py-2 text-right last:border-0 active:bg-teal-50"
            >
              <span>{c.name}{c.fatherName && <small className="block">فرزند {c.fatherName}</small>}</span>
              {c.balance > 0 ? (
                <span className="text-xs text-red-600">قرض: {fmtMoney(c.balance)}</span>
              ) : (
                <span className="text-xs text-slate-400">{c.phone}</span>
              )}
            </button>
          ))}
          <button type="button" onClick={() => setNewCustomer(true)} className="w-full bg-teal-50 px-3 py-2 text-right font-bold text-teal-800">
            ＋ مشتری جدید{query && ' «' + query + '»'}
          </button>
        </div>
      )}
      </div>

      <div className="sale-payment-amounts">
        <div className="flex justify-between text-slate-600">
          <span>مجموع اجناس</span>
          <span>{fmtMoney(subtotal)}</span>
        </div>
        {showDiscount ? (
          <Field label="تخفیف (اختیاری)">
            <div className="flex flex-wrap gap-2">
              <input aria-label="تخفیف (اختیاری)" className={inputCls} inputMode="numeric" value={discountStr} onChange={(e) => setDiscountStr(e.target.value)} placeholder="۰" />
              <button type="button" className="px-3 text-sm text-red-700" onClick={() => { setDiscountStr(''); setShowDiscount(false) }}>حذف تخفیف</button>
              <button
                type="button"
                className="shrink-0 rounded-xl bg-white px-3 text-sm font-bold text-slate-500"
                onClick={() => setShowDiscount(false)}
              >
                بستن تخفیف
              </button>
            </div>
          </Field>
        ) : (
          <button type="button" onClick={() => setShowDiscount(true)} className="my-2 text-sm font-bold text-teal-700">
            {discount > 0 ? `ویرایش تخفیف · ${fmtMoney(discount)}` : '＋ افزودن تخفیف'}
          </button>
        )}
        <div role="group" aria-label="روش پرداخت" className="segmented my-4">
          {(['cash', 'credit', 'mixed'] as PaymentMode[]).map((mode) => <button key={mode} type="button" aria-pressed={!expenseMode && paymentMode === mode} onClick={() => choosePayment(mode)}>{mode === 'cash' ? 'نقد' : mode === 'credit' ? 'قرض' : 'نقد و قرض'}</button>)}
          <button type="button" aria-pressed={expenseMode} onClick={() => { setExpenseMode(true); setKeypadOpen(false) }}>مصرف دکان</button>
        </div>
        {expenseMode ? (
          <div className="sale-expense-pay" role="group" aria-label="کفش بابت مزد کار">
            <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              این کفش بابت مزد یک کار داده می‌شود: {fmtMoney(subtotal)} در مصارف دکان ثبت می‌شود، کفش از گدام کم می‌شود و از صندوق هیچ پولی نمی‌رود.
            </p>
            <Field label="بابت چه مصرفی؟">
              <input className={inputCls} list="sale-expense-categories" value={expenseCategory} onChange={(e) => setExpenseCategory(e.target.value)} placeholder="مثلاً دیکور دکان" />
              <datalist id="sale-expense-categories">{expenseCategories?.map((c) => <option key={c.id} value={c.name} />)}</datalist>
            </Field>
            <Field label="کفش را چه کسی بابت کارش برد؟">
              <input className={inputCls} list="sale-expense-people" value={expensePerson} onChange={(e) => setExpensePerson(e.target.value)} placeholder="مثلاً استاد کریم نجار" />
              <datalist id="sale-expense-people">{expenseCreditors?.map((x) => <option key={x.id} value={x.name} />)}</datalist>
            </Field>
            <Field label="یادداشت (اختیاری)">
              <input className={inputCls} value={expenseNote} onChange={(e) => setExpenseNote(e.target.value)} placeholder="مثلاً جور کردن میز دکان" />
            </Field>
            {discount > 0 && <p role="alert" className="text-sm font-bold text-red-700">برای مصرف تخفیف نمی‌شود؛ قیمت فی جوړه را به اندازهٔ مزد کار بنویسید و تخفیف را بردارید.</p>}
          </div>
        ) : <>
        <Field label="مبلغ دریافتی (نقد)">
          <input
            className={inputCls}
            inputMode="none"
            value={paidTouched ? paidStr : String(total)}
            onFocus={() => {
              if (!paidTouched) {
                setPaidTouched(true)
                setPaidStr(String(total))
              }
              freshPaid.current = true
              setKeypadOpen(true)
            }}
            onChange={(e) => { freshPaid.current = false; setPaidStr(e.target.value) }}
          />
        </Field>
        {paymentMode === 'cash' && total > 0 && (
          <div className="quick-cash" role="group" aria-label="پول دریافتی آماده">
            {quickCashOptions(total).map((amount, i) => (
              <button key={amount} type="button" aria-pressed={paid === amount}
                onClick={() => { setPaidTouched(true); setPaidStr(String(amount)); freshPaid.current = true }}>
                {i === 0 && <small>پوره</small>}{fmtMoney(amount)}
              </button>
            ))}
          </div>
        )}
        {keypadOpen && (
          <MoneyKeypad
            onKey={(key) => {
              const fresh = freshPaid.current
              freshPaid.current = false
              setPaidTouched(true)
              setPaidStr((prev) => keypadPress(prev, key, fresh))
            }}
            onDone={() => setKeypadOpen(false)}
          />
        )}
        {remainder > 0 && <p className="text-sm font-bold text-red-600">باقی (قرض مشتری): {fmtMoney(remainder)}</p>}
        {remainder > 0 && customerId !== '' && (
          <Field label="صفحهٔ دفتر (این قرض در کدام ورق نوشته شد)">
            <input
              className={inputCls}
              value={bookPage}
              onChange={e => setBookPage(e.target.value)}
              placeholder={selectedCustomer?.bookPage?.trim() ? `صفحهٔ فعلی: ${selectedCustomer.bookPage.trim()}` : 'مثلاً ۱۲'}
            />
          </Field>
        )}
        {remainder > 0 && <PromiseDateField promise={paymentDate} />}
        {remainder < 0 && <p className="sale-change" role="status"><span>بازگشت به مشتری</span><strong>{fmtMoney(-remainder)}</strong></p>}
        </>}
      </div>
      </div>

      {/* نوار چسپان: مجموع و ثبت همیشه دیده شوند */}
      {(saleType === 'wholesale' || shipping) && <div className="mb-3 rounded-xl border border-slate-200 p-3 text-sm">
        {shipping && <><p>کرایهٔ بار: {fmtMoney(shipping.total)} · سهم مشتری: {fmtMoney(shipping.customerShare)}</p><p>دریافت نقدی کرایه: {fmtMoney(shipping.received)} · باقی قرض کرایه: {fmtMoney(shipping.customerShare - shipping.received)}</p></>}
        <div className="mt-2 flex gap-2">
          <button disabled={pending || !customerId || saleType !== 'wholesale'} className="flex-1 rounded-lg bg-teal-50 p-3 font-bold text-teal-800 disabled:opacity-40" onClick={() => setShowShipping(true)}>{shipping ? 'ویرایش کرایهٔ فروش' : 'افزودن کرایهٔ بار'}</button>
          {shipping && <button className="rounded-lg bg-red-50 p-3 text-red-700" onClick={() => setShipping(undefined)}>برداشتن کرایه</button>}
        </div>
        {!customerId && <p className="mt-2 text-slate-500">برای کرایه، مشتری را انتخاب کنید.</p>}
        {shipping && saleType !== 'wholesale' && <p role="alert" className="mt-2 text-red-700">کرایه برای عمده است؛ نوع فروش را اصلاح کنید یا کرایه را بردارید.</p>}
      </div>}
      {selectedCustomer && stage === 'payment' && !expenseMode && (remainder > 0 || shipping) &&
        <CreditReview customer={selectedCustomer} sale={{ total, paid, shipping }} />}
      {showShipping && <ShippingEditor sale={{ date: Date.now(), saleType, customerId: customerId || undefined, customerName: customers?.find(c => c.id === customerId)?.name, lines, total, paid }} prepared={shipping} onPrepared={setShipping} onClose={() => setShowShipping(false)} />}
      </div>
      <div data-empty={!lines.length} data-stage={stage} data-cart-target className="sale-commit-bar mt-3 flex items-center gap-2 border-t border-slate-200 bg-white p-3 pb-4">
        {needsStockCheck && !stockInvalid && <p role="status" className="w-full rounded-lg bg-amber-50 px-2 py-1 text-xs font-bold text-amber-900">
          {pending ? 'در حال بررسی موجودی دکان…' : 'آخرین جوره در سبد است. برای ثبت، انترنت لازم است. آفلاین هستید؟ «معطل» را بزنید.'}
        </p>}
        <div className="flex-1">
          <div className="text-xs leading-5 text-slate-600">
            {discount > 0 && <p>تخفیف {fmtMoney(discount)}</p>}
            <p>{fmtNum(pairCount)} جوره · {shipping ? 'مبلغ کفش (کرایه جدا)' : expenseMode && stage === 'payment' ? 'ارزش کفش' : 'قابل پرداخت'}</p>
          </div>
          <p className="text-2xl font-bold text-teal-700"><RollingNumber value={total} /></p>
          {remainder > 0 && !expenseMode && <p className="text-xs font-bold text-red-600">قرض: {fmtMoney(remainder)}</p>}
          {expenseMode && stage === 'payment' && <p className="text-xs font-bold text-amber-700">مصرف دکان · بی پول صندوق</p>}
        </div>
        {stage === 'selection' ? (
          <div className="sale-quick-actions">
            <button
              type="button"
              onClick={() => void save(true)}
              disabled={!lines.length || pending || stockInvalid}
              className="sale-cash-button"
            >
              {pending ? 'در حال ثبت…' : 'نقد'}
            </button>
            <button
              type="button"
              onClick={() => { choosePayment('credit'); changeStage('payment') }}
              disabled={!lines.length || pending || stockInvalid}
              className="sale-credit-button"
            >
              قرض
            </button>
            <button type="button" className="sale-credit-button" disabled={!lines.length || pending || stockInvalid}
              onClick={() => { choosePayment('mixed'); changeStage('payment') }}>نقد و قرض</button>
            <div className="sale-quick-secondary">
              <button type="button" onClick={() => showCart()} disabled={!lines.length}>دیدن سبد</button>
              <button type="button" onClick={hold} disabled={!lines.length || pending}>معطل</button>
              <button type="button" onClick={() => changeStage('payment')} disabled={!lines.length || pending || stockInvalid}>ادامه به پرداخت</button>
            </div>
          </div>
        ) : (
          <>
            <button
              onClick={hold}
              disabled={!lines.length || pending}
              className="rounded-xl border-2 border-amber-400 bg-amber-50 px-3 py-3 text-sm font-bold text-amber-800 active:bg-amber-100 disabled:opacity-40"
            >
              معطل
            </button>
            <button
              onClick={() => void (expenseMode ? saveExpense() : save())}
              disabled={!lines.length || pending || stockInvalid}
              className="rounded-xl bg-[var(--action)] px-5 py-3 text-lg font-bold text-white disabled:opacity-40"
            >
              {pending ? 'در حال ثبت…' : expenseMode ? 'ثبت مصرف با کفش' : 'ثبت فروش'}
            </button>
          </>
        )}
      </div>
      </section>
      </div>
      </fieldset>
      {newCustomer && <CustomerModal customer={null} defaultType={saleType} onClose={() => setNewCustomer(false)}
        checkout={{ search: query, credit: remainder > 0, promise, select: selectCustomer }} />}
      {pickerFor != null &&
        (() => {
          const p = productMap.get(pickerFor)
          const vs = (variants ?? [])
            .filter((v) => v.productId === pickerFor)
            .sort((a, b) => a.color.localeCompare(b.color) || parseNum(a.size) - parseNum(b.size))
          if (!p) return null
          if (pickerMode === 'single') {
            const choices = grouped.get(pickerFor) ?? []
            return <Modal title="انتخاب سایز و رنگ" onClose={() => setPickerFor(null)}>
              {choices.length ? modelCard({ p, vs: choices, sold: 0, stock: choices.reduce((n, v) => n + remainingQty(v), 0) })
                : <p>این جنس دیگر موجود نیست.</p>}
            </Modal>
          }
          if (pickerMode === 'choice' && p.carton?.items.length) {
            const pairs = p.carton.items.reduce((s, it) => s + it.qty, 0)
            const avail = cartonsInStock(p)
            const n = cartonCountOf(p.id!)
            return (
              <Modal title={`${p.name}`} onClose={() => setPickerFor(null)}>
                <div className="mb-2 flex items-center justify-center gap-3 rounded-xl bg-slate-50 p-2">
                  <button
                    className="quantity-step"
                    onClick={() => setCartonCount(p.id!, n - 1)}
                    disabled={n <= 1}
                  >
                    −
                  </button>
                  <span className="text-lg font-bold">{fmtNum(n)} کارتن</span>
                  <button
                    className="quantity-step"
                    onClick={() => setCartonCount(p.id!, Math.min(n + 1, avail))}
                    disabled={avail <= 0 || n >= avail}
                  >
                    ＋
                  </button>
                </div>
                <button
                  disabled={avail <= 0 || n > avail}
                  onClick={() => {
                    addCartonSale(p, n)
                    setPickerFor(null)
                  }}
                  className="mb-3 w-full rounded-xl bg-[var(--action)] p-4 text-right font-bold text-white disabled:opacity-40"
                >
                  <span className="block text-lg">
                    {fmtNum(n)} کارتن ({fmtNum(pairs * n)} جوړه)
                  </span>
                  <span className="text-sm font-normal">
                    {avail > 0 ? `${fmtNum(avail)} کارتن باقی‌مانده پس از سبد` : 'کارتن کامل دیگری موجود نیست'}
                    <span className="block">پس از این انتخاب: {fmtNum(Math.max(0, avail - n))} کارتن باقی می‌ماند</span>
                    {p.carton.price ? ` · قیمت کارتنی هر کارتن: ${fmtMoney(p.carton.price)}` : ''}
                  </span>
                </button>
                {n > avail && <p role="alert" className="mb-2 text-sm font-bold text-red-700">تعداد کارتن از باقی‌مانده بیشتر است؛ تعداد را کم کنید یا نیم کارتن انتخاب کنید.</p>}
                <button
                  onClick={() => setPickerMode('half')}
                  className="w-full rounded-xl border border-slate-200 bg-white p-4 text-right font-bold text-[var(--action)]"
                >
                  <span className="block text-lg">نیم کارتن ({fmtNum(Math.round(pairs / 2))} جوړه)</span>
                  <span className="text-sm font-normal">سایزها را خودتان تا نصف کارتن انتخاب کنید</span>
                </button>
              </Modal>
            )
          }
          if (pickerMode === 'half' && p.carton?.items.length) {
            const pairs = p.carton.items.reduce((s, it) => s + it.qty, 0)
            const target = Math.round(pairs / 2)
            const filled = vs.reduce((s, v) => s + (halfQtys[v.id!] ?? 0), 0)
            const halfInvalid = vs.some(v => !Number.isInteger(halfQtys[v.id!] ?? 0) || (halfQtys[v.id!] ?? 0) > remainingQty(v))
            const setQ = (id: number, q: number) =>
              setHalfQtys((hq) => ({ ...hq, [id]: Math.max(0, q) }))
            return (
              <Modal title={`نیم کارتن — ${p.name}`} onClose={() => setPickerFor(null)}>
                <p
                  className={`mb-2 rounded-xl p-2 text-center text-sm font-bold ${
                    filled === target ? 'bg-teal-50 text-teal-700' : filled > target ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-700'
                  }`}
                >
                  {filled === target
                    ? `پوره شد: ${fmtNum(target)} جوړه`
                    : filled > target
                      ? `${fmtNum(filled - target)} جوړه زیادتر از نیم کارتن!`
                      : `${fmtNum(filled)} از ${fmtNum(target)} جوړه`}
                </p>
                {vs.map((v) => (
                  <div key={v.id} className="mb-1 flex flex-wrap items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                    <span className="text-sm font-bold text-slate-800">
                      {v.size} <span className="font-normal text-slate-500">{v.color}</span>
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        className="quantity-step"
                        aria-label={`کاهش نیم کارتن ${v.size} ${v.color}`}
                        disabled={(halfQtys[v.id!] ?? 0) <= 0}
                        onClick={() => setQ(v.id!, (halfQtys[v.id!] ?? 0) - 1)}
                      >
                        −
                      </button>
                      <input
                        className="quantity-value"
                        inputMode="numeric"
                        aria-label={`تعداد نیم کارتن ${v.size} ${v.color}`}
                        value={halfQtys[v.id!] ?? 0}
                        onChange={(e) => setQ(v.id!, parseNum(e.target.value) || 0)}
                      />
                      <button
                        className="quantity-step"
                        aria-label={`افزایش نیم کارتن ${v.size} ${v.color}`}
                        disabled={remainingQty(v) <= (halfQtys[v.id!] ?? 0)}
                        onClick={() => setQ(v.id!, (halfQtys[v.id!] ?? 0) + 1)}
                      >
                        ＋
                      </button>
                    </div>
                    <div className="w-full"><StockSelectionSummary stock={v.stockQty} selected={selectedQty(v.id!) + (halfQtys[v.id!] ?? 0)} /></div>
                  </div>
                ))}
                <div className="mt-3">
                  <PrimaryBtn
                    disabled={filled !== target || halfInvalid}
                    onClick={() => {
                      if (halfInvalid || filled !== target) return
                      setLines((ls) => {
                        let out = [...ls]
                        for (const v of vs) {
                          const q = halfQtys[v.id!] ?? 0
                          if (q <= 0) continue
                          const price = saleType === 'retail' ? v.retailPrice : v.wholesalePrice
                          const i = out.findIndex((l) => l.variantId === v.id)
                          if (i >= 0) out = out.map((l, j) => (j === i ? { ...l, qty: l.qty + q } : l))
                          else out.push({ variantId: v.id!, productName: p.name, size: v.size, color: v.color, qty: q, unitPrice: price })
                        }
                        return out
                      })
                      finishSelection()
                    }}
                  >
                    ✓ افزودن نیم کارتن به فاکتور
                  </PrimaryBtn>
                </div>
              </Modal>
            )
          }
          return null
        })()}
      </div>
    </Shell>
  )
}

export default NewSaleModal
