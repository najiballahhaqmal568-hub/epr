import { useAccountingDay } from '../../lib/useAccountingDay'
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import PartnerCapitalModal from '../../components/PartnerCapitalModal'
import type { Supplier } from '../../db'
import { fmtDateShort, fmtMoney, fmtShare, fmtNum } from '../../lib/format'
import { partnerTradingSummaries } from '../../lib/partnershipProfit'

export default function PartnerProfitDetails({ partners, canAct }: { partners: Supplier[]; canAct: boolean }) {
  const [open, setOpen] = useState(true)
  const [capitalPartner, setCapitalPartner] = useState<Supplier | null>(null)
  const today = useAccountingDay()
  const rows = useLiveQuery(() => open ? partnerTradingSummaries(partners) : undefined, [open, partners, today])

  return (
    <>
      <details open={open} className="border-b border-white/15 pb-3.5" onToggle={event => setOpen(event.currentTarget.open)}>
        <summary className="min-h-11 cursor-pointer pb-2 pt-1 text-[0.9375rem] font-bold text-[#F3C46B]">سهم شرکا تا امروز</summary>
        {open && (
          <div className="space-y-2 pb-1">
            {!rows && <p role="status" className="text-sm text-[#DCE3F3]">در حال خواندن حساب شرکا…</p>}
            {rows?.map(({ partner, start, summary, share, days, rentShare, otherExpenseShare }) => (
              <article key={partner.id} aria-label={partner.name} className="rounded-2xl bg-white/10 px-3.5 py-3">
                <h2 className="break-words text-sm font-bold text-white">
                  {partner.name} <span className="text-[#F3C46B]">· {fmtShare(partner.share ?? 0)}</span>
                </h2>
                {!!partner.shareHistory?.length && (
                  <p className="mt-1 text-xs text-[#DCE3F3]">
                    فیصدی فعلی از {fmtDateShort(partner.shareHistory[partner.shareHistory.length - 1].from)} است. سهم هر دوره با فیصدی همان دوره حساب شده است.
                  </p>
                )}
                {summary && start !== undefined && share !== undefined ? (
                  <>
                    <p className="mt-1 text-xs text-[#DCE3F3]">
                      {partner.profitShareStart === undefined ? 'از آغاز سال شراکت، ' : 'از '}
                      {fmtDateShort(start)} تا امروز · {fmtNum(days)} روز
                    </p>
                    <dl className="mt-2 space-y-1.5 text-sm text-[#DCE3F3]">
                      <ProfitRow label="مفاد فروش پس از برگشتی‌ها" value={summary.grossProfit} />
                      <ProfitRow label="مصارف تجارت" value={summary.businessExpenses} />
                      {rentShare > 0 && <ProfitRow label="سهم شریک از کرایهٔ قراردادها" value={rentShare} />}
                      <ProfitRow label={rentShare > 0 ? "سهم شریک از سایر مصارف" : "سهم شریک از مصارف"} value={otherExpenseShare} />
                      <ProfitRow label={summary.netProfit < 0 ? 'زیان خالص دوره' : 'مفاد خالص دوره'} value={Math.abs(summary.netProfit)} />
                      <ProfitRow label={share < 0 ? 'سهم شریک از زیان' : 'سهم شریک از مفاد'} value={Math.abs(share)}
                        className={`border-t border-white/15 pt-2 font-bold ${share < 0 ? 'text-[#FFB0A3]' : 'text-[#7FD8B0]'}`} />
                    </dl>
                  </>
                ) : (
                  <p className="mt-1 text-sm text-[#DCE3F3]">تاریخ شروع سهم ثبت نشده است.</p>
                )}
                {canAct && (
                  <button type="button" className="mt-2 min-h-11 rounded-lg border border-white/30 px-3 text-sm font-bold text-[#F3C46B]"
                    onClick={() => setCapitalPartner(partner)}>
                    ＋ افزودن سرمایه
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </details>
      {canAct && capitalPartner && (
        <PartnerCapitalModal partnerId={capitalPartner.id!} partnerName={capitalPartner.name} onClose={() => setCapitalPartner(null)} />
      )}
    </>
  )
}

function ProfitRow({ label, value, className = '' }: { label: string; value: number; className?: string }) {
  return (
    <div className={`flex justify-between gap-2 ${className}`}>
      <dt>{label}</dt>
      <dd className="shrink-0">{fmtMoney(value)}</dd>
    </div>
  )
}
