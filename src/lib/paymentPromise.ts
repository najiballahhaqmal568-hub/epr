import { useEffect, useState } from 'react'
import { db, type Customer, type Payment, type ReturnDoc, type Sale } from '../db'
import { isCustomerCashReceipt } from './directTradeReports'
import { effectsOf } from './effects'
import { fmtDateShort, fromDateInput } from './format'

const dayMs = 86400000
const shopCalendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kabul', year: 'numeric', month: '2-digit', day: '2-digit'
})

// A promise is a calendar date. Keep the existing numeric field for older apps.
// Local noon in both Kabul and Los Angeles used the same UTC date. New entries
// use Kabul noon, irrespective of which device created or edited the promise.
export const promiseInput = (ts: number) => Number.isFinite(new Date(ts).getTime()) ? new Date(ts).toISOString().slice(0, 10) : ''
export const promiseTimestamp = (day: string) => Date.parse(day + 'T12:00:00+04:30')
export const promiseLabel = (ts: number) => fmtDateShort(fromDateInput(promiseInput(ts)))

export function shopDay(now = Date.now()) {
  const parts = shopCalendar.formatToParts(now)
  const part = (type: string) => Number(parts.find(p => p.type === type)?.value)
  return Date.UTC(part('year'), part('month') - 1, part('day'))
}
// Saturday through Friday, using calendar labels returned by shopDay.
export const shopWeekStart = (today: number) => today - ((new Date(today).getUTCDay() + 1) % 7) * dayMs
export const daysLate = (ts: number, today: number) => today / dayMs - Math.floor(ts / dayMs)

export function useShopDay() {
  const [day, setDay] = useState(() => shopDay())
  useEffect(() => {
    const refresh = () => setDay(shopDay())
    const timer = window.setInterval(refresh, 30000)
    window.addEventListener('focus', refresh)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [])
  return day
}

// A payment or return can close the debt a promise belongs to. Derive the
// active promise from the same postings on every device, without writing a
// stale customer profile during sync or erasing the invoice during undo.
export function currentPromises(customers: Customer[], sales: Sale[], payments: Payment[], returns: ReturnDoc[]) {
  const parties = new Map(customers.filter(c => c.promiseDate && !c.deleted).map(c => [c.id!, c]))
  const history = new Map<number, { date: number; delta: number; promised?: number }[]>()
  // A promise for an instalment can be met while the account still has a
  // balance. Recompute from live receipts so cancelling one restores the reminder.
  const collected = new Map<number, number>()
  for (const p of payments) {
    const c = parties.get(p.partyId)
    if (!c?.promiseSetAt || p.partyType !== 'customer' || p.date <= c.promiseSetAt ||
        p.deleted || p.correctedByUuid || p.amount <= 0) continue
    if (isCustomerCashReceipt(p) || p.consumption || p.goodsReceipt?.status === 'active' || p.directPayment)
      collected.set(p.partyId, (collected.get(p.partyId) ?? 0) + p.amount)
  }
  const docs = { sales, payments, returns }
  for (const kind of ['sales', 'payments', 'returns'] as const) {
    for (const doc of docs[kind]) {
      if (doc.deleted) continue
      for (const e of effectsOf(kind, doc)) {
        if (e.table !== 'customers' || !e.id || !parties.has(e.id)) continue
        const events = history.get(e.id) ?? []
        events.push({ date: doc.date, delta: e.delta, promised: 'promiseDate' in doc ? doc.promiseDate : undefined })
        history.set(e.id, events)
      }
    }
  }
  return customers.map(c => {
    const events = history.get(c.id!)
    if (!events || !c.promiseDate) return c
    const instalment = c.contacts?.find(a => a.at === c.promiseSetAt && a.promise === c.promiseDate)?.amount
    if (instalment && (collected.get(c.id!) ?? 0) >= instalment) return { ...c, promiseDate: undefined }
    // Work backwards from the current balance. At equal timestamps a new sale
    // can follow settlement in the same tick. An explicit new promise wins.
    events.sort((a,b) => b.date - a.date || b.delta - a.delta)
    let balance = c.balance
    let closed = balance <= 0
    for (const event of events) {
      if (event.promised === c.promiseDate) {
        if (!closed) return c
        if (c.promiseSetAt === undefined || c.promiseSetAt <= event.date) return { ...c, promiseDate: undefined }
      }
      if (balance <= 0 && event.delta < 0 && balance - event.delta > 0) {
        // Older manually entered promises don't have a creation timestamp.
        // Retire one if it was already due when that balance was settled.
        const predatesSettlement = c.promiseSetAt === undefined
          ? daysLate(c.promiseDate, shopDay(event.date)) >= 0
          : c.promiseSetAt < event.date
        if (predatesSettlement) return { ...c, promiseDate: undefined }
      }
      balance -= event.delta
      if (balance <= 0) closed = true
    }
    return c
  })
}

export async function withCurrentPromises(customers: Customer[]) {
  const ids = customers.filter(c => c.promiseDate && c.id && !c.deleted).map(c => c.id!)
  if (!ids.length) return customers
  const [sales, payments, returns] = await Promise.all([
    db.sales.where('customerId').anyOf(ids).toArray(),
    db.payments.where('[partyType+partyId]').anyOf(ids.map(id => ['customer',id])).toArray(),
    db.returns.where('kind').equals('customer').toArray()
  ])
  return currentPromises(customers, sales, payments, returns)
}
