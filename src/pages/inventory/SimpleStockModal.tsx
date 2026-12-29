import { useState } from 'react'
import { Field, inputCls, Modal, PrimaryBtn } from '../../components/ui'
import DuplicateNameHint from '../../components/DuplicateNameHint'
import { fmtMoney, toLatinDigits } from '../../lib/format'
import { addSimpleOpening, type SimpleStock } from '../../lib/simpleStock'
import ProductPhotoPicker from './ProductPhotoPicker'

function positiveNumber(input: string) {
  const digits = toLatinDigits(input.trim())
  if (!/^(?:\d+|\d{1,3}(?:[,٬]\d{3})+)$/.test(digits)) return 0
  const n = Number(digits.replace(/[,٬]/g, ''))
  return Number.isSafeInteger(n) && n > 0 ? n : 0
}

export default function SimpleStockModal({ initialName = '', onPurchase, onDetailed, onClose }: {
  initialName?: string
  onPurchase?: (item: SimpleStock) => void
  onDetailed?: (values: { name: string; photo?: string; cost: string; retail: string; wholesale: string }) => void
  onClose: () => void
}) {
  const [name, setName] = useState(initialName)
  const [qty, setQty] = useState('')
  const [cost, setCost] = useState('')
  const [retail, setRetail] = useState('')
  const [wholesale, setWholesale] = useState('')
  const [photo, setPhoto] = useState<string>()
  const [error, setError] = useState('')
  const total = positiveNumber(qty) * positiveNumber(cost)
  const save = async () => {
    const item = { name: name.trim(), qty: positiveNumber(qty), cost: positiveNumber(cost), photo,
      retail: positiveNumber(retail), wholesale: positiveNumber(wholesale.trim() || retail) }
    if (!item.name) return setError('نام جنس را بنویسید.')
    if (!item.qty) return setError('تعداد جوره باید عدد صحیح و بیشتر از صفر باشد.')
    if (!item.cost || !item.retail || !item.wholesale || !Number.isSafeInteger(total)) return setError('قیمت‌ها را به افغانی، عدد صحیح و بیشتر از صفر بنویسید.')
    try {
      if (onPurchase) onPurchase(item)
      else await addSimpleOpening(item)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ثبت جنس ممکن نشد.')
    }
  }
  return <Modal title="ثبت سادهٔ جنس" onClose={onClose}>
    {onDetailed && <button type="button" className="party-action mb-3 min-h-11 w-full"
      onClick={() => onDetailed({ name, photo, cost, retail, wholesale })}>ثبت با سایز و رنگ یا کارتن</button>}
    <p className="mb-3 text-sm leading-6 text-[var(--text-secondary)]">
      {onPurchase ? 'با ثبت خرید، این جنس به تعداد مجموع جوره ثبت می‌شود.' :
        'برای موجودی اولیه است. اگر خرید تازه دارید، آن را در «خرید جدید» ثبت کنید.'}
    </p>
    <Field label="نام جنس *"><input className={inputCls} value={name} onChange={e => setName(e.target.value)} /></Field>
    <DuplicateNameHint name={name} />
    <div className="grid grid-cols-2 gap-2">
      <Field label="تعداد مجموع جوره *"><input className={inputCls} inputMode="numeric" value={qty} onChange={e => setQty(e.target.value)} /></Field>
      <Field label="خرید فی جوره *"><input className={inputCls} inputMode="numeric" value={cost} onChange={e => setCost(e.target.value)} /></Field>
      <Field label="قیمت پرچون *"><input className={inputCls} inputMode="numeric" value={retail} onChange={e => setRetail(e.target.value)} /></Field>
      <Field label="قیمت عمده"><input className={inputCls} inputMode="numeric" value={wholesale} placeholder="مثل پرچون" onChange={e => setWholesale(e.target.value)} /></Field>
    </div>
    {onDetailed && <ProductPhotoPicker photo={photo} onChange={setPhoto} />}
    {total > 0 && <p className="mb-3 rounded-xl bg-[var(--action-tint)] p-3 font-bold">ارزش خرید · {fmtMoney(total)}</p>}
    {error && <p role="alert" className="mb-2 text-sm text-red-700">{error}</p>}
    <PrimaryBtn onClick={save}>{onPurchase ? 'افزودن به خرید' : 'ثبت موجودی اولیه'}</PrimaryBtn>
  </Modal>
}
