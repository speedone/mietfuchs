// Freie Briefe (#1226), ohne DOM: aus den Texten mit Platzhaltern und einem Empfänger wird der fertige Brief. Briefkopf,
// Anschrift und Anrede wie bei den übrigen Schreiben (`frameOf`, rentLetter.ts). Was einem Empfänger fehlt, sagt das Fenster
// vor dem Druck (`letterGaps`); ein leerer Platzhalter druckt nie stillschweigend nichts.
import { EMPTY_FREE_LETTER, freeLetterSet } from '../../shared/freeLetter.ts'
import { entranceOf, unitAddress, type EffectiveLandlord, type EntranceUnit } from '../../shared/landlord.ts'
import { normalizeText, resolveText, textProblems } from '../../shared/letterTextSet.ts'
import type { FreeLetterAudience, FreeLetterBlock, FreeLetterContent, FreeLetterTexts } from '../../shared/types.ts'
import { fmtDate } from './api'
import type { Problem } from './formProblems'
import { frameOf } from './rentLetter'
import { formerAddressText } from './settlementReminder'
import type { Property, Tenancy } from './types'

export const FREE_LETTER_TERMINATION = 'Eine Kündigung des Mietverhältnisses braucht die schriftliche Form (§ 568 Abs. 1 BGB), in der Regel also Papier mit Ihrer eigenhändigen Unterschrift; eine PDF per E-Mail genügt nicht.'
export const FREE_LETTER_UNCHECKED = 'Mietfuchs prüft den Inhalt Ihres Briefs nicht.'

export type LetterRecipient = {
  key: string
  propertyId: string | null
  tenancyId: string
  name: string
  unitName: string
  // Was die Platzhalter einsetzen; ein leerer Wert fehlt und wird genannt
  values: Record<string, string>
  head: FreeLetterContent['head']
  signature: string
  // Fehlende Angaben unabhängig vom Text, je ein ganzer Satz
  gaps: string[]
}

export function tenantRecipient({ tenancy, unit, units, property, landlord, today }: {
  tenancy: Pick<Tenancy, 'id' | 'tenantName' | 'correspondenceAddress' | 'letterSalutation' | 'end'>
  unit: (EntranceUnit & { name: string }) | null
  units: readonly EntranceUnit[]
  property: Pick<Property, 'id' | 'name' | 'address'> | null
  landlord: EffectiveLandlord
  today: string
}): LetterRecipient {
  const frame = frameOf({ tenancy, property, unit, units, landlord, today })
  const unitName = unit && unit.name.trim() !== '-' ? unit.name.trim() : ''
  const former = formerAddressText(tenancy, unitName, today)
  return {
    key: tenancy.id, propertyId: property?.id ?? null, tenancyId: tenancy.id, name: tenancy.tenantName, unitName,
    values: {
      Anrede: frame.salutation, Name: tenancy.tenantName, Wohnung: unitName,
      Objekt: unitAddress(entranceOf(unit, units), property) || (property?.name ?? '').trim(), Datum: fmtDate(today),
    },
    head: frame.head, signature: frame.signature,
    gaps: frame.head.recipient.length < 2 ? ['Es ist keine Anschrift eingetragen; im Brief steht nur der Name.'] : former ? [former] : [],
  }
}

export const freeLetter = (texts: FreeLetterTexts, r: LetterRecipient): FreeLetterContent => {
  const get = (b: FreeLetterBlock): string => resolveText(normalizeText(texts[b]) || EMPTY_FREE_LETTER[b], r.values)
  return { head: r.head, subject: get('subject'), salutation: get('salutation'), body: get('body'), greeting: get('greeting'), signature: r.signature }
}

// Was diesem Empfänger für diesen Text fehlt.
export function letterGaps(texts: FreeLetterTexts, r: LetterRecipient): string[] {
  const used = new Set(Object.values(texts).flatMap((t) => [...t.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1] ?? '')))
  const empty = Object.entries(r.values).filter(([k, v]) => v.trim() === '' && used.has(k)).map(([k]) => `{${k}}`)
  return [...r.gaps, ...(empty.length > 0 ? [`Für ${empty.join(' und ')} ist nichts eingetragen; an dieser Stelle steht im Brief nichts.`] : [])]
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

export const sameTexts = (a: FreeLetterTexts, b: FreeLetterTexts): boolean => a.subject === b.subject && a.salutation === b.salutation && a.body === b.body && a.greeting === b.greeting
export const textsOf = (x: FreeLetterTexts): FreeLetterTexts => ({ subject: x.subject, salutation: x.salutation, body: x.body, greeting: x.greeting })
// Absätze des Texts: Eine Leerzeile trennt sie, ein einfacher Umbruch bleibt im Absatz.
export const letterParagraphs = (body: string): string[] => body.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p !== '')
