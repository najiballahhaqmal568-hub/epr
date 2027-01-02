import { consumptionExpenses } from './fixedExpenses'
/**
 * حساب شراکت — سرمایه، سهم، شروع و بستن سال.
 *
 * پیش از این همهٔ این‌ها با `db.suppliers.update` مستقیم از داخل دو فورم نوشته
 * می‌شد. سه اشکال داشت:
 *   • «بستن سال» چند نوشتن پشت سر هم بود بدون transaction — اگر وسط کار
 *     برق می‌رفت یا اپ بسته می‌شد، سال نیمه‌بسته می‌ماند.
 *   • محافظِ «سرمایه بیشتر از دارایی نشود» فقط در ظاهرِ فورم بود (دکمهٔ خاموش)،
 *     نه در خودِ نوشتن. هر راه دیگری آن را دور می‌زد.
 *   • آزمایش‌ها مجبور بودند فورمول ویزارد را دستی از نو بنویسند، پس کدِ واقعی
 *     هرگز آزمایش نمی‌شد.
 *
 * قاعدهٔ بنیادی که همه‌جا نگه داشته می‌شود:
 *   دارایی = سرمایه + مفاد − برداشت‌ها
 * و روز اولِ سال، مفاد باید دقیقاً صفر باشد — پس سرمایهٔ مالک همیشه
 * «دارایی خالص منهای سرمایهٔ شرکا» است و هرگز با دست تایپ نمی‌شود.
 */
import { db, type Supplier } from '../db'
import { afn, addPartnerWithdrawal, recordCapitalCash } from './ops'
import { netWorth } from './networth'
import { fmtDate, fmtMoney, startOfDay } from './format'
import { checkPartnerName, checkShareRoom, effectiveShareDate, shareAt } from './shareSchedule'
import { compareTradingShares, partnershipDraws, partnershipProfitShares } from './partnershipProfit'

export const PARTNERSHIP_START = 'partnershipStart'

/** شرکای ثبت‌شده */
export async function listPartners(): Promise<Supplier[]> {
  return db.suppliers.filter((x) => !x.deleted && x.kind === 'partner').toArray()
}

async function priorPaymentsByContract() {
  const paid = new Map<number, number>()
  await db.payments.filter(p => !p.deleted && p.partyType === 'supplier' && p.expenseCreditorSettlement === 'opening')
    .each(p => { paid.set(p.partyId, (paid.get(p.partyId) ?? 0) + p.amount) })
  // Expenses paid before the opening snapshot already reduced its cash/stock.
  await db.expenses.filter(e => !e.deleted && !!e.contractTransfer?.beforeOpening && !!e.contractSupplierId)
    .each(e => { paid.set(e.contractSupplierId!, (paid.get(e.contractSupplierId!) ?? 0) + e.amount) })
  return paid
}

// A previously omitted payment increases net assets without earning profit.
// Once opening capital is calculated from those assets, only later changes
// (including reversals) need a separate adjustment. Year settlement keeps it.
export async function contractCapitalAdjustment() {
  const [paid, contracts] = await Promise.all([
    priorPaymentsByContract(), db.suppliers.filter(s => !!s.fixedContract).toArray()
  ])
  return contracts.reduce((sum, s) => sum + (s.deleted ? 0 : paid.get(s.id!) ?? 0) - (s.contractOpeningInCapital ?? 0), 0)
}

/** مجموع سرمایهٔ ثبت‌شده */
export async function totalCapital(): Promise<number> {
  return (await listPartners()).reduce((s, p) => s + (p.capital ?? 0), 0)
}

/**
 * سرمایه‌ای که هنوز به کسی نسبت داده نشده = دارایی خالص − سرمایهٔ شرکا.
 * سرمایهٔ مالک همیشه همین است.
 */
export async function remainingCapital(): Promise<number> {
  const [n, cap, adjustment] = await Promise.all([netWorth(), totalCapital(), contractCapitalAdjustment()])
  return afn(n.assets - cap - adjustment)
}

export interface AddPartnerInput {
  name: string
  capital: number
  share: number
  /** پول نو می‌آورد و همین حالا وارد صندوق می‌شود */
  bringsCash?: boolean
  /** در فورم میان سال روز آغاز سهم مشخص می‌شود. */
  profitShareStart?: number
}

/**
 * افزودن شریک. اگر پول نو نمی‌آورد، سرمایه‌اش نمی‌تواند از باقی‌ماندهٔ دارایی
 * بیشتر باشد — وگرنه مجموع سرمایه‌ها از دارایی بیشتر می‌شود و مفاد به‌غلط
 * نقص نشان می‌دهد (همان اشتباهی که یک بار −۱۰۰٬۰۰۰ ساخت).
 */
export async function addPartner(input: AddPartnerInput): Promise<number> {
  const name = input.name.trim()
  const capital = afn(input.capital)
  if (!name) throw new Error('نام شریک را بنویسید')
  if (!Number.isFinite(capital) || capital <= 0) throw new Error('سرمایه باید بیشتر از صفر باشد')
  if (!Number.isFinite(input.share) || input.share <= 0 || input.share >= 100) throw new Error('فیصدی سهم باید بین ۱ و ۹۹ باشد')

  return db.transaction('rw', [db.suppliers, db.settings, db.cashMovements, db.variants, db.customers, db.purchases, db.payments, db.expenses], async () => {
    if (!input.bringsCash) {
      // The opening wizard will include historical payments in its new capital snapshot.
      const left = input.profitShareStart === undefined
        ? afn((await netWorth()).assets - await totalCapital())
        : await remainingCapital()
      if (capital > left)
        throw new Error(
          `سرمایه از باقی‌ماندهٔ دارایی بیشتر است. باقی‌مانده: ${left} ؋. اگر پول نو می‌آورد، گزینهٔ نقد را بزنید.`
        )
    }

    const partners = await listPartners()
    checkPartnerName(partners, name)
    const now = Date.now()
    const period = input.profitShareStart !== undefined || input.bringsCash
      ? await effectiveShareDate(input.profitShareStart ?? now, now) : undefined
    if (period) {
      checkShareRoom(partners.filter(p => p.profitShareStart !== undefined), input.share, period.from)
    } else {
      // ویزارد افتتاح سال سهم مالک را از باقیمانده می‌سازد.
      checkShareRoom(partners, input.share, now)
    }

    const id = await db.suppliers.add({
      name, balance: 0, kind: 'partner', capital, share: input.share,
      ...(period && { profitShareStart: period.from })
    })
    if (input.bringsCash) await recordCapitalCash(name, capital, 'سرمایهٔ آغاز شراکت')
    if (period && !period.yearStart) await db.settings.put({ key: PARTNERSHIP_START, value: period.from })
    if (id === undefined) throw new Error('شناسهٔ شریک ثبت نشد')
    return id
  })
}

/** اصلاح سرمایهٔ یک شریک — با همان محافظ */
export async function setPartnerCapital(id: number, capital: number): Promise<void> {
  const amount = afn(capital)
  if (amount < 0) throw new Error('سرمایه منفی نمی‌شود')
  const p = await db.suppliers.get(id)
  if (!p || p.kind !== 'partner') throw new Error('شریک یافت نشد')
  const others = (await listPartners()).filter((x) => x.id !== id).reduce((s, x) => s + (x.capital ?? 0), 0)
  const assets = (await netWorth()).assets
  if (amount + others + await contractCapitalAdjustment() > assets)
    throw new Error(`مجموع سرمایه‌ها از دارایی خالص (${assets} ؋) بیشتر می‌شود`)
  await db.suppliers.update(id, { capital: amount })
}

/** برداشتن یک شریک از فهرست */
export async function removePartner(id: number): Promise<void> {
  await db.suppliers.update(id, { deleted: true })
}

export type ShareEffectiveDate = 'start' | 'today' | number

const shareTables = [db.suppliers, db.settings, db.cashMovements, db.sales, db.returns, db.expenses,
  db.variants, db.payments, db.purchases, db.adjustments, db.customers, db.products, db.syncState]

async function shareChangePlan(id: number, share: number, when: ShareEffectiveDate) {
  if (!Number.isFinite(share) || share <= 0 || share >= 100) throw new Error('فیصدی سهم باید بیشتر از صفر و کمتر از ۱۰۰ باشد')
  const partners = await listPartners()
  const index = partners.findIndex(p => p.id === id)
  const p = partners[index]
  if (!p) throw new Error('شریک یافت نشد')
  const now = Date.now()
  const openFrom = Math.max(Number((await db.settings.get(PARTNERSHIP_START))?.value ?? 0),
    Number((await db.settings.get('partnershipClosedThrough'))?.value ?? 0))
  const first = Math.max(openFrom, p.profitShareStart ?? 0)
  if (when === 'start' && !first) throw new Error('تاریخ آغاز شراکت معلوم نیست. تاریخ دلخواه را انتخاب کنید.')
  const date = when === 'start' ? first : when === 'today' ? now : when
  const period = await effectiveShareDate(date, now)
  if (period.from < startOfDay(first)) throw new Error('تاریخ تغییر پیش از آغاز شراکت است')
  // Opening or closing a year can happen partway through the selected day.
  const from = Math.max(period.from, first)
  if (from > now) throw new Error('دورهٔ نو هنوز شروع نشده است')
  const history = p.shareHistory ?? []
  const replaced = history.filter(change => change.from > from)
  const previous = shareAt(p, from)
  const changed = previous !== share || replaced.some(change => change.share !== share)
  if (changed) {
    const others = partners.filter(x => x.id !== id && (x.profitShareStart !== undefined) === (p.profitShareStart !== undefined))
    checkShareRoom(others, share, from)
  }
  // Keep earlier rates (including same-day edits) in chronological order.
  // Later rates remain auditable without becoming effective again.
  const patch = {
    share,
    shareHistory: [...history.filter(change => change.from <= from), { from, previous, share, recordedAt: now }],
    ...(replaced.length && { replacedShareChanges: [...(p.replacedShareChanges ?? []),
      ...replaced.map(change => ({ ...change, replacedAt: now }))] })
  }
  return { partners, index, now, openFrom, from, previous, replaced, patch, changed }
}

async function describeShareChange(plan: Awaited<ReturnType<typeof shareChangePlan>>) {
  const { partners, index, now, openFrom, from, previous, replaced, patch, changed } = plan
  const p = partners[index]
  const impact = await compareTradingShares(partners, index, changed ? { ...p, ...patch } : p, openFrom, now)
  const token = JSON.stringify([p.uuid, p.name, p.profitShareStart, p.share, p.shareHistory, openFrom, from, patch.share, impact])
  return { from, previous, replaced, changed, token, ...impact }
}

export function previewPartnerShare(id: number, share: number, when: ShareEffectiveDate) {
  return db.transaction('r', shareTables, async () => describeShareChange(await shareChangePlan(id, share, when)))
}

export async function setPartnerShare(id: number, share: number, when: ShareEffectiveDate = 'today',
  expectedPreview?: string): Promise<void> {
  await db.transaction('rw', expectedPreview === undefined ? [db.suppliers, db.settings] : shareTables, async () => {
    const plan = await shareChangePlan(id, share, when)
    if (plan.replaced.length && !expectedPreview) throw new Error('برای جایگزینی تغییرات بعدی، اول پیش‌نمایش را تأیید کنید.')
    if (expectedPreview !== undefined && (await describeShareChange(plan)).token !== expectedPreview)
      throw new Error('حساب تغییر کرده است. پیش‌نمایش تازه را بررسی و دوباره تأیید کنید.')
    if (plan.changed) await db.suppliers.update(id, plan.patch)
  })
}

/**
 * شروع سال مالی: سرمایهٔ مالک خودکار حساب می‌شود تا مفاد روز اول صفر شود.
 * فیصدی مالک هم باقی‌ماندهٔ فیصدی شرکاست، پس مجموع همیشه دقیقاً ۱۰۰٪ است.
 */
export async function startYear(ownerName: string): Promise<{ capital: number; share: number }> {
  const name = ownerName.trim()
  if (!name) throw new Error('نام خود را بنویسید')

  return db.transaction('rw', [db.suppliers, db.settings, db.cashMovements, db.variants, db.customers, db.purchases, db.payments, db.expenses], async () => {
    const [n, all] = await Promise.all([netWorth(), listPartners()])
    const others = all.filter((p) => p.name !== name)
    const othersCapital = others.reduce((s, p) => s + (p.capital ?? 0), 0)
    const othersShare = others.reduce((s, p) => s + (p.share ?? 0), 0)

    const capital = afn(n.assets - othersCapital)
    const share = 100 - othersShare
    if (capital < 0) throw new Error('سرمایهٔ شما منفی می‌شود — اعداد گدام و قرض‌ها را دوباره ببینید')
    if (share <= 0) throw new Error('مجموع فیصدی شرکا ۱۰۰٪ یا بیشتر شده — سهمی برای شما نمی‌ماند')

    const existing = all.find((p) => p.name === name)
    if (existing) await db.suppliers.update(existing.id!, { capital, share, kind: 'partner' })
    else await db.suppliers.add({ name, balance: 0, kind: 'partner', capital, share })
    const paid = await priorPaymentsByContract()
    const contracts = await db.suppliers.filter(s => !!s.fixedContract).toArray()
    for (const s of contracts) {
      const included = s.deleted ? 0 : paid.get(s.id!) ?? 0
      if (included !== (s.contractOpeningInCapital ?? 0)) await db.suppliers.update(s.id!, { contractOpeningInCapital: included })
    }
    await db.settings.put({ key: PARTNERSHIP_START, value: Date.now() })
    return { capital, share }
  })
}

/**
 * تاریخ شروع سال شراکت را جابه‌جا می‌کند — فقط وقتی عدد سال دروغ نمی‌شود.
 *
 * مفاد سال = دارایی + برداشت‌های سال − سرمایه‌ها؛ سرمایه‌ها در روز شروع ثابت شده‌اند. اگر تاریخ را
 * از روی یک برداشت رد کنیم، آن برداشت از مجموع می‌افتد (یا اضافه می‌شود) و سرمایه همان می‌ماند:
 * سال یک زیان یا مفادِ ساختگی نشان می‌دهد، و «بستن سال» همان عدد را از سرمایهٔ شرکا کم می‌کند.
 * پس اگر بین تاریخ قبلی و تاریخ نو برداشتی یا مصرف خانه/شخصی هست، رد می‌شود. «برداشت» همان
 * تعریفی است که کارت شرکا برای مجموع سال می‌خواند (حرکت صندوقِ برداشت، یا سند مصرف با drawAmount).
 */
export async function setYearStart(date: number): Promise<void> {
  if (!Number.isFinite(date) || date < 0) throw new Error('تاریخ شروع سال درست نیست')
  // تاریخ‌گزین ظهرِ همان روز را می‌دهد؛ «امروز» هر ساعتش باشد آینده نیست، فقط روزهای بعد
  if (startOfDay(date) > startOfDay(Date.now())) throw new Error('تاریخ شروع سال نمی‌تواند بعد از امروز باشد')
  const current = Number((await db.settings.get(PARTNERSHIP_START))?.value ?? 0)
  if (date === current) return
  const from = Math.min(current, date)
  const to = Math.max(current, date)
  const [movements, expenses, goods] = await Promise.all([db.cashMovements.toArray(), db.expenses.toArray(), consumptionExpenses(from, to)])
  const inRange = (d: number) => d >= from && d < to
  const draws = [
    ...movements
      .filter((m) => !m.deleted && inRange(m.date) && (m.type === 'withdrawal' || ((m.type === 'homeExpense' || m.type === 'personalExpense') && !m.drawAccountedByExpense)))
      .map((m) => Math.abs(m.amount)),
    ...[...expenses, ...goods].filter((e) => !e.deleted && inRange(e.date) && typeof e.drawAmount === 'number').map((e) => e.drawAmount as number)
  ]
  if (draws.length) {
    throw new Error(`بین این دو تاریخ ${draws.length} برداشت یا مصرف خانه/شخصی (جمعاً ${fmtMoney(draws.reduce((x, y) => x + y, 0))}) ثبت شده؛ با جابه‌جا کردن تاریخ، مفاد سال به‌غلط عوض می‌شود. برای سالِ نو از «بستن سال» یا «شروع سال مالی» استفاده کنید.`)
  }
  await db.settings.put({ key: PARTNERSHIP_START, value: date })
}

export type SettleChoice = 'take' | 'reinvest' | 'exit'

export interface SettleInput {
  /** برای هر شریک: فایده را می‌گیرد، دوباره سرمایه می‌کند، یا خارج می‌شود */
  choices: Record<number, SettleChoice>
  /** پرداخت‌ها از صندوق ثبت شود */
  payCash: boolean
  /** مفاد/نقص خالص سال و برداشت هر شریک — از همان صفحه می‌آید */
  yearProfit: number
  withdrawnBy: (name: string) => number
  expectedShares?: number[]
  expectedStart?: number
  expectedPartners?: Pick<Supplier, 'id' | 'name' | 'capital'>[]
}

export interface SettleResult {
  paid: { name: string; amount: number }[]
  exited: string[]
}

// Shares can stay identical after a withdrawal. Recheck the amounts used
// for payment against the ledger inside the same write transaction.
async function verifySettlement(input: SettleInput, partners: Supplier[], from: number, cutoff: number) {
  const previous = input.expectedPartners
  const changed = 'حساب شراکت تغییر کرده است. حساب تازه را بررسی و دوباره تأیید کنید.'
  if ((input.expectedStart !== undefined && input.expectedStart !== from) ||
      (previous && (previous.length !== partners.length || previous.some((p, i) =>
        p.id !== partners[i].id || p.name !== partners[i].name || p.capital !== partners[i].capital)))) {
    throw new Error(changed)
  }
  const [cash, expenses, goods, worth, adjustment] = await Promise.all([
    db.cashMovements.where('date').aboveOrEqual(from).toArray(),
    db.expenses.where('date').aboveOrEqual(from).toArray(),
    consumptionExpenses(from, Number.MAX_SAFE_INTEGER), netWorth(), contractCapitalAdjustment()
  ])
  const { rows, taken } = partnershipDraws(cash, [...expenses, ...goods], from, Number.MAX_SAFE_INTEGER)
  // A later posting included in today's totals would also fall in the new year.
  const latestDraw = rows.reduce((latest, row) => Math.max(latest, row.date), 0)
  if (latestDraw >= cutoff) {
    throw new Error('برای جلوگیری از حساب دوبارهٔ برداشت، سال را پس از وقت آخرین برداشت ببندید. آخرین برداشت در ' + fmtDate(latestDraw) + ' ثبت است.')
  }
  const draws = partners.reduce((sum, p) => sum + taken(p.name), taken(''))
  const capital = partners.reduce((sum, p) => sum + (p.capital ?? 0), 0)
  if (partners.some(p => taken(p.name) !== input.withdrawnBy(p.name)) ||
      worth.assets + draws - capital - adjustment !== input.yearProfit) throw new Error(changed)
  return taken
}

/**
 * بستن سال شراکت — همه‌چیز در یک transaction.
 * اگر وسط کار خطایی بدهد (مثلاً پول صندوق کافی نیست)، هیچ‌چیز نوشته نمی‌شود و
 * سال باز می‌ماند؛ نه اینکه نصف شرکا تصفیه شده باشند و نصف دیگر نه.
 */
export async function settleYear(input: SettleInput): Promise<SettleResult> {
  const result: SettleResult = { paid: [], exited: [] }
  await db.transaction('rw', [
    db.suppliers, db.settings, db.cashMovements, db.sales, db.returns, db.expenses,
    db.variants, db.payments, db.purchases, db.adjustments, db.customers, db.products, db.syncState
  ], async () => {
    const partners = await listPartners()
    const yearStart = Number((await db.settings.get(PARTNERSHIP_START))?.value ?? 0)
    const closedThrough = Number((await db.settings.get('partnershipClosedThrough'))?.value ?? 0)
    const cutoff = Date.now() + 1
    const from = Math.max(yearStart, closedThrough)
    const taken = input.expectedShares ? await verifySettlement(input, partners, from, cutoff) : input.withdrawnBy
    const shares = await partnershipProfitShares(partners, input.yearProfit, from, cutoff)
    const expected = input.expectedShares
    if (expected && (expected.length !== shares.length || expected.some((share, index) => share !== shares[index]))) {
      throw new Error('سهم‌ها تغییر کردند. حساب تازه را بررسی و دوباره تأیید کنید.')
    }
    const plan = partners.map((p, i) => ({
      p,
      pay: shares[i] - taken(p.name),
      choice: input.choices[p.id!] ?? 'take'
    }))
    if (!input.payCash) {
      const unpaid = plan.filter(({ p, pay, choice }) => (choice === 'take' && pay > 0) || (choice === 'exit' && (p.capital ?? 0) + pay > 0))
      if (unpaid.length) {
        throw new Error(`بدون ثبت پرداخت از صندوق نمی‌شود سال را بست: سهمِ ${unpaid.map(({ p }) => p.name).join('، ')} هیچ‌جا ثبت نمی‌شود. «پرداخت‌ها از صندوق ثبت شود» را روشن کنید یا برای آن‌ها «دوباره سرمایه‌گذاری» را انتخاب کنید.`)
      }
    }
    for (const { p, pay, choice } of plan) {
      if (choice === 'exit') {
        const total = (p.capital ?? 0) + pay
        if (input.payCash && total > 0) {
          await addPartnerWithdrawal(p.name, total, 'تصفیهٔ خروج از شراکت', cutoff - 1)
          result.paid.push({ name: p.name, amount: total })
        }
        result.exited.push(p.name)
      } else if (choice === 'take' && pay > 0 && input.payCash) {
        await addPartnerWithdrawal(p.name, pay, 'سهم فایدهٔ سال', cutoff - 1)
        result.paid.push({ name: p.name, amount: pay })
      }
    }
    for (const { p, pay, choice } of plan) {
      if (choice === 'exit') await db.suppliers.update(p.id!, { deleted: true })
      else if (choice === 'reinvest') await db.suppliers.update(p.id!, { capital: Math.max(0, (p.capital ?? 0) + pay) })
      // «فایده را می‌گیرد» با نقص: نقص از سرمایه کم می‌شود
      else if (pay < 0) await db.suppliers.update(p.id!, { capital: Math.max(0, (p.capital ?? 0) + pay) })
    }
    // All payouts above belong to the last instant of the old year.
    // Start the new period immediately, with no gap for a subsequent sale.
    await db.settings.bulkPut([
      { key: PARTNERSHIP_START, value: cutoff },
      { key: 'partnershipClosedThrough', value: cutoff }
    ])
  })

  return result
}
