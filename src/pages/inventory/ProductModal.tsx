import DuplicateNameHint from '../../components/DuplicateNameHint'
import { useSubmitOnce } from '../../lib/useSubmitOnce'
import ProductPhotoPicker from './ProductPhotoPicker'
import { useState } from 'react'
import { db, type Product, type Variant } from '../../db'
import { addVariant, deleteProduct, deleteVariants, setOpeningStock, setPurchaseCost } from '../../lib/ops'
import { fmtNum, fmtMoney, parseNum } from '../../lib/format'
import { Modal, Field, inputCls, PrimaryBtn } from '../../components/ui'
import { emptyVariant, type VariantForm, type ProductDraft } from './helpers'
import { DEFAULT_PAIRS_PER_CARTON, DEFAULT_REORDER_CARTONS, pairsPerCartonOf, reorderCartonsOf } from '../../lib/reorder'

export function ProductModal({
  product,
  variants,
  allProducts,
  draft,
  onClose
}: {
  product: Product | null
  variants: Variant[]
  allProducts: Product[]
  /** آنچه در ویزارد کارتنی نوشته شده بود — تا دوباره نوشتن لازم نباشد */
  draft?: ProductDraft | null
  onClose: () => void
}) {
  const simpleRow = (form: VariantForm) => !!form.id && variants.some(v => v.id === form.id && !v.size && !v.color)
  const simple = variants.length === 1 && !variants[0].size && !variants[0].color
  const [name, setName] = useState(product?.name ?? draft?.name ?? '')
  const submit = useSubmitOnce()
  const [brand, setBrand] = useState(product?.brand ?? draft?.brand ?? '')
  const [category, setCategory] = useState(product?.category ?? '')
  const [photo, setPhoto] = useState<string | undefined>(product?.photo ?? draft?.photo)
  const [forms, setForms] = useState<VariantForm[]>(
    variants.length
      ? variants.map((v) => ({
          id: v.id,
          size: v.size,
          color: v.color,
          purchasePrice: String(v.purchasePrice),
          retailPrice: String(v.retailPrice),
          wholesalePrice: String(v.wholesalePrice),
          stockQty: String(v.stockQty),
          lowStock: String(v.lowStock),
          cartonQty: String(
            product?.carton?.items.find((it) => it.size === v.size && it.color === v.color)?.qty ?? ''
          )
        }))
      : [
          {
            ...emptyVariant(),
            color: draft?.color ?? '',
            purchasePrice: draft?.purchasePrice ?? '',
            retailPrice: draft?.retailPrice ?? '',
            wholesalePrice: draft?.wholesalePrice ?? ''
          }
        ]
  )
  const [cartonPrice, setCartonPrice] = useState(product?.carton?.price ? String(product.carton.price) : '')
  const [pairsPerCarton, setPairsPerCarton] = useState(
    String(product ? pairsPerCartonOf(product) : DEFAULT_PAIRS_PER_CARTON)
  )
  const [reorderCartons, setReorderCartons] = useState(
    String(product ? reorderCartonsOf(product) : DEFAULT_REORDER_CARTONS)
  )
  const [showBulk, setShowBulk] = useState(false)
  const [bulkFrom, setBulkFrom] = useState('')
  const [bulkTo, setBulkTo] = useState('')
  const [bulkColor, setBulkColor] = useState('')
  const [bulkCost, setBulkCost] = useState('')
  const [bulkRetail, setBulkRetail] = useState('')
  const [bulkWholesale, setBulkWholesale] = useState('')
  const [error, setError] = useState('')

  function addBulkSizes() {
    const from = parseNum(bulkFrom)
    const to = parseNum(bulkTo)
    if (from <= 0 || to < from) return setError('سایز شروع و پایان را درست بنویسید')
    if (to - from > 30) return setError('حداکثر ۳۰ سایز یکجا')
    const rows: VariantForm[] = []
    for (let s = from; s <= to; s++) {
      rows.push({
        size: String(s),
        color: bulkColor.trim(),
        purchasePrice: bulkCost,
        retailPrice: bulkRetail,
        wholesalePrice: bulkWholesale || bulkRetail,
        stockQty: '0',
        lowStock: '2',
        cartonQty: ''
      })
    }
    // ردیف خالی اول را کنار بزن
    setForms((fs) => [...fs.filter((f) => f.size.trim() || f.id), ...rows])
    setShowBulk(false)
    setError('')
  }

  const brands = [...new Set(allProducts.map((p) => p.brand).filter(Boolean))] as string[]
  const categories = [...new Set(allProducts.map((p) => p.category).filter(Boolean))] as string[]

  const setForm = (i: number, patch: Partial<VariantForm>) =>
    setForms((fs) => fs.map((f, j) => (j === i ? { ...f, ...patch } : f)))

  // اگر شماره‌بندی داخل کارتن نوشته شده، ظرفیت باید دقیقاً مجموع همان شماره‌بندی باشد؛
  // دو عدد جدا برای یک کارتن می‌تواند هشدار خرید را غلط کند.
  const cartonCompositionPairs = forms.reduce(
    (sum, form) => sum + (form.size.trim() ? parseNum(form.cartonQty) : 0),
    0
  )
  const effectivePairsPerCarton = cartonCompositionPairs > 0 ? cartonCompositionPairs : parseNum(pairsPerCarton)

  async function save() {
    if (!name.trim()) return setError('نام بوت را بنویسید')
    const valid = forms.filter((f) => f.size.trim() || simpleRow(f))
    if (simple && !Number.isSafeInteger(parseNum(forms[0].stockQty))) return setError('تعداد جوره باید عدد صحیح باشد.')
    if (!valid.length) return setError('حداقل یک سایز اضافه کنید')
    if (effectivePairsPerCarton <= 0) return setError('تعداد جفت در هر کارتن را درست بنویسید')
    if (parseNum(reorderCartons) <= 0) return setError('حد خرید مجدد کارتنی را درست بنویسید')
    // جنسی که موجودی دارد باید قیمت خرید داشته باشد — وگرنه در ارزش گدام،
    // در دارایی خالص و در مفاد صفر حساب می‌شود و کسی خبردار نمی‌شود.
    const noCost = valid.find((f) => parseNum(f.stockQty) > 0 && parseNum(f.purchasePrice) <= 0)
    if (noCost)
      return setError(`سایز ${noCost.size} موجودی دارد ولی قیمت خرید ندارد — بدون آن، ارزش گدام و مفاد غلط می‌شود`)
    try {
      let productId = product?.id
      // سایزی که از فرم برداشته شد: پیش از هر نوشتن بررسی می‌شود تا رد شدنش نیمهٔ فرم را ذخیره نکند
      const keptIds = new Set(valid.map((f) => f.id).filter(Boolean))
      await deleteVariants(variants.filter((v) => !keptIds.has(v.id)).map((v) => v.id!))
      const cartonItems = valid
        .filter((f) => parseNum(f.cartonQty) > 0)
        .map((f) => ({ size: f.size.trim(), color: f.color.trim(), qty: parseNum(f.cartonQty) }))
      const carton = cartonItems.length
        ? { ...(parseNum(cartonPrice) > 0 ? { price: parseNum(cartonPrice) } : {}), items: cartonItems }
        : undefined
      const pData = {
        name: name.trim(),
        brand: brand.trim(),
        category: category.trim(),
        photo,
        carton,
        pairsPerCarton: Math.round(effectivePairsPerCarton),
        reorderAtCartons: Math.round(parseNum(reorderCartons))
      }
      if (productId) await db.products.update(productId, pData)
      else productId = (await db.products.add({ ...pData, createdAt: Date.now() })) as number


      for (const f of valid) {
        const data = {
          productId: productId!,
          size: f.size.trim(),
          color: f.color.trim(),
          purchasePrice: parseNum(f.purchasePrice),
          retailPrice: parseNum(f.retailPrice),
          wholesalePrice: parseNum(f.wholesalePrice),
          stockQty: parseNum(f.stockQty),
          lowStock: parseNum(f.lowStock)
        }
        if (f.id) {
          const { stockQty, purchasePrice, ...rest } = data
          await db.variants.update(f.id, rest)
          // موجودی و قیمت خرید هر دو با سند عوض می‌شوند، نه با نوشتنِ مستقیمِ عدد —
          // وگرنه دفعهٔ بعد که قیمت از روی اسناد بازسازی شود، تغییر پاک می‌گردد
          await setOpeningStock(f.id, stockQty, name.trim())
          await setPurchaseCost(f.id, purchasePrice, name.trim())
        } else {
          await addVariant(data, name.trim())
        }
      }
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  async function remove() {
    if (!product?.id) return
    if (!confirm('این بوت و همه سایزهای آن حذف شود؟')) return
    try {
      await deleteProduct(product.id)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <Modal title={product ? 'ویرایش بوت' : 'بوت جدید'} onClose={onClose}>
      <section aria-label="مشخصات اصلی" className="product-form-section">
        <ProductPhotoPicker photo={photo} onChange={setPhoto} />

        <Field label="نام بوت *">
        <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="مثلاً بوت چرمی مردانه" />
        </Field>
        <DuplicateNameHint name={name} ignoreId={product?.id} />
        <div className="grid grid-cols-2 gap-2">
        <Field label="برند">
          <input className={inputCls} value={brand} onChange={(e) => setBrand(e.target.value)} list="brand-list" />
          <datalist id="brand-list">
            {brands.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </Field>
        <Field label="کتگوری">
          <input className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)} list="category-list" placeholder="مردانه / زنانه / اطفال" />
          <datalist id="category-list">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        </div>
      </section>

      <section aria-label="سایزها، رنگ‌ها و قیمت‌ها" className="product-form-section">
      <p className="mb-2 font-bold text-slate-700">{simple ? 'تعداد و قیمت فی جوره' : 'سایزها و رنگ‌ها'}</p>
      {forms.map((f, i) => (
        <div key={i} className="mb-3 rounded-xl border border-slate-200 p-3">
          {f.id && variants.find((v) => v.id === f.id)?.sku && (
            <p className="mb-1 text-xs text-slate-400">کود: {variants.find((v) => v.id === f.id)!.sku}</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            {simpleRow(f) ? (!simple && <p>بدون سایز و رنگ</p>) : <>
            <Field label="سایز *">
              <input className={inputCls} value={f.size} onChange={(e) => setForm(i, { size: e.target.value })} placeholder="۴۲" />
            </Field>
            <Field label="رنگ">
              <input className={inputCls} value={f.color} onChange={(e) => setForm(i, { color: e.target.value })} placeholder="سیاه" />
            </Field>
            </>}
            <Field label="قیمت خرید">
              <input className={inputCls} inputMode="numeric" value={f.purchasePrice} onChange={(e) => setForm(i, { purchasePrice: e.target.value })} />
            </Field>
            <Field label="تعداد موجود">
              <input className={inputCls} inputMode="numeric" value={f.stockQty} onChange={(e) => setForm(i, { stockQty: e.target.value })} />
            </Field>
            <Field label="قیمت پرچون">
              <input className={inputCls} inputMode="numeric" value={f.retailPrice} onChange={(e) => setForm(i, { retailPrice: e.target.value })} />
            </Field>
            <Field label="قیمت عمده">
              <input className={inputCls} inputMode="numeric" value={f.wholesalePrice} onChange={(e) => setForm(i, { wholesalePrice: e.target.value })} />
            </Field>
            {!simpleRow(f) && <Field label="در هر کارتن (اختیاری)">
              <input className={inputCls} inputMode="numeric" value={f.cartonQty} onChange={(e) => setForm(i, { cartonQty: e.target.value })} placeholder="۰" />
            </Field>}
          </div>
          {forms.length > 1 && (
            <button className="text-sm text-red-600" onClick={() => setForms((fs) => fs.filter((_, j) => j !== i))}>
              حذف این سایز
            </button>
          )}
        </div>
      ))}
      {!simple && <button
        className="mb-2 w-full rounded-xl border border-dashed border-teal-600 py-2 text-teal-700"
        onClick={() => setForms((fs) => [...fs, emptyVariant()])}
      >
        ＋ افزودن سایز دیگر
      </button>}
      </section>

      <section aria-label="تنظیم خرید مجدد و کارتن" className="product-form-section">
      <div className="mb-4 rounded-xl bg-red-50 p-3">
        <p className="mb-2 text-sm font-bold text-red-800">⚠️ حد خرید مجدد برای کل جنس</p>
        <div className="grid grid-cols-2 gap-2">
          <Field label="هر کارتن چند جفت؟">
            <input
              className={inputCls}
              inputMode="numeric"
              value={cartonCompositionPairs > 0 ? String(cartonCompositionPairs) : pairsPerCarton}
              disabled={cartonCompositionPairs > 0}
              onChange={(e) => setPairsPerCarton(e.target.value)}
              placeholder="۱۲"
            />
          </Field>
          <Field label="در چند کارتن هشدار بدهد؟">
            <input className={inputCls} inputMode="numeric" value={reorderCartons} onChange={(e) => setReorderCartons(e.target.value)} placeholder="۱" />
          </Field>
        </div>
        <p className="text-xs text-slate-500">
          {cartonCompositionPairs > 0
            ? `از شماره‌بندی داخل کارتن حساب شد: ${fmtNum(cartonCompositionPairs)} جفت.`
            : simple ? 'حد خرید مجدد از تعداد مجموع جوره حساب می‌شود.' : 'همهٔ رنگ‌ها و سایزهای این جنس یکجا حساب می‌شود. پیش‌فرض: یک کارتن ۱۲ جفتی.'}
        </p>
      </div>
      {simple ? null : !showBulk ? (
        <button
          className="mb-4 w-full rounded-xl border border-dashed border-amber-500 py-2 text-amber-700"
          onClick={() => setShowBulk(true)}
        >
          ⚡ افزودن چند سایز یکجا (مثلاً ۴۰ تا ۴۴)
        </button>
      ) : (
        <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50/50 p-3">
          <p className="mb-2 text-sm font-bold text-amber-800">برای هر سایز یک ردیف جدا ساخته می‌شود</p>
          <div className="grid grid-cols-2 gap-2">
            <Field label="از سایز *">
              <input className={inputCls} inputMode="numeric" value={bulkFrom} onChange={(e) => setBulkFrom(e.target.value)} placeholder="۴۰" />
            </Field>
            <Field label="تا سایز *">
              <input className={inputCls} inputMode="numeric" value={bulkTo} onChange={(e) => setBulkTo(e.target.value)} placeholder="۴۴" />
            </Field>
            <Field label="رنگ">
              <input className={inputCls} value={bulkColor} onChange={(e) => setBulkColor(e.target.value)} placeholder="خاکی" />
            </Field>
            <Field label="قیمت خرید">
              <input className={inputCls} inputMode="numeric" value={bulkCost} onChange={(e) => setBulkCost(e.target.value)} />
            </Field>
            <Field label="قیمت پرچون">
              <input className={inputCls} inputMode="numeric" value={bulkRetail} onChange={(e) => setBulkRetail(e.target.value)} />
            </Field>
            <Field label="قیمت عمده">
              <input className={inputCls} inputMode="numeric" value={bulkWholesale} onChange={(e) => setBulkWholesale(e.target.value)} />
            </Field>
          </div>
          <p className="mb-2 text-xs text-slate-500">بعد از ساخته شدن، تعداد موجود هر سایز را در ردیف خودش بنویسید.</p>
          <div className="flex gap-2">
            <button onClick={addBulkSizes} className="flex-1 rounded-xl bg-amber-600 py-2 text-sm font-bold text-white">
              بساز
            </button>
            <button onClick={() => setShowBulk(false)} className="rounded-xl bg-slate-200 px-4 py-2 text-sm font-bold text-slate-600">
              لغو
            </button>
          </div>
        </div>
      )}

      {(() => {
        const pairs = cartonCompositionPairs
        if (pairs <= 0) return null
        return (
          <div className="mb-4 rounded-xl bg-amber-50 p-3">
            <p className="mb-2 text-sm font-bold text-amber-800">📦 کارتن‌بندی: {fmtNum(pairs)} جوړه در هر کارتن</p>
            <Field label="قیمت عمده فی کارتن (اختیاری)">
              <input className={inputCls} inputMode="numeric" value={cartonPrice} onChange={(e) => setCartonPrice(e.target.value)} />
            </Field>
            <p className="text-xs text-slate-500">
              در خرید و فروش دکمهٔ «＋ یک کارتن» ظاهر می‌شود که همهٔ سایزها را با همین ترکیب اضافه می‌کند.
            </p>
          </div>
        )
      })()}
      </section>

      {error && <p role="alert" className="mb-2 text-sm text-red-600">{error}</p>}
      <PrimaryBtn onClick={() => void submit.run(save)} disabled={submit.busy}>ذخیره</PrimaryBtn>
      {product && (
        <button className="mt-3 w-full text-sm text-red-600" onClick={remove}>
          حذف بوت
        </button>
      )}
      {product && variants.length > 0 && (
        <p className="mt-3 text-xs text-slate-400">
          ارزش گدام این بوت: {fmtMoney(variants.reduce((s, v) => s + v.stockQty * v.purchasePrice, 0))}
        </p>
      )}
    </Modal>
  )
}

export default ProductModal
