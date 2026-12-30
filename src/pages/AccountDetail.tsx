import { useLiveQuery } from 'dexie-react-hooks'
import { accessFlags, db, type Customer, type Supplier } from '../db'
import { Modal, Skeleton } from '../components/ui'
import { fmtMoney } from '../lib/format'
import { partnershipOverview } from '../lib/partnershipProfit'
import { useAccountingDay } from '../lib/useAccountingDay'
import { CustomerDetail } from './customers/CustomerDetail'
import { SupplierDetailModal } from './purchases/SupplierDetailModal'
import { LenderDetailModal } from './purchases/LendersView'
import { CreditorDetail } from './expenses/ExpenseCreditors'
import { PartnerProfitDetails } from './reports/PartnerProfitDetails'

export type AccountRef = { customer: Customer } | { supplier: Supplier }

export default function AccountDetail({ account, onClose }: { account: AccountRef; onClose: () => void }) {
  if ('customer' in account) return <CustomerDetail customer={account.customer} onClose={onClose} />
  const s = account.supplier
  switch (s.kind) {
    case 'lender': return <LenderDetailModal lender={s} onClose={onClose} />
    case 'expenseCreditor': return <CreditorDetail creditor={s} onClose={onClose} />
    case 'partner': return accessFlags.isStaff ? null : <PartnerAccount partner={s} onClose={onClose} />
    default: return <SupplierDetailModal supplier={s} onClose={onClose} />
  }
}

function PartnerAccount({ partner, onClose }: { partner: Supplier; onClose: () => void }) {
  const today = useAccountingDay()
  const overview = useLiveQuery(async () => {
    const partners = await db.suppliers.filter(s => !s.deleted && s.kind === 'partner').toArray()
    return partnershipOverview(partners)
  }, [today])
  const index = overview?.rows.findIndex(row => row.partner.id === partner.id) ?? -1
  return <Modal title={'شراکت · ' + partner.name} onClose={onClose}>
    <p className="mb-3 font-bold">سرمایهٔ شریک · {fmtMoney(partner.capital ?? 0)}</p>
    {!overview ? <Skeleton rows={3} /> : index >= 0 && <PartnerProfitDetails overview={overview} index={index} today={today} />}
  </Modal>
}
