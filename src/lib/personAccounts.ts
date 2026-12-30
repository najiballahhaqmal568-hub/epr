import type { Customer, Supplier } from '../db'
import { balanceToday } from './fixedExpenses'
import { netOfCreditor, netOfCustomer } from './accountWords'
import { isPhoneSearch, matchesPhone, phoneKey } from './customerContact'
import { normalizeSearch } from './search'
import { isRent } from './rentOffset'

const labels = { supplier: 'تأمین‌کننده', sarraf: 'صراف', lender: 'قرض‌دهنده', expenseCreditor: 'طلبکار مصارف', partner: 'شریک' }
const compact = (value: string) => normalizeSearch(value).replace(/ /g, '')

export function personAccounts(customers: Customer[], suppliers: Supplier[], today: number) {
  return [
    ...customers.map(person => ({
      key: 'c:' + person.id, account: { customer: person }, person, name: person.name,
      role: 'مشتری', net: netOfCustomer(person.balance), partner: false
    })),
    ...suppliers.map(person => ({
      key: 's:' + person.id, account: { supplier: person }, person, name: person.fixedContract?.payee || person.name,
      role: isRent(person) ? 'صاحب ملک' : labels[person.kind ?? 'supplier'],
      net: netOfCreditor(balanceToday(person, today)), partner: person.kind === 'partner'
    }))
  ]
}

export type PersonAccount = ReturnType<typeof personAccounts>[number]

// Search candidates only. Neither a shared phone nor a name establishes identity.
// Never combine balances or infer a match through a chain of other candidates.
export function findPeople(accounts: PersonAccount[], query: string) {
  const term = compact(query)
  const byPhone = isPhoneSearch(query)
  const names = new Set<string>()
  const phones = new Set<string>()
  const matches = new Set<string>()
  for (const { key, name, person } of accounts) {
    const fields = [name, person.name, 'fatherName' in person ? person.fatherName : undefined,
      'fixedContract' in person ? person.fixedContract?.place : undefined]
    if (!(term && fields.some(f => f && compact(f).includes(term))) && !matchesPhone(person.phone, query)) continue
    matches.add(key)
    if (compact(name)) names.add(compact(name))
    const phone = phoneKey(person.phone)
    if (phone.length >= 9) phones.add(phone)
  }
  const groups = new Map<string, PersonAccount[]>()
  for (const row of accounts) {
    const name = compact(row.name)
    const phone = phoneKey(row.person.phone)
    const sameName = names.has(name) && (!byPhone || !phone)
    if (!matches.has(row.key) && !sameName && !phones.has(phone)) continue
    const group = groups.get(name) ?? []
    group.push(row)
    groups.set(name, group)
  }
  return [...groups.values()].sort((a, b) => Number(matches.has(b[0].key)) - Number(matches.has(a[0].key)))
}
