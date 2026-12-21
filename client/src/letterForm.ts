// Das Bearbeiten des Anschreibens (#415), ohne DOM prüfbar: welche Texte eine Ebene selbst führt, was
// beim Speichern geschickt wird, und was die Prüfung meldet. Die Prüfung der Platzhalter ist dieselbe
// wie beim Server (`templateProblems` in shared/letter.ts); was hier durchgeht, lehnt er nicht ab.
import type { AdjustRulesDraft, AdjustRulesFieldKey } from './adjustRulesForm'
import type { LetterDatesDraft, LetterDatesFieldKey } from './letterDatesForm'
import type { LetterAdjustmentMode, LetterBlock, LetterField, LetterTexts } from './types'
import { blockLabel, DEFAULT_LETTER_TEXTS, LETTER_BLOCK_IDS, resolveTemplate, templateProblems, unmaskLetterText } from '../../shared/letter.ts'
import { fmtEuro, parseEuro } from './api'
import type { Problem } from './formProblems'
import { andList } from '../../shared/wording.ts'
import { secondPrepaymentLabel } from '../../shared/heatingModel.ts'
import { NO_MARKS, type TextMarks } from '../../shared/noticeText.ts'

export type LetterLevel = 'installation' | 'property' | 'tenancy'
export type LetterFieldKey = LetterBlock | 'customCents' | 'customHeatingCents' | 'adjustFrom' | AdjustRulesFieldKey | LetterDatesFieldKey

// Je Baustein der eigene Text dieser Ebene oder `null`, wenn die Ebene darüber gilt.
export type OwnTexts = Record<LetterBlock, string | null>
export type LetterDraft = {
  own: OwnTexts
  // Installation: die Vorgabe der Anpassung (ohne eigenen Betrag); Mieter: seine Wahl.
  adjust: LetterAdjustmentMode
  // Mieter: Gilt eine eigene Wahl? `false` nach „Anpassung auf Vorgabe zurücksetzen“ (Durchsicht K6).
  adjustOwn: boolean
  customCents: string
  // #704: beim eigenen Betrag der Teil für Heizung und Warmwasser, wenn das Mietverhältnis zwei Staffeln führt
  customHeatingCents?: string
  // #317: der Monat, ab dem die Anpassung gilt; `null` heißt die Vorgabe (übernächster Monat nach dem Tag des Briefs).
  adjustFrom?: string | null
  // Teil 2: „Anschreiben mitdrucken“ der Ebene; `null` am Objekt heißt „wie die Vorgabe“.
  printLetter?: boolean | null
  // #947: Vorgaben der Anpassung (alle Objekte, Objekt), adjustRulesForm.ts
  rules?: AdjustRulesDraft
  // #1038: Termine der Vorlage (alle Objekte, Objekt), letterDatesForm.ts
  dates?: LetterDatesDraft
  // #1013: Mieter: Aufrechnung des Guthabens gegen offene Grundmiete gewählt (nie vorgewählt)
  offset?: boolean
  // Durchsicht S4a: Bestätigung, dass die Miete nicht aus Bürgergeld oder Sozialhilfe kommt; ohne sie keine Wahl
  offsetConfirmed?: boolean
}

export const ownOf = (texts: LetterTexts | null | undefined): OwnTexts =>
  Object.fromEntries(LETTER_BLOCK_IDS.map((b) => [b, typeof texts?.[b] === 'string' ? texts[b] : null])) as OwnTexts

export const shownText = (draft: LetterDraft, base: Record<LetterBlock, string>, block: LetterBlock): string => draft.own[block] ?? base[block]

// Nur, was sich geändert hat: Ein Baustein, den niemand angefasst hat, bleibt auf seiner Ebene (eine
// geerbte Vorlage würde sonst als eigene gespeichert und folgte späteren Änderungen nicht mehr).
export function textChanges(saved: OwnTexts, draft: OwnTexts): Partial<Record<LetterBlock, string | null>> {
  const out: Partial<Record<LetterBlock, string | null>> = {}
  for (const b of LETTER_BLOCK_IDS) if (saved[b] !== draft[b]) out[b] = draft[b]
  return out
}

// Ein Text, der genau der Vorlage darüber gleicht, ist keine eigene Angabe.
export function setText(draft: LetterDraft, base: Record<LetterBlock, string>, block: LetterBlock, text: string): LetterDraft {
  return { ...draft, own: { ...draft.own, [block]: text === base[block] ? null : text } }
}

// `split` (#704): Das Mietverhältnis führt zwei Staffeln, und der neue Betrag gilt beiden; dann gehört zum eigenen Betrag sein
// Teil für Heizung und Warmwasser, sonst ließe sich die Anpassung später nicht in die Staffeln übernehmen.
export function letterProblems(draft: LetterDraft, base: Record<LetterBlock, string>, level: LetterLevel, options: { split?: boolean; coversWater?: boolean } = {}): Problem<LetterFieldKey>[] {
  const out: Problem<LetterFieldKey>[] = []
  for (const b of LETTER_BLOCK_IDS) {
    const problems = templateProblems(b, shownText(draft, base, b))
    if (problems.length > 0) out.push({ field: b, short: problems.join(' '), text: `${blockLabel(b)}: ${problems.join(' ')}` })
  }
  if (level === 'tenancy' && draft.adjust !== 'none' && draft.adjustFrom != null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(draft.adjustFrom)) {
    out.push({ field: 'adjustFrom', short: 'Kein Monat', text: 'Ab Monat: Geben Sie einen Monat ein, etwa „Januar 2027“.' })
  }
  if (level === 'tenancy' && draft.adjust === 'custom' && customCentsOf(draft) === null) {
    out.push({ field: 'customCents', short: 'Betrag fehlt oder ist ungültig', text: 'Neue monatliche Vorauszahlung: Geben Sie einen Betrag in Euro ein, etwa 105,00.' })
  }
  if (level === 'tenancy' && draft.adjust === 'custom' && options.split === true) {
    const total = customCentsOf(draft)
    const heating = customHeatingCentsOf(draft)
    // #712: Das Feld heißt, wie die zweite Vorauszahlung an der Heizanlage geführt wird.
    const field = `Davon für ${secondPrepaymentLabel(options.coversWater)}`
    if (heating === null) out.push({ field: 'customHeatingCents', short: 'Betrag fehlt oder ist ungültig', text: `${field}: Geben Sie einen Betrag in Euro ein, etwa 45,00; ohne ${options.coversWater === true ? 'diese Vorauszahlung' : 'Heizvorauszahlung'} 0.` })
    else if (total !== null && heating > total) out.push({ field: 'customHeatingCents', short: 'Liegt über der neuen Vorauszahlung', text: `${field}: Der Teil liegt über der neuen Vorauszahlung.` })
  }
  return out
}

export function customHeatingCentsOf(draft: Pick<LetterDraft, 'customHeatingCents'>): number | null {
  const cents = parseEuro(draft.customHeatingCents ?? '')
  return cents === null || cents < 0 ? null : cents
}

export function customCentsOf(draft: Pick<LetterDraft, 'customCents'>): number | null {
  const cents = parseEuro(draft.customCents)
  return cents === null || cents < 0 ? null : cents
}

// Setzt einen Platzhalter an die Stelle der Einfügemarke (oder ersetzt die Auswahl).
export function insertField(text: string, start: number, end: number, field: LetterField): { text: string, caret: number } {
  const token = `{${field}}`
  const a = Math.max(0, Math.min(start, text.length))
  const b = Math.max(a, Math.min(end, text.length))
  return { text: text.slice(0, a) + token + text.slice(b), caret: a + token.length }
}

// Die Vorschau eines Bausteins mit den Werten des Mieters (oder Beispielwerten); was nicht stimmt, bleibt
// sichtbar stehen.
export const previewOf = (text: string, values: Partial<Record<LetterField, string>>): string => unmaskLetterText(resolveTemplate(text, values))

// Der neue Betrag, wie der Entwurf ihn ankündigt, formatiert für die Vorschau (Durchsicht S4).
export function draftNewCents(draft: Pick<LetterDraft, 'adjust' | 'customCents'>, suggestedCents: number): string {
  if (draft.adjust === 'custom') {
    const cents = customCentsOf(draft)
    return cents === null ? '' : fmtEuro(cents)
  }
  return draft.adjust === 'suggestion' && suggestedCents > 0 ? fmtEuro(suggestedCents) : ''
}

// #704: Ein eigener Text der Anpassung ohne {Aufteilung} nennt die Teile für Heizung und übrige Nebenkosten nicht; welcher
// Baustein das ist, wie bei `monthlessAdjustTexts`. Gefragt wird nur bei einem Mietverhältnis mit zwei Staffeln.
export function splitlessAdjustTexts(draft: LetterDraft, base: Record<LetterBlock, string>, level: LetterLevel): LetterBlock[] {
  const blocks: LetterBlock[] = level === 'tenancy'
    ? (draft.adjust === 'none' ? [] : [draft.adjust === 'custom' ? 'adjustCustom' : 'adjustSuggestion'])
    : (['adjustSuggestion', 'adjustCustom'] as const).filter((b) => draft.own[b] !== null)
  return blocks.filter((b) => { const text = shownText(draft, base, b); return text.trim() !== '' && !text.includes('{Aufteilung}') })
}

// #317: Ein Monat, der nicht nach dem laufenden liegt, wirkte zurück; die Anpassung gilt nur für die Zukunft.
export function adjustFromHint(from: string, today: string): string | null {
  if (!/^\d{4}-\d{2}$/.test(from) || from > today.slice(0, 7)) return null
  return 'Der Monat liegt nicht in der Zukunft. Eine Anpassung der Vorauszahlungen ist nur für die Zukunft möglich (BGH, VIII ZR 271/10, Leitsatz 2); wählen Sie einen späteren Monat.'
}

// #317: Ein eigener Text ohne {AnpassungAb} nennt den Monat nicht, übernommen wird aber ab diesem Monat.
export const adjustTextLacksMonth = (text: string): boolean => text.trim() !== '' && !text.includes('{AnpassungAb}')

// Welche Bausteine zur Anpassung den Monat nicht nennen (K3 der Durchsicht zu PR #435): beim Mieter der seiner gewählten
// Anpassung, auf Installation und Objekt jeder eigene Text der beiden Bausteine.
export function monthlessAdjustTexts(draft: LetterDraft, base: Record<LetterBlock, string>, level: LetterLevel): LetterBlock[] {
  const blocks: LetterBlock[] = level === 'tenancy'
    ? (draft.adjust === 'none' ? [] : [draft.adjust === 'custom' ? 'adjustCustom' : 'adjustSuggestion'])
    : (['adjustSuggestion', 'adjustCustom'] as const).filter((b) => draft.own[b] !== null)
  return blocks.filter((b) => adjustTextLacksMonth(shownText(draft, base, b)))
}

// #691, Durchsicht: Ein eigener Text zum Guthaben in der Vorlage oder am Objekt gilt nicht für Mieter, deren
// Mietverhältnis beendet ist; für sie steht „Guthaben nach dem Auszug“. Das Fenster sagt es, solange dieser Baustein auf
// keiner Ebene einen eigenen Text hat (`base` gleich der Vorgabe). Beim Mieter gilt sein eigener Text zum Guthaben ohnehin.
export const CREDIT_MOVED_OUT_HINT = 'Ihr eigener Text zum Guthaben gilt nicht für Mieter, deren Mietverhältnis beendet ist; für sie steht der Satz von Mietfuchs, der die beim Mietverhältnis hinterlegte Bankverbindung nennt oder danach fragt. Soll Ihr Wortlaut auch dort stehen: Text für „Guthaben nach dem Auszug“ anpassen.'
// Dasselbe in „Zu prüfen“ der Seite Abrechnung, je ausgezogenem Mieter mit Guthaben (`creditTextUnused` in shared/letter.ts)
// #945, Durchsicht: In „Zu prüfen“ je Mieter mit Lastschrift und Nachzahlung, wenn ein eigener Text zur Nachzahlung nicht gilt
// (`backPaymentTextUnused` in shared/letter.ts). Der Text wird nicht übertragen; er bittet meist um Überweisung.
// `m`: Marken der Gliederung für den Hinweis der Seite Abrechnung (#1014, pageNotices.ts); die Texte selbst ohne.
export const backPaymentDebitPageText = (m: TextMarks = NO_MARKS): string => `Ihr eigener Text zur Nachzahlung gilt nicht für Mieter, die per Lastschrift zahlen; dieses Anschreiben trägt den Satz von Mietfuchs, der den Einzug mit Betrag und Tag ankündigt. ${m.todo}Soll Ihr Wortlaut auch hier stehen: Text für „Nachzahlung bei Lastschrift“ anpassen, in den Einstellungen unter „Anschreiben zur Abrechnung“, unter „Mehr“ mit „Vorlage für dieses Objekt bearbeiten“ oder beim Mieter mit „Anschreiben bearbeiten“.`
export const BACK_PAYMENT_DEBIT_PAGE_TEXT = backPaymentDebitPageText()
export const creditMovedOutPageText = (m: TextMarks = NO_MARKS): string => `Ihr eigener Text zum Guthaben aus der Vorlage oder für dieses Objekt gilt nicht für Mieter, deren Mietverhältnis beendet ist; dieses Anschreiben trägt den Satz von Mietfuchs, der die beim Mietverhältnis hinterlegte Bankverbindung nennt oder danach fragt. ${m.todo}Soll Ihr Wortlaut auch hier stehen: Text für „Guthaben nach dem Auszug“ anpassen, in den Einstellungen unter „Anschreiben zur Abrechnung“ oder unter „Mehr“ mit „Vorlage für dieses Objekt bearbeiten“.`
export const CREDIT_MOVED_OUT_PAGE_TEXT = creditMovedOutPageText()
export function creditMovedOutHint(draft: LetterDraft, base: Record<LetterBlock, string>, level: LetterLevel): boolean {
  if (level === 'tenancy') return false
  const ownCredit = draft.own.credit !== null || base.credit !== DEFAULT_LETTER_TEXTS.credit
  return ownCredit && draft.own.creditMovedOut === null && base.creditMovedOut === DEFAULT_LETTER_TEXTS.creditMovedOut
}

// Druck (#415): Ohne eingetragene Anrede beginnt der Brief mit „Guten Tag {Name},“. Das Seitenfenster sagt es, solange der
// Baustein die Anrede des Mietverhältnisses nimmt ({Anrede}), und nennt, wo eine persönliche eingetragen wird. `names`: die
// Mieter ohne Anrede, `total`: alle Mieter, für die das Fenster gilt.
const SALUTATION_WHERE = 'Eine persönliche Anrede wie „Sehr geehrte Frau Becker“ tragen Sie in den Stammdaten beim Mietverhältnis ein, im Feld „Anrede im Brief“.'
export function salutationHint(names: readonly string[], total: number, salutationText: string): string | null {
  if (names.length === 0 || !salutationText.includes('{Anrede}')) return null
  if (names.length === 1 && total === 1) return `Für ${names[0]} ist keine Anrede eingetragen; der Brief beginnt mit „Guten Tag ${names[0]},“. ${SALUTATION_WHERE}`
  return `Für ${names.length} von ${total} Mietern (${andList(names)}) ist keine Anrede eingetragen; deren Brief beginnt mit „Guten Tag {Name},“. ${SALUTATION_WHERE}`
}

// #1013: Welche Bausteine das Anschreiben mit der Wahl im Entwurf zeigt. `active`: Der Brief rechnet heute auf (gespeichert
// gewählt und Grundmiete offen); `chosen`: gespeichert gewählt. Wird die Aufrechnung neu gewählt, steht ihr Baustein an der
// Stelle des Guthabens (ob Grundmiete offen ist, sagt erst der Server); abgewählt wieder das Guthaben, nach dem Auszug in
// der Fassung dafür.
export function offsetShown(shown: readonly LetterBlock[], saved: { chosen: boolean, active: boolean }, draftChosen: boolean, ended: boolean): LetterBlock[] {
  if (draftChosen && !saved.chosen) return shown.map((b) => (b === 'credit' || b === 'creditMovedOut' ? 'creditOffset' : b))
  if (!draftChosen && saved.active) return shown.map((b) => (b === 'creditOffset' ? (ended ? 'creditMovedOut' : 'credit') : b))
  return [...shown]
}

export const OFFSET_HINT = 'Mietfuchs rechnet das Guthaben gegen offene Grundmiete auf, die älteste zuerst, nie gegen Vorauszahlungen auf Betriebskosten. Die Aufrechnung wirkt mit dem Zugang des Briefs; tragen Sie beim Abschluss das Versanddatum ein, bucht Mietfuchs sie im Mietkonto. Gegen Miete, der ein Einwand des Mieters entgegensteht, etwa ein Zurückbehaltungsrecht wegen eines Mangels, kann nicht aufgerechnet werden (§ 390 BGB), und eine Minderung lässt die Miete insoweit gar nicht entstehen (§ 536 BGB); Mietfuchs kennt solche Einwände nicht, prüfen Sie das vorher. Gegen eine unpfändbare Forderung ist die Aufrechnung ausgeschlossen (§ 394 Satz 1 BGB). Die Aufrechnung mindert den Rückstand; bedenken Sie das vor einer Kündigung wegen Zahlungsverzugs (§ 543 Abs. 2 BGB).'
export const OFFSET_NOTHING_OPEN = 'Zurzeit ist keine Grundmiete offen; der Brief nennt das Guthaben wie bisher. Ist beim Abschluss Grundmiete offen, rechnet er auf.'
export const OFFSET_PREVIEW = 'Welche Monate aufgerechnet werden, zeigt die Vorschau nach dem Speichern.'
// Durchsicht D-S3: eine gespeicherte Wahl, die jetzt auf eine Nachzahlung oder ein ausgeglichenes Ergebnis trifft
export const OFFSET_NO_CREDIT = 'Die Abrechnung ergibt jetzt kein Guthaben; der Brief rechnet nicht auf. Sie können die Wahl abwählen.'

// #1013: Wann das Fenster des Mieters die Aufrechnung anbietet: Guthaben, Anschreiben des Objekts (nicht die getrennte
// Heizkostenabrechnung), offen, keine offenen Vorauszahlungen dieses Zeitraums (dann entscheidet erst die Frage beim
// Abschluss, ob überhaupt ein Guthaben bleibt; derselbe Ausschluss wie in `lettersOf`) und, Durchsicht D-S3, heute offene
// Grundmiete fälliger Monate bei geführtem Mietkonto (`openCents` aus `Settlement.offsetOpen`). Eine gespeicherte Wahl
// bleibt sichtbar, damit sie sich abwählen lässt; ergibt die Abrechnung kein Guthaben mehr, sagt es `stale`.
export function offsetOffer(o: { balanceCents: number, heating: boolean, closed: boolean, inArrears: boolean, chosen: boolean, active: boolean, openCents: number }): { chosen: boolean, active: boolean, stale?: string } | undefined {
  if (o.heating || o.closed) return undefined
  if (!o.chosen && (o.balanceCents <= 0 || o.inArrears || o.openCents <= 0)) return undefined
  return { chosen: o.chosen, active: o.active, ...(o.chosen && o.balanceCents <= 0 ? { stale: OFFSET_NO_CREDIT } : {}) }
}

// Durchsicht S4b: Für die Steuer fließt die aufgerechnete Miete mit dem Zugang der Erklärung zu (§ 11 EStG). Ein Brief,
// der vom 20. Dezember an hinausgeht, kommt womöglich erst im Januar an; dann zählt die Aufrechnung im neuen Jahr.
export function offsetYearEndHint(sentAt: string, withOffset: boolean): string | null {
  if (!withOffset || !/^\d{4}-12-(2\d|3[01])$/.test(sentAt)) return null
  const next = Number(sentAt.slice(0, 4)) + 1
  return `Das Anschreiben rechnet auf. Kommt es erst im Januar an, zählt die Aufrechnung für die Steuer im Jahr ${next}, nicht in ${next - 1}. Tragen Sie dann als Versanddatum den Tag des Zugangs ein.`
}

// KANN der Durchsicht: Gewählt, aber noch nicht gespeichert (oder heute nichts offen), stehen in der Vorschau Platzhalter
// statt leerer Stellen.
export function offsetPreviewValues(draftChosen: boolean, active: boolean): Partial<Record<'Aufrechnung' | 'AufrechnungRest', string>> {
  return draftChosen && !active ? { Aufrechnung: '[Monate und Beträge nach dem Speichern]', AufrechnungRest: '[Satz zum Rest nach dem Speichern]' } : {}
}
