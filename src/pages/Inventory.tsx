import ExplainModal from './dashboard/ExplainModal'
import { Icon } from '../components/Icon'
import InventorySalesReview from './inventory/InventorySalesReview'
import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { accessFlags, db, type Product, type Variant } from '../db'
import { fmtNum, fmtMoney, ageLabel } from '../lib/format'
import { inputCls, Empty, Card } from '../components/ui'
import StockCartonWizard from './inventory/StockCartonWizard'
import StocktakeModal from './inventory/StocktakeModal'
import AdjustModal from './inventory/AdjustModal'
import ReorderModal from './inventory/ReorderModal'
import ProductModal from './inventory/ProductModal'
import MergeProductsModal from './inventory/MergeProductsModal'
import { findDuplicateGroups } from '../lib/merge'
import type { ProductDraft } from './inventory/helpers'
import { pairsPerCartonOf, productReorderInfo, reorderProducts } from '../lib/reorder'
import { searchScore } from '../lib/search'

type SortKey = 'name' | 'added' | 'newest' | 'oldest' | 'value'

const SORTS: { id: SortKey; label: string }[] = [
  { id: 'name', label: 'حرف (الف–ی)' },
  { id: 'added', label: 'تازه ثبت‌شده' },
  { id: 'newest', label: 'تازه آمده به گدام' },
  { id: 'oldest', label: 'کهنه‌ترین در گدام' },
  { id: 'value', label: 'ارزش' }
]

/** عکس را کوچک می‌کند تا دیتابیس و بکاپ سنگین نشود */

export default function Inventory({
  onOpenPurchases,
  openReorder = false,
  onReorderClosed
}: {
  onOpenPurchases?: () => void
  openReorder?: boolean
  onReorderClosed?: () => void
}) {
  const [stockOpen, setStockOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Product | 'new' | null>(null)
  const [showWizard, setShowWizard] = useState(false)
  const [adjusting, setAdjusting] = useState<{ v: Variant; p: Product } | null>(null)
  const [showReorder, setShowReorder] = useState(false)
  const [showStocktake, setShowStocktake] = useState(false)
  const [showMerge, setShowMerge] = useState(false)
  const [showTools, setShowTools] = useState(false)
  const [expandedProductId, setExpandedProductId] = useState<number | null>(null)
  const [draft, setDraft] = useState<ProductDraft | null>(null)
  // چیدمان انتخابی یادش می‌ماند تا هر بار دوباره انتخاب نشود
  const [sort, setSort] = useState<SortKey>(() => (localStorage.getItem('stockSort') as SortKey) || 'newest')
  const chooseSort = (k: SortKey) => {
    setSort(k)
    localStorage.setItem('stockSort', k)
  }

  useEffect(() => {
    if (openReorder) setShowReorder(true)
  }, [openReorder])

  const products = useLiveQuery(() => db.products.orderBy('name').filter((p) => !p.deleted).toArray(), [])
  const allVariants = useLiveQuery(() => db.variants.toArray(), [])
  const variants = useMemo(() => allVariants?.filter(v => !v.deleted), [allVariants])
  const purchaseSources = useLiveQuery(async () => {
    const [purchases, suppliers] = await Promise.all([
      db.purchases.filter(p => !p.deleted && !p.directTrade && p.received !== false).toArray(),
      db.suppliers.filter(s => !s.deleted).toArray()
    ])
    // تاریخ رسید گدام در خریدهای «در راه»، همان تاریخ ثبت خرید نیست.
    purchases.sort((a, b) => (b.receivedAt ?? b.date) - (a.receivedAt ?? a.date) || (b.id ?? 0) - (a.id ?? 0))
    return { purchases, suppliers }
  }, [])
  const suppliersByProduct = useMemo(() => {
    const sources = new Map<number, Set<string>>()
    if (!purchaseSources || !variants || !allVariants) return sources
    const productOfVariant = new Map(variants.map(v => [v.id, v.productId]))
    const merged = new Map<string, number>()
    for (const v of variants) {
      for (const uuid of v.mergedVariantUuids ?? []) merged.set(uuid, v.productId)
    }
    for (const v of allVariants) {
      if (!v.deleted || !v.uuid) continue
      const productId = merged.get(v.uuid)
      if (productId !== undefined) productOfVariant.set(v.id, productId)
    }
    const supplierNames = new Map(purchaseSources.suppliers.map(s => [s.id, s.name.trim()]))
    for (const purchase of purchaseSources.purchases) {
      const supplierName = supplierNames.get(purchase.supplierId) || purchase.supplierName?.trim()
      if (!supplierName) continue
      for (const line of purchase.lines) {
        const productId = productOfVariant.get(line.variantId)
        if (productId === undefined || line.qty <= 0) continue
        const names = sources.get(productId) ?? new Set<string>()
        names.add(supplierName)
        sources.set(productId, names)
      }
    }
    return sources
  }, [purchaseSources, variants, allVariants])

  const byProduct = new Map<number, Variant[]>()
  variants?.forEach((v) => {
    const list = byProduct.get(v.productId) ?? []
    list.push(v)
    byProduct.set(v.productId, list)
  })

  // جستجو با ترکیب نام، برند، سایز، رنگ و کود — مثلاً «اسکچرز 40 خاکی»
  const filtered = products?.filter((p) => {
    if (!search.trim()) return true
    const vs = byProduct.get(p.id!) ?? []
    return (
      vs.some((v) => searchScore(search, `${p.name} ${p.brand ?? ''} ${p.category ?? ''} ${v.size} ${v.color} ${v.sku ?? ''}`) > 0) ||
      (vs.length === 0 && searchScore(search, `${p.name} ${p.brand ?? ''}`) > 0)
    )
  })

  // دو تاریخِ جدا: کِی جنس در اپ ثبت شد، و کِی آخرین بار جوړه وارد گدام شد
  const addedOf = (p: Product) => p.createdAt ?? 0
  const newestOf = (p: Product) => {
    const vs = byProduct.get(p.id!) ?? []
    return Math.max(0, ...vs.map((v) => v.lastPurchaseAt ?? 0))
  }
  const oldestOf = (p: Product) => {
    const dates = (byProduct.get(p.id!) ?? []).filter((v) => v.stockQty > 0).map((v) => v.lastPurchaseAt ?? 0)
    const live = dates.filter((d) => d > 0)
    // جنسی که تاریخ ندارد آخر فهرست بماند، نه اول
    return live.length ? Math.min(...live) : Number.MAX_SAFE_INTEGER
  }
  const valueOfProduct = (p: Product) =>
    (byProduct.get(p.id!) ?? []).reduce((s, v) => s + v.stockQty * v.purchasePrice, 0)

  const sorted = [...(filtered ?? [])].sort((a, b) => {
    // برابر که شدند، نام تصمیم می‌گیرد — تا ترتیب همیشه یکسان بماند
    const tie = a.name.localeCompare(b.name, 'fa')
    if (sort === 'added') return addedOf(b) - addedOf(a) || tie
    if (sort === 'newest') return newestOf(b) - newestOf(a) || tie
    if (sort === 'oldest') return oldestOf(a) - oldestOf(b) || tie
    if (sort === 'value') return valueOfProduct(b) - valueOfProduct(a) || tie
    return tie
  })

  const reorderCount = reorderProducts(products ?? [], variants ?? []).length
  // ارزش کل گدام — همان عددی که در راپورها و ویزارد شروع سال می‌آید
  const valueOf = (list: Variant[]) => list.reduce((s, v) => s + v.stockQty * v.purchasePrice, 0)
  const searching = search.trim().length > 0
  const totalValue = valueOf(variants ?? [])
  const totalPairs = (variants ?? []).reduce((s, v) => s + v.stockQty, 0)
  // موجودی دارد ولی قیمت خرید ندارد → در ارزش گدام و در مفاد اصلاً حساب نمی‌شود
  const noPrice = (variants ?? []).filter((v) => v.stockQty > 0 && v.purchasePrice <= 0)
  const noPriceIds = new Set(noPrice.map((v) => v.productId))
  const noPricePairs = noPrice.reduce((s, v) => s + v.stockQty, 0)
  // یک جنس که چند بار ثبت شده (کارتنی/جوړه‌ای/بوجی) — باید یکجا شود
  const dupGroups = findDuplicateGroups(products ?? [])
  const dupIds = new Set(dupGroups.flatMap((g) => g.products.map((p) => p.id!)))

  return (
    <div className="p-4 inventory-directory">
      <div className="page-heading"><div><h1>گدام و خرید</h1><p>موجودی، خرید و سفارش مجدد</p></div></div>

      {stockOpen && <ExplainModal kind="stock" isStaff={accessFlags.isStaff} onClose={() => setStockOpen(false)} goTo={() => setStockOpen(false)} />}
      <section className="mb-5 surface inventory-summary" aria-label="خلاصهٔ موجودی">
        <div><span>موجودی</span><strong className="inventory-money"><button className="amount-link" aria-label="تفصیل موجودی گدام" onClick={() => setStockOpen(true)}>{fmtNum(totalPairs)} جوړه</button></strong></div>
        <div><span>ارزش خرید</span><strong className="inventory-money"><button className="amount-link" aria-label="تفصیل ارزش خرید" onClick={() => setStockOpen(true)}>{fmtMoney(totalValue)}</button></strong></div>
        {noPricePairs > 0 && <p className="mt-2 text-xs font-bold text-amber-700">{fmtNum(noPricePairs)} جوړه هنوز قیمت خرید ندارد</p>}
      </section>

      <section className="inventory-management" aria-label="مدیریت گدام">
        <div className="inventory-actions">
        <button className="inventory-active" aria-pressed="true">موجودی</button>
        <button
          onClick={onOpenPurchases}
          disabled={!onOpenPurchases}
          className="inventory-action"
        >
          خرید
        </button>
        <button
          onClick={() => setShowReorder(true)}
          className={`inventory-action ${reorderCount ? 'bg-amber-100 text-amber-800' : ''}`}
        >
          خرید مجدد {reorderCount > 0 && `(${fmtNum(reorderCount)})`}
        </button>
        </div>

      {!accessFlags.isStaff && <InventorySalesReview />}

      <div className="inventory-search-row">
        <input
          className={inputCls}
          type="search"
          aria-label="جستجوی موجودی"
          placeholder="جستجو نام، برند یا کود..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button
          onClick={() => setShowTools((value) => !value)}
          aria-expanded={showTools}
          className={`inventory-tools-toggle ${showTools ? 'is-open' : ''}`}
        >
          ابزارها
        </button>
      </div>
      <div className="inventory-management-grid">
        <div>
          <p className="inventory-section-label">چیدمان فهرست</p>
          <div className="inventory-sorts" role="group" aria-label="چیدمان فهرست">
            {SORTS.map((o) => (
              <button
                key={o.id}
                onClick={() => chooseSort(o.id)}
                aria-pressed={sort === o.id}
                className={sort === o.id ? 'is-selected' : ''}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
        {!accessFlags.readOnly && <button onClick={() => setShowWizard(true)} className="inventory-add">＋ افزودن بوت جدید</button>}
        {showTools && <div className="inventory-tools">
          <button onClick={() => setShowStocktake(true)}>شمارش موجودی</button>
          <button onClick={() => setShowMerge(true)}>یکجا کردن جنس تکراری</button>
        </div>}
      </div>
      </section>

      {dupGroups.length > 0 && (
        <button
          onClick={() => setShowMerge(true)}
          className="mt-3 w-full rounded-xl bg-amber-500 p-3 text-right font-bold text-white"
        >
          🔗 {fmtNum(dupGroups.length)} جنس چند بار ثبت شده — یکجا کنید
          <span className="block text-xs font-normal">
            {dupGroups.slice(0, 3).map((g) => g.products[0].name).join('، ')}
          </span>
        </button>
      )}

      {noPrice.length > 0 && (
        <div className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">
          <p className="mb-1 font-bold">
            ⚠️ {fmtNum(noPrice.length)} سایز قیمت خرید ندارد ({fmtNum(noPricePairs)} جوړه)
          </p>
          <p>
            این جوړه‌ها در «ارزش گدام»، در «دارایی خالص» و در سرمایهٔ شما <b>هیچ حساب نمی‌شوند</b> — و اگر فروخته شوند،
            مفاد بیشتر از واقع نشان می‌دهد.
          </p>
          <p className="mt-1">
            روی جنس بزنید و قیمت خرید را بنویسید:{' '}
            <b>{(products ?? []).filter((p) => noPriceIds.has(p.id!)).slice(0, 4).map((p) => p.name).join('، ')}</b>
          </p>
        </div>
      )}

      <section className="mt-5" aria-label="فهرست موجودی">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-bold text-slate-800">{searching ? 'نتیجهٔ جستجو' : 'موجودی اخیر'}</h2>
          <span className="text-xs text-slate-400">{fmtNum(sorted.length)} جنس</span>
        </div>
        {sorted.length === 0 && <Empty text={searching ? 'هیچ جنسی با این جستجو پیدا نشد.' : 'هنوز جنسی ثبت نشده.'} hint={searching ? 'نام، سایز یا رنگ را کوتاه‌تر بنویسید.' : 'با «＋ افزودن بوت جدید» در بالا، بوت‌ها را با عکس اضافه کنید؛ فروشنده از عکس زودتر پیدا می‌کند.'} />}
        {sorted.map((p) => {
          const vs = byProduct.get(p.id!) ?? []
          const [latestSupplier, ...earlierSuppliers] = suppliersByProduct.get(p.id!) ?? []
          const totalStock = vs.reduce((s, v) => s + v.stockQty, 0)
          // ارزش این جنس به قیمت تمام‌شده — همان تعریفی که «ارزش جنس گدام» در راپورها دارد
          const value = valueOf(vs)
          const prices = vs.filter((v) => v.stockQty > 0 && v.purchasePrice > 0).map((v) => v.purchasePrice)
          const minPrice = Math.min(...prices)
          const maxPrice = Math.max(...prices)
          const reorder = productReorderInfo(p, vs)
          const low = reorder.needsReorder
          return (
            <Card key={p.id}>
              <button
                type="button"
                onClick={() => setExpandedProductId((id) => (id === p.id ? null : p.id!))}
                className="inventory-product-row"
                aria-expanded={expandedProductId === p.id}
              >
                {p.photo ? <img src={p.photo} alt={`عکس بوت ${p.name}`} className="inventory-product-photo" /> : <span className="inventory-product-placeholder" aria-hidden="true"><Icon name="shoe" width={33} height={33} /></span>}
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-slate-800">
                    {p.name}
                    {dupIds.has(p.id!) && <span className="mr-1 text-xs font-normal text-amber-600">🔗 تکراری</span>}
                  </p>
                  <p className="text-sm text-slate-500">
                    {p.brand} {p.category && `· ${p.category}`}
                  </p>
                  {purchaseSources && variants && (
                    <p className="mt-1 text-sm text-slate-600">
                      {latestSupplier ? <>آخرین تأمین‌کننده: <strong>{latestSupplier}</strong></> : 'تأمین‌کننده ثبت نشده'}
                    </p>
                  )}
                </div>
                <div className="inventory-product-total">
                  <p>{fmtNum(totalStock)} جوړه</p>
                  {prices.length > 0 && (
                    <p className="text-sm font-bold text-teal-700">
                      خرید فی جوره: <span className="inventory-money">{fmtMoney(minPrice)}</span>
                      {maxPrice > minPrice && <> تا <span className="inventory-money">{fmtMoney(maxPrice)}</span></>}
                    </p>
                  )}
                  {vs.some((v) => v.stockQty > 0 && v.purchasePrice <= 0) ? (
                    <p className="text-xs font-bold text-red-600">⚠️ {prices.length ? 'قیمت بعضی سایزها ثبت نشده' : 'قیمت خرید ندارد'}</p>
                  ) : (
                    value > 0 && <p className="text-xs font-bold text-slate-600">ارزش: <span className="inventory-money">{fmtMoney(value)}</span></p>
                  )}
                  {(() => {
                    const pairs = pairsPerCartonOf(p)
                    return (
                      <p className="text-xs text-slate-400">
                        معادل کارتنی: {fmtNum(Math.floor(totalStock / pairs))} کارتن
                        {totalStock % pairs > 0 ? ` و ${fmtNum(totalStock % pairs)} جفت` : ''} ({fmtNum(pairs)}تایی)
                      </p>
                    )
                  })()}
                  {low && <p className="text-xs text-red-600">خرید مجدد: {fmtNum(reorder.reorderCartons)} کارتن یا کمتر مانده!</p>}
                  {(() => {
                    // کهنه‌ترین خرید در بین سایزهای موجود — سن جنس در گدام
                    const dates = vs.filter((v) => v.stockQty > 0).map((v) => v.lastPurchaseAt ?? 0)
                    const oldest = dates.length && Math.min(...dates) > 0 ? Math.min(...dates) : 0
                    const days = oldest ? (Date.now() - oldest) / 86400000 : 0
                    return oldest ? (
                      <p className={`text-xs ${days > 120 ? 'font-bold text-amber-600' : 'text-slate-400'}`}>
                        در گدام: {ageLabel(oldest)}
                      </p>
                    ) : null
                  })()}
                </div>
              </button>
              {expandedProductId === p.id && (
                <div className="inventory-product-details">
                  {earlierSuppliers.length > 0 && (
                    <p className="mb-2 break-words text-sm text-slate-600">
                      تأمین‌کنندگان قبلی: {earlierSuppliers.join('، ')}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-1">
                    {vs.map((v) => (
                      <button
                        key={v.id}
                        onClick={() => setAdjusting({ v, p })}
                        className={`rounded-lg px-2 py-1 text-xs ${
                          v.stockQty <= 0 ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {[v.size, v.color].filter(Boolean).join(' ') || 'موجودی'}: {fmtNum(v.stockQty)}
                        {v.stockQty <= 0 ? ' · تمام' : ''}
                        <span className="block font-bold">
                          {v.purchasePrice > 0 ? `خرید فی جوره: ${fmtMoney(v.purchasePrice)}` : 'قیمت خرید ثبت نشده'}
                        </span>
                      </button>
                    ))}
                  </div>
                  <button onClick={() => setEditing(p)} className="mt-2 text-sm font-bold text-teal-700">
                    ویرایش مشخصات جنس
                  </button>
                </div>
              )}
            </Card>
          )
        })}
      </section>

      {showWizard && (
        <StockCartonWizard
          onClassic={(d) => {
            setShowWizard(false)
            setDraft(d)
            setEditing('new')
          }}
          onClose={() => setShowWizard(false)}
        />
      )}
      {editing && (
        <ProductModal
          product={editing === 'new' ? null : editing}
          variants={editing === 'new' ? [] : (byProduct.get(editing.id!) ?? [])}
          allProducts={products ?? []}
          draft={editing === 'new' ? draft : null}
          onClose={() => {
            setEditing(null)
            setDraft(null)
          }}
        />
      )}
      {adjusting && <AdjustModal variant={adjusting.v} product={adjusting.p} onClose={() => setAdjusting(null)} />}
      {showReorder && (
        <ReorderModal
          onClose={() => {
            setShowReorder(false)
            onReorderClosed?.()
          }}
        />
      )}
      {showStocktake && <StocktakeModal onClose={() => setShowStocktake(false)} />}
      {showMerge && <MergeProductsModal onClose={() => setShowMerge(false)} />}
    </div>
  )
}
