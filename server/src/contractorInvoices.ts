// Anschriften aus vorhandenen Rechnungen (#1277), ohne KI: zu jedem Namen aus „Schon erfasst“ und zu jedem Dienstleister ohne
// Anschrift, was seine E-Rechnungen als Verkäufer nennen (BG-5). Gespeichert wird davon nichts: Die Rechnung selbst ist die
// Quelle, und sie liegt noch da. Eine XML-Datei liest der Server; ein PDF öffnet der Browser und schickt das XML daraus
// (POST /api/contractors/e-invoice-address).
import fs from 'node:fs'
import path from 'node:path'
import { isNotNull } from 'drizzle-orm'
import { contractorKey, contractorProblem } from '../../shared/contractors.ts'
import { INVOICES_PER_NAME, newestFirst, type ContractorInvoices } from '../../shared/contractorAddress.ts'
import type { EInvoiceAddress } from '../../shared/types.ts'
import type { Database } from './db/client.ts'
import { readContractorList } from './db/contractors.ts'
import { assessments, costItems } from './db/schema.ts'
import { uploadRows } from './db/uploads.ts'
import { viewEInvoice } from './eInvoice/index.ts'
import { mimeTypeOf } from './uploads.ts'

// In einer Zeile wie im Formular: „Werkstraße 7, 12345 Musterstadt“, das Land nur im Ausland. `null`, wenn weder Straße noch
// Postleitzahl dasteht (nur „DE“ ist keine Anschrift) oder der Text nicht ins Feld passt.
export function eInvoiceAddressText(a: EInvoiceAddress | null): string | null {
  if (!a || (a.lines.length === 0 && a.postcode === null)) return null
  const city = [a.postcode, a.city].filter(Boolean).join(' ')
  const country = a.country !== null && a.country.toUpperCase() !== 'DE' ? a.country.toUpperCase() : null
  const text = [...a.lines, city, country].filter(Boolean).join(', ').replace(/\p{C}/gu, ' ').replace(/\s+/g, ' ').trim()
  return text === '' || contractorProblem('address', text) !== null ? null : text
}
export type SellerAddress = { address: string; date: string | null; seller: string | null }
// Der Verkäufer, nie der Käufer: Ohne seine Anschrift gibt es keine. Auch eine E-Rechnung, die Mietfuchs nicht in die Kosten
// übernimmt (Profil MINIMUM, Abschlagsrechnung), nennt sie.
export function sellerAddressOf(xml: Buffer): SellerAddress | null {
  const invoice = viewEInvoice(xml)?.invoice
  const address = invoice ? eInvoiceAddressText(invoice.sellerAddress) : null
  return invoice && address !== null ? { address, date: invoice.issueDate, seller: invoice.seller } : null
}

// Ein Beleg wird nie überschrieben; Größe und Zeit stehen im Schlüssel, falls ein Backup eine andere Datei unter dem Namen
// zurückbringt. Gemerkt wird, damit der Reiter nicht bei jedem Öffnen Hunderte XML-Dateien liest.
const known = new Map<string, SellerAddress | null>()
const KNOWN_MAX = 5000
async function readStored(uploadDir: string, file: string): Promise<SellerAddress | null> {
  if (path.basename(file) !== file) return null
  const full = path.join(uploadDir, file)
  try {
    const stat = await fs.promises.stat(full)
    const key = `${full}|${stat.size}|${stat.mtimeMs}`
    const seen = known.get(key)
    if (seen !== undefined) return seen
    const found = sellerAddressOf(await fs.promises.readFile(full))
    if (known.size >= KNOWN_MAX) known.clear()
    known.set(key, found)
    return found
  } catch {
    return null
  }
}

const extension = (file: string): string => path.extname(file).toLowerCase()

export async function contractorInvoices(db: Database, uploadDir: string): Promise<ContractorInvoices[]> {
  const list = await readContractorList(db)
  const wanted = [
    ...list.contractors.filter((c) => c.address === null).map((c) => ({ name: c.name, contractorId: c.id as string | null })),
    ...[...list.suggestions, ...list.vendors].map((name) => ({ name, contractorId: null })),
  ]
  const stored = await uploadRows(db)
  const files = new Map<string, Map<string, { file: string; date: string | null; eInvoice: boolean }>>()
  const add = (vendor: string | null, file: string | null | undefined, date: string | null, eInvoice: boolean) => {
    if (!vendor || !file) return
    const key = contractorKey(vendor)
    const of = files.get(key) ?? new Map()
    const before = of.get(file)
    of.set(file, { file, date: before?.date ?? date ?? stored.get(file)?.invoiceDate ?? null, eInvoice: eInvoice || before?.eInvoice === true })
    files.set(key, of)
  }
  // Der Name kann an der Position berichtigt sein; beide führen zur selben Rechnung
  const read = await db.select({ file: assessments.file, vendor: assessments.vendor, date: assessments.invoiceDate, source: assessments.source }).from(assessments)
  const sources = new Map(read.map((a) => [a.file, a]))
  for (const a of read) add(a.vendor, a.file, a.date, a.source === 'e-rechnung')
  for (const c of await db.selectDistinct({ vendor: costItems.vendor, file: costItems.invoiceFile }).from(costItems).where(isNotNull(costItems.invoiceFile))) {
    const a = sources.get(c.file ?? '')
    add(c.vendor, c.file, a?.date ?? null, a?.source === 'e-rechnung')
  }

  const out: ContractorInvoices[] = []
  for (const { name, contractorId } of wanted) {
    const key = contractorKey(name)
    const own = newestFirst([...files.get(key)?.values() ?? []])
    if (own.length === 0) continue
    const recent = own.filter((f) => extension(f.file) === '.xml' || (extension(f.file) === '.pdf' && f.eInvoice)).slice(0, INVOICES_PER_NAME)
    const addresses: ContractorInvoices['addresses'] = []
    for (const f of recent) {
      if (extension(f.file) !== '.xml') continue
      const found = await readStored(uploadDir, f.file)
      if (found) addresses.push({ address: found.address, date: found.date ?? f.date, file: f.file, seller: found.seller })
    }
    const readable = own.map((f) => ({ file: f.file, date: f.date, mimeType: mimeTypeOf(f.file) })).find((f) => f.mimeType === 'application/pdf' || f.mimeType.startsWith('image/'))
    out.push({ key, name, contractorId, addresses, pdfs: recent.filter((f) => extension(f.file) === '.pdf').map(({ file, date }) => ({ file, date })), receipt: readable ?? null })
  }
  return out
}
