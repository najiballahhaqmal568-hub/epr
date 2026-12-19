import { db, saleCashPaid, writeAsRemote, type ReturnDoc } from '../db'
import { applyDocument } from './effects'
import { checkReturn } from './returns'

// Only newly linked claims can be safely held. Leave historical unlinked
// refunds untouched. The original claim, operator and amount remain auditable.
export async function reviewRefunds(rejectConflicts = false) {
  await writeAsRemote(['sales', 'returns', 'cashMovements', 'variants', 'customers', 'syncState'], async () => {
    const families = new Map<number, ReturnDoc[]>()
    const heldBySale = new Map<number, Set<string>>()
    for (const row of await db.returns.where('kind').equals('customer').toArray()) {
      if (row.refId == null) continue
      if (row.deleted && row.heldClaimUuids?.length) {
        const held = heldBySale.get(row.refId) ?? new Set<string>()
        for (const uuid of row.heldClaimUuids) held.add(uuid)
        heldBySale.set(row.refId, held)
      }
      if (row.deleted && !row.conflictReason) continue
      const claims = families.get(row.refId) ?? []
      claims.push(row)
      families.set(row.refId, claims)
    }
    for (const [id, claims] of families) {
      if (!claims.some(r => r.saleClaim)) continue
      const sale = await db.sales.get(id)
      if (!sale) continue
      const accepted = claims.filter(r => !r.saleClaim)
      // Same priority on every phone regardless of upload order.
      const linked = claims.filter(r => r.saleClaim).sort((a, b) =>
        a.date - b.date || (a.uuid! < b.uuid! ? -1 : 1))
      for (const claim of linked) {
        const checked = checkReturn(sale, accepted, claim.lines)
        const refunded = accepted.reduce((sum, r) => sum + (r.settlement === 'cashRefund' ? r.amount : 0), 0)
        const overCash = !claim.exchangeClaim && claim.settlement === 'cashRefund' && refunded + claim.amount > saleCashPaid(sale)
        const reason = claim.conflictReason || (heldBySale.get(id)?.has(claim.uuid!) ? 'مرجوعی معلق پیش از ابطال' : sale.deleted ? 'فروش باطل شده' :
          typeof checked === 'string' || claim.amount > checked.refund.amount || overCash ? 'مرجوعی بیشتر از فروش' : '')
        if (!reason) {
          accepted.push(claim)
          continue
        }
        if (!claim.deleted) {
          if (rejectConflicts) throw new Error('ادغام لغو شد. مرجوعی تکراری یا ناسازگار است. هر دو بکاپ را نگه دارید و رسیدها را بررسی کنید.')
          await applyDocument('returns', claim, -1)
          await db.returns.update(claim.id!, { deleted: true, conflictReason: reason })
        }
        if (claim.refundPostingUuid) {
          const cash = await db.cashMovements.where('uuid').equals(claim.refundPostingUuid).first()
          if (cash && !cash.deleted) await db.cashMovements.update(cash.id!, { deleted: true })
        }
      }
    }
    await db.syncState.delete('reviewRefunds')
  })
}
