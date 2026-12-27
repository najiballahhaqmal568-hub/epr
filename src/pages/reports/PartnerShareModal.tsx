import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Supplier } from '../../db'
import PartnershipDateField from '../../components/PartnershipDateField'
import { Modal, Field, inputCls, PrimaryBtn } from '../../components/ui'
import { fmtDateShort, fmtMoney, fmtShare, toLatinDigits } from '../../lib/format'
import { previewPartnerShare, setPartnerShare, type ShareEffectiveDate } from '../../lib/partnership'
import Row from './Row'

export default function PartnerShareModal({ partner, openFrom, today, onClose }: {
  partner: Supplier
  openFrom: number
  today: number
  onClose: () => void
}) {
  const [date, setDate] = useState<number | null>()
  const [fromStart, setFromStart] = useState(false)
  const [value, setValue] = useState(String(partner.share ?? 0))
  const normalized = toLatinDigits(value.trim()).replace('٫', '.')
  const share = /^\d+(\.\d+)?$/.test(normalized) ? Number(normalized) : 0
  const valid = share > 0 && share < 100
  const first = Math.max(openFrom, partner.profitShareStart ?? 0)
  const when = fromStart ? 'start' : date === undefined ? 'today' : date
  return (
    <Modal title={'اصلاح فیصدی سهم — ' + partner.name} onClose={onClose}>
      <p className="mb-3 text-sm">
        فیصدی فعلی <b>{fmtShare(partner.share ?? 0)}</b>
        {partner.profitShareStart !== undefined && <> · آغاز شراکت {fmtDateShort(partner.profitShareStart)}</>}
      </p>
      <PartnershipDateField label="شروع فیصدی نو" date={date} onDateChange={setDate}
        startOption={{ selected: fromStart, select: setFromStart }} earliest={first} />
      {first > 0 ? <p className="mb-3 text-xs text-slate-600">
        {fromStart && !partner.profitShareStart ? 'تاریخ شراکت جدا ثبت نشده است. حساب از آغاز سال باز شروع می‌شود.' :
          fromStart && first > (partner.profitShareStart ?? 0) ? 'سال‌های بسته تغییر نمی‌کنند. حساب از آغاز دورهٔ باز شروع می‌شود.' :
          'فیصدی روزهای پیش از تاریخ انتخاب‌شده تغییر نمی‌کند.'}
        {' '}اولین تاریخ مجاز {fmtDateShort(first)} است.
      </p> : <p className="mb-3 text-xs">تاریخ آغاز شراکت و سال مالی ثبت نشده است. امروز یا تاریخ دلخواه را انتخاب کنید.</p>}
      <Field label="فیصدی نو *">
        <input className={inputCls} inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} />
      </Field>
      {!valid && <p role="alert" className="mb-2 text-sm text-red-700">فیصدی باید بیشتر از صفر و کمتر از ۱۰۰ باشد.</p>}
      {valid && when !== null
        ? <SharePreview key={[partner.id, when, share, today].join('/')} id={partner.id!} when={when} share={share} onClose={onClose} />
        : <PrimaryBtn disabled>ذخیرهٔ فیصدی</PrimaryBtn>}
    </Modal>
  )
}

function netLabel(value: number) {
  return fmtMoney(Math.abs(value)) + (value < 0 ? ' زیان' : value > 0 ? ' مفاد' : '')
}

function differenceLabel(before: number, after: number) {
  if (after === before) return 'بدون تفاوت'
  const amount = fmtMoney(Math.abs(after - before))
  if (before <= 0 && after <= 0) return amount + (after < before ? ' زیان بیشتر' : ' زیان کمتر')
  return amount + (after > before ? ' افزایش سهم' : ' کاهش سهم')
}

function SharePreview({ id, when, share, onClose }: {
  id: number; when: ShareEffectiveDate; share: number; onClose: () => void
}) {
  const [confirmed, setConfirmed] = useState('')
  const [error, setError] = useState('')
  const result = useLiveQuery(async () => {
    try {
      return { preview: await previewPartnerShare(id, share, when) }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  }, [id, share, when])
  const preview = result?.preview
  const ready = preview?.changed && (!preview.replaced.length || confirmed === preview.token)
  async function save() {
    if (!preview || !ready) return
    try {
      await setPartnerShare(id, share, when, preview.token)
      onClose()
    } catch (err) {
      setConfirmed('')
      setError(err instanceof Error ? err.message : String(err))
    }
  }
  return <>
    {!result && <p role="status">در حال محاسبهٔ سهم…</p>}
    {preview && <div className="mb-3 space-y-2 text-sm">
      <div className="rounded-xl bg-teal-50 p-3" aria-live="polite">
        <p className="font-bold">از {fmtDateShort(preview.from)} · {fmtShare(preview.previous)} به {fmtShare(share)}</p>
        <p className="my-1 text-xs">سهم از مفاد یا زیان خالص تجارت در دورهٔ باز تا امروز</p>
        <Row label="سهم قبلی" value={netLabel(preview.before.net)} />
        <Row label="سهم جدید" value={netLabel(preview.after.net)} />
        <Row bold label="تفاوت" red={preview.difference < 0} teal={preview.difference > 0}
          value={differenceLabel(preview.before.net, preview.after.net)} />
        <p className="mt-2">سهم کرایه از {fmtMoney(preview.before.rent)} به {fmtMoney(preview.after.rent)}</p>
        <p>سهم سایر مصارف از {fmtMoney(preview.before.other)} به {fmtMoney(preview.after.other)}</p>
        <p className="mt-1 text-xs">کرایه و مصارف در سهم خالص حساب شده‌اند. سرمایه، برداشت‌ها، صندوق و گدام تغییر نمی‌کنند.</p>
      </div>
      {!preview.changed && <p>فیصدی این دوره از قبل همین است.</p>}
      {preview.changed && preview.replaced.length > 0 && <div className="rounded-xl bg-amber-50 p-3 text-amber-950">
        <p className="font-bold">فیصدی نو جای تغییرات زیر را می‌گیرد. سابقهٔ آن‌ها محفوظ می‌ماند.</p>
        {preview.replaced.map((entry, i) => <p key={i}>{fmtDateShort(entry.from)} · {fmtShare(entry.share)}</p>)}
        <label className="mt-2 flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={confirmed === preview.token}
            onChange={e => setConfirmed(e.target.checked ? preview.token : '')} />
          جایگزینی تغییرات بعدی را تأیید می‌کنم
        </label>
      </div>}
    </div>}
    {(result?.error || error) && <p role="alert" className="mb-2 text-sm font-bold text-red-700">{result?.error || error}</p>}
    <PrimaryBtn disabled={!ready} onClick={save}>ذخیرهٔ فیصدی</PrimaryBtn>
  </>
}
