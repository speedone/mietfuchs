// Die Prüfung einer gespeicherten Auswertung im Browser (Belegbuchung, #170). Entschieden wird je
// Zeile hier, gerechnet und gebucht auf dem Server: Die Vorschau kommt von dort, und gebucht wird
// genau das, was sie zeigt. Ohne DOM prüfbar (assessment.test.ts); die Komponente
// components/AssessmentReview.tsx rendert nur.
import { formatDayRange } from '../../shared/period.ts'
import type { AssessmentLine, AssessmentView, BookingPreview, CostKey, Labor35aKind, LineCandidate, LineDecision, LineFields, TrafficLight, Unit } from './types'
import { CATEGORIES } from './types'
import { GEWERBE_ONLY_CATEGORY, looksLikeRepayment, unclearCostText } from '../../shared/categories.ts'
import type { Allocation } from '../../shared/allocation.ts'
import { suggestLabor35aKind } from '../../shared/labor35a.ts'
import { CATEGORY_UNCLEAR, informsOnly, powerBesideHeating } from '../../shared/assessment.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { CATEGORY_MISSING, showsTaxUnitField } from '../../shared/costItem.ts'
import { taxUnitOptions } from './costForm'
import { api, ApiError, fmtEuro, parseEuro } from './api'
import { withProperty } from './property'

export type RowAction = '' | 'create' | 'dismiss' | 'release' | `link:${string}`

// Eine Zeile, wie der Nutzer sie gerade sieht: Texte statt Cent, damit er frei korrigieren kann.
export type RowDraft = {
  action: RowAction
  description: string
  category: string
  amount: string
  labor35a: string
  // Art der Arbeitskosten (#698): fehlend heißt nicht angefasst, leer „nicht angegeben“ (`rowLaborKind`).
  labor35aKind?: Labor35aKind | ''
  key: CostKey
  allocation: Allocation | null
  externalTotalAmount: string
  // Nicht umlagefähig (#932): die Einheit, die die Position betrifft; leer oder fehlend heißt ganzes Gebäude.
  taxUnitId?: string
  // Bewusst zusätzlich zu dieser Position (#1360, `LineDecision.besides`); gilt, bis die Zeile eine andere Wahl bekommt
  besides?: string
}

const centsText = (c: number | null): string =>
  c === null ? '' : (c / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
// Ein leeres Feld heißt „nicht gelesen“; was sich nicht lesen lässt, ebenso. Der Server sagt dann,
// was fehlt.
const cents = (raw: string): number | null => (raw.trim() ? parseEuro(raw) : null)

// Vorab angehakt ist, was der Server vorschlägt (`preselected`); sonst entscheidet der Nutzer. Eine
// verworfene Zeile steht als verworfen da: Angezeigt wird, was gespeichert ist.
function initialAction(line: AssessmentLine): RowAction {
  if (line.state === 'dismissed') return 'dismiss'
  return line.state === 'open' && line.suggestion?.preselected ? 'create' : ''
}

export function initialRow(line: AssessmentLine): RowDraft {
  const f = line.suggestion?.fields
  return {
    action: initialAction(line),
    description: f?.description ?? line.description,
    category: f?.category ?? line.category,
    amount: centsText(f ? f.amountCents : line.amountCents),
    labor35a: centsText(f ? f.labor35aCents : line.labor35aCents),
    key: f?.key ?? 'area',
    allocation: f?.allocation ?? null,
    externalTotalAmount: '',
  }
}

export const initialRows = (v: AssessmentView): Record<number, RowDraft> =>
  Object.fromEntries(v.lines.map((l) => [l.idx, initialRow(l)]))

// Die enthaltene Umsatzsteuer einer Zeile aus der E-Rechnung (#316), als Satz unter dem Betrag der kompakten Maske. Nur
// im Objekt mit einem Mieter mit Umsatzsteuer (`inputVatApplies`, derselbe Maßstab, nach dem der Server sie bucht; kommt die
// Zeile woandershin als der Beleg, zählt ihr eigener Zeitraum, #1033) und
// nur zum gelesenen Betrag: Wer ihn berichtigt, bucht die Position ohne Steuer (bookingPlan.ts).
export function lineVatNote(v: Pick<AssessmentView, 'inputVatApplies'>, line: AssessmentLine, row: RowDraft): string | null {
  if ((line.inputVatApplies ?? v.inputVatApplies) !== true || line.inputVatCents == null || line.amountCents === null) return null
  if (cents(row.amount) !== line.amountCents) return `Umsatzsteuer der E-Rechnung gilt nur für ${fmtEuro(line.amountCents)}; tragen Sie sie im Formular der Position ein.`
  return `darin ${fmtEuro(line.inputVatCents)} Umsatzsteuer (E-Rechnung)`
}

// Die Art der Arbeitskosten einer Zeile (#698): die eigene Wahl, sonst der Vorschlag nach Kostenart und Beschreibung. Ist die
// Kostenart selbst nur geraten und noch so, bleibt die Art offen; `suggested` nennt den Vorschlag dann daneben.
export function rowLaborKind(row: RowDraft, line: Pick<AssessmentLine, 'category' | 'categoryGuessed'>): { kind: Labor35aKind | ''; suggested: Labor35aKind | null } | null {
  if ((cents(row.labor35a) ?? 0) <= 0) return null
  const suggested = suggestLabor35aKind(row.category, row.description)
  const open = line.categoryGuessed && row.category === line.category
  const kind = row.labor35aKind ?? (open ? '' : suggested ?? '')
  return { kind, suggested: kind === '' ? suggested : null }
}

// Was die Zeile zur Art zeigt und sendet: beim Anlegen immer, beim Verknüpfen nur, wenn die Position noch keine nennt und noch
// keine Zeile trägt (`laborKindOpen`, etwa eine Schätzung ohne Lohnanteil). Sonst behält die Position ihre Art.
export function shownLaborKind(row: RowDraft, line: AssessmentLine): ReturnType<typeof rowLaborKind> {
  if (row.action === '' || row.action === 'create') return rowLaborKind(row, line)
  if (!row.action.startsWith('link:')) return null
  const id = row.action.slice('link:'.length)
  return linkChoices(line, row).some((c) => c.id === id && c.laborKindOpen === true) ? rowLaborKind(row, line) : null
}

export function fieldsOf(row: RowDraft, line: Pick<AssessmentLine, 'category' | 'categoryGuessed'>): LineFields {
  const labor = rowLaborKind(row, line)
  return {
    description: row.description,
    category: row.category,
    amountCents: cents(row.amount),
    labor35aCents: cents(row.labor35a),
    ...(labor?.kind ? { labor35aKind: labor.kind } : {}),
    key: row.key,
    // Wer den Schlüssel wechselt, verlässt den gemerkten (AiKeyCell setzt ihn dann auf null, bei „nach Verbrauch“ auf
    // einen neuen mit Zählertyp).
    allocation: row.allocation && row.allocation.key === row.key ? row.allocation : null,
    externalTotalCents: cents(row.externalTotalAmount),
    ...taxUnitOf(row.category, row.taxUnitId),
  }
}

// Die Einheit geht nur dort an den Server, wo das Formular „Betrifft (für die Steuer)“ zeigt (#163, `showsTaxUnitField`);
// ohne Wahl fehlt der Schlüssel, die Entscheidung ist dann dieselbe wie vor #932.
const taxUnitOf = (category: string, taxUnitId: string | undefined): Pick<LineFields, 'taxUnitId'> =>
  (showsTaxUnitField(category) && taxUnitId ? { taxUnitId } : {})

// Die Wahl „Betrifft (für die Steuer)“ einer nicht umlagefähigen Zeile (#932): dieselben Einträge wie im Kostenformular
// (`taxUnitOptions`, ohne „bestimmte Einheiten“), mit den Einheiten des Objekts der Auswertung. Ohne Einheiten und ohne Wahl
// keine Wahl (leere Liste, kein Feld). Eine gewählte Einheit, die es dort nicht (mehr) gibt, steht immer darin, auch ohne
// Einheiten: Angezeigt wird, was gesendet wird; der Server lehnt sie mit Satz ab.
export function taxUnitChoices(units: readonly Unit[], propertyId: string | null, selected: string): { value: string; label: string }[] {
  const own = units.filter((u) => propertyId !== null && u.propertyId === propertyId)
  if (own.length === 0 && selected === '') return []
  const choices = taxUnitOptions(own, { some: false })
  return selected === '' || own.some((u) => u.id === selected) ? choices : [...choices, { value: selected, label: 'Einheit nicht im Objekt' }]
}

// Eine Wahl im Feld „Betrifft“: die Vorgabe (ganzes Gebäude) ist kein Wert, damit der Entwurf danach wieder dem beim
// Öffnen gleicht (`sameDraft`) und nichts als geändert gilt.
export const taxUnitPatch = (value: string): { taxUnitId?: string } => ({ taxUnitId: value === '' ? undefined : value })

// Die Entscheidungen, die an den Server gehen. Eine Zeile ohne Wahl bleibt offen; gebuchte Zeilen
// lassen sich nur lösen, und das nur, wenn sie verknüpft sind (eine angelegte löst man durch
// Löschen der Position).
export function decisionsOf(view: AssessmentView, rows: Record<number, RowDraft>): LineDecision[] {
  const out: LineDecision[] = []
  for (const line of view.lines) {
    const row = rows[line.idx]
    if (!row || row.action === '') continue
    if (row.action === 'release') {
      if (line.state === 'linked') out.push({ idx: line.idx, action: 'release' })
      continue
    }
    if (line.state !== 'open' && line.state !== 'dismissed') continue
    if (row.action === 'create') out.push({ idx: line.idx, action: 'create', fields: fieldsOf(row, line), ...(row.besides ? { besides: row.besides } : {}) })
    // Schon verworfen und dabei geblieben ist keine Entscheidung.
    else if (row.action === 'dismiss') { if (line.state === 'open') out.push({ idx: line.idx, action: 'dismiss' }) }
    else {
      const costItemId = row.action.slice('link:'.length)
      const kind = shownLaborKind(row, line)?.kind
      out.push({ idx: line.idx, action: 'link', costItemId, amountCents: cents(row.amount), labor35aCents: cents(row.labor35a), ...(kind ? { labor35aKind: kind } : {}) })
    }
  }
  return out
}

// Die Gründe der Ampel, die nach den Eingaben in der Zeile noch gelten (#1207): Ist die Kostenart gewählt, fehlt sie nicht
// mehr; nennt die Beschreibung keine Tilgung mehr, warnt auch die Begründung nicht. Alles andere sagt der Server.
export function openReasons(line: AssessmentLine, row: RowDraft | undefined): string[] {
  const reasons = line.suggestion?.reasons ?? []
  if (!row) return reasons
  const chosen = line.category === '' && row.category !== ''
  const unclear = unclearCostText(line.description)
  const resolved = unclear !== null && unclearCostText(row.description) !== unclear
  return reasons.filter((r) => !(chosen && (r === `Nicht übernehmbar: ${CATEGORY_MISSING}` || r === CATEGORY_UNCLEAR)) && !(resolved && r === unclear))
}

// Womit eine Zeile verknüpft werden kann: Kandidaten, deren Betrag nicht an weiteren Angaben hängt
// (die öffnet man im Formular), dazu die Positionen, die aus diesem Beleg schon gebucht sind (`sameReceipt`: eine
// Rechnung mit vielen Zeilen als eine Position), und nie, wenn die Zeile eine Gutschrift ist.
export function linkChoices(line: AssessmentLine, row: RowDraft): LineCandidate[] {
  const amount = cents(row.amount)
  if (amount !== null && amount < 0) return []
  const candidates = (line.suggestion?.candidates ?? []).filter((c) => !c.formOnly)
  return [...candidates, ...(line.suggestion?.sameReceipt ?? []).filter((c) => !candidates.some((k) => k.id === c.id))]
}

// Ist das Ziel eine Position, die aus diesem Beleg schon gebucht ist? Die Auswahl sagt dann, dass der Betrag dazukommt.
export const fromSameReceipt = (line: AssessmentLine, id: string): boolean =>
  (line.suggestion?.sameReceipt ?? []).some((c) => c.id === id) && !(line.suggestion?.candidates ?? []).some((c) => c.id === id)

// Die Notizen einer E-Rechnung, getrennt nach dem, was sie sagen (shared/assessment.ts, `informsOnly`): Zweifel an der
// Rechnung (färben jede Zeile rot) und bloße Information (bezahlte Abschläge).
export function noteGroups(v: Pick<AssessmentView, 'eInvoiceNotes'>): { doubts: string[]; info: string[] } {
  return { doubts: v.eInvoiceNotes.filter((n) => !informsOnly(n)), info: v.eInvoiceNotes.filter(informsOnly) }
}

// Die Begründungen unter der Tabelle: jede einmal, in der schlechtesten Farbe der Zeilen, die sie nennen. Eine Rechnung
// mit 14 Zeilen zeigte sonst dieselben Sätze 14-mal. Was schon als Notiz der E-Rechnung im Kasten darüber steht, kommt
// hier nicht noch einmal.
// Mit `rows` ohne die Gründe, die eine Eingabe in der Zeile schon erledigt hat (`openReasons`).
// Gilt ein Grund nur für einen Teil der offenen Zeilen, steht ihre Beschreibung davor (#1033): Mit Leistungszeiträumen je
// Zeile gehen Zeilen eines Belegs verschieden, und „diese Zeile“ unter der Tabelle sagte sonst nicht, welche.
const NAMED_LINES = 3
function linesPrefix(all: readonly string[]): string {
  const names = [...new Set(all)]
  const more = names.length - NAMED_LINES
  return `${names.slice(0, NAMED_LINES).map((n) => `„${n}“`).join(', ')}${more > 0 ? ` und ${more} weitere` : ''}: `
}
export function reasonChips(v: Pick<AssessmentView, 'lines' | 'eInvoiceNotes'>, rows: Record<number, RowDraft> = {}): { text: string; level: TrafficLight }[] {
  const chips = new Map<string, { level: TrafficLight; names: string[] }>()
  const open = v.lines.filter((l) => l.state === 'open').length
  for (const l of v.lines) {
    const s = l.suggestion
    if (l.state !== 'open' || !s || s.level === 'gruen') continue
    for (const r of openReasons(l, rows[l.idx])) {
      if (v.eInvoiceNotes.includes(r)) continue
      const known = chips.get(r)
      chips.set(r, { level: known?.level === 'rot' ? 'rot' : s.level, names: [...(known?.names ?? []), rows[l.idx]?.description || l.description || `Zeile ${l.idx + 1}`] })
    }
  }
  return [...chips].map(([text, { level, names }]) => ({ text: names.length < open ? `${linesPrefix(names)}${text}` : text, level }))
}

// Die Jahre zur Wahl im Feld „Jahr der Buchung“: um das gespeicherte herum, dazu immer das gewählte Jahr
// (`requestedYear`). Liest die KI ein weit früheres Jahr aus dem Beleg, rät der Hinweis der Zeile, das Jahr der Buchung zu
// ändern; das gewählte muss dann in der Liste stehen. Das gespeicherte steht immer darin (der angezeigte Wert eines
// Auswahlfelds muss dem gespeicherten entsprechen). Bei abweichendem Zeitraum führt das gewählte Jahr in den gewählten
// Zeitraum zurück (der Server bildet ihn aus dem Jahr); das Jahr, in dem er beginnt, gehört nicht dazu: Bei Oktober bis
// September führte es in den Vorzeitraum.
export function yearOptions(v: Pick<AssessmentView, 'year' | 'requestedYear'>): number[] {
  const years = new Set([v.year - 2, v.year - 1, v.year, v.year + 1])
  if (v.requestedYear !== null) years.add(v.requestedYear)
  return [...years].sort((a, b) => a - b)
}

// Der Satz zu bezahlten Abschlägen im Kasten der Auswertung (`noteGroups().info`): warum die Zeilen nicht vorab angehakt sind.
export const PREPAID_ADVICE = 'Haben Sie diese Abschläge oder Anzahlungen schon einzeln als Kosten gebucht, dürfen sie nicht zusätzlich zählen: Prüfen Sie das, bevor Sie diese Rechnung buchen.'

// Steht der Grund einer Ampel nur im Kasten der Rechnung über der Tabelle (`reasonChips` nennt ihn nicht noch einmal),
// sagt die Ampel es Vorlesern; der `title` allein erreicht sie nicht. Rot: wenn eine Notiz mit Zweifel unter den Gründen
// ist (sie allein macht schon rot). Gelb: nur, wenn die Zeile keinen anderen Grund hat; steht einer in den Begründungen
// unter der Tabelle (Gutschrift, erratene Kostenart), erklärt er die Farbe, und der Verweis führte in die Irre.
export function ampelNote(v: Pick<AssessmentView, 'eInvoiceNotes'>, line: AssessmentLine): string | null {
  const s = line.suggestion
  if (!s || s.level === 'gruen') return null
  const noted = s.reasons.filter((r) => v.eInvoiceNotes.includes(r))
  if (s.level === 'rot' && noted.some((r) => !informsOnly(r))) return 'Rot: siehe Hinweis zur Rechnung über der Tabelle'
  return s.level === 'gelb' && noted.length > 0 && noted.length === s.reasons.length ? 'Gelb: siehe Hinweis zur Rechnung über der Tabelle' : null
}

// Was die Auswahl einer Zeile zeigt und was von ihr gebucht wird, ist dasselbe: Ein Ziel zum
// Verknüpfen, das nicht mehr angeboten wird (Betrag ins Negative berichtigt, Kandidat nach einer
// anderen Buchung weggefallen), gilt als „offen lassen“. Sonst zeigte der Browser den ersten
// Eintrag der Liste und gebucht würde etwas anderes als das Sichtbare (CLAUDE.md, Auswahlfelder).
export function shownRow(line: AssessmentLine, row: RowDraft): RowDraft {
  if (!row.action.startsWith('link:')) return row
  const id = row.action.slice('link:'.length)
  return linkChoices(line, row).some((c) => c.id === id) ? row : { ...row, action: '' }
}

// Nach „Trotzdem anlegen“ oder „Trotzdem verknüpfen“: dieselben Entscheidungen, die bestätigten
// Zeilen ausdrücklich. Verknüpfen fragt nach, wenn eine erneut ausgewertete Zeile an eine schon aus
// demselben Beleg gebuchte Position soll, denn das addiert ihren Betrag (Integrationsdurchsicht, H1).
export function withConfirmed(decisions: readonly LineDecision[], idxs: readonly number[]): LineDecision[] {
  return decisions.map((d) => (d.action !== 'dismiss' && idxs.includes(d.idx) ? { ...d, despiteCandidates: true } : d))
}

// „Zusätzlich anlegen“ in der Rückfrage (#1360): Alle Zeilen, die den Betrag dieser Positionen ersetzt hätten, legen stattdessen neu an.
export function rowsBesides(rows: Record<number, RowDraft>, questions: BookingPreview['confirm']): Record<number, RowDraft> {
  const targets = new Set(questions.flatMap((q) => (q.besides ? [q.besides] : [])))
  return Object.fromEntries(Object.entries(rows).map(([idx, row]) => {
    const id = row.action.startsWith('link:') ? row.action.slice('link:'.length) : ''
    return [idx, targets.has(id) ? { ...row, action: 'create' as const, besides: id } : row]
  }))
}

// Die Überschrift der Rückfrage, nach dem, was gefragt wird: „Schon erfasst?“ passt nur zu einer möglichen Doppelung (#1033).
export function confirmTitle(questions: BookingPreview['confirm']): string {
  const topics = new Set(questions.map((q) => q.topic))
  if (topics.size !== 1) return 'So buchen?'
  if (topics.has('replace')) return questions.some((q) => q.besides) ? 'Betrag ersetzen oder zusätzlich anlegen?' : 'Betrag ersetzen?'
  return topics.has('duplicate') ? 'Schon erfasst?' : topics.has('taxYear') ? 'In einem anderen Steuerjahr?' : 'So buchen?'
}

// Die Beschriftung des Knopfs der Rückfrage, nach dem, was bestätigt wird.
export function confirmLabel(decisions: readonly LineDecision[], questions: BookingPreview['confirm']): string {
  if (questions.length > 0 && questions.every((q) => q.topic === 'replace')) return 'Betrag ersetzen'
  const idxs = questions.map((q) => q.idx)
  const kinds = new Set(decisions.filter((d) => idxs.includes(d.idx)).map((d) => d.action))
  if (kinds.size === 1 && kinds.has('link')) return 'Trotzdem verknüpfen'
  if (kinds.has('link')) return 'Trotzdem buchen'
  return 'Trotzdem anlegen'
}

// Grün im Sinne von „Alle grünen übernehmen“: offen, vom Server grün bewertet und vorab angehakt.
// Die Zählung der Schnellerfassung und die Übernahme nehmen beide diese Bedingung, damit nie mehr
// angezeigt wird, als gebucht würde.
export const isGreen = (l: AssessmentLine): boolean =>
  l.state === 'open' && !!l.suggestion?.preselected && l.suggestion.level === 'gruen'

// „Alle grünen übernehmen“: die grünen Zeilen mit dem Vorschlag des Servers. Eingaben, die noch in
// einer Tabelle stehen, gelten dabei nicht; wer etwas geändert hat, bucht diese Zeile mit
// „Vorschau“ und „Buchen“.
export function greenDecisions(view: AssessmentView): LineDecision[] {
  return view.lines.flatMap((l): LineDecision[] => (isGreen(l) && l.suggestion ? [{ idx: l.idx, action: 'create', fields: l.suggestion.fields }] : []))
}

// Grüne Zeilen, deren Eingaben vom Vorschlag abweichen (Durchsicht zu #795, S2): „Alle grünen übernehmen“ bucht den
// Vorschlag des Servers, eine geänderte Zeile (Schlüssel, Betrag, verworfen …) also nicht so, wie sie dasteht. Der Eingang
// hält eine solche Auswertung zurück wie eine mit ungespeichertem Jahr; gebucht wird sie mit „Vorschau“ und „Buchen“.
export function editedGreenLines(view: AssessmentView, rows: Record<number, RowDraft>): number[] {
  return view.lines.flatMap((l) => {
    const row = rows[l.idx]
    if (!row || !isGreen(l) || !l.suggestion) return []
    const fresh = initialRow(l)
    const same = row.action === fresh.action && JSON.stringify(fieldsOf(row, l)) === JSON.stringify(fieldsOf(fresh, l))
    return same ? [] : [l.idx]
  })
}

// Die Kostenarten zur Wahl, samt der gespeicherten, auch wenn es sie in der Liste nicht (mehr)
// gibt (Altbestand aus dem Vorjahr): Sonst zeigte das Auswahlfeld den ersten Eintrag, und gebucht
// würde etwas anderes als das Sichtbare (wie costKeyOptions und meterTypeOptions).
// „Sonstige, nur Gewerbe laut Vertrag“ (#316) wählt der Vermieter an der Position, nicht beim Prüfen eines Belegs: Sie
// steht hier nur, wenn sie gespeichert ist.
export function categoryOptions(stored: string): string[] {
  const list = CATEGORIES.filter((c) => c !== GEWERBE_ONLY_CATEGORY || c === stored)
  // Leer ist keine Kostenart: Die Auswahl zeigt dafür „Bitte wählen“ (#1207).
  return stored === '' || list.includes(stored) ? list : [...list, stored]
}

const laborText = (c: number | null): string => (c === null ? 'keiner' : fmtEuro(c))

// Die Vorschau in Sätzen, je Position eine Zeile. Eine neue Position nennt ihr Jahr: Es ist das
// Jahr aus dem Beleg und kann vom gewählten abweichen (Schlussdurchsicht, I1); nach dem Buchen
// stünde sie sonst nicht in der Liste, die man gerade ansieht, und niemand wüsste, wo sie ist.
// Bei abweichendem Rhythmus nennt jede Position ihren Zeitraum (`periodLabel`, #985, Gegenprüfung): Das Jahr allein sagt
// dort nicht, ob in den Rumpf oder den Zeitraum danach gebucht wird.
export function previewLines(p: BookingPreview): string[] {
  return p.items.map((i) => {
    if (i.costItemId === null) {
      const place = i.periodLabel ?? i.year
      return `Neu für ${i.heatingPeriodLabel ? `die Heizperiode ${i.heatingPeriodLabel} (auf der Seite Kosten unter ${place})` : place}: „${i.description}“ (${i.category}) ${fmtEuro(i.afterCents)}${i.afterLabor35aCents ? `, davon §35a-Lohn ${fmtEuro(i.afterLabor35aCents)}` : ''}`
    }
    const name = `„${i.description}“${i.periodLabel ? ` (${i.periodLabel})` : ''}`
    const labor = i.beforeLabor35aCents !== i.afterLabor35aCents ? `; §35a-Lohn ${laborText(i.beforeLabor35aCents)} → ${laborText(i.afterLabor35aCents)}` : ''
    if (i.beforeCents === i.afterCents) return `${name} bleibt bei ${fmtEuro(i.afterCents)}${labor}`
    return `${name}: ${fmtEuro(i.beforeCents ?? 0)} → ${fmtEuro(i.afterCents)}${labor}`
  })
}

// Wohin gebucht wird: nach der Vorschau, wenn eine Verknüpfung den Beleg in den gewählten Zeitraum zieht (#985,
// Gegenprüfung), sonst nach der Ansicht. Hinweis auf einen abgeschlossenen Zeitraum und Umsatzsteuer der Zeilen folgen ihm,
// so rechnen Ansicht und Buchung mit demselben Zeitraum.
type BookingTarget = Pick<AssessmentView, 'targetPeriod' | 'targetLabel' | 'inputVatApplies'>
export function bookingTarget(v: BookingTarget, p: BookingPreview | null): BookingTarget {
  if (p?.targetPeriod === undefined) return { targetPeriod: v.targetPeriod, targetLabel: v.targetLabel, inputVatApplies: v.inputVatApplies }
  return { targetPeriod: p.targetPeriod, targetLabel: p.targetLabel, inputVatApplies: p.inputVatApplies }
}

// Was nach dem Buchen als erledigt dasteht: die Sätze der Vorschau und ihre Hinweise. Eine Buchung,
// die nur verwirft, hat keine Position, aber einen Hinweis je verworfener Zeile; ohne ihn stünde
// dort ein leeres „✓ Gebucht:“ (Schlussdurchsicht, I2).
export const bookedLines = (p: BookingPreview): string[] => [...previewLines(p), ...p.notices]

// Die Gestalt der Zeilen einer Auswertung: Nummer und Zustand je Zeile. Ändert sie sich, gelten
// Eingaben, Vorschau und Erfolgsmeldung einer Karte nicht mehr.
export const linesShape = (v: AssessmentView): string => v.lines.map((l) => `${l.idx}:${l.state}`).join('|')

// ---------- Gestalt der Antworten ----------
//
// Was der Server in einer Ablehnung mitschickt, wird an seinen Feldern erkannt und nicht
// behauptet: Ein Rumpf anderer Gestalt (ein Proxy, eine ältere Fassung des Servers) wird als
// Fehler weitergegeben, statt als Vorschau oder Auswertung in die Oberfläche zu geraten.
const fieldOf = (v: unknown, key: string): unknown => (v !== null && typeof v === 'object' ? Reflect.get(v, key) : undefined)

export function isPreview(v: unknown): v is BookingPreview {
  return Array.isArray(fieldOf(v, 'items')) && Array.isArray(fieldOf(v, 'notices')) && Array.isArray(fieldOf(v, 'errors')) &&
    Array.isArray(fieldOf(v, 'confirm')) && typeof fieldOf(v, 'token') === 'string'
}

export function isAssessment(v: unknown): v is AssessmentView {
  return typeof fieldOf(v, 'id') === 'string' && typeof fieldOf(v, 'file') === 'string' && Array.isArray(fieldOf(v, 'lines')) &&
    typeof fieldOf(v, 'open') === 'boolean' && typeof fieldOf(v, 'year') === 'number'
}

// ---------- Abrufe ----------

export const loadOpenAssessments = (propertyId: string | null | undefined, signal?: AbortSignal): Promise<AssessmentView[]> =>
  api<AssessmentView[]>(withProperty('/api/assessments?open=1', propertyId), signal ? { signal } : undefined)

export const planDecisions = (id: string, decisions: readonly LineDecision[]): Promise<BookingPreview> =>
  api<BookingPreview>(`/api/assessments/${encodeURIComponent(id)}/plan`, { method: 'POST', body: JSON.stringify({ decisions }) })

export const changeAssessmentYear = (id: string, year: number): Promise<AssessmentView> =>
  api<AssessmentView>(`/api/assessments/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ year }) })

// Den Beleg nach Zahlung statt nach Leistungszeitraum buchen, oder zurück (#1033). `paidOn` nur, wenn die Karte nach dem
// Zahlungsdatum fragt (abweichendes Abrechnungsjahr); leer heißt: das Rechnungsdatum.
export const changeByPayment = (id: string, byPayment: boolean, paidOn?: string): Promise<AssessmentView> =>
  api<AssessmentView>(`/api/assessments/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ byPayment, ...(byPayment && paidOn !== undefined ? { paidOn: paidOn || null } : {}) }) })

// Was die Rechnung für eine Zeile als Leistungszeitraum nennt, so wie es dasteht (#1033); ohne eigene Angabe null.
export function lineServiceText(l: Pick<AssessmentLine, 'serviceFrom' | 'serviceTo'>): string | null {
  const { serviceFrom: from, serviceTo: to } = l
  if (from && to) return `Leistungszeitraum laut Rechnung: ${from <= to ? formatDayRange(from, to) : `${formatDayRange(from, from)} bis ${formatDayRange(to, to)}`}`
  if (from) return `Leistungsbeginn laut Rechnung: ${formatDayRange(from, from)}`
  return to ? `Leistungsende laut Rechnung: ${formatDayRange(to, to)}` : null
}

// Verwirft die offenen Zeilen einer Auswertung (#1106): wie „Verwerfen“ je Zeile und „Buchen“, in einem Zug. Der Beleg
// bleibt, wo er ist; an Positionen ändert sich nichts. Für „Vorschläge verwerfen“ im Eingang und für das Zuordnen eines
// Belegs mit offener Auswertung (Eingang und Ordner). Ohne offene Zeile geschieht nichts.
export async function dismissOpenLines(v: Pick<AssessmentView, 'id' | 'lines'>): Promise<void> {
  const decisions: LineDecision[] = v.lines.filter((l) => l.state === 'open').map((l) => ({ idx: l.idx, action: 'dismiss' }))
  if (decisions.length === 0) return
  const preview = await planDecisions(v.id, decisions)
  const result = await bookDecisions(v.id, decisions, preview.token)
  if (result.kind !== 'done') throw new Error(result.message)
}

export type BookResult =
  | { kind: 'done'; changed: boolean; assessment: AssessmentView; preview: BookingPreview }
  | { kind: 'refused' | 'stale'; message: string; preview: BookingPreview }
  | { kind: 'conflict'; message: string; assessment: AssessmentView }

const UNREADABLE = 'Die Antwort des Servers auf die Buchung ist unlesbar. Bitte laden Sie die Seite neu und sehen Sie nach, was gebucht ist.'

// Bucht und übersetzt die Ablehnungen des Servers (bookingResponse in server/src/bookingPlan.ts):
// 400 mit Vorschau (Fehler oder offene Rückfrage), 409 mit Vorschau (Stand geändert) und 409 mit
// Auswertung (anders gebucht). Alles andere wirft wie `api()`.
export async function bookDecisions(id: string, decisions: readonly LineDecision[], token: string): Promise<BookResult> {
  let r: unknown
  try {
    r = await api<unknown>(`/api/assessments/${encodeURIComponent(id)}/book`, { method: 'POST', body: JSON.stringify({ decisions, token }) })
  } catch (e) {
    if (!(e instanceof ApiError)) throw e
    const { preview, assessment } = e.data
    if (e.status === 409 && isAssessment(assessment)) return { kind: 'conflict', message: e.message, assessment }
    if ((e.status === 409 || e.status === 400) && isPreview(preview)) return { kind: e.status === 409 ? 'stale' : 'refused', message: e.message, preview }
    throw e
  }
  const changed = fieldOf(r, 'changed')
  const assessment = fieldOf(r, 'assessment')
  const preview = fieldOf(r, 'preview')
  if (typeof changed !== 'boolean' || !isAssessment(assessment) || !isPreview(preview)) throw new Error(UNREADABLE)
  return { kind: 'done', changed, assessment, preview }
}

// Sichtprüfung E30: Die Kennzeichnung offener Zeilen trägt die Farbe der schlechtesten Ampel, nicht Grün für „bitte
// prüfen“ (#490, auf der früheren Ablage der Seite Kosten vorher immer gelb).
export function openBadgeClass(v: Pick<AssessmentView, 'lines'>): 'badge red' | 'badge amber' | 'badge green' {
  const levels = v.lines.filter((l) => l.state === 'open').map((l) => l.suggestion?.level)
  return levels.includes('rot') ? 'badge red' : levels.includes('gelb') ? 'badge amber' : 'badge green'
}

// ---------- Alle Zeilen als eine Position (Durchsicht der Systemprüfung) ----------
//
// Eine Rechnung mit vielen Zeilen einer Kostenart (Energie, Wasser) soll eine Kostenposition werden. Gebucht wird mit einer
// Entscheidung über alle gewählten Zeilen (`joined`): Der Planer des Servers prüft jede mit der gewählten Kostenart und bucht
// alle oder keine (Nachprüfung #1315; vorher zwei Schritte, deren zweiter scheitern konnte).
// Es gelten die Angaben des Servers; Eingaben, die noch in der Tabelle stehen, gelten dabei nicht (wie
// bei „Alle grünen übernehmen“).

// `labor`: ob der §35a-Lohnanteil der Zeilen mitkommt (nur von Belang, wenn eine Zeile einen nennt, `combineLabor`).
// `taxUnitId` (#932): die Einheit, die eine nicht umlagefähige Position betrifft; fehlt sie, das ganze Gebäude.
export type CombineDraft = { category: string; description: string; labor: boolean; labor35aKind?: Labor35aKind | ''; taxUnitId?: string }

// `skip`: im Fenster abgewählte Zeilen; sie bleiben offen.
type CombineView = Pick<AssessmentView, 'lines' | 'propertyId'> & { skip?: readonly number[] }

const positiveLines = (v: Pick<AssessmentView, 'lines'>): AssessmentLine[] =>
  v.lines.filter((l) => l.state === 'open' && l.suggestion !== null && l.amountCents !== null && l.amountCents > 0)

// Die Zeilen, die zusammen eine Position werden können: offen, mit gelesenem Betrag über 0. Gutschriften werden nie
// verrechnet und bleiben offen. Angeboten wird die Aktion erst ab zwei solchen Zeilen und nur mit Objekt. Kommen sie nach
// ihrem eigenen Leistungszeitraum an verschiedene Stellen (#1033, `place`), die größte Gruppe, bei gleicher Zahl die erste.
export const combinableLines = (v: CombineView): AssessmentLine[] => offeredLines(v).filter((l) => !(v.skip ?? []).includes(l.idx))
// Dieselben mit den abgewählten: die Liste im Fenster.
export function offeredLines(v: CombineView): AssessmentLine[] {
  if (v.propertyId === null) return []
  const lines = positiveLines(v)
  const byPlace = new Map<string | undefined, AssessmentLine[]>()
  for (const l of lines) byPlace.set(l.place, [...(byPlace.get(l.place) ?? []), l])
  const largest = [...byPlace.values()].reduce<AssessmentLine[]>((best, g) => (g.length > best.length ? g : best), [])
  return largest.length >= 2 ? largest : []
}

// Welche Zeilen im Fenster abgewählt sind: was der Nutzer selbst gewählt hat (`picked`), sonst bei Heizkosten die Zeilen, die als kalte
// Kosten erkannt sind, und Strom, der nicht erkennbar zur Heizung gehört (Geldprüfung #1315): Allgemeinstrom neben Gas würde sonst nach
// dem Heizverbrauch verteilt.
export function combineSkip(v: Pick<AssessmentView, 'lines' | 'propertyId'>, category: string, picked: Readonly<Record<number, boolean>>): number[] {
  const isOther = (l: AssessmentLine): boolean => l.category !== '' && l.category !== HEATING_CATEGORY
  // Sind alle Zeilen als etwas anderes erkannt, ist eher die Kostenart falsch gelesen; dann bleibt nur der Strom abgewählt.
  const some = offeredLines(v).some((l) => !isOther(l) && !powerBesideHeating(l))
  const cold = (l: AssessmentLine): boolean => category === HEATING_CATEGORY && (powerBesideHeating(l) || (some && isOther(l)))
  return offeredLines(v).filter((l) => !(picked[l.idx] ?? !cold(l))).map((l) => l.idx)
}

const laborOf = (l: AssessmentLine): number | null => (l.suggestion ? l.suggestion.fields.labor35aCents : l.labor35aCents)

// Der §35a-Lohnanteil, den die Position bekäme: die Summe der Zeilen, die einen nennen (die Summenregel des Planers).
// `guessed`: Mindestens einer ist nur aus der Art der Position vorgeschlagen (`laborGuessed`) und wird nie still
// übernommen. `null`, wenn keine Zeile einen Lohnanteil über 0 nennt.
export function combineLabor(v: CombineView): { cents: number; guessed: boolean } | null {
  const lines = combinableLines(v).filter((l) => (laborOf(l) ?? 0) > 0)
  if (lines.length === 0) return null
  return { cents: lines.reduce((t, l) => t + (laborOf(l) ?? 0), 0), guessed: lines.some((l) => l.laborGuessed) }
}

// Kommt der Lohnanteil mit? Ohne Lohn in den Zeilen gehen ihre Angaben unverändert an den Planer.
const keepsLabor = (v: CombineView, draft: CombineDraft): boolean => draft.labor || combineLabor(v) === null

// Die Art der Arbeitskosten der einen Position (#698): die eigene Wahl, sonst die, die alle Zeilen mit Lohnanteil gemeinsam
// haben. Nennen sie verschiedene oder fehlt eine, bleibt sie offen, denn eine Position trägt nur eine Art.
export function combineLaborKind(v: CombineView, draft: Pick<CombineDraft, 'labor35aKind'>): Labor35aKind | '' {
  if (draft.labor35aKind !== undefined) return draft.labor35aKind
  const kinds = new Set(combinableLines(v).filter((l) => (laborOf(l) ?? 0) > 0).map((l) => l.suggestion?.fields.labor35aKind))
  const [only] = kinds
  return kinds.size === 1 && only !== undefined ? only : ''
}

// Nennen die Zeilen mit Lohnanteil Dienstleistung und Handwerk nebeneinander? Dann schlägt das Fenster keine Art vor und rät,
// die Zeilen getrennt anzulegen: Eine Position trägt nur eine Art, und die Bescheinigung ordnete den ganzen Lohn einer zu.
export const combineMixedLabor = (v: CombineView): boolean =>
  new Set(combinableLines(v).flatMap((l) => ((laborOf(l) ?? 0) > 0 ? suggestLabor35aKind(l.suggestion?.fields.category ?? l.category, l.suggestion?.fields.description ?? l.description) ?? [] : []))).size > 1

// Der Satz im Fenster, wenn eine der Zeilen Tilgung oder eine Rate ist (#1207), sonst null: Als eine Position zählte die
// Tilgung mit zu den Werbungskosten. Angelegt wird sie nur nach einer Rückfrage.
export const combineLoanText = (v: CombineView): string | null =>
  (combinableLines(v).some((l) => looksLikeRepayment(l.description))
    ? 'Diese Zeilen enthalten Tilgung. Nur die Zinsen sind Werbungskosten: Schließen Sie das Fenster, legen Sie nur die Zeile mit den Zinsen an und verwerfen Sie die Tilgung.'
    : null)

// Die Zeilen, die dabei offen bleiben, weil sie in einen anderen Abrechnungszeitraum kommen (#1033)
function elsewhereLines(v: CombineView): AssessmentLine[] {
  const together = new Set(offeredLines(v).map((l) => l.idx))
  return positiveLines(v).filter((l) => !together.has(l.idx))
}

// Name von Knopf und Fenster: „Alle Zeilen“ nur, wenn keine wegen ihres Abrechnungszeitraums offen bleibt (#1033).
export const combineTitle = (v: CombineView): string =>
  elsewhereLines(v).length > 0 ? 'Zeilen mit gleichem Abrechnungszeitraum als eine Position anlegen' : 'Alle Zeilen als eine Position anlegen'

// Womit das Fenster beginnt: die Kostenart nur, wenn alle Zeilen dieselbe tragen (sonst wählt der Nutzer), die
// Beschreibung aus Rechnungssteller und Rechnungsnummer, ohne Steller der Name des Belegs; der Lohnanteil angehakt nur,
// wenn er gelesen und nicht bloß vorgeschlagen ist.
export function combineStart(v: CombineView & Pick<AssessmentView, 'vendor' | 'invoiceNumber' | 'originalName'>): CombineDraft {
  const categories = new Set(combinableLines(v).map((l) => l.suggestion?.fields.category ?? l.category))
  const [only] = categories
  const vendor = (v.vendor ?? '').trim()
  const description = vendor === '' ? v.originalName : v.invoiceNumber ? `${vendor}, Rechnung ${v.invoiceNumber}` : vendor
  const labor = combineLabor(v)
  // Mit Tilgung steht es in der Beschreibung (#1207), sonst verschwände sie hinter dem Namen der Bank, auch auf der Seite Steuer.
  if (combineLoanText(v) !== null) return { category: '', description: `Kreditrate ${description}`, labor: labor !== null && !labor.guessed }
  return { category: categories.size === 1 && only !== undefined ? only : '', description, labor: labor !== null && !labor.guessed }
}

// Offene Gutschriften: Zahl und Betrag (als positive Zahl).
function credits(v: Pick<AssessmentView, 'lines'>): { count: number; cents: number } {
  const open = v.lines.filter((l) => l.state === 'open' && l.amountCents !== null && l.amountCents < 0)
  return { count: open.length, cents: -open.reduce((t, l) => t + (l.amountCents ?? 0), 0) }
}

// Eine offene Gutschrift neben schon gebuchten Zeilen derselben Rechnung: Die Karte weist darauf hin, denn wer sie
// liegen lässt, legt ihren Betrag zu viel um. Ohne gebuchte Zeile ist noch nichts entschieden.
export function openCredits(v: Pick<AssessmentView, 'lines'>): { count: number; cents: number } | null {
  const c = credits(v)
  return c.count > 0 && v.lines.some((l) => l.state === 'created' || l.state === 'linked') ? c : null
}

// Was entsteht, vor dem Buchen, je Satz ein Eintrag: die eine Position mit Summe (und Lohnanteil), die Gutschriften,
// die offen bleiben, mit Betrag und Folge, Zeilen ohne Betrag, und der Rechnungsbetrag des Belegs zum Vergleich.
export function combineSummary(v: CombineView & Pick<AssessmentView, 'totalGrossCents'>, draft: CombineDraft): string[] {
  const lines = combinableLines(v)
  const sum = lines.reduce((t, l) => t + (l.amountCents ?? 0), 0)
  const labor = combineLabor(v)
  const laborText = labor === null ? '' : draft.labor ? `, davon §35a-Lohn ${fmtEuro(labor.cents)}` : ', ohne §35a-Lohnanteil'
  const out = [`Es entsteht eine Position „${draft.description.trim()}“${draft.category ? ` (${draft.category})` : ''} über ${fmtEuro(sum)} aus ${lines.length} Zeilen${laborText}.`]
  const c = credits(v)
  if (c.count === 1) out.push(`Die Gutschrift über ${fmtEuro(c.cents)} bleibt offen, denn Gutschriften werden nie verrechnet. Legen Sie sie danach als eigene Position an, sonst legen Sie ${fmtEuro(c.cents)} zu viel um.`)
  if (c.count > 1) out.push(`${c.count} Gutschriften über zusammen ${fmtEuro(c.cents)} bleiben offen, denn Gutschriften werden nie verrechnet. Legen Sie sie danach als eigene Positionen an, sonst legen Sie ${fmtEuro(c.cents)} zu viel um.`)
  const unread = v.lines.filter((l) => l.state === 'open' && l.amountCents === null).length
  if (unread > 0) out.push(unread === 1 ? '1 Zeile ohne Betrag bleibt offen.' : `${unread} Zeilen ohne Betrag bleiben offen.`)
  const skipped = offeredLines(v).filter((l) => (v.skip ?? []).includes(l.idx))
  if (skipped.length > 0) out.push(`Abgewählt und weiter offen: ${skipped.map((l) => `„${l.description}“ (${fmtEuro(l.amountCents ?? 0)})`).join(', ')}.`)
  const elsewhere = elsewhereLines(v)
  if (elsewhere.length > 0) out.push(`Offen ${elsewhere.length === 1 ? 'bleibt' : 'bleiben'} wegen eines anderen Abrechnungszeitraums: ${elsewhere.map((l) => `„${l.description}“ (${fmtEuro(l.amountCents ?? 0)})`).join(', ')}.`)
  if (v.totalGrossCents !== null) out.push(`Rechnungsbetrag laut Beleg: ${fmtEuro(v.totalGrossCents)}.`)
  return out
}

// Die eine Entscheidung über alle gewählten Zeilen: Kostenart und Beschreibung des Fensters und der Schlüssel dazu, Betrag und
// Lohnanteil als Summe. Ohne Lohnanteil trägt ihn auch keine der Zeilen.
export function combineDecision(v: CombineView, draft: CombineDraft, key: Pick<LineFields, 'key' | 'allocation'>): LineDecision[] {
  const lines = combinableLines(v)
  const [first, ...rest] = lines
  if (!first?.suggestion || rest.length === 0) return []
  const { labor35aKind: _own, ...f } = first.suggestion.fields
  const kind = draft.labor && combineLabor(v) !== null ? combineLaborKind(v, draft) : ''
  const labors = keepsLabor(v, draft) ? lines.flatMap((l) => laborOf(l) ?? []) : []
  return [{ idx: first.idx, action: 'create', joined: rest.map((l) => l.idx), fields: {
    ...f, category: draft.category, description: draft.description.trim(), key: key.key, allocation: key.allocation, externalTotalCents: null,
    amountCents: lines.reduce((t, l) => t + (l.amountCents ?? 0), 0), labor35aCents: labors.length > 0 ? labors.reduce((t, c) => t + c, 0) : null,
    ...(kind ? { labor35aKind: kind } : {}), ...taxUnitOf(draft.category, draft.taxUnitId),
  } }]
}

// ---------- Teilzustand: schon eine Position aus diesem Beleg ----------

// Die aus dieser Auswertung gebuchten Positionen, die offenen Zeilen als Ziel angeboten werden. Gibt es eine, legt die
// Karte keine zweite „eine Position“ an, sondern verknüpft alle offenen Zeilen mit ihr
// („Rückgängig“ im Verlauf, Zeile für Zeile begonnen).
export function sameReceiptTargets(v: Pick<AssessmentView, 'lines'>): LineCandidate[] {
  const out = new Map<string, LineCandidate>()
  for (const l of v.lines) {
    if (l.state !== 'open') continue
    for (const c of l.suggestion?.sameReceipt ?? []) if (fromSameReceipt(l, c.id) && !out.has(c.id)) out.set(c.id, c)
  }
  return [...out.values()]
}

// Die Eingaben der Karte, wenn alle offenen Zeilen mit dieser Position verknüpft werden: jede Zeile, der sie angeboten
// wird (also keine Gutschrift). Die übrigen bleiben, wie sie sind. Gebucht wird danach über Vorschau und „Buchen“.
export function linkAllRows(v: Pick<AssessmentView, 'lines'>, rows: Record<number, RowDraft>, costItemId: string): Record<number, RowDraft> {
  const next = { ...rows }
  for (const l of v.lines) {
    const row = rows[l.idx]
    if (!row || l.state !== 'open' || !fromSameReceipt(l, costItemId)) continue
    if (linkChoices(l, row).some((c) => c.id === costItemId)) next[l.idx] = { ...row, action: `link:${costItemId}` }
  }
  return next
}

export type CombineResult =
  | { kind: 'done'; assessment: AssessmentView; lines: string[] }
  | { kind: 'cancelled' }
  // Nichts ist gebucht: die Meldung steht im Fenster.
  | { kind: 'refused'; message: string }
  // Der Beleg ist inzwischen anderswo gebucht: die Meldung und der Stand von jetzt.
  | { kind: 'conflict'; message: string; assessment: AssessmentView }

const planProblems = (p: BookingPreview): string => p.errors.map((e) => e.message).join(' ')

// Bucht alle gewählten Zeilen als eine Position, oder keine. `ask` stellt die Rückfragen des Planers (schon eine Position dieser
// Art erfasst? wird eine Zeile zu Heizkosten?), bevor etwas gebucht ist.
export async function bookAsOne(
  v: CombineView & Pick<AssessmentView, 'id'>, draft: CombineDraft, key: Pick<LineFields, 'key' | 'allocation'>, ask: (messages: string[]) => Promise<boolean>,
): Promise<CombineResult> {
  let decisions = combineDecision(v, draft, key)
  const [create] = decisions
  if (!create) return { kind: 'refused', message: 'Bitte wählen Sie mindestens zwei Zeilen. Eine einzelne legen Sie in der Tabelle des Belegs an.' }
  const plan = await planDecisions(v.id, decisions)
  if (plan.errors.length > 0) return { kind: 'refused', message: planProblems(plan) }
  if (plan.confirm.length > 0) {
    if (!await ask(plan.confirm.map((c) => c.message))) return { kind: 'cancelled' }
    decisions = withConfirmed(decisions, [create.idx])
  }
  const result = await bookDecisions(v.id, decisions, plan.token)
  if (result.kind === 'conflict') return { kind: 'conflict', message: result.message, assessment: result.assessment }
  if (result.kind !== 'done') return { kind: 'refused', message: [result.message, planProblems(result.preview)].filter(Boolean).join(' ') }
  return { kind: 'done', assessment: result.assessment, lines: bookedLines(result.preview) }
}
