// Der eine Eingang für die E-Rechnung (#189): Bytes hinein, Vorschlag oder Begründung heraus.
// Entwurf: docs/superpowers/specs/2026-11-09-e-rechnung-design.md
//
// - `none`: keine E-Rechnung (oder kein XML). Der Beleg geht den bisherigen Weg.
// - `refused`: eine E-Rechnung, die nicht übernommen wird; der Satz sagt warum. Bisheriger Weg.
// - `read`: der Vorschlag als `RawExtraction` für normalizeAmounts/toExtraction, dazu je
//   Position, ob der Lohnanteil nur vorgeschlagen ist, ihre enthaltene Umsatzsteuer (#316), ihr eigener
//   Leistungszeitraum (#1033), die Notizen aus check.ts und BT-1.

import type { RawExtraction } from '../invoiceAmounts.ts'
import type { EInvoiceView } from './model.ts'
import { decodeXml } from '../xml.ts'
import { checkEInvoice } from './check.ts'
import { detectEInvoice, eInvoiceSyntaxOf, E_INVOICE_MAX_BYTES } from './detect.ts'
import { readModel } from './read.ts'
import { toRawExtraction, type PositionInputVat, type PositionService } from './toRaw.ts'

export type EInvoiceResult =
  | { kind: 'none' }
  | { kind: 'refused', reason: string }
  | { kind: 'read', raw: RawExtraction, laborGuessed: boolean[], inputVat: PositionInputVat[], service: PositionService[], notes: string[], invoiceNumber: string | null }

// Eingebettete Anhänge (BG-24: UBL `EmbeddedDocumentBinaryObject`, CII `AttachmentBinaryObject`) sind
// base64 und können Megabytes groß sein; gelesen wird nichts davon. Ausgeschnitten wird nur der Text
// bis zum nächsten `<`, auch in CDATA, also nie Markup: Eine Dokumenttyp-Erklärung bleibt sichtbar und wird abgelehnt.
// So dauert eine XRechnung mit 24 MB Anhang Millisekunden statt Sekunden, in denen der Server stünde.
// `[^<>]` und nicht `[^>]`: Sonst liefe jeder Anfang eines Elements ohne `>` bis ans Ende der Datei, zusammen quadratisch
// (0,9 MB kaputtes XML hielten den Server 40 s an, #1247). Ein `<` steht in gültigem XML nie in einem Element.
function withoutAttachments(xml: string): string {
  return xml.replace(/(<(?:[\w.-]+:)?(?:EmbeddedDocumentBinaryObject|AttachmentBinaryObject)\b[^<>]*>)[^<]*(?:<!\[CDATA\[[^<\]]*\]\]>[^<]*)*/g, '$1')
}

// Was ohne Anhänge übrig bleibt, liest der Parser am Stück, und solange steht der ganze Server (24 MB Elemente: 10 s, #1247).
// Die Zeit hängt an der Zahl der Elemente und Attribute, nicht an der Verschachtelung. Beide Grenzen liegen weit über jeder
// Rechnung: Sie reichen für weit über tausend Positionen.
const MAX_CONTENT = 5 * 1024 * 1024
const MAX_MARKS = 200_000
function tooMuch(xml: string): boolean {
  if (xml.length > MAX_CONTENT) return true
  let marks = 0
  for (let i = 0; i < xml.length; i++) {
    const c = xml.charCodeAt(i)
    if ((c === 0x3c || c === 0x3d) && ++marks > MAX_MARKS) return true
  }
  return false
}

// Das XML, aufbereitet zum Erkennen: `null`, wenn es kein XML ist oder zu groß.
function xmlOf(data: Buffer): string | null {
  if (data.length > E_INVOICE_MAX_BYTES) return null
  const decoded = decodeXml(data)
  if ('problem' in decoded) return null
  // Was nicht wie XML anfängt, ist keine E-Rechnung.
  // `\s` umfasst das Byte-Order-Mark. Zweimal `\s*` hintereinander liefe über lauter Leerraum quadratisch (#1247)
  if (!/^\s*</.test(decoded.xml)) return null
  return withoutAttachments(decoded.xml)
}

// Darf eine reine XML-Datei als Beleg liegen bleiben (#189, PR 3)? Nur eine E-Rechnung (UBL oder CII, ohne
// Dokumenttyp-Erklärung, höchstens 25 MB), auch eine, die Mietfuchs nicht übernimmt. Wirft nie.
export function isEInvoiceDocument(data: Buffer): boolean {
  try {
    const xml = xmlOf(data)
    return xml !== null && !tooMuch(xml) && eInvoiceSyntaxOf(xml) !== null
  } catch {
    return false
  }
}

// Die Rechnungsansicht einer reinen XML-Datei (GET /api/e-invoice/:file): das Modell, die Hinweise und, wenn sie nicht
// übernommen wird, warum. Auch eine nicht übernommene E-Rechnung (MINIMUM, Abschlagsrechnung) wird gezeigt; sie ist der
// Beleg. `null`: keine E-Rechnung. Wirft nie.
export function viewEInvoice(data: Buffer): EInvoiceView | null {
  try {
    const xml = xmlOf(data)
    const syntax = xml === null || tooMuch(xml) ? null : eInvoiceSyntaxOf(xml)
    if (xml === null || syntax === null) return null
    const invoice = readModel(xml, syntax)
    const found = detectEInvoice(xml)
    const checked = checkEInvoice(invoice)
    const refusal = found !== null && 'refused' in found ? found.refused : 'refused' in checked ? checked.refused : null
    return { invoice, notes: 'notes' in checked ? checked.notes : [], refusal }
  } catch {
    return null
  }
}

// Wirft nie: Eine Datei von außen ist im schlimmsten Fall „nicht übernommen“.
export function readEInvoice(data: Buffer): EInvoiceResult {
  try {
    return readUnguarded(data)
  } catch {
    return { kind: 'refused', reason: 'Die E-Rechnung ließ sich nicht lesen.' }
  }
}

function readUnguarded(data: Buffer): EInvoiceResult {
  if (data.length > E_INVOICE_MAX_BYTES) return { kind: 'refused', reason: 'Die E-Rechnung ist größer als 25 MB; Mietfuchs liest sie nicht.' }
  const xml = xmlOf(data)
  if (xml === null) return { kind: 'none' }
  if (tooMuch(xml)) return { kind: 'refused', reason: 'Die Datei enthält auch ohne Anhänge zu viele Daten für eine Rechnung; Mietfuchs liest sie nicht.' }
  const found = detectEInvoice(xml)
  if (found === null) return { kind: 'none' }
  if ('refused' in found) return { kind: 'refused', reason: found.refused }
  const inv = readModel(xml, found.syntax)
  const checked = checkEInvoice(inv)
  if ('refused' in checked) return { kind: 'refused', reason: checked.refused }
  const { raw, laborGuessed, inputVat, service } = toRawExtraction(inv)
  return { kind: 'read', raw, laborGuessed, inputVat, service, notes: checked.notes, invoiceNumber: inv.number }
}
