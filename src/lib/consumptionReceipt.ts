import type { Payment } from '../db'

// A purchase for use in the shop or at home is a non-cash settlement.
// An existing receipt may be reversed but never changed into a different posting.
export function validConsumption(p: Partial<Payment>, existing?: Payment) {
  const g = p.consumption
  return !!g && (g.type === 'home' || g.type === 'business') && typeof g.item === 'string' && !!g.item.trim() &&
    (g.partnerName == null || (g.type === 'home' && typeof g.partnerName === 'string' && !!g.partnerName.trim())) &&
    p.partyType === 'customer' && p.via === 'goods' && p.cashDelta === 0 && Number.isFinite(p.date) &&
    Number.isSafeInteger(p.amount) && p.amount! > 0 && !p.goodsReceipt && !p.rentOffset && !p.directPayment &&
    !p.cashPostingUuid && !p.cashReversalUuid && !p.groupUuid && !p.expenseCreditorSettlement && !p.shipping &&
    !p.lenderAction && !p.countParent && !p.capitalConversion && !p.sarrafId && !p.lenderId &&
    (!existing || (existing.consumption?.type === g.type && existing.consumption.item === g.item &&
      existing.consumption.partnerName === g.partnerName && existing.partyId === p.partyId &&
      existing.amount === p.amount && existing.date === p.date))
}
