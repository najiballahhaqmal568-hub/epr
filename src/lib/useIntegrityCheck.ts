import { useEffect, useState } from 'react'
import { runAccountReview } from './accountReview'
import { useAccountingDay } from './useAccountingDay'

// Check once after the owner opens the app and on a new accounting day.
// Never put balances, alerts or a "checked" marker in the shop's records.
export function useIntegrityCheck(owner: string | null) {
  const day = useAccountingDay()
  const [dismissed, setDismissed] = useState<{ owner: string | null; day: number } | null>(null)
  const [alert, setAlert] = useState<{ owner: string; day: number; count: number } | null>(null)

  useEffect(() => {
    setAlert(null)
    if (!owner) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const { issueCount } = await runAccountReview()
        if (!cancelled && issueCount) setAlert({ owner, day, count: issueCount })
      } catch {
        // A failed background check must not interrupt sales. Manual review shows errors.
      }
    }, 4000)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [owner, day])

  const count = dismissed?.owner === owner && dismissed.day === day ? 0 : alert && alert.owner === owner && alert.day === day ? alert.count : 0
  return { show: count > 0, count, dismiss: () => setDismissed({ owner, day }) }
}
