import { useEffect, useState } from 'react'
import { fmtNum, fmtMoney, fmtDate } from '../../lib/format'
import { Card, PrimaryBtn } from '../../components/ui'
import { fixMismatches, type Mismatch } from '../../lib/integrity'
import { runAccountReview, type AccountReview } from '../../lib/accountReview'
import { accessFlags } from '../../db'
import ReviewSummary from './ReviewSummary'

const guidance = {
  variant: 'خرید، فروش، برگشتی و آخرین شمارش این سایز را بررسی کنید.',
  cost: 'قیمت خرید و مصارف رسیدن این جنس را بررسی کنید.',
  customer: 'فروش قرضی، رسید پول و برگشتی مشتری را ببینید.',
  supplier: 'خرید قرضی، حواله، مصرف قرضی و پرداخت‌های این شخص را ببینید.'
}
const price = new Intl.NumberFormat('fa-AF', { maximumFractionDigits: 3 })
function unit(m: Mismatch, n: number) {
  return m.kind === 'variant' ? fmtNum(n) + ' جوره' : m.kind === 'cost' ? price.format(n) + ' ؋' : fmtMoney(n)
}

function IntegrityCard() {
  const [report, setReport] = useState<AccountReview | null>(null)
  const [busy, setBusy] = useState(true)
  const [msg, setMsg] = useState('')
  const [refresh, setRefresh] = useState(0)
  const overpaid = report?.overpaid ?? []
  const overReturned = report?.overReturned ?? []

  useEffect(() => {
    let cancelled = false
    setBusy(true)
    setReport(null)
    runAccountReview().then(value => {
      if (!cancelled) setReport(value)
    }).catch(() => {
      if (!cancelled) setMsg('بررسی کامل نشد. دوباره کوشش کنید.')
    }).finally(() => {
      if (!cancelled) setBusy(false)
    })
    return () => { cancelled = true }
  }, [refresh])

  async function fixAll() {
    if (!report || !report.mismatches.length || accessFlags.readOnly || accessFlags.isStaff) return
    if (!confirm(`${fmtNum(report.mismatches.length)} رقم گدام و حساب اشخاص برابر جمع اسناد شود؟ صندوق و سرمایه تغییر نمی‌کند.`)) return
    setBusy(true)
    try {
      await fixMismatches(report.mismatches)
      setMsg('ارقام گدام و حساب اشخاص دوباره بررسی شد.')
      setRefresh(n => n + 1)
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  const kindLabel: Record<Mismatch['kind'], string> = {
    variant: 'موجودی گدام',
    customer: 'قرض مشتری',
    supplier: 'حساب فروشنده یا طلبکار',
    cost: 'قیمت تمام‌شدهٔ جنس'
  }

  return (
    <Card>
      <h2 className="mb-1 font-bold">بررسی صحت حساب‌ها</h2>
      <p className="mb-3 text-sm leading-6 text-[var(--text-secondary)]">
        اپ هر روز حساب‌ها را از روی سندها بررسی می‌کند. این بررسی هیچ رقمی را تغییر نمی‌دهد.
      </p>

      <button
        onClick={() => { setMsg(''); setRefresh(n => n + 1) }}
        disabled={busy}
        className="w-full rounded-xl bg-slate-800 py-3 font-bold text-white disabled:opacity-50"
      >
        {busy ? 'در حال بررسی…' : 'اجرای کنترل'}
      </button>

      {msg && <p className="mt-2 text-sm font-bold">{msg}</p>}

      {report && (
        <div className="mt-3">
          <ReviewSummary report={report} />
          {report.mismatches.length > 0 && (
            <>
              <h3 className="mt-4 font-bold">تفاوت با جمع اسناد</h3>
              {report.mismatches.map((m) => (
                <div key={`${m.kind}${m.id}`} className="mt-2 rounded-xl bg-slate-50 p-2.5 text-sm">
                  <p className="font-bold text-slate-800">{m.name}</p>
                  <p className="text-xs text-slate-500">{kindLabel[m.kind]}</p>
                  <p className="mt-1">ثبت‌شده {unit(m, m.stored)} · از روی اسناد {unit(m, m.computed)}</p>
                  <p className="font-bold">تفاوت {unit(m, Math.abs(m.diff))} {m.diff > 0 ? 'بیشتر' : 'کمتر'}</p>
                  <p className="mt-1 text-xs leading-5">{guidance[m.kind]}</p>
                </div>
              ))}
              {!accessFlags.readOnly && (
                <div className="mt-3">
                  <PrimaryBtn onClick={() => void fixAll()} disabled={busy}>
                    برابر کردن ارقام گدام و اشخاص با اسناد
                  </PrimaryBtn>
                  <p className="mt-1 text-xs text-slate-400">
                    این دکمه صندوق و سرمایه را تغییر نمی‌دهد. اگر جنس واقعاً کم یا زیاد شده، از «شمارش گدام» استفاده کنید.
                  </p>
                </div>
              )}
            </>
          )}
          {overpaid.length > 0 && (
            <section aria-label="فروش با پول اضافه" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-bold">
                {fmtNum(overpaid.length)} فروش قدیمی پول بیشتر از مجموع ثبت کرده — صندوق {fmtMoney(overpaid.reduce((sum, o) => sum + o.extra, 0))} بیشتر نشان داده است
              </p>
              <p className="mt-1 text-xs">
                پیش از این اصلاح، وقتی مشتری نوت بزرگ‌تر می‌داد، تمام نوت در صندوق ثبت می‌شد. اگر بعد از این تاریخ‌ها پول صندوق را شمرده‌اید، اختلاف از قبل اصلاح شده است؛ اگر نه، «شمارش نقد» را بزنید.
              </p>
              {overpaid.slice(0, 20).map((o) => (
                <p key={o.id ?? o.date} className="mt-1 flex justify-between gap-2 text-xs">
                  <span>{fmtDate(o.date)} · {o.customerName ?? 'مشتری نقدی'}</span>
                  <span>مجموع {fmtMoney(o.total)} · ثبت‌شده {fmtMoney(o.paid)} · اضافه {fmtMoney(o.extra)}</span>
                </p>
              ))}
            </section>
          )}
          {overReturned.length > 0 && (
            <section aria-label="مرجوعی بیشتر از فروش" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-bold">{fmtNum(overReturned.length)} فروش قدیمی بیشتر از حد برگشت خورده است</p>
              <p className="mt-1 text-xs">
                پیش از این اصلاح، یک فروش می‌توانست دو بار برگشت بخورد، و مرجوعی از فروشِ تخفیف‌دار قیمت کامل را پس می‌داد. هیچ عددی خودکار عوض نشده؛ هر مورد را با مشتری بررسی کنید.
              </p>
              {overReturned.slice(0, 20).map((o) => (
                <p key={o.id ?? o.date} className="mt-1 flex justify-between gap-2 text-xs">
                  <span>{fmtDate(o.date)} · {o.customerName ?? 'مشتری نقدی'}</span>
                  <span>
                    {o.extraPairs > 0 && `${fmtNum(o.extraPairs)} جوړه اضافه`}
                    {o.extraPairs > 0 && o.extraMoney > 0 && ' · '}
                    {o.extraMoney > 0 && `${fmtMoney(o.extraMoney)} بیشتر پس داده شد`}
                  </span>
                </p>
              ))}
            </section>
          )}
        </div>
      )}
    </Card>
  )
}

export default IntegrityCard
