import { CustomerPlan } from './PersonalPlan'
import ConsumptionForm from './ConsumptionForm'
import ContactForm, { ContactHistory } from './ContactForm'
import { undoConsumption } from '../../lib/consumption'
import RentOffsetButton from '../expenses/RentOffsetButton'
import CreditReview from './CreditReview'
import CustomerStatement from './CustomerStatement'
import CollectionsReport from './CollectionsReport'
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, accessFlags, type Customer, type Payment } from '../../db'
import { addPayment, addOpeningDebt, deletePayment, deletePaymentImpact, cancelCustomerReturn, cancelReturnImpact, type CancelReturnImpact } from '../../lib/ops'
import { fmtMoney, fmtDate, parseNum } from '../../lib/format'
import { currentPromises, daysLate, promiseLabel, useShopDay } from '../../lib/paymentPromise'
import { offerUndo } from '../../lib/undo'
import { Modal, Field, inputCls, PrimaryBtn } from '../../components/ui'
import { buildCustomerLedger, pageTotals } from '../../lib/ledger'
import { SIDE_TONE, afterThis, headline, netOfCustomer, sideOf } from '../../lib/accountWords'
import CustomerModal from './CustomerModal'
import CorrectCustomerPaymentModal from './CorrectCustomerPaymentModal'
import { HistoryToggle } from '../../components/HistoryToggle'
import { PaymentTimeline } from '../../components/PaymentTimeline'
import SaleTimeline from '../sales/SaleTimeline'
import CancelLedgerSaleModal from './CancelLedgerSaleModal'
import DirectTradeDetail from '../sales/direct/DirectTradeDetail'
import CustomerGoodsReceiptEnable from './CustomerGoodsReceiptEnable'
import CustomerGoodsReceiptModal from './CustomerGoodsReceiptModal'
import CustomerGoodsReceiptDetail from './CustomerGoodsReceiptDetail'

export function CustomerDetail({ customer, onClose, startPay = false }: { customer: Customer; onClose: () => void; startPay?: boolean }) {
  const [showContact, setShowContact] = useState<Customer>()
  const [showConsumption, setShowConsumption] = useState<Customer>()
  const [showPay, setShowPay] = useState(startPay)
  const [payError, setPayError] = useState('')
  const [directUuid, setDirectUuid] = useState<string | null>(null)
  const [receiptUuid, setReceiptUuid] = useState<string | null>(null)
  const [receiptEntry, setReceiptEntry] = useState(false)
  const [receiptEnable, setReceiptEnable] = useState(false)
  const [cancelSaleId, setCancelSaleId] = useState<number | null>(null)
  const [showStatement, setShowStatement] = useState(false)
  const [showEdit, setShowEdit] = useState(false)
  const [showDebt, setShowDebt] = useState(false)
  const [amount, setAmount] = useState('')
  const [debtStr, setDebtStr] = useState('')
  const [debtNote, setDebtNote] = useState('')
  const [payPage, setPayPage] = useState('')
  const [debtPage, setDebtPage] = useState('')
  // سند اشتباهی که مالک می‌خواهد پاک کند — اول اثرش نشان داده می‌شود
  const [toDelete, setToDelete] = useState<
    { id: number; label: string; partyName: string; before: number; after: number; cash: number } | null
  >(null)
  // رسید اشتباهی که مالک می‌خواهد اصلاح کند (مبلغ/تاریخ/صفحه) — بدون پاک کردن
  const [toCorrect, setToCorrect] = useState<Payment | null>(null)
  // برگشتی که مالک می‌خواهد ابطال کند — همهٔ اثرهایش برمی‌گردد
  const [toCancel, setToCancel] = useState<{ id: number; impact: CancelReturnImpact } | null>(null)
  const [cancelReason, setCancelReason] = useState('')

  const live = useLiveQuery(() => db.customers.get(customer.id!), [customer.id])
  const role = useLiveQuery(async () => ((await db.settings.get('cachedProfile'))?.value as { role?: string } | undefined)?.role, [])
  const receiptEnabled = useLiveQuery(async () => (await db.settings.get('goodsReceiptCompatibilityAcknowledged'))?.value === true, [])
  const sales = useLiveQuery(() => db.sales.where('customerId').equals(customer.id!).filter((s) => !s.deleted || s.directTrade?.status === 'cancelled').reverse().sortBy('date'), [customer.id])
  const payments = useLiveQuery(
    () => db.payments.where('[partyType+partyId]').equals(['customer', customer.id!]).filter((p) => !p.deleted).reverse().sortBy('date'),
    [customer.id]
  )
  const consumptionAudit = useLiveQuery(() => db.payments.where('[partyType+partyId]').equals(['customer', customer.id!])
    .filter(p => !!p.deleted && !!p.consumption).toArray(), [customer.id])
  const receiptAudit = useLiveQuery(() => db.payments.where('[partyType+partyId]').equals(['customer', customer.id!]).filter(p => Boolean(p.goodsReceipt)).toArray(), [customer.id])
  const returns = useLiveQuery(
    () => db.returns.filter((r) => !r.deleted && r.kind === 'customer' && r.partyId === customer.id).toArray(),
    [customer.id]
  )

  const today = useShopDay()
  const c = sales && payments && returns
    ? currentPromises([live ?? customer], sales, payments, returns)[0] : customer
  // دفتر حساب: هر سند با قرض بعد از آن — تا معلوم شود این عدد از کجا آمد
  const ledger = buildCustomerLedger(sales ?? [], payments ?? [], returns ?? [])
  const ledgerEnd = ledger.length ? ledger[ledger.length - 1].balance : 0
  // «کدام صفحه چقدر است» — از روی همان سندها، پس جمعش همیشه با عدد بالا برابر است
  const pages = pageTotals(ledger)
  const mismatch = Math.abs(ledgerEnd - c.balance) > 0.5

  return (
    <Modal title={`حساب ${c.name}`} onClose={onClose}>
      <div className="surface party-balance mb-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            {(() => {
              const h = headline(netOfCustomer(c.balance), { pay: 'پیش‌پرداخت مشتری' })
              return <><p className="text-sm text-slate-500">{h.label}</p><p className={`party-balance-amount inventory-money ${h.tone}`}>{h.amount}</p></>
            })()}
          </div>
          {c.promiseDate && c.balance > 0 && (
            <div className={`party-promise ${daysLate(c.promiseDate, today) > 0 ? 'is-overdue' : ''}`}>
              <p className="text-[11px]">وعدهٔ پرداخت</p>
              <p className="text-sm font-bold">{promiseLabel(c.promiseDate)}</p>
            </div>
          )}
        </div>
        {c.bookPage?.trim() && (
          <p className="mt-2 text-xs font-bold text-slate-500">
            📖 دفتر {(c.type ?? 'retail') === 'retail' ? 'پرچون' : 'عمده'} — آخرین صفحه: {c.bookPage.trim()}
          </p>
        )}
      </div>

      {(c.area || c.shopkeeper) && <p className="mb-2 text-sm font-bold">{[c.shopkeeper && 'دوکاندار', c.area].filter(Boolean).join(' · ')}</p>}
      {!accessFlags.isStaff && <ContactHistory customer={c} />}
      {(c.fatherName || c.phone || c.address || c.note || c.family) && (
        <details className="surface mb-3 p-3 text-sm leading-7 [overflow-wrap:anywhere]">
          <summary className="cursor-pointer font-bold">مشخصات مشتری</summary>
          {c.fatherName && <p>نام پدر · {c.fatherName}</p>}
          {c.phone && <p>تیلفون · <bdi dir="ltr">{c.phone}</bdi></p>}
          {c.address && <p>آدرس · {c.address}</p>}
          {c.family && <p>خانواده · {c.family}</p>}
          {c.note && <p className="whitespace-pre-wrap">یادداشت · {c.note}</p>}
        </details>
      )}
      {!accessFlags.readOnly && !accessFlags.isStaff && c.balance > 0 && <div className="mb-3">
        <CustomerPlan customer={c} today={today} />
      </div>}
      <CreditReview customer={c} />
      <button className="party-action mb-3 min-h-11 w-full" onClick={() => setShowStatement(true)}>صورت‌حساب مشتری · PDF و واتساپ</button>
      {showStatement && <CustomerStatement id={c.id!} onClose={() => setShowStatement(false)} />}
      <CollectionsReport customer={c} />
      {pages.some((p) => p.page) && (
        <details className="mb-3 rounded-xl border border-slate-200 bg-white p-3">
          <summary className="cursor-pointer text-sm font-bold text-slate-700">📖 دیدن قرض هر صفحهٔ دفتر</summary>
          <div className="mt-2 border-t border-slate-100 pt-2">
            {pages.map((p) => (
              <div key={p.page ?? '—'} className="flex justify-between border-b border-slate-100 py-1 text-sm last:border-0">
                <span className={p.page ? 'text-slate-700' : 'text-amber-700'}>{p.page ? `صفحهٔ ${p.page}` : 'بی‌صفحه'}</span>
                <span className={`font-bold ${p.total > 0 ? 'text-red-600' : 'text-teal-700'}`}>{fmtMoney(p.total)}</span>
              </div>
            ))}
            <div className="mt-1 flex justify-between border-t border-slate-200 pt-1 text-sm">
              <span className="font-bold text-slate-500">مجموع</span>
              <span className="font-bold text-slate-800">{fmtMoney(pages.reduce((s, p) => s + p.total, 0))}</span>
            </div>
          </div>
        </details>
      )}

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <button className="primary-button text-sm" onClick={() => setShowPay(true)}>
          پول گرفتیم
        </button>
        <button className="party-action" onClick={() => setShowDebt(true)}>
          قرض قبلی
        </button>
        <button className="party-action" onClick={() => setShowEdit(true)}>
          ویرایش حساب
        </button>
        {!accessFlags.readOnly && role === 'owner' && <button className="party-action" disabled={c.balance <= 0} aria-describedby={c.balance <= 0 ? 'goods-receipt-disabled-reason' : undefined} onClick={() => receiptEnabled ? setReceiptEntry(true) : setReceiptEnable(true)}>کفش گرفتیم</button>}
        {!accessFlags.isStaff && !accessFlags.readOnly && c.balance > 0 && <>
          <button className="party-action" onClick={() => setShowContact(c)}>ثبت پیگیری</button>
          <button className="party-action" disabled={mismatch} onClick={() => setShowConsumption(c)}>جنس مصرفی گرفتیم</button>
        </>}
        {c.balance > 0 && c.uuid && !mismatch && <RentOffsetButton debtorUuid={c.uuid} />}
      </div>
      {!accessFlags.readOnly && role === 'owner' && c.balance <= 0 && <p id="goods-receipt-disabled-reason" className="mb-3 text-xs text-slate-500">برای گرفتن کفش بابت طلب، مشتری باید به ما بدهکار باشد (باید بگیریم).</p>}

      {showDebt && (
        <div className="mb-4 rounded-xl border border-amber-200 p-3">
          <p className="mb-2 text-xs text-slate-500">قرض فروش‌های گذشته (پیش از اپ) — در فروش، مفاد و صندوق حساب نمی‌شود.</p>
          <Field label="مبلغ قرض قبلی">
            <input className={inputCls} inputMode="numeric" value={debtStr} onChange={(e) => setDebtStr(e.target.value)} />
          </Field>
          <Field label="یادداشت (اختیاری)">
            <input className={inputCls} value={debtNote} onChange={(e) => setDebtNote(e.target.value)} placeholder="مثلاً بابت خریدهای سال گذشته" />
          </Field>
          <Field label="صفحهٔ دفتر (اختیاری)">
            <input className={inputCls} value={debtPage} onChange={(e) => setDebtPage(e.target.value)} placeholder={c.bookPage?.trim() || 'مثلاً ۱۲'} />
          </Field>
          <PrimaryBtn
            disabled={parseNum(debtStr) <= 0}
            onClick={async () => {
              await addOpeningDebt('customer', c.id!, c.name, parseNum(debtStr), debtNote, debtPage.trim() || c.bookPage?.trim())
              setDebtStr('')
              setDebtNote('')
              setDebtPage('')
              setShowDebt(false)
            }}
          >
            ثبت قرض قبلی
          </PrimaryBtn>
        </div>
      )}

      {showPay && (
        <div className="mb-4 rounded-xl border border-teal-200 p-3">
          <Field label="مبلغ دریافتی">
            <input className={inputCls} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="صفحهٔ دفتر (پول بابت کدام ورق گرفته شد)">
            <input className={inputCls} value={payPage} onChange={(e) => setPayPage(e.target.value)} placeholder={c.bookPage?.trim() || 'مثلاً ۱۲'} />
          </Field>
          <PrimaryBtn
            disabled={parseNum(amount) <= 0}
            onClick={async () => {
              setPayError('')
              try {
                const received = parseNum(amount)
                const paymentId = await addPayment({
                  date: Date.now(),
                  partyType: 'customer',
                  partyId: c.id!,
                  partyName: c.name,
                  amount: received,
                  bookPage: payPage.trim() || c.bookPage?.trim()
                })
                offerUndo(`دریافت ${fmtMoney(received)} از ${c.name} ثبت شد`, () => deletePayment(paymentId))
                setAmount('')
                setPayPage('')
                setShowPay(false)
              } catch (e) {
                setPayError(e instanceof Error ? e.message : String(e))
              }
            }}
          >
            ثبت دریافت
          </PrimaryBtn>
          {payError && <p role="alert" className="mt-2 text-sm text-red-700">{payError}</p>}
        </div>
      )}

      <div className="mb-2 flex items-baseline justify-between border-t border-slate-100 pt-3">
        <p className="font-bold text-slate-800">دفتر حساب</p>
        <span className="text-xs text-slate-400">تازه‌ترین سند اول</span>
      </div>
      {mismatch && (
        <p className="mb-2 rounded-xl bg-amber-50 p-2 text-xs font-bold text-amber-800">
          ⚠️ جمع دفتر ({fmtMoney(ledgerEnd)}) با عدد بالا برابر نیست — با «تصفیه» یا پشتیبان‌گیری بررسی کنید.
        </p>
      )}
      {[...ledger].reverse().map((r) => (
        <div key={r.key} className="mb-2 rounded-xl border border-slate-100 bg-white p-3 text-sm shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              {/* بوت اول می‌آید — «از بابت چه قرضدار است» */}
              {r.items ? (
                <>
                  <p className="font-bold text-slate-800">{r.items}</p>
                  <p className="text-xs text-slate-500">
                    {r.label}
                    {r.note ? ` · ${r.note}` : ''}
                  </p>
                </>
              ) : (
                <>
                  <p className="font-bold text-slate-800">{r.label}</p>
                  {r.note && <p className="truncate text-xs text-slate-500">{r.note}</p>}
                </>
              )}
              <p className="text-xs text-slate-400">
                {fmtDate(r.date)}
                {r.page && <span className="mr-2 font-bold text-slate-500">📖 صفحهٔ {r.page}</span>}
              </p>
            </div>
            <div className="shrink-0 text-left">
              <p className="font-bold text-slate-800">{fmtMoney(Math.abs(r.delta))}</p>
              <p className={`text-xs font-bold ${SIDE_TONE[sideOf(netOfCustomer(r.balance))]}`}>{afterThis(netOfCustomer(r.balance))}</p>
              {r.source?.table === 'sales' && sales?.find(s => s.id === r.source?.id)?.directTrade && <button className="mt-2 rounded-lg bg-teal-50 p-2 text-xs font-bold text-teal-800" onClick={() => setDirectUuid(sales.find(s => s.id === r.source?.id)!.directTrade!.uuid)}>جزئیات فروش مستقیم</button>}
              {r.source?.table === 'sales' && sales?.find(s => s.id === r.source?.id)?.goodsReceiptChild && <button className="mt-2 rounded-lg bg-teal-50 p-2 text-xs font-bold text-teal-800" onClick={() => setReceiptUuid(sales.find(s => s.id === r.source?.id)!.goodsReceiptChild!.receiptUuid)}>جزئیات فروش دریافت جنس</button>}
              {r.source?.table === 'sales' && !sales?.find(s => s.id === r.source?.id)?.directTrade && !sales?.find(s => s.id === r.source?.id)?.goodsReceiptChild && !accessFlags.readOnly && <button
                className="mt-2 rounded-lg bg-red-50 px-2 py-2 text-xs font-bold text-red-700"
                onClick={() => setCancelSaleId(r.source!.id)}
              >ابطال همین فروش</button>}
              {/* فقط سندهای دستی (دریافت پول و قرض قبلی) — فروش و مرجوعی از راه خودشان پاک می‌شوند */}
              {r.source?.table === 'payments' && (
                (() => {
                  const p = (payments ?? []).find((x) => x.id === r.source!.id)
                  if (p?.consumption) return !accessFlags.isStaff && !accessFlags.readOnly &&
                    <button className="mt-2 min-h-11 text-xs font-bold text-red-700" onClick={async () => {
                      if (!confirm('مصرف ' + p.consumption!.item + ' برگشت شود و ' + fmtMoney(p.amount) + ' دوباره به قرض مشتری اضافه شود؟')) return
                      try { await undoConsumption(p) } catch (e) { alert(e instanceof Error ? e.message : String(e)) }
                    }}>برگشت جنس مصرفی</button>
                  if (p?.rentOffset) return <p className="mt-1 text-xs text-slate-500">برگشت انتقال از دفتر کرایه</p>
                  if (p?.directPayment) return <button className="mt-2 rounded-lg bg-teal-50 p-2 text-xs font-bold text-teal-800" onClick={() => setDirectUuid(p.directPayment!.tradeUuid)}>جزئیات فروش مستقیم</button>
                  if (p?.goodsReceipt) return <button className="mt-2 rounded-lg bg-teal-50 p-2 text-xs font-bold text-teal-800" onClick={() => setReceiptUuid(p.goodsReceipt!.receiptUuid)}>جزئیات دریافت جنس</button>
                  if (p?.shipping) return <p className="mt-1 text-xs text-slate-500">مدیریت کرایه از جزئیات فروش</p>
                  const correctable = !!p && p.amount > 0 && !p.groupUuid && !p.lenderAction && !accessFlags.readOnly
                  return (
                    <>
                      {correctable && (
                        <button
                          className="mr-1 mt-1 rounded-lg bg-teal-50 px-2 py-1 text-xs font-bold text-teal-700"
                          onClick={() => setToCorrect(p!)}
                        >
                          اصلاح سند
                        </button>
                      )}
                      <button
                        className="mt-1 rounded-lg bg-red-50 px-2 py-1 text-xs font-bold text-red-700"
                        onClick={async () => {
                          const im = await deletePaymentImpact(r.source!.id)
                          if (im) setToDelete({ id: r.source!.id, ...im })
                        }}
                      >
                        اشتباه بود — پاک کن
                      </button>
                     </>
                   )
                 })()
               )}
              {r.source?.table === 'returns' && !accessFlags.readOnly && (
                <button
                  className="mt-1 rounded-lg bg-amber-50 px-2 py-1 text-xs font-bold text-amber-700"
                  onClick={async () => {
                    const im = await cancelReturnImpact(r.source!.id)
                    if (im) {
                      setCancelReason('')
                      setToCancel({ id: r.source!.id, impact: im })
                    }
                  }}
                >
                  ابطال برگشت
                </button>
              )}
            </div>
          </div>
          {(() => {
            // «تاریخچه»: کی ثبت شد، چه کسی، و هر اصلاح با دلیلش — فقط برای سندهای عادی
            if (r.source?.table === 'payments') {
              const p = (payments ?? []).find((x) => x.id === r.source!.id)
              if (!p || p.consumption || p.rentOffset || p.directPayment || p.goodsReceipt || p.shipping) return null
              return <HistoryToggle label={r.label}>{() => <PaymentTimeline payment={p} created={p.amount < 0 ? 'قرض قبلی نوشته شد' : 'پول دریافت شد'} />}</HistoryToggle>
            }
            if (r.source?.table === 'sales') {
              const s = sales?.find((x) => x.id === r.source!.id)
              if (!s || s.directTrade || s.goodsReceiptChild) return null
              return <HistoryToggle label={r.label}>{() => <SaleTimeline sale={s} />}</HistoryToggle>
            }
            return null
          })()}
        </div>
      ))}
      {ledger.length === 0 && <p className="text-sm text-slate-400">هنوز سندی نیست.</p>}
      {!!consumptionAudit?.length && <details className="my-3 text-sm"><summary>جنس مصرفی برگشت‌شده</summary>
        {consumptionAudit.map(p => <p key={p.id}>{p.note} · {fmtMoney(p.amount)} · {fmtDate(p.cancelledAt ?? p.date)}</p>)}
      </details>}
      {receiptAudit?.some(p => p.deleted) && <details className="mb-3 rounded-xl border border-slate-200 p-3 text-sm"><summary className="cursor-pointer font-bold">رد حساب دریافت‌های اصلاح یا باطل‌شده</summary>{receiptAudit.filter(p => p.deleted).map(p => <button key={p.uuid} className="mt-2 block text-right font-bold text-teal-700" onClick={() => setReceiptUuid(p.goodsReceipt!.receiptUuid)}>{fmtDate(p.date)} · {fmtMoney(p.amount)} · جزئیات سند باطل‌شده</button>)}</details>}

      {toDelete && (
        <Modal title="پاک کردن سند اشتباهی" onClose={() => setToDelete(null)}>
          <p className="mb-3 text-sm text-slate-700">
            «{toDelete.label}» در حساب {toDelete.partyName} پاک می‌شود. اثرش این است:
          </p>
          <div className="mb-3 rounded-xl bg-slate-50 p-3 text-sm">
            <p className="flex justify-between">
              <span className="text-slate-500">قرض حالا</span>
              <span className="font-bold">{fmtMoney(toDelete.before)}</span>
            </p>
            <p className="flex justify-between">
              <span className="text-slate-500">قرض بعد از پاک کردن</span>
              <span className="font-bold text-teal-700">{fmtMoney(toDelete.after)}</span>
            </p>
            {toDelete.cash !== 0 && (
              <p className="mt-1 flex justify-between border-t border-slate-200 pt-1">
                <span className="text-slate-500">صندوق</span>
                <span className="font-bold">
                  {toDelete.cash > 0 ? '+' : '−'}
                  {fmtMoney(Math.abs(toDelete.cash))}
                </span>
              </p>
            )}
          </div>
          <p className="mb-3 text-xs text-slate-500">
            سند پاک می‌شود ولی نشانش در پشتیبان می‌ماند — هیچ عددی بی‌سند تغییر نمی‌کند.
          </p>
          <PrimaryBtn
            onClick={async () => {
              await deletePayment(toDelete.id)
              setToDelete(null)
            }}
          >
            بلی، پاک کن
          </PrimaryBtn>
        </Modal>
      )}

      {toCorrect && <CorrectCustomerPaymentModal payment={toCorrect} onClose={() => setToCorrect(null)} />}
      {directUuid && <DirectTradeDetail tradeUuid={directUuid} onClose={() => setDirectUuid(null)} />}
      {receiptEnable && <CustomerGoodsReceiptEnable onClose={() => setReceiptEnable(false)} onEnabled={() => { setReceiptEnable(false); setReceiptEntry(true) }} />}
      {receiptEntry && <CustomerGoodsReceiptModal customer={c} onClose={() => setReceiptEntry(false)} onSaved={uuid => { setReceiptEntry(false); setReceiptUuid(uuid) }} />}
      {receiptUuid && <CustomerGoodsReceiptDetail receiptUuid={receiptUuid} onClose={() => setReceiptUuid(null)} />}
      {cancelSaleId !== null && <CancelLedgerSaleModal saleId={cancelSaleId} customerId={c.id!} onClose={() => setCancelSaleId(null)} />}

      {toCancel && (
        <Modal title="ابطال برگشت" onClose={() => setToCancel(null)}>
          <p className="mb-3 text-sm text-slate-700">
            برگشتِ «{toCancel.impact.partyName}» به مقدار {fmtMoney(toCancel.impact.amount)} ابطال می‌شود — یعنی انگار چنین برگشتی ثبت نشده بود:
          </p>
          <div className="mb-3 rounded-xl bg-slate-50 p-3 text-sm">
            {toCancel.impact.stockOut.map((s) => (
              <p key={s.variantId} className={`flex justify-between ${s.have < s.qty ? 'font-bold text-red-600' : ''}`}>
                <span>از گدام کم شود: {s.label}</span>
                <span>−{fmtMoney(s.qty)} جوړه (فعلی {fmtMoney(s.have)})</span>
              </p>
            ))}
            {toCancel.impact.cashDelta > 0 && (
              <p className="mt-1 flex justify-between border-t border-slate-200 pt-1">
                <span className="text-slate-500">صندوق (پول مرجوعی برمی‌گردد)</span>
                <span className="font-bold text-teal-700">+{fmtMoney(toCancel.impact.cashDelta)}</span>
              </p>
            )}
            {toCancel.impact.debtDelta > 0 && (
              <p className="mt-1 flex justify-between border-t border-slate-200 pt-1">
                <span className="text-slate-500">قرض مشتری برمی‌گردد</span>
                <span className="font-bold text-red-600">+{fmtMoney(toCancel.impact.debtDelta)}</span>
              </p>
            )}
            {toCancel.impact.stockOut.some((s) => s.have < s.qty) && (
              <p className="mt-2 font-bold text-red-600">⚠️ این جنس دوباره فروخته شده و موجودی نمی‌رسد — ابطال ممکن نیست.</p>
            )}
          </div>
          <Field label="دلیل ابطال *">
            <input className={inputCls} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="مثلاً مقدار یا تسویه اشتباه ثبت شده بود" />
          </Field>
          <p className="mb-3 mt-2 text-xs text-slate-500">سند پاک نمی‌شود؛ با دلیلش به‌عنوان رد حساب می‌ماند.</p>
          <PrimaryBtn
            disabled={!cancelReason.trim() || toCancel.impact.stockOut.some((s) => s.have < s.qty)}
            onClick={async () => {
              await cancelCustomerReturn(toCancel.id, cancelReason)
              setToCancel(null)
            }}
          >
            بلی، ابطال کن
          </PrimaryBtn>
        </Modal>
      )}

      {showContact && <ContactForm customer={showContact} onClose={() => setShowContact(undefined)} />}
      {showConsumption && <ConsumptionForm customer={showConsumption} onClose={() => setShowConsumption(undefined)} />}
      {showEdit && <CustomerModal customer={c} onClose={() => setShowEdit(false)} />}
    </Modal>
  )
}

export default CustomerDetail
