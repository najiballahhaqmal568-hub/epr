import { useState } from 'react'
import { useSubmitOnce } from '../../lib/useSubmitOnce'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Expense, type ExpenseCategory } from '../../db'
import { addExpense, addPartnerWithdrawal, deleteExpense, hasUnlistedOwnerShare } from '../../lib/ops'
import { participatesOn } from '../../lib/shareSchedule'
import { fmtMoney, parseNum } from '../../lib/format'
import { offerUndo } from '../../lib/undo'
import { Modal, Field, inputCls, PrimaryBtn } from '../../components/ui'
import { TYPE_LABELS, type ExpenseMode } from './labels'

export function NewExpenseModal({ onClose, preset }: { onClose: () => void; preset?: { date?: number; category?: ExpenseCategory } }) {
  const [mode, setMode] = useState<ExpenseMode>('business')
  const [categoryId, setCategoryId] = useState<number | ''>(preset?.category?.id ?? '')
  const [shareRecipient, setShareRecipient] = useState('')
  const [amount, setAmount] = useState(preset?.category?.dailyDefaultAmount ? String(preset.category.dailyDefaultAmount) : '')
  const [paymentMode, setPaymentMode] = useState<'cash' | 'credit' | 'mixed'>(preset?.category?.dailyDefaultPaymentMode ?? 'cash')
  const [cashPart, setCashPart] = useState('')
  const [creditorId, setCreditorId] = useState<number | ''>('')
  const [newCreditor, setNewCreditor] = useState('')
  const [showNewCreditor, setShowNewCreditor] = useState(false)
  const [note, setNote] = useState('')
  const [newCat, setNewCat] = useState('')
  const [showNewCat, setShowNewCat] = useState(false)
  const [error, setError] = useState('')

  const categories = useLiveQuery(() => db.expenseCategories.orderBy('name').filter((c) => !c.deleted).toArray(), [])
  const partners = useLiveQuery(() => db.suppliers.filter((x) => !x.deleted && x.kind === 'partner').toArray(), [])
  const submit = useSubmitOnce()
  const creditors = useLiveQuery(() => db.suppliers.filter((x) => !x.deleted && x.kind === 'expenseCreditor' && !x.fixedContract).toArray(), [])

  const type = mode === 'partner' ? 'withdrawal' : mode
  const modeLabels: Record<ExpenseMode, string> = { ...TYPE_LABELS, partner: 'شریک' }
  const hasPartners = (partners?.length ?? 0) > 0
  // با وجود شریک، هر پولی که از تجارت بیرون می‌رود باید به نام کسی باشد
  const modes: ExpenseMode[] = hasPartners
    ? ['business', 'home', 'personal', 'partner']
    : ['business', 'home', 'personal', 'withdrawal']
  const needsPartner = hasPartners && mode !== 'business'
  const presetDate = preset?.date ? preset.date + 12 * 60 * 60 * 1000 : undefined
  const availablePartners = partners?.filter(p => participatesOn(p, presetDate ?? Date.now()))
  const showOwnerShare = (mode === 'home' || mode === 'personal')
    && partners !== undefined && hasUnlistedOwnerShare(partners, presetDate ?? Date.now())
  const ownerSelected = showOwnerShare && shareRecipient === 'owner'
  const soloPartner = !showOwnerShare && availablePartners?.length === 1 ? availablePartners[0] : undefined
  const chosenPartner = shareRecipient === '' ? soloPartner : availablePartners?.find((x) => String(x.id) === shareRecipient)

  async function save() {
    const amt = parseNum(amount)
    if (amt <= 0) return setError('مبلغ را وارد کنید')
    try {
      if (needsPartner && !ownerSelected && !chosenPartner) return setError('انتخاب کنید این پول از سهم چه کسی کم شود')
      if (mode === 'partner') {
        if (!chosenPartner) return setError('شریک را انتخاب کنید')
        await addPartnerWithdrawal(chosenPartner.name, amt, note.trim() || undefined, presetDate)
        onClose()
        return
      }
      let catId = categoryId as number | undefined
      let catName = 'برداشت مالک'
      if (mode !== 'withdrawal') {
        if (!categoryId) return setError('کتگوری را انتخاب کنید')
        catName = categories?.find((c) => c.id === categoryId)?.name ?? ''
      } else {
        catId = undefined
      }
      const e: Expense = { date: presetDate ?? Date.now(), dateOnly: presetDate !== undefined, categoryId: catId, categoryName: catName, amount: amt, note: note.trim() || undefined, type }
      if (mode !== 'withdrawal') {
        const cashPaid = paymentMode === 'cash' ? amt : paymentMode === 'credit' ? 0 : parseNum(cashPart)
        const creditAmount = amt - cashPaid
        if (cashPaid < 0 || cashPaid > amt) return setError('بخش نقدی نمی‌تواند بیشتر از تمام مصرف باشد')
        if (paymentMode === 'mixed' && (cashPaid <= 0 || creditAmount <= 0))
          return setError('در حالت نقد و قرض، هر دو بخش باید بیشتر از صفر باشد')
        if (creditAmount > 0) {
          if (!creditorId) return setError('طلبکار مصرف را انتخاب کنید')
          const creditor = await db.suppliers.get(Number(creditorId))
          if (!creditor) return setError('طلبکار مصرف یافت نشد')
          e.creditorId = creditor.id
          e.creditorName = creditor.name
        }
        e.cashPaid = cashPaid
        e.creditAmount = creditAmount
      }
      const expenseId = await addExpense(e, ownerSelected ? null : needsPartner ? chosenPartner?.name : undefined)
      offerUndo(`مصرف ${fmtMoney(e.amount)} (${e.categoryName}) ثبت شد`, () => deleteExpense(expenseId))
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <Modal title={preset?.category ? `ثبت مصرف روزانه — ${preset.category.name}` : preset?.date ? 'ثبت مصرف برای روز انتخاب‌شده' : 'ثبت مصرف'} onClose={onClose}>
      <div className={`mb-1 grid gap-1 ${modes.length > 4 ? 'grid-cols-3' : 'grid-cols-4'}`}>
        {modes.map((m) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            className={`rounded-xl py-2 text-sm font-bold ${mode === m ? (m === 'business' ? 'bg-[var(--action)] text-white' : m === 'partner' ? 'bg-purple-600 text-white' : 'bg-amber-600 text-white') : 'bg-slate-100 text-slate-600'}`}
          >
            {modeLabels[m]}
          </button>
        ))}
      </div>
      <p className="mb-3 text-xs text-slate-400">
        {mode === 'business'
          ? 'از مفاد تجارت کم می‌شود.'
          : mode === 'partner'
            ? 'برداشت/مصرف شریک — آخر سال از سهم فایدهٔ همان شریک کم می‌شود.'
            : 'در مفاد تجارت حساب نمی‌شود و کل مبلغ از سهم مالک/شریک انتخاب‌شده کم می‌شود.'}
      </p>

      {needsPartner && (
        <Field label={mode === 'partner' ? 'کدام شریک؟ *' : 'از سهم چه کسی کم شود؟ *'}>
          <select className={inputCls} value={ownerSelected ? 'owner' : chosenPartner?.id ?? ''} onChange={(e) => setShareRecipient(e.target.value)}>
            <option value="">انتخاب کنید...</option>
            {showOwnerShare && <option value="owner">سهم مالک</option>}
            {mode === 'partner' && !availablePartners?.length && <option disabled>در این تاریخ شریک فعال نیست</option>}
            {availablePartners?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
      )}

      {mode !== 'withdrawal' && mode !== 'partner' && (
        <>
          <Field label="کتگوری *">
            <select className={inputCls} value={categoryId} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : '')}>
              <option value="">انتخاب کنید...</option>
              {categories?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          {!showNewCat ? (
            <button className="mb-3 text-sm text-teal-700" onClick={() => setShowNewCat(true)}>
              ＋ کتگوری جدید
            </button>
          ) : (
            <div className="mb-3 flex gap-2">
              <input className={inputCls} value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="نام کتگوری" />
              <button
                className="whitespace-nowrap rounded-xl bg-[var(--action)] px-4 font-bold text-white"
                onClick={async () => {
                  if (!newCat.trim()) return
                  const id = (await db.expenseCategories.add({ name: newCat.trim() })) as number
                  setCategoryId(id)
                  setNewCat('')
                  setShowNewCat(false)
                }}
              >
                افزودن
              </button>
            </div>
          )}
        </>
      )}

      <Field label="مبلغ *">
        <input className={inputCls} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      {mode !== 'withdrawal' && mode !== 'partner' && (
        <>
          <Field label="پرداخت مصرف چگونه است؟">
            <div className="grid grid-cols-3 gap-1">
              {([
                ['cash', 'نقدی'],
                ['credit', 'قرضی'],
                ['mixed', 'نقد و قرض']
              ] as const).map(([value, label]) => (
                <button
                  type="button"
                  key={value}
                  onClick={() => {
                    setPaymentMode(value)
                    setCashPart('')
                    setError('')
                  }}
                  className={`rounded-xl py-2 text-xs font-bold ${paymentMode === value ? 'bg-[var(--action)] text-white' : 'bg-slate-100 text-slate-600'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </Field>
          {paymentMode === 'mixed' && (
            <Field label="چقدر حالا نقد پرداخت شد؟ *">
              <input className={inputCls} inputMode="numeric" value={cashPart} onChange={(e) => setCashPart(e.target.value)} />
              <p className="mt-1 text-xs text-slate-500">باقی قرض: {Math.max(0, parseNum(amount) - parseNum(cashPart)).toLocaleString('fa-AF')} ؋</p>
            </Field>
          )}
          {paymentMode !== 'cash' && (
            <>
              <Field label="قرض به نام کی است؟ *">
                <select className={inputCls} value={creditorId} onChange={(e) => setCreditorId(e.target.value ? Number(e.target.value) : '')}>
                  <option value="">طلبکار را انتخاب کنید...</option>
                  {creditors?.map((creditor) => (
                    <option key={creditor.id} value={creditor.id}>{creditor.name}</option>
                  ))}
                </select>
              </Field>
              {!showNewCreditor ? (
                <button type="button" className="mb-3 text-sm font-bold text-teal-700" onClick={() => setShowNewCreditor(true)}>
                  ＋ طلبکار جدید
                </button>
              ) : (
                <div className="mb-3 flex gap-2">
                  <input className={inputCls} value={newCreditor} onChange={(e) => setNewCreditor(e.target.value)} placeholder="نام شخص یا اداره" />
                  <button
                    type="button"
                    className="whitespace-nowrap rounded-xl bg-[var(--action)] px-3 font-bold text-white"
                    onClick={async () => {
                      if (!newCreditor.trim()) return
                      const id = (await db.suppliers.add({ name: newCreditor.trim(), balance: 0, kind: 'expenseCreditor' })) as number
                      setCreditorId(id)
                      setNewCreditor('')
                      setShowNewCreditor(false)
                    }}
                  >
                    افزودن
                  </button>
                </div>
              )}
            </>
          )}
          <p className="mb-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">
            تمام مبلغ امروز {mode === 'business' ? 'مصرف تجارت' : mode === 'home' ? 'مصرف خانه' : 'مصرف شخصی'} حساب می‌شود؛ فقط بخش نقدی از صندوق کم و باقی به حساب طلبکار ثبت می‌شود.
          </p>
        </>
      )}
      <Field label="یادداشت">
        <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
      <PrimaryBtn onClick={() => void submit.run(save)} disabled={submit.busy}>ذخیره</PrimaryBtn>
    </Modal>
  )
}

export default NewExpenseModal
