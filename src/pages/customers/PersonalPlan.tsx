import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { accessFlags, type Customer } from '../../db'
import { Icon } from '../../components/Icon'
import { inputCls, Modal, PrimaryBtn } from '../../components/ui'
import { editPlan, planDone, readPlan, type DebtPlan, type PlanDay } from '../../lib/debtPlan'
import { regionKey, results, type debtBoard } from '../../lib/debtFollowUp'
import { fmtMoney, fmtNum } from '../../lib/format'
import { promiseLabel } from '../../lib/paymentPromise'
import { matchesPhone } from '../../lib/customerContact'
import { normalizeSearch } from '../../lib/search'

type Row = Awaited<ReturnType<typeof debtBoard>>['rows'][number]
const days = { today: 'امروز', tomorrow: 'فردا' }
const action = 'min-h-11 rounded-xl bg-[var(--action-tint)] px-2 text-xs font-bold text-[var(--action)]'
const sum = (rows: Row[]) => fmtMoney(rows.reduce((n, r) => n + Math.max(0, r.c.balance), 0))

async function save(...args: Parameters<typeof editPlan>) {
  try {
    await editPlan(...args)
    return true
  } catch (error) {
    alert(error instanceof Error ? error.message : String(error))
    return false
  }
}

export function PlanButtons({ plan, customer }: { plan: DebtPlan; customer: Customer }) {
  if (!plan.writable || accessFlags.readOnly || accessFlags.isStaff || !customer.uuid || customer.balance <= 0) return null
  return <div className="mt-2 grid grid-cols-2 gap-2">
    {(['today','tomorrow'] as const).map(when => {
      const added = plan[when].has(customer.uuid!)
      return <button key={when} className={action} disabled={added}
        onClick={() => save(plan, when, [customer])}>
        {added ? '✓ در لست ' : 'اضافه به لست '}{days[when]}
      </button>
    })}
  </div>
}

export function CustomerPlan({ customer, today }: { customer: Customer; today: number }) {
  const plan = useLiveQuery(() => readPlan(today), [today])
  return plan && <PlanButtons plan={plan} customer={customer} />
}

export function PersonalPlan({ plan, when, rows, open }: {
  plan: DebtPlan; when: PlanDay; rows: Row[]; open: (customer: Customer, form: 'detail' | 'contact' | 'profile') => void
}) {
  const [picking, setPicking] = useState(false)
  const [onlyPending, setOnlyPending] = useState(false)
  const today = when === 'today'
  const list = rows.filter(r => plan[when].has(r.c.uuid!) && (today || r.c.balance > 0))
  const complete = (r: Row) => planDone(plan[when].get(r.c.uuid!)!, r.c, r.latest)
  const pending = list.filter(r => !complete(r))
  const done = list.filter(complete)
  const previous = rows.filter(r => {
    const entry = plan.yesterday.get(r.c.uuid!)
    return entry && !plan.today.has(r.c.uuid!) && !plan.tomorrow.has(r.c.uuid!) && !planDone(entry, r.c, r.latest)
  })
  const show = onlyPending && pending.length ? pending : [...pending, ...done]
  const move = async () => {
    if (confirm(fmtNum(pending.length) + ' نفر باقی‌مانده از لست امروز به فردا انتقال یابند؟')) {
      if (await save(plan, 'today', pending.map(r => r.c), 'move')) setOnlyPending(false)
    }
  }
  return <>
    <section aria-label="خلاصهٔ لست" className="mb-3 rounded-2xl bg-[var(--action-tint)] p-3 text-sm leading-7">
      <p className="font-bold">{promiseLabel(plan.date + (today ? 0 : 86400000))} · {fmtNum(list.length)} نفر</p>
      <p className="text-base font-bold">مجموع باقی قرض · {sum(list)}</p>
      {today && <p>{fmtNum(done.length)} انجام‌شده · {fmtNum(pending.length)} باقی‌مانده</p>}
      {today && !!list.length && <progress className="block w-full" value={done.length} max={list.length} aria-label="پیگیری انجام‌شده" />}
    </section>
    <button className="primary-button" onClick={() => setPicking(true)}>انتخاب قرضداران برای {days[when]}</button>
    <p className="my-2 text-xs leading-5 text-[var(--text-secondary)]">لست در همین دستگاه ذخیره می‌شود. برای دیدن حساب، نام مشتری را بزنید.</p>
    {today && !!previous.length && <button className="party-action mb-2 w-full"
      onClick={() => save(plan, 'today', previous.map(r => r.c))}>افزودن باقی‌مانده‌های دیروز · {fmtNum(previous.length)} نفر</button>}
    {today && !!pending.length && <div className="mb-3 flex flex-wrap gap-2">
      {!!done.length && <button className="party-action grow" aria-pressed={onlyPending}
        onClick={() => setOnlyPending(!onlyPending)}>{onlyPending ? 'دیدن تمام لست' : 'فقط باقی‌مانده‌ها'}</button>}
      <button className="party-action grow" onClick={move}>انتقال باقی‌مانده‌ها به فردا</button>
    </div>}
    {!list.length && <p className="surface p-4 text-sm leading-7">لست {days[when]} خالی است. یک نفر، چند نفر یا یک منطقه را انتخاب کنید.</p>}
    {show.map(row => {
      const { c, wholesale, phone } = row
      const finished = complete(row)
      const last = row.last
      const entry = plan[when].get(c.uuid!)!
      const recorded = last && last.id !== entry.contactId && last.at >= entry.addedAt
      const status = c.balance <= 0 ? 'تصفیه شد' : finished ? (recorded ? results[last.result] : 'انجام شد') : wholesale ? 'مراجعه شود' : phone ? 'تماس شود' : 'شماره گرفته شود'
      return <article key={c.uuid} aria-label={c.name} className="surface mb-2 break-words px-3 py-2 text-sm">
        <div className="flex items-start gap-1">
          <button className="min-h-11 min-w-0 grow text-right leading-6" onClick={() => open(c, 'detail')}>
            <span className="flex flex-wrap justify-between gap-x-1 font-bold">
              <span>{c.name} ‹</span><span>{fmtMoney(Math.max(0, c.balance))}</span>
            </span>
            <span className="text-xs">{[c.area || 'بدون منطقه', wholesale ? 'عمده' : 'پرچون', c.fatherName && 'ولد ' + c.fatherName, c.phone].filter(Boolean).join(' · ')}</span>
            {wholesale && c.address && <span className="block text-xs">{c.address}</span>}
          </button>
          <button className="flex size-11 shrink-0 items-center justify-center text-[var(--text-secondary)]" aria-label="از لست بردار" onClick={() => {
            if (confirm(c.name + ' فقط از لست ' + days[when] + ' برداشته شود؟')) void save(plan, when, [c], 'remove')
          }}><Icon name="close" /></button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-1 py-1 text-xs">
          <strong className={finished ? 'text-[var(--success)]' : 'text-[var(--action)]'}>{status}</strong>
          {c.balance > 0 && c.promiseDate && <span>وعدهٔ پرداخت · {promiseLabel(c.promiseDate)}</span>}
        </div>
        {today && c.balance > 0 && <div className="mt-1 flex flex-wrap items-center gap-1">
          {!finished && (phone
            ? <a className={action + ' flex grow items-center justify-center'} href={'tel:+' + phone}>تماس</a>
            : <button className={action + ' grow'} onClick={() => open(c, 'profile')}>تکمیل شماره</button>)}
          {!finished && <button className="min-h-11 grow rounded-xl bg-[var(--action-fill)] px-2 text-xs font-bold text-white"
            onClick={() => open(c, 'contact')}>ثبت پیگیری</button>}
          <button className="min-h-11 grow rounded-xl border border-[var(--border-subtle)] px-2 text-xs font-bold"
            onClick={() => save(plan, when, [c], finished ? 'reopen' : 'done')}>
            {finished ? 'بازگشت به باقی‌مانده‌ها' : 'انجام شد'}</button>
        </div>}
      </article>
    })}
    {picking && <PlanPicker plan={plan} when={when} rows={rows} close={() => setPicking(false)} />}
  </>
}

function PlanPicker({ plan, when, rows, close }: { plan: DebtPlan; when: PlanDay; rows: Row[]; close: () => void }) {
  const [area, setArea] = useState('')
  const [kind, setKind] = useState('')
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState(new Set<string>())
  const [limit, setLimit] = useState(40)
  const options = rows.filter(({c}) => c.balance > 0 && c.uuid && !plan[when].has(c.uuid))
  const regions = new Map<string,string>()
  for (const {c} of options) if (c.area?.trim()) regions.set(regionKey(c), c.area)
  const term = normalizeSearch(query)
  const filtered = options.filter(({ c }) => (!area || regionKey(c) === area) &&
    (!kind || (c.type ?? 'retail') === kind) &&
    (!term || matchesPhone(c.phone, query) || normalizeSearch([c.name,c.fatherName,c.area,c.address].join(' ')).includes(term)))
  const selected = options.filter(r => picked.has(r.c.uuid!))
  const toggle = (choices: Row[], add: boolean) => {
    const next = new Set(picked)
    for (const { c } of choices) {
      if (add) next.add(c.uuid!)
      else next.delete(c.uuid!)
    }
    setPicked(next)
  }
  const all = !!filtered.length && filtered.every(r => picked.has(r.c.uuid!))
  return <Modal title={'انتخاب برای ' + days[when]} onClose={close}>
    <input type="search" className={inputCls} aria-label="جستجو برای لست" placeholder="نام، شمارهٔ تماس یا آدرس"
      value={query} onChange={e => setQuery(e.target.value)} />
    <div className="my-2 grid grid-cols-2 gap-2">
      <select className={inputCls} aria-label="نوع قرضدار" value={kind} onChange={e => setKind(e.target.value)}>
        <option value="">همهٔ مشتریان</option><option value="retail">پرچون</option><option value="wholesale">عمده</option>
      </select>
      <select className={inputCls} aria-label="منطقهٔ قرضداران" value={area} onChange={e => setArea(e.target.value)}>
        <option value="">همهٔ مناطق</option>
        {[...regions].sort((a,b) => a[1].localeCompare(b[1], 'fa')).map(([key, name]) => <option value={key} key={key}>{name}</option>)}
        <option value="-">بدون منطقه</option>
      </select>
    </div>
    <p className="text-xs leading-6">تمام قرضداران، به شمول کسانی که وعده‌شان بعداً است. کسانی که در لست {days[when]} اند دوباره نشان داده نمی‌شوند.</p>
    {!!filtered.length && <button className={action + ' my-2 w-full'} aria-pressed={all} onClick={() => toggle(filtered, !all)}>
      {all ? 'لغو انتخاب همه' : 'انتخاب همه'} · {fmtNum(filtered.length)} نفر</button>}
    {!filtered.length && <p className="py-4 text-sm">قرضدار دیگری پیدا نشد.</p>}
    {filtered.slice(0,limit).map(row => {
      const c = row.c
      return <label key={c.uuid} className="flex min-h-14 items-center gap-2 border-b border-[var(--border-subtle)] py-2 text-sm">
        <input type="checkbox" className="size-5 shrink-0" checked={picked.has(c.uuid!)} onChange={e => toggle([row], e.target.checked)} />
        <span className="min-w-0 grow break-words"><b>{c.name}</b> {c.fatherName && 'ولد ' + c.fatherName}
          <small className="block">{[row.wholesale ? 'عمده' : 'پرچون', c.area || 'بدون منطقه', c.phone || c.address].filter(Boolean).join(' · ')}</small>
        </span>
        <span className="font-bold">{fmtMoney(c.balance)}</span>
      </label>
    })}
    {limit < filtered.length && <button className="party-action w-full" onClick={() => setLimit(limit+40)}>دیدن بقیه</button>}
    <div className="sticky bottom-0 bg-[var(--surface)] py-2">
      <div className="flex flex-wrap items-center justify-between text-sm font-bold">
        <span>{fmtNum(selected.length)} نفر · {sum(selected)}</span>
        {!!selected.length && <button className="min-h-11 underline" onClick={() => setPicked(new Set())}>لغو انتخاب‌ها</button>}
      </div>
      <PrimaryBtn disabled={!selected.length} onClick={async () => {
        if (await save(plan, when, selected.map(r => r.c))) close()
      }}>افزودن به لست {days[when]}</PrimaryBtn>
    </div>
  </Modal>
}
