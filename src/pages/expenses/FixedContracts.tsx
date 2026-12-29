import { ContractDateField, useContractDate } from './ContractDateField'
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { accessFlags, db, type Supplier } from '../../db'
import { Field, inputCls, Modal, PrimaryBtn } from '../../components/ui'
import { balanceToday, payableLimit, calendarDays, createContract, fixedCategories, rentCategories } from '../../lib/fixedExpenses'
import { addCalendarDays, fmtDateShort, fmtMoney, fmtNum, jalaliDateParts, jalaliMonthWindow, parseNum, startOfYear } from '../../lib/format'
import { useAccountingDay } from '../../lib/useAccountingDay'
import { CreditorDetail } from './ExpenseCreditors'

export default function FixedContracts() {
  const today = useAccountingDay()
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState<Supplier | null>(null)
  const accounts = useLiveQuery(() => db.suppliers.filter(s => !s.deleted && !!s.fixedContract).toArray(), [])
  if (accessFlags.readOnly && !accounts?.length) return <p>قراردادی ثبت نشده است.</p>
  return (
    <section className="surface mb-3 p-3" aria-label="کرایه و مصارف ثابت">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold">کرایه و مصارف ثابت</h2>
        {!accessFlags.readOnly && <button className="min-h-11 rounded-lg bg-teal-50 px-3 text-sm font-bold text-teal-800" onClick={() => setCreating(true)}>＋ قرارداد جدید</button>}
      </div>
      {!accounts?.length && <p className="text-xs text-slate-500">برای هر دکان و صاحب آن قرارداد جدا ثبت کنید. پرداخت با پول یا کفش است.</p>}
      {accounts?.map(s => {
        const c = s.fixedContract!
        const net = balanceToday(s, today)
        return <button key={s.id} onClick={() => setSelected(s)} className="mt-2 block w-full rounded-xl bg-slate-50 p-3 text-right">
          <span className="block break-words font-bold">{c.place} · {c.payee}</span>
          <span className="block text-xs text-slate-600">{c.category} · {fmtDateShort(c.start)} تا {fmtDateShort(c.end)}</span>
          <span className="mt-2 block text-sm">مبلغ قرارداد {fmtMoney(c.total)} · پرداخت‌شده {fmtMoney(c.total - payableLimit(s))}</span>
          <span className="block text-sm">باقی قرارداد {fmtMoney(payableLimit(s))}</span>
          <span className="mt-2 flex flex-wrap justify-between gap-2 text-sm font-bold">
            <span className={net > 0 ? 'text-red-700' : 'text-teal-700'}>{net > 0 ? 'باقی تا امروز: ' : net < 0 ? 'پیش‌پرداخت و طلب: ' : 'تا امروز تصفیه است'}{net !== 0 && fmtMoney(Math.abs(net))}</span>
            <span className="text-teal-700">دفتر و پرداخت ‹</span>
          </span>
        </button>
      })}
      {creating && <ContractForm onClose={() => setCreating(false)} onSaved={s => { setCreating(false); setSelected(s) }} />}
      {selected && <CreditorDetail creditor={selected} onClose={() => setSelected(null)} />}
    </section>
  )
}

function ContractForm({ onClose, onSaved }: { onClose: () => void; onSaved: (s: Supplier) => void }) {
  const [place, setPlace] = useState('')
  const [payee, setPayee] = useState('')
  const [category, setCategory] = useState(fixedCategories[0])
  const [amount, setAmount] = useState('')
  const from = useContractDate('today')
  const to = useContractDate('unset')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const start = from.date
  const end = to.date
  const total = parseNum(amount)
  const days = start && end ? calendarDays(start, end) : 0
  const rent = rentCategories.includes(category)
  function period(year: boolean) {
    const month = jalaliMonthWindow()
    const first = year ? startOfYear() : month.days[0]
    const last = year ? addCalendarDays(jalaliMonthWindow(first, 12).days[0], -1) : month.days[month.days.length - 1]
    from.setParts(jalaliDateParts(first))
    to.setParts(jalaliDateParts(last))
  }
  async function save() {
    if (busy || !start || !end || !days) return
    setBusy(true)
    try {
      const id = await createContract({ category, place, payee, start, end, total })
      onSaved((await db.suppliers.get(id))!)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }
  return <Modal title="قرارداد مصرف ثابت" onClose={onClose}>
    <Field label="نوع مصرف">
      <select className={inputCls} value={category} onChange={e => setCategory(e.target.value)}>
        {fixedCategories.map(name => <option key={name}>{name}</option>)}
      </select>
    </Field>
    <Field label="نام یا شمارهٔ دکان / محل *">
      <input className={inputCls} placeholder="مثلاً دکان ۱۲ بازار نو" value={place} onChange={e => setPlace(e.target.value)} />
    </Field>
    <Field label={rent ? 'نام صاحب ملک *' : 'نام دریافت‌کننده *'}>
      <input className={inputCls} value={payee} onChange={e => setPayee(e.target.value)} />
    </Field>
    {rent && <p className="mb-2 text-xs text-slate-600">اگر دکان چند صاحب دارد، برای هر نفر فقط مبلغ سهم خودش را ثبت کنید.</p>}
    <Field label="مبلغ کل برای تمام دوره (افغانی) *">
      <input className={inputCls} inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value)} />
    </Field>
    <div className="mb-3 flex gap-2 text-sm font-bold text-teal-800">
      <button className="rounded-lg bg-teal-50 p-3" onClick={() => period(true)}>امسال شمسی</button>
      <button className="rounded-lg bg-teal-50 p-3" onClick={() => period(false)}>این ماه شمسی</button>
    </div>
    <ContractDateField label="شروع قرارداد" field={from} />
    <ContractDateField label="ختم قرارداد" field={to} />
    {start && end && end < start && <p role="alert" className="mb-2 text-sm text-red-700">تاریخ ختم نمی‌تواند پیش از شروع قرارداد باشد.</p>}
    {days > 0 && total > 0 && <p className="mb-2 font-bold text-teal-800">{fmtNum(days)} روز با روز ختم · میانگین روزانه {fmtMoney(total / days)}</p>}
    <p className="mb-3 text-sm text-slate-600">مصرف از روز شروع، حتی در روزهای تعطیل، حساب می‌شود. آن را دوباره در مصارف عادی ثبت نکنید. مبلغ کامل قرارداد را بنویسید. اگر پول یا کفش را در مصارف ثبت کرده‌اید، در دفتر قرارداد «انتقال از مصارف قبلی» را بزنید. اگر آن را به قرض نوشته‌اید، «انتقال از قرض‌ها» را بزنید. برای پرداخت ثبت‌نشدهٔ پیش از اپ، «پرداخت قبلی» را بزنید.</p>
    {error && <p role="alert" className="mb-2 text-sm text-red-700">{error}</p>}
    <PrimaryBtn disabled={busy || !place.trim() || !payee.trim() || !(days > 0 && total > 0)} onClick={save}>ثبت قرارداد و باز کردن دفتر</PrimaryBtn>
  </Modal>
}
