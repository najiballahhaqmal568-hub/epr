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
    ['cash', 'موجودی صندوق', worth.cash, 'wallet', 'bg-teal-50 text-teal-700'],
    ['receivables', 'طلب از مشتریان', worth.receivables, 'accounts', 'bg-blue-50 text-blue-700'],
    ['payables', 'قرض ما به دیگران', worth.payables + worth.loans + worth.unpaidLanding + worth.customerCredits, 'coins', 'bg-orange-50 text-orange-800'],
    ['stock', isStaff ? 'موجودی گدام' : 'ارزش اجناس گدام', isStaff ? worth.pairs : worth.stock, 'stock', 'bg-lime-100 text-lime-900']
  ] as const
  return (
    <section aria-label="وضعیت تجارت" className="mb-4">
      <h2 className="mb-2 text-lg font-bold text-slate-800">وضعیت تجارت</h2>
      <div className="surface divide-y divide-[var(--border-subtle)] px-3 py-1">
        {!rows && <Skeleton rows={4} label="در حال خواندن حساب‌ها…" />}
        {rows?.map(([kind, label, amount, icon, tint]) => {
          const pairs = kind === 'stock' && isStaff
          return <button key={kind} type="button" onClick={() => onOpen(kind)}
            aria-label={label + ' ' + (pairs ? fmtNum(amount) + ' جوره' : fmtMoney(amount)) + ' — از کجا آمد'}
            className="explain-card flex min-h-14 w-full flex-wrap items-center justify-between gap-1 py-2 text-right">
            <span className="flex items-center gap-2 text-sm font-bold">
              <span className={'grid size-9 place-items-center rounded-xl ' + tint}><Icon name={icon} width={19} height={19} /></span>
              {label}
            </span>
            <span className={'ms-auto flex items-center gap-1 text-[1.0625rem] font-bold ' +
              (kind === 'receivables' ? 'text-teal-700' : kind === 'payables' ? 'text-amber-800' : '')}>
              {pairs ? fmtNum(amount) + ' جوره' : <RollingNumber value={amount} />}
              <Icon name="chevron" className="text-[var(--text-secondary)]" width={16} height={16} />
            </span>
          </button>
        })}
      </div>
    </section>
  )
}
