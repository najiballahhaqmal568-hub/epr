import PartnershipPeriods from '../reports/PartnershipPeriods'
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { AmountLink, profitLines, type AmountLine } from '../../components/AmountDetails'
import { Icon } from '../../components/Icon'
import { Modal, Skeleton } from '../../components/ui'
import { readAssetOrigins } from '../../lib/accountReview'
import { fmtDateShort, fmtMoney } from '../../lib/format'
import { useAccountingDay } from '../../lib/useAccountingDay'

const title = 'دارایی ما از کجا آمده؟'

export default function AssetOrigins() {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}
      className="mt-3 flex min-h-12 w-full items-center gap-2 rounded-xl bg-[var(--action-tint)] px-3 py-2 text-right text-sm font-bold text-[var(--action)]">
      <Icon name="chart" /><span className="flex-1">{title}</span><Icon name="chevron" width={16} height={16} />
    </button>
    {open && <Modal title={title} onClose={() => setOpen(false)}><OriginsBody /></Modal>}
  </>
}

function Row({ label, amount, lines }: { label: string; amount: number; lines?: AmountLine[] }) {
  return <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 px-3 py-1">
    <dt>{label}</dt>
    <dd className="font-bold">{lines?.length
      ? <AmountLink title={label} value={amount} lines={() => lines} />
      : fmtMoney(amount || 0)}</dd>
  </div>
}

function OriginsBody() {
  const today = useAccountingDay()
  const report = useLiveQuery(readAssetOrigins, [today])
  if (!report) return <Skeleton label="در حال خواندن حساب سرمایه…" />
  const { assets, period } = report
  const current = <div className="bg-[var(--action-tint)] p-4 text-center">
    <p>دارایی خالص فعلی</p>
    <strong className="text-xl text-[var(--action)]">{fmtMoney(assets)}</strong>
  </div>
  if (!period) return <div className="surface overflow-hidden text-sm">
    {current}
    <p className="p-4 leading-7">برای مقایسه با دارایی امروز، سرمایهٔ شرکا و تاریخ شروع سال مالی باید معلوم باشد. این معلومات را در حساب شراکت و «شروع سال مالی» بررسی کنید.</p>
  </div>

  const { start, opening, registered, capital, added, additions, adjustment, profit, summary,
    draws, drawLines, expected, difference, hints } = period
  const onlyPartner = period.partners.length === 1 && !!period.partners[0].profitShareStart
  const earnings = summary && profitLines(summary, true)
  const rounding = profit - (summary?.netProfit ?? profit)
  if (rounding) earnings?.push({ label: 'فرق گرد کردن ارقام دوره‌ها', amount: rounding })
  const warning = 'mt-3 rounded-xl bg-amber-50 p-3 leading-6 text-amber-900'
  return <div className="text-sm tabular-nums [overflow-wrap:anywhere]">
    <section className="surface overflow-hidden" aria-label="حساب دارایی">
      {current}
      <p className="px-3 pt-3 text-xs text-[var(--text-secondary)]">از {fmtDateShort(start)} تا امروز</p>
      {onlyPartner && <p className="px-3 pt-2 text-sm leading-6">
        این‌جا فقط سرمایهٔ {period.partners[0].name} ثبت است. سرمایهٔ قبلی شما جدا ثبت نشده است.
      </p>}
      <dl className="divide-y divide-[var(--border-subtle)]">
        {opening === null ? <Row label="سرمایهٔ ثبت‌شده" amount={capital} lines={registered} /> : <>
          <Row label={onlyPartner ? 'سرمایهٔ اول دورهٔ شریک' : 'سرمایهٔ اول دوره'} amount={opening} lines={[
            ...registered.map(row => ({ ...row, note: 'سرمایهٔ ثبت‌شده' })),
            ...additions.map(row => ({ ...row, amount: -row.amount }))
          ]} />
          <Row label="سرمایهٔ اضافه‌شده" amount={added} lines={additions} />
        </>}
        {!!adjustment && <Row label="تعدیل پرداخت‌های پیش از اپ" amount={adjustment} />}
        <Row label={profit < 0 ? 'نقص خالص' : 'مفاد خالص'} amount={profit} lines={earnings} />
        <Row label="برداشت و مصارف شخصی" amount={-draws} lines={drawLines} />
      </dl>
      <dl className="bg-[var(--surface-grouped)] font-bold">
        <Row label={onlyPartner ? 'حساب با سرمایهٔ ثبت‌شده' : 'دارایی مورد انتظار'} amount={expected} />
      </dl>
    </section>
    {difference ? <div className={warning} role="status">
      <p className="font-bold">دارایی فعلی {fmtMoney(Math.abs(difference))} {difference > 0 ? 'بیشتر' : 'کمتر'} از حساب سرمایه است.</p>
      {onlyPartner && <p>از روی این تفاوت به تنهایی نمی‌توان سرمایهٔ قبلی شما را تعیین کرد.</p>}
      {hints.map(hint => <p key={hint} className="mt-1">{hint}</p>)}
    </div> : <p role="status" className="mt-3 font-bold text-[var(--success)]">دارایی فعلی با حساب سرمایه برابر است.</p>}
    <PartnershipPeriods partners={period.partners} start={start} />
    {opening === null ? <div className={warning}>
      سرمایهٔ اضافه‌شده از سرمایهٔ ثبت‌شده بیشتر است. سرمایهٔ اول دوره معلوم نیست. اسناد و تاریخ شروع را بررسی کنید.
      <dl><Row label="سرمایهٔ اضافه‌شده" amount={added} lines={additions} /></dl>
    </div> : <p className="explain-note">سرمایهٔ اول دوره از روی اسناد حساب شده است. از سرمایهٔ فعلی شرکا، پول تازه و قرضی را که در این دوره به سرمایه تبدیل شده، کم کردیم.</p>}
    <p className="explain-note">کرایه و مصارف تجارت در مفاد یا نقص خالص حساب شده‌اند. برای دیدن جزئیات روی مبلغ خط‌دار بزنید.</p>
  </div>
}
