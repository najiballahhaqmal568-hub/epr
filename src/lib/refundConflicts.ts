import { db, saleCashPaid, writeAsRemote, type ReturnDoc } from '../db'
import { applyDocument } from './effects'
import { checkReturn } from './returns'

const SALE_CANCELLED = 'فروش باطل شده'

// A sale tombstone can arrive before the linked refund cancellation. The
// temporary hold then suppresses the refund debit. Once both exact postings
// are present, retain the cancellation and let its two entries net to zero.
async function settleCancelledRefund(row: ReturnDoc) {
  if (!row.deleted || row.conflictReason !== SALE_CANCELLED || row.settlement !== 'cashRefund' ||
      !row.refundPostingUuid || !row.refundReversal?.uuid || !row.refId || row.amount <= 0) return false
  const sale = await db.sales.get(row.refId)
  if (!sale?.deleted) return false
  const debit = await db.cashMovements.where('uuid').equals(row.refundPostingUuid).first()
  const credit = await db.cashMovements.where('uuid').equals(row.refundReversal.uuid).first()
  if (debit?.type !== 'refund' || credit?.type !== 'refund' || credit.deleted ||
      debit.amount !== -row.amount || credit.amount !== row.amount) return false
  if (debit.deleted) await db.cashMovements.update(debit.id!, { deleted: false })
  await db.returns.update(row.id!, { conflictReason: undefined })
  return true
}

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
      if (row.deleted && (!row.conflictReason || await settleCancelledRefund(row))) continue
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
        const reason = claim.conflictReason || (heldBySale.get(id)?.has(claim.uuid!) ? 'مرجوعی معلق پیش از ابطال' : sale.deleted ? SALE_CANCELLED :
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
    await db.syncState.put({ key: 'refundPairsReviewed', value: true })
    await db.syncState.delete('reviewRefunds')
  })
}
