// Eigene Texte im Schreiben einer Mieterhöhung (#793): Formularlogik ohne DOM. Regeln, Platzhalter und Vorgaben stehen in
// shared/rentLetterTexts.ts. Im Fenster der Mieterhöhung gilt je Baustein, was die Vorlagen ergeben (`base`), darüber die
// eigenen Texte nur für dieses Schreiben (`own`, `null` heißt „keiner“). In der Vorlage (Einstellungen, Objekt) ist
// `own` die eigene Zeile dieser Ebene, `base` die Ebenen darunter.
import type { RentIncreaseKind, RentLetterBlock, RentLetterTemplates, RentLetterTexts } from './types'
import type { Problem } from './formProblems'
import { RENT_LETTER_BLOCK_IDS, RENT_LETTER_REQUIRED, rentBlockLabel, rentTemplateProblems, type RentLetterField } from '../../shared/rentLetterTexts.ts'
import { salutationOf } from '../../shared/letter.ts'
import { RENT_LETTER_KIND_SUBJECT } from './rentIncreaseLetter'
import { fmtDate, fmtEuro } from './api'
import { monthLabel } from './monthText'

export type RentOwnTexts = Record<RentLetterBlock, string | null>
export type RentTextLevel = 'own' | 'property' | 'installation' | 'default'
export type RentTextLayers = { installation: RentLetterTexts; property: RentLetterTexts | null }

export const emptyRentTexts = (): RentOwnTexts => ({ subject: null, salutation: null, intro: null, closing: null, greeting: null })

// Aus einer gespeicherten Vorlage (fehlender Baustein: keiner) der Stand des Formulars.
export const ownRentTextsOf = (saved: RentLetterTexts | null | undefined): RentOwnTexts => {
  const out = emptyRentTexts()
  for (const b of RENT_LETTER_BLOCK_IDS) out[b] = saved?.[b] ?? null
  return out
}

// Ein eigener Text zählt, außer leer bei Betreff, Anrede und Gruß (dann gilt die Ebene darüber).
const counts = (b: RentLetterBlock, t: string | null): t is string => t !== null && !(t.trim() === '' && RENT_LETTER_REQUIRED.includes(b))

// Welche Ebene den Baustein liefert.
export function rentTextLevel(own: RentOwnTexts, layers: RentTextLayers, b: RentLetterBlock): RentTextLevel {
  if (counts(b, own[b])) return 'own'
  if (typeof layers.property?.[b] === 'string') return 'property'
  if (typeof layers.installation[b] === 'string') return 'installation'
  return 'default'
}

export const RENT_TEXT_LEVEL_LABELS: Record<RentTextLevel, string> = {
  own: 'Nur für dieses Schreiben',
  property: 'Vorlage für dieses Objekt',
  installation: 'Vorlage für alle Objekte',
  default: 'Vorgabe von Mietfuchs',
}

// Angezeigt wird der eigene Text, sonst der geltende. Ein geleerter Betreff bleibt im Feld leer.
export const shownRentText = (own: RentOwnTexts, base: Record<RentLetterBlock, string>, b: RentLetterBlock): string => own[b] ?? base[b]

// Ein Text gleich dem geltenden ist keine eigene Angabe.
export function setRentText(own: RentOwnTexts, base: Record<RentLetterBlock, string>, b: RentLetterBlock, text: string): RentOwnTexts {
  return { ...own, [b]: text === base[b] ? null : text }
}

// Was mit dem Schreiben an den Server geht: nur, was eigen ist und zählt.
export function ownRentTextsBody(own: RentOwnTexts): RentLetterTexts {
  const out: RentLetterTexts = {}
  for (const b of RENT_LETTER_BLOCK_IDS) {
    const t = own[b]
    if (counts(b, t)) out[b] = t
  }
  return out
}

// Je Baustein eine Meldung am Feld `texts.<Baustein>`, dieselbe Prüfung wie der Server.
export function rentTextProblems(own: RentOwnTexts): Problem<string>[] {
  const out: Problem<string>[] = []
  for (const b of RENT_LETTER_BLOCK_IDS) {
    const t = own[b]
    if (t === null) continue
    const found = rentTemplateProblems(b, t.replace(/\r\n?/g, '\n').trim())
    if (found.length > 0) out.push({ field: `texts.${b}`, short: found[0], text: `${rentBlockLabel(b)}: ${found.join(' ')}` })
  }
  return out
}

// Für eine Vorlage: nur die geänderten Bausteine, `null` nimmt die eigene Zeile weg.
export function rentTextChanges(saved: RentOwnTexts, draft: RentOwnTexts): Partial<Record<RentLetterBlock, string | null>> {
  const out: Partial<Record<RentLetterBlock, string | null>> = {}
  for (const b of RENT_LETTER_BLOCK_IDS) if (saved[b] !== draft[b]) out[b] = draft[b]
  return out
}

// Warum der Rest des Schreibens fest steht, je Art (Wortlaut der Vorschriften gelesen am 07.12.2026,
// gesetze-im-internet.de). § 558b Abs. 3 BGB: Ein mangelhaftes Verlangen kann im Rechtsstreit nachgeholt oder seine Mängel
// behoben werden, die Zustimmungsfrist steht dem Mieter dann erneut zu; außerhalb des Rechtsstreits hilft ein neues
// Verlangen (Durchsicht S3).
export function fixedPartsNote(kind: RentIncreaseKind): string {
  return kind === 'comparison'
    ? 'Fest stehen die Absätze, die das Verlangen tragen: Beträge und Monat, Begründung und Herleitung, Angaben zum qualifizierten Mietspiegel, Kappungsgrenze, Fristen, Stellplatz, Vorauszahlungen und Zustimmungserklärung. Das Verlangen ist in Textform zu erklären und zu begründen (§ 558a Abs. 1 BGB). Ein Formfehler kann es unwirksam machen. Behoben wird er durch ein neues Verlangen oder, im Rechtsstreit, indem Sie das Verlangen nachholen oder seine Mängel beheben; dem Mieter steht die Zustimmungsfrist dann erneut zu (§ 558b Abs. 3 BGB).'
    : 'Fest stehen die Absätze, die die Erklärung tragen: Indexwerte mit Monat, bisherige und neue Miete, Änderung in Euro, Monat des Wirksamwerdens, Stellplatz und Vorauszahlungen. Die Änderung ist in Textform geltend zu machen; dabei sind die eingetretene Änderung des Preisindexes sowie die jeweilige Miete oder die Erhöhung in einem Geldbetrag anzugeben (§ 557b Abs. 3 BGB).'
}

// Gilt für jeden freien Text des Schreibens, je Art (K3). Bei der Vergleichsmiete der Satz des BGH, nachgelesen im
// amtlichen Text (BGH, Urteil vom 16.12.2020, VIII ZR 108/20, Rn. 18, mit Verweis auf VIII ZR 321/09): Ist das Verlangen
// untrennbar mit einem Angebot zur Änderung der Mietstruktur verbunden, fehlt ihm die ausreichende Begründung. Zu den
// Vorauszahlungen sagt das Urteil nichts; der Satz dazu ist ein Rat. Bei der Indexmiete gilt § 557b Abs. 3 BGB.
export function freeTextHint(kind: RentIncreaseKind): string {
  return kind === 'comparison'
    ? 'Freie Texte dürfen kein Angebot enthalten, die Mietstruktur zu ändern, etwa in der Miete enthaltene Betriebskosten künftig gesondert umzulegen: Ist das Verlangen untrennbar mit einem solchen Angebot verbunden, fehlt ihm die ausreichende Begründung (BGH, Urteil vom 16.12.2020, VIII ZR 108/20, Rn. 18). Das Schreiben nennt die Vorauszahlungen als unverändert; ein freier Text sollte dem nicht widersprechen.'
    : 'Freie Texte dürfen den festen Angaben nicht widersprechen: Die Erklärung muss die eingetretene Änderung des Preisindexes und die Miete oder die Erhöhung in einem Geldbetrag angeben (§ 557b Abs. 3 BGB). Ändern Sie in diesem Schreiben nichts weiter am Vertrag, etwa die Mietstruktur oder die Vorauszahlungen.'
}

// Durchsicht S2: Ein Betrag, ein Prozentsatz, ein Monat oder eine Jahreszahl im freien Text, außerhalb der Platzhalter,
// passt womöglich nicht zum Verlangen. Eine Warnung am Feld, keine Sperre.
const MONTH_WORDS = /(^|[^\p{L}])(Januar|Jänner|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)(?![\p{L}])/u
export const RENT_TEXT_NUMBER_WARNING = 'Der Text nennt einen Betrag, einen Prozentsatz, einen Monat oder ein Jahr. Beträge und Monate bitte nur über {NeueMiete}, {BisherigeMiete}, {AbMonat}, damit sie zum Verlangen passen.'
export function rentTextWarnings(text: string): string[] {
  const plain = text.replace(/\{[^{}]*\}/g, ' ')
  const found = /\d[\d.,]*\s*(€|EUR\b|Euro\b)/i.test(plain) || /%|Prozent/i.test(plain) || MONTH_WORDS.test(plain) || /(^|\D)(19|20)\d{2}(?!\d)/.test(plain)
  return found ? [RENT_TEXT_NUMBER_WARNING] : []
}

// Die Werte der Platzhalter für die Vorschau im Fenster, aus Rechnung, Mietverhältnis und Vermieter; dieselben Quellen,
// aus denen der Server die Grundlage einfriert (rentIncreaseSave.ts). Was fehlt, bleibt leer.
export function rentTextPreviewValues(i: {
  kind: 'comparison' | 'index'
  recipientName: string
  letterSalutation?: string | null
  unitName: string
  address: string
  propertyName: string
  currentCents: number | null
  newCents: number | null
  effectiveFrom: string | null
  landlordName: string
  today: string
}): Record<RentLetterField, string> {
  return {
    Art: RENT_LETTER_KIND_SUBJECT[i.kind],
    Anrede: salutationOf(i.recipientName, i.letterSalutation),
    Mieter: i.recipientName,
    Wohnung: i.unitName,
    Objekt: i.address !== '' ? i.address : i.propertyName,
    BisherigeMiete: i.currentCents === null ? '' : fmtEuro(i.currentCents),
    NeueMiete: i.newCents === null ? '' : fmtEuro(i.newCents),
    AbMonat: i.effectiveFrom ? monthLabel(i.effectiveFrom) : '',
    Vermieter: i.landlordName,
    Datum: fmtDate(i.today),
  }
}

// Nur eine Antwort in der erwarteten Gestalt gilt (ein älterer Server kennt die Route nicht).
export const asRentTemplates = (x: unknown): RentLetterTemplates | null =>
  x !== null && typeof x === 'object' && 'installation' in x && x.installation !== null && typeof x.installation === 'object' ? (x as RentLetterTemplates) : null
