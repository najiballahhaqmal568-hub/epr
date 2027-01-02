import { useState } from 'react'
import AssetOrigins from './AssetOrigins'
import AccountDetail from '../AccountDetail'
import { AmountDetails } from '../../components/AmountDetails'
import { balanceToday } from '../../lib/fixedExpenses'
import { boxOf } from '../../lib/financialPosting'
import { computeNetWorth } from '../../lib/networth'
import { landedUnitCost } from '../../lib/costing'
import { MOVE_LABELS } from '../expenses/labels'
import { useAccountingDay } from '../../lib/useAccountingDay'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, landingUnpaidOf } from '../../db'
import { Modal, Skeleton } from '../../components/ui'
import { fmtMoney, fmtNum } from '../../lib/format'
import { explainCash, explainPayables, explainReceivables, explainStock, type SourceRow } from '../../lib/numberSources'

export type ExplainKind = 'receivables' | 'cash' | 'stock' | 'payables' | 'assets'

const TITLES: Record<ExplainKind, string> = {
  assets: 'دارایی خالص تجارت',
  receivables: 'طلب از مشتریان از کجا آمد',
  cash: 'صندوق از کجا آمد',
  stock: 'موجودی گدام از کجا آمد',
  payables: 'قرض ما از کجا آمد'
}
const GO: Record<ExplainKind, { target: string; label: string }> = {
  assets: { target: 'reports', label: 'دیدن راپورها' },
  receivables: { target: 'accounts', label: 'دیدن حساب‌ها' },
  cash: { target: 'cash', label: 'دیدن صندوق و حرکت‌ها' },
  stock: { target: 'inventory', label: 'دیدن گدام' },
  payables: { target: 'accounts', label: 'دیدن حساب‌ها' }
}

function Rows({ rows, pairs, showValue, open }: { rows: SourceRow[]; open: (row: SourceRow) => void; pairs?: boolean; showValue?: boolean }) {
  return <div className="explain-rows">
    {rows.map(row => <button type="button" onClick={() => open(row)} key={row.key} className="explain-row">
      <span className="min-w-0">{row.label}{row.note && <small>{row.note}</small>}</span>
      <span className="explain-amount">
        {pairs ? `${fmtNum(row.amount)} جوړه` : fmtMoney(row.amount)}
        {showValue && row.value !== undefined && <small>{fmtMoney(row.value)}</small>}
      </span>
    </button>)}
  </div>
}

/** «این عدد از کجا آمد؟» برای کارت‌های خلاصهٔ حساب — همان قاعدهٔ lib/networth.ts. */
export default function ExplainModal({ kind, isStaff, onClose, goTo }: { kind: ExplainKind; isStaff?: boolean; onClose: () => void; goTo: (target: string) => void }) {
  const [child, setChild] = useState<ExplainKind | null>(null)
  const [source, setSource] = useState<SourceRow | null>(null)
  useAccountingDay()
  const data = useLiveQuery(async () => {
    const [customers, suppliers, movements, products, variants] = await Promise.all([
      db.customers.toArray(), db.suppliers.toArray(), db.cashMovements.toArray(), db.products.toArray(), db.variants.toArray()
    ])
    const purchases = kind === 'payables' || kind === 'assets' ? await db.purchases.filter(p => !p.deleted).toArray() : []
    return { customers, suppliers, movements, products, variants, purchases }
  }, [kind])
  const go = () => { onClose(); goTo(GO[kind].target) }
  function drillDown() {
    if (!source || !data) return null
    const close = () => setSource(null)
    const { key, label } = source
    const id = Number(key.slice(1))
    if (kind === 'cash') {
      const lines = data.movements.filter(m => !m.deleted && boxOf(m) === label).sort((a,b) => b.date - a.date)
        .map(m => ({ label: MOVE_LABELS[m.type], note: m.note, date: m.date, amount: m.amount }))
      return <AmountDetails title={'حرکت‌های ' + label} value={lines.reduce((sum, l) => sum + l.amount, 0)} lines={lines} onClose={close} />
    }
    if (kind === 'stock') {
      const items = data.variants.filter(v => !v.deleted && v.productId === id && v.stockQty)
      return <Modal title={label} onClose={close}>
        {items.map(v => <p key={v.id} className="explain-row">
          {[v.size, v.color].filter(Boolean).join(' ')} {fmtNum(v.stockQty)} جوره
          {!isStaff && <span>× {fmtMoney(v.purchasePrice)} = {fmtMoney(v.stockQty * v.purchasePrice)}</span>}
        </p>)}
      </Modal>
    }
    if (key === 'transit') {
      const lines = data.purchases.filter(p => !p.directTrade && p.received === false).map(p => ({
        label: p.supplierName, date: p.date,
        amount: p.lines.reduce((sum, l) => sum + l.qty * landedUnitCost(p, l.unitCost), 0)
      }))
      return <AmountDetails title={label} value={lines.reduce((sum, l) => sum + l.amount, 0)} lines={lines} onClose={close} />
    }
    if (key[0] === 'p') {
      const purchase = data.purchases.find(p => p.id === id)
      if (!purchase) return null
      const cost = purchase.landingCost ?? 0
      const amount = landingUnpaidOf(purchase)
      return <AmountDetails title={label} value={amount} lines={[
        { label: 'مصارف رسیدن جنس', date: purchase.date, amount: cost },
        { label: 'از این جمله پرداخت شده', amount: -(cost - amount) }
      ]} onClose={close} />
    }
    if (key[0] === 'c') {
      const customer = data.customers.find(c => c.id === id && !c.deleted)
      return customer && <AccountDetail account={{ customer }} onClose={close} />
    }
    const supplier = data.suppliers.find(s => s.id === id && !s.deleted && s.kind !== 'partner')
    return supplier && <AccountDetail account={{ supplier }} onClose={close} />
  }
  const credits = !isStaff && kind === 'receivables' ? data?.suppliers
    .filter(s => !s.deleted && s.kind !== 'partner' && balanceToday(s) < 0)
    .map(s => ({ key: 's' + s.id, label: s.name, amount: -balanceToday(s) })) ?? [] : []
  return <Modal title={credits.length ? 'طلب و پیش‌پرداخت ما' : TITLES[kind]} onClose={onClose}>
    {!data && <Skeleton rows={4} />}
    {data && !isStaff && kind === 'assets' && (() => {
      const w = computeNetWorth(data)
      const debt = w.payables + w.loans + w.unpaidLanding + w.customerCredits
      const rows = [
        ['cash', 'موجودی صندوق', w.cash],
        ['stock', 'ارزش اجناس گدام', w.stock],
        ['transit', 'جنس در راه', w.inTransit],
        ['receivables', 'طلب و پیش‌پرداخت ما', w.receivables + w.supplierCredits],
        ['payables', 'قرض ما به دیگران', -debt || 0]
      ] as const
      const rounding = w.assets - rows.reduce((sum, row) => sum + row[2], 0)
      return <>
        <p className="explain-total">مجموع: <strong>{fmtMoney(w.assets)}</strong></p>
        <div className="explain-rows">
          {rows.map(([target, label, amount]) => <button className="explain-row" key={target}
            onClick={() => target === 'transit' ? setSource({ key: target, label, amount }) : setChild(target)}>
            <span>{label}</span><strong className="explain-amount">{fmtMoney(amount)}</strong>
          </button>)}
          {!!rounding && <p className="explain-row">فرق گرد کردن ارقام {fmtMoney(rounding)}</p>}
        </div>
        <AssetOrigins />
        <p className="explain-note">دارایی خالص پس از کسر قرض‌ها است. قیمت اجناس گدام به نرخ خرید با مصارف رسیدن حساب می‌شود.</p>
      </>
    })()}
    {data && kind === 'receivables' && (() => {
      const e = explainReceivables(data.customers)
      return <>
        <p className="explain-total">مجموع: <strong>{fmtMoney(e.total + Math.round(credits.reduce((n, r) => n + r.amount, 0)))}</strong> — {fmtNum(e.rows.length)} مشتری قرضدار</p>
        {e.rows.length === 0 ? <p className="text-sm text-slate-500">هیچ مشتری قرضدار نیست.</p> : <Rows open={setSource} rows={e.rows} />}
        {credits.length > 0 && <>
          <h3 className="my-2 text-sm font-bold">طلب از دیگران و پیش‌پرداخت‌ها</h3>
          <Rows open={setSource} rows={credits} />
        </>}
        <p className="explain-note">پیشکی مشتریان (طلب آن‌ها از ما) در این عدد نیست.</p>
      </>
    })()}
    {data && kind === 'cash' && (() => {
      const e = explainCash(data.movements)
      return <>
        <p className="explain-total">مجموع همهٔ جاها: <strong>{fmtMoney(e.total)}</strong></p>
        <Rows open={setSource} rows={e.rows} />
        <p className="explain-note">هر جا جمع ورود و خروج پول همان جاست. برای دیدن هر حرکت، صندوق را باز کنید.</p>
      </>
    })()}
    {data && kind === 'stock' && (() => {
      const e = explainStock(data.products, data.variants)
      return <>
        <p className="explain-total">مجموع: {!isStaff && <strong>{fmtMoney(e.value)} · </strong>}{fmtNum(e.total)} جوره</p>
        {e.rows.length === 0 ? <p className="text-sm text-slate-500">گدام خالی است.</p> : <Rows open={setSource} rows={e.rows} pairs showValue={!isStaff} />}
        {!isStaff && <p className="explain-note">ارزش به قیمت تمام‌شده (با مصارف رسیدن) حساب شده است.</p>}
      </>
    })()}
    {data && kind === 'payables' && (() => {
      const e = explainPayables(data.suppliers)
      const landing = data.purchases.filter(p => landingUnpaidOf(p) > 0).map(p => ({ key: 'p' + p.id, label: p.supplierName, amount: landingUnpaidOf(p) }))
      const credits = data.customers.filter(c => !c.deleted && c.balance < 0)
        .map(c => ({ key: 'c' + c.id, label: c.name, amount: -c.balance }))
      const groups = [
        { name: 'فروشندگان، صرافان و طلبکاران مصارف', ...e },
        { name: 'قرض از اشخاص', ...e.loans },
        { name: 'مصارف باقی‌ماندهٔ رسیدن جنس', rows: landing, total: Math.round(landing.reduce((n, r) => n + r.amount, 0)) },
        { name: 'پیشکی مشتریان', rows: credits, total: Math.round(credits.reduce((n, r) => n + r.amount, 0)) }
      ]
      const total = groups.reduce((sum, group) => sum + group.total, 0)
      return <>
        <p className="explain-total">مجموع: <strong>{fmtMoney(total)}</strong></p>
        {total === 0 && <p className="text-sm text-slate-500">قرض باقی نمانده است.</p>}
        {groups.filter(group => group.rows.length).map(group => <section key={group.name} className="mt-3">
          <h3 className="text-sm font-bold">{group.name} · {fmtMoney(group.total)}</h3>
          <Rows open={setSource} rows={group.rows} />
        </section>)}
        <p className="explain-note">سرمایهٔ شرکا در قرض حساب نمی‌شود.</p>
      </>
    })()}
    {drillDown()}
    {child && <ExplainModal kind={child} isStaff={isStaff} goTo={target => { onClose(); goTo(target) }} onClose={() => setChild(null)} />}
    <button className="primary-button mt-4" onClick={go}>{GO[kind].label}</button>
  </Modal>
}
