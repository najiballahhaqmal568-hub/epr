import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Modal, PrimaryBtn } from '../../components/ui'
import { fmtDateShort, jalaliDateParts, startOfDay } from '../../lib/format'
import { partnerStatement, type PartnershipOverview } from '../../lib/partnershipProfit'
import { statementDocument, statementText, type StatementDocument } from '../../lib/partnerStatementDocument'
import { ContractDateField, useContractDate } from '../expenses/ContractDateField'

const action = 'min-h-11 rounded-xl bg-[var(--action-tint)] px-2 text-sm font-bold text-[var(--action)]'

export default function PartnerStatement({ overview, index, start, today, onClose }: {
  overview: PartnershipOverview; index: number; start: number; today: number; onClose: () => void
}) {
  const first = useContractDate(start)
  const last = useContractDate(today)
  const [editing, setEditing] = useState(false)
  const from = first.date
  const to = last.date
  const error = !from || !to ? 'روز شروع و ختم را انتخاب کنید.'
    : from < startOfDay(start) ? 'شروع حساب این شریک از ' + fmtDateShort(start) + ' است.'
    : to < from ? 'تاریخ ختم پیش از تاریخ شروع است.'
    : to > today ? 'تاریخ ختم نمی‌تواند بعد از امروز باشد.' : ''
  return <Modal title={'صورت‌حساب ' + overview.rows[index].partner.name} onClose={onClose}>
    <div className="mb-3 flex flex-wrap gap-2">
      <button className={action + ' grow'} aria-expanded={editing} onClick={() => setEditing(!editing)}>
        {editing ? 'بستن انتخاب تاریخ' : 'انتخاب تاریخ'}
      </button>
      <button className={action + ' grow'} onClick={() => {
        first.setParts(jalaliDateParts(start))
        last.setParts(jalaliDateParts(today))
        setEditing(false)
      }}>تمام دوره</button>
    </div>
    {editing && <>
      <ContractDateField label="شروع" field={first} />
      <ContractDateField label="ختم" field={last} />
    </>}
    {error ? <p role="alert" className="text-sm text-[var(--danger)]">{error}</p> :
      <StatementResult key={[from, to].join('-')}
        overview={overview} index={index} from={from!} to={to!} />}
  </Modal>
}

function StatementResult({ overview, index, from, to }: {
  overview: PartnershipOverview; index: number; from: number; to: number
}) {
  const statement = useLiveQuery(() => partnerStatement(overview, index, from, to),
    [overview, index, from, to])
  if (!statement) return <p role="status">در حال حساب…</p>
  const doc = statementDocument(statement)
  return <div className="text-sm">
    <p className="mb-3 text-center font-bold">{doc.period}</p>
    <div className="mb-3"><ExportStatement doc={doc} /></div>
    {doc.sections.map((section, i) => <section aria-label={section.heading} key={section.heading}
      className={'mb-3 rounded-2xl p-3 ' + (i ? 'border border-[var(--border-subtle)]' : 'bg-[var(--action-tint)]')}>
      <h3 className="mb-1 font-extrabold">{section.heading}</h3>
      <dl>
        {section.rows.map((row, n) => <div key={n}
          className={'flex flex-wrap items-baseline justify-between gap-x-2 py-1.5 ' +
            (row.strong ? 'border-t border-[var(--border-subtle)] font-bold' : '')}>
          <dt>{row.label}</dt>
          <dd className="whitespace-nowrap font-bold tabular-nums">{row.value}</dd>
        </div>)}
      </dl>
      {!section.rows.length && <p>{section.empty}</p>}
      {i === 0 && <p className="mt-2 text-xs leading-5">{doc.note}</p>}
    </section>)}
  </div>
}

function ExportStatement({ doc }: { doc: StatementDocument }) {
  const [status, setStatus] = useState('')
  const [manual, setManual] = useState(false)
  async function download() {
    setStatus('در حال ساختن PDF…')
    try {
      const { statementPdf } = await import('../../lib/partnerStatementPdf')
      const file = await statementPdf(doc)
      const link = document.createElement('a')
      link.href = URL.createObjectURL(file)
      link.download = doc.title.replace(/\u200c/g, ' ') + '.pdf'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 60000)
      setStatus('فایل PDF آماده شد.')
    } catch {
      setStatus('ساختن PDF ممکن نشد. متن صورت‌حساب را کاپی کنید.')
      setManual(true)
    }
  }
  async function share() {
    setStatus('')
    setManual(false)
    const text = statementText(doc)
    try {
      if (navigator.share) {
        await navigator.share({ title: doc.title, text })
        return
      }
      await navigator.clipboard.writeText(text)
      setStatus('صورت‌حساب کاپی شد. آن را در واتساپ بچسپانید.')
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      setManual(true)
      setStatus('متن را کاپی کنید و در واتساپ بفرستید.')
    }
  }
  return <>
    <div className="grid grid-cols-2 gap-2">
      <PrimaryBtn onClick={download}>دریافت PDF</PrimaryBtn>
      <button className={action} onClick={share}>اشتراک در واتساپ</button>
    </div>
    {status && <p role="status" className="mt-2">{status}</p>}
    {manual && <textarea aria-label="متن صورت‌حساب" className="mt-2 w-full rounded-xl border p-2" rows={6}
      value={statementText(doc)} readOnly onFocus={event => event.currentTarget.select()} />}
  </>
}
