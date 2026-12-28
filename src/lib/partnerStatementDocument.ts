import { fmtClock, fmtDateShort, fmtMoney, fmtShare, jalaliMonth, startOfDay } from './format'
import type { partnerStatement } from './partnershipProfit'

type Statement = Awaited<ReturnType<typeof partnerStatement>>
type Line = { label: string; value: string; strong?: boolean }
type Section = { heading: string; rows: Line[]; empty?: string }

function dateLabel(date: number) {
  return fmtDateShort(date) + (date === startOfDay(date) ? '' : '، ساعت ' + fmtClock(date))
}

// Keep exports restricted to this partner. Free-text notes can mention other people.
export function statementDocument(s: Statement) {
  const sections: Section[] = [
    { heading: 'خلاصهٔ حساب', rows: [
      { label: 'سرمایهٔ فعلی شریک', value: fmtMoney(s.capital) },
      { label: 'فیصدی در پایان دوره', value: fmtShare(s.rates[s.rates.length - 1].rate) },
      { label: s.share < 0 ? 'سهم زیان خالص' : 'سهم مفاد خالص', value: fmtMoney(s.share) },
      { label: 'برداشت نقدی', value: fmtMoney(s.withdrawn) },
      { label: 'مصارف خانه و شخصی', value: fmtMoney(s.personal) },
      { label: s.balance < 0 ? 'کسری این دوره' : 'مفاد باقی‌مانده', value: fmtMoney(s.balance), strong: true },
      { label: s.balance < 0 ? 'سرمایهٔ فعلی پس از کسر' : 'سرمایهٔ فعلی با مفاد باقی‌مانده',
        value: fmtMoney(s.capital + s.balance), strong: true }
    ] },
    { heading: 'سهم مفاد و زیان ماه‌وار',
      rows: s.months.map(m => ({ label: jalaliMonth(m.date).label, value: fmtMoney(m.amount) })) },
    { heading: 'تاریخچهٔ برداشت‌ها', empty: 'در این دوره برداشتی ثبت نشده است.',
      rows: s.draws.map(d => ({ label: d.label + ' · ' + dateLabel(d.date), value: fmtMoney(d.amount) })) },
    { heading: 'تاریخچهٔ فیصدی سهم',
      rows: s.rates.map(r => ({ label: 'از ' + dateLabel(r.date), value: fmtShare(r.rate) })) }
  ]
  return {
    title: 'صورت‌حساب ' + s.name,
    period: 'از ' + dateLabel(s.from) + ' تا ' + fmtDateShort(s.lastDay),
    note: 'مجموع بر اساس سرمایهٔ فعلی و باقی‌ماندهٔ همین دوره است. تصفیهٔ سالانه جدا است.',
    sections
  }
}

export type StatementDocument = ReturnType<typeof statementDocument>

export function statementText(doc: StatementDocument) {
  return [doc.title, doc.period, ...doc.sections.flatMap(section => [
    '', section.heading, ...(section.rows.length
      ? section.rows.map(row => row.label + ' — ' + row.value) : [section.empty])
  ]), '', doc.note].join('\n')
}
