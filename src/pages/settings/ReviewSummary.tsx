import type { AccountReview } from '../../lib/accountReview'
import { fmtDate, fmtMoney, fmtNum } from '../../lib/format'

function Amount({ label, amount, total }: { label: string; amount: number; total?: boolean }) {
  return <div className={'flex flex-wrap justify-between gap-x-2 py-1 ' +
    (total ? 'mt-1 border-t border-[var(--border-subtle)] pt-2 font-bold' : '')}>
    <dt>{label}</dt>
    <dd className="whitespace-nowrap font-bold tabular-nums">{fmtMoney(amount || 0)}</dd>
  </div>
}

export default function ReviewSummary({ report }: { report: AccountReview }) {
  const { worth: w, capital, cash, warnings, issueCount } = report
  const warning = 'mt-3 rounded-xl bg-amber-50 p-3 text-sm leading-6 text-amber-900'
  return <section aria-label="نتیجهٔ بررسی حساب‌ها" className="text-sm [overflow-wrap:anywhere]">
    <p className="text-xs text-[var(--text-secondary)]">اسناد همین دستگاه · {fmtDate(report.checkedAt)}</p>
    <p role="status" className={issueCount ? warning + ' font-bold' : 'mt-3 rounded-xl bg-teal-50 p-3 font-bold text-teal-800'}>
      {issueCount ? fmtNum(issueCount) + ' مورد نیاز به بررسی دارد' : 'در اسناد بررسی‌شده تفاوتی پیدا نشد.'}
    </p>
    {cash.issues.concat(warnings).map((issue, i) => <p className={warning} key={i}>{issue}</p>)}
    <div className="mt-3 rounded-xl bg-[var(--action-tint)] p-3">
      <h3 className="mb-1 font-extrabold">دارایی دکان</h3>
      <dl>
        <Amount label={'گدام · ' + fmtNum(w.pairs) + ' جوره'} amount={w.stock} />
        {!!w.inTransit && <Amount label="جنس در راه" amount={w.inTransit} />}
        <Amount label="نقد همهٔ صندوق‌ها" amount={w.cash} />
        <Amount label="طلب از مشتریان" amount={w.receivables} />
        {!!w.supplierCredits && <Amount label="پیشکی نزد دیگران" amount={w.supplierCredits} />}
        <Amount label="قرض دکان" amount={-w.payables - w.loans - w.unpaidLanding - w.customerCredits} />
        <Amount label="دارایی خالص" amount={w.assets} total />
      </dl>
    </div>
    {capital ? <section aria-label="مقایسه با سرمایه" className="mt-3 rounded-xl border border-[var(--border-subtle)] p-3">
      <h3 className="font-extrabold">مقایسه با سرمایه</h3>
      <p className="my-1 text-xs text-[var(--text-secondary)]">از {fmtDate(capital.start)} تا امروز</p>
      <dl>
        <Amount label="مجموع سرمایهٔ شرکا" amount={capital.capital} />
        {!!capital.adjustment && <Amount label="تعدیل پرداخت‌های پیش از اپ" amount={capital.adjustment} />}
        <Amount label={capital.profit < 0 ? 'زیان خالص' : 'مفاد خالص'} amount={capital.profit} />
        <Amount label="برداشت و مصارف شخصی" amount={-capital.draws} />
        <Amount label="دارایی مورد انتظار" amount={capital.expected} total />
      </dl>
      {capital.difference ? <div className={warning}>
        <p className="font-bold">دارایی خالص {fmtMoney(Math.abs(capital.difference))} {capital.difference < 0 ? 'کمتر' : 'بیشتر'} از حساب سرمایه است.</p>
        <p>این تفاوت به تنهایی نشانهٔ اشتباه نیست.</p>
        {!!(report.mismatches.length || cash.issues.length) && <p>اول تفاوت‌های ثبت‌شده با سندها را بررسی کنید.</p>}
        {capital.hints.map(hint => <p className="mt-1" key={hint}>{hint}</p>)}
      </div> : <p className="mt-2 font-bold text-[var(--success)]">دارایی خالص با حساب سرمایه برابر است.</p>}
    </section> : <p className="mt-3 rounded-xl bg-[var(--canvas)] p-3">
      مقایسه با سرمایه انجام نشد. برای این مقایسه باید سرمایهٔ شرکا و تاریخ شروع سال شراکت معلوم باشد.
    </p>}
    <details className="mt-3 leading-6">
      <summary className="cursor-pointer font-bold">کدام اسناد بررسی شد؟</summary>
      <p>موجودی و قیمت {fmtNum(report.variants)} سایز، طلب و قرض طرف‌های حساب و {fmtNum(cash.checked)} حرکت صندوق با سندهای پیونددار مقایسه شد.</p>
      {!!cash.unlinked && <p>{fmtNum(cash.unlinked)} سند نقدی پیوند مستقیم با صندوق ندارد. مبلغ این سندها جداگانه تأیید نشد.</p>}
      <p>قرض دکان شامل قرض فروشنده‌ها و اشخاص، مصارف رسیدن پرداخت‌نشده و پیشکی مشتریان است.</p>
      <p>برای اطمینان از موجودی واقعی، پول صندوق و جوره‌های گدام را بشمارید.</p>
    </details>
  </section>
}
