import { PersonalPlan, PlanButtons } from './PersonalPlan'
import type { DebtPlan, PlanDay } from '../../lib/debtPlan'
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { accessFlags, type Customer } from '../../db'
import { Modal, inputCls, Skeleton } from '../../components/ui'
import { fmtMoney, fmtNum } from '../../lib/format'
import { normalizeSearch } from '../../lib/search'
import { matchesPhone } from '../../lib/customerContact'
import { channels, debtBoard, regionKey, results } from '../../lib/debtFollowUp'
import { promiseLabel, shopDay, useShopDay } from '../../lib/paymentPromise'
import CustomerDetail from './CustomerDetail'
import CustomerModal from './CustomerModal'
import ContactForm from './ContactForm'
import ConsumptionForm from './ConsumptionForm'

const weekdays = ['یک‌شنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه', 'شنبه']
const scheduleKey = 'epr-retail-call-day'
type Action = { customer: Customer; form: 'detail' | 'cash' | 'goods' | 'contact' | 'profile' }
type Row = Awaited<ReturnType<typeof debtBoard>>['rows'][number]
const actionClass = 'flex min-h-11 items-center justify-center rounded-xl bg-[var(--action-tint)] px-2 text-sm font-bold text-[var(--action)]'

export default function DebtFollowUp() {
  const [open, setOpen] = useState(false)
  if (accessFlags.isStaff) return null
  return <>
    <button className="primary-button mb-2" onClick={() => setOpen(true)}>پیگیری قرض‌ها</button>
    {open && <Board close={() => setOpen(false)} />}
  </>
}

function Board({ close }: { close: () => void }) {
  const [view, setView] = useState<'auto' | PlanDay>('auto')
  const [weekday, setWeekday] = useState(() => Number(localStorage.getItem(scheduleKey) ?? -1))
  const [area, setArea] = useState('')
  const [type, setType] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('due')
  const [limit, setLimit] = useState(25)
  const [action, setAction] = useState<Action>()
  const today = useShopDay()
  const data = useLiveQuery(() => debtBoard(today, weekday), [today, weekday])
  const done = () => setAction(undefined)
  const rows = data?.rows.filter(r => r.c.balance > 0) ?? []
  const personal = !accessFlags.readOnly && data?.plan.writable
  const mode = personal ? view : 'auto'
  const regions = new Map<string, string>()
  for (const { c } of rows) if (c.area?.trim()) regions.set(regionKey(c), c.area)
  const term = normalizeSearch(query)
  const scope = rows.filter(({ c }) => (!area || regionKey(c) === area) &&
    (!type || (type === 'shop' ? c.shopkeeper : (c.type ?? 'retail') === type)) &&
    (!term || matchesPhone(c.phone, query) || normalizeSearch([c.name,c.fatherName,c.area,c.address].join(' ')).includes(term)))
  const filters: [string, string, (r: Row) => boolean][] = [
    ['due', 'کار امروز', r => r.next <= today],
    ['late', 'وعده‌گذشته', r => r.late > 0],
    ['call', 'تماس امروز', r => !r.wholesale && r.next <= today && !!r.phone],
    ['visit', 'مراجعهٔ امروز', r => r.wholesale && r.next <= today],
    ['future', 'بعداً', r => r.next > today],
    ['all', 'همه', () => true],
    ['phone', 'بدون شماره', r => !r.phone],
    ['promise', 'بدون وعده', r => !r.c.promiseDate],
    ['address', 'بدون آدرس', r => !r.c.address?.trim()],
    ['father', 'بدون نام پدر', r => !r.c.fatherName?.trim()],
    ['area', 'بدون منطقه', r => !r.c.area?.trim()]
  ]
  const selected = filters.find(f => f[0] === filter)!
  const shown = scope.filter(selected[2])
  const chip = ([key, label, match]: typeof selected) =>
    <button key={key} aria-pressed={filter === key} onClick={() => { setFilter(key); setLimit(25) }}
      className={'min-h-11 rounded-xl border p-1 text-xs font-bold ' + (filter === key
        ? 'border-[var(--action-fill)] bg-[var(--action-fill)] text-white' : 'border-[var(--border-subtle)]')}>
      {label} · {fmtNum(scope.filter(match).length)}
    </button>
  return <Modal title="پیگیری قرض‌ها" onClose={close}>
    {!data ? <Skeleton rows={5} /> : <>
      {personal && <div className="segmented mb-3" role="group" aria-label="انتخاب لست">
        <button aria-pressed={mode === 'auto'} onClick={() => setView('auto')}>پیگیری خودکار</button>
        <button aria-pressed={mode === 'today'} onClick={() => setView('today')}>لست امروز من</button>
        <button aria-pressed={mode === 'tomorrow'} onClick={() => setView('tomorrow')}>لست فردا</button>
      </div>}
      {mode !== 'auto' ? <PersonalPlan key={mode + today} plan={data.plan} when={mode} rows={data.rows}
        open={(customer, form) => setAction({ customer, form })} /> : <>
        <section className="mb-3 rounded-2xl bg-[var(--action-tint)] p-3 text-sm leading-6">
          <p className="font-bold">وصول تمام دکان از شنبه تا امروز · {fmtMoney(data.cash + data.goods)}</p>
          <p>نقد {fmtMoney(data.cash)} · جنس {fmtMoney(data.goods)}</p>
        </section>
        <input type="search" className={inputCls} aria-label="جستجوی قرضدار" placeholder="نام، تیلفون، منطقه یا آدرس"
          value={query} onChange={e => setQuery(e.target.value)} />
        <div className="my-2 grid grid-cols-2 gap-2">
          <select aria-label="دفتر مشتریان" className={inputCls} value={type} onChange={e => setType(e.target.value)}>
            <option value="">همهٔ مشتریان</option><option value="retail">پرچون</option>
            <option value="wholesale">عمده</option><option value="shop">دوکانداران</option>
          </select>
          <select aria-label="انتخاب منطقه" className={inputCls} value={area} onChange={e => setArea(e.target.value)}>
            <option value="">همهٔ مناطق</option>
            {[...regions].sort((a,b) => a[1].localeCompare(b[1], 'fa')).map(([k, name]) => <option key={k} value={k}>{name}</option>)}
            {area && area !== '-' && !regions.has(area) && <option value={area}>{area}</option>}
            <option value="-">بدون منطقه</option>
          </select>
        </div>
        <div className="grid grid-cols-3 gap-1.5">{filters.slice(0,6).map(chip)}</div>
        <details className="my-2 rounded-xl border border-[var(--border-subtle)] p-3 text-sm">
          <summary className="cursor-pointer font-bold">مشخصات ناقص و برنامهٔ تماس · {fmtNum(scope.filter(r => !r.phone).length)} بدون شماره</summary>
          <div className="my-3 grid grid-cols-2 gap-2">{filters.slice(6).map(chip)}</div>
          <label>روز تماس با پرچون در این دستگاه
            <select className={inputCls} value={weekday} onChange={e => {
              setWeekday(Number(e.target.value))
              localStorage.setItem(scheduleKey, e.target.value)
            }}>
              <option value="-1">هر هفت روز</option>
              {weekdays.map((name,i) => <option key={name} value={i}>{name}</option>)}
            </select>
          </label>
          <p className="mt-2 text-xs leading-6">عمده روزانه و پرچون هفته‌وار پیگیری می‌شود. تاریخ وعده یا پیگیری مشخص، پیش از برنامهٔ عادی در نظر گرفته می‌شود.</p>
        </details>
        <h3 className="my-3 text-sm font-bold">{selected[1]} · {fmtNum(shown.length)} نفر · باقی قرض {fmtMoney(shown.reduce((sum, r) => sum + r.c.balance, 0))}</h3>
        {!shown.length && <p className="p-3 text-sm">در این لست قرضداری نیست.</p>}
        {shown.slice(0,limit).map(row => <ContactCard key={row.c.id} row={row} today={today} plan={data.plan}
          open={form => setAction({ form, customer: row.c })} />)}
        {shown.length > limit && <button className="party-action w-full" onClick={() => setLimit(limit+25)}>دیدن بقیه</button>}
      </>}
    </>}
    {action?.form === 'contact' && <ContactForm customer={action.customer} onClose={done} />}
    {action?.form === 'profile' && <CustomerModal customer={action.customer} onClose={done} />}
    {action?.form === 'goods' && <ConsumptionForm customer={action.customer} onClose={done} />}
    {(action?.form === 'detail' || action?.form === 'cash') && <CustomerDetail customer={action.customer} startPay={action.form === 'cash'} onClose={done} />}
  </Modal>
}

function ContactCard({ row, today, open, plan }: { row: Row; today: number; plan: DebtPlan; open: (form: Action['form']) => void }) {
  const { c, last, latest, next, phone, wholesale, late } = row
  const agreed = c.contacts?.find(a => a.promise === c.promiseDate && a.at === c.promiseSetAt)?.amount
  return <article aria-label={c.name} className="surface mb-3 break-words p-3 text-sm leading-6">
    <button className="w-full text-right" onClick={() => open('detail')}>
      <span className="flex flex-wrap justify-between gap-1 text-base font-bold">
        <span>{c.name} ‹</span><span className="text-[var(--action)]">{fmtMoney(c.balance)}</span>
      </span>
      <span>{[wholesale ? 'عمده' : 'پرچون', c.shopkeeper && 'دوکاندار', c.fatherName && 'ولد ' + c.fatherName, c.area || 'بدون منطقه'].filter(Boolean).join(' · ')}</span>
      {c.address && <span className="block">{c.address}</span>}
    </button>
    <p className={late > 0 ? 'font-bold text-red-700' : ''}>{c.promiseDate ?
      'وعدهٔ پرداخت · ' + promiseLabel(c.promiseDate) + (agreed ? ' · ' + fmtMoney(agreed) : '') +
        (late > 0 ? ' · ' + fmtNum(late) + ' روز تأخیر' : '') : 'بدون وعدهٔ پرداخت'}</p>
    {latest && <p>آخرین رسید · {fmtMoney(latest.amount)} · {latest.consumption || latest.goodsReceipt ? 'جنس' : 'نقد'} · {promiseLabel(shopDay(latest.date))}</p>}
    {last && <p>آخرین {channels[last.channel]} · {promiseLabel(shopDay(last.at))} · {results[last.result]}</p>}
    <p className="font-bold">{wholesale ? 'مراجعه' : phone ? 'تماس' : 'تکمیل شماره'} · {next === today ? 'امروز' : promiseLabel(next)}</p>
    {phone ? <div className="my-2 flex flex-wrap items-center gap-2">
      <a className={actionClass + ' flex-1'} href={'tel:+' + phone}>تماس <bdi dir="ltr" className="mr-1">{c.phone}</bdi></a>
      <a className={actionClass} href={'https://wa.me/' + phone} target="_blank" rel="noreferrer">واتساپ</a>
    </div> : <p className="text-amber-800">شمارهٔ قابل تماس ثبت نیست.</p>}
    <PlanButtons plan={plan} customer={c} />
    {!accessFlags.readOnly && <div className="mt-2 grid grid-cols-2 gap-2">
      <button className="primary-button text-sm" onClick={() => open('contact')}>ثبت پیگیری</button>
      <button className="party-action" onClick={() => open('profile')}>تکمیل مشخصات</button>
      <button className="party-action" onClick={() => open('cash')}>پول گرفتیم</button>
      <button className="party-action" onClick={() => open('goods')}>جنس مصرفی گرفتیم</button>
    </div>}
  </article>
}
