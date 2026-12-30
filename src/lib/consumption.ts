import { validConsumption } from './consumptionReceipt'
import { accessFlags, db, type Customer, type Payment, type Supplier } from '../db'
import { computeCustomerBalances } from './integrity'
import { applyDocument } from './effects'
import { hasUnlistedOwnerShare } from './ops'
import { participatesOn } from './shareSchedule'

const tables = [db.settings, db.payments, db.customers, db.suppliers, db.sales, db.returns]
const guard = { missing: 'حساب مشتری پیدا نشد', rejectDeleted: true, wholeNumbers: 'مبلغ باید به افغانی کامل باشد' }

async function checkAccess(date: number) {
  const role = ((await db.settings.get('cachedProfile'))?.value as { role?: string } | undefined)?.role
  if (accessFlags.readOnly || accessFlags.isStaff || (role && role !== 'owner'))
    throw new Error('تنها مالک می‌تواند دریافت جنس مصرفی را تغییر دهد.')
  const closed = Number((await db.settings.get('partnershipClosedThrough'))?.value ?? 0)
  if (date < closed) throw new Error('این دورهٔ شراکت بسته شده است.')
}

export function receiveConsumption(customer: Customer, item: string, amount: number,
  type: 'business' | 'home', partner?: Supplier | null) {
  return db.transaction('rw', tables, async () => {
    const date = Date.now()
    await checkAccess(date)
    const c = await db.customers.get(customer.id!)
    if (!c || !c.uuid || c.deleted || c.uuid !== customer.uuid || c.name !== customer.name || c.balance !== customer.balance)
      throw new Error('حساب مشتری تغییر کرده است. دوباره بررسی کنید.')
    if (!item.trim() || !['business', 'home'].includes(type)) throw new Error('جنس و نوع مصرف را مشخص کنید.')
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > c.balance)
      throw new Error('قیمت توافقی باید از صفر بیشتر و از باقی قرض بیشتر نباشد.')
    const [sales, payments, returns] = await Promise.all([
      db.sales.where('customerId').equals(c.id!).filter(s => !s.deleted).toArray(),
      db.payments.where('[partyType+partyId]').equals(['customer', c.id!]).filter(p => !p.deleted).toArray(),
      db.returns.where('kind').equals('customer').filter(r => !r.deleted && r.partyId === c.id).toArray()
    ])
    if (computeCustomerBalances(sales, payments, returns).get(c.id!) !== c.balance)
      throw new Error('باقی قرض با دفتر مشتری برابر نیست. نخست حساب را بررسی کنید.')
    let partnerName: string | undefined
    if (type === 'home') {
      const partners = await db.suppliers.filter(s => !s.deleted && s.kind === 'partner').toArray()
      if (partner) {
        const owner = partners.find(p => p.id === partner.id && p.uuid === partner.uuid && p.name === partner.name)
        if (!owner || !participatesOn(owner, date)) throw new Error('شریک فعال را انتخاب کنید.')
        partnerName = owner.name
      } else if (partners.length && (partner !== null || !hasUnlistedOwnerShare(partners, date))) {
        throw new Error('این مصرف خانه از سهم کدام شریک کم شود؟')
      }
    }
    const p: Payment = {
      date, partyId: c.id!, partyName: c.name, partyType: 'customer', amount, via: 'goods', cashDelta: 0,
      consumption: { type, item: item.trim(), partnerName }, note: item.trim()
    }
    await applyDocument('payments', p, 1, guard)
    return db.payments.add(p)
  })
}

export function undoConsumption(payment: Payment) {
  return db.transaction('rw', tables, async () => {
    const p = await db.payments.get(payment.id!)
    if (!p || p.deleted || !p.consumption || !p.uuid || p.uuid !== payment.uuid ||
        !validConsumption(p, payment))
      throw new Error('سند پیدا نشد یا قبلاً برگشت شده است.')
    await checkAccess(p.date)
    await applyDocument('payments', p, -1, guard)
    await db.payments.update(p.id!, { deleted: true, cancelledAt: Date.now(), cancelledReason: 'برگشت جنس مصرفی بابت قرض' })
  })
}
