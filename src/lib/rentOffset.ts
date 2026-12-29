import { accessFlags, db, type Payment, type Supplier } from '../db'
import { applyDocument } from './effects'
import { payableLimit, rentCategories } from './fixedExpenses'

export interface RentDebtor {
  type: Payment['partyType']
  id: number
  uuid: string
  name: string
  phone?: string
  outstanding: number
}

export function isRent(s: Supplier) {
  return !s.deleted && s.kind === 'expenseCreditor' && !!s.fixedContract && rentCategories.includes(s.fixedContract.category)
}

export async function rentDebtors(): Promise<RentDebtor[]> {
  const [customers, lenders] = await Promise.all([
    db.customers.filter(c => !c.deleted && c.balance > 0 && !!c.uuid).toArray(),
    db.suppliers.filter(s => !s.deleted && s.kind === 'lender' && s.balance < 0 && !!s.uuid).toArray()
  ])
  return [
    ...customers.map(c => ({ type: 'customer' as const, id: c.id!, uuid: c.uuid!, name: c.name, phone: c.phone, outstanding: c.balance })),
    ...lenders.map(l => ({ type: 'supplier' as const, id: l.id!, uuid: l.uuid!, name: l.name, phone: l.phone, outstanding: -l.balance }))
  ]
}

const tables = [db.payments, db.customers, db.suppliers, db.settings]
const guard = { missing: 'حساب یافت نشد', rejectDeleted: true, wholeNumbers: 'مبلغ باید به افغانی کامل باشد' }
async function checkPosting(date: number) {
  if (accessFlags.isStaff || accessFlags.readOnly) throw new Error('اجازهٔ تغییر حساب کرایه را ندارید')
  const closed = Number((await db.settings.get('partnershipClosedThrough'))?.value ?? 0)
  if (date < closed) throw new Error('دورهٔ شراکت این انتقال بسته شده است')
}

// One non-cash payment, two ledger effects. The original sale or loan stays intact.
export function offsetRent(source: RentDebtor, target: Supplier, amount: number, note = '') {
  return db.transaction('rw', tables, async () => {
    const date = Date.now()
    await checkPosting(date)
    const account = await db.suppliers.get(target.id!)
    if (!account || !isRent(account) || !account.uuid || account.uuid !== target.uuid ||
        account.name !== target.name || account.balance !== target.balance || account.fixedContract?.total !== target.fixedContract?.total)
      throw new Error('حساب کرایه تغییر کرده است. دوباره بررسی کنید.')
    const customer = source.type === 'customer'
    const person = customer ? await db.customers.get(source.id) : await db.suppliers.get(source.id)
    if (!person || person.deleted || !person.uuid || person.uuid !== source.uuid || person.name !== source.name ||
        (!customer && (!('kind' in person) || person.kind !== 'lender')) ||
        (customer ? person.balance : -person.balance) !== source.outstanding)
      throw new Error('حساب شخص تغییر کرده است. دوباره بررسی کنید.')
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > source.outstanding || amount > payableLimit(account))
      throw new Error('مبلغ باید از صفر بیشتر باشد و از طلب ما یا باقی کرایه بیشتر نباشد.')
    const payment: Payment = {
      date, partyId: source.id, partyType: source.type, partyName: person.name, amount: customer ? amount : -amount,
      via: 'rent', cashDelta: 0, contractSupplierId: account.id,
      rentOffset: { contractUuid: account.uuid, contractName: account.name, sourceUuid: person.uuid },
      note: [account.name, note.trim()].filter(Boolean).join(' · ')
    }
    await applyDocument('payments', payment, 1, guard)
    return db.payments.add(payment)
  })
}

export function undoRentOffset(target: Supplier, payment: Payment) {
  return db.transaction('rw', tables, async () => {
    const p = await db.payments.get(payment.id!)
    if (!p || p.deleted || !p.uuid || p.uuid !== payment.uuid || !p.rentOffset || p.via !== 'rent' ||
        p.contractSupplierId !== target.id || p.rentOffset.contractUuid !== target.uuid ||
        p.amount !== payment.amount || p.rentOffset.sourceUuid !== payment.rentOffset?.sourceUuid)
      throw new Error('انتقال پیدا نشد یا قبلاً برگشت شده است.')
    await checkPosting(p.date)
    const account = await db.suppliers.get(target.id!)
    const person = p.partyType === 'customer' ? await db.customers.get(p.partyId) : await db.suppliers.get(p.partyId)
    if (!account || !isRent(account) || account.uuid !== target.uuid || person?.uuid !== p.rentOffset.sourceUuid ||
        (p.partyType === 'supplier' && (!('kind' in person) || person.kind !== 'lender')))
      throw new Error('حساب شخص یا قرارداد یافت نشد')
    await applyDocument('payments', p, -1, guard)
    await db.payments.update(p.id!, { deleted: true, cancelledAt: Date.now(), cancelledReason: 'برگشت انتقال از قرض به کرایه' })
  })
}
