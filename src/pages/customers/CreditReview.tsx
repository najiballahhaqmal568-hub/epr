import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Customer } from '../../db'
import { creditHistory, readCustomerBook } from '../../lib/customerBook'
import { fmtMoney, fmtNum } from '../../lib/format'
import { daysLate, promiseLabel, shopDay, useShopDay } from '../../lib/paymentPromise'
import { calculateShipping, type ShippingAmounts } from '../../lib/shipping'

const line = 'flex flex-wrap items-baseline justify-between gap-x-2'
const caution = 'mt-2 rounded-xl bg-amber-50 px-3 py-2 font-bold text-amber-950'
const balanceLabel = (amount: number, after: boolean) => amount < 0
  ? after ? 'پیش‌پرداخت باقی‌مانده' : 'پیش‌پرداخت قبلی'
  : after ? 'مجموع قرض پس از فروش' : 'قرض قبلی'

export function creditPreview(customer: Customer, total: number, paid: number, shipping?: ShippingAmounts) {
  const goods = Math.max(0, Math.round(total) - Math.round(paid))
  const freight = shipping ? calculateShipping(shipping).customerDebt : 0
  const after = customer.balance + goods + freight
  const excess = customer.creditLimit == null ? 0 : Math.max(0, after - customer.creditLimit)
  return { goods, freight, after, excess }
}

function History({ customer }: { customer: Customer }) {
  const today = useShopDay()
  const book = useLiveQuery(() => readCustomerBook(customer.id!).catch(() => null), [customer.id])
  const history = useMemo(() => book && creditHistory(book, today), [book, today])
  if (book === undefined) return <p role="status">در حال بررسی رسیدها…</p>
  if (!book || !history || history.mismatch) return <p className={caution}>سابقهٔ پرداخت تأیید نشد. دفتر مشتری را بررسی کنید.</p>
  const { last, onTime, late } = history
  const ago = last ? (today - shopDay(last.date)) / 86400000 : 0
  const due = book.customer.balance > 0 && book.customer.promiseDate
  const delay = due ? daysLate(due, today) : 0
  return <>
    {due && <p className={delay > 0 ? caution : ''}>
      وعدهٔ پرداخت {promiseLabel(due)} · {delay > 0 ? fmtNum(delay) + ' روز گذشته' : delay === 0 ? 'امروز' : fmtNum(-delay) + ' روز مانده'}
    </p>}
    <p>{last ? 'آخرین رسید ' + (last.goodsReceipt || last.consumption ? 'جنس' : last.directPayment ? 'مستقیم' : 'نقدی') + ' · ' +
      fmtMoney(last.amount) + ' · ' + (ago ? fmtNum(ago) + ' روز پیش' : 'امروز') : 'هنوز رسیدی بابت قرض ثبت نشده است.'}</p>
    <details>
      <summary className="cursor-pointer py-1 font-bold text-[var(--action)]">سابقهٔ خوش‌حسابی · {onTime + late
        ? fmtNum(onTime) + ' به‌وقت، ' + fmtNum(late) + ' با تأخیر' : 'معلومات کافی نیست'}</summary>
      <p className="text-xs leading-5">هر بار که مشتری با پرداخت پول یا جنس قرضش را کامل تصفیه کند، تاریخ رسید آخر را با وعدهٔ فاکتور مقایسه می‌کنیم. اگر تاریخ وعده معلوم نباشد یا فاکتورها وعده‌های مختلف داشته باشند، آن دوره حساب نمی‌شود.</p>
    </details>
  </>
}

export default function CreditReview({ customer, sale }: {
  customer: Customer
  sale?: { total: number; paid: number; shipping?: ShippingAmounts }
}) {
  let preview
  try {
    if (sale) preview = creditPreview(customer, sale.total, sale.paid, sale.shipping)
  } catch { return <p role="alert">کرایهٔ بار را بررسی کنید.</p> }
  if (preview && !preview.goods && !preview.freight) return null
  const excess = preview?.excess ?? (customer.creditLimit == null ? 0 : customer.balance - customer.creditLimit)
  return <section aria-label="بررسی قرض مشتری" className="mb-3 rounded-2xl bg-[var(--action-tint)] p-3 text-sm leading-6">
    {preview && <>
      <div className={line}><span>{balanceLabel(customer.balance, false)}</span><b>{fmtMoney(Math.abs(customer.balance))}</b></div>
      <div className={line}><span>قرض این فروش</span><b>{fmtMoney(preview.goods)}</b></div>
      {preview.freight > 0 && <div className={line}><span>قرض کرایهٔ بار</span><b>{fmtMoney(preview.freight)}</b></div>}
      <div className={line + ' mt-1 border-t border-[var(--border-subtle)] py-1 font-extrabold'}>
        <span>{balanceLabel(preview.after, true)}</span><span>{fmtMoney(Math.abs(preview.after))}</span>
      </div>
    </>}
    {customer.creditLimit != null && <div className={line}><span>حد قرض</span><b>{fmtMoney(customer.creditLimit)}</b></div>}
    {excess > 0 && <p className={caution} role="alert">احتیاط، قرض {fmtMoney(excess)} از حد تعیین‌شده بیشتر است.</p>}
    {customer.flag === 'bad' && <p className={caution}>برای این مشتری نشان احتیاط ثبت شده است.</p>}
    <History key={customer.id} customer={customer} />
  </section>
}
