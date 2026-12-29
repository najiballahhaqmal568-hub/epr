import type { Customer, Payment, Supplier } from '../db'

// Both sides must resolve by stable identity. No cash or inventory posting
// can be attached to this document, including during a backup restore.
export function validRentOffset(p: Partial<Payment>, source?: Partial<Customer | Supplier>, contract?: Partial<Supplier>) {
  // A former lender can have become a partner since this posting.
  const link = p.rentOffset
  return p.via === 'rent' && p.cashDelta === 0 && Number.isSafeInteger(p.amount) &&
    !p.cashPostingUuid && !p.cashReversalUuid && !p.directPayment && !p.goodsReceipt && !p.shipping &&
    !p.expenseCreditorSettlement && !p.lenderAction && !p.capitalConversion && !p.countParent &&
    !!source?.uuid && source.uuid === link?.sourceUuid && !!contract?.uuid && contract.uuid === link.contractUuid &&
    contract.kind === 'expenseCreditor' && !!contract.fixedContract && source.uuid !== contract.uuid &&
    ((p.partyType === 'customer' && p.amount! > 0) ||
     (p.partyType === 'supplier' && 'kind' in source && (source.kind === 'lender' || source.kind === 'partner') && p.amount! < 0))
}
