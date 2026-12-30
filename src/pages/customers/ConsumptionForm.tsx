import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Customer } from '../../db'
import { Field, inputCls, Modal, PrimaryBtn } from '../../components/ui'
import { receiveConsumption } from '../../lib/consumption'
import { wholeAmount } from '../../lib/debtFollowUp'
import { hasUnlistedOwnerShare } from '../../lib/ops'
import { participatesOn } from '../../lib/shareSchedule'
import { fmtMoney } from '../../lib/format'

export default function ConsumptionForm({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const [type, setType] = useState<'home' | 'business'>()
  const [item, setItem] = useState('')
  const [value, setValue] = useState('')
  const [owner, setOwner] = useState('')
  const [error, setError] = useState('')
  const partners = useLiveQuery(() => db.suppliers.filter(p => !p.deleted && p.kind === 'partner').toArray(), [])
  const amount = wholeAmount(value)
  const valid = amount > 0 && amount <= customer.balance
  const needOwner = type === 'home' && !!partners?.length
  const partner = owner === 'owner' ? null : partners?.find(p => p.uuid === owner)
  return <Modal title="جنس مصرفی بابت قرض" onClose={onClose}>
    <p className="mb-3 font-bold">{customer.name} · باقی قرض {fmtMoney(customer.balance)}</p>
    <Field label="نام و مقدار جنس"><input className={inputCls} value={item} maxLength={160}
      placeholder="مثلاً یک بوری برنج" onChange={e => setItem(e.target.value)} /></Field>
    <Field label="قیمت توافقی مجموع به افغانی"><input className={inputCls} inputMode="numeric"
      value={value} onChange={e => setValue(e.target.value)} /></Field>
    {value && !valid && <p role="alert" className="text-red-700">قیمت را از یک افغانی تا باقی قرض بنویسید.</p>}
    <div className="segmented mb-3">
      <button aria-pressed={type === 'business'} onClick={() => setType('business')}>مصرف دکان</button>
      <button aria-pressed={type === 'home'} onClick={() => setType('home')}>مصرف خانه</button>
    </div>
    {needOwner && <Field label="از سهم کی کم شود؟">
      <select className={inputCls} value={owner} onChange={e => setOwner(e.target.value)}>
        <option value="">انتخاب کنید</option>
        {partners?.filter(p => participatesOn(p, Date.now())).map(p => <option key={p.uuid} value={p.uuid}>{p.name}</option>)}
        {partners && hasUnlistedOwnerShare(partners, Date.now()) && <option value="owner">مالک ثبت‌نشده</option>}
      </select>
    </Field>}
    <div className="mb-3 rounded-xl bg-[var(--action-tint)] p-3 text-sm leading-7">
      {valid && <p className="font-bold">باقی قرض پس از ثبت · {fmtMoney(customer.balance - amount)}</p>}
      {type && <p>{type === 'home' ? 'برداشت خانه است و از مفاد تجارت کم نمی‌شود.' : 'از مفاد تجارت کم می‌شود.'}</p>}
      <p>صندوق و گدام تغییر نمی‌کنند. این جنس را دوباره در مصارف یا رسید نقدی ثبت نکنید.</p>
    </div>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    <PrimaryBtn disabled={!type || !valid || !item.trim() || !partners || (needOwner && partner === undefined)}
      onClick={async () => {
        if (!type || !confirm(item.trim() + ' · ' + fmtMoney(amount) + ' از قرض ' + customer.name + ' کم شود؟')) return
        try {
          await receiveConsumption(customer, item, amount, type, type === 'home' ? partner : undefined)
          onClose()
        } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
      }}>ثبت جنس و کسر از قرض</PrimaryBtn>
  </Modal>
}
