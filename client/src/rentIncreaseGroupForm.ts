// Mieterhöhung für eine Gruppe von Wohnungen (#1044, Entwurf docs/superpowers/specs/2026-12-21-mieterhoehung-gruppe-design.md),
// ohne DOM. Gerechnet wird auf dem Server (POST /api/rent-increase-group/plan, je Mitglied die Rechnung des Fensters);
// hier stehen der Zustand des Fensters, die Rümpfe für Plan und Anlegen mit Meldungen am Feld und das Ergebnis je Wohnung.
// Gelesen wird mit denselben Funktionen wie im Fenster „Mieterhöhung“ (`rentIncreaseRequest`, `rentLetterInput`), damit
// eine Eingabe in beiden gleich gilt.
import type { Property, RentCapAnswer, RentComparableCandidate, RentIncreasePlan, RentIncreaseGroupMember, RentIncreaseGroupPlan, RentIncreaseGroupPropertyLetter, RentIncreaseGroupShared, RentIncreaseLetterInput, RentIncreaseOverviewRow, RentIncreaseView, RentQualifiedSurveyAnswer } from '../../shared/types.ts'
import type { PrintedDesign } from './letterDesignView'
import type { PrintOutput } from './printJob'
import type { Checked, Problem } from './formProblems'
import { fmtDate, fmtEuro, parseEuro } from './api'
import { rentIncreaseRequest, rentIncreaseStart, type RentFeatureValue, type RentIncreaseValue } from './rentIncreaseForm'
import { followComparables, notYetNote, rentLetterInput, rentLetterStart, rentLetterWarnings, type RentComparableValue, type RentLetterValue } from './rentIncreaseLetterForm'
import { NEED_LABELS } from './rentIncreaseOverview'
import { GROUP_QUALIFIED_SURVEY } from '../../shared/rentIncreaseGroup.ts'

export type GroupPropertyValue = {
  name: string
  rentCap: RentCapAnswer
  qualifiedSurvey: RentQualifiedSurveyAnswer | ''
  severalLandlords: boolean
  allLandlordsNamed: boolean
}
export type GroupMemberValue = {
  tenancyId: string
  propertyId: string
  propertyName: string
  unitId: string
  unitName: string
  parentUnitId?: string
  tenantName: string
  // `null`: wie das Ergebnis es vorschlägt (möglich ja, unter dem Mindestbetrag nein); sonst die eigene Wahl
  include: boolean | null
  recipientName: string
  features: RentFeatureValue[]
  // Nur, wo die Rechnung sie vermisst (Gegenprüfung S5); Texte wie im Fenster
  rentAtCapDate: string
  rentAtCapDateOn: string
  operatingCosts: string
  // #1075: die verlangte Miete als Text wie im Fenster („Verlangte Miete €“); leer heißt der Höchstbetrag
  requested: string
  // #1052: die angehakte Ausstattung der Wohnung (Kennungen), Voreinstellung keine; dieselben Regeln wie im Fenster
  equipmentIds: string[]
}
// Der Zustand des Fensters (`value` des Drawer). Was am Ort oder am Absender hängt, steht je Objekt (Gegenprüfung M1, M2).
export type GroupValue = {
  receivedOn: string
  allStepsEntered: boolean
  residential: boolean
  noThirdPartyFunds: boolean
  comparison: string
  comparisonAuto: string
  comparables: RentComparableValue[]
  allTenantsNamed: boolean
  extraParagraph: string
  breakdown: boolean
  properties: Record<string, GroupPropertyValue>
  members: GroupMemberValue[]
}

export function groupStart(rows: readonly RentIncreaseOverviewRow[], properties: readonly Pick<Property, 'id' | 'name' | 'rentCapReduced'>[]): GroupValue {
  const letter = rentLetterStart({ tenantName: '' })
  const byProperty: Record<string, GroupPropertyValue> = {}
  for (const r of rows) {
    if (byProperty[r.propertyId]) continue
    const p = properties.find((x) => x.id === r.propertyId)
    const cap = p?.rentCapReduced
    byProperty[r.propertyId] = {
      name: p?.name ?? r.propertyName, rentCap: cap === true ? 'yes' : cap === false ? 'no' : 'unknown',
      qualifiedSurvey: '', severalLandlords: false, allLandlordsNamed: false,
    }
  }
  return {
    receivedOn: '', allStepsEntered: false, residential: false, noThirdPartyFunds: false, comparison: '', comparisonAuto: '',
    comparables: letter.comparables, allTenantsNamed: false, extraParagraph: '', breakdown: false, properties: byProperty,
    members: rows.map((r) => ({
      tenancyId: r.tenancyId, propertyId: r.propertyId, propertyName: r.propertyName, unitId: r.unitId, unitName: r.unitName, ...(r.parentUnitId ? { parentUnitId: r.parentUnitId } : {}), tenantName: r.tenantName,
      include: null, recipientName: r.tenantName, features: [], rentAtCapDate: '', rentAtCapDateOn: '', operatingCosts: '', requested: '', equipmentIds: [],
    })),
  }
}

// Das Schreiben in der Form des Fensters, für ein Objekt der Gruppe (Begründungsmittel fest die drei Vergleichswohnungen)
function letterValueOf(v: GroupValue, propertyId: string | null, recipientName: string): RentLetterValue {
  const start = rentLetterStart({ tenantName: recipientName })
  const p = propertyId !== null ? v.properties[propertyId] : undefined
  return {
    ...start, justification: 'comparables', comparables: v.comparables,
    qualifiedSurvey: p?.qualifiedSurvey ?? '',
    severalLandlords: p?.severalLandlords ?? false, allLandlordsNamed: p?.allLandlordsNamed ?? false,
    allTenantsNamed: v.allTenantsNamed, extraParagraph: v.extraParagraph, breakdown: v.breakdown,
  }
}

// Die Vergleichsmiete folgt den drei Vergleichswohnungen wie im Fenster (`followComparables`).
export function followGroupComparables(v: GroupValue, before?: GroupValue): GroupValue {
  return followComparables(v, letterValueOf(v, null, '-'), before ? letterValueOf(before, null, '-') : undefined)
}

// Der Rumpf der Rechnung eines Mitglieds in der Form des Fensters
function memberValue(v: GroupValue, m: GroupMemberValue): RentIncreaseValue {
  const p = v.properties[m.propertyId]
  return {
    ...rentIncreaseStart({ rentKind: 'free' }, undefined, null),
    kind: 'comparison', receivedOn: v.receivedOn,
    allStepsEntered: v.allStepsEntered, residential: v.residential, noThirdPartyFunds: v.noThirdPartyFunds,
    rentCap: p?.rentCap ?? 'unknown', comparison: v.comparison, comparisonAuto: v.comparisonAuto,
    rentAtCapDate: m.rentAtCapDate, rentAtCapDateOn: m.rentAtCapDateOn, operatingCosts: m.operatingCosts, requested: m.requested, features: m.features,
  }
}

// Felder, die allen Schreiben gemeinsam sind; die übrigen Meldungen des Schreibens gehören zum Objekt.
const SHARED_LETTER_FIELD = /^(comparables\.|allTenantsNamed$|extraParagraph$|breakdown$|justification$)/
const SHARED_REQUEST_FIELD = /^(receivedOn|comparison)$/

export type GroupBodies = {
  shared: RentIncreaseGroupShared
  members: RentIncreaseGroupMember[]
  letter: Pick<RentIncreaseLetterInput, 'comparables' | 'allTenantsNamed' | 'extraParagraph' | 'breakdown'>
  letterByProperty: Record<string, RentIncreaseGroupPropertyLetter>
}
// Die Rümpfe für Plan und Anlegen, oder die Meldungen am Feld (je Mitglied `members.N.…`, je Objekt `properties.ID.…`).
// `senderMissing`: ohne Namen des Vermieters und ohne Briefpapier ist die Bestätigung zum Briefkopf nicht verlangt (wie
// im Fenster). `includes`: wer ein Schreiben bekommt (aus dem Ergebnis); ohne Angabe jedes Mitglied.
type Collect = (p: Problem<string>) => void
const collector = (): { problems: Problem<string>[]; add: Collect } => {
  const problems: Problem<string>[] = []
  return { problems, add: (p) => { if (!problems.some((x) => x.field === p.field)) problems.push(p) } }
}
// Die gemeinsamen Angaben der Rechnung und je Mitglied sein Rumpf; Meldungen über `add`.
function requestParts(v: GroupValue, add: Collect, includes?: ReadonlyMap<string, boolean>): { shared: RentIncreaseGroupShared | null; members: RentIncreaseGroupMember[] } {
  const members: RentIncreaseGroupMember[] = []
  let shared: RentIncreaseGroupShared | null = null
  v.members.forEach((m, i) => {
    // Durchsicht S8: Was kein Schreiben bekommt, hält mit seinen Eingaben nichts auf (gerechnet wird es trotzdem)
    const excluded = includes?.get(m.tenancyId) === false
    const addFor: Collect = excluded ? () => {} : add
    if (m.recipientName.trim() === '') addFor({ field: `members.${i}.recipientName`, short: 'Empfänger fehlt', text: `${m.tenantName}: Nennen Sie alle Mieter laut Vertrag, an die das Schreiben geht.` })
    const r = rentIncreaseRequest(memberValue(v, m))
    if ('problems' in r && excluded) {
      members.push({ tenancyId: m.tenancyId, include: false, recipientName: m.recipientName.trim(), features: [], rentAtCapDateCents: null, rentAtCapDateOn: null, operatingCostsCents: null, requestedCents: null, equipmentIds: [] })
      return
    }
    if ('problems' in r) {
      // Eine Meldung der Zeile nennt den Mieter (#1075): Der gesperrte Knopf zeigt sie fern vom Feld
      for (const p of r.problems) {
        const f = String(p.field ?? '')
        add(SHARED_REQUEST_FIELD.test(f) ? { ...p, field: f } : { ...p, field: `members.${i}.${f}`, text: `${m.tenantName}, ${p.text}` })
      }
      return
    }
    const b = r.body
    shared ??= {
      receivedOn: b.receivedOn ?? null, allStepsEntered: v.allStepsEntered, residential: v.residential, noThirdPartyFunds: v.noThirdPartyFunds,
      rentCaps: Object.fromEntries(Object.entries(v.properties).map(([id, p]) => [id, p.rentCap])), comparisonCentsPerM2: b.comparisonCentsPerM2 ?? null,
    }
    members.push({
      tenancyId: m.tenancyId, include: includes?.get(m.tenancyId) ?? true, recipientName: m.recipientName.trim(),
      features: b.features ?? [], rentAtCapDateCents: b.rentAtCapDateCents ?? null, rentAtCapDateOn: b.rentAtCapDateOn ?? null, operatingCostsCents: b.operatingCostsCents ?? null,
      requestedCents: b.requestedCents ?? null, equipmentIds: [...m.equipmentIds],
    })
  })
  return { shared, members }
}
export type GroupPlanBody = { shared: RentIncreaseGroupShared; members: RentIncreaseGroupMember[]; letter: { comparables: { unitId?: string }[] } }
// Der Rumpf der Rechnung (POST /api/rent-increase-group/plan): ohne das Schreiben, damit die Tabelle schon rechnet, bevor
// es vollständig ist; von den Vergleichswohnungen nur die Kennung (Sperre, Abschnitt 3 des Entwurfs). Ein fehlender
// Empfänger hält die Rechnung nicht auf.
export function groupPlanBody(v: GroupValue, includes?: ReadonlyMap<string, boolean>): Checked<GroupPlanBody, string> {
  const { problems, add } = collector()
  const { shared, members } = requestParts(v, add, includes)
  const own = problems.filter((p) => !/\.recipientName$/.test(p.field ?? ''))
  if (own.length > 0 || shared === null) return { problems: own.length > 0 ? own : [{ field: 'members', text: 'Die Angaben der Gruppe sind unvollständig.' }] }
  return { body: { shared, members, letter: { comparables: v.comparables.map((c) => (c.unitId !== '' ? { unitId: c.unitId } : {})) } } }
}
// Die Rümpfe für das Anlegen, oder die Meldungen am Feld (je Mitglied `members.N.…`, je Objekt `properties.ID.…`).
// `senderMissing`: ohne Namen des Vermieters und ohne Briefpapier ist die Bestätigung zum Briefkopf nicht verlangt (wie
// im Fenster). `includes`: wer ein Schreiben bekommt (aus dem Ergebnis); ohne Angabe jedes Mitglied.
export function groupBodies(v: GroupValue, senderMissing: (propertyId: string) => boolean, includes?: ReadonlyMap<string, boolean>): Checked<GroupBodies, string> {
  const { problems, add } = collector()
  const { shared, members } = requestParts(v, add, includes)
  let letter: GroupBodies['letter'] | null = null
  const letterByProperty: Record<string, RentIncreaseGroupPropertyLetter> = {}
  for (const [id, p] of Object.entries(v.properties)) {
    // Ein Objekt ohne angehaktes Mitglied bekommt kein Schreiben (Durchsicht S8)
    if (includes && !v.members.some((m) => m.propertyId === id && includes.get(m.tenancyId) !== false)) continue
    if (p.qualifiedSurvey === 'yes') {
      add({ field: `properties.${id}.qualifiedSurvey`, short: 'Nur einzeln', text: `${p.name}: ${GROUP_QUALIFIED_SURVEY}` })
      continue
    }
    const first = v.members.find((m) => m.propertyId === id)
    const checked = rentLetterInput(letterValueOf(v, id, first?.recipientName.trim() || first?.tenantName || '-'), 'comparison', senderMissing(id))
    if ('problems' in checked) {
      for (const p of checked.problems) { const f = p.field ?? ''; add({ ...p, field: SHARED_LETTER_FIELD.test(f) || f === 'recipientName' ? f : `properties.${id}.${f}` }) }
      continue
    }
    const l = checked.body
    letter ??= { comparables: l.comparables, allTenantsNamed: l.allTenantsNamed, extraParagraph: l.extraParagraph, ...(l.breakdown ? { breakdown: true as const } : {}) }
    letterByProperty[id] = { qualifiedSurvey: l.qualifiedSurvey, qualified: l.qualified, severalLandlords: l.severalLandlords, allLandlordsNamed: l.allLandlordsNamed }
  }
  // Den Empfänger prüft die Zeile selbst (oben); die Meldung des Schreibens dazu wäre doppelt
  const own = problems.filter((p) => p.field !== 'recipientName')
  if (own.length > 0 || shared === null || letter === null) return { problems: own.length > 0 ? own : [{ field: 'members', text: 'Die Angaben der Gruppe sind unvollständig.' }] }
  return { body: { shared, members, letter, letterByProperty } }
}

// ---------- Ergebnis je Wohnung vor dem Anlegen ----------

export type GroupResultStatus = 'possible' | 'below' | 'notYet' | 'blocked' | 'missing' | 'open' | 'pending'
export type GroupResult = {
  tenancyId: string
  status: GroupResultStatus
  label: string
  note: string | null // der erste Grund bei „Nicht möglich“, sonst der Hinweis zum Zugang
  amount: string // „+ X auf Y“ bei einem Betrag
  include: boolean // bekommt ein Schreiben
  locked: boolean // „Schreiben anlegen“ lässt sich nicht einschalten
  receivedOn: string | null
  effectiveFrom: string | null
  capBaseDay: string | null
  maxCents: number | null // #1075: der Höchstbetrag der Rechnung, Hinweis am Feld „Verlangte Miete“
  needs: RentIncreaseGroupPlan['members'][number]['plan']['needs']
}
// #1044, Rückmeldung zu #1041: Eine Wohnung der Gruppe dient den anderen als Vergleich. Genannt wird ihre Miete des
// laufenden Monats (Auswahl „Aus Ihrem Bestand“); die eigene Erhöhung wirkt erst ab dem dritten Monat nach dem Zugang
// (§ 558b Abs. 1 BGB) und ändert die Zahl beim Zugang nicht.
export const GROUP_COMPARABLES_NOTE = 'Eine Vergleichswohnung gehört zu dieser Gruppe. Genannt wird ihre laufende Miete dieses Monats; dass sie in dieser Runde selbst steigt, ändert die genannte Zahl nicht, denn die Erhöhung wirkt erst nach dem Zugang. Das Schreiben für diese Wohnung selbst legen Sie einzeln mit anderen Vergleichswohnungen an.'
export function groupComparablesNote(offer: readonly RentComparableCandidate[] | null, comparables: readonly { unitId: string }[]): string | null {
  const members = new Set((offer ?? []).filter((c) => c.groupMember === true).map((c) => c.unitId))
  return comparables.some((c) => c.unitId !== '' && members.has(c.unitId)) ? GROUP_COMPARABLES_NOTE : null
}
const OPEN_NOTE = 'Für dieses Mietverhältnis ist schon ein Verlangen offen. Öffnen Sie es im Fenster „Mieterhöhung“ des Mietverhältnisses.'
// `minimum`: der Mindestbetrag der Übersicht in Cent (gemerkt), `null` ohne.
export function groupResults(v: GroupValue, plan: RentIncreaseGroupPlan | null, minimum: number | null): GroupResult[] {
  return v.members.map((m) => {
    const entry = plan?.members.find((x) => x.tenancyId === m.tenancyId)
    const p = entry?.plan
    const base = { tenancyId: m.tenancyId, amount: '', note: null, receivedOn: p?.receivedOn ?? null, effectiveFrom: p?.effectiveFrom ?? null, capBaseDay: p?.capBaseDay ?? null, maxCents: p?.maxCents ?? null, needs: p?.needs ?? [] }
    if (!p) return { ...base, status: 'pending', label: 'Wird gerechnet …', include: false, locked: true }
    if (entry?.open) return { ...base, status: 'open', label: 'Verlangen offen', note: OPEN_NOTE, include: false, locked: true }
    // #1044: Die eigene Wohnung ist eine der Vergleichswohnungen; das Schreiben geht nur einzeln (Satz des Servers)
    if (entry?.comparableProblem) return { ...base, status: 'blocked', label: 'Nur einzeln', note: entry.comparableProblem, include: false, locked: true }
    if (p.state === 'incomplete') return { ...base, status: 'missing', label: `Angaben fehlen: ${p.needs.map((n) => NEED_LABELS[n]).join(', ')}`, note: p.refusals[0] ?? p.reasons[0] ?? null, include: false, locked: true }
    const increase = p.newCents !== null && p.currentCents !== null ? p.newCents - p.currentCents : null
    if (p.state === 'blocked' || p.state === 'notApplicable' || increase === null || increase <= 0) {
      return { ...base, status: 'blocked', label: 'Nicht möglich', note: p.refusals[0] ?? p.reasons[0] ?? null, include: false, locked: true }
    }
    const amount = `+ ${fmtEuro(increase)} auf ${fmtEuro(p.newCents ?? 0)}`
    // #1075: Wer eine Miete einträgt, will dieses Schreiben; vorgegeben angehakt, auch unter dem Mindestbetrag
    if (minimum !== null && increase < minimum) return { ...base, amount, status: 'below', label: `Unter ${fmtEuro(minimum)} Mehrbetrag`, include: m.include ?? m.requested.trim() !== '', locked: false }
    if (p.state === 'notYet') return { ...base, amount, status: 'notYet', label: `Zugang frühestens am ${p.earliestReceivedOn ? fmtDate(p.earliestReceivedOn) : ''}`, include: m.include ?? true, locked: false }
    return { ...base, amount, status: 'possible', label: 'Möglich', include: m.include ?? true, locked: false }
  })
}
// Durchsicht S2 zu #1075: Eine eingetragene Miete, die die Rechnung sperrt (über dem Höchstbetrag oder nicht über der
// bisherigen Miete, `planComparison`), ist eine Meldung an ihrem Feld und hält das Anlegen auf; die Zeile fiele sonst still
// heraus, obwohl wer eine Miete einträgt, dieses Schreiben will. Andere Gründe bleiben „Nicht möglich“ wie bisher.
export function requestedProblems(v: GroupValue, plan: RentIncreaseGroupPlan | null): Problem<string>[] {
  const out: Problem<string>[] = []
  v.members.forEach((m, i) => {
    const entry = plan?.members.find((x) => x.tenancyId === m.tenancyId)
    const p = entry?.plan
    const cents = m.requested.trim() === '' ? null : parseEuro(m.requested)
    // Durchsicht zu #1044: Eine gesperrte Zeile (Verlangen offen, „Nur einzeln“) bekommt kein Schreiben
    if (!p || entry?.open || entry?.comparableProblem || cents === null || p.state !== 'blocked' || p.maxCents === null || p.currentCents === null) return
    const short = cents > p.maxCents ? 'Zu hoch' : cents <= p.currentCents ? 'Zu niedrig' : null
    const reason = p.refusals[0]
    if (short && reason) out.push({ field: `members.${i}.requested`, short, text: `${m.tenantName}, Verlangte Miete: ${reason}` })
  })
  return out
}
export const includedCount = (results: readonly GroupResult[]): number => results.filter((r) => r.include).length
export const includesOf = (results: readonly GroupResult[]): Map<string, boolean> => new Map(results.map((r) => [r.tenancyId, r.include]))

// Die Warnungen des Fensters „Mieterhöhung“ zum Schreiben eines Mitglieds (Durchsicht S1): etwa eine Miete über der
// niedrigsten Vergleichswohnung oder ungewöhnlich große Zuschläge. Ohne lesbares Schreiben keine.
export function groupMemberWarnings(v: GroupValue, tenancyId: string, plan: RentIncreasePlan | null, today: string): string[] {
  const m = v.members.find((x) => x.tenancyId === tenancyId)
  if (!m || !plan) return []
  const checked = rentLetterInput(letterValueOf(v, m.propertyId, m.recipientName.trim() || m.tenantName), 'comparison', true)
  return 'body' in checked ? rentLetterWarnings(checked.body, plan, today) : []
}

// ---------- #1075: alle Schreiben auf einmal drucken ----------

// Was gedruckt wird: die angelegten Schreiben mit ihrem Stand von jetzt (`now`, je Mietverhältnis neu geladen), in der
// Reihenfolge der Liste. Ein inzwischen gelöschter Entwurf fehlt und wird genannt (`missing`, der Empfänger).
export function groupPrintable(created: readonly RentIncreaseView[], now: ReadonlyMap<string, readonly RentIncreaseView[]>): { increases: RentIncreaseView[]; missing: string[] } {
  const increases: RentIncreaseView[] = []
  const missing: string[] = []
  for (const x of created) {
    const found = now.get(x.tenancyId)?.find((y) => y.id === x.id)
    if (found) increases.push(found)
    else missing.push(x.basis.letter.recipientName)
  }
  return { increases, missing }
}

// Überschrift und Knopf der Rückfrage vor dem Drucken bzw. Speichern als PDF (#1017), auch im Fenster „Mieterhöhung“
export const rentIncreasePrintWords = (output: PrintOutput): { title: string; confirmLabel: string } => (output === 'pdf'
  ? { title: 'Schreiben als PDF speichern?', confirmLabel: 'Speichern' }
  : { title: 'Schreiben drucken?', confirmLabel: 'Drucken' })

// Die Rückfrage vor dem Druck wie im Fenster „Mieterhöhung“ (Durchsicht S1 zu #191): nur, wenn ein Entwurf noch nicht
// zugehen darf, je Mieter mit dem frühesten Tag (`notYetNote`).
export function groupPrintQuestion(increases: readonly RentIncreaseView[], output: PrintOutput = 'print'): { title: string; message: string; confirmLabel: string } | null {
  const notes = increases.flatMap((x) => {
    const note = notYetNote(x)
    return note ? [`${x.basis.letter.recipientName}: ${note}`] : []
  })
  return notes.length > 0 ? { ...rentIncreasePrintWords(output), message: notes.join(' ') } : null
}

// Dateiname beim Speichern als PDF: die Objekte der Schreiben, je einmal
export const groupPrintTitle = (propertyNames: readonly string[]): string => `Mieterhöhungen ${[...new Set(propertyNames)].join(', ')}`

// Nur im Programmfenster (#1017): Jede Datei ist ein eigenes Dokument, das gemeinsame Briefpapier gilt nur für den Druck.
export const MIXED_PAPER_PDF_NOTE = 'Als PDF gespeichert behält jedes Schreiben das Briefpapier seines Objekts.'

export const MIXED_PAPER_NOTE = 'Die Objekte dieser Schreiben haben verschiedenes Briefpapier oder nur teils eines. In einem Druck geht nur ein Briefpapier, deshalb werden alle Schreiben ohne Briefpapier gedruckt, mit Absender von Mietfuchs; das Logo bleibt je Objekt. Mit Briefpapier drucken Sie ein Schreiben im Fenster „Mieterhöhung“ des Mietverhältnisses.'

// Was ein Objekt für den gemeinsamen Druck geladen hat: die Gestaltung, wie sie gedruckt wird, und das Logo, wie es ohne
// Briefpapier druckt (`logoWithoutPaper`, Durchsicht C1). Auf einem Briefpapier ohne Platz fällt das Logo weg; druckt die
// Gruppe ohne Briefpapier, ist der Platz da.
export type GroupDesign = PrintedDesign & { logoWithoutPaper: string | null }

// Logo und Briefpapier je Objekt für einen gemeinsamen Druck. Ein Druck hat einen Seitenrand (mit Briefpapier keinen,
// `PAPER_PAGE_CSS`) und Ränder des Briefpapiers; gedruckt wird deshalb mit Briefpapier nur, wenn alle Objekte dasselbe
// haben (Papier, Folgeseiten, Ränder). Sonst alle ohne (`mixedPaper`, das Fenster sagt es); das Logo bleibt je Objekt,
// auch eines, das auf dem Briefpapier keinen Platz hatte.
export function groupPrintDesigns(designs: Readonly<Record<string, GroupDesign>>): { designs: Record<string, PrintedDesign>; paper: boolean; mixedPaper: boolean } {
  const all = Object.values(designs)
  const paperOf = (d: PrintedDesign) => JSON.stringify([d.paper, d.follow, d.margins])
  const first = all[0]
  const any = all.some((d) => d.paper !== null)
  const same = first !== undefined && all.every((d) => paperOf(d) === paperOf(first))
  if (!any || same) return { designs: { ...designs }, paper: any, mixedPaper: false }
  const plain = Object.fromEntries(Object.entries(designs).map(([id, d]) => [id, { ...d, logo: d.logoWithoutPaper, paper: null, follow: null, margins: null }]))
  return { designs: plain, paper: false, mixedPaper: true }
}

// Durchsicht C4: Was je Objekt nicht geladen werden konnte (Logo, Briefpapier oder die Einstellung selbst), mit dem Namen
// des Objekts; gedruckt wird ohne, und das Fenster sagt es vor dem Druck. Leer, wenn alles da ist.
export function groupDesignProblems(designs: Readonly<Record<string, Pick<PrintedDesign, 'failed'>>>, nameOf: (propertyId: string) => string): string[] {
  return Object.entries(designs).flatMap(([id, d]) => (d.failed.length > 0 ? [`${nameOf(id) || 'Objekt'}: ${[...new Set(d.failed)].join(', ')}`] : []))
}
