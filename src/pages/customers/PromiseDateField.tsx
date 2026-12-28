import { fromDateInput, jalaliDateParts, toDateInput } from '../../lib/format'
import { ContractDateField, useContractDate } from '../expenses/ContractDateField'

// Keep drafts and checkout on the same calendar-day string as older versions.
export function usePromiseDate(initial: string) {
  const initialDate = fromDateInput(initial)
  const field = useContractDate(Number.isFinite(initialDate) ? initialDate : 'unset')
  return {
    field,
    value: field.date === undefined ? '' : toDateInput(field.date),
    invalid: field.parts.d > field.days.length,
    reset(value: string) {
      const today = jalaliDateParts(Date.now())
      field.setParts(value ? jalaliDateParts(fromDateInput(value)) : { ...today, d: 0 })
    }
  }
}

export default function PromiseDateField({ promise }: { promise: ReturnType<typeof usePromiseDate> }) {
  return <ContractDateField label="وعدهٔ پرداخت" field={promise.field} emptyLabel="بدون وعده" />
}
