import { Icon } from '../../components/Icon'
import { RollingNumber } from '../../components/RollingNumber'
import { Skeleton } from '../../components/ui'
import { fmtMoney, fmtNum } from '../../lib/format'
import type { NetWorth } from '../../lib/networth'
import type { ExplainKind } from './ExplainModal'

export default function MoneyMap({ worth, isStaff, onOpen }: {
  worth?: NetWorth
  isStaff?: boolean
  onOpen: (kind: ExplainKind) => void
}) {
  const rows = worth && [
    ['cash', 'موجودی صندوق', worth.cash],
    ['receivables', 'طلب از مشتریان', worth.receivables],
    ['payables', 'قرض ما به دیگران', worth.payables + worth.loans + worth.unpaidLanding + worth.customerCredits],
    ['stock', isStaff ? 'موجودی گدام' : 'ارزش اجناس گدام', isStaff ? worth.pairs : worth.stock]
  ] as const
  return (
    <section aria-label="وضعیت تجارت" className="mb-4">
      <h2 className="mb-2 text-lg font-bold text-slate-800">وضعیت تجارت</h2>
      <div className="surface divide-y divide-[var(--border-subtle)] px-4 py-1">
        {!rows && <Skeleton rows={4} label="در حال خواندن حساب‌ها…" />}
        {rows?.map(([kind, label, amount]) => {
          const pairs = kind === 'stock' && isStaff
          return <button key={kind} type="button" onClick={() => onOpen(kind)}
            aria-label={label + ' ' + (pairs ? fmtNum(amount) + ' جوره' : fmtMoney(amount)) + ' — از کجا آمد'}
            className="explain-card flex min-h-12 w-full flex-wrap items-center justify-between gap-x-2 py-2 text-right">
            <span className="text-[0.9375rem] font-bold text-slate-800">{label}</span>
            <span className="flex items-center gap-1 text-lg font-extrabold text-slate-900">
              {pairs ? fmtNum(amount) + ' جوره' : <RollingNumber value={amount} />}
              <Icon name="chevron" className="text-[var(--text-secondary)]" width={16} height={16} />
            </span>
          </button>
        })}
      </div>
    </section>
  )
}
