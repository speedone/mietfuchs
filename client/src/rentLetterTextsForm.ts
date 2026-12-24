// Eigene Texte im Schreiben einer Mieterhöhung (#793): Formularlogik ohne DOM. Regeln, Platzhalter und Vorgaben stehen in
// shared/rentLetterTexts.ts. Im Fenster der Mieterhöhung gilt je Baustein, was die Vorlagen ergeben (`base`), darüber die
// eigenen Texte nur für dieses Schreiben (`own`, `null` heißt „keiner“). In der Vorlage (Einstellungen, Objekt) ist
// `own` die eigene Zeile dieser Ebene, `base` die Ebenen darunter.
import type { RentIncreaseKind, RentLetterBlock, RentLetterTemplates, RentLetterTexts } from './types'
import type { Problem } from './formProblems'
import { asTextTemplates, emptyTexts, ownTextProblems, ownTextsBody, ownTextsOf, setText, shownText, textChanges, textLevel, type OwnTexts, type TextLayers, type TextLevel } from './letterTextsForm'
import { RENT_LETTER_SET, type RentLetterField } from '../../shared/rentLetterTexts.ts'
import { salutationOf } from '../../shared/letter.ts'
import { RENT_LETTER_KIND_SUBJECT } from './rentIncreaseLetter'
import { fmtDate, fmtEuro } from './api'
import { monthLabel } from './monthText'

// Die Formularlogik ist die jedes Schreibens mit eigenen Texten (letterTextsForm.ts), hier für die Mieterhöhung.
export type RentOwnTexts = OwnTexts<RentLetterBlock>
export type RentTextLevel = TextLevel
export type RentTextLayers = TextLayers<RentLetterBlock>
export const emptyRentTexts = (): RentOwnTexts => emptyTexts(RENT_LETTER_SET)
export const ownRentTextsOf = (saved: RentLetterTexts | null | undefined): RentOwnTexts => ownTextsOf(RENT_LETTER_SET, saved)
export const rentTextLevel = (own: RentOwnTexts, layers: RentTextLayers, b: RentLetterBlock): RentTextLevel => textLevel(RENT_LETTER_SET, own, layers, b)
export const shownRentText = (own: RentOwnTexts, base: Record<RentLetterBlock, string>, b: RentLetterBlock): string => shownText(own, base, b)
export const setRentText = (own: RentOwnTexts, base: Record<RentLetterBlock, string>, b: RentLetterBlock, text: string): RentOwnTexts => setText(own, base, b, text)
export const ownRentTextsBody = (own: RentOwnTexts): RentLetterTexts => ownTextsBody(RENT_LETTER_SET, own)
export const rentTextProblems = (own: RentOwnTexts): Problem<string>[] => ownTextProblems(RENT_LETTER_SET, own)
export const rentTextChanges = (saved: RentOwnTexts, draft: RentOwnTexts): Partial<Record<RentLetterBlock, string | null>> => textChanges(RENT_LETTER_SET, saved, draft)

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
    ? 'Freie Texte dürfen kein Angebot enthalten, die Mietstruktur zu ändern, etwa in der Miete enthaltene Betriebskosten künftig gesondert umzulegen: Ist das Verlangen untrennbar mit einem solchen Angebot verbunden, fehlt ihm die ausreichende Begründung (BGH, Urteil vom 16.12.2020, VIII ZR 108/20, Rn. 18). Das Schreiben ändert die Vorauszahlungen nicht; ein freier Text sollte dem nicht widersprechen.'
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

export const asRentTemplates = (x: unknown): RentLetterTemplates | null => asTextTemplates<RentLetterBlock>(x)
