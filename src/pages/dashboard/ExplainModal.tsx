import { useLiveQuery } from 'dexie-react-hooks'
import { db, landingUnpaidOf } from '../../db'
import { Modal, Skeleton } from '../../components/ui'
import { fmtMoney, fmtNum } from '../../lib/format'
import { explainCash, explainPayables, explainReceivables, explainStock, type SourceRow } from '../../lib/numberSources'

export type ExplainKind = 'receivables' | 'cash' | 'stock' | 'payables'

const TITLES: Record<ExplainKind, string> = {
  receivables: 'طلب از مشتریان از کجا آمد',
  cash: 'صندوق از کجا آمد',
  stock: 'موجودی گدام از کجا آمد',
  payables: 'قرض ما از کجا آمد'
}
const GO: Record<ExplainKind, { target: string; label: string }> = {
  receivables: { target: 'accounts', label: 'دیدن حساب‌ها' },
  cash: { target: 'cash', label: 'دیدن صندوق و حرکت‌ها' },
  stock: { target: 'inventory', label: 'دیدن گدام' },
  payables: { target: 'accounts', label: 'دیدن حساب‌ها' }
}

function Rows({ rows, pairs, showValue }: { rows: SourceRow[]; pairs?: boolean; showValue?: boolean }) {
  return <div className="explain-rows">
    {rows.map(row => <div key={row.key} className="explain-row">
      <span className="min-w-0">{row.label}{row.note && <small>{row.note}</small>}</span>
      <span className="explain-amount">
        {pairs ? `${fmtNum(row.amount)} جوړه` : fmtMoney(row.amount)}
        {showValue && row.value !== undefined && <small>{fmtMoney(row.value)}</small>}
      </span>
    </div>)}
  </div>
}

/** «این عدد از کجا آمد؟» برای کارت‌های خلاصهٔ حساب — همان قاعدهٔ lib/networth.ts. */
export default function ExplainModal({ kind, isStaff, onClose, goTo }: { kind: ExplainKind; isStaff?: boolean; onClose: () => void; goTo: (target: string) => void }) {
  const data = useLiveQuery(async () => {
    const [customers, suppliers, movements, products, variants] = await Promise.all([
      db.customers.toArray(), db.suppliers.toArray(), db.cashMovements.toArray(), db.products.toArray(), db.variants.toArray()
    ])
    const purchases = kind === 'payables' ? await db.purchases.filter(p => !p.deleted && landingUnpaidOf(p) > 0).toArray() : []
    return { customers, suppliers, movements, products, variants, purchases }
  }, [kind])
  const go = () => { onClose(); goTo(GO[kind].target) }
  return <Modal title={TITLES[kind]} onClose={onClose}>
    {!data && <Skeleton rows={4} />}
    {data && kind === 'receivables' && (() => {
      const e = explainReceivables(data.customers)
      return <>
        <p className="explain-total">مجموع: <strong>{fmtMoney(e.total)}</strong> — {fmtNum(e.rows.length)} مشتری قرضدار</p>
        {e.rows.length === 0 ? <p className="text-sm text-slate-500">هیچ مشتری قرضدار نیست.</p> : <Rows rows={e.rows} />}
        <p className="explain-note">پیشکی مشتریان (طلب آن‌ها از ما) در این عدد نیست.</p>
      </>
    })()}
    {data && kind === 'cash' && (() => {
      const e = explainCash(data.movements)
      return <>
        <p className="explain-total">مجموع همهٔ جاها: <strong>{fmtMoney(e.total)}</strong></p>
        <Rows rows={e.rows} />
        <p className="explain-note">هر جا جمع ورود و خروج پول همان جاست. برای دیدن هر حرکت، صندوق را باز کنید.</p>
      </>
    })()}
    {data && kind === 'stock' && (() => {
      const e = explainStock(data.products, data.variants)
      return <>
        <p className="explain-total">مجموع: {!isStaff && <strong>{fmtMoney(e.value)} · </strong>}{fmtNum(e.total)} جوره</p>
        {e.rows.length === 0 ? <p className="text-sm text-slate-500">گدام خالی است.</p> : <Rows rows={e.rows} pairs showValue={!isStaff} />}
        {!isStaff && <p className="explain-note">ارزش به قیمت تمام‌شده (با مصارف رسیدن) حساب شده است.</p>}
      </>
    })()}
    {data && kind === 'payables' && (() => {
      const e = explainPayables(data.suppliers)
      const landing = data.purchases.map(p => ({ key: 'p' + p.id, label: p.supplierName, amount: landingUnpaidOf(p) }))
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
          <Rows rows={group.rows} />
        </section>)}
        <p className="explain-note">سرمایهٔ شرکا در قرض حساب نمی‌شود.</p>
      </>
    })()}
    <button className="primary-button mt-4" onClick={go}>{GO[kind].label}</button>
  </Modal>
}
