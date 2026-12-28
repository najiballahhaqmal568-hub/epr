import { useMemo, useState } from 'react'
import { inputCls } from '../../components/ui'
import { AF_MONTHS, faDigits, fmtNum, jalaliDateParts, jalaliMonthWindow } from '../../lib/format'

export function useContractDate(initial: 'today' | 'unset' | number) {
  const [parts, setParts] = useState(() => {
    const today = jalaliDateParts(typeof initial === 'number' ? initial : Date.now())
    return initial === 'unset' ? { ...today, d: 0 } : today
  })
  const days = useMemo(() => {
    const now = Date.now()
    const current = jalaliDateParts(now)
    return jalaliMonthWindow(now, (parts.y - current.y) * 12 + parts.m - current.m).days
  }, [parts.y, parts.m])
  const date: number | undefined = days[parts.d - 1]
  return { parts, days, date, setParts }
}

export function ContractDateField({ label, field }: { label: string; field: ReturnType<typeof useContractDate> }) {
  const { parts, days, setParts } = field
  const currentYear = jalaliDateParts(Date.now()).y
  return <fieldset className="mb-3 min-w-0">
    <legend className="field-label">{label} (هجری شمسی)</legend>
    <div className="grid grid-cols-[0.8fr_1.2fr_1fr] gap-1.5">
      <select aria-label={'روز ' + label} className={inputCls} value={field.date === undefined ? 0 : parts.d}
        onChange={e => setParts({ ...parts, d: Number(e.target.value) })}>
        <option disabled value={0}>روز</option>
        {days.map((day, i) => <option key={day} value={i + 1}>{fmtNum(i + 1)}</option>)}
      </select>
      <select aria-label={'ماه ' + label} className={inputCls} value={parts.m}
        onChange={e => setParts({ ...parts, m: Number(e.target.value) })}>
        {AF_MONTHS.map((month, i) => <option key={month} value={i + 1}>{month}</option>)}
      </select>
      <select aria-label={'سال ' + label} className={inputCls} value={parts.y}
        onChange={e => setParts({ ...parts, y: Number(e.target.value) })}>
        {Array.from({ length: 101 }, (_, i) => currentYear - 50 + i).map(year =>
          <option key={year} value={year}>{faDigits(year)}</option>)}
      </select>
    </div>
    {parts.d > days.length && <p role="alert" className="mt-1 text-xs text-red-700">این ماه {fmtNum(days.length)} روز دارد. روز را دوباره انتخاب کنید.</p>}
  </fieldset>
}
