import { PaymentButton, RentBreakdown, type RentHistory } from './RentPayments'
import RentOffsetButton from './RentOffsetButton'
import { isRent, undoRentOffset } from '../../lib/rentOffset'
import { accrued, balanceToday, payableLimit, voidContract } from '../../lib/fixedExpenses'
import { transferableExpenses, transferExpense, undoExpenseTransfer, type TransferSource } from '../../lib/contractTransfers'
import { ContractDateField, useContractDate } from './ContractDateField'
import { afn } from '../../lib/financialPosting'
import { useAccountingDay } from '../../lib/useAccountingDay'
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { accessFlags, db, type Supplier } from '../../db'
import {
  deletePayment,
  recordPriorContractPayment,
  payExpenseCreditorCash,
  payExpenseCreditorGoods,
  type ExpenseSettlementExcessMode,
  type LenderGoodsLine
} from '../../lib/ops'
import { fmtDate, fmtDateShort, fmtMoney, fmtNum, parseNum } from '../../lib/format'
import { SIDE_LABEL, SIDE_TONE, afterThis, changeWord, headline, netOfCreditor, sideOf, withAfter } from '../../lib/accountWords'
import VariantSearchPicker from '../../components/VariantSearchPicker'
import { Field, inputCls, Modal } from '../../components/ui'

export default function ExpenseCreditors() {
  const [detail, setDetail] = useState<Supplier | null>(null)
  const creditors = useLiveQuery(
    () => db.suppliers.filter((x) => !x.deleted && x.kind === 'expenseCreditor' && !x.fixedContract).toArray(),
    []
  )
  const total = creditors?.reduce((sum, creditor) => sum + Math.max(0, creditor.balance), 0) ?? 0
  if (!creditors?.length) return null

  return (
    <>
      <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
        <div className="mb-2 flex items-center justify-between">
          <div>
            <p className="font-bold text-amber-900">طلبکاران مصارف — باید بدهیم</p>
            <p className="text-xs text-amber-700">پرداخت بعدی با پول یا کفش</p>
          </div>
          <p className="font-bold text-red-600">{fmtMoney(total)}</p>
        </div>
        {creditors.map((creditor) => (
          <button
            key={creditor.id}
            className="mb-1 flex w-full items-center justify-between rounded-lg bg-white p-2 text-right last:mb-0"
            onClick={() => setDetail(creditor)}
          >
            <span className="font-bold text-slate-700">{creditor.name}</span>
            <span className={'font-bold ' + SIDE_TONE[sideOf(netOfCreditor(creditor.balance))]}>
              {SIDE_LABEL[sideOf(netOfCreditor(creditor.balance))]}{creditor.balance !== 0 ? ': ' + fmtMoney(Math.abs(creditor.balance)) : ''}
            </span>
          </button>
        ))}
      </div>
      {detail && <CreditorDetail creditor={detail} onClose={() => setDetail(null)} />}
    </>
  )
}
export function CreditorDetail({ creditor, onClose }: { creditor: Supplier; onClose: () => void }) {
  const [mode, setMode] = useState<'none' | 'cash' | 'goods' | 'prior' | 'transfer'>('none')
  const [amount, setAmount] = useState('')
  const [variantId, setVariantId] = useState<number | ''>('')
  const [qty, setQty] = useState('1')
  const [price, setPrice] = useState('')
  const [lines, setLines] = useState<LenderGoodsLine[]>([])
  const [excessMode, setExcessMode] = useState<ExpenseSettlementExcessMode>('cash')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  // A settlement changes the balance and one or more source rows together.
  // Keep them in one read snapshot so a payment cannot appear in just the total.
  const ledger = useLiveQuery(() => db.transaction('r', db.suppliers, db.payments, db.expenses, async () => {
    const id = creditor.id!
    const [live, paymentRows, expenseRows] = await Promise.all([
      db.suppliers.get(id),
      db.payments.filter(p => !p.deleted && (
        (p.partyType === 'supplier' && p.partyId === id && !!p.expenseCreditorSettlement) ||
        (p.contractSupplierId === id && !!p.rentOffset)
      )).reverse().sortBy('date'),
      db.expenses.filter(e => !e.deleted && (
        (e.creditorId === id && (e.creditAmount ?? 0) > 0) ||
        (e.contractSupplierId === id && !!e.contractTransfer)
      )).reverse().sortBy('date')
    ])
    return {
      live,
      payments: paymentRows.filter(p => !p.rentOffset),
      offsets: paymentRows.filter(p => !!p.rentOffset),
      expenses: expenseRows.filter(e => e.creditorId === id && (e.creditAmount ?? 0) > 0),
      transfers: expenseRows.filter(e => e.contractSupplierId === id && !!e.contractTransfer)
    }
  }), [creditor.id])
  const { live, payments, offsets, expenses, transfers } = ledger ?? {}
  const deliveries = useLiveQuery(async () => {
    if (!creditor.fixedContract) return new Map<string, string>()
    const groups = new Set(transfers?.map(e => e.contractTransfer?.groupUuid))
    const sales = await db.sales.filter(s => !s.deleted && !!s.groupUuid &&
      (s.expenseCreditorId === creditor.id || groups.has(s.groupUuid))).toArray()
    return new Map(sales.map(s => [s.groupUuid!, s.lines.map(l =>
      `${l.productName} ${l.size} ${l.color} · ${fmtNum(l.qty)} جوره × ${fmtMoney(l.unitPrice)}`).join('، ')]))
  }, [creditor.id, transfers])
  const options = useLiveQuery(async () => {
    const [products, variants] = await Promise.all([
      db.products.filter((p) => !p.deleted).toArray(),
      db.variants.filter((v) => !v.deleted && v.stockQty > 0).toArray()
    ])
    const names = new Map(products.map((p) => [p.id!, p.name]))
    return variants.map((v) => ({
      variantId: v.id!,
      productName: names.get(v.productId) ?? 'جنس',
      size: v.size,
      color: v.color,
      qty: 1,
      unitPrice: 0,
      stockQty: v.stockQty
    }))
  }, [])

  const current = live ?? creditor
  const today = useAccountingDay()
  const contract = current.fixedContract
  const rent = contract && isRent(current) ? { contract, payments, transfers, offsets } : undefined
  const debt = payableLimit(current)
  const due = balanceToday(current, today)
  const contractPaid = contract ? Math.max(0, Math.min(contract.total, -current.balance)) : 0
  const priorPaid = (payments ?? []).reduce((sum, p) => sum + (p.expenseCreditorSettlement === 'opening' ? p.amount : 0), 0)
  const goodsTotal = lines.reduce((sum, line) => sum + line.qty * line.unitPrice, 0)
  const excess = Math.max(0, goodsTotal - debt)

  const reset = () => {
    setAmount('')
    setVariantId('')
    setQty('1')
    setPrice('')
    setLines([])
    setNote('')
    setError('')
  }

  return (
    <Modal title={contract ? contract.place + ' · ' + contract.payee : 'طلبکار مصارف — ' + current.name} onClose={onClose}>
      {error && <p className="mb-3 rounded-lg bg-red-50 p-2 text-sm font-bold text-red-600">{error}</p>}
      {contract && (
        <div className="mb-2 space-y-1 rounded-xl bg-teal-50 p-3 text-sm text-teal-950">
          <p className="font-bold">{contract.category} · {fmtDateShort(contract.start)} تا {fmtDateShort(contract.end)}</p>
          <p>کل قرارداد: {fmtMoney(contract.total)}</p>
          <p>مصرف تا امروز: {fmtMoney(accrued(contract, today))}</p>
          {rent ? <RentBreakdown rent={rent} paid={contractPaid} /> : <p>پرداخت بابت قرارداد: {fmtMoney(contractPaid)}</p>}
          {priorPaid > 0 && <p>از این جمله پیش از اپ: {fmtMoney(priorPaid)}</p>}
          <p className="font-bold">باقی کل قرارداد: {fmtMoney(debt)}</p>
          {contract.total + current.balance < 0 && <p>طلب مازاد از شخص: {fmtMoney(-current.balance - contract.total)}</p>}
          <p className="font-bold">{due > 0 ? 'بدهی تا امروز' : 'پیش‌پرداخت مصرف‌نشده'}: {fmtMoney(Math.abs(accrued(contract, today) - contractPaid))}</p>
          {debt > 0 && <p>پرداخت بیشتر از بدهی امروز، پیش‌پرداخت روزهای آینده است.</p>}
        </div>
      )}
      {!contract && <div className="mb-3 rounded-xl bg-slate-50 p-3 text-center">
        {(() => {
          const h = headline(netOfCreditor(current.balance))
          return <><p className="text-xs text-slate-500">{h.label}</p><p className={'text-2xl font-bold ' + h.tone}>{h.amount}</p></>
        })()}
      </div>}

      {debt > 0 && !accessFlags.readOnly && (
        <div className="mb-3 grid grid-cols-2 gap-2">
          <button className="rounded-xl bg-[var(--action)] py-2 font-bold text-white" onClick={() => { setMode(mode === 'cash' ? 'none' : 'cash'); reset() }}>
            پول دادیم
          </button>
          <button className="rounded-xl bg-amber-600 py-2 font-bold text-white" onClick={() => { setMode(mode === 'goods' ? 'none' : 'goods'); reset() }}>
            کفش دادیم
          </button>
          {isRent(current) && current.uuid && <RentOffsetButton contractUuid={current.uuid} />}
          {contract && <button className="col-span-2 rounded-xl bg-teal-800 py-2 font-bold text-white"
            onClick={() => { setMode(mode === 'transfer' ? 'none' : 'transfer'); reset() }}>
            انتقال از مصارف قبلی
          </button>}
          {contract && <button className="col-span-2 rounded-xl border border-teal-700 py-2 font-bold text-teal-800"
            onClick={() => { setMode(mode === 'prior' ? 'none' : 'prior'); reset() }}>
            پرداخت قبلی (پیش از اپ)
          </button>}
        </div>
      )}

      {mode === 'transfer' && contract && !accessFlags.readOnly && debt > 0 && (
        <TransferForm account={current} remaining={debt} onSaved={() => setMode('none')} />
      )}

      {mode === 'prior' && contract && !accessFlags.readOnly && debt > 0 && (
        <PriorPaymentForm rent={rent} creditorId={current.id!} remaining={debt} onSaved={() => setMode('none')} />
      )}

      {mode === 'cash' && (
        <div className="mb-3 rounded-xl border border-teal-200 bg-teal-50 p-3">
          {contract && <p className="mb-2 text-sm">این پرداخت از صندوق کم می‌شود. اگر قبلاً در مصارف ثبت کرده‌اید، «انتقال از مصارف قبلی» را بزنید.{isRent(current) && ' اگر به قرض نوشته‌اید، «انتقال از قرض‌ها» را بزنید.'}</p>}
          <Field label="مبلغ پرداخت *">
            <input className={inputCls} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="یادداشت">
            <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <PaymentButton rent={rent} amount={afn(parseNum(amount))} method="cash" day={today}
            disabled={parseNum(amount) <= 0}
            onClick={async () => {
              try {
                await payExpenseCreditorCash(current.id!, parseNum(amount), Date.now(), note)
                setMode('none')
                reset()
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e))
              }
            }}
          >
            ثبت پرداخت نقدی
          </PaymentButton>
        </div>
      )}

      {mode === 'goods' && (
        <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <p className="mb-2 text-xs text-amber-800">قیمت توافقی از {contract ? 'باقی کل قرارداد' : 'قرض'} کم می‌شود. فایده یا زیان کفش در راپور امروز حساب می‌شود.</p>
          {contract && <p className="mb-2 text-sm">کفش از گدام کم می‌شود. اگر قبلاً در مصارف ثبت کرده‌اید، «انتقال از مصارف قبلی» را بزنید.{isRent(current) && ' اگر به قرض نوشته‌اید، «انتقال از قرض‌ها» را بزنید.'}</p>}
          <Field label="کفش موجود در گدام *">
            <VariantSearchPicker
              options={options}
              value={variantId}
              showStock
              onChange={(id) => { setVariantId(id); setQty('1'); setPrice('') }}
            />
          </Field>
          {variantId && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Field label="تعداد *">
                  <input className={inputCls} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />
                </Field>
                <Field label="قیمت توافقی فی‌جوړه *">
                  <input className={inputCls} inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} />
                </Field>
              </div>
              <button
                className="mb-3 w-full rounded-xl border border-amber-500 bg-white py-2 text-sm font-bold text-amber-800"
                onClick={() => {
                  const selected = options?.find((option) => option.variantId === variantId)
                  const count = parseNum(qty)
                  const agreed = parseNum(price)
                  if (!selected || !Number.isInteger(count) || count <= 0 || count > selected.stockQty || agreed <= 0) {
                    setError('کفش، تعداد موجود و قیمت توافقی را درست وارد کنید')
                    return
                  }
                  setLines((old) => [...old, {
                    variantId: selected.variantId,
                    productName: selected.productName,
                    size: selected.size,
                    color: selected.color,
                    qty: count,
                    unitPrice: agreed
                  }])
                  setVariantId('')
                  setQty('1')
                  setPrice('')
                  setError('')
                }}
              >
                ＋ افزودن کفش
              </button>
            </>
          )}
          {lines.map((line, index) => (
            <div key={String(line.variantId) + '-' + index} className="mb-1 flex items-center justify-between rounded-lg bg-white p-2 text-xs">
              <span>{line.productName} {line.size} {line.color} ×{fmtNum(line.qty)} — {fmtMoney(line.qty * line.unitPrice)}</span>
              <button className="font-bold text-red-600" onClick={() => setLines((old) => old.filter((_, i) => i !== index))}>حذف</button>
            </div>
          ))}
          {lines.length > 0 && <p className="my-2 font-bold text-slate-700">مجموع توافقی: {fmtMoney(goodsTotal)}</p>}
          {excess > 0 && (
            <Field label={'مازاد ' + fmtMoney(excess) + ' چگونه حساب شود؟'}>
              <div className="grid grid-cols-2 gap-2">
                <button className={'rounded-xl py-2 text-sm font-bold ' + (excessMode === 'cash' ? 'bg-[var(--action)] text-white' : 'bg-white text-slate-600')} onClick={() => setExcessMode('cash')}>
                  نقداً دریافت شد
                </button>
                <button className={'rounded-xl py-2 text-sm font-bold ' + (excessMode === 'credit' ? 'bg-[var(--action)] text-white' : 'bg-white text-slate-600')} onClick={() => setExcessMode('credit')}>
                  قرض او به دکان
                </button>
              </div>
            </Field>
          )}
          <Field label="یادداشت">
            <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <PaymentButton rent={rent} method="goods" day={today}
            amount={lines.reduce((sum, line) => sum + line.qty * afn(line.unitPrice), 0)}
            selection={[lines, excessMode]}
            disabled={lines.length === 0}
            onClick={async () => {
              try {
                await payExpenseCreditorGoods(current.id!, lines, Date.now(), note, excessMode)
                setMode('none')
                reset()
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e))
              }
            }}
          >
            ثبت پرداخت با کفش
          </PaymentButton>
        </div>
      )}

      <p className="mb-2 font-bold text-slate-700">{contract ? 'پرداخت‌های قرارداد' : 'دفتر حساب مصرف'}</p>
      {contract && !accessFlags.readOnly && payments?.length === 0 && transfers?.length === 0 && offsets?.length === 0 && <button className="min-h-11 text-sm font-bold text-red-700"
        onClick={async () => {
          if (!confirm('قرارداد اشتباه بوده و تمام مصارف روزانهٔ آن برگشت شود؟')) return
          try { await voidContract(current.id!); onClose() }
          catch (e) { setError(e instanceof Error ? e.message : String(e)) }
        }}>ابطال قرارداد اشتباه</button>}
      {withAfter([...(expenses ?? []).map((e) => ({ date: e.date, label: e.categoryName, change: -(e.creditAmount ?? 0), kind: 'expense' as const, id: e.id!, note: e.note })),
        ...(offsets ?? []).map(p => ({
          date: p.date, kind: 'offset' as const, id: p.id!, payment: p, change: Math.abs(p.amount),
          label: 'انتقال از قرض ' + p.partyName, note: p.note
        })),
        ...(transfers ?? []).map(e => ({
          date: e.date, kind: 'transfer' as const, id: e.id!, expense: e, change: e.amount,
          label: e.contractTransfer?.method === 'goods' ? 'انتقال از مصارف — کفش' : 'انتقال از مصارف — پول نقد',
          note: [e.categoryName, e.creditorName, e.note, deliveries?.get(e.contractTransfer?.groupUuid ?? '')].filter(Boolean).join(' · ')
        })),
        ...(payments ?? []).map((p) => ({
          date: p.date,
          label: p.expenseCreditorSettlement === 'opening' ? (p.openingGoods ? 'کفش دادیم — پیش از اپ' : 'پرداخت قبلی — پیش از اپ')
            : p.expenseCreditorSettlement === 'goods' ? 'پرداخت با کفش' : 'پرداخت نقدی',
          dateLabel: p.expenseCreditorSettlement === 'opening'
            ? p.openingDateUnknown ? 'تاریخ پرداخت نامعلوم' : fmtDateShort(p.date)
            : fmtDate(p.date),
          change: p.amount, kind: 'payment' as const, id: p.id!,
          note: [p.note, p.groupUuid && deliveries?.get(p.groupUuid)].filter(Boolean).join(' · ')
        }))], netOfCreditor(current.balance))
        .reverse()
        .map((row) => (
          <div key={row.kind + '-' + row.id} className="mb-2 rounded-lg bg-slate-50 p-2 text-sm">
            <div className="flex justify-between">
              <div>
                <p className="font-bold text-slate-700">{row.label}</p>
                <p className="text-xs text-slate-500">{row.kind === 'payment' ? row.dateLabel : fmtDate(row.date)}</p>
                {row.note && <p className="text-xs text-slate-500">{row.note}</p>}
              </div>
              <div className="shrink-0 text-left">
                <p className="font-bold text-slate-800">{fmtMoney(Math.abs(row.change))}</p>
                {!contract && (row.after !== undefined
                  ? <p className={'text-xs font-bold ' + SIDE_TONE[sideOf(row.after)]}>{afterThis(row.after)}</p>
                  : <p className="text-xs text-slate-500">{changeWord(row.change)}</p>)}
              </div>
            </div>
            {row.kind === 'offset' && !accessFlags.readOnly && !accessFlags.isStaff && (
              <button className="mt-1 min-h-11 w-full border-t text-sm font-bold text-red-700"
                onClick={async () => {
                  if (!confirm(fmtMoney(row.change) + ' به قرض ' + row.payment.partyName + ' و باقی کرایه برگردد؟')) return
                  try { await undoRentOffset(current, row.payment) }
                  catch (err) { setError(err instanceof Error ? err.message : String(err)) }
                }}>برگشت انتقال به قرض</button>
            )}
            {row.kind === 'transfer' && !accessFlags.readOnly && (
              <button className="mt-1 min-h-11 w-full border-t text-sm font-bold text-red-700"
                onClick={async () => {
                  if (!confirm('مبلغ ' + fmtMoney(row.change) + ' به مصارف عادی برگردد؟ صندوق و گدام تغییر نمی‌کند.')) return
                  try { await undoExpenseTransfer(current, row.expense) }
                  catch (err) { setError(err instanceof Error ? err.message : String(err)) }
                }}>برگشت انتقال</button>
            )}
            {row.kind === 'payment' && !accessFlags.readOnly && (
              <button
                className="mt-1 w-full border-t border-red-100 pt-1 text-xs font-bold text-red-600"
                onClick={async () => {
                  if (!confirm('این پرداخت اشتباه بود و حذف شود؟')) return
                  try {
                    await deletePayment(row.id)
                  } catch (e) {
                    setError(e instanceof Error ? e.message : String(e))
                  }
                }}
              >
                اشتباه بود — حذف پرداخت
              </button>
            )}
          </div>
        ))}
    </Modal>
  )
}

function PriorPaymentForm({ rent, creditorId, remaining, onSaved }: {
  rent?: RentHistory
  creditorId: number
  remaining: number
  onSaved: () => void
}) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [goods, setGoods] = useState(false)
  const [unknown, setUnknown] = useState(false)
  const [error, setError] = useState('')
  const field = useContractDate('unset')
  const today = useAccountingDay()
  const value = parseNum(amount)
  const paidOn = unknown ? null : field.date
  const valid = Number.isSafeInteger(value) && value > 0 && value <= remaining &&
    (paidOn === null || (paidOn !== undefined && paidOn <= today))

  async function save() {
    if (!valid || paidOn === undefined) return
    try {
      await recordPriorContractPayment(creditorId, value, paidOn, note, goods ? 'goods' : 'cash')
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return <div className="mb-3 rounded-xl border border-teal-200 bg-teal-50 p-3">
    <p className="mb-3 text-sm text-teal-950">فقط برای پول یا کفشی که پیش از استفاده از اپ داده‌اید و در اپ ثبت نشده است. اگر سند مصرف دارید، «انتقال از مصارف قبلی» را بزنید.</p>
    <Field label="پیش از اپ چه دادید؟">
      <select className={inputCls} value={goods ? 'goods' : 'cash'} onChange={e => {
        setGoods(e.target.value === 'goods')
        setAmount('')
        setError('')
      }}>
        <option value="cash">پول نقد</option>
        <option value="goods">کفش</option>
      </select>
    </Field>
    {goods && <p className="mb-2 text-sm">کفش از گدام فعلی کم نمی‌شود و فروش تازه ثبت نمی‌شود.</p>}
    <Field label={goods ? 'مجموع قیمت توافقی کفش‌ها (افغانی) *' : 'مبلغ پرداخت قبلی (افغانی) *'}>
      <input className={inputCls} inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value)} />
    </Field>
    {!unknown && <ContractDateField label="پرداخت قبلی" field={field} />}
    <label className="mb-3 flex min-h-11 items-center gap-2 text-sm">
      <input type="checkbox" checked={unknown} onChange={e => setUnknown(e.target.checked)} />
      تاریخ دقیق پرداخت را به یاد ندارم
    </label>
    <Field label={goods ? 'نام و تعداد جوره یا شمارهٔ رسید' : 'یادداشت یا شمارهٔ رسید'}>
      <input className={inputCls} value={note} onChange={e => setNote(e.target.value)} />
    </Field>
    {value > remaining && <p role="alert">مبلغ از باقی قرارداد بیشتر است.</p>}
    {paidOn != null && paidOn > today && <p role="alert">تاریخ پرداخت نمی‌تواند در آینده باشد.</p>}
    {valid && <p className="mb-2 text-sm font-bold">باقی قرارداد پس از ثبت: {fmtMoney(remaining - value)}</p>}
    {error && <p role="alert" className="mb-2 text-sm text-red-700">{error}</p>}
    <PaymentButton rent={rent} amount={value} method={goods ? 'goods' : 'cash'} day={paidOn} disabled={!valid} onClick={save}>
      {goods ? 'ثبت کفش قبلی بدون کسر از گدام' : 'ثبت پرداخت قبلی بدون کسر از صندوق'}
    </PaymentButton>
  </div>
}

function TransferForm({ account, remaining, onSaved }: {
  account: Supplier
  remaining: number
  onSaved: () => void
}) {
  const sources = useLiveQuery(transferableExpenses, [])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  async function save(source: TransferSource) {
    const e = source.expense
    if (busy || !confirm([e.categoryName, fmtDateShort(e.date), fmtMoney(e.amount),
      'به حساب ' + account.name + ' انتقال شود؟',
      'باقی قرارداد پس از انتقال: ' + fmtMoney(remaining - e.amount),
      'این مبلغ از مصارف عادی برداشته می‌شود. صندوق و گدام تغییر نمی‌کند.'].join('\n'))) return
    setBusy(true)
    try {
      await transferExpense(account, source)
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }
  const rows = sources?.filter(({ expense: e }) =>
    [e.categoryName, e.creditorName, e.note, fmtDateShort(e.date), e.amount, fmtNum(e.amount)].join(' ').includes(search.trim()))
  return <div className="mb-3 rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm">
    <p>سند پول یا کفشی را که قبلاً بابت همین قرارداد داده‌اید، انتخاب کنید. از صندوق یا گدام دوباره کم نمی‌شود. تنها سهم روزانهٔ قرارداد مصرف حساب می‌شود.</p>
    <p className="my-2 text-xs">فقط مصارف تجارتی دورهٔ باز با پرداخت کامل نقدی یا سند مشخص پرداخت با کفش نشان داده می‌شود.</p>
    <input aria-label="جستجو در مصارف قبلی" placeholder="نوع مصرف، نام شخص، مبلغ یا یادداشت" className={inputCls}
      value={search} onChange={e => setSearch(e.target.value)} />
    {error && <p role="alert" className="my-2 text-red-700">{error}</p>}
    {!rows ? <p>در حال جستجو…</p> : !rows.length && <p className="mt-2">سند قابل انتقال یافت نشد.</p>}
    <div className="max-h-72 overflow-y-auto">
      {rows?.map(source => {
        const e = source.expense
        return <div className="mt-2 rounded-lg bg-white p-2" key={e.id}>
          <p className="font-bold">{e.categoryName} · {fmtMoney(e.amount)}</p>
          <p>{e.dateOnly ? fmtDateShort(e.date) : fmtDate(e.date)} · {source.method === 'goods' ? 'کفش' : 'پول نقد'}</p>
          {e.creditorName && <p>{e.creditorName}</p>}
          {e.note && <p className="break-words">{e.note}</p>}
          {source.lines?.map((l, i) => <p key={i}>{l.productName} {l.size} {l.color} · {fmtNum(l.qty)} جوره × {fmtMoney(l.unitPrice)}</p>)}
          {e.amount > remaining ? <p className="text-amber-800">مبلغ از باقی قرارداد بیشتر است.</p>
            : <button disabled={busy} className="mt-1 min-h-11 w-full rounded-lg bg-teal-800 font-bold text-white"
              onClick={() => save(source)}>انتقال {fmtMoney(e.amount)} به قرارداد</button>}
        </div>
      })}
    </div>
  </div>
}
