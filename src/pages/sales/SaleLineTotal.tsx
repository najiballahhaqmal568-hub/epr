import { fmtMoney } from '../../lib/format'

// Discounts apply to the invoice, not to each item's unit price.
export default function SaleLineTotal({ qty, unitPrice }: { qty: number; unitPrice: number }) {
  const amount = qty * unitPrice
  if (!Number.isFinite(amount)) return null
  return <div className="sale-line-total">
    <span>مجموع این جنس</span>
    <strong>{fmtMoney(amount)}</strong>
  </div>
}
