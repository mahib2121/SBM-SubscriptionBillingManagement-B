import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib'
import { money } from '../../utils/money'
import { IInvoicePdfSeller, TInvoiceWithLines } from './invoice.interface'

/**
 * Renders an invoice as an A4 PDF.
 *
 * Only details that are fixed once the invoice is issued are printed (no status, no amount
 * paid), so a stored copy never goes stale. A VOID invoice is the one exception: it is
 * stamped VOID, and is stored under its own pathname (see invoicePdfPathname).
 *
 * The built-in Helvetica font only covers Western European characters. Anything else, such as
 * Bangla text in a customer name, is printed as "?" rather than failing the whole PDF.
 */

const PAGE = { width: 595.28, height: 841.89 } // A4 in points
const MARGIN = 48
const CONTENT_WIDTH = PAGE.width - MARGIN * 2
const GREY = rgb(0.4, 0.4, 0.4)
const LINE = rgb(0.8, 0.8, 0.8)
const BLACK = rgb(0.07, 0.07, 0.07)

// Table columns: description takes what is left after the number columns.
const COLUMNS = { qty: 50, unit: 100, amount: 110 }
const DESCRIPTION_WIDTH = CONTENT_WIDTH - COLUMNS.qty - COLUMNS.unit - COLUMNS.amount

/** Where the PDF for this invoice is stored. One file while issued, another once void. */
export const invoicePdfPathname = (invoice: { merchantId: string; id: string; status: string }) =>
  `invoices/${invoice.merchantId}/${invoice.id}/${invoice.status === 'VOID' ? 'void' : 'issued'}.pdf`

/** A safe download name, e.g. ACME-2027-0001.pdf. */
export const invoicePdfFilename = (invoice: { number: string }) => `${invoice.number.replace(/[^\w-]/g, '_')}.pdf`

const formatDate = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short', year: 'numeric' }).format(date)

/** Replaces characters the font cannot draw with "?". */
const makeSafeText = (font: PDFFont) => {
  const cache = new Map<string, boolean>()
  const canDraw = (ch: string) => {
    if (!cache.has(ch)) {
      try {
        font.encodeText(ch)
        cache.set(ch, true)
      } catch {
        cache.set(ch, false)
      }
    }
    return cache.get(ch)!
  }
  return (text: string) =>
    Array.from(text.replace(/[\r\n\t]+/g, ' '))
      .map(ch => (canDraw(ch) ? ch : '?'))
      .join('')
}

/** Splits text into lines no wider than `width`. Long words are cut. */
const wrap = (text: string, font: PDFFont, size: number, width: number): string[] => {
  const lines: string[] = []
  let current = ''
  for (const word of text.split(' ')) {
    const candidate = current ? `${current} ${word}` : word
    if (font.widthOfTextAtSize(candidate, size) <= width) {
      current = candidate
      continue
    }
    if (current) lines.push(current)
    let rest = word
    while (font.widthOfTextAtSize(rest, size) > width) {
      let cut = rest.length - 1
      while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut--
      lines.push(rest.slice(0, cut))
      rest = rest.slice(cut)
    }
    current = rest
  }
  if (current) lines.push(current)
  return lines.length ? lines : ['']
}

export const renderInvoicePdf = async (invoice: TInvoiceWithLines, seller: IInvoicePdfSeller): Promise<Buffer> => {
  const doc = await PDFDocument.create()
  doc.setTitle(`Invoice ${invoice.number}`)
  doc.setAuthor(seller.name)
  doc.setProducer('Subscription Billing Platform')

  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const safe = makeSafeText(regular)
  const date = (d: Date) => formatDate(d, seller.timezone)

  let page: PDFPage = doc.addPage([PAGE.width, PAGE.height])
  let y = PAGE.height - MARGIN

  const text = (value: string, x: number, size = 10, font = regular, color = BLACK) =>
    page.drawText(safe(value), { x, y, size, font, color })
  const textRight = (value: string, right: number, size = 10, font = regular, color = BLACK) => {
    const v = safe(value)
    page.drawText(v, { x: right - font.widthOfTextAtSize(v, size), y, size, font, color })
  }
  const rule = (thickness = 0.5, color = LINE) =>
    page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE.width - MARGIN, y }, thickness, color })

  const right = PAGE.width - MARGIN
  const colAmountRight = right
  const colUnitRight = right - COLUMNS.amount
  const colQtyRight = colUnitRight - COLUMNS.unit

  const tableHeader = () => {
    text('Description', MARGIN, 9, bold)
    textRight('Qty', colQtyRight, 9, bold)
    textRight('Unit price', colUnitRight, 9, bold)
    textRight(`Amount (${invoice.currency})`, colAmountRight, 9, bold)
    y -= 6
    rule(1, BLACK)
    y -= 14
  }

  // ── Header: seller on the left, invoice facts on the right ──
  text('INVOICE', MARGIN, 22, bold)
  textRight(invoice.number, right, 12, bold)
  y -= 26
  const sellerLines = [
    seller.address,
    seller.email,
    seller.phone,
    seller.vatNumber ? `VAT / BIN: ${seller.vatNumber}` : null,
  ].filter((v): v is string => Boolean(v))
  const facts: [string, string][] = [
    ['Issued', invoice.issuedAt ? date(invoice.issuedAt) : '-'],
    ['Due', date(invoice.dueDate)],
    ['Period', `${date(invoice.periodStart)} - ${date(invoice.periodEnd)}`],
  ]
  const headerTop = y
  text(seller.name, MARGIN, 11, bold)
  y -= 15
  for (const line of sellerLines) {
    for (const part of wrap(safe(line), regular, 9, CONTENT_WIDTH / 2)) {
      text(part, MARGIN, 9, regular, GREY)
      y -= 12
    }
  }
  const leftBottom = y
  y = headerTop
  for (const [label, value] of facts) {
    textRight(`${label}: ${value}`, right, 9)
    y -= 13
  }
  y = Math.min(leftBottom, y) - 18

  // ── Bill to ──
  text('Bill to', MARGIN, 9, bold, GREY)
  y -= 14
  const billTo = [
    invoice.billToCompany,
    invoice.billToAddress,
    invoice.billToEmail,
    invoice.billToVatNumber ? `VAT / BIN: ${invoice.billToVatNumber}` : null,
  ].filter((v): v is string => Boolean(v))
  text(invoice.billToName, MARGIN, 11, bold)
  y -= 14
  for (const line of billTo) {
    for (const part of wrap(safe(line), regular, 9, CONTENT_WIDTH)) {
      text(part, MARGIN, 9)
      y -= 12
    }
  }
  y -= 18

  // ── Line items, continuing on new pages when needed ──
  tableHeader()
  for (const item of invoice.lineItems) {
    const descLines = wrap(safe(item.description), regular, 10, DESCRIPTION_WIDTH - 10)
    const rowHeight = descLines.length * 13 + 8
    if (y - rowHeight < MARGIN + 20) {
      page = doc.addPage([PAGE.width, PAGE.height])
      y = PAGE.height - MARGIN
      tableHeader()
    }
    textRight(String(item.quantity), colQtyRight)
    textRight(money.format(item.unitAmount), colUnitRight)
    textRight(money.format(item.amount), colAmountRight)
    for (const line of descLines) {
      text(line, MARGIN)
      y -= 13
    }
    y -= 2
    rule()
    y -= 14
  }

  // ── Totals ──
  if (y < MARGIN + 80) {
    page = doc.addPage([PAGE.width, PAGE.height])
    y = PAGE.height - MARGIN
  }
  const labelRight = colUnitRight
  const totals: [string, string, boolean][] = [
    ['Subtotal', money.format(invoice.subtotal), false],
    [`VAT (${money.format(invoice.vatRate)}%)`, money.format(invoice.vatAmount), false],
    [`Total (${invoice.currency})`, money.format(invoice.total), true],
  ]
  for (const [label, value, strong] of totals) {
    textRight(label, labelRight, 10, strong ? bold : regular)
    textRight(value, colAmountRight, 10, strong ? bold : regular)
    y -= 16
  }

  // ── VOID stamp ──
  if (invoice.status === 'VOID') {
    for (const p of doc.getPages()) {
      p.drawText('VOID', {
        x: PAGE.width / 2 - 120,
        y: PAGE.height / 2 - 40,
        size: 110,
        font: bold,
        color: rgb(0.85, 0.1, 0.1),
        opacity: 0.25,
      })
    }
  }

  return Buffer.from(await doc.save())
}
