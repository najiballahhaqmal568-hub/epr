import { db, SYNC_TABLES, writeAsRemote, type Adjustment, type Reconciliation } from '../db'
import { applyDocument } from './effects'
import { applyRebuiltCosts } from './costing'

type Count = Adjustment | Reconciliation

// A recount explicitly supersedes the disputed evidence. Keep the held rows
// in the ledger so a clean install can reconstruct the same decision.
export function unresolved(rows: Count[]): Count[] {
  const cleared = new Set(rows.flatMap(r => r.countEvidence?.clears ?? []))
  return rows.filter(r => r.countHeld && r.uuid && !cleared.has(r.uuid))
}

export async function countWarnings() {
  const [stock, cash] = await Promise.all([
    db.adjustments.filter(r => !!r.countEvidence).toArray(),
    db.reconciliations.filter(r => !!r.countEvidence).toArray()
  ])
  return unresolved([...stock, ...cash])
}

function contested(rows: Count[]) {
  const groups = new Map<string, Count[]>()
  for (const row of rows) {
    if (!row.countEvidence || (row.deleted && !row.countHeld)) continue
    const key = row.countEvidence.basis
    const group = groups.get(key) ?? []
    group.push(row)
    groups.set(key, group)
  }
  return [...groups.values()].filter(group => group.length > 1).flat()
}

// Count differences are measurements against a shared baseline, not separate
// purchases or receipts. Hold the entire conflicting set until a fresh count.
export async function reviewCounts(rejectConflicts = false) {
  await writeAsRemote([...SYNC_TABLES, 'syncState'], async () => {
    const stock = contested(await db.adjustments.filter(a => !!a.countEvidence).toArray())
    const cash = contested(await db.reconciliations.filter(r => !!r.countEvidence).toArray())
    if (rejectConflicts && [...stock, ...cash].some(r => !r.countHeld)) {
      throw new Error('ادغام لغو شد. شمارش‌های متفاوت برای یک موجودی وجود دارد. دوباره شمارش کنید.')
    }
    let rebuild = false
    for (const row of stock) {
      if (row.deleted) continue
      await applyDocument('adjustments', row, -1)
      await db.adjustments.update(row.id!, { deleted: true, countHeld: true })
      rebuild = true
    }
    const blocked = new Set(cash.map(r => r.uuid))
    for (const row of cash) {
      if (!row.deleted) await db.reconciliations.update(row.id!, { deleted: true, countHeld: true })
    }
    if (blocked.size) {
      for (const table of ['payments', 'expenses', 'cashMovements'] as const) {
        const children = await db.table(table).filter(r => !r.deleted && r.countParent && blocked.has(r.countParent)).toArray()
        for (const child of children) {
          if (table !== 'cashMovements') await applyDocument(table, child, -1)
          await db.table(table).update(child.id, { deleted: true, countHeld: true })
        }
      }
    }
    if (rebuild) await applyRebuiltCosts()
    await db.syncState.delete('reviewCounts')
  })
}
