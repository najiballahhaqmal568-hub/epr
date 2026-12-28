import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Modal } from '../../components/ui'
import { readCustomerBook } from '../../lib/customerBook'
import { customerStatement } from '../../lib/customerStatement'
import { statementText, type StatementDocument } from '../../lib/partnerStatementDocument'
import { useAccountingDay } from '../../lib/useAccountingDay'

export default function CustomerStatement({ id, onClose }: { id: number; onClose: () => void }) {
  const today = useAccountingDay()
  const book = useLiveQuery(() => readCustomerBook(id).catch(() => null), [id])
  const doc = useMemo(() => book && customerStatement(book, today), [book, today])
  return <Modal title={doc?.title ?? 'صورت‌حساب مشتری'} onClose={onClose}>
    {doc === undefined ? <p role="status">در حال بررسی اسناد…</p> : !doc ?
      <p role="alert">اسناد کامل نیست یا جمع دفتر با حساب مشتری برابر نیست. پیش از اشتراک، حساب را بررسی کنید.</p> :
      <div className="text-sm leading-6 [overflow-wrap:anywhere]">
        <p className="mb-2">{doc.period}</p>
        <ExportPdf doc={doc} />
        {doc.sections.map((section, i) => <section key={i} className={i ? 'border-b border-[var(--border-subtle)] py-3' : 'rounded-2xl bg-[var(--action-tint)] p-3'}>
          <h3 className="mb-2 font-bold text-[var(--action)]">{section.heading}</h3>
          {section.rows.map((r, n) => <div key={n} className={'flex flex-wrap justify-between gap-x-2 ' +
            (r.strong ? 'mt-1 border-t border-[var(--border-subtle)] pt-1 font-extrabold' : '')}>
            <span>{r.label}</span><b>{r.value}</b>
          </div>)}
          {!i && <p className="mt-2 text-xs leading-5">{doc.note}</p>}
        </section>)}
      </div>}
  </Modal>
}

function ExportPdf({ doc }: { doc: StatementDocument }) {
  const [result, setResult] = useState<{ doc: StatementDocument; file?: File; url?: string }>()
  const [message, setMessage] = useState('')
  // Prepare before the tap so mobile browsers still have user activation for sharing.
  useEffect(() => {
    let disposed = false, url = ''
    setMessage('')
    import('../../lib/partnerStatementPdf').then(module => module.statementPdf(doc)).then(blob => {
      if (disposed) return
      const file = new File([blob], doc.title.replace(/[\\/:*?"<>|]/g, '-') + '.pdf', { type: 'application/pdf' })
      url = URL.createObjectURL(file)
      setResult({ doc, file, url })
    }).catch(() => { if (!disposed) setResult({ doc }) })
    return () => { disposed = true; if (url) URL.revokeObjectURL(url) }
  }, [doc])

  if (result?.doc !== doc) return <p role="status">در حال آماده‌سازی PDF…</p>
  const { file, url } = result
  if (!file) return <>
    <p role="alert">فایل PDF آماده نشد. متن را کاپی کنید.</p>
    <textarea aria-label="متن صورت‌حساب" className="w-full" rows={5} readOnly value={statementText(doc)} />
  </>
  async function share(file: File) {
    const data = { files: [file], title: doc.title }
    try {
      if (navigator.share && navigator.canShare?.(data)) {
        await navigator.share(data)
        return
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
    }
    setMessage('«دریافت PDF» را بزنید، سپس فایل را در واتساپ به مشتری بفرستید.')
  }
  return <div className="mb-3">
    <div className="grid grid-cols-2 gap-2">
      <a className="party-action flex min-h-11 items-center justify-center" download={file.name} href={url}>دریافت PDF</a>
      <button className="primary-button text-sm" onClick={() => void share(file)}>اشتراک در واتساپ</button>
    </div>
    <p role="status" className="mt-2 text-xs leading-5">{message || 'برای فرستادن فایل، واتساپ و سپس مشتری را انتخاب کنید.'}</p>
  </div>
}
