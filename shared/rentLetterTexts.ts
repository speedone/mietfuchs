// Eigene Texte im Schreiben einer Mieterhöhung (#793). Frei sind nur die Teile, die rechtlich nichts tragen: Betreff,
// Anrede, ein Absatz vor dem Verlangen (Einleitung), einer vor dem Gruß (Schluss) und der Gruß. Der Zusatzabsatz bleibt,
// wie er ist (wörtlich, ohne Platzhalter, nur je Schreiben). Fest stehen die Absätze, die das Verlangen tragen (§ 558a
// Abs. 1, § 558b Abs. 3, § 557b Abs. 3 BGB): Beträge und Monat, Begründung, Herleitung, qualifizierter Mietspiegel,
// Kappungsgrenze, Fristen, Stellplatz, Vorauszahlungen, Zustimmungserklärung; client/src/rentIncreaseLetter.ts.
//
// Eine Stelle für Server und Oberfläche, nach dem Muster des Anschreibens (shared/letter.ts): Bausteine, Platzhalter,
// Vorgaben, Prüfung, Ebenen und Einsetzen. Ebenen: Vorgabe von Mietfuchs, Vorlage für alle Objekte, Vorlage des Objekts,
// eigene Texte des Schreibens. Die Vorgaben ergeben Wort für Wort das Schreiben von vorher.
//
// **Leer**: Bei Betreff, Anrede und Gruß heißt ein leerer Text „die Ebene darüber“ (ein Brief ohne Betreff oder Gruß
// wäre keiner); `parseRentLetterTexts` macht daraus `null`. Bei Einleitung und Schluss heißt leer „weglassen“, auch über
// einer Vorlage, die einen Text hat.
import { LETTER_LINE_MAX, LETTER_PARAGRAPH_MAX, mergeTexts, normalizeText, parseTexts, resolveText, textProblems, type LetterTextBlock, type LetterTextField, type LetterTextSet } from './letterTextSet.ts'
import type { RentLetterBlock, RentLetterTexts } from './types.ts'

export type RentLetterBlockInfo = LetterTextBlock<RentLetterBlock>
export const RENT_LETTER_TEXT_MAX = LETTER_LINE_MAX
export const RENT_LETTER_PARAGRAPH_MAX = LETTER_PARAGRAPH_MAX

// In der Reihenfolge, in der sie im Schreiben stehen.
export const RENT_LETTER_BLOCKS: readonly RentLetterBlockInfo[] = [
  { id: 'subject', label: 'Betreff', when: 'fett über der Anrede', multiline: false, max: RENT_LETTER_TEXT_MAX },
  { id: 'salutation', label: 'Anrede', when: 'über dem ersten Absatz', multiline: false, max: RENT_LETTER_TEXT_MAX },
  { id: 'intro', label: 'Einleitung', when: 'als erster Absatz, vor dem Verlangen', multiline: true, max: RENT_LETTER_PARAGRAPH_MAX },
  { id: 'closing', label: 'Schluss', when: 'als letzter Absatz, nach dem Zusatzabsatz', multiline: true, max: RENT_LETTER_PARAGRAPH_MAX },
  { id: 'greeting', label: 'Gruß', when: 'über der Unterschrift', multiline: false, max: RENT_LETTER_TEXT_MAX },
]
export const RENT_LETTER_BLOCK_IDS: readonly RentLetterBlock[] = RENT_LETTER_BLOCKS.map((b) => b.id)
export const isRentLetterBlock = (x: unknown): x is RentLetterBlock => typeof x === 'string' && (RENT_LETTER_BLOCK_IDS as readonly string[]).includes(x)
export const rentBlockLabel = (b: RentLetterBlock): string => RENT_LETTER_BLOCKS.find((x) => x.id === b)?.label ?? b
// Bausteine, die leer „Vorgabe“ heißen; Einleitung und Schluss heißen leer „weglassen“.
export const RENT_LETTER_REQUIRED: readonly RentLetterBlock[] = ['subject', 'salutation', 'greeting']

export type RentLetterField = 'Art' | 'Anrede' | 'Mieter' | 'Wohnung' | 'Objekt' | 'BisherigeMiete' | 'NeueMiete' | 'AbMonat' | 'Vermieter' | 'Datum'
export type RentLetterFieldInfo = LetterTextField<RentLetterField, RentLetterBlock>
// Die feste Liste der Platzhalter; alle Werte stehen in der eingefrorenen Grundlage. `example` füllt die Vorschau der Vorlage.
export const RENT_LETTER_FIELDS: readonly RentLetterFieldInfo[] = [
  { id: 'Art', label: 'Art des Schreibens mit Vorschrift (der Betreff von Mietfuchs)', example: 'Mieterhöhungsverlangen nach § 558 BGB, Bitte um Zustimmung' },
  { id: 'Anrede', label: 'Anrede beim Mietverhältnis, sonst „Guten Tag {Mieter},“', example: 'Guten Tag Erika Mustermann,' },
  { id: 'Mieter', label: 'Empfänger des Schreibens', example: 'Erika Mustermann' },
  { id: 'Wohnung', label: 'Wohnung', example: 'EG links' },
  { id: 'Objekt', label: 'Anschrift des Objekts', example: 'Lindenweg 12, 12345 Musterstadt' },
  { id: 'BisherigeMiete', label: 'bisherige Miete im Monat, ohne Stellplatz und Vorauszahlungen (bei Inklusivmiete mit den enthaltenen Betriebskosten)', example: '500,00 €' },
  { id: 'NeueMiete', label: 'neue Miete im Monat, ohne Stellplatz und Vorauszahlungen (bei Inklusivmiete mit den enthaltenen Betriebskosten)', example: '550,00 €' },
  { id: 'AbMonat', label: 'Monat, ab dem die neue Miete gilt', example: 'März 2027' },
  { id: 'Vermieter', label: 'Name des Vermieters', example: 'Max Vermieter' },
  { id: 'Datum', label: 'Datum des Schreibens', example: '15.12.2026' },
]
export const SAMPLE_RENT_LETTER_VALUES = Object.fromEntries(RENT_LETTER_FIELDS.map((f) => [f.id, f.example])) as Record<RentLetterField, string>

// Die Vorgaben von Mietfuchs: `{Art}` ist der bisherige Betreff je Art, `{Anrede}` die bisherige Anrede.
export const DEFAULT_RENT_LETTER_TEXTS: Record<RentLetterBlock, string> = {
  subject: '{Art}',
  salutation: '{Anrede}',
  intro: '',
  closing: '',
  greeting: 'Mit freundlichen Grüßen',
}

// Prüfung, Einsetzen und Ebenen wie bei jedem Schreiben mit eigenen Texten (letterTextSet.ts).
export const RENT_LETTER_SET: LetterTextSet<RentLetterBlock, RentLetterField> = {
  blocks: RENT_LETTER_BLOCKS, fields: RENT_LETTER_FIELDS, required: RENT_LETTER_REQUIRED, defaults: DEFAULT_RENT_LETTER_TEXTS,
}
export const rentTemplateProblems = (block: RentLetterBlock, text: string): string[] => textProblems(RENT_LETTER_SET, block, text)
export const resolveRentTemplate = (text: string, values: Partial<Record<RentLetterField, string>>): string => resolveText(text, values)
export const mergeRentLetterTexts = (...layers: (RentLetterTexts | null | undefined)[]): Record<RentLetterBlock, string> => mergeTexts(RENT_LETTER_SET, ...layers)
export const parseRentLetterTexts = (input: unknown): ReturnType<typeof parseTexts<RentLetterBlock>> => parseTexts(RENT_LETTER_SET, input)

// Die eigenen Texte eines Schreibens (`letter.texts`), geprüft; je Problem ein Satz am Feld `texts.<Baustein>`. Was nicht
// gilt (kein Text, unbekannter Baustein, leer bei Betreff, Anrede und Gruß), fällt weg.
export function rentLetterOwnTexts(raw: unknown, problems: { field: string; text: string }[]): RentLetterTexts {
  const out: RentLetterTexts = {}
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const b of RENT_LETTER_BLOCK_IDS) {
    const value: unknown = Reflect.get(raw, b)
    if (typeof value !== 'string') continue
    const text = normalizeText(value)
    if (text === '' && RENT_LETTER_REQUIRED.includes(b)) continue
    const found = rentTemplateProblems(b, text)
    if (found.length > 0) problems.push({ field: `texts.${b}`, text: `${rentBlockLabel(b)}: ${found.join(' ')}` })
    else out[b] = text
  }
  return out
}
