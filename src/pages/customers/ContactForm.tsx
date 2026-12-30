import { useState } from 'react'
import type { Customer, DebtContact } from '../../db'
import { Field, inputCls, Modal, PrimaryBtn } from '../../components/ui'
import { channels, results, saveContact, wholeAmount } from '../../lib/debtFollowUp'
import { fmtMoney } from '../../lib/format'
import { promiseLabel, shopDay } from '../../lib/paymentPromise'
import { ContractDateField } from '../expenses/ContractDateField'
import PromiseDateField, { usePromiseDate } from './PromiseDateField'

export function ContactHistory({ customer }: { customer: Customer }) {
  if (!customer.contacts?.length) return null
  return <details className="surface mb-3 p-3 text-sm">
    <summary className="cursor-pointer font-bold">تاریخچهٔ پیگیری</summary>
    {customer.contacts.map(row => <div key={row.id} className="mt-2 border-t border-[var(--border-subtle)] py-2 leading-6">
      <p className="font-bold">{promiseLabel(shopDay(row.at))} · {channels[row.channel]} · {results[row.result]}</p>
      {row.promise && <p>وعدهٔ پرداخت · {promiseLabel(row.promise)} {row.amount && ' · ' + fmtMoney(row.amount)}</p>}
      {row.next && <p>پیگیری بعدی · {promiseLabel(row.next)}</p>}
      {row.note && <p className="break-words">{row.note}</p>}
    </div>)}
  </details>
}

export default function ContactForm({ customer, onClose, preset }: {
  customer: Customer; onClose: () => void; preset?: 'promise' | 'noAnswer'
}) {
  const [channel, setChannel] = useState<DebtContact['channel']>(customer.type === 'wholesale' && preset !== 'noAnswer' ? 'visit' : 'call')
  const [result, setResult] = useState<DebtContact['result'] | ''>(preset ?? '')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const next = usePromiseDate('')
  const promise = usePromiseDate('')
  const promised = result === 'promise'
  const value = promised && amount.trim() ? wholeAmount(amount) : undefined
  return <Modal title={(preset ? results[preset] : 'ثبت پیگیری') + ' · ' + customer.name} onClose={onClose}>
    <p className="mb-3 text-sm">باقی قرض · {fmtMoney(customer.balance)}{customer.promiseDate && ' · وعدهٔ فعلی ' + promiseLabel(customer.promiseDate)}</p>
    <div className="segmented mb-3">{(Object.keys(channels) as DebtContact['channel'][]).map(k =>
      <button key={k} aria-pressed={channel === k} onClick={() => setChannel(k)}>{channels[k]}</button>)}</div>
    {!preset && <Field label="نتیجهٔ پیگیری">
      <select className={inputCls} value={result} onChange={e => setResult(e.target.value as typeof result)}>
        <option value="">انتخاب کنید</option>
        {Object.entries(results).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </Field>}
    {promised && <>
      <PromiseDateField promise={promise} />
      <Field label="مبلغ وعده به افغانی (اختیاری)">
        <input className={inputCls} inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value)} />
      </Field>
    </>}
    <details open={!preset} className="mb-3">
      <summary className="min-h-11 cursor-pointer text-sm font-bold leading-10">پیگیری بعدی و یادداشت</summary>
      <ContractDateField label="پیگیری بعدی" field={next.field} emptyLabel="طبق برنامه" />
      <p className="mb-3 text-xs leading-6 text-slate-600">پیگیری بعدی برای یادآوری است. فقط با ثبت رسید، باقی قرض کم می‌شود.</p>
      <Field label="یادداشت پیگیری"><textarea className={inputCls} rows={2} maxLength={400} value={note} onChange={e => setNote(e.target.value)} /></Field>
    </details>
    {error && <p role="alert" className="mb-2 text-sm text-red-700">{error}</p>}
    <PrimaryBtn disabled={!result || next.invalid || (promised && (promise.invalid || !promise.value))}
      onClick={async () => {
        if (!result) return
        try {
          await saveContact(customer, channel, result, promise.value, value, next.value, note)
          onClose()
        } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
      }}>ذخیرهٔ پیگیری</PrimaryBtn>
  </Modal>
}
