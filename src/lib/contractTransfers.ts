import { db, type Expense, type SaleLine, type Supplier } from '../db'
import { applyDocument } from './effects'
import { payableLimit } from './fixedExpenses'
import { boxOf, expenseCashPaid, expenseCreditAmount } from './ops'

export interface TransferSource {
  expense: Expense
  method: 'cash' | 'goods'
  groupUuid?: string
  lines?: SaleLine[]
}

// An ambiguous match is never a receipt. Old shoe expenses don't carry the
// sale UUID, but checkout wrote all three documents at the same instant.
function uniqueBy<T>(rows: T[], key: (row: T) => string) {
  const index = new Map<string, T | null>()
  for (const row of rows) {
    const k = key(row)
    index.set(k, index.has(k) ? null : row)
  }
  return index
}

const tables = [db.expenses, db.cashMovements, db.payments, db.sales, db.returns, db.settings, db.suppliers]
const closedThrough = async () => Number((await db.settings.get('partnershipClosedThrough'))?.value ?? 0)

async function sources(): Promise<TransferSource[]> {
  const [closed, rows, cash, payments, sales, returns] = await Promise.all([
    closedThrough(),
    db.expenses.orderBy('date').reverse().filter(e => !e.deleted && e.type === 'business').toArray(),
    db.cashMovements.filter(m => !m.deleted && !m.cancelledReason && m.type === 'expense' && m.amount < 0).toArray(),
    db.payments.filter(p => !p.deleted && p.partyType === 'supplier' && p.expenseCreditorSettlement === 'goods').toArray(),
    db.sales.filter(s => !s.deleted && !!s.expenseCreditorId && !!s.groupUuid).toArray(),
    db.returns.filter(r => !r.deleted && r.kind === 'customer').toArray()
  ])
  const cashByUuid = uniqueBy(cash, m => m.uuid ?? '')
  const cashByRef = uniqueBy(cash, m => [m.refId, m.date, -m.amount].join('/'))
  const key = (e: Expense) => [e.creditorId, e.date, e.amount].join('/')
  const credits = uniqueBy(rows.filter(e => e.creditorId && e.creditAmount === e.amount), key)
  const byCredit = uniqueBy(payments, p => [p.partyId, p.date, p.amount].join('/'))
  const byGroup = uniqueBy(sales, s => s.groupUuid!)
  const returned = new Set(returns.map(r => r.refId))
  const used = new Set(rows.map(e => e.contractTransfer?.groupUuid))
  const result: TransferSource[] = []
  for (const e of rows) {
    if (!e.uuid || !e.id || e.contractTransfer || e.shopClosed || e.correctedByUuid || e.cashReversalUuid ||
        e.shippingPaymentUuid || e.drawAmount != null || !Number.isSafeInteger(e.amount) || e.amount <= 0 ||
        e.date < closed || e.date > Date.now()) continue
    if (expenseCashPaid(e) === e.amount && !expenseCreditAmount(e)) {
      const m = e.cashPostingUuid ? cashByUuid.get(e.cashPostingUuid) : cashByRef.get([e.id, e.date, e.amount].join('/'))
      if (m && m.date === e.date && m.amount === -e.amount && boxOf(m) === boxOf(e))
        result.push({ expense: e, method: 'cash' })
      continue
    }
    if (!e.creditorId || expenseCashPaid(e) || credits.get(key(e)) !== e) continue
    const p = byCredit.get(key(e))
    if (!p?.groupUuid || used.has(p.groupUuid) || p.via !== 'goods' || p.cashDelta !== 0 || p.settlementExcessMode) continue
    const s = byGroup.get(p.groupUuid)
    if (!s || s.date !== e.date || s.expenseCreditorId !== e.creditorId || s.total !== e.amount ||
        s.cashPaid !== 0 || s.paid !== e.amount || returned.has(s.id) ||
        s.lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0) !== e.amount) continue
    result.push({ expense: e, method: 'goods', groupUuid: p.groupUuid, lines: s.lines })
  }
  return result
}

export function transferableExpenses() {
  return db.transaction('r', tables, sources)
}

async function contractFor(target: Supplier) {
  const account = await db.suppliers.get(target.id!)
  if (!account?.fixedContract || account.deleted || !account.uuid || account.uuid !== target.uuid ||
      account.kind !== 'expenseCreditor') throw new Error('قرارداد یافت نشد')
  return account
}

export async function transferExpense(target: Supplier, selected: TransferSource) {
  await db.transaction('rw', tables, async () => {
    const account = await contractFor(target)
    const { expense: old } = selected
    const source = (await sources()).find(({ expense: e, method, groupUuid }) =>
      e.id === old.id && e.uuid === old.uuid && e.date === old.date && e.amount === old.amount &&
      method === selected.method && groupUuid === selected.groupUuid)
    if (!source) throw new Error('این سند دیگر قابل انتقال نیست. مصارف را دوباره بررسی کنید.')
    const { expense, method, groupUuid } = source
    if (expense.amount > payableLimit(account)) throw new Error('مبلغ مصرف بیشتر از باقی قرارداد است')
    const start = Number((await db.settings.get('partnershipStart'))?.value ?? 0)
    const link = {
      contractSupplierId: account.id,
      contractTransfer: { contractUuid: account.uuid!, contractName: account.name, at: Date.now(),
        method, groupUuid, beforeOpening: expense.date < start }
    }
    // Only the contract leg changes. Replaying the full expense later also
    // includes its original creditor, offset by the existing shoe payment.
    await applyDocument('expenses', { ...link, amount: expense.amount }, 1)
    await db.expenses.update(expense.id!, link)
  })
}

export async function undoExpenseTransfer(target: Supplier, original: Expense) {
  await db.transaction('rw', [db.expenses, db.suppliers, db.settings], async () => {
    const account = await contractFor(target)
    const e = await db.expenses.get(original.id!)
    const link = e?.contractTransfer
    if (!e || e.deleted || !link || e.uuid !== original.uuid || link.at !== original.contractTransfer?.at ||
        e.contractSupplierId !== account.id || link.contractUuid !== account.uuid) throw new Error('انتقال یافت نشد')
    if (e.date < await closedThrough()) throw new Error('دورهٔ این مصرف بسته شده است')
    await applyDocument('expenses', { contractTransfer: link, contractSupplierId: account.id, amount: e.amount }, -1)
    await db.expenses.update(e.id!, {
      contractSupplierId: undefined, contractTransfer: undefined,
      reversedTransfers: [...(e.reversedTransfers ?? []), { ...link, reversedAt: Date.now() }]
    })
  })
}
