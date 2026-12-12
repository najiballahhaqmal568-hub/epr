import { db, type Supplier } from '../db'
import { startOfDay } from './format'

// برداشت‌ها و مصارف شخصی با نام شریک به دفتر پیوند می‌خورند.
export function checkPartnerName(partners: Supplier[], name: string) {
  if (partners.some(p => p.name.trim() === name.trim()))
    throw new Error('شریکی با همین نام ثبت است. برای سرمایهٔ تازه از «افزودن سرمایه» استفاده کنید یا نام کامل را بنویسید.')
}

export function participatesOn(p: Supplier, date: number): boolean {
  return p.profitShareStart === undefined || p.profitShareStart <= date
}

/** تغییرها به ترتیب تاریخ اجرا ثبت می‌شوند. اصلاح همان روز هم رد قبلی را نگه می‌دارد. */
export function shareAt(partner: Supplier, date: number): number {
  if (!participatesOn(partner, date)) return 0
  return partner.shareHistory?.find(change => change.from > date)?.previous ?? partner.share ?? 0
}

export function shareBoundaries(partners: Supplier[]): number[] {
  return partners.flatMap(p => [
    ...(p.profitShareStart === undefined ? [] : [p.profitShareStart]),
    ...(p.shareHistory ?? []).map(change => change.from)
  ])
}

/** روز بستن سال ممکن است دو دوره داشته باشد. به بخش بستهٔ روز دست نمی‌زنیم. */
export async function effectiveShareDate(date: number, now: number) {
  const day = startOfDay(date)
  if (!Number.isFinite(day) || day <= 0 || day > startOfDay(now))
    throw new Error('تاریخ شروع سهم باید معتبر و تا امروز باشد')
  const [year, closed] = await Promise.all([db.settings.get('partnershipStart'), db.settings.get('partnershipClosedThrough')])
  const yearStart = Number(year?.value ?? 0)
  const closedThrough = Number(closed?.value ?? 0)
  if (day < startOfDay(Math.max(yearStart, closedThrough)))
    throw new Error('تاریخ شروع سهم باید در سال باز شراکت باشد')
  return { from: Math.max(day, closedThrough), yearStart }
}

/** اگر سهم دیگری قبلاً بیشتر بوده، کنترل فقط با فیصدی امروز کافی نیست. */
export function checkShareRoom(others: Supplier[], share: number, from: number) {
  const dates = [from, ...shareBoundaries(others).filter(d => d > from)]
  if (dates.some(date => others.reduce((sum, p) => sum + shareAt(p, date), share) >= 100))
    throw new Error('مجموع فیصدی شرکا در هر دوره باید کمتر از ۱۰۰٪ بماند تا سهمی برای مالک بماند')
}
