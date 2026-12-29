import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { accessFlags, db } from '../../db'
import { Field, inputCls, Modal, PrimaryBtn } from '../../components/ui'
import { payableLimit } from '../../lib/fixedExpenses'
import { fmtMoney, toLatinDigits } from '../../lib/format'
import { isRent, offsetRent, rentDebtors } from '../../lib/rentOffset'

type Anchor = { contractUuid: string } | { debtorUuid: string }

export default function RentOffsetButton(props: Anchor) {
  const [open, setOpen] = useState(false)
  if (accessFlags.readOnly || accessFlags.isStaff) return null
  return <>
    <button type="button" className="party-action col-span-2 w-full" onClick={() => setOpen(true)}>
      {'contractUuid' in props ? 'انتقال از قرض‌ها' : 'انتقال به کرایه'}
    </button>
    {open && <RentOffsetForm anchor={props} close={() => setOpen(false)} />}
  </>
}

function RentOffsetForm({ anchor, close }: { anchor: Anchor; close: () => void }) {
  const [source, setSource] = useState('debtorUuid' in anchor ? anchor.debtorUuid : '')
  const [target, setTarget] = useState('contractUuid' in anchor ? anchor.contractUuid : '')
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const people = useLiveQuery(rentDebtors, [])
  const contracts = useLiveQuery(() => db.suppliers.filter(s => isRent(s) && !!s.uuid && payableLimit(s) > 0).toArray(), [])
  const person = people?.find(p => p.uuid === source)
  const rent = contracts?.find(s => s.uuid === target)
  const digits = toLatinDigits(value.trim())
  const amount = /^(?:[0-9]+|[0-9]{1,3}(?:[,،٬][0-9]{3})+)$/.test(digits) ? Number(digits.replace(/[,،٬]/g, '')) : 0
  const remaining = rent ? payableLimit(rent) : 0
  const max = Math.min(person?.outstanding ?? 0, remaining)
  const valid = Number.isSafeInteger(amount) && amount > 0 && amount <= max
  const reset = () => { setError(''); setValue(''); setNote('') }

  return <Modal title="انتقال قرض به کرایه" onClose={close}>
    <p className="mb-3 text-sm leading-6">برای پول یا کفشی که قبلاً به قرض نوشته‌اید. این مبلغ از طلب ما و از باقی کرایه کم می‌شود. صندوق، گدام و مفاد فروش تغییر نمی‌کند.</p>
    {!people || !contracts ? <p role="status">در حال خواندن حساب‌ها…</p>
      : !people.length ? <p>از مشتری یا قرض‌دهنده طلبی باقی نمانده است.</p>
      : !contracts.length ? <p>قرارداد کرایه با باقی پرداخت پیدا نشد. در بخش «کرایه» قرارداد را بررسی کنید.</p>
      : <>
        {'contractUuid' in anchor && <>
          <Field label="جستجوی شخص">
            <input className={inputCls} placeholder="نام یا شمارهٔ تماس" value={query}
              onChange={e => { setQuery(e.target.value); setSource(''); reset() }} />
          </Field>
          <Field label="حساب قرض">
            <select className={inputCls} aria-label="حساب قرض" value={source} onChange={e => { setSource(e.target.value); reset() }}>
              <option value="">شخص را انتخاب کنید</option>
              {people.filter(p => toLatinDigits(p.name + ' ' + (p.phone ?? '')).includes(toLatinDigits(query.trim()))).map(p =>
                <option key={p.uuid} value={p.uuid}>{p.name} · {p.type === 'customer' ? 'مشتری' : 'قرض‌دهنده'} {p.phone} · {fmtMoney(p.outstanding)}</option>)}
            </select>
          </Field>
        </>}
        {'debtorUuid' in anchor && <Field label="قرارداد کرایه">
          <select className={inputCls} aria-label="قرارداد کرایه" value={target} onChange={e => { setTarget(e.target.value); reset() }}>
            <option value="">صاحب و محل را انتخاب کنید</option>
            {contracts.map(s => <option key={s.uuid} value={s.uuid}>{s.name} · {fmtMoney(payableLimit(s))}</option>)}
          </select>
        </Field>}
        {person && rent && <>
          <div className="mb-3 break-words rounded-xl bg-[var(--action-tint)] p-3 text-sm leading-7">
            <p>طلب از {person.name} · {fmtMoney(person.outstanding)}</p>
            <p>{rent.name} · باقی {fmtMoney(remaining)}</p>
          </div>
          {person.name.trim() !== rent.fixedContract?.payee.trim() &&
            <p className="mb-3 text-sm font-bold text-amber-800">نام شخص با نام صاحب ملک فرق دارد. پیش از تأیید هر دو حساب را بررسی کنید.</p>}
          <Field label="مبلغ انتقال به افغانی">
            <input className={inputCls} inputMode="numeric" value={value} onChange={e => { setValue(e.target.value); setError('') }} />
          </Field>
          <button type="button" className="mb-2 text-sm font-bold text-[var(--action)]" onClick={() => { setValue(String(max)); setError('') }}>
            تمام مبلغ قابل انتقال · {fmtMoney(max)}
          </button>
          <Field label="یادداشت یا شمارهٔ فاکتور (اختیاری)"><input className={inputCls} value={note} onChange={e => setNote(e.target.value)} /></Field>
          {valid ? <div className="mb-3 text-sm font-bold leading-7" aria-live="polite">
            <p>باقی قرض پس از انتقال · {fmtMoney(person.outstanding - amount)}</p>
            <p>باقی کرایه پس از انتقال · {fmtMoney(remaining - amount)}</p>
          </div> : value && <p role="alert" className="mb-3 text-sm text-red-700">مبلغ به افغانی کامل و از ۱ تا {fmtMoney(max)} باشد.</p>}
          <PrimaryBtn disabled={!valid} onClick={async () => {
            if (!valid || !confirm(fmtMoney(amount) + ' از طلب ما از ' + person.name + ' بابت ' + rent.name + ' حساب شود؟')) return
            try { await offsetRent(person, rent, amount, note); close() }
            catch (err) { setError(err instanceof Error ? err.message : String(err)) }
          }}>تأیید انتقال به کرایه</PrimaryBtn>
        </>}
      </>}
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
  </Modal>
}
