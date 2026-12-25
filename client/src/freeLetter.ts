// Freie Briefe (#1226), ohne DOM: aus den Texten mit Platzhaltern und einem Empfänger wird der fertige Brief. Briefkopf,
// Anschrift und Anrede wie bei den übrigen Schreiben (`frameOf`, rentLetter.ts). Was einem Empfänger fehlt, sagt das Fenster
// vor dem Druck (`letterGaps`); ein leerer Platzhalter druckt nie stillschweigend nichts.
import { EMPTY_FREE_LETTER, FREE_LETTER_NAME_MAX, freeLetterSet, type LetterSubject } from '../../shared/freeLetter.ts'
import { entranceOf, recipientLines, returnLine, unitAddress, type EffectiveLandlord, type EntranceUnit } from '../../shared/landlord.ts'
import { normalizeText, resolveText, textProblems } from '../../shared/letterTextSet.ts'
import type { Contractor, FreeLetterAudience, FreeLetterBlock, FreeLetterContent, FreeLetterTexts, WorkEntry } from '../../shared/types.ts'
import { isNonResidential, kindAt, type KindUnit } from '../../shared/unitKind.ts'
import { WORK_KIND_LABELS } from '../../shared/works.ts'
import { fmtDate } from './api'
import type { Problem } from './formProblems'
import { emptyFieldsText } from './letterTextsForm'
import { infoRows } from './letterView'
import { frameOf } from './rentLetter'
import { formerAddressText } from './settlementReminder'
import type { Property, Tenancy } from './types'

export const FREE_LETTER_TERMINATION = 'Eine Kündigung des Mietverhältnisses braucht die schriftliche Form (§ 568 Abs. 1 BGB), in der Regel also Papier mit Ihrer eigenhändigen Unterschrift; eine PDF per E-Mail genügt nicht.'
export const FREE_LETTER_UNCHECKED = 'Mietfuchs prüft den Inhalt Ihres Briefs nicht.'

export const FREE_LETTER_PLACE_NOTE = 'Der Platzhalter {Ort} nennt die Wohnung so, wie sie in den Stammdaten heißt. Steht dort der Name des Mieters, steht er auch im Brief.'

export type LetterRecipient = {
  key: string
  propertyId: string | null
  // Woran er in den Unterlagen hängt; ohne Objekt lässt er sich nicht ablegen
  subject: LetterSubject | null
  // Der Dienstleister, an den der Brief geht; der Server hält ihn am abgelegten Brief fest. Beim Mieter genügt `subject`.
  contractor?: string
  name: string
  unitName: string
  // Vermieteter Wohnraum (ohne gewählte Art ja): Nur dort gilt § 568 BGB
  residential: boolean
  // Was die Platzhalter einsetzen; ein leerer Wert fehlt und wird genannt
  values: Record<string, string>
  head: FreeLetterContent['head']
  signature: string
  // Fehlende Angaben unabhängig vom Text, je ein ganzer Satz
  gaps: string[]
}

export function tenantRecipient({ tenancy, unit, units, property, landlord, today }: {
  tenancy: Pick<Tenancy, 'id' | 'tenantName' | 'correspondenceAddress' | 'letterSalutation' | 'end'>
  unit: (EntranceUnit & KindUnit & { name: string }) | null
  units: readonly (EntranceUnit & KindUnit)[]
  property: Pick<Property, 'id' | 'name' | 'address'> | null
  landlord: EffectiveLandlord
  today: string
}): LetterRecipient {
  const frame = frameOf({ tenancy, property, unit, units, landlord, today })
  const unitName = unit && unit.name.trim() !== '-' ? unit.name.trim() : ''
  const former = formerAddressText(tenancy, unitName, today)
  return {
    key: tenancy.id, propertyId: property?.id ?? null, subject: { tenancyId: tenancy.id }, name: tenancy.tenantName, unitName,
    residential: !unit || !isNonResidential(kindAt(unit, today, unit.parentUnitId ? units.find((u) => u.id === unit.parentUnitId) : undefined)),
    values: {
      Anrede: frame.salutation, Name: tenancy.tenantName, Wohnung: unitName,
      Objekt: unitAddress(entranceOf(unit, units), property) || (property?.name ?? '').trim(), Datum: fmtDate(today),
    },
    head: frame.head, signature: frame.signature,
    gaps: frame.head.recipient.length < 2 ? ['Es ist keine Anschrift eingetragen; im Brief steht nur der Name.'] : former ? [former] : [],
  }
}

// Ein Dienstleister (#1228), mit `work` aus einer Arbeit heraus. Der Brief bekommt nichts über den Mieter zu sehen: Von Wohnung
// und Arbeit gehen nur Name, Anschrift, Tag, Art und Beschreibung hinein. Steht er nicht im Verzeichnis, fehlt die Anschrift.
export function contractorRecipient({ contractor, work, unit, units, property, landlord, invoiceNumbers, today }: {
  contractor: Pick<Contractor, 'name'> & Partial<Contractor>
  work: Pick<WorkEntry, 'id' | 'kind' | 'doneOn' | 'description'> | null
  unit: (EntranceUnit & { name: string }) | null
  units: readonly EntranceUnit[]
  property: Pick<Property, 'id' | 'name' | 'address'> | null
  landlord: EffectiveLandlord
  invoiceNumbers: readonly string[]
  today: string
}): LetterRecipient {
  const person = (contractor.contactPerson ?? '').trim()
  const number = (contractor.customerNumber ?? '').trim()
  const name = landlord.landlordName.trim()
  const back = returnLine(landlord, property)
  const [firm = contractor.name, ...address] = recipientLines(contractor.name, contractor.address ? { correspondenceAddress: contractor.address } : null, null)
  const rows = infoRows({ name, returnLine: back, address: landlord.landlordAddress, contact: landlord.landlordContact }, fmtDate(today))
  const unitName = unit && unit.name.trim() !== '-' ? unit.name.trim() : ''
  const place = unitAddress(entranceOf(unit, units), property) || (property?.name ?? '').trim()
  return {
    key: contractor.id ?? contractor.name, propertyId: property?.id ?? null, name: contractor.name, unitName: '', residential: false, contractor: contractor.name,
    subject: work ? { workId: work.id } : property ? { propertyId: property.id } : null,
    values: {
      Anrede: person ? `Guten Tag ${person},` : 'Guten Tag,', Firma: contractor.name, Ansprechpartner: person, Kundennummer: number, Datum: fmtDate(today),
      Arbeit: work ? WORK_KIND_LABELS[work.kind] : '', ArbeitAm: work ? fmtDate(work.doneOn) : '', Ort: work ? [unitName, place].filter(Boolean).join(', ') : '',
      Beschreibung: (work?.description ?? '').trim(), Rechnung: invoiceNumbers.join(', '),
    },
    head: {
      sender: name, senderAddress: landlord.landlordAddress, returnLine: back, recipient: [firm, ...(person ? [person] : []), ...address],
      // Vor dem Datum, das die Reihe schließt
      info: number ? [...rows.slice(0, -1), { label: 'Kundennummer', value: number }, ...rows.slice(-1)] : rows,
    },
    signature: name,
    gaps: address.length === 0 ? ['Es ist keine Anschrift eingetragen; im Brief steht nur der Name. Tragen Sie sie oben ein.'] : [],
  }
}

export const freeLetter = (texts: FreeLetterTexts, r: LetterRecipient): FreeLetterContent => {
  const get = (b: FreeLetterBlock): string => resolveText(normalizeText(texts[b]) || EMPTY_FREE_LETTER[b], r.values)
  return { head: r.head, subject: get('subject'), salutation: get('salutation'), body: get('body'), greeting: get('greeting'), signature: r.signature }
}

// Was diesem Empfänger für diesen Text fehlt.
export function letterGaps(texts: FreeLetterTexts, r: LetterRecipient): string[] {
  const empty = emptyFieldsText(Object.values(texts), r.values, 'im Brief')
  return empty === null ? r.gaps : [...r.gaps, empty]
}

// Was vor dem Druck oder Speichern am Text nicht stimmt, am Feld `texts.<Baustein>`.
export function freeLetterProblems(audience: FreeLetterAudience, texts: FreeLetterTexts, forPrint = true): Problem<string>[] {
  const set = freeLetterSet(audience)
  return set.blocks.flatMap(({ id, label }) => {
    const text = normalizeText(texts[id])
    if (text === '' && (id === 'body' || (id === 'subject' && forPrint))) {
      const missing = id === 'body' ? 'Bitte schreiben Sie einen Text.' : 'Bitte geben Sie einen Betreff an.'
      return [{ field: `texts.${id}`, short: missing, text: `${label}: ${missing}` }]
    }
    const found = textProblems(set, id, text)
    return found.length > 0 ? [{ field: `texts.${id}`, short: found[0], text: `${label}: ${found.join(' ')}` }] : []
  })
}

// Was vor dem Speichern als Vorlage nicht stimmt, dazu der Name am Feld `name`
export const templateProblems = (audience: FreeLetterAudience, name: string, texts: FreeLetterTexts): Problem<string>[] => [
  ...(name.trim() === '' ? [{ field: 'name', short: 'Bitte geben Sie der Vorlage einen Namen.', text: 'Name der Vorlage: Bitte geben Sie der Vorlage einen Namen.' }] : []),
  ...freeLetterProblems(audience, texts, false),
]

// Der Name einer Kopie, den es unter `taken` noch nicht gibt: „Termin (Kopie)“, „Termin (Kopie 2)“
export function copyName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((t) => t.toLowerCase()))
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? ' (Kopie)' : ` (Kopie ${n})`
    const next = `${name.slice(0, FREE_LETTER_NAME_MAX - suffix.length).trimEnd()}${suffix}`
    if (!used.has(next.toLowerCase())) return next
  }
}

// Eine Vorlage ohne Empfänger (#1309): mit den Beispielwerten der Platzhalter
export const sampleLetter = (audience: FreeLetterAudience, texts: FreeLetterTexts, signature: string): FreeLetterContent => freeLetter(texts, {
  key: 'beispiel', propertyId: null, subject: null, name: '', unitName: '', residential: false, gaps: [], signature,
  head: { sender: signature, senderAddress: '', returnLine: '', recipient: [], info: [] },
  values: Object.fromEntries(freeLetterSet(audience).fields.map((f) => [f.id, f.example])),
})

export const sameTexts = (a: FreeLetterTexts, b: FreeLetterTexts): boolean => a.subject === b.subject && a.salutation === b.salutation && a.body === b.body && a.greeting === b.greeting
export const textsOf = (x: FreeLetterTexts): FreeLetterTexts => ({ subject: x.subject, salutation: x.salutation, body: x.body, greeting: x.greeting })
// Absätze des Texts: Eine Leerzeile trennt sie, ein einfacher Umbruch bleibt im Absatz.
export const letterParagraphs = (body: string): string[] => body.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p !== '')
