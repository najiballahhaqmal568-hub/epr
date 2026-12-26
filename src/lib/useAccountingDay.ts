import { useEffect, useState } from 'react'
import { startOfDay } from './format'

export function useAccountingDay() {
  const [day, setDay] = useState(() => startOfDay())
  useEffect(() => {
    const refresh = () => setDay(startOfDay())
    const timer = window.setInterval(refresh, 30000)
    window.addEventListener('focus', refresh)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [])
  return day
}
