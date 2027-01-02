import PartnershipPeriods from './PartnershipPeriods'
import { consumptionExpenses } from '../../lib/fixedExpenses'
import { useAccountingDay } from '../../lib/useAccountingDay'
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { accessFlags, db } from '../../db'
import { addCalendarDays, fmtShare, fmtMoney, fmtDate, fmtDateShort, toDateInput, fromDateInput } from '../../lib/format'
import { Modal, Field, inputCls, PrimaryBtn, Card } from '../../components/ui'
import { addPartnerWithdrawal, afn } from '../../lib/ops'
import PartnershipDateField from '../../components/PartnershipDateField'
import PartnerCapitalModal from '../../components/PartnerCapitalModal'
import { netWorth } from '../../lib/networth'
import { contractCapitalAdjustment, addPartner, setPartnerCapital, setYearStart, settleYear, type SettleChoice } from '../../lib/partnership'
import { parseNum } from '../../lib/format'
import { isExpenseDraw, ownerAccount, partnershipDraws, partnershipOverview, partnershipProfitShares } from '../../lib/partnershipProfit'
import Row from './Row'
import { PartnerBalance, PartnershipSummary, PartnerProfitDetails } from './PartnerProfitDetails'
import PartnerShareModal from './PartnerShareModal'

/**
 * شرکا و سرمایه — روش سنتی آخر سال:
 * سرمایه‌ها اول سال قید می‌شوند؛ برداشت/مصرف هر شریک با جزئیات ثبت می‌شود؛
 * آخر سال: فایده = (گدام + صندوق + طلب مشتریان − قرض ما + برداشت‌ها) − سرمایه‌ها
 * و طبق فیصدی تقسیم و سال جدید شروع می‌شود.
 */
export function PartnersCard() {
  const [showAdd, setShowAdd] = useState(false)
  const [action, setAction] = useState<{ kind: 'capital' | 'withdraw' | 'share'; id: number; name: string } | null>(null)
  const [historyFor, setHistoryFor] = useState<string | null>(null)
  const [showSettle, setShowSettle] = useState(false)
  const [name, setName] = useState('')
  const [share, setShare] = useState('')
  const [capitalStr, setCapitalStr] = useState('')
  const [cashNow, setCashNow] = useState(false)
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [dateError, setDateError] = useState('')
  const [partnerDate, setPartnerDate] = useState<number | null>()

  const partners = useLiveQuery(() => db.suppliers.filter((x) => !x.deleted && x.kind === 'partner').toArray(), [])
  const movements = useLiveQuery(() => db.cashMovements.filter((m) => !m.deleted).toArray(), [])
  const privateExpenses = useLiveQuery(
    async () => [
      ...await db.expenses.filter((e) => e.type === 'home' || e.type === 'personal').toArray(),
      ...await consumptionExpenses(0, Number.MAX_SAFE_INTEGER).then(rows => rows.filter(e => e.type === 'home'))
    ],
    []
  )
  const today = useAccountingDay()
  const overview = useLiveQuery(() => partners?.length ? partnershipOverview(partners) : undefined, [partners, today])
  const historyIndex = overview?.rows.findIndex(row => row.partner.name === historyFor) ?? -1
  const historyAccount = overview?.rows[historyIndex]
  const nw = useLiveQuery(() => db.transaction('r', [db.suppliers, db.payments, db.expenses, db.variants, db.customers, db.purchases, db.cashMovements], async () =>
    ({ ...await netWorth(), openingAdjustment: await contractCapitalAdjustment() })), [today])
  const openingAdjustment = nw?.openingAdjustment ?? 0
  const yearStart = useLiveQuery(async () => Number((await db.settings.get('partnershipStart'))?.value ?? 0), [])
  const closedThrough = useLiveQuery(async () => Number((await db.settings.get('partnershipClosedThrough'))?.value ?? 0), [])
  const conversions = useLiveQuery(() => historyFor
    ? db.payments.filter(p => !p.deleted && p.capitalConversion !== undefined &&
        partners?.some(partner => partner.id === p.partyId && partner.name === historyFor) === true).toArray()
    : [], [historyFor, partners])

  const stockValue = nw?.stock ?? 0
  const inTransit = nw?.inTransit ?? 0
  const cash = nw?.cash ?? 0
  const receivables = nw?.receivables ?? 0
  const customerCredits = nw?.customerCredits ?? 0
  // قرض اشخاص هم مثل قرض تأمین‌کننده از دارایی کم می‌شود
  const payables = (nw?.payables ?? 0) + (nw?.loans ?? 0) + (nw?.unpaidLanding ?? 0)
  const supplierCredits = nw?.supplierCredits ?? 0
  const assets = nw?.assets ?? 0

  const start = yearStart ?? 0
  const sharePeriodStart = Math.max(start, closedThrough ?? 0)
  const editingShare = action?.kind === 'share' ? partners?.find(p => p.id === action.id) : undefined
  // سندهای نوِ خانه/شخصی کل مبلغ را نگه می‌دارند، حتی اگر بخشی قرض باشد.
  // حرکت صندوقِ همان سند دوباره جمع نمی‌شود؛ سندهای قدیمی همچنان از حرکت صندوق خوانده می‌شوند.
  const allExpenseDraws = privateExpenses?.filter(isExpenseDraw) ?? []
  const { taken: wSince } = partnershipDraws(movements ?? [], allExpenseDraws, sharePeriodStart, addCalendarDays(today, 1))
  const capSum = partners?.reduce((s, p) => s + (p.capital ?? 0), 0) ?? 0
  // برداشت‌های بی‌نام (مصرف خانه/شخصی مالک) هم باید در مفاد سال حساب شود
  const untaggedDraw = wSince('')
  const wSum = (partners?.reduce((s, p) => s + wSince(p.name), 0) ?? 0) + untaggedDraw
  const yearProfit = assets + wSum - capSum - openingAdjustment
  const shareSum = partners?.reduce((s, p) => s + (p.share ?? 0), 0) ?? 0

  const historyRows = historyFor
    ? [
        ...(conversions ?? []).map(p => ({
          key: `conversion-${p.id}`, date: p.date, amount: p.amount,
          note: `شروع سهم: ${fmtDateShort(p.capitalConversion!.profitShareStart)}`, label: 'تبدیل قرض به سرمایه'
        })),
        ...(movements ?? [])
          .filter((m) => m.partnerName === historyFor && !m.drawAccountedByExpense)
          .map((m) => ({ key: `movement-${m.id}`, date: m.date, amount: m.amount, note: m.note, label: m.type === 'capitalIn' ? 'سرمایه‌گذاری' : 'برداشت/مصرف' })),
        ...allExpenseDraws
          .filter((e) => e.partnerName === historyFor)
          .map((e) => ({
            key: `expense-${e.id}`,
            date: e.date,
            amount: -(e.drawAmount ?? 0),
            note: e.note ? `${e.categoryName} — ${e.note}` : e.categoryName,
            label: e.type === 'home' ? 'مصرف خانه' : 'مصرف شخصی'
          }))
      ].sort((a, b) => b.date - a.date)
    : []

  // سرمایهٔ باقی‌مانده = دارایی خالص منهای سرمایهٔ شرکای ثبت‌شده.
  // اگر مجموع سرمایه‌ها از دارایی بیشتر شود، مفاد روز اول به‌غلط منفی می‌شود.
  const remainingCapital = afn(assets - capSum - openingAdjustment)
  const suggested = Math.max(0, remainingCapital)
  const overCapital = capSum + openingAdjustment > assets + 0.5
  const ready = partners && movements && privateExpenses && nw && yearStart !== undefined && closedThrough !== undefined
  const actionClass = 'min-h-11 rounded-xl bg-[var(--action-tint)] px-1 text-sm font-bold text-[var(--action)]'

  return (
    <Card>
      {ready && partners.length > 0 && overview && <PartnershipSummary
        overview={overview} capital={capSum} draws={wSum} unnamed={untaggedDraw}
        owner={overview.ownerSplit && ownerAccount(overview.ownerSplit, nw, wSince(overview.ownerSplit.name))} />}
      {ready && overview && <PartnershipPeriods partners={overview.partners} start={overview.yearStart} />}
      {(!ready || (partners.length > 0 && !overview)) && <p role="status">در حال خواندن حساب شراکت…</p>}
      {partners?.length === 0 && (
        <div className="mb-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <p className="mb-1 font-bold">شریکی ثبت نشده.</p>
          <p>
            برای تعیین سهم‌ها اول همهٔ حساب‌ها (گدام، صندوق، طلب، قرض) را در اپ وارد کنید، بعد از
            <b> «بیشتر ← تنظیمات پیشرفته ← شروع سال مالی» </b>
            سهم‌ها را یک‌بار تعیین کنید. آنجا فیصدی و سرمایهٔ خودتان خودکار حساب می‌شود.
          </p>
        </div>
      )}
      {ready && overview?.rows.map(row => {
        const p = row.partner
        return <article key={p.id} aria-label={p.name} className="surface mb-4 p-3">
          <PartnerBalance row={row} draws={wSince(p.name)} />
          <div className="mt-3 grid grid-cols-2 gap-2">
            {!accessFlags.readOnly && <>
              <button className={actionClass} onClick={() => setAction({ kind: 'capital', id: p.id!, name: p.name })}>
                افزودن سرمایه
              </button>
              <button className={actionClass} onClick={() => {
                setAction({ kind: 'withdraw', id: p.id!, name: p.name })
                setAmount(''); setNote(''); setError('')
              }}>برداشت</button>
              <button className={actionClass} onClick={() => setAction({ kind: 'share', id: p.id!, name: p.name })}>
                اصلاح فیصدی
              </button>
            </>}
            <button className={actionClass + (accessFlags.readOnly ? ' col-span-2' : '')}
              onClick={() => setHistoryFor(p.name)}>جزئیات حساب</button>
          </div>
        </article>
      })}
      {(partners?.length ?? 0) > 0 && !partners?.some(p => p.profitShareStart !== undefined) && shareSum !== 100 && (
        <p className="mb-2 text-xs font-bold text-red-600">⚠️ مجموع فیصدی‌ها {fmtShare(shareSum)} است — باید ۱۰۰٪ شود.</p>
      )}
      {!accessFlags.readOnly && <>
        <button onClick={() => { setShowAdd(true); setPartnerDate(undefined); setError(''); setCashNow(false); setName(''); setShare(''); setCapitalStr('') }} className="mb-3 min-h-11 w-full rounded-xl border border-dashed border-teal-600 py-2 text-sm font-bold text-teal-700">
          ＋ شریک جدید (در میان سال)
        </button>
        <section aria-label="تصفیهٔ سالانه" className="mt-2 border-t border-[var(--border-subtle)] pt-3">
          <h3 className="font-bold">تصفیهٔ سالانه</h3>
          <p className="my-2 text-xs leading-5 text-[var(--text-secondary)]">
            حساب بالا از فروش و مصارف ثبت‌شده است. برای تصفیهٔ نهایی، دارایی، طلب و قرض دکان هم حساب می‌شود.
          </p>
          {ready && partners.length > 0 && <button onClick={() => setShowSettle(true)}
            className="min-h-11 w-full rounded-xl border border-[var(--action)] text-sm font-bold text-[var(--action)]">
            حساب سال شراکت و بستن سال
          </button>}
          <details className="mt-2">
            <summary className="cursor-pointer py-2 text-sm font-bold">تنظیم تاریخ شروع سال شراکت</summary>
            <label className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              تاریخ شروع سال شراکت
              <input
                type="date"
                className="rounded-lg border border-slate-300 px-2 py-1"
                value={start ? toDateInput(start) : ''}
                onChange={(e) => {
                  setDateError('')
                  setYearStart(e.target.value ? fromDateInput(e.target.value) : 0).catch((err) => setDateError(err instanceof Error ? err.message : String(err)))
                }}
              />
            </label>
            {dateError && <p role="alert" className="mt-1 text-xs font-bold text-red-600">{dateError}</p>}
          </details>
          {overCapital && (
            <details className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              <summary className="cursor-pointer font-bold">بررسی تفاوت سرمایه و دارایی</summary>
              <p>
                مجموع سرمایه‌ها با تعدیل پرداخت قبلی: <b>{fmtMoney(capSum + openingAdjustment)}</b> و دارایی خالص دکان {fmtMoney(assets)} است.
                برداشت و زیان هم می‌تواند سبب این تفاوت شود. تنها در صورت اشتباه در ثبت سرمایه، آن را اصلاح کنید.
              </p>
              <div className="mt-2">
                {partners?.map((p) => {
                  const correct = afn(assets - openingAdjustment - (capSum - (p.capital ?? 0)))
                  if (correct < 0 || correct === (p.capital ?? 0)) return null
                  return (
                    <button
                      key={p.id}
                      className="mb-1 min-h-11 w-full rounded-lg bg-[#991b1b] px-3 py-2 text-right text-sm font-bold text-white"
                      onClick={async () => {
                        if (confirm(`سرمایهٔ «${p.name}» از ${fmtMoney(p.capital ?? 0)} به ${fmtMoney(correct)} اصلاح شود؟`))
                          try {
                            await setPartnerCapital(p.id!, correct)
                          } catch (e) {
                            setError(e instanceof Error ? e.message : String(e))
                          }
                      }}
                    >
                      اصلاح سرمایهٔ «{p.name}» ← {fmtMoney(correct)}
                    </button>
                  )
                })}
              </div>
            </details>
          )}
        </section>
      </>}

      {showAdd && (
        <Modal title="شریک جدید در میان سال" onClose={() => setShowAdd(false)}>
          <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            این فورم فقط برای کسی است که <b>در میان سال</b> با پول نو شریک می‌شود. اگر تازه می‌خواهید سال مالی را شروع
            کنید، این را ببندید و به <b>«بیشتر ← تنظیمات پیشرفته ← شروع سال مالی»</b> بروید — آنجا سهم و سرمایهٔ خودتان خودکار حساب
            می‌شود.
          </p>
          <Field label="نام شریک *">
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="فیصدی سهم از مفاد *">
            <input className={inputCls} inputMode="decimal" value={share} onChange={(e) => setShare(e.target.value)} placeholder="مثلاً ۴۰" />
          </Field>
          <PartnershipDateField date={partnerDate} onDateChange={setPartnerDate} earliest={sharePeriodStart} />
          <p className="mb-3 text-xs text-slate-600">مفاد و مصارف از روز انتخاب‌شده حساب می‌شود. ورود پول نقد به تاریخ امروز ثبت می‌شود.</p>
          <Field label="سرمایهٔ آغاز شراکت *">
            <input className={inputCls} inputMode="numeric" value={capitalStr} onChange={(e) => setCapitalStr(e.target.value)} />
          </Field>
          <button className="mb-2 text-xs font-bold text-teal-700" onClick={() => setCapitalStr(String(suggested))}>
            باقی‌ماندهٔ دارایی (دارایی خالص − سرمایهٔ شرکای ثبت‌شده) = {fmtMoney(suggested)}
          </button>
          {parseNum(capitalStr) > remainingCapital + 0.5 && !cashNow && (
            <p className="mb-2 rounded-xl bg-red-50 p-2 text-xs font-bold text-red-700">
              ⚠️ این مبلغ از باقی‌ماندهٔ دارایی ({fmtMoney(remainingCapital)}) بیشتر است. اگر پول نو نمی‌آورد، مفاد سال
              به‌غلط {fmtMoney(parseNum(capitalStr) - remainingCapital)} نقص نشان می‌دهد. اگر پول نو می‌آورد، گزینهٔ زیر را
              علامت بزنید.
            </p>
          )}
          <label className="mb-2 flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4" checked={cashNow} onChange={(e) => setCashNow(e.target.checked)} />
            این سرمایه نقد است و حالا وارد صندوق شود (برای شریک نقدی)
          </label>
          <p className="mb-3 text-xs text-slate-500">اگر پول قبلاً در دارایی دکان حساب شده، گزینهٔ ورود نقد را خالی بگذارید تا پول دوباره جمع نشود.</p>
          <PrimaryBtn
            disabled={
              partnerDate === null ||
              !name.trim() ||
              parseNum(share) <= 0 || parseNum(share) >= 100 ||
              parseNum(capitalStr) <= 0 ||
              (parseNum(capitalStr) > remainingCapital + 0.5 && !cashNow)
            }
            onClick={async () => {
              try {
                if (partnerDate === null) return
                await addPartner({
                  profitShareStart: partnerDate ?? Date.now(),
                  name,
                  capital: parseNum(capitalStr),
                  share: parseNum(share),
                  bringsCash: cashNow
                })
                setCashNow(false)
                setShowAdd(false)
                setError('')
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e))
              }
            }}
          >
            ذخیره
          </PrimaryBtn>
        </Modal>
      )}

      {editingShare && !accessFlags.readOnly && (
        <PartnerShareModal partner={editingShare} openFrom={sharePeriodStart} today={today} onClose={() => setAction(null)} />
      )}

      {action?.kind === 'capital' && !accessFlags.readOnly && (
        <PartnerCapitalModal partnerId={action.id} partnerName={action.name} onClose={() => setAction(null)} />
      )}

      {action?.kind === 'withdraw' && (
        <Modal title={`برداشت/مصرف — ${action.name}`} onClose={() => setAction(null)}>
          <Field label="مبلغ *">
            <input className={inputCls} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="بابت چه؟ (جزئیات)">
            <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثلاً مصرف خانه، دوا..." />
          </Field>
          <p className="mb-2 text-xs text-slate-400">از صندوق کم می‌شود، در مصارف تجارت نمی‌آید و آخر سال از سهم خودش منفی می‌شود.</p>
          {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
          <PrimaryBtn
            disabled={parseNum(amount) <= 0}
            onClick={async () => {
              try {
                await addPartnerWithdrawal(action.name, parseNum(amount), note)
                setAction(null)
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e))
              }
            }}
          >
            ثبت
          </PrimaryBtn>
        </Modal>
      )}

      {historyFor && (
        <Modal title={`جزئیات — ${historyFor}`} onClose={() => setHistoryFor(null)}>
          {overview && historyAccount &&
            <PartnerProfitDetails key={historyAccount.partner.id} overview={overview} index={historyIndex} today={today} />}
          <h3 className="my-3 font-bold">تاریخچهٔ سرمایه و برداشت‌ها</h3>
          {historyRows.map((row) => (
              <div key={row.key} className="mb-1 flex items-center justify-between rounded-lg bg-slate-50 p-2 text-sm">
                <span>
                  <b>{row.label}</b>
                  {row.note && <span className="text-slate-500"> — {row.note}</span>}
                  <span className="block text-xs text-slate-400">{fmtDate(row.date)}</span>
                </span>
                <span className={`font-bold ${row.amount >= 0 ? 'text-teal-700' : 'text-amber-700'}`}>{fmtMoney(Math.abs(row.amount))}</span>
              </div>
            ))}
          {historyRows.length === 0 && <p className="text-sm text-slate-400">سندی ثبت نشده.</p>}
        </Modal>
      )}

      {showSettle && partners && (
        <SettleModal
          partners={partners}
          stockValue={stockValue}
          inTransit={inTransit}
          cash={cash}
          receivables={receivables}
          supplierCredits={supplierCredits}
          payables={payables}
          customerCredits={customerCredits}
          wSince={wSince}
          wSum={wSum}
          openingAdjustment={openingAdjustment}
          yearProfit={yearProfit}
          sharePeriodStart={sharePeriodStart}
          onClose={() => setShowSettle(false)}
        />
      )}
    </Card>
  )
}

/** حساب آخر سال: نمایش فورمول کامل، سهم هر شریک و بستن سال */
function SettleModal({
  partners,
  stockValue,
  inTransit,
  cash,
  receivables,
  supplierCredits,
  payables,
  customerCredits,
  wSince,
  wSum,
  openingAdjustment,
  yearProfit,
  sharePeriodStart,
  onClose
}: {
  partners: import('../../db').Supplier[]
  stockValue: number
  inTransit: number
  cash: number
  receivables: number
  supplierCredits: number
  payables: number
  customerCredits: number
  wSince: (n: string) => number
  wSum: number
  openingAdjustment: number
  yearProfit: number
  sharePeriodStart: number
  onClose: () => void
}) {
  const ownerUnregistered = partners.length === 1 && !!partners[0].profitShareStart
  const [choices, setChoices] = useState<Record<number, SettleChoice>>({})
  const [payCash, setPayCash] = useState(true)
  const [done, setDone] = useState(false)
  const [closing, setClosing] = useState(false)
  const [error, setError] = useState('')
  // تأیید دومرحله‌ای: برای بستن سال باید عبارت دقیق تایپ شود
  const [confirmation, setConfirmation] = useState<{ text: string; preview: string }>()

  const shares = useLiveQuery(() => partnershipProfitShares(partners, yearProfit, sharePeriodStart), [partners, yearProfit, sharePeriodStart])

  // Live queries can refresh the figures while the owner is typing.
  // Only accept confirmation for the payment plan that was reviewed.
  const preview = JSON.stringify([sharePeriodStart, yearProfit, wSum, shares, payCash, choices,
    partners.map(p => [p.id, p.name, p.capital, p.share, wSince(p.name)])])
  const confirmStr = confirmation?.preview === preview ? confirmation.text : ''
  const canClose = !!shares && !closing && confirmStr.trim() === 'بستن سال'

  async function closeYear() {
    if (!shares || !canClose) return
    setClosing(true)
    try {
      await settleYear({
        choices,
        payCash,
        yearProfit,
        withdrawnBy: wSince,
        expectedStart: sharePeriodStart,
        expectedPartners: partners,
        expectedShares: shares
      })
      setDone(true)
    } catch (e) {
      setClosing(false)
      setConfirmation(undefined)
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  if (done)
    return (
      <Modal title="📒 حساب سال شراکت" onClose={onClose}>
        <p className="py-6 text-center text-lg font-bold text-teal-700">✅ سال بسته شد و سال جدید شروع شد.</p>
        <PrimaryBtn onClick={onClose}>بستن</PrimaryBtn>
      </Modal>
    )

  return (
    <Modal title="📒 حساب سال شراکت" onClose={onClose}>
      <p className="mb-2 text-xs text-slate-500">اول «شمارش گدام» و «تصفیه صندوق» را انجام دهید تا اعداد با واقعیت برابر باشند.</p>
      <div className="mb-3 rounded-xl bg-slate-50 p-3 text-sm">
        <Row label="ارزش جنس گدام" value={fmtMoney(stockValue)} />
        {inTransit > 0 && <Row label="جنس در راه (خریده، هنوز نرسیده)" value={fmtMoney(inTransit)} />}
        <Row label="پول صندوق" value={fmtMoney(cash)} />
        <Row label="طلب از مشتریان" value={fmtMoney(receivables)} />
        {supplierCredits > 0 && <Row label="پیشکی نزد تأمین‌کنندگان و بابت قراردادها" value={fmtMoney(supplierCredits)} />}
        <Row label="قرض ما با مصارف پرداخت‌نشده" value={fmtMoney(payables)} red />
        {customerCredits > 0 && <Row label="پیش‌پرداخت مشتریان (قرض ما)" value={fmtMoney(customerCredits)} red />}
        <Row label="برداشت‌ها و مصارف خانه/شخصی در سال" value={fmtMoney(wSum)} />
        <Row label={ownerUnregistered ? 'سرمایهٔ ثبت‌شدهٔ شریک' : 'مجموع سرمایه‌ها'} value={fmtMoney(partners.reduce((s, p) => s + (p.capital ?? 0), 0))} red />
        {openingAdjustment !== 0 && <Row label="تعدیل سرمایه بابت پرداخت‌های پیش از اپ" value={fmtMoney(openingAdjustment)} red />}
        <Row label={ownerUnregistered ? 'باقی حساب پس از کسر سرمایهٔ ثبت‌شده' : 'فایده/نقص خالص سال'} value={fmtMoney(yearProfit)} bold teal={yearProfit >= 0} red={yearProfit < 0} />
      </div>
      {ownerUnregistered ? <p className="mb-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
        سرمایهٔ قبلی شما جدا ثبت نشده است. باقی حساب می‌تواند شامل آن هم باشد. پیش از بستن سال، دارایی اول دوره را بررسی کنید.
      </p> : partners.some(p => p.profitShareStart !== undefined) && (
        <p className="mb-2 text-xs text-slate-600">سهم تاریخ‌دار از مفاد و مصارف ثبت‌شدهٔ دورهٔ خودش محاسبه می‌شود. باقی‌مانده طبق نسبت سهم‌های قبلی تقسیم می‌شود.</p>
      )}
      {partners.some(p => p.shareHistory?.length) && (
        <p className="mb-2 text-xs text-slate-600">کنار نام هر شریک فیصدی فعلی آمده است. سهم هر دوره با فیصدی همان دوره حساب شده است.</p>
      )}
      {shares === undefined && <p role="status">در حال محاسبهٔ سهم‌ها…</p>}
      {shares && partners.map((p, index) => {
        const profitShare = shares[index]
        const pay = profitShare - wSince(p.name)
        return (
          <div key={p.id} className="mb-2 rounded-xl bg-slate-50 p-3 text-sm">
            <div className="flex justify-between font-bold text-slate-800">
              <span>
                {p.name} ({fmtShare(p.share ?? 0)})
              </span>
              <span className={pay >= 0 ? 'text-teal-700' : 'text-red-600'}>قابل پرداخت: {fmtMoney(pay)}</span>
            </div>
            <p className="text-xs text-slate-500">
              سهم: {fmtMoney(profitShare)} − برداشت‌ها: {fmtMoney(wSince(p.name))} · سرمایه: {fmtMoney(p.capital ?? 0)}
            </p>
            <select
              className={inputCls + ' mt-2'}
              value={choices[p.id!] ?? 'take'}
              onChange={(e) => setChoices((c) => ({ ...c, [p.id!]: e.target.value as SettleChoice }))}
            >
              <option value="take">فایده را برمی‌دارد (سرمایه می‌ماند)</option>
              <option value="reinvest">فایده دوباره سرمایه‌گذاری شود</option>
              <option value="exit">خروج کامل (سرمایه + فایده)</option>
            </select>
          </div>
        )
      })}
      <label className="mb-3 flex items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4" checked={payCash} onChange={(e) => setPayCash(e.target.checked)} />
        پرداخت‌ها از صندوق ثبت شود
      </label>
      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
      <p className="mb-2 rounded-xl bg-red-50 p-2 text-xs font-bold text-red-700">
        ⚠️ بستن سال برگشت‌ناپذیر است: سرمایه‌ها و خروج شرکا همین امروز ثبت می‌شود و سال جدید شروع می‌گردد.
      </p>
      {!closing && confirmation?.text && confirmation.preview !== preview &&
        <p role="alert" className="mb-2 text-sm text-[var(--danger)]">حساب یا روش پرداخت تغییر کرد. دوباره بررسی و تأیید کنید.</p>}
      <Field label="برای تأیید، عبارت «بستن سال» را دقیق بنویسید *">
        <input className={inputCls} value={confirmStr} onChange={(e) => setConfirmation({ text: e.target.value, preview })} placeholder="بستن سال" />
      </Field>
      <PrimaryBtn disabled={!canClose} onClick={closeYear}>
        ✓ بستن سال و شروع سال جدید
      </PrimaryBtn>
    </Modal>
  )
}

export default PartnersCard
