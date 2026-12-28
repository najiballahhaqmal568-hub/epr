import { toLatinDigits } from './format'

// Keep the original spelling for display. Compare Afghan local and international numbers alike.
export function phoneKey(value = '') {
  const digits = toLatinDigits(value).replace(/\D/g, '')
  return digits.replace(/^(?:0093|93|0)(?=\d{9}$)/, '')
}

export function isPhoneSearch(value: string) {
  return /^[+\d\s().-]+$/.test(toLatinDigits(value)) && Boolean(phoneKey(value))
}

export function matchesPhone(phone: string | undefined, query: string) {
  if (!phone || !isPhoneSearch(query)) return false
  const digits = toLatinDigits(query).replace(/\D/g, '')
  return toLatinDigits(phone).replace(/\D/g, '').includes(digits) || phoneKey(phone).includes(phoneKey(query))
}
