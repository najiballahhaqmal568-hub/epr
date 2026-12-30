import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Customer } from '../../db'
import { promiseInput, promiseTimestamp } from '../../lib/paymentPromise'
import { toLatinDigits } from '../../lib/format'
import { isPhoneSearch, phoneKey } from '../../lib/customerContact'
import { Modal, Field, inputCls, PrimaryBtn } from '../../components/ui'
import PromiseDateField, { usePromiseDate } from './PromiseDateField'

type Checkout = {
  search: string
  credit: boolean
  promise: string
  select: (customer: Customer, terms?: { bookPage: string; promise: string }) => void
}

export function CustomerModal({
  customer, defaultType, onClose, onCreated, checkout
}: {
  customer: Customer | null
  defaultType?: 'retail' | 'wholesale'
  onClose: () => void
  onCreated?: (c: Customer) => void
  checkout?: Checkout
}) {
  const search = checkout?.search.trim() ?? ''
  const [name, setName] = useState(customer?.name ?? (isPhoneSearch(search) ? '' : search))
  const [phone, setPhone] = useState(customer?.phone ?? (isPhoneSearch(search) ? search : ''))
  const [fatherName, setFatherName] = useState(customer?.fatherName ?? '')
  const [area, setArea] = useState(customer?.area ?? '')
  const [shopkeeper, setShopkeeper] = useState(!!customer?.shopkeeper)
  const [address, setAddress] = useState(customer?.address ?? '')
  const [note, setNote] = useState(customer?.note ?? '')
  const [type, setType] = useState(customer?.type ?? defaultType ?? 'retail')
  const [family, setFamily] = useState(customer?.family ?? '')
  const [flag, setFlag] = useState<'good' | 'bad' | ''>(customer?.flag ?? '')
  const [limit, setLimit] = useState(String(customer?.creditLimit ?? ''))
  const digits = toLatinDigits(limit.trim())
  const creditLimit = digits ? Number(digits.replace(/[,٬]/g, '')) : null
  const invalidLimit = creditLimit !== null && (!/^(?:\d+|\d{1,3}(?:[,٬]\d{3})+)$/.test(digits) || !Number.isSafeInteger(creditLimit))
  const [bookPage, setBookPage] = useState('')
  const originalPromise = customer?.promiseDate ? promiseInput(customer.promiseDate) : ''
  const promise = usePromiseDate(checkout?.promise ?? originalPromise)
  const showPromise = checkout?.credit || (customer && customer.balance > 0)
  const [sharedPhone, setSharedPhone] = useState(false)
  const [error, setError] = useState('')
  const contacts = useLiveQuery(() => db.customers.filter(c => !c.deleted).toArray(), [])
  const areas = [...new Set(contacts?.map(c => c.area?.trim()).filter(Boolean))]
  const families = [...new Set(contacts?.map(c => c.family?.trim()).filter(Boolean))]
  const key = phoneKey(phone)
  const duplicates = key ? contacts?.filter(c => c.id !== customer?.id && phoneKey(c.phone) === key) ?? [] : []
  const needsConfirmation = duplicates.length > 0 && key !== phoneKey(customer?.phone)

  async function save() {
    const data = {
      name: name.trim(), phone: phone.trim(), fatherName: fatherName.trim(),
      area: area.trim(), shopkeeper, address: address.trim(), note: note.trim(), type,
      family: family.trim() || undefined,
      flag: flag || null,
      creditLimit,
      // A new sale's page and promise belong to the invoice until checkout succeeds.
      ...(customer && showPromise && promise.value !== originalPromise ? {
        promiseDate: promise.value ? promiseTimestamp(promise.value) : undefined, promiseSetAt: Date.now()
      } : {})
    }
    try {
      if (customer?.id) await db.customers.update(customer.id, data)
      else {
        const profile = { ...data, balance: 0, createdAt: Date.now() }
        const id = await db.customers.add(profile)
        const created = { ...profile, id }
        if (checkout) checkout.select(created, checkout.credit ? { bookPage: bookPage.trim(), promise: promise.value } : undefined)
        else onCreated?.(created)
      }
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'مشخصات مشتری ذخیره نشد.')
    }
  }

  return (
    <Modal title={customer ? 'ویرایش مشتری' : 'مشتری جدید'} onClose={onClose}>
      {checkout && <p className="mb-3 text-sm text-[var(--text-secondary)]">تنها نام ضروری است. باقی مشخصات اختیاری است.</p>}
      <Field label="نام و تخلص *">
        <input className={inputCls} required value={name} onChange={e => setName(e.target.value)} />
      </Field>
      <Field label="شمارهٔ تیلفون">
        <input className={inputCls} dir="ltr" inputMode="tel" value={phone} onChange={e => {
          setPhone(e.target.value)
          setSharedPhone(false)
        }} />
      </Field>
      {needsConfirmation && <div className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
        <p role="alert" className="font-bold">این شماره قبلاً ثبت شده است.</p>
        {duplicates.map(c => checkout ?
          <button key={c.id} type="button" className="my-1 min-h-11 w-full rounded-lg bg-white px-2 text-right font-bold"
            onClick={() => { checkout.select(c); onClose() }}>انتخاب حساب {c.name} {c.fatherName && ' · فرزند ' + c.fatherName}</button> :
          <p key={c.id}>{c.name}</p>)}
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={sharedPhone} onChange={e => setSharedPhone(e.target.checked)} />
          این شماره مشترک است. حساب جدا می‌خواهم.
        </label>
      </div>}
      <Field label="نام پدر">
        <input className={inputCls} value={fatherName} onChange={e => setFatherName(e.target.value)} />
      </Field>
      <Field label="منطقه">
        <input className={inputCls} value={area} maxLength={80} list="customer-areas" placeholder="مثلاً کارته چهار" onChange={e => setArea(e.target.value)} />
        <datalist id="customer-areas">{areas.map(a => <option key={a} value={a} />)}</datalist>
      </Field>
      <label className="mb-2 flex min-h-11 items-center gap-2 text-sm font-bold">
        <input type="checkbox" checked={shopkeeper} onChange={e => setShopkeeper(e.target.checked)} /> مشتری دوکاندار است
      </label>
      <Field label="آدرس">
        <input className={inputCls} value={address} onChange={e => setAddress(e.target.value)} />
      </Field>
      <Field label="نام خانواده">
        <input className={inputCls} value={family} onChange={e => setFamily(e.target.value)} list="family-list" placeholder="مثلاً خانوادهٔ حاجی کریم" />
        <datalist id="family-list">
          {families.map(f => <option key={f} value={f} />)}
        </datalist>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="نوع مشتری">
          <select aria-label="نوع مشتری" className={inputCls} value={type} onChange={e => setType(e.target.value as Customer['type'])}>
            <option value="retail">پرچون</option>
            <option value="wholesale">عمده</option>
          </select>
        </Field>
        <Field label="نشان مشتری">
          <select aria-label="نشان مشتری" className={inputCls} value={flag} onChange={e => setFlag(e.target.value as typeof flag)}>
            <option value="">عادی</option>
            <option value="good">⭐ خوب</option>
            <option value="bad">⚠️ احتیاط</option>
          </select>
        </Field>
      </div>
      <Field label="حد قرض به افغانی (اختیاری)">
        <input className={inputCls} inputMode="numeric" value={limit} onChange={e => setLimit(e.target.value)}
          aria-invalid={invalidLimit} placeholder="بدون حد" />
      </Field>
      {invalidLimit ? <p role="alert" className="mb-2 text-sm text-red-700">حد قرض باید عدد صحیح و غیرمنفی باشد.</p> :
        <p className="-mt-1 mb-3 text-xs leading-5 text-[var(--text-secondary)]">خالی بگذارید تا حد نداشته باشد. با صفر، برای هر قرض هشدار می‌گیرید.</p>}
      <Field label="یادداشت">
        <textarea rows={2} className={inputCls} value={note} onChange={e => setNote(e.target.value)} />
      </Field>
      {checkout?.credit && <Field label="صفحهٔ دفتر">
        <input className={inputCls} value={bookPage} onChange={e => setBookPage(e.target.value)} placeholder="مثلاً ۱۲ یا ۱۲/الف" />
      </Field>}
      {showPromise && <PromiseDateField promise={promise} />}
      {checkout ? <p className="mb-3 text-sm text-[var(--text-secondary)]">با ذخیره، مشتری انتخاب می‌شود. قرض فقط با ثبت فروش حساب می‌شود.</p> :
        !customer && <p className="mb-3 rounded-xl bg-slate-50 p-2.5 text-xs text-slate-500">
          برای ثبت قرض قبلی، پس از ذخیره در حساب مشتری «قرض قبلی» را بزنید.
        </p>}
      {error && <p role="alert" className="mb-2 text-red-700">{error}</p>}
      <PrimaryBtn disabled={!name.trim() || invalidLimit || Boolean(key && !contacts) || (needsConfirmation && !sharedPhone) || Boolean(showPromise && promise.invalid)}
        onClick={save}>
        {checkout ? 'ذخیره و انتخاب' : 'ذخیره'}
      </PrimaryBtn>
    </Modal>
  )
}

export default CustomerModal
