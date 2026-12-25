// Die Ausstattung (#801, Entwurf 2026-12-04-wartung-design.md, 10.2) ohne DOM, damit sie prüfbar bleibt
// (equipmentForm.test.ts). Seite (pages/Wartung.tsx) und Seitenfenster (components/EquipmentDrawer.tsx,
// SmokeAlarmsDrawer.tsx, RenewEquipmentDrawer.tsx) rendern nur. Arten, Fragen, Grenzen und Beschriftungen stehen in
// shared/equipment.ts und shared/maintenance/catalog.ts; der Server prüft alles noch einmal.
import {
  CONDITION_LABELS, ENERGY_BASIS_LABELS, ENERGY_CLASSES, EQUIPMENT_LABEL_MAX, EQUIPMENT_NOTE_MAX, EQUIPMENT_QUANTITY_MAX, EQUIPMENT_QUESTIONS, EQUIPMENT_TEXT_MAX,
  FUEL_LABELS, OWNERSHIP_LABELS, RESPONSIBLE_LABELS, SMOKE_ALARM_MODE_LABELS, UNIT_COUNT_ANSWERS, effectiveResponsible, endOf, isFullDay, isPartialDate, isRemoved, startOf,
} from '../../shared/equipment.ts'
import { EQUIPMENT_KINDS, kindSpec, type DutyKey } from '../../shared/maintenance/catalog.ts'
import { dutiesOf } from '../../shared/maintenance/duties.ts'
import { certificatesFor } from '../../shared/rentEquipment.ts'
import { dutyDoneByWork } from '../../shared/works.ts'
import type {
  Equipment, EquipmentAnswers, EquipmentCondition, EquipmentKind, EquipmentOwnership, EquipmentResponsible, PropertyKind,
  RentFeature, Tenancy, Unit,
} from '../../shared/types.ts'
import type { Checked, Problem } from './formProblems'
import { everInhabited } from '../../shared/personStages.ts'

export type Option<T extends string> = { value: T; label: string }

// ---------- Auswahlfelder ----------

// Die Arten für einen Ort, häufigste zuerst (Reihenfolge des Katalogs). Die gespeicherte Art steht immer darin, auch
// wenn sie an diesen Ort nicht passt (client/CLAUDE.md: Der angezeigte Wert eines Auswahlfelds ist der gespeicherte).
export function equipmentKindOptions(place: 'unit' | 'property', current?: EquipmentKind): readonly Option<EquipmentKind>[] {
  const fits = EQUIPMENT_KINDS.filter((k) => k.place === 'both' || k.place === place || k.kind === current)
  return fits.map((k) => ({ value: k.kind, label: k.label }))
}

const optionsOf = <T extends string>(labels: Readonly<Record<T, string>>): Option<T>[] =>
  (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }))

// Leer heißt „nicht angegeben“; der Server speichert dann nichts.
export const OWNERSHIP_OPTIONS: readonly Option<EquipmentOwnership | ''>[] = [{ value: '', label: 'Nicht angegeben' }, ...optionsOf(OWNERSHIP_LABELS)]
export const CONDITION_OPTIONS: readonly Option<EquipmentCondition | ''>[] = [{ value: '', label: 'Nicht angegeben' }, ...optionsOf(CONDITION_LABELS)]

// Die Zuständigkeit: leer ist die Voreinstellung, deren Ergebnis die Auswahl nennt. Dieselbe Angabe steht nicht noch
// einmal ausdrücklich da (Praxisrunde A: „Vermieter (Vorgabe)“ neben „Vermieter“), außer sie ist so gespeichert.
export function responsibleOptions(form: Pick<EquipmentFormState, 'ownership'> & Partial<Pick<EquipmentFormState, 'responsible'>>, unitId: string | null, propertyKind: PropertyKind | null | undefined): readonly Option<EquipmentResponsible | ''>[] {
  const fallback = effectiveResponsible({ responsible: null, ownership: form.ownership === '' ? null : form.ownership, unitId }, propertyKind)
  const rest = optionsOf(RESPONSIBLE_LABELS).filter((o) => o.value !== fallback || form.responsible === fallback)
  return [{ value: '', label: `${fallback === 'community' ? 'Gemeinschaft' : RESPONSIBLE_LABELS[fallback]} (Vorgabe)` }, ...rest]
}

// Die Antwort auf eine Frage als Auswahl; leer heißt „Weiß ich nicht“ (Entwurf 4.3). Zahlen sind ein Eingabefeld. Geben
// die angelegten Wohnungen die Antwort (`UNIT_COUNT_ANSWERS`), nennt der leere Eintrag sie („Ja, laut 6 Wohnungen“).
export function answerOptions(question: keyof EquipmentAnswers, stock?: { unitCount: number; propertyKind: PropertyKind | null | undefined }): readonly Option<string>[] | null {
  const derive = question === 'buildingUnits6Plus' || question === 'buildingUnits3Plus' ? UNIT_COUNT_ANSWERS[question] : undefined
  const derived = derive && stock && stock.propertyKind !== 'etw' && stock.unitCount > 0
    ? `${derive(stock.unitCount) ? 'Ja' : 'Nein'}, laut ${stock.unitCount} ${stock.unitCount === 1 ? 'Wohnung' : 'Wohnungen'}`
    : null
  const unknown = { value: '', label: derived ?? 'Weiß ich nicht' }
  const spec = EQUIPMENT_QUESTIONS[question]
  if (spec.type === 'yesNo') return [unknown, { value: 'yes', label: 'Ja' }, { value: 'no', label: 'Nein' }]
  if (spec.type === 'fuel') return [unknown, ...optionsOf(FUEL_LABELS)]
  if (spec.type === 'mode') return [unknown, ...optionsOf(SMOKE_ALARM_MODE_LABELS)]
  if (spec.type === 'energyBasis') return [unknown, ...optionsOf(ENERGY_BASIS_LABELS)]
  if (spec.type === 'energyClass') return [unknown, ...ENERGY_CLASSES.map((c) => ({ value: c, label: c }))]
  return null
}

// #1052: Beschriftungen, die von der Art abhängen. Ein Energieausweis ist kein Gerät: „Ausgestellt am“ statt „Eingebaut
// seit“, seine Werte statt Fragen zu Prüfungen, und ohne Anzahl, Hersteller, Modell, Eigentum und Zustand (`device`).
export function equipmentFieldsOf(kind: EquipmentKind): { installedOn: string; questions: string; device: boolean; create: string; removedOn: string } {
  return kind === 'energyCertificate'
    ? { installedOn: 'Ausgestellt am (Jahr genügt)', questions: 'Angaben aus dem Energieausweis', device: false, create: 'Energieausweis anlegen', removedOn: 'Ersetzt oder ungültig ab' }
    : { installedOn: 'Eingebaut seit (Jahr genügt)', questions: 'Angaben, die über Prüfungen entscheiden', device: true, create: 'Gerät anlegen', removedOn: 'Ausgebaut am' }
}

// Der Ort: das ganze Haus oder eine Wohnung des Objekts; der gespeicherte steht immer darin. Bei einer
// Eigentumswohnung ist „das Haus“ das Gemeinschaftseigentum (Praxisrunde A).
export const HOUSE = ''
export const houseLabel = (propertyKind?: PropertyKind | null): string => propertyKind === 'etw' ? 'Gemeinschaftseigentum' : 'Ganzes Haus'
export function placeOptions(units: readonly Unit[], current: string | null, propertyKind?: PropertyKind | null): readonly Option<string>[] {
  const options = [{ value: HOUSE, label: houseLabel(propertyKind) }, ...units.map((u) => ({ value: u.id, label: u.name }))]
  return current === null || options.some((o) => o.value === current) ? options : [...options, { value: current, label: 'Andere Wohnung' }]
}

// Wechselt der Ort, bleibt die Art, wenn sie dort passt, sonst die erste, die passt.
export function kindForPlace(form: EquipmentFormState, place: 'unit' | 'property'): EquipmentFormState {
  const fits = equipmentKindOptions(place)
  return fits.some((o) => o.value === form.kind) ? form : withKind(form, fits[0].value)
}

// ---------- „Eingebaut seit“ ----------

// Eingabe deutsch oder technisch: „2018“, „03.2018“, „15.03.2018“, „2018-03“, „2018-03-15“. Ergibt die gespeicherte
// Form ('JJJJ', 'JJJJ-MM', 'JJJJ-MM-TT') oder null, wenn die Eingabe keine davon ist.
export function parsePartialDate(input: string): string | null {
  const t = input.trim()
  let iso = t
  const de = /^(?:(\d{1,2})\.)?(\d{1,2})\.(\d{4})$/.exec(t)
  if (de) iso = de[1] === undefined ? `${de[3]}-${de[2].padStart(2, '0')}` : `${de[3]}-${de[2].padStart(2, '0')}-${de[1].padStart(2, '0')}`
  return isPartialDate(iso) ? iso : null
}

// Die gespeicherte Form für die Anzeige: „2018“, „03.2018“, „15.03.2018“.
export function partialDateLabel(value: string | null | undefined): string {
  if (!value) return ''
  const [y, m, d] = value.split('-')
  return d ? `${d}.${m}.${y}` : m ? `${m}.${y}` : y
}

// ---------- Formular eines Geräts ----------

export type EquipmentField = 'kind' | 'label' | 'quantity' | 'installedOn' | 'removedOn' | 'manufacturer' | 'model' | 'note' | 'answers' | 'forUnitIds'

export type EquipmentFormState = {
  kind: EquipmentKind
  label: string
  quantity: string
  installedOn: string
  removedOn: string
  manufacturer: string
  model: string
  condition: EquipmentCondition | ''
  ownership: EquipmentOwnership | ''
  tenantTenancyId: string
  tenantReimbursed: '' | 'yes' | 'no'
  responsible: EquipmentResponsible | ''
  heatingPlantId: string
  note: string
  // Je Frage die Eingabe als Text; leer heißt „Weiß ich nicht“.
  answers: Partial<Record<keyof EquipmentAnswers, string>>
  // Nur am Energieausweis (#1074): gilt er nur für einzelne Wohnungen, und für welche
  onlyUnits: boolean
  forUnitIds: string[]
  // Nur beim Anlegen (Praxisrunde A): je Pflicht der Tag der letzten Prüfung (JJJJ-MM-TT), leer heißt „weiß ich nicht“.
  lastDone: Partial<Record<DutyKey, string>>
}

export function emptyEquipmentForm(place: 'unit' | 'property', kind?: EquipmentKind): EquipmentFormState {
  return {
    kind: kind ?? equipmentKindOptions(place)[0].value, label: '', quantity: '1', installedOn: '', removedOn: '', manufacturer: '', model: '',
    condition: '', ownership: '', tenantTenancyId: '', tenantReimbursed: '', responsible: '', heatingPlantId: '', note: '', answers: {}, onlyUnits: false, forUnitIds: [], lastDone: {},
  }
}

// Beim Anlegen je wiederkehrender Pflicht die Frage nach der letzten Prüfung (Praxisrunde A, Durchsicht M1): Ein Tag für
// alle setzte mit der Wartung auch Abgasmessung und Kehren, mit der Zwischenprüfung die Hauptprüfung des Aufzugs. Gefragt
// wird, was `dutiesOf` mit den bisherigen Angaben als wiederkehrend rechnet; nicht Informationen, einmalige Pflichten,
// nicht Zutreffendes und kein Austausch (den setzt „Erneuern“). Hat die Art genau eine, bleibt es bei der allgemeinen
// Frage. Der Server trägt nur ein, was genannt ist (recordLastDone in server/src/db/dutySettings.ts).
export type LastDoneQuestion = { dutyKey: DutyKey; label: string }
export type EquipmentStock = { unitCount: number; propertyKind: PropertyKind | null | undefined }
const NO_STOCK: EquipmentStock = { unitCount: 0, propertyKind: null }
export function lastDoneDuties(form: EquipmentFormState, stock: EquipmentStock = NO_STOCK): readonly LastDoneQuestion[] {
  const eq: Equipment = {
    id: '', propertyId: '', unitId: null, kind: form.kind, label: '', quantity: 1,
    installedOn: form.installedOn.trim() === '' ? null : parsePartialDate(form.installedOn), answers: answersOfForm(form).answers as EquipmentAnswers,
  }
  const ctx = { property: { kind: stock.propertyKind ?? 'mfh', state: null }, unitCount: stock.unitCount > 0 ? stock.unitCount : null, done: {}, settings: {} }
  const keys = dutiesOf(eq, ctx)
    .filter((d) => d.rank !== 'info' && d.applies !== 'no' && (d.intervalMonths !== null || d.calendarYears) && dutyDoneByWork(d.dutyKey))
    .map((d) => ({ dutyKey: d.dutyKey as DutyKey, title: d.title }))
  return keys.length === 1
    ? [{ dutyKey: keys[0].dutyKey, label: 'Wann zuletzt geprüft bzw. gewartet?' }]
    : keys.map((k) => ({ dutyKey: k.dutyKey, label: `Zuletzt: ${k.title}` }))
}

// Die Antworten des Formulars als Werte; Unlesbares meldet `equipmentFormBody`, hier fällt es weg.
function answersOfForm(form: EquipmentFormState): { answers: Record<string, boolean | number | string>; problems: Problem<EquipmentField>[] } {
  const spec = kindSpec(form.kind)
  const answers: Record<string, boolean | number | string> = {}
  const problems: Problem<EquipmentField>[] = []
  for (const q of spec.questions) {
    const raw = (form.answers[q] ?? '').trim()
    if (raw === '') continue
    const type = EQUIPMENT_QUESTIONS[q].type
    if (type === 'yesNo') answers[q] = raw === 'yes'
    else if (type === 'count') {
      const n = Number(raw.replace(/\./g, ''))
      const max = EQUIPMENT_QUESTIONS[q].max ?? Number.MAX_SAFE_INTEGER
      if (!Number.isInteger(n) || n < 1 || n > max) problems.push({ field: 'answers', short: 'Zahl ungültig', text: `${spec.label}: Die Antwort auf „${EQUIPMENT_QUESTIONS[q].text}“ ist eine ganze Zahl ab 1.` })
      else answers[q] = n
    } else answers[q] = raw
  }
  return { answers, problems }
}

const answerText = (v: unknown): string => (v === true ? 'yes' : v === false ? 'no' : v === null || v === undefined ? '' : String(v))

export function formFromEquipment(eq: Equipment): EquipmentFormState {
  const answers: EquipmentFormState['answers'] = {}
  for (const [k, v] of Object.entries(eq.answers ?? {})) answers[k as keyof EquipmentAnswers] = answerText(v)
  return {
    kind: eq.kind, label: eq.label === kindSpec(eq.kind).label ? '' : eq.label, quantity: String(eq.quantity),
    installedOn: partialDateLabel(eq.installedOn), removedOn: partialDateLabel(eq.removedOn),
    manufacturer: eq.manufacturer ?? '', model: eq.model ?? '', condition: eq.condition ?? '', ownership: eq.ownership ?? '',
    tenantTenancyId: eq.tenantTenancyId ?? '', tenantReimbursed: eq.tenantReimbursed === true ? 'yes' : eq.tenantReimbursed === false ? 'no' : '',
    responsible: eq.responsible ?? '', heatingPlantId: eq.heatingPlantId ?? '', note: eq.note ?? '', answers, onlyUnits: Array.isArray(eq.forUnitIds), forUnitIds: eq.forUnitIds ?? [], lastDone: {},
  }
}

// Eine andere Art behält nur die Antworten, die sie auch fragt; eine Heizanlage nur, wenn sie dort gilt.
export function withKind(form: EquipmentFormState, kind: EquipmentKind): EquipmentFormState {
  const asked = kindSpec(kind).questions
  const answers: EquipmentFormState['answers'] = {}
  for (const q of asked) if (form.answers[q] !== undefined) answers[q] = form.answers[q]
  return { ...form, kind, answers, heatingPlantId: takesHeatingPlant(kind) ? form.heatingPlantId : '' }
}

export const takesHeatingPlant = (kind: EquipmentKind): boolean => kind === 'heating' || kind === 'gasHeater' || kind === 'heatPump'

export type EquipmentBody = {
  kind: EquipmentKind
  label: string
  quantity: number
  installedOn: string | null
  removedOn: string | null
  manufacturer: string | null
  model: string | null
  condition: EquipmentCondition | null
  ownership: EquipmentOwnership | null
  tenantTenancyId: string | null
  tenantReimbursed: boolean | null
  responsible: EquipmentResponsible | null
  heatingPlantId: string | null
  note: string | null
  answers: EquipmentAnswers
  // Nur bei einem Energieausweis genannt; null gilt für das ganze Objekt
  forUnitIds?: string[] | null
  // Nur beim Anlegen gelesen; `PUT` übergeht es.
  // Je Pflicht der Tag der letzten Prüfung; fehlt sie, ist er unbekannt.
  lastDone: Partial<Record<DutyKey, string>>
}

const textOrNull = (s: string): string | null => (s.trim() === '' ? null : s.trim())

// Der Rumpf für `POST`/`PUT /api/equipment`, ganz (auch Geleertes als null). Was nur bei „vom Mieter eingebaut“ gilt,
// fällt sonst weg, wie beim Server.
export function equipmentFormBody(form: EquipmentFormState, stock: EquipmentStock = NO_STOCK): Checked<EquipmentBody, EquipmentField> {
  const problems: Problem<EquipmentField>[] = []
  const spec = kindSpec(form.kind)
  const quantity = Number(form.quantity.trim())
  if (form.quantity.trim() === '') problems.push({ field: 'quantity', short: 'Anzahl fehlt', text: `${spec.label}: Geben Sie die Anzahl ein.` })
  else if (!Number.isInteger(quantity) || quantity < 1 || quantity > EQUIPMENT_QUANTITY_MAX) {
    problems.push({ field: 'quantity', short: 'Anzahl ungültig', text: `${spec.label}: Die Anzahl ist eine ganze Zahl von 1 bis ${EQUIPMENT_QUANTITY_MAX}.` })
  }
  const installedOn = form.installedOn.trim() === '' ? null : parsePartialDate(form.installedOn)
  if (form.installedOn.trim() !== '' && installedOn === null) {
    problems.push({ field: 'installedOn', short: 'Datum ungültig', text: `${spec.label}: Für „Eingebaut seit“ ist ein Jahr (2018), ein Monat (03.2018) oder ein Tag (15.03.2018) nötig.` })
  }
  const removedOn = form.removedOn.trim() === '' ? null : parsePartialDate(form.removedOn)
  if (form.removedOn.trim() !== '' && removedOn === null) {
    problems.push({ field: 'removedOn', short: 'Datum ungültig', text: `${spec.label}: Für „Ausgebaut am“ ist ein Jahr, ein Monat oder ein Tag nötig.` })
  } else if (installedOn !== null && removedOn !== null && endOf(removedOn) < startOf(installedOn)) {
    problems.push({ field: 'removedOn', short: 'Vor dem Einbau', text: `${spec.label}: „Ausgebaut am“ liegt vor „Eingebaut seit“.` })
  }
  if (form.label.trim().length > EQUIPMENT_LABEL_MAX) problems.push({ field: 'label', short: 'Zu lang', text: `${spec.label}: Die Bezeichnung hat mehr als ${EQUIPMENT_LABEL_MAX} Zeichen.` })
  if (form.manufacturer.trim().length > EQUIPMENT_TEXT_MAX) problems.push({ field: 'manufacturer', short: 'Zu lang', text: `${spec.label}: Der Hersteller hat mehr als ${EQUIPMENT_TEXT_MAX} Zeichen.` })
  if (form.model.trim().length > EQUIPMENT_TEXT_MAX) problems.push({ field: 'model', short: 'Zu lang', text: `${spec.label}: Das Modell hat mehr als ${EQUIPMENT_TEXT_MAX} Zeichen.` })
  if (form.note.trim().length > EQUIPMENT_NOTE_MAX) problems.push({ field: 'note', short: 'Zu lang', text: `${spec.label}: Die Notiz hat mehr als ${EQUIPMENT_NOTE_MAX} Zeichen.` })
  const parsed = answersOfForm(form)
  const answers = parsed.answers
  problems.push(...parsed.problems)
  const certificate = form.kind === 'energyCertificate'
  if (certificate && form.onlyUnits && form.forUnitIds.length === 0) {
    problems.push({ field: 'forUnitIds', short: 'Wohnung fehlt', text: `${spec.label}: Wählen Sie mindestens eine Wohnung oder bei „Gilt für“ „Ganzes Objekt“.` })
  }
  if (problems.length > 0) return { problems }
  const lastDone: Partial<Record<DutyKey, string>> = {}
  for (const q of lastDoneDuties(form, stock)) {
    const day = form.lastDone[q.dutyKey] ?? ''
    if (day !== '') lastDone[q.dutyKey] = day
  }
  const tenant = form.ownership === 'tenant'
  return {
    body: {
      kind: form.kind, label: form.label.trim() === '' ? spec.label : form.label.trim(), quantity, installedOn, removedOn,
      manufacturer: textOrNull(form.manufacturer), model: textOrNull(form.model), condition: form.condition === '' ? null : form.condition,
      ownership: form.ownership === '' ? null : form.ownership,
      tenantTenancyId: tenant && form.tenantTenancyId !== '' ? form.tenantTenancyId : null,
      tenantReimbursed: tenant && form.tenantReimbursed !== '' ? form.tenantReimbursed === 'yes' : null,
      responsible: form.responsible === '' ? null : form.responsible,
      heatingPlantId: takesHeatingPlant(form.kind) && form.heatingPlantId !== '' ? form.heatingPlantId : null,
      note: textOrNull(form.note), answers: answers as EquipmentAnswers,
      ...(certificate ? { forUnitIds: form.onlyUnits ? form.forUnitIds : null } : {}),
      lastDone,
    },
  }
}

// Felder für „Inzwischen geändert“ (staleRecord.ts).
export const EQUIPMENT_STALE_FIELDS: Readonly<Record<string, string>> = {
  kind: 'Art', label: 'Bezeichnung', quantity: 'Anzahl', installedOn: 'Eingebaut seit', removedOn: 'Ausgebaut am', manufacturer: 'Hersteller',
  model: 'Modell', condition: 'Zustand', ownership: 'Eigentum', tenantTenancyId: 'Eingebaut von', tenantReimbursed: 'Erstattet',
  responsible: 'Zuständig', heatingPlantId: 'Heizanlage', note: 'Notiz', answers: 'Antworten', forUnitIds: 'Gilt für',
}

// ---------- Energieausweis je Gebäude (#1074) ----------

// „Gilt für“ steht erst ab zwei Wohnungen da, eine gespeicherte Einschränkung immer. Zimmer haben den Ausweis ihrer Wohnung.
// Stellplatz und Lager brauchen keinen; eine Einheit ohne Fläche und ohne Art ist meist eine Garage und löst die Frage nicht aus.
export const certificateUnits = (units: readonly Unit[], chosen: readonly string[] = []): Unit[] =>
  units.filter((u) => chosen.includes(u.id) || (!u.parentUnitId && u.kind !== 'stellplatz' && u.kind !== 'lager'))
export const asksCertificateUnits = (form: Pick<EquipmentFormState, 'kind' | 'onlyUnits'>, units: readonly Unit[]): boolean =>
  form.kind === 'energyCertificate' && (form.onlyUnits || certificateUnits(units).filter((u) => u.kind || u.areaM2 > 0).length > 1)

// Für welche Wohnungen ein eingeschränkter Ausweis gilt, sonst null.
export function certificateUnitsLabel(eq: Pick<Equipment, 'forUnitIds'>, units: readonly Unit[]): string | null {
  if (!eq.forUnitIds) return null
  const names = units.filter((u) => eq.forUnitIds?.includes(u.id)).map((u) => u.name)
  return names.length === 0 ? 'gilt für keine Wohnung mehr' : `gilt für ${names.join(', ')}`
}

// Wohnungen, für die heute kein Ausweis gilt, wenn alle heutigen Ausweise auf Wohnungen beschränkt sind; sonst leer.
export function unitsWithoutCertificate(all: readonly Equipment[], units: readonly Unit[], today: string): Unit[] {
  const current = all.filter((e) => e.kind === 'energyCertificate' && !isRemoved(e, today) && !(e.installedOn && startOf(e.installedOn) > today))
  if (current.length === 0) return []
  return certificateUnits(units).filter((u) => certificatesFor(current, u.id).length === 0)
}

// Mietverhältnisse der Wohnung für „Eingebaut von“, jüngste zuerst; das gespeicherte steht immer darin.
export function tenantOptions(tenancies: readonly Tenancy[], unitId: string | null, current: string): readonly Option<string>[] {
  const own = tenancies.filter((t) => t.unitId === unitId).sort((a, b) => (a.start < b.start ? 1 : a.start > b.start ? -1 : 0))
  const options = [{ value: '', label: 'Nicht angegeben' }, ...own.map((t) => ({ value: t.id, label: `${t.tenantName} (ab ${partialDateLabel(t.start)})` }))]
  return current === '' || options.some((o) => o.value === current) ? options : [...options, { value: current, label: 'Früheres Mietverhältnis' }]
}

// ---------- Erneuern ----------

export type RenewForm = { installedOn: string; quantity: string; manufacturer: string; model: string; ownership: EquipmentOwnership | '' }
export type RenewField = 'installedOn' | 'quantity'

// Das Eigentum steht auf „gekauft“: Ein neues Gerät baut meist der Vermieter ein (Durchsicht K7, der Satz im Fenster sagt es).
export const renewFormOf = (eq: Equipment, today: string): RenewForm => ({ installedOn: today, quantity: String(eq.quantity), manufacturer: '', model: '', ownership: 'owned' })

// Der Satz über dem Fenster „Erneuern“; beim Energieausweis (#1052, Durchsicht M1) ohne „eingebaut“ und mit dem Hinweis,
// dass seine Werte nicht mitgehen.
export function renewNoteOf(eq: Equipment, units: readonly Unit[] = []): string {
  const only = certificateUnitsLabel(eq, units)
  if (eq.kind === 'energyCertificate') return `Der bisherige Energieausweis${eq.installedOn ? ` (ausgestellt ${partialDateLabel(eq.installedOn)})` : ''} gilt als ersetzt am Tag vor dem neuen und bleibt unter „Ausgebaute zeigen“ im Verlauf. Seine Werte gehen nicht mit: Tragen Sie die des neuen Ausweises danach im Fenster zum Bearbeiten ein.${only ? ` Der neue ${only}, wie der bisherige; die Ausweise der übrigen Wohnungen bleiben, wie sie sind.` : ''}`
  return `Das bisherige Gerät${eq.installedOn ? ` (seit ${partialDateLabel(eq.installedOn)})` : ''} gilt als ausgebaut am Tag vor dem Einbau des neuen und bleibt unter „Ausgebaute zeigen“ im Verlauf.`
}
export const RENEW_OWNERSHIP_NOTE = 'Das Eigentum steht auf „Gekauft (Eigentum des Vermieters)“, denn ein neues Gerät bauen meist Sie ein. Ist es gemietet oder hat der Mieter es eingebaut, wählen Sie das hier.'

export function renewBody(form: RenewForm, eq: Equipment): Checked<{ installedOn: string; quantity: number; manufacturer: string | null; model: string | null; ownership: EquipmentOwnership | null }, RenewField> {
  const problems: Problem<RenewField>[] = []
  if (!isFullDay(form.installedOn)) problems.push({ field: 'installedOn', short: 'Tag fehlt', text: `${eq.label}: Geben Sie den Tag ein, an dem das neue Gerät eingebaut wurde.` })
  else if (eq.installedOn && form.installedOn <= endOf(eq.installedOn)) {
    problems.push({ field: 'installedOn', short: 'Zu früh', text: `${eq.label}: Der Tag muss nach dem Einbau des bisherigen Geräts (${partialDateLabel(eq.installedOn)}) liegen.` })
  }
  const quantity = Number(form.quantity.trim())
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > EQUIPMENT_QUANTITY_MAX) {
    problems.push({ field: 'quantity', short: 'Anzahl ungültig', text: `${eq.label}: Die Anzahl ist eine ganze Zahl von 1 bis ${EQUIPMENT_QUANTITY_MAX}.` })
  }
  if (problems.length > 0) return { problems }
  return { body: { installedOn: form.installedOn, quantity, manufacturer: textOrNull(form.manufacturer), model: textOrNull(form.model), ownership: form.ownership === '' ? null : form.ownership } }
}

// ---------- Rauchwarnmelder für alle Wohnungen ----------

// `lastDoneOn`: die letzte Inspektion; bei den Meldern ohne Ferninspektion die einzige wiederkehrende Pflicht.
export type SmokeAlarmsForm = { counts: Record<string, string>; installedOn: string; ownership: EquipmentOwnership | ''; lastDoneOn: string }
export type SmokeAlarmsField = 'counts' | 'installedOn'

// Die Wohnungen für „Rauchwarnmelder für alle Wohnungen“ (Durchsicht K5): keine Zimmer einer Wohnung (die Melder hängen
// in der Wohnung) und keine Garagen oder Stellplätze. Eine Einheit ohne Fläche gilt als solche, außer jemand wohnt darin
// (Mieter mit Personen, eigene Personen); wie `isGarageLike` der Berechnung. Gewerbe kennt das Modell nicht.
export function smokeAlarmUnits(units: readonly Unit[], tenancies: readonly Tenancy[]): Unit[] {
  const inhabited = (u: Unit): boolean => (u.selfUsed === true && (u.selfPersons ?? 1) > 0)
    || tenancies.some((t) => t.unitId === u.id && everInhabited(t))
  return units.filter((u) => !u.parentUnitId && (u.areaM2 > 0 || inhabited(u)))
}

export const emptySmokeAlarmsForm = (): SmokeAlarmsForm => ({ counts: {}, installedOn: '', ownership: '', lastDoneOn: '' })

export function smokeAlarmsBody(form: SmokeAlarmsForm, units: readonly Unit[]): Checked<{ installedOn: string | null; ownership: EquipmentOwnership | null; lastDone: Partial<Record<DutyKey, string>>; units: { unitId: string; quantity: number }[] }, SmokeAlarmsField> {
  const problems: Problem<SmokeAlarmsField>[] = []
  const rows: { unitId: string; quantity: number }[] = []
  for (const u of units) {
    const raw = (form.counts[u.id] ?? '').trim()
    if (raw === '') continue
    const n = Number(raw)
    if (!Number.isInteger(n) || n < 1 || n > EQUIPMENT_QUANTITY_MAX) problems.push({ field: 'counts', short: 'Anzahl ungültig', text: `Rauchwarnmelder: Die Anzahl für „${u.name}“ ist eine ganze Zahl von 1 bis ${EQUIPMENT_QUANTITY_MAX}, leer heißt keine.` })
    else rows.push({ unitId: u.id, quantity: n })
  }
  if (problems.length === 0 && rows.length === 0) problems.push({ field: 'counts', short: 'Anzahl fehlt', text: 'Rauchwarnmelder: Tragen Sie für mindestens eine Wohnung eine Anzahl ein.' })
  const installedOn = form.installedOn.trim() === '' ? null : parsePartialDate(form.installedOn)
  if (form.installedOn.trim() !== '' && installedOn === null) problems.push({ field: 'installedOn', short: 'Datum ungültig', text: 'Rauchwarnmelder: Für „Eingebaut seit“ ist ein Jahr (2018), ein Monat (03.2018) oder ein Tag nötig.' })
  if (problems.length > 0) return { problems }
  return { body: { installedOn, ownership: form.ownership === '' ? null : form.ownership, lastDone: form.lastDoneOn === '' ? {} : { 'smokeAlarm.inspection': form.lastDoneOn }, units: rows } }
}

// ---------- Die Seite ----------

export type EquipmentRow = { eq: Equipment; history: string | null }
export type EquipmentArea = { key: string; title: string; unitId: string | null; rows: EquipmentRow[] }

// Der Verlauf eines Geräts in Worten („seit 2018, erneuert 03.2028“): die Kette über `replacesId` zurück.
export function historyOf(eq: Equipment, all: readonly Equipment[]): string | null {
  const byId = new Map(all.map((e) => [e.id, e]))
  const chain: Equipment[] = []
  let prev = eq.replacesId ? byId.get(eq.replacesId) : undefined
  while (prev && chain.length < 50) {
    chain.unshift(prev)
    prev = prev.replacesId ? byId.get(prev.replacesId) : undefined
  }
  if (chain.length === 0) return null
  const first = chain[0].installedOn ? `seit ${partialDateLabel(chain[0].installedOn)}` : 'früher vorhanden'
  return [first, ...[...chain.slice(1), eq].map((e) => `erneuert ${partialDateLabel(e.installedOn) || 'ohne Datum'}`)].join(', ')
}

// Je Bereich eine Karte (Entwurf 10.2): „Ganzes Haus“, dann jede Wohnung in der Reihenfolge der Liste. Ausgebaute und
// ersetzte Geräte nur mit `withRemoved`.
export function equipmentAreas(all: readonly Equipment[], units: readonly Unit[], today: string, withRemoved: boolean, propertyKind?: PropertyKind | null): EquipmentArea[] {
  const shown = all.filter((e) => withRemoved || !isRemoved(e, today))
  const rowsOf = (unitId: string | null) => shown.filter((e) => e.unitId === unitId).map((eq) => ({ eq, history: historyOf(eq, all) }))
  return [
    { key: 'house', title: houseLabel(propertyKind), unitId: null, rows: rowsOf(null) },
    ...units.map((u) => ({ key: u.id, title: u.areaM2 ? `${u.name} (${String(u.areaM2).replace('.', ',')} m²)` : u.name, unitId: u.id, rows: rowsOf(u.id) })),
  ]
}

export const removedCount = (all: readonly Equipment[], today: string): number => all.filter((e) => isRemoved(e, today)).length

export const ownershipLabel = (o: EquipmentOwnership | null | undefined): string => (o ? OWNERSHIP_LABELS[o] : '')
export const conditionLabel = (c: EquipmentCondition | null | undefined): string => (c ? CONDITION_LABELS[c] : '')

export const equipmentDeleteQuestion = (eq: Equipment): string =>
  `„${eq.label}“ wird gelöscht, auch aus dem Verlauf des Geräts. Wurde es ausgebaut oder ersetzt, tragen Sie besser „Ausgebaut am“ ein oder wählen „Erneuern“; dann bleibt es nachvollziehbar.`

// ---------- Mieterhöhung (Entwurf 10.6, mit der Rechtsprechung von 2018) ----------

// Was der Mieter dieses Mietverhältnisses (oder ohne Angabe, wer) in die Wohnung eingebaut und nicht erstattet bekommen
// hat, als Merkmal mit `byTenant` (zählt bei der Vergleichsmiete nicht, BGH VIII ZR 52/18, Rn. 16 und 21 bis 23; Register
// `bgb.tenant-fixtures-excluded`). Nur Geräte, die beim Wirksamwerden noch eingebaut sind; ohne die Merkmale, die schon
// in der Liste stehen (nach Bezeichnung).
export function tenantFixtureFeatures(all: readonly Equipment[], unitId: string, tenancyId: string, existing: readonly RentFeature[], day: string): RentFeature[] {
  const have = new Set(existing.map((f) => f.label.trim().toLocaleLowerCase('de')))
  const out: RentFeature[] = []
  for (const e of all) {
    if (e.unitId !== unitId || e.ownership !== 'tenant' || e.tenantReimbursed === true) continue
    if (e.tenantTenancyId && e.tenantTenancyId !== tenancyId) continue
    if (isRemoved(e, day)) continue
    const label = e.label.trim()
    if (have.has(label.toLocaleLowerCase('de'))) continue
    have.add(label.toLocaleLowerCase('de'))
    out.push({ label, kind: 'percent', amount: 0, byTenant: true })
  }
  return out
}

// Die Ausstattung der Wohnung im Fenster „Mieterhöhung“: was am Tag eingebaut ist, mit Eigentum in Worten.
export function unitEquipmentLines(all: readonly Equipment[], unitId: string, day: string): string[] {
  return all.filter((e) => e.unitId === unitId && !isRemoved(e, day)).map((e) => {
    const since = e.installedOn ? `, seit ${partialDateLabel(e.installedOn)}` : ''
    const own = e.ownership === 'tenant' ? (e.tenantReimbursed === true ? ', vom Mieter eingebaut, Kosten erstattet' : ', vom Mieter eingebaut') : ''
    return `${e.label}${e.quantity > 1 ? ` (${e.quantity})` : ''}${since}${own}`
  })
}

// Der Satz zu vom Mieter Eingebautem, nur wenn es nicht erstattetes gibt (BGH, Urteil vom 24.10.2018, VIII ZR 52/18, Rn. 16
// und 21 bis 23; Register `bgb.tenant-fixtures-excluded`).
export const TENANT_FIXTURES_NOTE = 'Was der Mieter auf eigene Kosten eingebaut hat, bleibt bei der Vergleichsmiete außer Betracht, außer Sie haben ihm die Kosten erstattet (BGH, Urteil vom 24.10.2018, VIII ZR 52/18). Tragen Sie es als Merkmal ein, nennt das Schreiben es.'
