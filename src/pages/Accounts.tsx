import DebtFollowUp from './customers/DebtFollowUp'
import { Icon } from '../components/Icon'
import { findPeople, personAccounts, type PersonAccount } from '../lib/personAccounts'
import AccountDetail from './AccountDetail'
import CollectionsReport from './customers/CollectionsReport'
import { useAccountingDay } from '../lib/useAccountingDay'
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { accessFlags, db } from '../db'
import { fmtMoney, fmtNum } from '../lib/format'
import { SIDE_LABEL, SIDE_TONE, sideOf, totals, type Side } from '../lib/accountWords'
import { Empty, inputCls } from '../components/ui'

function AccountRow({ row, open }: { row: PersonAccount; open: () => void }) {
  const { person, role, net, partner } = row
  const side = sideOf(net)
  const contract = 'fixedContract' in person && person.fixedContract
  return <button className="account-row" onClick={open}>
    <span className="account-initial" data-side={partner ? 'settled' : side} aria-hidden="true">{row.name.trim().slice(0, 1)}</span>
    <span className="min-w-0 flex-1"><strong className="break-words">{person.name}</strong>
      <small>{role}{'area' in person && person.area && ' · ' + person.area}{'fatherName' in person && person.fatherName && ' · ولد ' + person.fatherName}
        {person.phone && <bdi dir="ltr"> {person.phone}</bdi>}</small>
    </span>
    <span className="max-w-[48%] break-words text-end">
      {partner && 'supplier' in row.account
        ? <><strong>{fmtMoney(row.account.supplier.capital ?? 0)}</strong><small>سرمایه</small></>
        : <><strong className={SIDE_TONE[side]}>{fmtMoney(Math.abs(net))}</strong>
          <small>{contract && net > 0 ? 'پیش‌پرداخت' : SIDE_LABEL[side]}{contract && ' تا امروز'}</small></>}
    </span>
  </button>
}

type PurchaseView = 'history' | 'suppliers' | 'sarrafs' | 'lenders' | 'candidates'
export default function Accounts({ openCustomers, openPurchases, openExpenses }: {
  openCustomers: () => void; openPurchases: (view: PurchaseView) => void; openExpenses: () => void
}) {
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [filter, setFilter] = useState<Side | null>(null)
  const today = useAccountingDay()
  const staff = accessFlags.isStaff
  const accounts = useLiveQuery(async () => {
    const [customers, suppliers] = await Promise.all([
      db.customers.filter(p => !p.deleted).toArray(),
      db.suppliers.filter(p => !p.deleted && (!staff || p.kind !== 'partner')).toArray()
    ])
    return personAccounts(customers, suppliers, today)
  }, [today, staff])
  const ledgers = accounts?.filter(a => !a.partner) ?? []
  const people = search.trim() ? findPeople(accounts ?? [], search) : null
  const account = accounts?.find(a => a.key === selected)
  const groups = people ? [] : (['receive', 'pay', 'settled'] as Side[]).map(side => ({
    side,
    rows: ledgers.filter(a => sideOf(a.net) === side).sort((a, b) => Math.abs(b.net) - Math.abs(a.net) || a.person.name.localeCompare(b.person.name, 'fa'))
  })).filter(g => g.rows.length > 0 && (!filter || g.side === filter))
  const sums = totals(ledgers.map(a => a.net))
  const renderRow = (a: PersonAccount) => <AccountRow key={a.key} row={a} open={() => setSelected(a.key)} />
  const close = () => setSelected(null)
  return <div className="p-4">
    <div className="page-heading"><div><h1>حساب‌ها</h1><p>با نام، شمارهٔ تماس یا منطقه جستجو کنید.</p></div></div>
    <DebtFollowUp />
    <CollectionsReport />
    <div className="relative">
      <Icon name="search" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" />
      <input className={inputCls + ' pr-11'} aria-label="جستجوی حساب" placeholder="نام، شمارهٔ تماس یا منطقه…" value={search} onChange={e => { setSearch(e.target.value); setFilter(null) }} />
    </div>
    {!people && <>
    <details className="surface my-4 p-4"><summary className="font-bold">افزودن و مدیریت حساب‌ها</summary><div className="mt-3 grid grid-cols-2 gap-2">
      <button className="surface p-3" onClick={openCustomers}>مشتریان</button><button className="surface p-3" onClick={() => openPurchases('suppliers')}>تأمین‌کنندگان</button><button className="surface p-3" onClick={() => openPurchases('sarrafs')}>صراف‌ها</button><button className="surface p-3" onClick={() => openPurchases('lenders')}>قرض‌دهندگان</button><button className="surface p-3" onClick={openExpenses}>طلبکاران مصارف</button>
    </div></details>
    <dl className="summary-strip">
      {(['receive', 'pay'] as const).map(side => <div key={side} className={filter === side ? 'ring-2 ring-teal-600' : ''}>
        <Icon name={side === 'receive' ? 'users' : 'coins'} />
        <dt>در کل {SIDE_LABEL[side]}</dt>
        <dd className={SIDE_TONE[side]}><button className="min-h-11 w-full text-right" aria-pressed={filter === side}
          aria-label={'تفصیل ' + SIDE_LABEL[side]} onClick={() => setFilter(filter === side ? null : side)}>{fmtMoney(sums[side])} ‹</button></dd>
      </div>)}
    </dl>
    {filter && <button className="mb-2 min-h-11 font-bold text-[var(--action)]" onClick={() => setFilter(null)}>دیدن همهٔ حساب‌ها</button>}
    </>}
    <section className="surface mt-3" aria-label="فهرست حساب‌ها">
      {!accounts ? <p className="p-6 text-center">در حال خواندن حساب‌ها…</p> : people ? <>
        {people.length === 0 && <p className="p-6 text-center">حسابی پیدا نشد.</p>}
        {people.some(group => group.length > 1) && <p className="p-3 text-sm text-slate-600">
          حساب‌های هم‌نام را جدا ببینید. نام پدر و شمارهٔ تماس را بررسی کنید.
        </p>}
        {people.map(rows => <div key={rows[0].key} role="group" aria-label={rows[0].name}>
          <h2 className="bg-[var(--action-tint)] px-4 py-2 font-bold text-[var(--action)]">{rows[0].name} · {fmtNum(rows.length)} حساب</h2>
          {rows.map(renderRow)}
        </div>)}
      </> : <>
      {filter && !groups.length && <p className="p-4">حساب باقی‌دار نیست.</p>}
      {!filter && ledgers.length === 0 && <Empty text="هنوز هیچ حسابی نیست." hint="قرض قبلی مشتریان را از «مشتریان» بنویسید." action={{ label: 'باز کردن دفتر مشتریان', onClick: openCustomers }} />}
      {groups.map(g => <div key={g.side} role="group" aria-label={SIDE_LABEL[g.side]}>
        <p className="px-4 pb-1 pt-4 text-sm font-bold text-slate-600">{SIDE_LABEL[g.side]} <span className="font-normal text-slate-400">· {fmtNum(g.rows.length)} حساب</span></p>
        {g.rows.map(renderRow)}
      </div>)}
      </>}
    </section>
    {account && <AccountDetail account={account.account} onClose={close} />}
  </div>
}
