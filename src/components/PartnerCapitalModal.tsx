import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { fmtMoney, parseNum } from '../lib/format'
import { addCapital, afn } from '../lib/ops'
import { Field, inputCls, Modal, PrimaryBtn } from './ui'

export default function PartnerCapitalModal({ partnerId, partnerName, onClose }: {
  partnerId: number
  partnerName: string
  onClose: () => void
}) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const partner = useLiveQuery(async () => {
    const row = await db.suppliers.get(partnerId)
    return row && !row.deleted && row.kind === 'partner' ? row : null
  }, [partnerId])
  const capital = partner?.capital ?? 0
  const deposit = afn(parseNum(amount))
  const valid = Number.isSafeInteger(deposit) && deposit > 0 && Math.abs(capital + deposit) <= Number.MAX_SAFE_INTEGER
  const total = valid ? capital + deposit : capital

  return (
    <Modal title={`سرمایه‌گذاری — ${partner?.name ?? partnerName}`} onClose={onClose}>
      <Field label="مبلغ نقدی *">
        <input className={inputCls} inputMode="numeric" value={amount} onChange={event => setAmount(event.target.value)} />
      </Field>
      <Field label="یادداشت (اختیاری)">
        <input className={inputCls} value={note} onChange={event => setNote(event.target.value)} />
      </Field>
      {partner && (
        <>
          <dl aria-label="پیش‌نمایش سرمایه" className="mb-2 space-y-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-800">
            <div className="flex justify-between gap-2"><dt>سرمایهٔ فعلی</dt><dd>{fmtMoney(capital)}</dd></div>
            <div className="flex justify-between gap-2"><dt>سرمایهٔ تازه</dt><dd>{fmtMoney(valid ? deposit : 0)}</dd></div>
            <div className="flex justify-between gap-2 border-t border-slate-200 pt-2 font-bold">
              <dt>سرمایه پس از ثبت</dt><dd>{fmtMoney(total)}</dd>
            </div>
          </dl>
          <p className="mb-3 text-xs text-slate-600">مبلغ تازه به صندوق دکان وارد می‌شود و در جزئیات حساب شریک ثبت می‌شود.</p>
        </>
      )}
      {partner === undefined && <p role="status" className="mb-2 text-sm">در حال خواندن سرمایهٔ شریک…</p>}
      {partner === null && <p role="alert" className="mb-2 text-sm font-bold text-red-600">شریک فعال یافت نشد.</p>}
      {error && <p role="alert" className="mb-2 text-sm font-bold text-red-600">{error}</p>}
      <PrimaryBtn disabled={!partner || !valid} onClick={async () => {
        if (!partner || !valid) return
        setError('')
        try {
          await addCapital(partnerId, partner.name, deposit, note)
          onClose()
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e))
        }
      }}>
        ثبت
      </PrimaryBtn>
    </Modal>
  )
}
