// Übersicht der Mieterhöhungen (#1067, Entwurf docs/superpowers/specs/2026-12-20-mieterhoehung-uebersicht-design.md):
// was die Tabelle aus den Zeilen des Servers macht. Gerechnet wird nichts: Termine, Kappungsgrenze, Höchstbetrag und
// Stand kommen aus `GET /api/rent-increase-overview` (dieselbe Rechnung wie das Fenster „Mieterhöhung“). Hier nur Texte,
// Sortierwerte, Filter und der Mindestbetrag, der eine Ansicht ist. Rein.
import { fmtDate, fmtEuro, parseEuro } from './api'
import { monthLabel } from './monthText'
import { INCLUSIVE_NOTE, PER_M2_HINT, SIZE_CLASSES, sizeGroup } from './unitTable'
import { centsSearchText, compareLabel, type TableFilter, type TableSpec } from './tableView'
import type { RentIncreaseNeed, RentIncreaseOverviewRow, RentIncreaseRoundMembers } from '../../shared/types.ts'

export type OverviewViewRow = RentIncreaseOverviewRow & {
  key: string
  // Kaltmiete je m² in Cent (ungerundet zum Sortieren); ohne bei Inklusivmiete, ohne Miete oder Fläche
  perM2Cents: number | null
  // Kappungsgrenze minus bisherige Miete
  headroomCents: number | null
  // Möglich, aber der Mehrbetrag liegt unter dem gewählten Mindestbetrag
  belowMinimum: boolean
  // Ein Verlangen kann heute zugehen und lohnt den Mindestbetrag
  nowPossible: boolean
  statusLabel: string
  statusNotes: string[]
}

// Was fehlt, kurz für die Zelle; den ganzen Satz nennt das Fenster „Mieterhöhung“.
export const NEED_LABELS: Record<RentIncreaseNeed, string> = {
  baseRents: 'Kaltmiete-Staffel',
  rentKind: 'Art der Miete',
  exclusion: 'Ausschluss von Erhöhungen',
  allStepsEntered: 'Bestätigung der Staffel',
  residential: 'Bestätigung Wohnraum',
  thirdPartyFunds: 'Bestätigung Fördermittel',
  rentAtCapDate: 'Miete am Stichtag der Kappungsgrenze',
  comparisonRent: 'Vergleichsmiete',
  operatingCosts: 'Betriebskostenanteil der Inklusivmiete',
  fromIndex: 'Ausgangsindex',
  toIndex: 'Neuer Index',
}

// Reihenfolge des Stands beim Sortieren: was jetzt geht zuerst, Ausgeschlossenes zuletzt
const STATUS_ORDER = { now: 0, later: 1, missing: 2, open: 3, index: 4, notAbove: 5, excluded: 6 } as const

// Der Mindestbetrag „nur ab … € Mehrbetrag im Monat“, gemerkt je Rechner; leer heißt: keiner (Vorgabe).
export const MINIMUM_STORAGE_KEY = 'mietfuchs.mieterhoehungen.mindestbetrag'
export function readMinimum(raw: string | null): string {
  return raw !== null && minimumCents(raw) !== null ? raw : ''
}
export function storedMinimum(): string {
  try { return readMinimum(localStorage.getItem(MINIMUM_STORAGE_KEY)) } catch { return '' }
}
// `null` für leer oder nicht lesbar; nicht lesbar sagt `minimumProblem`.
export function minimumCents(text: string): number | null {
  if (text.trim() === '') return null
  const cents = parseEuro(text)
  return cents !== null && cents > 0 ? cents : null
}
export const minimumProblem = (text: string): string | null =>
  text.trim() !== '' && minimumCents(text) === null ? 'Bitte einen Betrag über 0 eingeben, etwa „10“ oder „12,50“.' : null

// Die Vergleichsmiete der Übersicht in Cent je m²; `null` für leer, `undefined` für nicht lesbar.
export function comparisonCents(text: string): number | null | undefined {
  if (text.trim() === '') return null
  const cents = parseEuro(text)
  return cents !== null && cents > 0 ? cents : undefined
}

const month = (m: string | null): string => (m ? monthLabel(m) : '')

function statusText(r: RentIncreaseOverviewRow, belowMinimum: boolean, minimum: number | null, withComparison: boolean): { label: string; notes: string[] } {
  const notes: string[] = []
  if (r.staggeredLastFrom !== null && r.rentKind === 'staggered') notes.push(`Staffelmiete, letzte Stufe ab ${month(r.staggeredLastFrom)}`)
  if (r.comparableIn > 0) notes.push(r.comparableIn === 1 ? 'Dient als Vergleichswohnung in einem offenen Verlangen' : `Dient als Vergleichswohnung in ${r.comparableIn} offenen Verlangen`)
  switch (r.status) {
    case 'open': {
      const o = r.openIncrease
      return { label: o ? `Verlangen ${o.status === 'sent' ? 'versandt' : 'als Entwurf'}, ab ${month(o.effectiveFrom)}` : 'Verlangen offen', notes }
    }
    case 'index':
      return { label: 'Indexmiete', notes: [...(r.earliestReceivedOn ? [`Anpassung: Zugang frühestens am ${fmtDate(r.earliestReceivedOn)}`] : []), 'Erhöhung bis zur Vergleichsmiete ausgeschlossen', ...notes] }
    case 'missing':
      return { label: 'Angaben fehlen', notes: [r.needs.map((n) => NEED_LABELS[n]).join(', '), ...notes] }
    case 'notAbove':
      return { label: 'Nicht möglich', notes: [r.reason ?? 'Der mögliche Betrag liegt nicht über der bisherigen Miete.', ...notes] }
    case 'excluded':
      return { label: 'Ausgeschlossen', notes: [...(r.reason ? [r.reason] : []), ...notes] }
    case 'now':
    case 'later': {
      const label = r.status === 'now' ? 'Jetzt möglich' : `Möglich ab ${fmtDate(r.receivedOn)}`
      // Durchsicht: ohne Vergleichsmiete tragen nur Fristen und Kappungsgrenze; das sagt die Zeile
      const unchecked = withComparison ? [] : ['Vergleichsmiete nicht geprüft']
      if (belowMinimum && minimum !== null) return { label: `Unter ${fmtEuro(minimum)} Mehrbetrag`, notes: [r.status === 'now' ? 'Zugang heute möglich' : `Zugang ab ${fmtDate(r.receivedOn)}`, ...unchecked, ...notes] }
      return { label, notes: [...unchecked, ...notes] }
    }
  }
}

export function overviewViewRows(rows: readonly RentIncreaseOverviewRow[], minimum: number | null, withComparison = true): OverviewViewRow[] {
  return rows.map((r) => {
    const possible = r.status === 'now' || r.status === 'later'
    const belowMinimum = possible && minimum !== null && r.increaseCents !== null && r.increaseCents < minimum
    const s = statusText(r, belowMinimum, minimum, withComparison)
    return {
      ...r,
      key: r.tenancyId,
      perM2Cents: r.rentTodayCents !== null && r.areaM2 > 0 && !r.inclusive ? r.rentTodayCents / r.areaM2 : null,
      headroomCents: r.cap !== null && r.currentCents !== null ? r.cap.limitCents - r.currentCents : null,
      belowMinimum,
      nowPossible: r.status === 'now' && !belowMinimum,
      statusLabel: s.label,
      statusNotes: s.notes,
    }
  })
}

// #1098: Ob die Zeile Zugang, Kappungsgrenze und Mehrbetrag in eigenen Zellen zeigt. Sonst stehen Grund und was fehlt in
// einer Zelle über die drei Spalten, und der Stand nennt nur sein Wort. Fehlt nur eine Bestätigung, kennt der Server die
// Beträge schon (Durchsicht M1): Dann bleiben die Zellen, und was fehlt, steht unter dem Stand.
export function hasResult(r: Pick<RentIncreaseOverviewRow, 'status' | 'cap' | 'increaseCents'>): boolean {
  if (r.status === 'now' || r.status === 'later' || r.status === 'notAbove') return true
  if (r.status === 'excluded' || r.status === 'index') return false
  return r.cap !== null || r.increaseCents !== null
}
// Ob der Grund für die Gruppe nur wiederholt, was der Stand schon sagt (Durchsicht S1: nach dem Satz, nicht nach dem
// Stand; eine Staffelmiete während ihrer Laufzeit nennt mit § 557a etwas anderes als „Angaben fehlen“).
export function repeatsStatus(r: Pick<RentIncreaseOverviewRow, 'status'>, reason: string): boolean {
  if (r.status === 'open') return true
  if (r.status === 'excluded') return reason.startsWith('Ausgeschlossen:')
  if (r.status === 'missing') return reason.startsWith('Angaben fehlen:')
  return false
}
export function whyText(r: OverviewViewRow): string[] {
  if (r.status === 'missing') {
    return [`Es fehlen: ${r.needs.map((n) => NEED_LABELS[n]).join(', ')}.`, 'Ergänzen Sie sie am Mietverhältnis oder im Fenster „Mieterhöhung“.', ...r.statusNotes.slice(1)]
  }
  if (r.status === 'open') return ['Kein neuer Betrag, solange dieses Verlangen offen ist.', ...r.statusNotes]
  return r.statusNotes.length > 0 ? r.statusNotes : ['Eine Erhöhung ist nicht möglich.']
}

// Größenklassen wie in der Tabelle der Wohnungen: nur Wohnungen mit Fläche, keine Zimmer.
const classified = (r: OverviewViewRow): boolean => !r.room && (r.unitKind === null || r.unitKind === 'wohnung') && r.areaM2 > 0

const FILTERS: TableFilter<OverviewViewRow>[] = [
  { id: 'now', label: 'Jetzt möglich', group: 'Stand', test: (r) => r.nowPossible },
  { id: 'later', label: 'Später möglich', group: 'Stand', test: (r) => r.status === 'later' && !r.belowMinimum },
  { id: 'missing', label: 'Angaben fehlen', group: 'Stand', test: (r) => r.status === 'missing' },
  { id: 'open', label: 'Verlangen offen', group: 'Stand', test: (r) => r.status === 'open' },
  { id: 'not', label: 'Nicht möglich oder ausgeschlossen', group: 'Stand', test: (r) => r.status === 'notAbove' || r.status === 'excluded' || r.status === 'index' || r.belowMinimum },
  ...SIZE_CLASSES.map((c): TableFilter<OverviewViewRow> => ({
    id: c.id, label: c.label, group: 'Größe', test: (r) => classified(r) && r.areaM2 >= c.from && r.areaM2 < c.to,
  })),
]

// Der Mehrbetrag, den die Zelle zeigt (`increaseText`), sonst keiner
export const shownIncrease = (r: OverviewViewRow): number | null => (r.increaseCents !== null && r.increaseCents > 0 && r.status !== 'index' && r.status !== 'excluded' && r.status !== 'open' ? r.increaseCents : null)
const STATUS_GROUP_IDS = ['now', 'later', 'missing', 'open', 'not'] as const
export type IncreaseState = (typeof STATUS_GROUP_IDS)[number]
export const INCREASE_LABELS = Object.fromEntries(FILTERS.map((f) => [f.id, f.label])) as Record<IncreaseState, string>
export const increaseState = (r: OverviewViewRow): IncreaseState => STATUS_GROUP_IDS.find((id) => FILTERS.find((f) => f.id === id)?.test(r)) ?? 'not'
export function overviewProperties(rows: readonly Pick<RentIncreaseOverviewRow, 'propertyId' | 'propertyName'>[]): { id: string; name: string }[] {
  const names = new Map(rows.map((r) => [r.propertyId, r.propertyName]))
  return names.size < 2 ? [] : [...names].map(([id, name]) => ({ id, name })).sort((a, b) => compareLabel(a.name, b.name))
}

// #1154: die Runden eines Mietverhältnisses, die jüngste zuerst (so ordnet sie der Server). Ohne Runde gibt es weder Filter noch
// Gruppe noch Spalte.
type Rounds = readonly RentIncreaseRoundMembers[]

export function overviewSpec({ all, properties = [], rounds = [] }: { all: boolean; properties?: readonly { id: string; name: string }[]; rounds?: Rounds }): TableSpec<OverviewViewRow> {
  const members = new Map(rounds.map((x) => [x.id, new Set(x.letters.map((l) => l.tenancyId))]))
  const roundsOf = (r: OverviewViewRow) => rounds.filter((x) => members.get(x.id)?.has(r.tenancyId))
  return {
    key: (r) => r.key,
    text: (r) => [r.tenantName, r.unitName, r.propertyName, r.rentTodayCents !== null ? centsSearchText(r.rentTodayCents) : ''].join(' '),
    columns: [
      ...(all ? [{ id: 'property', label: 'Objekt', value: (r: OverviewViewRow) => r.propertyName, then: (r: OverviewViewRow) => r.unitName }] : []),
      { id: 'unit', label: 'Wohnung', value: (r) => r.unitName },
      { id: 'area', label: 'Wohnfläche', value: (r) => (r.areaM2 > 0 ? r.areaM2 : null), format: 'area', in: ['print', 'csv'] },
      { id: 'tenant', label: 'Mieter', value: (r) => r.tenantName },
      { id: 'rent', label: 'Kaltmiete', value: (r) => r.rentTodayCents, format: 'cents' },
      { id: 'perM2', label: 'Kaltmiete je m²', value: (r) => r.perM2Cents, format: 'cents' },
      { id: 'since', label: 'Unverändert seit', value: (r) => r.currentSince, format: 'date' },
      { id: 'earliest', label: 'Frühester Zugang', value: (r) => (r.status === 'now' || r.status === 'later' ? r.receivedOn : null), then: (r) => r.effectiveFrom, format: 'date' },
      { id: 'cap', label: 'Kappungsgrenze', value: (r) => r.cap?.limitCents ?? null, show: (r) => (hasResult(r) ? r.cap?.limitCents ?? null : null), format: 'cents' },
      { id: 'increase', label: 'Mehrbetrag', value: (r) => r.increaseCents, show: shownIncrease, format: 'cents' },
      { id: 'status', label: 'Stand', value: (r) => STATUS_ORDER[r.status] + (r.belowMinimum ? 0.5 : 0), then: (r) => -(r.increaseCents ?? Number.NEGATIVE_INFINITY), show: (r) => r.statusLabel },
      { id: 'hint', label: 'Hinweis', value: (r) => [...(r.inclusive ? [`Miete ${INCLUSIVE_NOTE}`] : []), ...r.statusNotes].join('; ') || null, in: ['print', 'csv'] },
      ...(rounds.length > 0 ? [{ id: 'round', label: 'Runde', value: (r: OverviewViewRow) => roundsOf(r).map((x) => x.name).join(', ') || null, in: ['print', 'csv'] as const }] : []),
    ],
    filters: [
      ...properties.map((p): TableFilter<OverviewViewRow> => ({ id: `property-${p.id}`, label: p.name, group: 'Objekt', test: (r) => r.propertyId === p.id })),
      ...FILTERS,
      ...rounds.map((x): TableFilter<OverviewViewRow> => ({ id: `round-${x.id}`, label: x.name, group: 'Runde', test: (r) => members.get(x.id)?.has(r.tenancyId) === true })),
    ],
    ranges: [
      { id: 'area', label: 'Wohnfläche', unit: 'm²', kind: 'number', value: (r) => (r.areaM2 > 0 ? r.areaM2 : null) },
      { id: 'perM2', label: 'Kaltmiete je m²', unit: '€', kind: 'cents', hint: PER_M2_HINT, value: (r) => r.perM2Cents },
    ],
    groupings: [
      ...(all ? [{ id: 'property', label: 'Objekt', of: (r: OverviewViewRow) => ({ key: r.propertyId, label: r.propertyName }) }] : []),
      // Dieselben Stände wie die Chips
      { id: 'status', label: 'Stand', of: (r) => {
        const order = STATUS_GROUP_IDS.findIndex((id) => FILTERS.find((f) => f.id === id)?.test(r))
        const f = FILTERS.find((x) => x.id === STATUS_GROUP_IDS[order])
        return f ? { key: f.id, label: f.label, order } : null
      } },
      { id: 'size', label: 'Größe', none: 'Ohne Größenklasse (Zimmer oder ohne Fläche)', of: (r) => (classified(r) ? sizeGroup(r.areaM2) : null) },
      // Jede Zeile steht einmal da: in der jüngsten Runde
      ...(rounds.length > 0 ? [{ id: 'round', label: 'Runde', none: 'Ohne Runde', of: (r: OverviewViewRow) => {
        const order = rounds.findIndex((x) => members.get(x.id)?.has(r.tenancyId))
        const x = rounds[order]
        return x ? { key: x.id, label: x.name, order } : null
      } }] : []),
    ],
    sums: [{ label: 'Mehrbetrag', format: 'cents', of: (rows) => { const list = rows.map(shownIncrease).filter((c) => c !== null); return list.length === 0 ? null : list.reduce((a, b) => a + b, 0) } }],
  }
}

// Der Text der Zelle „Mehrbetrag“: mit Vergleichsmiete „+ X auf Y“, ohne der Spielraum bis zur Kappungsgrenze.
export function increaseText(r: OverviewViewRow, withComparison: boolean): { main: string; sub: string | null } {
  // Ausgeschlossen, Indexmiete und offenes Verlangen: kein Betrag (Durchsicht M1; das Fenster ließe kein neues Verlangen zu)
  if (r.increaseCents === null || r.status === 'index' || r.status === 'excluded' || r.status === 'open') return { main: '', sub: null }
  if (r.increaseCents <= 0) return { main: 'nicht möglich', sub: null }
  const target = r.maxCents ?? r.cap?.limitCents ?? null
  return {
    main: `+ ${fmtEuro(r.increaseCents)}`,
    sub: target !== null ? `${withComparison && r.maxCents !== null ? 'auf' : 'höchstens auf'} ${fmtEuro(target)}` : null,
  }
}

// Der Satz der Kappungsgrenze unter ihrem Betrag (Durchsicht S3): ohne Angabe am Objekt rechnet sie sicher mit dem
// gesenkten Satz, und das soll man sehen, bevor man „Nicht möglich“ glaubt.
export function capNote(r: Pick<RentIncreaseOverviewRow, 'cap' | 'rentCapUnknown'>): string | null {
  if (r.cap === null) return null
  return `mit ${r.cap.percent} %${r.rentCapUnknown ? ', Verordnung am Objekt nicht angegeben' : ''}`
}

// Die Zellen „Frühester Zugang“, „Kappungsgrenze“ und „Mehrbetrag“ mit ihren Zeilen, für das Fenster und den Bericht (#1145)
export const earliestLines = (r: OverviewViewRow): string[] => (r.status !== 'now' && r.status !== 'later' ? [] : [
  r.status === 'now' ? 'heute' : fmtDate(r.receivedOn), ...(r.effectiveFrom ? [`wirksam ab ${monthLabel(r.effectiveFrom)}`] : []),
])
export function capLines(r: OverviewViewRow, withComparison: boolean): string[] {
  if (!r.cap) return []
  return [
    fmtEuro(r.cap.limitCents), capNote(r) ?? '',
    // Ohne Vergleichsmiete ist der Spielraum der Mehrbetrag selbst (Durchsicht): nur mit ihr eigens genannt
    ...(withComparison && r.headroomCents !== null && r.headroomCents > 0 ? [`Spielraum ${fmtEuro(r.headroomCents)}`] : []),
    ...(r.cap.modernizationCents > 0 ? [`mit Modernisierung ${fmtEuro(r.cap.modernizationCents)}`] : []),
  ]
}
export function increaseLines(r: OverviewViewRow, withComparison: boolean): string[] {
  const { main, sub } = increaseText(r, withComparison)
  return main === '' ? [] : [main, ...(sub !== null ? [sub] : [])]
}
export const notResidentialText = (n: number): string | null => (n === 0 ? null : n === 1
  ? 'Ein Mietverhältnis über Gewerbe, Stellplatz oder Lager steht nicht in der Übersicht; für sie gilt das Mietrecht für Wohnraum nicht (§ 578 BGB).'
  : `${n} Mietverhältnisse über Gewerbe, Stellplatz oder Lager stehen nicht in der Übersicht; für sie gilt das Mietrecht für Wohnraum nicht (§ 578 BGB).`)

// ---------- #1044: Auswahl für eine Gruppe mit gemeinsamen Vergleichswohnungen ----------

// Was die Gruppe selbst angibt (Vergleichsmiete) oder je Zeile nachträgt (Miete am Stichtag, Betriebskostenanteil).
const GROUP_NEEDS: ReadonlySet<RentIncreaseNeed> = new Set<RentIncreaseNeed>(['comparisonRent', 'rentAtCapDate', 'operatingCosts'])
// Ob eine Zeile in eine Gruppe kann; sonst der Grund als Satz (am Kästchen und für Vorleser). Wählbar: eine Erhöhung auf
// die Vergleichsmiete, die gehen kann oder der nur eine Angabe fehlt, die die Gruppe liefert. „Nicht möglich“ bleibt
// wählbar, weil die Vergleichsmiete der Gruppe oder ein Zuschlag den Höchstbetrag noch heben kann. Eine Staffelmiete
// schließt die Erhöhung nur während ihrer Laufzeit aus (§ 557a Abs. 2 Satz 2 BGB, Integrationsdurchsicht S2): Ist die
// letzte Stufe vorbei, ist sie wählbar wie im Fenster; davor sperrt sie mit dem Satz des Fensters (`planComparison`).
export function groupSelectable(r: RentIncreaseOverviewRow, today: string): string | null {
  if (r.status === 'open') return 'Für dieses Mietverhältnis ist schon ein Verlangen offen.'
  if (r.rentKind === 'index') return 'Indexmiete: Sie passen sie einzeln im Fenster „Mieterhöhung“ an.'
  if (r.rentKind === 'staggered' && r.staggeredLastFrom !== null && today.slice(0, 7) <= r.staggeredLastFrom) {
    return `Staffelmiete: Während der Laufzeit der Staffelmiete ist eine Erhöhung bis zur Vergleichsmiete ausgeschlossen (§ 557a Abs. 2 Satz 2 BGB). Die letzte Stufe gilt ab ${monthLabel(r.staggeredLastFrom)}.`
  }
  if (r.status === 'excluded') return `Ausgeschlossen: ${r.reason ?? 'Eine Erhöhung ist nicht möglich.'}`
  const other = r.needs.filter((n) => !GROUP_NEEDS.has(n))
  if ((r.rentKind !== 'free' && r.rentKind !== 'staggered') || other.length > 0) return `Angaben fehlen: ${(other.length > 0 ? other : ['rentKind' as const]).map((n) => NEED_LABELS[n]).join(', ')}. Ergänzen Sie sie am Mietverhältnis.`
  return null
}
// Ob „Gruppe bilden“ mit dieser Auswahl geht (der Server prüft dasselbe noch einmal).
export function groupSelectionProblem(rows: readonly Pick<RentIncreaseOverviewRow, 'tenancyId' | 'room'>[]): string | null {
  if (rows.length < 2) return 'Wählen Sie mindestens zwei Mietverhältnisse.'
  const rooms = rows.filter((r) => r.room).length
  if (rooms > 0 && rooms < rows.length) return 'Zimmer und Wohnungen haben verschiedene Vergleichswohnungen; bilden Sie je eine Gruppe.'
  return null
}
