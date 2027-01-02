import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { AmountLink, profitLines, type AmountLine } from '../../components/AmountDetails'
import { Icon } from '../../components/Icon'
import { inputCls, Modal, Skeleton } from '../../components/ui'
import { accessFlags, type Supplier } from '../../db'
import { fmtDateShort, fmtMoney, fmtNum, fmtShare } from '../../lib/format'
import { readPartnershipPeriods, type PartnershipPeriods as Report } from '../../lib/partnershipPeriods'
import { useAccountingDay } from '../../lib/useAccountingDay'

const title = 'قبل و بعد از شراکت'
type Props = { partners: Supplier[]; start: number }

export default function PartnershipPeriods({ partners, start }: Props) {
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<number>()
  const choices = partners.filter(p => p.profitShareStart && p.profitShareStart > start && p.profitShareStart <= Date.now())
  if (accessFlags.isStaff || !choices.length || !start) return null
  const partner = choices.find(p => p.id === selected) ?? choices[0]
  return <>
    <button type="button" aria-haspopup="dialog" className="my-3 flex min-h-12 w-full items-center gap-2 rounded-xl bg-[var(--action-tint)] px-3 text-right text-sm font-bold text-[var(--action)]"
      onClick={() => setOpen(true)}>
      <Icon name="chart" /><span className="flex-1">{title}</span><Icon name="chevron" width={16} height={16} />
    </button>
    {open && <Modal title={title} onClose={() => setOpen(false)}>
      {choices.length > 1 && <select aria-label="انتخاب شریک" className={inputCls} value={partner.id}
        onChange={e => setSelected(Number(e.target.value))}>
        {choices.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>}
      <Body key={partner.id} id={partner.id!} />
    </Modal>}
  </>
}

function Row({ label, amount, lines }: { label: string; amount: number; lines?: AmountLine[] }) {
  return <div className="flex flex-wrap items-center justify-between gap-x-2 py-1">
    <dt>{label}</dt>
    <dd className="font-bold">{lines?.length ? <AmountLink title={label} value={amount} lines={() => lines} /> : fmtMoney(amount || 0)}</dd>
  </div>
}

function Period({ period, label, draws }: { period: Report['after']; label: string; draws: number }) {
  const { profit, summary, rows, from, to } = period
  const lines = profitLines(summary, true)
  if (profit !== summary.netProfit) lines.push({ label: 'فرق گرد کردن ارقام دوره‌ها', amount: profit - summary.netProfit })
  return <section className="surface mt-3 p-3" aria-label={label}>
    <h3 className="font-bold">{label}</h3>
    <p className="text-xs text-[var(--text-secondary)]">{fmtDateShort(from)} تا {fmtDateShort(to - 1)}</p>
    <dl>
      <Row label={profit < 0 ? 'نقص خالص' : 'مفاد خالص'} amount={profit} lines={lines} />
      {rows.map((row, i) => <Row key={i} label={row.name + ' · ' + (row.rate === null ? 'فیصدی متغیر' : fmtShare(row.rate))}
        amount={row.amount} />)}
      {!!draws && <Row label="برداشت و مصارف شخصی" amount={-draws} />}
    </dl>
  </section>
}

function Body({ id }: { id: number }) {
  const day = useAccountingDay()
  const [attempt, setAttempt] = useState(0)
  const report = useLiveQuery(() => readPartnershipPeriods(id).catch((error: unknown) => ({
    failure: error instanceof Error ? error.message : String(error)
  })), [id, day, attempt])
  if (report === undefined) return <Skeleton label="در حال خواندن اسناد…" />
  if (!report) return <p>تاریخ شروع سهم شریک باید در دورهٔ باز حساب باشد.</p>
  if ('failure' in report) return <div className="text-sm leading-7">
    <p role="alert">خواندن اسناد این راپور تکمیل نشد. می‌توانید دوباره کوشش کنید یا به حساب شراکت برگردید.</p>
    <button type="button" className="primary-button mt-3" onClick={() => setAttempt(n => n + 1)}>خواندن دوبارهٔ راپور</button>
    <details className="mt-3">
      <summary>معلومات برای درست‌کننده</summary>
      <p dir="ltr" className="break-words">{report.failure}</p>
    </details>
  </div>
  const { entry, name, worth, owner, current, before, after, warnings, expected, difference } = report
  const previous = fmtDateShort(entry - 1)
  return <div className="text-sm tabular-nums [overflow-wrap:anywhere]">
    <p className="mb-2 text-center">شروع سهم {name} · {fmtDateShort(entry)}</p>
    <section className="rounded-2xl bg-[var(--action-tint)] p-3" aria-label="دارایی پیش از شراکت">
      <div className="text-center">
        <h3>دارایی خالص تا ختم {previous}</h3>
        <strong className="text-xl text-[var(--action)]">{worth ? fmtMoney(worth.assets) : 'اسناد کافی نیست'}</strong>
        <p className="text-xs">برآورد از روی اسناد موجود</p>
      </div>
      {worth && <details className="mt-2">
        <summary className="cursor-pointer py-2 font-bold text-[var(--action)]">این رقم از کجا آمد؟</summary>
        <dl>
          <Row label={'گدام · ' + fmtNum(worth.pairs) + ' جوره'} amount={worth.stock} />
          {!!worth.inTransit && <Row label="جنس در راه" amount={worth.inTransit} />}
          <Row label="موجودی صندوق" amount={worth.cash} />
          <Row label="طلب از مشتریان" amount={worth.receivables} />
          {!!worth.supplierCredits && <Row label="پیشکی نزد دیگران" amount={worth.supplierCredits} />}
          <Row label="قرض دکان و پیشکی مشتریان" amount={-worth.payables - worth.loans - worth.unpaidLanding - worth.customerCredits} />
        </dl>
      </details>}
    </section>
    {owner && <section className="surface mt-3 p-3" aria-label="حساب فعلی مالک">
      <h3 className="font-bold">حساب فعلی مالک</h3>
      <dl>
        <Row label="دارایی خالص امروز" amount={current} />
        <Row label={'کسر حساب ' + name} amount={-owner.partnerBalance} />
        <Row label="باقی برای مالک" amount={owner.current} />
      </dl>
      <p className="text-xs text-[var(--text-secondary)]">حساب شریک شامل سرمایه و سهم مفاد یا نقص او پس از کسر برداشت‌هایش است.</p>
    </section>}
    <Period label="پیش از ورود شریک" period={before} draws={report.priorDraws} />
    <Period label="از روز شراکت" period={after} draws={report.withdrawals} />
    {worth && expected !== null && difference !== null && <section className="surface mt-3 p-3" aria-label="مقایسه با امروز">
      <h3 className="font-bold">مقایسه با امروز</h3>
      <dl>
        <Row label="دارایی پیش از شراکت" amount={worth.assets} />
        <Row label="سرمایهٔ اضافه‌شده" amount={report.added} lines={report.additions} />
        <Row label={after.profit < 0 ? 'نقص دورهٔ دوم' : 'مفاد دورهٔ دوم'} amount={after.profit} />
        <Row label="برداشت و مصارف شخصی" amount={-report.withdrawals} />
        <Row label="دارایی مورد انتظار" amount={expected} />
        <Row label="دارایی خالص امروز" amount={current} />
      </dl>
      <p role="status" className="mt-1 font-bold">{difference ? 'دارایی امروز ' + fmtMoney(Math.abs(difference)) +
        (difference < 0 ? ' کمتر' : ' بیشتر') + ' از رقم مورد انتظار است.' : 'دو رقم برابر است.'}</p>
    </section>}
    {!!(warnings.length || difference) && <div className="mt-3 space-y-1 rounded-xl bg-amber-50 p-3 leading-6 text-amber-900">
      {!!difference && <p>تغییر موجودی، شمارش صندوق و پرداخت‌های قبلی را بررسی کنید. تفاوت به سهم کسی اضافه نشده است.</p>}
      {warnings.map(message => <p key={message}>{message}</p>)}
    </div>}
    <p className="explain-note">این راپور فقط برای مقایسه است. اصلاح اسناد قبلی و ثبت دیرهنگام جنس یا قرض می‌تواند روی برآورد اثر بگذارد. هیچ مبلغی ثبت نمی‌شود.</p>
  </div>
}
