import { readPlan } from './debtPlan'
import { accessFlags, db, newUuid, type Customer, type DebtContact, type Payment } from '../db'
import { daysLate, promiseTimestamp, shopDay, withCurrentPromises } from './paymentPromise'
import { phoneKey } from './customerContact'
import { readCollections } from './customerCollections'
import { addCalendarDays, toLatinDigits } from './format'
import { normalizeSearch } from './search'

export const channels = { call: 'تماس', visit: 'مراجعه', message: 'پیام' }
export const results = { promise: 'وعدهٔ پرداخت داد', noAnswer: 'جواب نداد', missed: 'وعده را عملی نکرد', noPhone: 'شماره نداریم', again: 'دوباره پیگیری شود' }
const day = 86400000
export function wholeAmount(value: string) {
  const raw = toLatinDigits(value.trim())
  if (!/^(?:\d+|\d{1,3}(?:[,٬]\d{3})+)$/.test(raw)) return 0
  const digits = raw.replace(/[,٬]/g, '')
  return Number.isSafeInteger(Number(digits)) ? Number(digits) : 0
}

export function contactNumber(phone?: string) {
  if (!phone || !/^[+\d ().-]+$/.test(toLatinDigits(phone.trim()))) return ''
  const digits = phoneKey(phone)
  if (digits.length === 9) return '93' + digits
  if (phone.trim().startsWith('+') && digits.length >= 10 && digits.length <= 15) return digits
  return ''
}

export const regionKey = (c: Customer) => normalizeSearch(c.area ?? '') || '-'
const calendarDay = (date: number) => Math.floor(date / day) * day

// Payment promises are calendar dates. Contact timestamps are instants in Kabul.
export function nextContact(c: Customer, today: number, latest?: Payment, weekday = -1) {
  const last = c.contacts?.[0]
  const lastDay = Math.max(last ? shopDay(last.at) : 0, latest ? shopDay(latest.date) : 0)
  const promise = c.promiseDate ? calendarDay(c.promiseDate) : undefined
  const late = c.promiseDate ? daysLate(c.promiseDate, today) : 0
  const manual = last?.next ? calendarDay(last.next) : undefined
  const wholesale = c.type === 'wholesale'
  let next = lastDay ? lastDay + (wholesale ? 1 : 7) * day : today
  if (!wholesale && weekday >= 0) {
    const anchor = lastDay || today - day
    next = anchor + ((weekday - new Date(anchor).getUTCDay() + 7) % 7 || 7) * day
  }
  // A specific promise overrides the routine. A subsequent call can reschedule
  // the follow-up without changing an overdue payment date.
  const latestAt = Math.max(last?.at ?? 0, latest?.date ?? 0)
  const activePromise = promise && (promise > lastDay || (c.promiseSetAt ?? 0) >= latestAt)
  if (activePromise) next = promise
  if (manual && last && last.at >= Math.max(latest?.date ?? 0, c.promiseSetAt ?? 0)) {
    next = activePromise ? Math.min(manual, promise) : manual
  }
  return { c, next, late, last, latest, phone: contactNumber(c.phone), wholesale }
}

export async function debtBoard(today: number, weekday: number) {
  const plan = await readPlan(today)
  const [customers, report] = await Promise.all([
    db.customers.filter(c => !c.deleted && (c.balance > 0 || plan.today.has(c.uuid!))).toArray().then(withCurrentPromises),
    // Cover both sides of Kabul midnight on devices outside Afghanistan.
    readCollections(addCalendarDays(Date.now(), 1))
  ])
  const latest = new Map<number, Payment>()
  const week = today - ((new Date(today).getUTCDay() + 1) % 7) * day
  let cash = 0, goods = 0
  for (const p of report.receipts()) {
    const date = shopDay(p.date)
    if (date > today) continue
    if (!latest.has(p.partyId)) latest.set(p.partyId, p)
    if (date < week) continue
    if (p.goodsReceipt || p.consumption) goods += p.amount
    else cash += p.amount
  }
  const rows = customers.map(c => nextContact(c, today, latest.get(c.id!), weekday))
    .sort((a,b) => (a.next <= today && b.next <= today ? b.late - a.late : 0) ||
      a.next - b.next || b.c.balance - a.c.balance)
  return { rows, cash, goods, plan }
}

export async function saveContact(target: Customer, channel: DebtContact['channel'], result: DebtContact['result'],
  promiseDate: string, amount: number | undefined, nextDate: string, note: string) {
  await db.transaction('rw', db.customers, async () => {
    if (accessFlags.readOnly || accessFlags.isStaff) throw new Error('اجازهٔ ثبت پیگیری را ندارید.')
    const c = await db.customers.get(target.id!)
    if (!c || c.deleted || c.uuid !== target.uuid || c.name !== target.name || c.balance <= 0 ||
        c.balance !== target.balance || c.promiseSetAt !== target.promiseSetAt || c.contacts?.[0]?.id !== target.contacts?.[0]?.id)
      throw new Error('حساب تغییر کرده است. دوباره بررسی کنید.')
    const at = Date.now()
    const today = shopDay(at)
    const promise = result === 'promise' ? promiseTimestamp(promiseDate) : undefined
    const next = nextDate ? promiseTimestamp(nextDate) : undefined
    if ([promise, next].some(date => date !== undefined && (!Number.isFinite(date) || daysLate(date, today) > 0)))
      throw new Error('تاریخ باید امروز یا پس از امروز باشد.')
    if (amount !== undefined && (!promise || !Number.isSafeInteger(amount) || amount <= 0 || amount > c.balance))
      throw new Error('مبلغ وعده باید از صفر بیشتر و از باقی قرض بیشتر نباشد.')
    const entry: DebtContact = { id: newUuid(), at, channel, result, promise, amount, next, note: note.trim() || undefined }
    await db.customers.update(c.id!, {
      contacts: [entry, ...(c.contacts ?? [])],
      ...(promise ? { promiseDate: promise, promiseSetAt: at } : {})
    })
  })
}
