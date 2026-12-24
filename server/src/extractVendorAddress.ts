// Die Anschrift des Rechnungsstellers per KI lesen (#1277): ein eigener Schritt, nur auf Knopfdruck und nur für die gewählten
// Belege. Bewusst kein Feld in der Auswertung der Rechnung (extract.ts): Jedes weitere Feld dort kann die Beträge
// verschlechtern, und die Anschrift braucht nur, wer ein Verzeichnis führt.
//
// Ein Modell verwechselt Aussteller und Empfänger oder erfindet eine passende Anschrift. Deshalb fragt das Schema beide
// getrennt ab, und danach entscheidet Mietfuchs: Was nicht im Text der Rechnung steht, was dem Empfänger gehört oder dem
// Vermieter und seinen Objekten, fällt weg. Bei einem Foto oder Scan fehlt der Text zum Vergleich; das sagt `image`.
import { contractorProblem } from '../../shared/contractors.ts'
import { addressKey, addressWords, mentions } from '../../shared/contractorAddress.ts'
import type { AiSettings } from '../../shared/types.ts'
import { ask, documentMaterial, type AskOptions } from './extract.ts'
import type { JsonSchema, ProviderImage } from './ai/index.ts'

const PARTY = {
  type: 'object',
  properties: {
    name: { type: ['string', 'null'] }, street: { type: ['string', 'null'] }, postcode: { type: ['string', 'null'] }, city: { type: ['string', 'null'] },
  },
  required: ['name', 'street', 'postcode', 'city'],
}
export const VENDOR_ADDRESS_SCHEMA: JsonSchema = { type: 'object', properties: { issuer: PARTY, recipient: PARTY }, required: ['issuer', 'recipient'] }
const PROMPT = `Lies aus einer deutschen Rechnung zwei Anschriften ab.
- issuer: die Firma oder Person, die die Rechnung GESTELLT hat und das Geld bekommt. Ihre Anschrift steht meist im Briefkopf, in der kleinen Zeile über dem Anschriftenfeld oder in der Fußzeile.
- recipient: wer die Rechnung BEKOMMT, also der Empfänger im Anschriftenfeld.
Je Anschrift: name, street (Straße mit Hausnummer oder Postfach), postcode (Postleitzahl), city (Ort).
Schreibe alles genau so ab, wie es dasteht. Steht etwas nicht auf der Rechnung, gib null an. Erfinde nichts, und nimm für issuer nie die Anschrift des Empfängers oder des Hauses, für das die Rechnung gilt.`

type Party = { name: string | null; street: string | null; postcode: string | null; city: string | null }
const text = (v: unknown): string | null => (typeof v === 'string' ? v.replace(/\p{C}/gu, ' ').replace(/\s+/g, ' ').trim() || null : null)
function partyOf(v: unknown): Party {
  const o = v !== null && typeof v === 'object' ? v as Record<string, unknown> : {}
  // Eine Postleitzahl als Zahl hat ihre führende Null verloren
  const postcode = typeof o.postcode === 'number' && Number.isInteger(o.postcode) && o.postcode > 0 ? String(o.postcode).padStart(5, '0') : text(o.postcode)
  return { name: text(o.name), street: text(o.street), postcode, city: text(o.city) }
}

// `issuer`: wen das Modell als Aussteller nennt; die Oberfläche zeigt ihn, wenn er anders heißt. `reason`: warum es keinen
// Vorschlag gibt.
export type VendorAddressResult = { address: string | null; issuer: string | null; image: boolean; reason: string | null }

// `source`: die Textebene der Rechnung, `null` bei Foto und Scan. `own`: Anschriften des Vermieters und seiner Objekte.
export function vendorAddressFrom(answer: Record<string, unknown>, source: string | null, own: readonly string[]): VendorAddressResult {
  const issuer = partyOf(answer.issuer)
  const recipient = partyOf(answer.recipient)
  const none = (reason: string): VendorAddressResult => ({ address: null, issuer: issuer.name, image: source === null, reason })
  if (!issuer.street || !issuer.postcode || !issuer.city) return none('Die KI hat auf der Rechnung keine vollständige Anschrift gefunden.')
  const street = addressKey(issuer.street)
  if (street === '' || !/^(?:[A-Z]{1,2}-)?\d{4,5}$/.test(issuer.postcode)) return none('Die KI hat auf der Rechnung keine vollständige Anschrift gefunden.')
  if (source !== null) {
    const all = addressKey(source)
    if (![issuer.street, issuer.postcode, issuer.city].every((part) => mentions(all, part))) return none('Die gelesene Anschrift steht so nicht auf der Rechnung.')
  }
  const postcode = addressKey(issuer.postcode)
  if (recipient.street !== null && addressKey(recipient.street) === street && (recipient.postcode === null || addressKey(recipient.postcode) === postcode)) return none('Die KI hat statt des Ausstellers den Empfänger der Rechnung gelesen.')
  // Eine eigene Anschrift ohne Postleitzahl zählt schon mit der Straße
  // „Am Hang 3-5“ und „Erika Mustermann Am Hang 3 54321 Dorf“ nennen „Am Hang 3“ auch; verglichen wird mit Wortgrenzen
  const words = addressWords(issuer.street)
  const mine = own.some((o) => (o.split(/[,;\n]|(?=\b\d{4,5}\b)/).some((part) => addressKey(part) === street) || addressWords(o).includes(words)) && (mentions(addressKey(o), postcode) || !/\b\d{4,5}\b/.test(o)))
  if (mine) return none('Die KI hat Ihre eigene Anschrift oder die eines Ihrer Häuser gelesen, nicht die des Ausstellers.')
  const address = `${issuer.street}, ${issuer.postcode} ${issuer.city}`
  if (contractorProblem('address', address) !== null) return none('Die gelesene Anschrift ist zu lang.')
  return { address, issuer: issuer.name, image: source === null, reason: null }
}

export async function extractVendorAddress(
  filePath: string, mimetype: string, settings: { ai: AiSettings },
  { pdfText = '', pages = [], own, ...options }: { pdfText?: string; pages?: ProviderImage[]; own: readonly string[] } & AskOptions,
): Promise<VendorAddressResult> {
  const { suffix, images } = documentMaterial(filePath, mimetype, { pdfText, pages }, { text: 'RECHNUNGSTEXT', noun: 'Die Rechnung' })
  const answer = await ask(settings, 'vendorAddress', { prompt: PROMPT + suffix, images, schema: VENDOR_ADDRESS_SCHEMA }, options)
  return vendorAddressFrom(answer, images.length > 0 ? null : pdfText, own)
}
