import { useMemo, useState } from 'react'
import { fmtNum, jalaliMonthWindow, startOfDay } from '../lib/format'
import { Field, inputCls } from './ui'

/** undefined برای امروز، null برای تاریخ دلخواه تا انتخاب روز. */
export default function PartnershipDateField({ date, onDateChange, label = 'شروع سهم در مفاد و مصارف تجارت', earliest = 0 }: {
  date: number | null | undefined
  onDateChange: (date: number | null | undefined) => void
  label?: string
  earliest?: number
}) {
  const [monthOffset, setMonthOffset] = useState(0)
  const today = startOfDay()
  const month = useMemo(() => jalaliMonthWindow(today, monthOffset), [today, monthOffset])
  const firstDay = startOfDay(earliest)
  function onMonthChange(offset: number) {
    setMonthOffset(offset)
    onDateChange(null)
  }

  return (
    <>
      <Field label={label}>
        <select className={inputCls} value={date === undefined ? 'today' : 'custom'} onChange={e => {
          setMonthOffset(0)
          onDateChange(e.target.value === 'custom' ? null : undefined)
        }}>
          <option value="today">از امروز</option>
          <option value="custom">از تاریخ دلخواه</option>
        </select>
      </Field>
      {date !== undefined && (
        <>
          <div className="mb-2 flex items-center justify-between gap-2">
            <button type="button" className="party-action px-2 py-1" disabled={month.days[0] <= firstDay} onClick={() => onMonthChange(monthOffset - 1)}>ماه قبل</button>
            <span aria-live="polite">{month.label}</span>
            <button type="button" className="party-action px-2 py-1 disabled:opacity-40"
              disabled={monthOffset === 0} onClick={() => onMonthChange(monthOffset + 1)}>ماه بعد</button>
          </div>
          <Field label="روز شروع سهم (هجری شمسی)">
            <select className={inputCls} value={date ?? ''} onChange={e => onDateChange(e.target.value ? Number(e.target.value) : null)}>
              <option value="">روز را انتخاب کنید</option>
              {month.days.map((day, index) => (
                <option key={day} value={day} disabled={day > today || day < firstDay}>{fmtNum(index + 1)}</option>
              ))}
            </select>
          </Field>
        </>
      )}
    </>
  )
}
