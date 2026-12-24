// Erledigte Arbeiten und „Kosten je Wohnung“ (#801, PR 5, Entwurf 6) ohne React: Formular des Fensters „Arbeit“,
// Auswahllisten (jede enthält den gespeicherten Wert), Zeilen der Liste und die Reihen der Grafik. Dieselben Grenzen
// wie der Server (shared/works.ts); ob eine Pflicht zum Gerät passt, entscheidet der Server mit dem Katalog.
//
// Geld steht nie an der Arbeit (Entwurf 6.2, E4): Das Fenster verknüpft bestehende Kostenpositionen. Wer den Betrag
// noch nicht erfasst hat, legt ihn auf der Seite Kosten oder über den Beleg an.
//
// Sammelerledigung (Praxisrunde A): Unter „Wo“ steht „Alle Rauchwarnmelder (6)“ (`kind:<Art>`), sobald eine Art
// mindestens zwei eingebaute Geräte hat. Mit einer Pflicht nennt „Erledigt die Prüfung für“ jedes Gerät der Art,
// vorbelegt mit allen; der Rumpf schickt sie als `dutyEquipmentIds`, und die Arbeit steht am Haus.
import { fmtDate, fmtEuro } from './api'
import type { Checked, Problem } from './formProblems'
import type { ChartSeries } from './components/Chart'
import { isFullDay } from '../../shared/equipment.ts'
import { isNotAllocable } from '../../shared/categories.ts'
import { DUTY_SPECS, EQUIPMENT_KINDS, kindSpec, type DutyKey } from '../../shared/maintenance/catalog.ts'
import { mayFulfilDuty, WORK_CONTRACTOR_MAX, WORK_DESCRIPTION_MAX, WORK_KIND_LABELS, WORK_KINDS, WORK_NOTE_MAX, isWorkKind } from '../../shared/works.ts'
import { isDamageClosed } from '../../shared/damages.ts'
import { isRemoved } from '../../shared/equipment.ts'
import type { CostItem, CostsByUnit, Damage, Equipment, PropertyKind, Unit, WorkEntry, WorkKind } from '../../shared/types.ts'
import { houseLabel } from './equipmentForm'
import { unitText } from './unitText'

export type WorkField = 'kind' | 'doneOn' | 'contractor' | 'description' | 'note' | 'dutyEquipmentIds'
export type WorkForm = {
  kind: WorkKind | ''
  doneOn: string
  // '' das ganze Haus, `unit:<Wohnung>`, `equipment:<Gerät>`, `kind:<Art>` (alle Geräte einer Art)
  place: string
  dutyKey: string
  // Bei `kind:<Art>` mit Pflicht: die Geräte, für die die Arbeit die Pflicht erledigt
  dutyEquipmentIds: string[]
  contractor: string
  byCommunity: boolean
  description: string
  note: string
  // Kennung des Schadens, zu dem die Arbeit gehört (#801, PR 7), '' keiner
  damageId: string
  // „Meldung bzw. Schaden damit erledigt“ (#893, E4): nur mit `damageId`, nur solange der Eintrag offen ist
  damageDone: boolean
  costItemIds: string[]
}
export type WorkBody = {
  kind: WorkKind
  doneOn: string
  unitId: string | null
  equipmentId: string | null
  dutyKey: string | null
  contractor: string | null
  byCommunity: boolean
  description: string | null
  note: string | null
  damageId: string | null
  costItemIds: string[]
  dutyEquipmentIds: string[]
  damageDone?: true
}
type Option = { value: string; label: string }

export const WORK_KIND_OPTIONS: readonly Option[] = WORK_KINDS.map((k) => ({ value: k, label: WORK_KIND_LABELS[k] }))
export const workKindLabel = (kind: WorkKind): string => WORK_KIND_LABELS[kind] ?? kind

// Vorbelegt aus der Zeile, an der „Arbeit anlegen“ bzw. „Erledigt eintragen“ gewählt wurde: Gerät (und Pflicht),
// alle Geräte einer Art samt Auswahl, Wohnung oder Haus.
export type WorkPreset = { place?: string; dutyKey?: string; kind?: WorkKind; damageId?: string; contractor?: string; damageDone?: true; dutyEquipmentIds?: readonly string[]; done?: true }
export function workFormOf(work: WorkEntry | null, today: string, preset: WorkPreset = {}, equipment: readonly Pick<Equipment, 'id' | 'kind'>[] = []): WorkForm {
  if (!work) {
    const kind: WorkKind | '' = preset.kind ?? (preset.dutyKey ? 'inspection' : '')
    return {
      kind, doneOn: today, place: preset.place ?? '', dutyKey: preset.dutyKey ?? '', dutyEquipmentIds: [...(preset.dutyEquipmentIds ?? [])],
      contractor: preset.contractor ?? '', byCommunity: false, description: '', note: '', damageId: preset.damageId ?? '', damageDone: preset.damageDone === true && preset.damageId !== undefined, costItemIds: [],
    }
  }
  const firstKind = work.dutyEquipmentIds.length > 0 ? equipment.find((e) => work.dutyEquipmentIds.includes(e.id))?.kind : undefined
  return {
    kind: work.kind,
    doneOn: work.doneOn,
    place: work.dutyEquipmentIds.length > 0 ? `kind:${firstKind ?? 'unknown'}` : placeOfWork(work),
    dutyKey: work.dutyKey ?? '',
    dutyEquipmentIds: [...work.dutyEquipmentIds],
    contractor: work.contractor ?? '',
    byCommunity: work.byCommunity,
    description: work.description ?? '',
    note: work.note ?? '',
    damageId: work.damageId ?? '',
    damageDone: false,
    costItemIds: [...work.costItemIds],
  }
}
export const placeOfWork = (w: Pick<WorkEntry, 'unitId' | 'equipmentId'>): string =>
  w.equipmentId ? `equipment:${w.equipmentId}` : w.unitId ? `unit:${w.unitId}` : ''

// Arten mit mindestens zwei eingebauten Geräten und Pflichten, in der Reihenfolge des Katalogs (Sammelerledigung).
function groupKinds(equipment: readonly Pick<Equipment, 'kind' | 'removedOn'>[]): string[] {
  const count = new Map<string, number>()
  for (const e of equipment) if (!e.removedOn) count.set(e.kind, (count.get(e.kind) ?? 0) + 1)
  return [...count].filter(([k, n]) => n >= 2 && kindSpec(k).duties.length > 0).map(([k]) => k)
}
const isActive = (e: Pick<Equipment, 'removedOn'>) => !e.removedOn

// „Erledigt eintragen“ an einer Prüfung oder einer zusammengefassten Zeile (Praxisrunde A): ein Gerät ergibt die Arbeit
// an diesem Gerät, mehrere die Arbeit an „Alle …“ mit genau diesen Geräten. Wartung, wenn die Pflicht so heißt, sonst Prüfung.
export function workPresetForDuties(items: readonly { equipmentId: string | null; dutyKey: string; title: string; kindLabel?: string }[], equipment: readonly Pick<Equipment, 'id' | 'kind'>[]): WorkPreset {
  const ids = items.map((i) => i.equipmentId).filter((id): id is string => id !== null)
  const first = items[0]
  const kind: WorkKind = first && /Wartung/.test(first.title) ? 'maintenance' : 'inspection'
  const dutyKey = first?.dutyKey ?? ''
  if (ids.length <= 1) return { place: ids[0] ? `equipment:${ids[0]}` : '', dutyKey, kind, done: true }
  // Die Art aus der Ausstattung, sonst aus der Zeile: Ein Sprung aus dem Cockpit kann vor dem Laden der Ausstattung kommen.
  const eqKind = equipment.find((e) => e.id === ids[0])?.kind ?? EQUIPMENT_KINDS.find((k) => k.label === first?.kindLabel)?.kind ?? 'unknown'
  return { place: `kind:${eqKind}`, dutyKey, kind, dutyEquipmentIds: ids, done: true }
}

// Ganzes Haus, alle Geräte einer Art, die Wohnungen, die eingebauten Geräte; ein ausgebautes nur, wenn die Arbeit es nennt.
export function workPlaceOptions(units: readonly Pick<Unit, 'id' | 'name'>[], equipment: readonly Pick<Equipment, 'id' | 'label' | 'unitId' | 'removedOn' | 'kind'>[], current: string, propertyKind?: PropertyKind | null): Option[] {
  const kinds = groupKinds(equipment)
  if (current.startsWith('kind:') && !kinds.includes(current.slice('kind:'.length))) kinds.push(current.slice('kind:'.length))
  const options: Option[] = [
    { value: '', label: houseLabel(propertyKind) },
    ...kinds.map((k) => ({ value: `kind:${k}`, label: `Alle ${kindSpec(k).plural} (${equipment.filter((e) => e.kind === k && isActive(e)).length})` })),
    ...units.map((u) => ({ value: `unit:${u.id}`, label: unitText(u.name) })),
    ...equipment.filter((e) => !e.removedOn || current === `equipment:${e.id}`).map((e) => {
      const unit = e.unitId ? units.find((u) => u.id === e.unitId)?.name : null
      return { value: `equipment:${e.id}`, label: unit ? `${e.label} (${unit})` : e.label }
    }),
  ]
  if (current !== '' && !options.some((o) => o.value === current)) options.push({ value: current, label: 'Nicht mehr vorhanden' })
  return options
}

// Art und Ort wechseln: Kann die Arbeit danach keine Pflicht mehr erledigen, fällt sie auch im Formular weg, damit die
// Auswahl nicht zeigt, was `workBody` nicht schickt.
export const withKind = (form: WorkForm, kind: WorkKind | ''): WorkForm =>
  ({ ...form, kind, dutyKey: kind !== '' && mayFulfilDuty(kind) ? form.dutyKey : '' })
export const withPlace = (form: WorkForm, place: string): WorkForm => ({ ...form, place, dutyKey: '', dutyEquipmentIds: [] })
// Eine Pflicht an „Alle …“ gewählt: vorbelegt mit jedem eingebauten Gerät der Art.
export function withDuty(form: WorkForm, dutyKey: string, equipment: readonly Pick<Equipment, 'id' | 'kind' | 'removedOn'>[]): WorkForm {
  const kind = form.place.startsWith('kind:') ? form.place.slice('kind:'.length) : null
  if (!kind) return { ...form, dutyKey }
  return { ...form, dutyKey, dutyEquipmentIds: dutyKey === '' ? [] : equipment.filter((e) => e.kind === kind && isActive(e)).map((e) => e.id) }
}

// Entwurf 6.4: Eine Erneuerung an einem Gerät ersetzt es meist. Die Arbeit hält nur fest, dass etwas geschah; das neue
// Gerät (Einbau, Anzahl, Hersteller) entsteht über „Erneuern“ in der Ausstattung, sonst zählt das alte weiter.
export const RENEWAL_HINT = 'Wurde das Gerät dabei ersetzt, nutzen Sie zusätzlich „Erneuern“ in seiner Zeile unter Ausstattung. Erst dann endet das alte Gerät, und das neue zählt mit Einbautag und Anzahl.'
// „Gerät erneuern“ (#893, E6): bei einer Erneuerung an einem Gerät, das noch eingebaut und nicht ersetzt ist.
export function renewableEquipment<T extends Pick<Equipment, 'id' | 'removedOn' | 'replacesId'>>(form: Pick<WorkForm, 'kind' | 'place'>, equipment: readonly T[], today: string): T | null {
  if (form.kind !== 'renewal' || !form.place.startsWith('equipment:')) return null
  const id = form.place.slice('equipment:'.length)
  const eq = equipment.find((e) => e.id === id)
  if (!eq || isRemoved(eq, today) || eq.removedOn || equipment.some((e) => e.replacesId === id)) return null
  return eq
}
export const renewalHint = (form: Pick<WorkForm, 'kind' | 'place'>): string | null =>
  form.kind === 'renewal' && form.place.startsWith('equipment:') ? RENEWAL_HINT : null

// Kurze Beschriftung einer Pflicht in der Auswahl „Erledigt die Prüfung“: Das Gerät steht schon unter „Wo“, und das
// Feld ist im Seitenfenster rund 266 px breit (Browserlauf). Lange Titel des Katalogs ohne das Gerät, höchstens 30 Zeichen.
const DUTY_SHORT: Partial<Record<DutyKey, string>> = {
  'smokeAlarm.inspection': 'Inspektion und Wartung',
  'smokeAlarm.onSite': 'Prüfung vor Ort',
  'smokeAlarm.law': 'Pflicht nach Landesbauordnung',
  'heating.firstMeasurement': 'Erstmessung',
  'heating.check': 'Prüfung und Optimierung',
  'heating.optimization': 'Optimierung nach der Prüfung',
  'heatPump.optimization': 'Optimierung nach der Prüfung',
  'hotWater.maintenance': 'Wartung',
  'drinkingWater.records': 'Niederschrift aufbewahren',
  'playground.inspection': 'Hauptinspektion',
  'gasPipe.usability': 'Gebrauchsfähigkeitsprüfung',
}
export const dutyChoiceLabel = (key: string): string =>
  DUTY_SHORT[key as DutyKey] ?? DUTY_SPECS[key as DutyKey]?.title ?? 'Nicht mehr vorhanden'

// Die Prüfpflichten, die diese Arbeit erledigen kann: nur bei Prüfung oder Wartung an einem Gerät, nur dessen Pflichten.
export function workDutyOptions(equipment: readonly Pick<Equipment, 'id' | 'kind'>[], form: Pick<WorkForm, 'place' | 'kind' | 'dutyKey'>): Option[] | null {
  const eqId = form.place.startsWith('equipment:') ? form.place.slice('equipment:'.length) : null
  const eq = eqId ? equipment.find((e) => e.id === eqId) : undefined
  const kind = form.place.startsWith('kind:') ? form.place.slice('kind:'.length) : eq?.kind
  const offered = kind && form.kind !== '' && mayFulfilDuty(form.kind) ? kindSpec(kind).duties : []
  if (offered.length === 0 && form.dutyKey === '') return null
  const options: Option[] = [{ value: '', label: 'Keine' }, ...offered.map((d) => ({ value: d, label: dutyChoiceLabel(d) }))]
  if (form.dutyKey !== '' && !options.some((o) => o.value === form.dutyKey)) {
    options.push({ value: form.dutyKey, label: dutyChoiceLabel(form.dutyKey) })
  }
  return options
}

// „Erledigt die Prüfung für“: jedes eingebaute Gerät der Art und jedes gewählte, mit Wohnung; null ohne Art und Pflicht.
export type DutyTarget = { id: string; label: string; checked: boolean }
export function workDutyTargets(units: readonly Pick<Unit, 'id' | 'name'>[], equipment: readonly Pick<Equipment, 'id' | 'label' | 'unitId' | 'removedOn' | 'kind'>[], form: Pick<WorkForm, 'place' | 'kind' | 'dutyKey' | 'dutyEquipmentIds'>): DutyTarget[] | null {
  if (!form.place.startsWith('kind:') || form.dutyKey === '' || form.kind === '' || !mayFulfilDuty(form.kind)) return null
  const kind = form.place.slice('kind:'.length)
  const unitName = new Map(units.map((u) => [u.id, u.name]))
  return equipment
    .filter((e) => (e.kind === kind && isActive(e)) || form.dutyEquipmentIds.includes(e.id))
    .map((e) => {
      const unit = e.unitId ? unitName.get(e.unitId) : null
      return { id: e.id, label: unit ? `${e.label} (${unit})` : e.label, checked: form.dutyEquipmentIds.includes(e.id) }
    })
}

// Kostenpositionen zum Verknüpfen: des Objekts, im Jahr der Arbeit, im Jahr davor und danach (Rechnung oft später),
// dazu jede schon verknüpfte. Neueste zuerst.
// Bei Reparatur, Erneuerung und Einbau stehen nicht umlagefähige Positionen vorn (Praxisrunde B: sonst stand bei einem
// Wasserschaden die Wartung der Rauchwarnmelder als erste Wahl da); eine Reparatur ist nie umlagefähig.
export const REPAIR_WORK_KINDS: readonly WorkKind[] = ['repair', 'renewal', 'installation']
export type CostChoice = { id: string; label: string; linked: boolean }
export function workCostChoices(items: readonly Pick<CostItem, 'id' | 'period' | 'category' | 'description' | 'amountCents' | 'vendor'>[], doneOn: string, linked: readonly string[], kind: WorkKind | '' = ''): CostChoice[] {
  const year = Number(doneOn.slice(0, 4))
  const near = (period: string) => !isFullDay(doneOn) || !Number.isInteger(year) || Math.abs(Number(period.slice(0, 4)) - year) <= 1
  const repair = kind !== '' && REPAIR_WORK_KINDS.includes(kind)
  const rank = (category: string) => (repair && !isNotAllocable(category) ? 1 : 0)
  return items
    .filter((c) => linked.includes(c.id) || near(c.period))
    .slice()
    .sort((a, b) => rank(a.category) - rank(b.category) || (a.period === b.period ? a.description.localeCompare(b.description, 'de') : a.period < b.period ? 1 : -1))
    .map((c) => ({
      id: c.id,
      label: `${c.description || c.category} (${c.category}, ${fmtEuro(c.amountCents)}${c.vendor ? `, ${c.vendor}` : ''}, ${c.period.slice(0, 4)})`,
      linked: linked.includes(c.id),
    }))
}

// Der Satz, wenn nichts zum Verknüpfen da ist. Ohne Tag nennt er kein Jahr (vorher: „um das Jahr der Arbeit“ ohne Jahr).
export function workCostEmptyText(doneOn: string): string {
  const next = 'Erfassen Sie die Rechnung mit „Kostenposition anlegen“.'
  if (!isFullDay(doneOn)) return `Noch keine Kostenposition in diesem Objekt. ${next}`
  const year = Number(doneOn.slice(0, 4))
  return `Keine Kostenposition in diesem Objekt aus ${year - 1} bis ${year + 1}. ${next}`
}

const textOf = (value: string, max: number, field: WorkField, what: string, problems: Problem<WorkField>[]): string | null => {
  const t = value.trim()
  if (t.length > max) problems.push({ field, short: 'Zu lang', text: `Arbeit: ${what} ist zu lang (höchstens ${max.toLocaleString('de-DE')} Zeichen).` })
  return t === '' ? null : t
}

// `damages`: Schäden und Meldungen des Objekts, für „damit erledigt“ (der Tag der Arbeit nicht vor dem Tag der Meldung).
export function workBody(form: WorkForm, today: string, damages: readonly Pick<Damage, 'id' | 'noticedOn' | 'status' | 'kind'>[] = []): Checked<WorkBody, WorkField> {
  const problems: Problem<WorkField>[] = []
  const finishes = form.damageDone && form.damageId !== '' ? damages.find((d) => d.id === form.damageId) ?? null : null
  const finishing = finishes !== null && !isDamageClosed(finishes.status)
  if (finishing && isFullDay(form.doneOn) && form.doneOn < finishes.noticedOn) {
    problems.push({ field: 'doneOn', short: finishes.kind === 'request' ? 'Vor der Meldung' : 'Vor dem Schaden', text: `Arbeit: Der Tag liegt vor dem Tag ${finishes.kind === 'request' ? 'der Meldung' : 'des Schadens'} und kann ${finishes.kind === 'request' ? 'sie' : 'ihn'} deshalb nicht erledigen.` })
  }
  if (!isWorkKind(form.kind)) problems.push({ field: 'kind', short: 'Art fehlt', text: 'Arbeit: Wählen Sie die Art der Arbeit.' })
  if (!isFullDay(form.doneOn)) problems.push({ field: 'doneOn', short: 'Tag fehlt', text: 'Arbeit: Wählen Sie den Tag im Kalender.' })
  else if (form.doneOn > today) problems.push({ field: 'doneOn', short: 'In der Zukunft', text: 'Arbeit: Eingetragen werden erledigte Arbeiten. Für einen künftigen Termin legen Sie im Reiter „Anstehend“ einen eigenen Termin an.' })
  const contractor = textOf(form.contractor, WORK_CONTRACTOR_MAX, 'contractor', 'Der Ausführende', problems)
  const description = textOf(form.description, WORK_DESCRIPTION_MAX, 'description', 'Die Beschreibung', problems)
  const note = textOf(form.note, WORK_NOTE_MAX, 'note', 'Die Notiz', problems)
  if (problems.length > 0 || !isWorkKind(form.kind)) return { problems }
  const [where, id] = form.place.split(':')
  const equipmentId = where === 'equipment' && id ? id : null
  const many = where === 'kind' && mayFulfilDuty(form.kind) && form.dutyKey !== ''
  if (many && form.dutyEquipmentIds.length === 0) {
    return { problems: [{ field: 'dutyEquipmentIds', short: 'Kein Gerät', text: 'Arbeit: Wählen Sie mindestens ein Gerät, für das die Prüfung erledigt ist.' }] }
  }
  return {
    body: {
      kind: form.kind,
      doneOn: form.doneOn,
      unitId: where === 'unit' && id ? id : null,
      equipmentId,
      dutyKey: (equipmentId || many) && mayFulfilDuty(form.kind) && form.dutyKey !== '' ? form.dutyKey : null,
      dutyEquipmentIds: many ? [...form.dutyEquipmentIds] : [],
      contractor,
      byCommunity: form.byCommunity,
      description,
      note,
      damageId: form.damageId === '' ? null : form.damageId,
      costItemIds: [...form.costItemIds],
      ...(form.damageDone && form.damageId !== '' ? { damageDone: true as const } : {}),
    },
  }
}

export const WORK_STALE_FIELDS = {
  kind: 'Art', doneOn: 'Am', unitId: 'Wo', equipmentId: 'Wo', dutyKey: 'Erledigt die Prüfung', contractor: 'Ausgeführt von',
  byCommunity: 'Durch die Gemeinschaft', description: 'Was wurde gemacht', note: 'Notiz', damageId: 'Zur Meldung oder zum Schaden', costItemIds: 'Kosten',
  dutyEquipmentIds: 'Erledigt die Prüfung für',
} as const

// ---------- Liste ----------

export type WorkRow = { work: WorkEntry; date: string; kind: string; where: string; what: string; costCents: number; costCount: number }
// Wer eine Arbeit ausgeführt hat: der eingetragene Name, sonst die Rechnungssteller der verknüpften Positionen (so sagt es das
// Fenster), jeder einmal.
export function workContractors(w: Pick<WorkEntry, 'contractor' | 'costItemIds'>, costs: readonly { id: string; vendor?: string | null }[]): string[] {
  if (w.contractor?.trim()) return [w.contractor.trim()]
  const linked = new Map(costs.map((c) => [c.id, c.vendor?.trim() ?? '']))
  return [...new Set(w.costItemIds.map((id) => linked.get(id) ?? '').filter((v) => v !== ''))]
}
export function workRows(
  works: readonly WorkEntry[],
  units: readonly Pick<Unit, 'id' | 'name'>[],
  equipment: readonly Pick<Equipment, 'id' | 'label'>[],
  costs: readonly (Pick<CostItem, 'id' | 'amountCents'> & { vendor?: string | null })[],
): WorkRow[] {
  const unitName = new Map(units.map((u) => [u.id, u.name]))
  const eqLabel = new Map(equipment.map((e) => [e.id, e.label]))
  const amount = new Map(costs.map((c) => [c.id, c.amountCents]))
  // Die jüngste zuerst; am selben Tag nach Kennung, damit die Reihenfolge fest ist.
  return works
    .slice()
    .sort((a, b) => (a.doneOn === b.doneOn ? (a.id < b.id ? -1 : 1) : a.doneOn < b.doneOn ? 1 : -1))
    .map((w) => {
      const unit = w.unitId ? unitText(unitName.get(w.unitId) ?? 'gelöscht') : 'Ganzes Haus'
      const first = w.dutyEquipmentIds[0]
      const where = w.equipmentId ? `${eqLabel.get(w.equipmentId) ?? 'Gerät'}${w.unitId ? `, ${unit}` : ''}`
        : first ? `${eqLabel.get(first) ?? 'Gerät'}, ${w.dutyEquipmentIds.length} Geräte` : unit
      const duty = w.dutyKey ? DUTY_SPECS[w.dutyKey as DutyKey]?.title : undefined
      const who = workContractors(w, costs).join(', ')
      const what = [w.description, duty ? `erledigt: ${duty}` : null, who ? `von ${who}` : null, w.byCommunity ? 'durch die Gemeinschaft' : null].filter(Boolean).join(' · ')
      return {
        work: w,
        date: fmtDate(w.doneOn),
        kind: workKindLabel(w.kind),
        where,
        what,
        costCents: w.costItemIds.reduce((sum, id) => sum + (amount.get(id) ?? 0), 0),
        costCount: w.costItemIds.length,
      }
    })
}

export const workDeleteQuestion = (w: Pick<WorkEntry, 'costItemIds' | 'dutyKey'>): string =>
  [
    'Die Arbeit verschwindet aus der Liste. Dokumente bleiben am Gerät bzw. an der Wohnung.',
    w.costItemIds.length > 0 ? 'Die verknüpften Kostenpositionen bleiben, wie sie sind.' : null,
    w.dutyKey ? 'Als letzte Prüfung gilt wieder die vorige Angabe.' : null,
    'Über den Verlauf lässt sie sich zurückholen.',
  ].filter(Boolean).join(' ')

// ---------- Kosten je Wohnung ----------

// Zwei gestapelte Reihen je Zeile: Betriebskosten und Erhaltung. Dieselben Zahlen wie die Tabelle.
export function costsChartOf(report: CostsByUnit): { categories: string[]; series: ChartSeries[] } {
  return {
    categories: report.rows.map((r) => r.name),
    series: [
      { key: 'running', label: 'Betriebskosten', values: report.rows.map((r) => r.runningCents) },
      { key: 'maintenance', label: 'Erhaltung und Reparatur', values: report.rows.map((r) => r.maintenanceCents) },
    ],
  }
}
