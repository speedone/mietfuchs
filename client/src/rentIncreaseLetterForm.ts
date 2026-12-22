// Eingaben für das Schreiben einer Mieterhöhung im Seitenfenster (#191, PR 3), ohne DOM (rentIncreaseLetterForm.test.ts).
// Hier stehen der Zustand als Texte, Vorgaben, Auswahllisten, das Lesen der Beträge und Monate und die Hinweise, die nichts
// sperren. Geprüft wird mit derselben Funktion wie auf dem Server (shared/rentIncreaseLetter.ts); ihre Sätze stehen am Feld,
// dessen Schlüssel der Pfad im Rumpf ist („survey.name“, „comparables.1.address“).
import type { RentComparableCandidate, RentComparableUse, RentIncrease, RentIncreaseBasis, RentIncreaseConsent, RentIncreaseDecision, RentIncreaseKind, RentIncreaseLetterInput, RentIncreasePlan, RentIncreaseStatus, RentJustification, RentQualifiedSurveyAnswer, Tenancy } from './types'
import type { Checked, Problem } from './formProblems'
import { consentMissing, consentStage } from '../../shared/rentConsent.ts'
import { fmtDate, fmtEuro, parseEuro } from './api'
import { parseNumberDe } from './numbers'
import { monthLabel, parseMonthText } from './monthText'
import { emptyRentTexts, ownRentTextsBody, rentTextProblems, type RentOwnTexts } from './rentLetterTextsForm'
import { RENT_COMPARABLES, SENDER_MISSING_SEND, rentIncreaseLetterOf, surveyStale } from '../../shared/rentIncreaseLetter.ts'

export type RentSurveyValue = { name: string; asOf: string; field: string; low: string; high: string; availableAt: string }
// `unitId`: die Wohnung des eigenen Bestands, aus der die Angaben übernommen sind (#793), '' heißt von Hand eingegeben.
// Sie geht seit #1041 mit an den Server (nie gedruckt), damit Mietfuchs erkennt, wenn die Wohnung selbst erhöht werden soll.
// `equipment` (#1041): Ausstattung der Wohnung, freiwillig, aus „Ausstattung & Wartung“ vorbelegt.
export type RentComparableValue = { unitId: string; address: string; location: string; area: string; perM2: string; equipment: string }
export type RentLetterValue = {
  justification: RentJustification
  survey: RentSurveyValue
  qualifiedSurvey: RentQualifiedSurveyAnswer | '' // '' heißt noch nicht beantwortet
  qualified: RentSurveyValue
  expertName: string
  expertDate: string
  databaseName: string
  databaseDate: string
  comparables: RentComparableValue[]
  recipientName: string
  severalLandlords: boolean
  allLandlordsNamed: boolean
  allTenantsNamed: boolean
  extraParagraph: string
  // #1041: Aufschlüsselung des Monatsbetrags ohne und mit Erhöhung im Schreiben, Voreinstellung aus.
  breakdown: boolean
  // #793: eigene Texte nur für dieses Schreiben (`null` je Baustein: es gilt die Vorlage), rentLetterTextsForm.ts.
  texts: RentOwnTexts
  // #1052: die gewählte Ausstattung der Wohnung (Kennungen aus „Ausstattung & Wartung“), Voreinstellung keine.
  equipmentIds: string[]
}
// Die Spanne der Vergleichsmiete aus den Eingaben der Rechnung, als Texte (rentIncreaseForm.ts: `rangeLow`, `rangeHigh`).
export type RentRangeText = { low: string; high: string }

const emptySurvey = (range: RentRangeText): RentSurveyValue => ({ name: '', asOf: '', field: '', low: range.low, high: range.high, availableAt: '' })
// Die Spanne des Mietspiegels steht vorbelegt aus der Rechnung (Durchsicht S2), beim Mietspiegel und beim qualifizierten.
export function rentLetterStart(t: Pick<Tenancy, 'tenantName'>, range: RentRangeText = { low: '', high: '' }): RentLetterValue {
  return {
    justification: 'survey', survey: emptySurvey(range), qualifiedSurvey: '', qualified: emptySurvey(range),
    expertName: '', expertDate: '', databaseName: '', databaseDate: '',
    comparables: Array.from({ length: RENT_COMPARABLES }, () => ({ unitId: '', address: '', location: '', area: '', perM2: '', equipment: '' })),
    recipientName: t.tenantName, severalLandlords: false, allLandlordsNamed: false, allTenantsNamed: false, extraParagraph: '', breakdown: false, equipmentIds: [],
    texts: emptyRentTexts(),
  }
}

// Ändert sich die Spanne in der Rechnung, zieht die des Schreibens mit, solange sie leer ist oder der bisherigen der
// Rechnung gleicht; eine eigens geänderte bleibt.
export function followPlanRange(v: RentLetterValue, before: RentRangeText, after: RentRangeText): RentLetterValue {
  const follow = (s: RentSurveyValue): RentSurveyValue => ({
    ...s,
    low: s.low.trim() === '' || s.low === before.low ? after.low : s.low,
    high: s.high.trim() === '' || s.high === before.high ? after.high : s.high,
  })
  return { ...v, survey: follow(v.survey), qualified: follow(v.qualified) }
}

export function justificationOptions(): { value: RentJustification; label: string }[] {
  return [
    { value: 'survey', label: 'Mietspiegel' },
    { value: 'comparables', label: 'Drei Vergleichswohnungen' },
    { value: 'expert', label: 'Gutachten eines Sachverständigen' },
    { value: 'database', label: 'Auskunft einer Mietdatenbank' },
  ]
}
// Immer alle, auch „noch nicht beantwortet“, damit der angezeigte Wert dem gespeicherten entspricht.
export function qualifiedSurveyOptions(): { value: RentQualifiedSurveyAnswer | ''; label: string }[] {
  return [
    { value: '', label: 'Bitte wählen' },
    { value: 'yes', label: 'Ja' },
    { value: 'no', label: 'Nein' },
    { value: 'unknown', label: 'Weiß nicht' },
  ]
}
// Browserprüfung 0.22: ohne den Satz zu freien Texten; er steht gleich darunter zu Beginn der Texte des Schreibens.
export const extraParagraphHint = (_kind: RentIncreaseKind): string => 'Ein Absatz nur für dieses Schreiben, wörtlich gedruckt (ohne Platzhalter), vor dem Schluss. Für ihn gilt der Satz zu freien Texten unten.'
export const PARTIES_HINT = 'Das Schreiben muss von allen Vermietern laut Mietvertrag ausgehen und an alle Mieter gerichtet sein. Den Absender ändern Sie in den Einstellungen oder am Objekt.'
// Ohne Ränder je Druckseite (`canPagePaper` in letterDesignView.ts) druckt das Schreiben wie ohne Briefpapier; derselbe
// Grund wie auf der Seite Abrechnung, ohne deren Satz zur Fußzeile.
export const PAPER_BROWSER_NOTE = 'Dieser Browser (etwa Safari) kann die Ränder nicht je Druckseite unterscheiden; mit Briefpapier stünde der Text der Folgeseiten im Kopf oder Fuß des Papiers. Das Schreiben druckt deshalb wie ohne Briefpapier: mit Seitenrand und Absender oben. Mit Briefpapier drucken Sie in einem aktuellen Chrome, Edge oder Firefox.'
export const SEVERAL_LANDLORDS_LABEL = 'Mehrere Vermieter, etwa Eheleute oder eine Erbengemeinschaft: Das Schreiben spricht in der Mehrzahl („wir“).'

// Der Rumpf aus den Texten, oder die Meldungen am Feld. Was sich nicht lesen lässt (Betrag, Monat, Fläche), meldet diese
// Funktion; alles Übrige die gemeinsame Prüfung.
// `senderMissing`: kein Name des Vermieters und kein Briefpapier; die Bestätigung zum Briefkopf ist dann gesperrt, geht
// als „nein“ an den Server und ist nicht verlangt (shared/rentIncreaseLetter.ts).
export function rentLetterInput(v: RentLetterValue, kind: RentIncreaseKind, senderMissing = false): Checked<RentIncreaseLetterInput, string> {
  const problems: Problem<string>[] = []
  const cents = (field: string, text: string): number | null => {
    if (text.trim() === '') return null
    const c = parseEuro(text)
    if (c === null || c < 0) {
      problems.push({ field, short: 'Kein Betrag', text: 'Geben Sie einen Betrag in Euro ein, etwa „8,50“.' })
      return null
    }
    return c
  }
  const month = (field: string, text: string): string => {
    const m = parseMonthText(text)
    if (m.kind === 'month') return m.key
    if (m.kind === 'invalid') problems.push({ field, short: m.short, text: m.text })
    return ''
  }
  const survey = (at: 'survey' | 'qualified', s: RentSurveyValue) => ({
    name: s.name, asOf: month(`${at}.asOf`, s.asOf), field: s.field, availableAt: s.availableAt,
    rangeLowCentsPerM2: cents(`${at}.range`, s.low), rangeHighCentsPerM2: cents(`${at}.range`, s.high),
  })
  const raw = {
    justification: v.justification,
    survey: v.justification === 'survey' ? survey('survey', v.survey) : null,
    qualifiedSurvey: v.qualifiedSurvey === '' ? null : v.qualifiedSurvey,
    qualified: v.justification !== 'survey' && v.qualifiedSurvey === 'yes' ? survey('qualified', v.qualified) : null,
    expert: { name: v.expertName, date: v.expertDate },
    database: { name: v.databaseName, date: v.databaseDate },
    comparables: v.justification === 'comparables' ? v.comparables.map((c, i) => {
      const area = c.area.trim() === '' ? 0 : parseNumberDe(c.area)
      if (area === null) problems.push({ field: `comparables.${i}.areaM2`, short: 'Keine Fläche', text: `Vergleichswohnung ${i + 1}: Geben Sie die Wohnfläche in m² ein, etwa „61,5“.` })
      return { address: c.address, location: c.location, areaM2: area ?? 0, centsPerM2: cents(`comparables.${i}.centsPerM2`, c.perM2) ?? 0, equipment: c.equipment, unitId: c.unitId }
    }) : [],
    recipientName: v.recipientName,
    severalLandlords: v.severalLandlords,
    allLandlordsNamed: v.allLandlordsNamed && !senderMissing,
    allTenantsNamed: v.allTenantsNamed,
    extraParagraph: v.extraParagraph,
    ...(v.breakdown ? { breakdown: true } : {}),
    // #793: nur, wenn eigene Texte gelten; ohne bleibt der Rumpf wie vorher.
    ...(Object.keys(ownRentTextsBody(v.texts)).length > 0 ? { texts: ownRentTextsBody(v.texts) } : {}),
  }
  for (const p of rentTextProblems(v.texts)) problems.push(p)
  const checked = rentIncreaseLetterOf(raw, kind, { senderMissing })
  if ('problems' in checked) {
    for (const p of checked.problems) if (!problems.some((x) => x.field === p.field)) problems.push({ field: p.field, text: p.text })
  }
  if (problems.length > 0) return { problems }
  return 'letter' in checked ? { body: checked.letter } : { problems }
}

// Ab hier gilt ein Zu- oder Abschlag als ungewöhnlich groß (Durchsicht K6); eine Grenze von Mietfuchs, keine des Gesetzes.
const FEATURE_PLAUSIBLE_PERCENT = 30

// Hinweise, die nichts sperren: ein alter Mietspiegel (S5), eine verlangte Miete je m² über dem Oberwert der Spanne eines
// genannten Mietspiegels (Durchsicht S2) oder über der niedrigsten Vergleichswohnung (M7, verbreitete Praxis,
// Rechtsfolge umstritten). Je m² zählt die Miete ohne enthaltene Betriebskosten. Bei Merkmalen (#831): Zuschläge auf
// Gutachten oder Mietdatenbank und Zu- oder Abschläge über FEATURE_PLAUSIBLE_PERCENT des Ausgangswerts.
export function rentLetterWarnings(letter: RentIncreaseLetterInput, plan: RentIncreasePlan | null, today: string): string[] {
  const out: string[] = []
  const cmp = plan?.comparison
  for (const s of [letter.survey, letter.qualified]) {
    if (!s) continue
    if (surveyStale(s.asOf, today)) out.push(`Der Mietspiegel „${s.name}“ hat den Stand ${monthLabel(s.asOf)}. Ein älterer Mietspiegel darf nur verwendet werden, wenn es keinen neueren gibt (§ 558a Abs. 4 Satz 2 BGB); prüfen Sie, ob die Gemeinde inzwischen einen neueren hat.`)
    if (cmp && plan.newCents !== null && cmp.areaM2 > 0 && s.rangeHighCentsPerM2 !== null) {
      const net = plan.newCents - (cmp.operatingCostsCents ?? 0)
      if (net > s.rangeHighCentsPerM2 * cmp.areaM2) out.push(`Die verlangte Miete von ${fmtEuro(Math.floor(net / cmp.areaM2))} je m² liegt über dem Oberwert der Spanne (${fmtEuro(s.rangeHighCentsPerM2)} je m²) im Mietspiegel „${s.name}“. Über die Spanne hinaus trägt der Mietspiegel die Erhöhung nicht; prüfen Sie Vergleichsmiete und Einordnung.`)
    }
  }
  if (letter.justification === 'comparables' && cmp && plan.newCents !== null && letter.comparables.length > 0) {
    const lowest = Math.min(...letter.comparables.map((c) => c.centsPerM2))
    const net = plan.newCents - (cmp.operatingCostsCents ?? 0)
    if (net > lowest * cmp.areaM2) out.push(`Die verlangte Miete liegt über der niedrigsten Miete der Vergleichswohnungen (${fmtEuro(lowest)} je m²). Ob drei Vergleichswohnungen eine höhere Miete tragen, ist umstritten; sicher ist eine Miete bis zur niedrigsten.`)
  }
  const base = cmp?.baseCentsPerM2
  const counted = (cmp?.features ?? []).flatMap((f) => (f.centsPerM2 === null ? [] : [{ label: f.label, cents: f.centsPerM2 }]))
  // Durchsicht S1: Gutachten und Mietdatenbank nennen die Vergleichsmiete der Wohnung selbst, mit ihren Merkmalen.
  if ((letter.justification === 'expert' || letter.justification === 'database') && counted.some((f) => f.cents > 0)) {
    const [source, it] = letter.justification === 'expert' ? ['Ein Gutachten', 'es'] : ['Die Auskunft einer Mietdatenbank', 'sie']
    out.push(`${source} nennt die Vergleichsmiete der Wohnung selbst, mit ihren Merkmalen. Zuschläge darüber hinaus trägt ${it} nicht; lassen Sie die Merkmale dort berücksichtigen und tragen Sie das Ergebnis ohne Zuschlag ein.`)
  }
  // Durchsicht K6: ungewöhnlich große Zu- oder Abschläge, je Merkmal oder zusammen; die Grenze von 30 % setzt Mietfuchs.
  if (base !== undefined && base > 0 && counted.length > 0) {
    const big = counted.filter((f) => Math.abs(f.cents) * 100 > base * FEATURE_PLAUSIBLE_PERCENT)
    const sum = counted.reduce((s, f) => s + f.cents, 0)
    if (big.length > 0 || Math.abs(sum) * 100 > base * FEATURE_PLAUSIBLE_PERCENT) {
      const which = big.length > 0 ? `bei ${big.map((f) => `„${f.label}“`).join(', ')}` : 'zusammen'
      out.push(`Die Zu- und Abschläge betragen ${which} mehr als ${FEATURE_PLAUSIBLE_PERCENT} % des Ausgangswerts. Das ist ungewöhnlich viel; prüfen Sie, ob der Ausgangswert Wohnungen wie diese beschreibt, und die Merkmale.`)
    }
  }
  return out
}

// ---------- Eingaben des Schreibens neben der Rechnung (#793) ----------

// Ob die Eingaben des Schreibens zu sehen sind: mit einer neuen Miete, solange nichts sperrt, und bei der Vergleichsmiete
// schon, solange nur Angaben fehlen. Dann lässt sich das Begründungsmittel zuerst wählen, und drei Vergleichswohnungen
// können die Vergleichsmiete liefern (`followComparables`). Eine Sperre zeigt sie nie.
export function letterInputsShown(plan: RentIncreasePlan | null, kind: RentIncreaseKind): boolean {
  if (!plan) return false
  if (plan.state === 'incomplete') return kind === 'comparison'
  return (plan.state === 'possible' || plan.state === 'notYet') && plan.newCents !== null
}
// Warum „Schreiben als Entwurf anlegen“ gesperrt ist, oder `null`: Angelegt wird nur aus „Möglich“ oder „Noch nicht
// möglich“ mit neuer Miete, wie der Server es verlangt (`draftProblem` in server/src/rentIncreaseSave.ts).
export function draftUnavailable(plan: RentIncreasePlan): string | null {
  if ((plan.state === 'possible' || plan.state === 'notYet') && plan.newCents !== null) return null
  // Kein Versprechen, dass danach angelegt wird (Bedienprüfung B3): Die Angaben des Schreibens prüft erst der Klick.
  if (plan.state === 'incomplete') return 'Der Knopf wird frei, sobald die Rechnung oben keine „Angaben fehlen“ mehr nennt. Die Angaben des Schreibens prüft Mietfuchs beim Klick.'
  return 'Aus dieser Rechnung lässt sich kein Schreiben anlegen; die Gründe stehen oben unter „Rechnung“.'
}

// Die Vergleichsmiete aus den drei Vergleichswohnungen: die niedrigste Miete je m², erst wenn alle drei eine lesbare Miete
// über 0 haben. Die niedrigste ist der sichere Wert; über ihr warnt das Schreiben (`rentLetterWarnings`).
function lowestComparableCents(letter: RentLetterValue): number | null {
  if (letter.justification !== 'comparables' || letter.comparables.length !== RENT_COMPARABLES) return null
  const cents = letter.comparables.map((c) => (c.perM2.trim() === '' ? null : parseEuro(c.perM2)))
  if (cents.some((c) => c === null || c <= 0)) return null
  return Math.min(...cents.map((c) => c ?? 0))
}
// Als Text in der Schreibweise des Felds (die Rechnung liest ihn mit `parseEuro`).
const centsText = (cents: number): string => (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const COMPARABLES_RENT_HINT = 'Übernommen aus den drei Vergleichswohnungen: die niedrigste Miete je m². Bis zu ihr ist die Erhöhung sicher begründet; eine eigene Eingabe bleibt stehen.'

// Setzt die Vergleichsmiete der Rechnung aus den Vergleichswohnungen, solange das Feld leer ist oder den Wert trägt, den
// das Formular selbst gesetzt hat (`comparisonAuto`). Eine eigene Eingabe bleibt, auch wenn sich die Wohnungen ändern.
// `before` ist das Schreiben vor der Änderung: Nur eine Änderung der Wohnungen oder des Begründungsmittels zählt, damit ein
// bewusst geleertes Feld nicht bei jeder anderen Eingabe wieder gefüllt wird (Durchsicht K1). Ein anderes
// Begründungsmittel nimmt den selbst gesetzten Wert zurück (Durchsicht S3). Ohne Änderung derselbe Zustand, damit die
// Rechnung nicht neu läuft.
export function followComparables<V extends { comparison: string; comparisonAuto: string }>(v: V, letter: RentLetterValue, before?: RentLetterValue): V {
  if (before && before.justification === letter.justification && before.comparables === letter.comparables) return v
  if (letter.justification !== 'comparables') {
    if (v.comparisonAuto === '') return v
    const own = v.comparison.trim() !== '' && v.comparison !== v.comparisonAuto
    return own ? v : { ...v, comparison: '', comparisonAuto: '' }
  }
  const lowest = lowestComparableCents(letter)
  if (lowest === null) return v
  const own = v.comparison.trim() !== '' && v.comparison !== v.comparisonAuto
  if (own) return v
  const text = centsText(lowest)
  if (v.comparison === text && v.comparisonAuto === text) return v
  return { ...v, comparison: text, comparisonAuto: text }
}
// Die Zeile unter den Vergleichswohnungen: welcher Wert als Vergleichsmiete je m² in die Rechnung geht (Bedienprüfung B1).
export function comparablesSourceLine(v: { comparison: string; comparisonAuto: string }, letter: RentLetterValue): string | null {
  if (letter.justification !== 'comparables') return null
  const lowest = lowestComparableCents(letter)
  const typed = v.comparison.trim()
  const shown = (text: string): string => {
    const cents = parseEuro(text)
    return cents === null ? text : centsText(cents)
  }
  const pending = 'Sobald alle drei Wohnungen eine Miete je m² haben, übernimmt Mietfuchs die niedrigste als Vergleichsmiete je m².'
  if (typed !== '' && v.comparison !== v.comparisonAuto) {
    const own = `Als Vergleichsmiete je m² gilt Ihre eigene Eingabe von ${shown(typed)} €`
    return lowest === null ? `${own}.` : `${own}; die niedrigste der drei Wohnungen liegt bei ${centsText(lowest)} €.`
  }
  if (lowest === null) return typed === '' ? pending : `Als Vergleichsmiete je m² stehen ${shown(typed)} €. ${pending}`
  if (typed === centsText(lowest)) return `Als Vergleichsmiete je m² übernommen: ${centsText(lowest)} € (die niedrigste der drei).`
  if (typed === '') return `Die Vergleichsmiete je m² ist leer; die niedrigste der drei Wohnungen liegt bei ${centsText(lowest)} €.`
  // Selbst gesetzt, aber (bis der Effekt folgt) nicht mehr der niedrigste Wert: Nachprüfung K-a.
  return `Als Vergleichsmiete je m² stehen ${shown(typed)} €; die niedrigste der drei Wohnungen liegt bei ${centsText(lowest)} €.`
}
// ---------- Vergleichswohnungen aus dem eigenen Bestand (#793) ----------

// Was das Gesetz sagt und was der Vermieter entscheidet; nur, was im Wortlaut steht (§ 558a Abs. 2 Nr. 4, § 558 Abs. 2
// Satz 1 und 2 BGB, gelesen am 04.12.2026 auf gesetze-im-internet.de). Gewerbe und preisgebundenen Wohnraum kennt Mietfuchs
// nicht; deshalb nennt der Satz beides (Durchsicht S1 bis S3).
export const COMPARABLES_STOCK_HINT = 'Zur Auswahl stehen Ihre übrigen vermieteten Wohnungen mit der Kaltmiete dieses Monats. Zur Begründung kann nach § 558a Abs. 2 Nr. 4 BGB Bezug genommen werden: „entsprechende Entgelte für einzelne vergleichbare Wohnungen; hierbei genügt die Benennung von drei Wohnungen“; Wohnungen Ihres eigenen Bestands schließt der Wortlaut nicht aus. Maßstab ist Wohnraum vergleichbarer Art, Größe, Ausstattung, Beschaffenheit und Lage einschließlich der energetischen Ausstattung und Beschaffenheit in der Gemeinde oder einer vergleichbaren Gemeinde (§ 558 Abs. 2 Satz 1 BGB); ob eine Wohnung das ist, entscheiden Sie. Ausgenommen ist Wohnraum, bei dem die Miethöhe durch Gesetz oder im Zusammenhang mit einer Förderzusage festgelegt worden ist (§ 558 Abs. 2 Satz 2 BGB); solchen Wohnraum und Gewerbe erkennt Mietfuchs nicht, wählen Sie ihn nicht. Prüfen Sie die übernommenen Angaben: Anschrift, Geschoss und Lage sollen dem Mieter die Wohnung zeigen, ohne Namen von Mietern.'
export const COMPARABLE_HAND = 'Von Hand eingeben'
const GONE_LABEL = 'Wohnung aus Ihrem Bestand (nicht mehr in der Auswahl)'

const sinceText = (month: string): string => `${month.slice(5, 7)}.${month.slice(0, 4)}`
const areaText = (m2: number): string => m2.toLocaleString('de-DE', { maximumFractionDigits: 2 })
// Die Auswahl „Aus Ihrem Bestand“ einer Vergleichswohnung: „Von Hand eingeben“, dann die angebotenen Wohnungen ohne die
// in den anderen Vergleichswohnungen gewählten. Der gespeicherte Wert steht immer darin, auch solange die Liste lädt oder
// wenn die Wohnung nicht mehr angeboten wird; sonst zeigte der Browser „Von Hand eingeben“, und gespeichert wäre anderes.
export function comparableUnitOptions(offer: readonly RentComparableCandidate[] | null, values: readonly RentComparableValue[], index: number): { value: string; label: string }[] {
  const own = values[index]?.unitId ?? ''
  const taken = new Set(values.filter((_, i) => i !== index).map((v) => v.unitId).filter((id) => id !== ''))
  const list = offer ?? []
  const out = [{ value: '', label: COMPARABLE_HAND }]
  if (own !== '' && !list.some((c) => c.unitId === own)) out.push({ value: own, label: GONE_LABEL })
  for (const c of list) {
    if (taken.has(c.unitId) && c.unitId !== own) continue
    // Der Ort steht dabei (Gemeinde, § 558 Abs. 2 BGB), und seit wann die Miete gilt (letzte sechs Jahre); Durchsicht S2, S5.
    const where = [c.sameProperty ? 'dieses Objekt' : c.propertyName, c.address === '' ? 'ohne Anschrift' : c.address].filter((x) => x !== '').join(', ')
    // #1041: Ist für die Wohnung selbst ein Verlangen offen, sagt es die Option; #1044: ebenso, wenn sie zur Gruppe gehört.
    out.push({ value: c.unitId, label: `${c.unitName} (${where}): ${areaText(c.areaM2)} m², ${fmtEuro(c.centsPerM2)} je m² seit ${sinceText(c.rentSince)}${c.increaseOpen ? ' · eigene Mieterhöhung offen' : ''}${c.groupMember ? ' · gehört zu dieser Gruppe' : ''}` })
  }
  return out
}
// Die Angaben einer Wohnung des Bestands in der Schreibweise der Felder; danach lassen sie sich ändern.
export function takeComparable(c: RentComparableCandidate): RentComparableValue {
  return { unitId: c.unitId, address: c.address, location: c.location, area: areaText(c.areaM2), perM2: centsText(c.centsPerM2), equipment: c.equipment }
}

// #1041: Die Ausstattung ist keine Pflichtangabe (Register bgb.rent-comparables-equipment). Gelesen: BGH, Urteil vom
// 18.12.2002, VIII ZR 72/02, Rn. 14 f. (auffindbar bezeichnen genügt) und Urteil vom 18.12.2019, VIII ZR 236/18,
// Rn. 20 f. (der Mieter prüft die Wohnmerkmale selbst nach).
export const COMPARABLES_EQUIPMENT_HINT = 'Freiwillig. Das Gesetz verlangt nur, die Vergleichswohnungen so zu bezeichnen, dass der Mieter sie ohne nennenswerte Schwierigkeiten auffinden kann (BGH VIII ZR 72/02). Die Ausstattung prüft der Mieter selbst nach (BGH VIII ZR 236/18). Eingetragen steht sie in einem Absatz nach der Tabelle. Aus Ihrem Bestand ist sie aus „Ausstattung & Wartung“ vorbelegt; prüfen Sie sie.'
// #1041: Aufschlüsselung, was der Mieter im Monat zahlt. Sie ändert nichts am Vertrag (BGH, Urteil vom 16.12.2020,
// VIII ZR 108/20, Rn. 18 f.: ein Erhöhungsverlangen ist kein Angebot, die Mietstruktur zu ändern); das sagt ein Satz im Schreiben.
export const BREAKDOWN_HINT = 'Eine Tabelle mit Kaltmiete, Stellplatz, Vorauszahlungen und einer mit der Miete verrechneten Vergütung als Hauswart, ohne und mit der Erhöhung; die Vorauszahlungen, wie Ihre Staffeln sie im Monat der Erhöhung führen. Ein Satz darüber sagt, dass das Schreiben die Vorauszahlungen und übrigen Vereinbarungen nicht ändert, und nennt eine mit einer Abrechnung mitgeteilte Vorauszahlung, die Ihre Staffeln bis dahin noch nicht führen.'
// Durchsicht #1041 K5: der Schalter in den Worten der Art des Schreibens.
export const breakdownLabel = (kind: RentIncreaseKind): string => `Aufschlüsselung des Monatsbetrags ohne und mit ${kind === 'index' ? 'Anpassung' : 'Erhöhung'} ins Schreiben`

// Durchsicht #1041 K4: Eine Änderung von Hand an einer Vergleichswohnung. Weichen Anschrift oder Lage ab, ist es nicht mehr
// die übernommene Wohnung des Bestands (`unitId` leer, sonst meldete `comparableUses` eine falsche Verwendung); Fläche,
// Miete und Ausstattung zu berichtigen lässt sie stehen.
export function editComparable(c: RentComparableValue, key: keyof Omit<RentComparableValue, 'unitId'>, value: string): RentComparableValue {
  const next = { ...c, [key]: value }
  return key === 'address' || key === 'location' ? { ...next, unitId: '' } : next
}

// #1041, Aufgabe 1: Der Entwurf druckt aus seiner eingefrorenen Grundlage.
export const DRAFT_FROZEN_NOTE = 'Ein angelegter Entwurf übernimmt spätere Änderungen an Merkmalen, Ausstattung und Texten nicht, ebenso wenig an Vorauszahlungen, Pauschale, Stellplatz und Vergütung als Hauswart im Satz zu den Vorauszahlungen und in der Aufschlüsselung. Soll das Schreiben sie zeigen, löschen Sie den Entwurf und legen ihn neu an.'
export function draftFrozenNote(increases: readonly Pick<RentIncrease, 'status'>[]): string | null {
  return increases.some((x) => x.status === 'draft') ? DRAFT_FROZEN_NOTE : null
}

// #1041: Die Wohnung dient in offenen Verlangen anderer Mietverhältnisse als Vergleichswohnung. Das Gesetz verbietet es
// nicht, sie selbst zu erhöhen; der Mieter dort kann sie aber besichtigen und ihre Miete erfragen.
export function comparableUseNote(uses: readonly RentComparableUse[]): string | null {
  if (uses.length === 0) return null
  const one = (u: RentComparableUse) => `${u.status === 'draft' ? 'im Entwurf' : 'im versandten Verlangen'} an ${u.tenantName} (${u.label})`
  const list = uses.map(one)
  const joined = list.length === 1 ? list[0] : `${list.slice(0, -1).join(', ')} und ${list.at(-1)}`
  // Durchsicht #1041 K7: Für ein zugegangenes Verlangen zählt die Miete beim Zugang; nur ein Entwurf wird durch eine
  // spätere Erhöhung unrichtig.
  const drafts = uses.some((u) => u.status === 'draft')
  const sent = uses.some((u) => u.status === 'sent')
  return [
    `Diese Wohnung dient als Vergleichswohnung ${joined}. Eine Erhöhung ihrer Miete ist dadurch nicht verboten.`,
    drafts ? 'Ändert sich ihre Miete vor dem Versand, stimmt die Angabe im Entwurf nicht mehr; legen Sie ihn dann neu an.' : '',
    sent ? 'Für ein versandtes Verlangen ist die Miete beim Zugang maßgeblich; eine spätere Erhöhung ändert daran nichts.' : '',
  ].filter((x) => x !== '').join(' ')
}

// Ob das Feld gerade den Wert aus den Vergleichswohnungen trägt (für den Hinweis am Feld).
export function comparisonFromComparables(v: { comparison: string; comparisonAuto: string }, letter: RentLetterValue): boolean {
  return letter.justification === 'comparables' && v.comparisonAuto !== '' && v.comparison === v.comparisonAuto
}

// ---------- Verlangen und Erklärungen (Liste im Seitenfenster) ----------

// Ein Entwurf, dessen Rechnung „noch nicht möglich“ sagt (Durchsicht S1): Das Schreiben darf erst ab dem frühesten Zugang
// ankommen. Steht auf der Karte und in der Rückfrage vor dem Druck; auf das Blatt kommt er nicht (DIN 5008 legt Briefkopf
// und Anschriftfeld fest, und gedruckt wird das Schreiben, das der Mieter bekommt).
export function notYetNote(x: { status: RentIncrease['status']; basis: Pick<RentIncreaseBasis, 'plan'> }): string | null {
  const p = x.basis.plan
  if (x.status !== 'draft' || p.state !== 'notYet' || p.earliestReceivedOn === null) return null
  return `Nicht vor dem ${fmtDate(p.earliestReceivedOn)} zugehen lassen. Ein früherer Zugang hält die gesetzlichen Fristen nicht ein; als versendet markieren lässt sich das Schreiben erst mit einem Zugang ab diesem Tag.`
}

// Weicht der heutige Absender (Einstellungen bzw. Objekt) vom eingefrorenen ab, etwa nach dem Verschieben der Wohnung in
// ein anderes Objekt (#657) oder einem Wechsel des Vermieters (Durchsicht K2)? Der Nachdruck bleibt beim Absender des
// Schreibens; die Antwort des Mieters gehört zum Vermieter, von dem das Verlangen ausging.
export function senderNote(frozen: { name: string; address: string }, current: { landlordName: string; landlordAddress: string } | null): string | null {
  if (!current) return null
  const same = (a: string, b: string) => a.trim().replace(/\s+/g, ' ') === b.trim().replace(/\s+/g, ' ')
  if (same(frozen.name, current.landlordName) && same(frozen.address, current.landlordAddress)) return null
  const show = (name: string, address: string) => `„${name.trim() || 'ohne Namen'}“${address.trim() !== '' ? ` (${address.trim()})` : ''}`
  return `Das Schreiben nennt als Absender ${show(frozen.name, frozen.address)}, heute stünde dort ${show(current.landlordName, current.landlordAddress)}. Ein Nachdruck bleibt beim Absender des Schreibens. Prüfen Sie, ob das Verlangen noch vom richtigen Vermieter ausgeht; sonst nehmen Sie es zurück und legen ein neues an.`
}

export const RENT_INCREASE_STATUS_LABELS: Record<RentIncreaseStatus, string> = {
  draft: 'Entwurf',
  sent: 'Versandt',
  agreed: 'Zugestimmt',
  partial: 'Teilweise zugestimmt',
  refused: 'Abgelehnt',
  withdrawn: 'Zurückgezogen',
}
// Beschriftung der Knöpfe; „Verlangen zurückziehen …“ (der Rechtsakt, nicht die Korrektur einer Eingabe) steht als Gefahrknopf im Seitenfenster selbst.
export const DECISION_LABELS: Record<RentIncreaseDecision, string> = {
  agreed: 'Zugestimmt …',
  partial: 'Teilweise zugestimmt …',
  refused: 'Abgelehnt …',
  withdrawn: 'Verlangen zurückziehen …',
}

// Welche Antworten zu einem Stand passen (wie rentIncreaseSave.ts auf dem Server): Zustimmung und Ablehnung nur beim
// Verlangen nach § 558 BGB, zurückziehen nach dem Versand immer.
export function rentIncreaseDecisions(x: Pick<RentIncrease, 'kind' | 'status'>): RentIncreaseDecision[] {
  if (x.status === 'draft' || x.status === 'withdrawn') return []
  if (x.kind === 'index') return ['withdrawn']
  if (x.status === 'sent') return ['agreed', 'partial', 'refused', 'withdrawn']
  if (x.status === 'refused') return ['agreed', 'partial', 'withdrawn']
  return ['withdrawn']
}

export type RentQuestion = { title: string; message: string; confirmLabel: string; danger?: boolean }

// `nameless`: Der eingefrorene Absender trägt keinen Namen. Mit dem Versand wird das wirksam, deshalb steht der Satz in
// der Rückfrage (`SENDER_MISSING_SEND`); gesperrt wird nichts, der Name kann von Hand auf dem Schriftstück stehen.
export function sendQuestion(x: Pick<RentIncrease, 'kind' | 'toCents' | 'effectiveFrom'>, receivedOn: string, nameless = false): RentQuestion {
  const message = x.kind === 'index'
    ? `Gespeichert wird der Zugang am ${fmtDate(receivedOn)}. Eine Anpassung der Indexmiete wirkt ohne Zustimmung: Mietfuchs trägt die neue Miete von ${fmtEuro(x.toCents)} ab ${monthLabel(x.effectiveFrom)} in die Kaltmiete-Staffel ein.`
    : `Gespeichert wird der Zugang am ${fmtDate(receivedOn)}; Mietfuchs rechnet die Fristen damit neu. Die neue Miete trägt Mietfuchs erst ein, wenn Sie die Zustimmung des Mieters eintragen.`
  return { title: 'Als versendet markieren?', confirmLabel: 'Als versendet markieren', message: nameless ? `${message} ${SENDER_MISSING_SEND}` : message }
}

export function decisionQuestion(x: Pick<RentIncrease, 'kind' | 'toCents' | 'effectiveFrom'>, decision: RentIncreaseDecision, agreedCents: number | null): RentQuestion {
  const silence = 'Schweigen ist keine Zustimmung: Antwortet der Mieter bis zum Ende der Frist nicht, bleibt nur die Klage auf Zustimmung (§ 558b Abs. 2 BGB).'
  switch (decision) {
    case 'agreed':
      return { title: 'Zustimmung eintragen?', confirmLabel: 'Eintragen', message: `Tragen Sie die Zustimmung nur ein, wenn der Mieter zugestimmt hat: schriftlich, mündlich oder indem er die erhöhte Miete vorbehaltlos zahlt. ${silence} Mietfuchs trägt ${fmtEuro(x.toCents)} ab ${monthLabel(x.effectiveFrom)} in die Kaltmiete-Staffel ein.` }
    case 'partial':
      return { title: 'Teilweise Zustimmung eintragen?', confirmLabel: 'Eintragen', message: `Der Mieter hat einer Miete von ${agreedCents === null ? '…' : fmtEuro(agreedCents)} zugestimmt, nicht den verlangten ${fmtEuro(x.toCents)}. ${silence} Mietfuchs trägt die zugestimmte Miete ab ${monthLabel(x.effectiveFrom)} in die Kaltmiete-Staffel ein; für den Rest bleibt die Klage.` }
    case 'refused':
      return { title: 'Ablehnung eintragen?', confirmLabel: 'Eintragen', message: 'Die Kaltmiete bleibt unverändert. Stimmt der Mieter später doch zu, etwa im Rechtsstreit, tragen Sie das hier nach.' }
    case 'withdrawn':
      return { title: 'Verlangen zurückziehen?', confirmLabel: 'Zurückziehen', danger: true, message: x.kind === 'index' ? 'Die eingetragene Stufe nimmt Mietfuchs aus der Kaltmiete-Staffel, wenn sie seither unverändert ist.' : 'Eine schon eingetragene Stufe nimmt Mietfuchs aus der Kaltmiete-Staffel, wenn sie seither unverändert ist. Das Verlangen bleibt mit dem Stand „Zurückgezogen“ in der Liste.' }
  }
}

// Einen Schritt zurück (#764, Server: rentIncreaseSave.ts `undoOf`): ein falsches Versanddatum oder eine falsch
// eingetragene Antwort. Versendet geht zurück auf den Entwurf, jede Antwort zurück auf „versendet“; die Rückfrage nennt,
// was der Schritt zurücknimmt (die Stufe der Staffel, nur wenn sie unverändert ist) und was bleibt (Zahlungen,
// abgeschlossene Abrechnungen). Kein freies Bearbeiten eines versendeten Schreibens. Ein zurückgezogenes Verlangen und ein
// Entwurf haben keinen Schritt davor.
export const UNDO_INTRO = 'Falsch eingetragen?'

// Die Frist am versandten Verlangen (#1178): ohne Antwort zuerst nur die Zustimmungsfrist, danach und nach einer Ablehnung oder
// teilweisen Zustimmung die Klagefrist, bis sie abgelaufen ist (dieselben Abschnitte wie „Demnächst fällig“). Im
// Fenster „Mieterhöhung“ und in der Runde (#1154).
export function consentNote(x: Pick<RentIncrease, 'kind' | 'status' | 'receivedOn' | 'toCents' | 'agreedCents'>, c: RentIncreaseConsent | null, today: string): string | null {
  const missing = consentMissing(x)
  if (missing === null || c === null) return null
  const consent = `Zustimmungsfrist bis ${fmtDate(c.consentEndOnWorkday)}`
  const stage = consentStage(c, today)
  if (missing === 'unanswered' && stage === 'running') return consent
  if (stage === 'lapsed') return `Klagefrist am ${fmtDate(c.suitEnd)} abgelaufen`
  const suit = `Klage ab ${fmtDate(c.suitFrom)} bis ${fmtDate(c.suitEnd)}`
  if (stage === 'running') return `${consent}, ${suit}`
  return missing === 'unanswered' ? `Zustimmungsfrist abgelaufen, ${suit}` : suit
}
export const FULL_CONSENT_LATER = 'Stimmt der Mieter später ganz zu: erst „Eingetragene Antwort löschen …“, dann „Zugestimmt …“ eintragen.'

export function undoStep(x: Pick<RentIncrease, 'kind' | 'status' | 'fromCents' | 'toCents' | 'agreedCents' | 'effectiveFrom' | 'receivedOn'>): { label: string; question: RentQuestion } | null {
  const month = monthLabel(x.effectiveFrom)
  const step = `Mietfuchs nimmt die Stufe ab ${month} wieder aus der Kaltmiete-Staffel. Haben Sie die Stufe inzwischen geändert oder folgt ihr eine spätere, ändert Mietfuchs nichts und sagt Ihnen, warum.`
  // Mieten in der neuen Höhe, die schon erfasst sind, stehen nach dem Zurücknehmen über dem Soll: Mietfuchs ändert sie nicht.
  const newCents = x.status === 'partial' && x.agreedCents !== null ? x.agreedCents : x.toCents
  const kept = `Haben Sie schon Mieten in der neuen Höhe erfasst, stehen sie im Mietkonto ab ${month} um ${fmtEuro(Math.max(0, newCents - x.fromCents))} je Monat über dem Soll (Überzahlung); erfasste Zahlungen und abgeschlossene Abrechnungen ändert Mietfuchs nicht.`
  const answer = 'Die Antwort des Mieters wird gelöscht, das Verlangen gilt danach wieder als versendet, ohne Antwort.'
  switch (x.status) {
    case 'sent':
      return {
        label: 'Versand ungeschehen machen …',
        question: {
          title: 'Versand ungeschehen machen?', confirmLabel: 'Ungeschehen machen', danger: true,
          message: x.kind === 'index'
            ? `Das Schreiben ist danach wieder ein Entwurf${x.receivedOn ? `, der Zugang am ${fmtDate(x.receivedOn)} fällt weg` : ''}. ${step} ${kept} Sie können das Schreiben mit dem richtigen Zugang erneut als versendet markieren.`
            : `Das Schreiben ist danach wieder ein Entwurf${x.receivedOn ? `, der Zugang am ${fmtDate(x.receivedOn)} und die danach gerechneten Fristen fallen weg` : ''}. Die Kaltmiete-Staffel ändert sich nicht. Sie können das Schreiben mit dem richtigen Zugang erneut als versendet markieren.`,
        },
      }
    case 'agreed':
    case 'partial':
      return {
        label: 'Eingetragene Antwort löschen …',
        question: {
          title: 'Eingetragene Antwort löschen?', confirmLabel: 'Antwort löschen', danger: true,
          message: `${answer} Eine frühere Ablehnung steht danach nicht mehr da; tragen Sie sie bei Bedarf neu ein. ${step} ${kept}`,
        },
      }
    case 'refused':
      return {
        label: 'Eingetragene Antwort löschen …',
        question: { title: 'Eingetragene Antwort löschen?', confirmLabel: 'Antwort löschen', danger: true, message: `${answer} Die Kaltmiete bleibt unverändert.` },
      }
    default:
      return null
  }
}

// Praxistest 0.22: Liegt der früheste Zugang vor heute, ist die Sperrfrist längst abgelaufen und das Schreiben kann sofort
// zugehen; das Datum allein las sich wie ein Termin.
export function earliestReceivedText(earliest: string, today: string): string {
  return earliest < today ? `sofort möglich (Sperrfrist endete am ${fmtDate(earliest)})` : fmtDate(earliest)
}
