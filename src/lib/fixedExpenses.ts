import { db, type Expense, type FixedContract, type Payment, type Supplier } from '../db'
import { addCalendarDays, fmtDateShort, startOfDay } from './format'

export const rentCategories = ['کرایهٔ دکان', 'کرایهٔ گدام']
export const fixedCategories = [...rentCategories, 'معاش', 'انترنت', 'سایر مصارف ثابت']

export function calendarDays(start: number, end: number) {
  return Math.max(0, 1 + Math.round((startOfDay(end) - startOfDay(start)) / 86400000))
}

// Round the cumulative sum, not the daily rate. All periods together equal the agreed total.
export function accrued(c: FixedContract, through = Date.now()) {
  if (through < c.start) return 0
  if (through >= c.end) return c.total
  return Math.round(c.total * calendarDays(c.start, through) / calendarDays(c.start, c.end))
}

// Only payments are posted to the stored ledger, so replay and integrity checks
// never need to write accruals, even if two devices are offline over midnight.
export function balanceToday(s: Supplier, now = Date.now()) {
  return s.balance + (s.fixedContract ? accrued(s.fixedContract, now) : 0)
}

export function payableLimit(s: Supplier) {
  return Math.max(0, s.balance + (s.fixedContract?.total ?? 0))
}

export async function createContract(input: Omit<FixedContract, 'recordedAt'>) {
  const c = { ...input, place: input.place.trim(), payee: input.payee.trim(),
    start: startOfDay(input.start), end: startOfDay(input.end), recordedAt: Date.now() }
  if (!c.place || !c.payee || !fixedCategories.includes(c.category)) throw new Error('نام دکان یا محل، نام شخص و نوع مصرف را مشخص کنید')
  const days = calendarDays(c.start, c.end)
  if (!Number.isFinite(days) || c.start <= 0 || !days || days > 3660) throw new Error('تاریخ شروع و ختم را درست وارد کنید (حداکثر ۱۰ سال)')
  if (!Number.isSafeInteger(c.total) || c.total <= 0 || !Number.isSafeInteger(c.total * days)) throw new Error('مبلغ کل قرارداد باید به افغانی کامل و بیشتر از صفر باشد')
  return db.transaction('rw', db.suppliers, db.settings, async () => {
    const closed = Number((await db.settings.get('partnershipClosedThrough'))?.value ?? 0)
    if (c.start < closed) throw new Error('این قرارداد به دورهٔ بسته‌شدهٔ شراکت برمی‌گردد. فقط دورهٔ باز و مبلغ همان دوره را وارد کنید.')
    const conflict = await db.suppliers.filter(s => {
      const old = s.fixedContract
      return !!old && !s.deleted && old.place === c.place && old.category === c.category &&
        old.payee === c.payee && old.start <= c.end && c.start <= old.end
    }).first()
    if (conflict) throw new Error('برای این شخص و محل در همین تاریخ قرارداد موجود است. نام محل یا تاریخ را بررسی کنید.')
    return db.suppliers.add({ kind: 'expenseCreditor', fixedContract: c, balance: 0,
      name: `${c.payee} · ${c.category} ${c.place} · ${fmtDateShort(c.start)}` })
  })
}

export async function voidContract(id: number) {
  return db.transaction('rw', db.suppliers, db.settings, db.payments, async () => {
    const s = await db.suppliers.get(id)
    if (!s?.fixedContract || s.deleted) throw new Error('قرارداد یافت نشد')
    const closed = Number((await db.settings.get('partnershipClosedThrough'))?.value ?? 0)
    if (s.fixedContract.start < closed) throw new Error('دورهٔ این قرارداد بسته شده است')
    if (s.balance || await db.payments.filter(p => !p.deleted && p.partyType === 'supplier' && p.partyId === id).first())
      throw new Error('قرارداد پرداخت دارد. اول پرداخت‌های اشتباه را بررسی کنید.')
    await db.suppliers.update(id, { deleted: true, note: 'ابطال قرارداد اشتباه' })
  })
}

export type ReportExpense = Expense & { contractId?: number; consumptionId?: number }

export function dailyCharges(s: Supplier, from: number, until: number, now = Date.now()) {
  const c = s.fixedContract
  const rows: ReportExpense[] = []
  if (!c || s.deleted || from >= until) return rows
  const last = Math.min(c.end, startOfDay(now), until - 1)
  let day = Math.max(c.start, startOfDay(from))
  let previous = accrued(c, day - 1)
  for (; day <= last; day = addCalendarDays(day, 1)) {
    const cumulative = accrued(c, day)
    const amount = cumulative - previous
    previous = cumulative
    // The opening balance of a partnership can be taken mid-day. A contract
    // entered later that same day must still count in the open period.
    const date = day === startOfDay(c.recordedAt) ? c.recordedAt : day
    if (date >= from && date < until && amount > 0) rows.push({
      date, dateOnly: true, type: 'business', contractId: s.id,
      categoryName: c.category, amount, cashPaid: 0, note: `${c.place} · ${c.payee} · سهم روزانهٔ قرارداد`
    })
  }
  return rows
}

// Project the one receipt into reports. It must never be posted again as an expense.
export async function consumptionExpenses(from: number, until: number): Promise<ReportExpense[]> {
  const payments = await db.payments.where('date').between(from, until, true, false).filter(isConsumption).toArray()
  return payments.map(consumptionExpense)
}

export function isConsumption(p: Payment) {
  return !!p.consumption && !p.deleted && p.partyType === 'customer' && p.via === 'goods' && p.cashDelta === 0
}

export function consumptionExpense(p: Payment): ReportExpense {
  const { item, type, partnerName } = p.consumption!
  return {
    date: p.date, type, amount: p.amount, cashPaid: 0, consumptionId: p.id,
    categoryName: 'جنس مصرفی بابت قرض', note: [item, p.partyName, partnerName].filter(Boolean).join(' · '),
    ...(type === 'home' ? { drawAmount: p.amount, partnerName } : {})
  }
}

/** Reporting only. Never pass calculated rows to sync, corrections or cash posting. */
export async function expensesForPeriod(from: number, until: number, now = Date.now()): Promise<ReportExpense[]> {
  if (from >= until) return []
  const [goods, rows, accounts] = await Promise.all([
    consumptionExpenses(from, until),
    db.expenses.where('date').between(from, until, true, false).filter(e => !e.contractTransfer && !e.deleted).toArray(),
    db.suppliers.filter(s => !s.deleted && !!s.fixedContract).toArray()
  ])
  return [...rows, ...goods, ...accounts.flatMap(s => dailyCharges(s, from, until, now))]
}
