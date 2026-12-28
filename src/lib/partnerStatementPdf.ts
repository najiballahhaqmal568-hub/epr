import { PDFDocument } from 'pdf-lib'
import { fmtNum } from './format'
import type { StatementDocument } from './partnerStatementDocument'

// Canvas uses the browser's RTL shaping and the same bundled Dari font as the app.
// Reuse one A4 canvas so long withdrawal histories don't require a huge bitmap.
export async function statementPdf(doc: StatementDocument) {
  await Promise.all([400, 700].map(weight => document.fonts.load(weight + ' 28px Vazirmatn')))
  const pdf = await PDFDocument.create()
  pdf.setTitle(doc.title)
  const canvas = document.createElement('canvas')
  canvas.width = 1240
  canvas.height = 1754
  const ctx = canvas.getContext('2d')!
  ctx.direction = 'rtl'
  ctx.textBaseline = 'middle'
  const ink = '#17263b'
  const blue = '#174b91'
  const muted = '#465c74'
  const bottom = 1560
  let y = 0

  function text(value: string, x: number, center: number, size: number, bold: boolean, color: string,
    maxWidth: number, align: CanvasTextAlign = 'right') {
    ctx.font = (bold ? '700 ' : '400 ') + size + 'px Vazirmatn, sans-serif'
    ctx.fillStyle = color
    ctx.textAlign = align
    ctx.fillText(value, x, center, maxWidth)
  }

  function header() {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = blue
    ctx.fillRect(0, 0, canvas.width, 14)
    text('فروشگاه اتل', 78, 93, 30, true, blue, 230, 'left')
    text(doc.title, 1162, 93, 44, true, ink, 800)
    text(doc.period, 1162, 161, 28, false, muted, 1084)
    y = 212
  }

  async function savePage() {
    ctx.fillStyle = '#cedaea'
    ctx.fillRect(72, 1592, 1096, 2)
    text(doc.note, 1160, 1640, 23, false, muted, 1080)
    text('صفحهٔ ' + fmtNum(pdf.getPageCount() + 1), 1160, 1694, 23, true, blue, 300)
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(b => b ? resolve(b) : reject(new Error('PDF')), 'image/jpeg', 0.94))
    const image = await pdf.embedJpg(await blob.arrayBuffer())
    pdf.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 })
  }

  function heading(title: string) {
    ctx.fillStyle = '#e9f2ff'
    ctx.fillRect(72, y, 1096, 62)
    text(title, 1144, y + 31, 29, true, blue, 1048)
    y += 62
  }

  header()
  for (const section of doc.sections) {
    if (y + 122 > bottom) { await savePage(); header() }
    heading(section.heading)
    if (!section.rows.length) {
      text(section.empty ?? '', 1144, y + 30, 26, false, muted, 1048)
      y += 60
    }
    for (const row of section.rows) {
      if (y + 60 > bottom) { await savePage(); header(); heading(section.heading + ' (ادامه)') }
      const color = row.strong ? blue : ink
      text(row.label, 1144, y + 30, 26, !!row.strong, color, 678)
      text(row.value, 96, y + 30, 27, true, color, 350, 'left')
      y += 60
      ctx.fillStyle = '#e6edf5'
      ctx.fillRect(84, y - 1, 1072, 1)
    }
    y += 20
  }
  await savePage()
  return new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' })
}
