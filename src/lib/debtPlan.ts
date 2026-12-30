import { accessFlags, db, newUuid, type Customer, type Payment } from '../db'
import type { Profile } from './supa'
import { shopDay } from './paymentPromise'

// shopDay is the UTC date label of a Kabul calendar day, not a local instant.
const day = 86400000
export type PlanDay = 'today' | 'tomorrow'
type Entry = { uuid: string; day: number; addedAt: number; contactId?: string; done?: boolean }
type Stored = { revision: string; entries: Entry[] }
export type DebtPlan = Awaited<ReturnType<typeof readPlan>>

// Personal, device-local settings. Never update a customer or post a document
// when selecting a route, marking work done, or moving it to another day.
export async function readPlan(today: number) {
  const profile = (await db.settings.get('cachedProfile'))?.value as Profile | undefined
  const key = 'debtPlan:' + (profile ? profile.shop_id + ':' + profile.user_id : 'local')
  const stored = (await db.settings.get(key))?.value as Stored | undefined
  const entries = Array.isArray(stored?.entries) ? stored.entries : []
  const on = (date: number) => new Map(entries.filter(e => e?.day === date && typeof e.uuid === 'string').map(e => [e.uuid, e]))
  return {
    key, date: today, revision: stored?.revision, writable: !profile || profile.role === 'owner',
    yesterday: on(today - day), today: on(today), tomorrow: on(today + day)
  }
}

export function planDone(entry: Entry, c: Customer, latest?: Payment) {
  const contact = c.contacts?.[0]
  return !!entry.done || c.balance <= 0 ||
    (!!contact && contact.id !== entry.contactId && contact.at >= entry.addedAt && shopDay(contact.at) >= entry.day) ||
    (!!latest && latest.date > entry.addedAt && shopDay(latest.date) >= entry.day)
}

export async function editPlan(plan: DebtPlan, when: PlanDay, customers: Customer[],
  action: 'add' | 'remove' | 'done' | 'reopen' | 'move' = 'add') {
  await db.transaction('rw', db.settings, db.customers, async () => {
    const now = Date.now()
    const current = await readPlan(shopDay(now))
    if (accessFlags.isStaff || accessFlags.readOnly || !current.writable)
      throw new Error('اجازهٔ تغییر لست را ندارید.')
    if (plan.key !== current.key || plan.date !== current.date || plan.revision !== current.revision)
      throw new Error('روز یا لست تغییر کرده است. لست را دوباره بررسی کنید.')
    const profiles = await db.customers.bulkGet(customers.map(c => c.id!))
    const target = current[when]
    for (const [i, c] of profiles.entries()) {
      const expected = customers[i]
      if (!c?.uuid || c.deleted || c.uuid !== expected.uuid || c.name !== expected.name ||
          c.balance !== expected.balance || c.contacts?.[0]?.id !== expected.contacts?.[0]?.id)
        throw new Error('حساب مشتری تغییر کرده است. لست را دوباره بررسی کنید.')
      const uuid = c.uuid
      const entry = target.get(uuid)
      if (action === 'remove') {
        target.delete(uuid)
        continue
      }
      if (c.balance <= 0) throw new Error('این مشتری دیگر قرض ندارد.')
      const fresh = { uuid, addedAt: now, contactId: c.contacts?.[0]?.id }
      if (action === 'add' && !entry) target.set(uuid, { ...fresh, day: current.date + (when === 'today' ? 0 : day) })
      if (!entry || when !== 'today') continue
      if (action === 'done') entry.done = true
      if (action === 'reopen') target.set(uuid, { ...fresh, day: current.date })
      if (action === 'move' && !planDone(entry, c)) {
        if (!current.tomorrow.has(uuid)) current.tomorrow.set(uuid, { ...fresh, day: current.date + day })
        target.delete(uuid)
      }
    }
    const entries = [...current.yesterday.values(), ...current.today.values(), ...current.tomorrow.values()]
    await db.settings.put({ key: current.key, value: { revision: newUuid(), entries } })
  })
}
