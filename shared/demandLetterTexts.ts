// Eigene Texte in Zahlungserinnerungen und im Schreiben zur Forderung (#1225), nach dem Muster der Mieterhöhung
// (rentLetterTexts.ts); Prüfung, Einsetzen und Ebenen in letterTextSet.ts. Frei sind Betreff, Anrede, ein Absatz vor der
// Aufstellung, Schluss, Gruß und Verwendungszweck. Fest bleiben der Satz mit dem Stand, Tabelle, Beträge, Zahlungsziel und
// Bankverbindung. Die Vorgaben ergeben Wort für Wort das Schreiben ohne eigene Texte.
import { EPC_PURPOSE_MAX, epcText } from './epcQr.ts'
import { LETTER_LINE_MAX, LETTER_PARAGRAPH_MAX, mergeTexts, parseTexts, sampleValues, textProblems, type LetterTextBlock, type LetterTextField, type LetterTexts, type LetterTextSet, type LetterTextTemplates } from './letterTextSet.ts'
import type { DemandLetterBlock, DemandLetterKind } from './types.ts'

export const DEMAND_LETTER_KINDS: readonly { id: DemandLetterKind; label: string }[] = [
  { id: 'rentReminder', label: 'Zahlungserinnerung zur Miete' },
  { id: 'settlementReminder', label: 'Zahlungserinnerung zur Nachzahlung' },
  { id: 'claimStatement', label: 'Schreiben zur Forderung' },
  { id: 'claimReminder', label: 'Zahlungserinnerung zur Forderung' },
]
export const isDemandLetterKind = (x: unknown): x is DemandLetterKind => DEMAND_LETTER_KINDS.some((k) => k.id === x)
export const demandLetterLabel = (kind: DemandLetterKind): string => DEMAND_LETTER_KINDS.find((k) => k.id === kind)?.label ?? kind

export type DemandLetterField = 'Betreff' | 'Anrede' | 'Mieter' | 'Wohnung' | 'Objekt' | 'Forderung' | 'Betrag' | 'ZahlenBis' | 'Datum' | 'Vermieter' | 'Zweck' | 'Nummer'
export type DemandLetterTexts = LetterTexts<DemandLetterBlock>
export type DemandLetterTemplates = LetterTextTemplates<DemandLetterBlock>
export type DemandLetterSet = LetterTextSet<DemandLetterBlock, DemandLetterField>

// In der Reihenfolge, in der sie im Schreiben stehen.
const BLOCKS: readonly LetterTextBlock<DemandLetterBlock>[] = [
  { id: 'subject', label: 'Betreff', when: 'fett über der Anrede', multiline: true, max: LETTER_LINE_MAX },
  { id: 'salutation', label: 'Anrede', when: 'über dem ersten Absatz', multiline: false, max: LETTER_LINE_MAX },
  { id: 'intro', label: 'Einleitung', when: 'als erster Absatz, vor dem Satz mit dem Stand', multiline: true, max: LETTER_PARAGRAPH_MAX },
  { id: 'purpose', label: 'Verwendungszweck', when: 'in der Bitte um Zahlung und im QR-Code', multiline: false, max: EPC_PURPOSE_MAX },
  { id: 'closing', label: 'Schluss', when: 'als letzter Absatz vor dem Gruß', multiline: true, max: LETTER_PARAGRAPH_MAX },
  { id: 'greeting', label: 'Gruß', when: 'über der Unterschrift', multiline: false, max: LETTER_LINE_MAX },
]
const REQUIRED: readonly DemandLetterBlock[] = ['subject', 'salutation', 'purpose', 'greeting']

const CLOSING: Record<DemandLetterKind, string> = {
  rentReminder: 'Haben Sie den Betrag in den letzten Tagen schon gezahlt, ist dieses Schreiben damit erledigt. Fehlt hier eine Zahlung, geben Sie bitte kurz Bescheid.',
  settlementReminder: 'Haben Sie den Betrag in den letzten Tagen schon überwiesen, ist dieses Schreiben damit erledigt. Bei Fragen zur Abrechnung melden Sie sich bitte.',
  claimStatement: 'Haben Sie Fragen zu dieser Aufstellung oder fehlt hier eine Zahlung, geben Sie bitte kurz Bescheid.',
  claimReminder: 'Haben Sie den Betrag in den letzten Tagen schon gezahlt, ist dieses Schreiben damit erledigt. Fehlt hier eine Zahlung, geben Sie bitte kurz Bescheid.',
}
type Sample = { subject: string; claim: string; purpose: string }
const SAMPLES: Record<DemandLetterKind, Sample> = {
  rentReminder: { subject: 'Zahlungserinnerung: Miete', claim: 'Miete', purpose: 'Miete, EG links' },
  settlementReminder: { subject: 'Zahlungserinnerung: Nachzahlung aus der Abrechnung 2025', claim: 'Abrechnung 2025', purpose: 'Abrechnung 2025, EG links' },
  claimStatement: { subject: 'Forderung: Schaden: Glastür vom 02.11.2026', claim: 'Schaden: Glastür vom 02.11.2026', purpose: 'Schaden: Glastür vom 02.11.2026, EG links' },
  claimReminder: { subject: 'Zahlungserinnerung: Schaden: Glastür vom 02.11.2026', claim: 'Schaden: Glastür vom 02.11.2026', purpose: 'Schaden: Glastür vom 02.11.2026, EG links' },
}
const fields = (s: Sample): readonly LetterTextField<DemandLetterField, DemandLetterBlock>[] => [
  { id: 'Betreff', label: 'der Betreff von Mietfuchs mit Wohnung und Anschrift', example: `${s.subject}\nEG links, Lindenweg 12, 12345 Musterstadt`, only: ['subject'] },
  { id: 'Anrede', label: 'Anrede beim Mietverhältnis, sonst „Guten Tag {Mieter},“', example: 'Guten Tag Erika Mustermann,', only: ['salutation'] },
  { id: 'Zweck', label: 'der Verwendungszweck von Mietfuchs', example: s.purpose, only: ['purpose'] },
  { id: 'Mieter', label: 'Name des Mieters', example: 'Erika Mustermann' },
  { id: 'Wohnung', label: 'Wohnung', example: 'EG links' },
  { id: 'Objekt', label: 'Anschrift des Objekts', example: 'Lindenweg 12, 12345 Musterstadt' },
  { id: 'Forderung', label: 'worum es geht: Miete, Abrechnung oder die Forderung mit Tag', example: s.claim },
  { id: 'Betrag', label: 'Betrag, um dessen Zahlung das Schreiben bittet', example: '180,00 €' },
  { id: 'ZahlenBis', label: 'Tag, bis zu dem der Betrag eingehen soll', example: '15.01.2027' },
  { id: 'Datum', label: 'Datum des Schreibens', example: '30.12.2026' },
  { id: 'Vermieter', label: 'Name des Vermieters', example: 'Max Vermieter' },
]

// #1250, nur bei Forderungen; mehrere mit Komma
const NUMBER_FIELD: LetterTextField<DemandLetterField, DemandLetterBlock> = { id: 'Nummer', label: 'Nummer der Forderung, wenn sie eine hat', example: 'F-20261230-101500' }

// Woran der Kontoauszug eine Zahlung zuordnet: Forderung und Abrechnung am Zweck von Mietfuchs, die Miete an IBAN und Betrag.
// Eigene Worte sind erlaubt, dann gilt die Zahlung als gewöhnliche; der Satz am Feld sagt es vorher. Nur „Kaution“ geht nicht:
// Daraus macht der Kontoauszug den Vorschlag einer Kaution (server/src/bank/match.ts), also einen falschen.
export const PURPOSE_NOTE = 'Nur am unveränderten {Zweck} erkennt der Kontoauszug, wofür gezahlt wurde. Schreiben Sie ihn um, gilt die Zahlung dort als gewöhnliche, und Sie ordnen sie selbst zu.'
const purposeRules = (text: string): string[] => (/kaution/i.test(text) ? ['Bitte ohne das Wort „Kaution“: Der Kontoauszug würde die Zahlung sonst als Kaution vorschlagen.'] : [])

export const DEMAND_LETTER_SETS = Object.fromEntries(DEMAND_LETTER_KINDS.map(({ id: kind }) => {
  const own = [...fields(SAMPLES[kind]), ...(kind === 'claimStatement' || kind === 'claimReminder' ? [NUMBER_FIELD] : [])]
  const set: DemandLetterSet = {
    blocks: kind === 'rentReminder' ? BLOCKS : BLOCKS.map((b) => (b.id === 'purpose' ? { ...b, note: PURPOSE_NOTE } : b)), fields: own, required: REQUIRED,
    defaults: { subject: '{Betreff}', salutation: '{Anrede}', intro: '', purpose: '{Zweck}', closing: CLOSING[kind], greeting: 'Mit freundlichen Grüßen' },
    shown: (block, text) => (block === 'purpose' ? epcText(text) : text),
    check: (block, text) => (block === 'purpose' ? purposeRules(text) : []),
  }
  return [kind, set]
})) as Record<DemandLetterKind, DemandLetterSet>

export const demandSampleValues = (kind: DemandLetterKind): Record<DemandLetterField, string> => sampleValues(DEMAND_LETTER_SETS[kind])
export const demandTemplateProblems = (kind: DemandLetterKind, block: DemandLetterBlock, text: string): string[] => textProblems(DEMAND_LETTER_SETS[kind], block, text)
export const mergeDemandLetterTexts = (kind: DemandLetterKind, ...layers: (DemandLetterTexts | null | undefined)[]): Record<DemandLetterBlock, string> => mergeTexts(DEMAND_LETTER_SETS[kind], ...layers)
export const parseDemandLetterTexts = (kind: DemandLetterKind, input: unknown): ReturnType<typeof parseTexts<DemandLetterBlock>> => parseTexts(DEMAND_LETTER_SETS[kind], input)
