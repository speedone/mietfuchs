// Anschreiben und Ergebniskasten der gedruckten Abrechnung (#415), ohne DOM prüfbar. Gerechnet wird
// hier nichts: Die Texte setzt der Server ein (shared/letter.ts), die Zahlen stammen aus der Abrechnung.
import { correctionParagraph, isVatInvoice, vatIdentLabel } from '../../shared/letter.ts'
import { chargeOf } from '../../shared/vat.ts'
import type { Labor35aGroup, LetterBlock, LetterTemplates, Property, Settings, Settlement, SettlementRow, Statement, StatementLetter, Tenancy } from './types'
import { chooseLetterBlocks, letterPrintDays, lettersOf, renderLetterText, statementBlocks } from '../../shared/letter.ts'
import { payDateOf } from '../../shared/letterDates.ts'
import { undistributedItems, type Undistributed } from './undistributed'
import { fmtDate, fmtEuro } from './api'
import { LABOR_35A_GROUPS, LABOR_35A_HEADINGS } from '../../shared/labor35a.ts'
import { countOf } from '../../shared/wording.ts'
import { NO_MARKS, type TextMarks } from '../../shared/noticeText.ts'
import { localToday } from './periodForm'

// Eine Antwort von /api/letter-texts, wie sie sein soll; ein älterer Server oder eine Testattrappe liefert
// etwas anderes, dann gibt es nichts zu bearbeiten, und die Seite bleibt bedienbar.
export const asTemplates = (x: unknown): LetterTemplates | null =>
  x !== null && typeof x === 'object' && !Array.isArray(x) && 'defaults' in x && 'installation' in x ? (x as LetterTemplates) : null

// `provisional` (#760): der feste Satz zum vorläufigen Stand, kein Baustein mit eigenem Text (die Bausteine stehen in der
// Datenbank fest, LETTER_BLOCKS). `correction` (#316, S1-7.2): ebenso fest, der Absatz zur Berichtigung (Art K).
// `reservation` (#1021): ebenso fest, die vorbehaltenen Kostenarten, nach Ergebnis und Anpassung.
export type LetterParagraph = { block: LetterBlock | 'provisional' | 'correction' | 'reservation', text: string }

// Das Anschreiben eines Mieters, wie es gedruckt wird: die Bausteine, die Mietfuchs für ihn wählt, mit
// Datum und Zahl der Belege. Ohne Anschreiben in der Antwort (ein älterer Server) entsteht es aus den
// Vorgaben von Mietfuchs, wie der Server es für eine vor #415 abgeschlossene Abrechnung täte.
export function letterOf(
  data: Settlement,
  st: Statement,
  ctx: { settings: Pick<Settings, 'landlordName' | 'iban' | 'paymentDeadlineDays' | 'printAdjustSuggestion'> | null, property: Property | null, tenancies: readonly Tenancy[] },
): StatementLetter {
  const own = data.letters?.[st.tenancyId]
  if (own) return own
  const settings = ctx.settings ?? { landlordName: '', iban: '', paymentDeadlineDays: 30 }
  const built = lettersOf({ ...data, statements: [st] }, { settings, property: ctx.property, tenancies: ctx.tenancies, installation: {}, propertyTexts: {}, own: {}, asOf: localToday() })
  const letter = built[st.tenancyId]
  if (!letter) throw new Error('Das Anschreiben ließ sich nicht zusammenstellen.')
  return letter
}

// Durchsicht F3: Das Datum des Anschreibens: der Tag der Zustellung, sonst heute; trägt der Brief den Absatz zur Berichtigung,
// nie vor dem Tag der K (nachträglich über „Rechnung ausstellen“ ausgestellt, läge sonst der Brief vor der Rechnung, die er
// nennt). Eine Stelle für Druck, Seite und Fenster des Anschreibens; ohne Berichtigung wie bisher.
export function letterDateOf(sentAt: string | null | undefined, letter: Pick<StatementLetter, 'correction'> | null | undefined, today: string): string {
  const base = sentAt ?? today
  const issued = letter?.correction?.issuedOn
  return issued !== undefined && issued > base ? issued : base
}

export function letterParagraphs(letter: StatementLetter, balanceCents: number, print: { date: string, attachments: number }, undistributed: Undistributed | null = null): LetterParagraph[] {
  return provisionalOf(chooseLetterBlocks(letter, balanceCents, print.attachments), letter, print, undistributed, balanceCents)
}

// Ohne Anschreiben stehen Ergebnis, Anpassung und Belegeinsicht unter der Aufstellung (Teil 2), mit derselben Regel.
export function statementParagraphs(letter: StatementLetter, balanceCents: number, print: { date: string, attachments: number }, undistributed: Undistributed | null = null): LetterParagraph[] {
  return provisionalOf(statementBlocks(letter, balanceCents, print.attachments), letter, print, undistributed, balanceCents)
}

// #760 Punkt 1: Nimmt ein Fehler Kosten aus der Verteilung (undistributed.ts), stünde im Brief „Es ergibt sich ein Guthaben
// von …, der Betrag wird Ihnen erstattet“ aus einer unvollständigen Verteilung, dazu eine neue Vorauszahlung aus ihr. Dann
// entfallen Ergebnis und Anpassung, und an ihrer Stelle steht, dass der Stand vorläufig ist. Mehr sagt der Satz nicht: Ob
// ein solches Schreiben Fristen wahrt oder Ansprüche begründet, behauptet Mietfuchs nicht.
const RESULT_BLOCKS: readonly LetterBlock[] = ['credit', 'creditMovedOut', 'backPayment', 'backPaymentDebit', 'balanced', 'adjustSuggestion', 'adjustCustom']
export const provisionalText = (u: Undistributed): string =>
  `Diese Abrechnung ist vorläufig: Kosten von ${fmtEuro(u.cents)}${undistributedItems(u)} sind darin noch nicht verteilt, weil Angaben dazu fehlen oder sich widersprechen. ` +
  'Ein Guthaben oder eine Nachzahlung ergibt sich erst aus der vollständigen Abrechnung.'
// #316 (S1-7.2, Fall G4): Trägt der Stand eine Berichtigung, steht nach der Einleitung, vor dem Ergebnis, der Absatz dazu
// (`correctionParagraph`), damit der Mieter versteht, warum aus einem Guthaben eine Nachzahlung wird. Auch wenn der Satz zum
// Ergebnis leer gelassen ist. Ohne Berichtigung wortgleich wie bisher.
const HEAD_BLOCKS: readonly LetterBlock[] = ['subject', 'salutation', 'intro']
function provisionalOf(blocks: readonly LetterBlock[], letter: StatementLetter, print: { date: string, attachments: number }, u: Undistributed | null, balanceCents: number): LetterParagraph[] {
  const paragraphs: LetterParagraph[] = []
  const correction = letter.correction ? correctionParagraph(letter.correction, balanceCents) : null
  const at = blocks.findIndex((b) => !HEAD_BLOCKS.includes(b))
  const after = blocks.findIndex((b) => !HEAD_BLOCKS.includes(b) && !RESULT_BLOCKS.includes(b) && b !== 'creditOffset')
  blocks.forEach((block, i) => {
    if (correction !== null && i === at) paragraphs.push({ block: 'correction', text: correction })
    if (letter.reservation && i === after) paragraphs.push({ block: 'reservation', text: letter.reservation })
    if (u && RESULT_BLOCKS.includes(block)) {
      if (!paragraphs.some((p) => p.block === 'provisional')) paragraphs.push({ block: 'provisional', text: provisionalText(u) })
      return
    }
    // #945: `{Einzugstag}` aus dem Datum des Briefs und der Zahlungsfrist des Anschreibens (abgeschlossen eingefroren);
    // #1038: dazu `{Zahlungstag}`, `{Erstattungstag}` und die eigenen Tage der Vorlage, wenn das Anschreiben sie trägt.
    paragraphs.push({ block, text: renderLetterText(letter.texts[block], { ...print, ...letterPrintDays(letter) }) })
  })
  if (correction !== null && at < 0) paragraphs.push({ block: 'correction', text: correction })
  if (letter.reservation && after < 0) paragraphs.push({ block: 'reservation', text: letter.reservation })
  return paragraphs
}

// Die letzte Zeile der Aufstellung (#760: vorläufig statt Guthaben oder Nachzahlung). Vor #415 abgeschlossen (`legacy`)
// stand bei 0 € „Guthaben“, so bleibt es.
export function balanceLabel(balanceCents: number, legacy: boolean, u: Undistributed | null): string {
  if (u) return `Vorläufiges Ergebnis: Kosten von ${fmtEuro(u.cents)} sind noch nicht verteilt`
  return balanceCents < 0 ? 'Nachzahlung zu Ihren Lasten' : balanceCents > 0 || legacy ? 'Guthaben zu Ihren Gunsten' : 'Ausgeglichen, weder Nachzahlung noch Guthaben'
}

// #316 (S1-7.2): Im Kopf der Aufstellung einer Berichtigung (Seite und Druck) eine Zeile, die die berichtigte Rechnung und
// beide Ergebnisse nennt; den Grund und die Steuer aus den Vorauszahlungen sagt das Anschreiben. Ohne Berichtigung `null`.
const outcomeText = (cents: number): string => (cents > 0 ? `Guthaben ${fmtEuro(cents)}` : cents < 0 ? `Nachzahlung ${fmtEuro(-cents)}` : 'ausgeglichen')
export function correctionLine(letter: Pick<StatementLetter, 'correction'> | null, balanceCents: number): string | null {
  const c = letter?.correction
  if (!c) return null
  const change = c.previousBalanceCents === balanceCents ? `Ergebnis unverändert, ${outcomeText(balanceCents)}` : `bisher ${outcomeText(c.previousBalanceCents)}, jetzt ${outcomeText(balanceCents)}`
  return `Berichtigung der Rechnung Nr. ${c.corrects} vom ${fmtDate(c.correctsOn)}: ${change}.`
}

// Die Rücksendeangabe steht im Druck in höchstens zwei Zeilen zu 7 pt über der Anschrift (letter.css). Rund 55 Zeichen je
// Zeile bei Umbruch an Wortgrenzen; was länger ist, nennt die Seite vor dem Druck, statt es still abzuschneiden
// (Durchsicht zu PR #427, K7, nachgemessen mit page.pdf).
export const RETURN_LINE_MAX = 110
export const returnLineTooLong = (line: string): boolean => line.trim().length > RETURN_LINE_MAX

// Der Ergebniskasten oben in der Aufstellung: Kosten, Vorauszahlungen, Ergebnis, Frist. Die
// Nachzahlung steht neutral fett, nicht rot: In Rot las sie sich wie eine Mahnung.
export type ResultRow = { label: string, value: string, strong?: boolean }
// Druckt die Aufstellung dieses Mieters als Rechnung mit Umsatzsteuer? Ergebniskasten und Tabelle fragen dieselbe Bedingung
// (Durchsicht von S1-6b, S3): Mit nicht verteilten Kosten (vorläufig, #760) und vor #415 abgeschlossen wie bisher.
export const printsAsInvoice = (st: Pick<Statement, 'charge'>, undistributed: Undistributed | null, legacy = false): boolean =>
  !legacy && !undistributed && isVatInvoice(st)

// Der Zeitraum steht seit dem Kopf der Aufstellung (`statementHeadRows`) dort und nicht noch einmal im Kasten.
// `debitOn` (#945): Zahlt der Mieter per Lastschrift, der Tag des Einzugs (`debitDateOf`); dann steht er statt der Frist.
// #1038: Nennt der Text der Nachzahlung `{Zahlungstag}`, nennt der Ergebniskasten denselben Tag (Regel wie `{Aufteilung}`:
// der Text entscheidet). `deadlineDays` wie im Kasten: abgeschlossen die eingefrorene Frist; ohne Angabe die des Anschreibens.
export function payOnOf(letter: Pick<StatementLetter, 'texts' | 'values'> | null, letterDate: string, deadlineDays?: number | null): string | null {
  if (!letter?.texts.backPayment?.includes('{Zahlungstag}')) return null
  return payDateOf(letterDate, deadlineDays ?? (Number(letter.values.Zahlungsfrist) || null))
}

export function resultRows(st: Statement, paymentDeadlineDays: number | null | undefined, undistributed: Undistributed | null = null, debitOn: string | null = null, payOn: string | null = null): ResultRow[] {
  const rows: ResultRow[] = [
    // #316 (S1-6b): bei einer Rechnung mit Umsatzsteuer die Kosten samt Steuer (`charge.costsCents`), sonst wie bisher.
    printsAsInvoice(st, undistributed) ? { label: 'Ihre Kosten (mit Umsatzsteuer)', value: fmtEuro(chargeOf(st).costsCents) } : { label: 'Ihre Kosten', value: fmtEuro(st.totalShareCents) },
    { label: 'Ihre Vorauszahlungen', value: fmtEuro(st.prepaymentCents) },
  ]
  // #760: Mit nicht verteilten Kosten kein Guthaben und keine Zahlungsfrist, sondern der vorläufige Stand.
  if (undistributed) {
    rows.push({ label: 'Ergebnis', value: 'vorläufig', strong: true })
    rows.push({ label: 'Nicht verteilt', value: fmtEuro(undistributed.cents) })
  } else if (st.balanceCents < 0) {
    rows.push({ label: 'Nachzahlung', value: fmtEuro(-st.balanceCents), strong: true })
    rows.push(debitOn !== null ? { label: 'Einzug', value: `per Lastschrift am ${fmtDate(debitOn)}` }
      : payOn !== null ? { label: 'Zahlbar', value: `bis zum ${fmtDate(payOn)}` }
        : { label: 'Zahlbar', value: `innerhalb von ${paymentDeadlineDays || 30} Tagen nach Zugang` })
  } else if (st.balanceCents > 0) {
    rows.push({ label: 'Guthaben', value: fmtEuro(st.balanceCents), strong: true })
  } else {
    rows.push({ label: 'Ergebnis', value: 'ausgeglichen', strong: true })
  }
  return rows
}

// ---------- Druck nach DIN 5008 (#415) ----------

// Eine Zeile aus Beschriftung und Wert; ohne Beschriftung steht der Wert allein (Freitext, „Ort, Datum“).
export type LabeledRow = { label: string | null, value: string }

// Der Kontakt des Vermieters ist ein freies Feld („Tel. 0123 456789, E-Mail …“). Für den Informationsblock wird er an
// Zeilenumbruch und Semikolon zerlegt; ein Komma, ein Mittelpunkt oder ein senkrechter Strich trennt nur, wenn danach
// erkennbar Telefon, Telefax, Mobil oder E-Mail folgt (Durchsicht K3: „Sprechzeiten Mo, Mi 9–12 Uhr“ bleibt eine Zeile).
// Telefon und E-Mail werden an ihrem Wort oder an ihrer Gestalt erkannt, alles andere bleibt ohne Beschriftung stehen.
const CONTACT_WORDS: readonly [RegExp, string][] = [
  [/^(?:tel(?:efon)?|fon|phone)\.?$/i, 'Telefon'],
  [/^(?:tele)?fax\.?$/i, 'Telefax'],
  [/^(?:mobil(?:funk)?|handy)\.?$/i, 'Mobil'],
  [/^(?:e-?mail|mail)$/i, 'E-Mail'],
]
function contactRow(part: string): LabeledRow {
  const m = part.match(/^([A-Za-z-]+\.?)\s*:?\s+(.+)$/)
  const word = m ? CONTACT_WORDS.find(([re]) => re.test(m[1] ?? '')) : undefined
  if (m && word) return { label: word[1], value: (m[2] ?? '').trim() }
  if (/^\S+@\S+\.\S+$/.test(part)) return { label: 'E-Mail', value: part }
  if (/^\+?\d[\d\s/()-]{4,}$/.test(part)) return { label: 'Telefon', value: part }
  return { label: null, value: part }
}
export function contactRows(contact: string | null | undefined): LabeledRow[] {
  const rows: LabeledRow[] = []
  for (const line of (contact ?? '').split(/\s*[\n;]\s*/)) {
    // Ungerade Stellen sind die Trenner; ein Stück ohne erkannte Angabe hängt mit seinem Trenner am vorigen.
    const pieces = line.split(/(\s*[,·|]\s*)/)
    let current = ''
    for (let i = 0; i < pieces.length; i += 2) {
      const piece = (pieces[i] ?? '').trim()
      if (current !== '' && piece !== '' && contactRow(piece).label !== null) {
        rows.push(contactRow(current))
        current = piece
      } else {
        current = current === '' ? piece : `${current}${i > 0 ? (pieces[i - 1] ?? '') : ''}${piece}`
      }
    }
    if (current.trim() !== '') rows.push(contactRow(current.trim()))
  }
  return rows
}

// #1011: Welche Mieternummer der Druck nennt, wenn der Schalter „Mieternummer“ an ist. Offen die des Anschreibens, ohne
// Nummer darin die beim Mietverhältnis. Abgeschlossen (`closed`) nur die eingefrorene, wie zugestellt: Ein Stand von vor
// #1011 oder ohne Nummer druckt kein Feld, damit ein Nachdruck wortgleich bleibt (Durchsicht). Ohne Schalter oder ohne
// Nummer `null`.
export function tenantNumberShown(letter: Pick<StatementLetter, 'values'> | null | undefined, tenancy: { tenantNumber?: string } | null | undefined, on: boolean, closed: boolean): string | null {
  if (!on) return null
  const n = (letter?.values.Mieternummer ?? (closed ? '' : tenancy?.tenantNumber) ?? '').trim()
  return n === '' ? null : n
}

// Der Ort aus der Anschrift des Vermieters („Ahornstraße 3, 12345 Musterstadt“): was nach der Postleitzahl steht.
const placeOf = (address: string | undefined): string => (address ?? '').match(/\b\d{5}\s+([^,]+)$/)?.[1]?.trim() ?? ''

// Der Informationsblock rechts neben dem Anschriftfeld (DIN 5008, 125 mm von links): Ansprechpartner, Kontakt, darunter Ort und
// Datum. Aus dem Anschreiben, abgeschlossen also eingefroren; ein Anschreiben ohne Kontakt (vorher eingefroren) nennt nur, was
// es kennt. Ohne Ort steht das Datum mit Beschriftung.
// #1011: `tenantNumber` (nur mit dem Schalter „Mieternummer“, `tenantNumberShown`) steht unter dem Kontakt, vor dem Datum.
export function infoRows(sender: StatementLetter['sender'] | null | undefined, date: string, tenantNumber: string | null = null): LabeledRow[] {
  const rows: LabeledRow[] = []
  const name = (sender?.name ?? '').trim()
  if (name) rows.push({ label: 'Ansprechpartner', value: name })
  rows.push(...contactRows(sender?.contact))
  if (tenantNumber) rows.push({ label: 'Mieternummer', value: tenantNumber })
  const place = placeOf(sender?.address)
  rows.push(place ? { label: null, value: `${place}, ${date}` } : { label: 'Datum', value: date })
  return rows
}

const areaText = (m2: number): string => `${m2.toLocaleString('de-DE', { maximumFractionDigits: 2 })} m²`
const span = (from: string, to: string): string => `${fmtDate(from)} – ${fmtDate(to)}`

// Der Kopf der Aufstellung: wen und was sie betrifft. Die Mindestangaben einer Abrechnung (BGH, Urteil vom 9. April 2008,
// VIII ZR 84/07, Rn. 15: Gesamtkosten, Verteilerschlüssel, Anteil, Vorauszahlungen) stehen in der Tabelle; hier stehen
// Mieter, Mietobjekt, Wohnung und Abrechnungszeitraum, ohne die sich die Abrechnung keinem Mietverhältnis und keinem Jahr
// zuordnen ließe (§ 556 Abs. 3 Satz 1 BGB: jährlich abzurechnen), und die Größen, auf denen die Schlüssel beruhen
// (Wohnfläche, Personen). Der eigene Nutzungszeitraum nur, wenn er vom Abrechnungszeitraum abweicht (Ein- oder Auszug).
// #1011: `tenantNumber` (nur mit dem Schalter „Mieternummer“) steht gleich unter dem Mieter.
export function statementHeadRows(st: Statement, letter: StatementLetter | null, ctx: { period: { from: string, to: string }, persons: string | null, tenantNumber?: string | null }): LabeledRow[] {
  const rows: LabeledRow[] = [{ label: 'Mieter', value: st.tenantName }]
  if (ctx.tenantNumber) rows.push({ label: 'Mieternummer', value: ctx.tenantNumber })
  const premises = (letter?.premises?.address ?? '').trim() || (letter?.values.Objekt ?? '').trim()
  if (premises) rows.push({ label: 'Mietobjekt', value: premises })
  // Praxistest 0.22, Durchsicht S3: Bei Gewerbe, Stellplatz und Lager trägt der Stand die Beschriftungen (`headLabels`,
  // eingefroren mit dem Abschluss); ein älterer Stand ohne sie druckt den Kopf wie damals.
  const head = st.headLabels
  rows.push({ label: head?.unit ?? 'Wohnung', value: st.unitName })
  const area = letter?.premises?.areaM2
  if (typeof area === 'number' && area > 0) rows.push({ label: head?.area ?? 'Wohnfläche', value: `${areaText(area)}${letter?.premises?.areaEstimated ? ' (geschätzt)' : ''}` })
  const days = countOf(st.days, 'Tag', 'Tage')
  const whole = st.periodStart === ctx.period.from && st.periodEnd === ctx.period.to
  rows.push({ label: 'Abrechnungszeitraum', value: whole ? `${span(ctx.period.from, ctx.period.to)} (${days})` : span(ctx.period.from, ctx.period.to) })
  if (!whole) rows.push({ label: 'Ihr Nutzungszeitraum', value: `${span(st.periodStart, st.periodEnd)} (${days})` })
  if (ctx.persons && (head?.persons ?? true)) rows.push({ label: 'Personen', value: ctx.persons })
  // #316 (S1-6b): Kopf der Rechnung (§ 14 Abs. 4 Nr. 2 und 4 UStG): Nummer, sobald ausgestellt, und Steuernummer bzw.
  // USt-IdNr. des Vermieters, aus dem Anschreiben (abgeschlossen eingefroren). Ohne Umsatzsteuer nichts.
  if (isVatInvoice(st)) {
    const number = (letter?.values.Rechnungsnummer ?? '').trim()
    const tax = (letter?.values.SteuernummerVermieter ?? '').trim()
    if (number) rows.push({ label: 'Rechnung Nr.', value: number })
    if (tax) rows.push({ label: vatIdentLabel(tax), value: tax })
  }
  return rows
}

// Der Fußvermerk je Druckseite: welche Abrechnung, welches Objekt, welche Wohnung. Der Name des Mieters steht im Anschriftfeld
// und im Kopf, Kontakt und Bank auf der Briefseite (DIN 5008, Fuß des Geschäftsbriefs), nicht auf jeder Seite. Nennt die
// Wohnung das Ende des Objektnamens schon (Eigentumswohnung „WE 7“), steht es nicht doppelt da.
export function footnoteText(letter: Pick<StatementLetter, 'values'>): string {
  const object = (letter.values.Objekt ?? '').trim()
  const parts = (letter.values.Wohnung ?? '').split(/\s*,\s*/).filter((p) => p !== '')
  const last = object.split(/\s*,\s*/).pop() ?? ''
  const unit = (parts[0] === last && parts.length > 1 ? parts.slice(1) : parts).join(', ')
  return [letter.values.Abrechnung, [object, unit].filter((x) => x).join(', ')].filter((x) => x).join(' · ')
}

// Die Tabelle nach § 35a EStG: je Position mit Lohnanteil die Leistung, der Rechnungsbetrag, der Lohnanteil der Rechnung und
// der Anteil des Mieters daran. Rechnungsbetrag und Lohnanteil kommen aus dem Anschreiben (eingefroren). Ein Anschreiben, das
// vor dieser Änderung eingefroren wurde, kennt sie nicht (`full: false`): Dann zeigt die Tabelle nur Leistung und Ihren
// Anteil, statt leerer Spalten (Durchsicht K2).
// E26 (#316): § 35a EStG begünstigt Aufwendungen privater Haushalte; ein Gewerbemieter kann die Arbeitskosten nicht
// geltend machen. Für eine als Gewerbe gewählte Einheit steht statt der Tabelle dieser Satz; ohne gewählte Art wie bisher.
export function labor35aNotApplicable(st: Pick<Statement, 'unitKind' | 'total35aCents'>): string | null {
  return st.unitKind === 'gewerbe' && st.total35aCents > 0 ? 'Für Gewerbe gibt es keine Bescheinigung nach § 35a EStG.' : null
}
// #698: `groups` trennt nach Art wie das Muster des BMF (Anlage 2, Abschnitte A bis C), mit den Zwischensummen der
// Abrechnung (`total35aByKind`). Leer, solange keine Position eine Art trägt, also auch in jedem früheren Abschluss: Dann
// druckt die Tabelle `rows` wie zuvor.
export type Labor35aRow = { service: string, total: string, labor: string, share: string }
export type Labor35aGroupView = { group: Labor35aGroup, heading: string, rows: Labor35aRow[], subtotal: string }
export function labor35aTable(st: Statement, letter: Pick<StatementLetter, 'labor35a'> | null): { full: boolean, rows: Labor35aRow[], groups: Labor35aGroupView[] } {
  const frozen = letter?.labor35a
  const withLabor = st.rows.filter((r) => (r.labor35aCents ?? 0) > 0)
  const view = (r: SettlementRow): Labor35aRow => {
    const own = frozen?.[r.costItemId]
    return {
      service: r.description && r.description !== r.category ? `${r.category}: ${r.description}` : r.category,
      total: own ? fmtEuro(own.amountCents) : '',
      labor: own ? fmtEuro(own.laborCents) : '',
      share: fmtEuro(r.labor35aCents ?? 0),
    }
  }
  const byKind = st.total35aByKind
  return {
    full: frozen !== undefined,
    rows: withLabor.map(view),
    groups: byKind === undefined ? [] : LABOR_35A_GROUPS.flatMap((group) => {
      const cents = byKind[group]
      return cents === undefined ? [] : [{
        group, heading: LABOR_35A_HEADINGS[group], rows: withLabor.filter((r) => (r.labor35aKind ?? 'ohneAngabe') === group).map(view), subtotal: fmtEuro(cents),
      }]
    }),
  }
}

// Am Bildschirm einer offenen Abrechnung (#698): welche Positionen noch keine Art tragen. Kein Hinweis der Berechnung, denn
// an den Beträgen ändert die Art nichts, und die Bescheinigung gilt auch ohne.
export function labor35aKindMissing(st: Pick<Statement, 'rows'>): string | null {
  const names = [...new Set(st.rows.filter((r) => (r.labor35aCents ?? 0) > 0 && r.labor35aKind === undefined).map((r) => `„${r.description}“`))]
  if (names.length === 0) return null
  return `Ohne Art der Arbeitskosten: ${names.join(', ')}. Wählen Sie sie auf der Seite „Kosten“ an der Position, dann nennt die Bescheinigung je Art eine Zwischensumme.`
}

// Absender fehlt (Praxistest): Ohne Namen des Vermieters (Einstellungen oder Objekt) druckt das Anschreiben weder
// Absender noch Unterschrift, denn beide sind `{Vermieter}`. Eine Anpassung der Vorauszahlungen nach § 560 Abs. 4 BGB
// braucht Textform, und dafür muss die Person des Erklärenden genannt sein (§ 126b BGB). Eine eigene Unterschrift mit
// Namen genügt dafür; mit Briefpapier trägt das Papier den Absender, und Mietfuchs sieht nicht, was darauf steht.
// Eine Warnung, keine Sperre: Gedruckt wird trotzdem.
export function senderMissing(p: { sender: string, signature: string | null, paper: boolean }): boolean {
  if (p.paper) return false
  return p.sender.trim() === '' && (p.signature ?? '').trim() === ''
}
// Abgeschlossen ist der Absender eingefroren (Durchsicht): Ein Name in den Einstellungen ändert das Anschreiben nicht mehr.
// `m`: Marken der Gliederung für den Hinweis der Seite Abrechnung (#1014, pageNotices.ts); die Texte selbst ohne.
export const senderMissingText = (closed: boolean, m: TextMarks = NO_MARKS): string => closed
  ? 'Im abgeschlossenen Anschreiben steht kein Name des Vermieters: Gedruckt werden weder Absender noch Unterschrift. ' +
    'Eine Anpassung der Vorauszahlungen nach § 560 Abs. 4 BGB braucht Textform, und dafür muss die Person des Erklärenden genannt sein (§ 126b BGB). ' +
    `${m.todo}Absender und Unterschrift sind mit der Abrechnung eingefroren: Bitte wieder öffnen, Ihren Namen eintragen und erneut abschließen.`
  : 'Im Anschreiben steht kein Name des Vermieters: Gedruckt werden weder Absender noch Unterschrift. ' +
    'Eine Anpassung der Vorauszahlungen nach § 560 Abs. 4 BGB braucht Textform, und dafür muss die Person des Erklärenden genannt sein (§ 126b BGB). ' +
    `${m.todo}Tragen Sie Ihren Namen in den Einstellungen unter „Name des Vermieters“ ein oder, nur für dieses Objekt, in den Stammdaten beim Objekt.`
export const SENDER_MISSING_TEXT = senderMissingText(false)
export const SENDER_MISSING_CLOSED_TEXT = senderMissingText(true)

// Systemprüfung: Ohne IBAN (Einstellungen bzw. Objekt) bittet der Satz zur Nachzahlung um Überweisung, ohne ein Konto zu
// nennen ({Konto} wird leer). Geprüft wird, was im Anschreiben steht, abgeschlossen also das eingefrorene: die eingesetzte
// IBAN und der Satz selbst. **Ein Hinweis, keine Sperre, und im Zweifel keiner** (Durchsicht S2): nur, wenn ein Satz zur
// Überweisung auffordert („überweisen Sie“, ohne Verneinung im selben Satz) und der Text kein Konto nennt. Wer bar oder per
// Lastschrift kassiert und es so schreibt, bekommt keinen; mit Briefpapier auch nicht, denn das Papier trägt üblicherweise
// die Bankverbindung, und Mietfuchs sieht nicht, was darauf steht (wie `senderMissing`). **Nur auf der Seite Abrechnung**,
// nicht im Cockpit: Das kennt das Briefpapier nicht.
const IBAN_IN_TEXT = /[A-Z]{2}\d{2}(?: ?[0-9A-Z]{4}){2,}/
const asksForTransfer = (sentence: string): boolean => /überweisen Sie/i.test(sentence) && !/(?:^|[^\p{L}])(?:nicht|nichts|kein\p{L}*)(?![\p{L}])/iu.test(sentence)
export function ibanMissing(p: { balanceCents: number, iban: string | null | undefined, sentence: string | null | undefined, paper: boolean }): boolean {
  if (p.paper || p.balanceCents >= 0 || (p.iban ?? '').trim() !== '') return false
  const text = (p.sentence ?? '').trim()
  return !IBAN_IN_TEXT.test(text) && text.split(/(?<=[.!?])\s+/).some(asksForTransfer)
}
export const IBAN_MISSING_TITLE = 'Bankverbindung fehlt'
// Abgeschlossen ist der Satz eingefroren: Eine IBAN in den Einstellungen ändert das Anschreiben nicht mehr. `m` wie oben.
export const ibanMissingText = (closed: boolean, m: TextMarks = NO_MARKS): string => closed
  ? 'Das abgeschlossene Anschreiben bittet um Überweisung der Nachzahlung, nennt aber kein Konto. ' +
    `${m.todo}Der Satz ist mit der Abrechnung eingefroren: Bitte wieder öffnen, die IBAN eintragen und erneut abschließen, oder nennen Sie dem Mieter das Konto auf anderem Weg.`
  : 'Das Anschreiben bittet um Überweisung der Nachzahlung, nennt aber kein Konto: Es ist keine IBAN eingetragen. ' +
    `${m.todo}Tragen Sie die IBAN in den Einstellungen ein oder, nur für dieses Objekt, in den Stammdaten beim Objekt. ` +
    'Zahlt der Mieter bar oder per Lastschrift, ändern Sie stattdessen den Satz zur Nachzahlung über „Anschreiben bearbeiten“.'
export const IBAN_MISSING_TEXT = ibanMissingText(false)
export const IBAN_MISSING_CLOSED_TEXT = ibanMissingText(true)
