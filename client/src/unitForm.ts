// Entscheidungslogik des Wohnungs-Formulars: Nutzungsart ↔ Datenmodell. Die beiden
// Kennzeichen `participates` und `selfUsed` werden immer gemeinsam geschrieben, damit keine
// widersprüchliche Kombination entstehen kann (siehe UnitUsage in types.ts).
import { isDay } from '../../shared/time/day.ts'
import { parseEuro } from './api'
import { lockKeyRows, lockKeysBody, type LockKeyField, type LockKeyRow } from './lockKeysForm'
import { monthProblem, parseMonthText } from './monthText'
import { parseNumberDe } from './numbers'
import type { BillingPeriod, CostItem, HeatingPlant, Meter, MeterType, Property, Tenancy, Unit, UnitDependents, UnitKind, UnitUsage, VacancyRentEntry } from './types'
import { isNotAllocable, usageOf } from './types'
import { calendarYearPeriod } from '../../shared/period.ts'
import { servesUnit } from '../../shared/heatingPeriod.ts'
import type { Problem } from './formProblems'
import { andList } from '../../shared/wording.ts'
import { entranceOf, unitAddress, type EntranceUnit } from '../../shared/landlord.ts'
import { UNIT_KIND_LABELS, UNIT_KINDS } from '../../shared/unitKind.ts'
import { takeFeatures } from './unitFeaturesForm'
import { FLAT_WORD, accusative, atDative, capital, dative, genitive, itDative, its, located, nominative, unitWordOf, type UnitWord } from './unitWord'

export type UnitForm = {
  id?: string
  name: string
  areaM2: string
  usage: UnitUsage
  selfPersons: string
  // Miteigentumsanteile (#94), für eine vermietete Eigentumswohnung
  mea: string
  // Zählertypen ohne Anschluss (#117), etwa Wasser bei einer Garage
  noConnection: MeterType[]
  // Nutzungswechsel (#259): ab Tag ('JJJJ-MM-TT') gilt die Nutzung; `usage` oben gilt bis zum ersten.
  usageChanges: { from: string; usage: UnitUsage }[]
  // Leerstandsmiete (#1199): Kaltmiete ab Monat für die Schätzung im Bericht „Leerstand und Mietausfall“
  vacancyRents: { from: string; amount: string }[]
  rooms: string
  // Art der Einheit (#316, #697): leer heißt nicht gewählt (keine Voreinstellung, auch nicht bei neuen Einheiten);
  // `kindChanges` ist die Staffel ab Tag (Umbau), die Art davor gilt bis zum ersten Wechsel.
  kind: UnitKind | ''
  kindChanges: { from: string; kind: UnitKind }[]
  // Die Wohnung, in der diese Einheit als Zimmer liegt (#573); leer heißt keine.
  parentUnitId: string
  floor: string
  // #964: Anschrift des Eingangs, leer heißt die des Objekts
  address: string
  notes: string
  // Schlüssel (#1198)
  lockKeys: LockKeyRow[]
  // Merkmale (#1156); `featureText`: getippt, aber noch nicht übernommen. Beim Speichern zählt er mit.
  features: string[]
  featureText: string
  // Das Objekt der Wohnung (#180); leer bei einer neuen, die die Route im gewählten Objekt anlegt.
  propertyId: string
}

export const EMPTY_UNIT_FORM: UnitForm = {
  name: '', areaM2: '', usage: 'vermietet', selfPersons: '', mea: '', noConnection: [], usageChanges: [], vacancyRents: [], kind: '', kindChanges: [], rooms: '', parentUnitId: '', floor: '', address: '', notes: '', lockKeys: [], features: [], featureText: '', propertyId: '',
}

const centsText = (cents: number): string => (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const numStr = (n: number | undefined | null) => (n != null ? String(n).replace('.', ',') : '')

export function unitToForm(u: Unit): UnitForm {
  return {
    id: u.id,
    name: u.name,
    areaM2: numStr(u.areaM2),
    usage: usageOf(u),
    selfPersons: numStr(u.selfPersons),
    mea: numStr(u.mea),
    noConnection: u.noConnection ?? [],
    usageChanges: (u.usageChanges ?? []).map((c) => ({ from: c.from, usage: c.usage })),
    vacancyRents: (u.vacancyRents ?? []).map((e) => ({ from: e.from, amount: centsText(e.monthlyCents) })),
    kind: u.kind ?? '',
    kindChanges: (u.kindChanges ?? []).map((c) => ({ from: c.from, kind: c.kind })),
    rooms: numStr(u.rooms),
    parentUnitId: u.parentUnitId ?? '',
    floor: u.floor ?? '',
    address: u.address ?? '',
    notes: u.notes ?? '',
    lockKeys: lockKeyRows(u.lockKeys),
    features: u.features ?? [],
    featureText: '',
    propertyId: u.propertyId,
  }
}

// Die Felder des Wohnungsformulars mit Meldung (#346, Schritt 3).
export type UnitField = 'name' | 'areaM2' | 'features' | 'rooms' | 'selfPersons' | 'mea' | UsageChangeField | KindChangeField | VacancyRentField | LockKeyField
// Monat und Betrag einer Zeile der Leerstandsmiete (#1199)
export type VacancyRentField = `vacancyRent.${number}.${'from' | 'amount'}`
export const vacancyRentField = (row: number, part: 'from' | 'amount'): VacancyRentField => `vacancyRent.${row}.${part}`
// Das Datum einer Zeile der Wechsel der Art (#316).
export type KindChangeField = `kindChange.${number}`
export const kindChangeField = (row: number): KindChangeField => `kindChange.${row}`

// „Was ist diese Einheit?“ (#316, Spezifikation 4): „nicht gewählt“ steht immer in den Optionen, sonst zeigte der Browser
// bei einer Einheit ohne Art den ersten Eintrag und speicherte etwas anderes als das Sichtbare.
export const UNIT_KIND_UNSET = 'nicht gewählt'
export function unitKindOptions(): { value: UnitKind | '', label: string }[] {
  return [{ value: '', label: UNIT_KIND_UNSET }, ...UNIT_KINDS.map((k) => ({ value: k, label: UNIT_KIND_LABELS[k] }))]
}
// Bei Gewerbe heißt die Fläche Nutzfläche, und die Personenzahl entfällt (Spezifikation 4).
export const areaLabelOf = (kind: UnitKind | ''): string => (kind === 'gewerbe' ? 'Nutzfläche (m²)' : 'Wohnfläche (m²)')
export const personsAsked = (kind: UnitKind | ''): boolean => kind !== 'gewerbe'
// Das Datum einer Zeile der Nutzungswechsel (#259).
export type UsageChangeField = `usageChange.${number}`
export const usageChangeField = (row: number): UsageChangeField => `usageChange.${row}`
// Ist die Einheit in irgendeiner Stufe selbstgenutzt? Dann gilt die Personenzahl des eigenen Haushalts.
export const usesSelf = (form: Pick<UnitForm, 'usage' | 'usageChanges'>): boolean =>
  form.usage === 'eigen' || form.usageChanges.some((c) => c.usage === 'eigen')
// Ein bewohntes Zimmer mit 0 m² (#1615): Die Seite fragt vor dem Speichern nach, sperrt aber nicht, damit ein vorhandener Bestand speicherbar
// bleibt. `units`: der gespeicherte Bestand; daraus die übrigen Zimmer der Wohnung, denn wonach Mietfuchs ersatzweise teilt, hängt an ihnen
// (roomAreas.ts). `null`: nichts zu fragen (Zimmer mit Fläche, durchgehend nicht beteiligt, kein Zimmer, oder schon so gespeichert).
type RoomUsage = Pick<UnitForm, 'usage' | 'usageChanges'>
const livedIn = (r: RoomUsage): boolean => r.usage !== 'ausgenommen' || r.usageChanges.some((c) => c.usage !== 'ausgenommen')
const usageKey = (r: RoomUsage): string => JSON.stringify([r.usage, ...r.usageChanges.map((c) => [c.from, c.usage])])
export function roomAreaQuestion(form: UnitForm, units: readonly Unit[]): { title: string; message: string; confirmLabel: string; cancelLabel: string } | null {
  if (form.parentUnitId === '' || !livedIn(form) || parseNumberDe(form.areaM2) !== 0) return null
  const saved = units.find((u) => u.id === form.id)
  if (saved && saved.areaM2 === 0 && (saved.parentUnitId ?? '') === form.parentUnitId && usageKey(unitToForm(saved)) === usageKey(form)) return null
  const others = units.filter((u) => u.parentUnitId === form.parentUnitId && u.id !== form.id && livedIn(unitToForm(u)))
  const effect = others.some((u) => u.areaM2 > 0)
    ? 'Teilt Mietfuchs den Zähler der Wohnung nach Fläche, rechnet es für dieses Zimmer nur geschätzt, mit der durchschnittlichen Fläche der übrigen beteiligten Zimmer. Bei Kosten nach Fläche zählt es mit 0 m², und die übrigen zahlen seinen Teil mit. '
    : others.length > 0
    ? 'Auch von den übrigen beteiligten Zimmern der Wohnung hat keines eine Fläche. Teilt Mietfuchs den Zähler der Wohnung nach Fläche, geht der Verbrauch deshalb zu gleichen Teilen an die beteiligten Zimmer, auch wenn sie verschieden groß sind. '
    : 'Hat die Wohnung mehrere Zimmer, lassen sich Kosten nach Fläche und nach dem Zähler der Wohnung so nicht richtig verteilen. '
  return {
    title: `${form.name.trim()} ohne Fläche speichern?`,
    message: `Das Zimmer hat 0 m². ${effect}Tragen Sie die Zimmerfläche ein. Bei einem Raum, den niemand bewohnt, etwa einem Abstellraum, wählen Sie als Nutzung „nicht beteiligt“.`,
    confirmLabel: 'Mit 0 m² speichern',
    cancelLabel: 'Fläche eintragen',
  }
}
const USAGE_WORDS: Record<UnitUsage, string> = { vermietet: 'vermietet', eigen: 'selbstgenutzt', ausgenommen: 'nicht beteiligt' }
export type UnitBuildResult = { problems: Problem<UnitField>[] } | { body: Record<string, unknown> }

// null statt undefined, damit geleerte Felder über die generische PUT-Route auch
// zurückgesetzt werden.
// `savedPropertyId`: das Objekt der gespeicherten Wohnung. Nur ein anderes geht mit (#180, Durchsicht): Ein Formular mit
// veraltetem Stand schickte sonst das alte Objekt und verschöbe eine inzwischen verschobene Wohnung still zurück.
export function buildUnitBody(form: UnitForm, savedPropertyId?: string): UnitBuildResult {
  // 0 m² ist erlaubt (#135): Eine Garage, ein Stellplatz oder ein Lager zählt beim
  // Flächenschlüssel dann nicht mit. Ein leeres Feld ist keine Angabe und bleibt ein Fehler.
  // Alle Angaben auf einmal, je mit Feld (#346, Schritt 3); vorher ein Sammelsatz für Name und Fläche.
  const problems: Problem<UnitField>[] = []
  // #881: Wort und Namensbeispiel nach der gewählten Art (Durchsicht K4), die Fläche wie das Feld (S4, `areaLabelOf`).
  const example = form.kind === 'stellplatz' ? 'Stellplatz 3' : form.kind === 'lager' ? 'Keller 2' : 'OG links'
  if (!form.name.trim()) problems.push({ field: 'name', short: 'Name fehlt', text: `${unitWordOf(form.kind || null).noun}: Geben Sie einen Namen ein, etwa „${example}“.` })
  const area = parseNumberDe(form.areaM2) ?? NaN
  const areaWord = areaLabelOf(form.kind).replace(' (m²)', '')
  if (!form.areaM2.trim()) problems.push({ field: 'areaM2', short: `${areaWord} fehlt`, text: `${areaWord}: Geben Sie die Fläche in m² ein, 0 für Garage, Stellplatz oder Lager.` })
  else if (!Number.isFinite(area) || area < 0) problems.push({ field: 'areaM2', short: 'Keine Fläche', text: `${areaWord}: Geben Sie die Fläche als Zahl ein, etwa 85,5; 0 für Garage, Stellplatz oder Lager.` })
  const rooms = form.rooms.trim() ? (parseNumberDe(form.rooms) ?? NaN) : null
  if (rooms !== null && (!Number.isFinite(rooms) || rooms <= 0)) {
    problems.push({ field: 'rooms', short: 'Keine Zahl', text: 'Zimmerzahl bitte als Zahl angeben (oder leer lassen).' })
  }
  const selfPersons = form.selfPersons.trim() ? (parseNumberDe(form.selfPersons) ?? NaN) : null
  if (usesSelf(form) && selfPersons !== null && (!Number.isFinite(selfPersons) || selfPersons < 0)) {
    problems.push({ field: 'selfPersons', short: 'Keine Zahl', text: 'Personen im eigenen Haushalt bitte als Zahl angeben (oder leer lassen).' })
  }
  const mea = form.mea.trim() ? (parseNumberDe(form.mea) ?? NaN) : null
  if (mea !== null && (!Number.isFinite(mea) || mea < 0)) {
    problems.push({ field: 'mea', short: 'Keine Zahl', text: 'Miteigentumsanteile bitte als Zahl angeben (oder leer lassen).' })
  }
  // Nutzungswechsel (#259): jede Zeile braucht einen Tag, und zwei Wechsel am selben Tag widersprechen sich.
  const seen = new Set<string>()
  form.usageChanges.forEach((c, i) => {
    const where = `Nutzungswechsel, Zeile ${i + 1}`
    if (!c.from.trim()) problems.push({ field: usageChangeField(i), short: 'Datum fehlt', text: `${where}: Geben Sie den Tag ein, ab dem die neue Nutzung gilt.` })
    else if (!isDay(c.from)) problems.push({ field: usageChangeField(i), short: 'Kein Datum', text: `${where}: Geben Sie ein gültiges Datum ein.` })
    else if (seen.has(c.from)) problems.push({ field: usageChangeField(i), short: 'Tag doppelt', text: `${where}: Für diesen Tag steht schon ein Wechsel; je Tag gilt nur eine Nutzung.` })
    seen.add(c.from)
  })
  // Ein Wechsel auf dieselbe Nutzung wie die Stufe davor ändert nichts und verwirrt nur (Durchsicht).
  if (problems.length === 0) {
    const order = form.usageChanges.map((c, i) => ({ c, i })).sort((a, b) => (a.c.from < b.c.from ? -1 : a.c.from > b.c.from ? 1 : 0))
    let before: UnitUsage = form.usage
    const same = new Set<number>()
    for (const { c, i } of order) {
      if (c.usage === before) same.add(i)
      before = c.usage
    }
    form.usageChanges.forEach((c, i) => {
      if (same.has(i)) problems.push({ field: usageChangeField(i), short: 'Keine Änderung', text: `Nutzungswechsel, Zeile ${i + 1}: Die Nutzung ist schon vorher „${USAGE_WORDS[c.usage]}“; entfernen Sie die Zeile oder wählen Sie eine andere Nutzung.` })
    })
  }
  // Wechsel der Art (#316): wie die Nutzungswechsel. Ein Zimmer hat die Art seiner Wohnung und schickt keine eigene.
  const room = form.parentUnitId !== ''
  if (!room) {
    const kindSeen = new Set<string>()
    form.kindChanges.forEach((c, i) => {
      const where = `Umbau, Zeile ${i + 1}`
      if (!c.from.trim()) problems.push({ field: kindChangeField(i), short: 'Datum fehlt', text: `${where}: Geben Sie den Tag ein, ab dem die neue Art gilt.` })
      else if (!isDay(c.from)) problems.push({ field: kindChangeField(i), short: 'Kein Datum', text: `${where}: Geben Sie ein gültiges Datum ein.` })
      else if (kindSeen.has(c.from)) problems.push({ field: kindChangeField(i), short: 'Tag doppelt', text: `${where}: Für diesen Tag steht schon ein Wechsel; je Tag gilt nur eine Art.` })
      kindSeen.add(c.from)
    })
    if (!problems.some((p) => p.field?.startsWith('kindChange.') === true)) {
      let before: UnitKind | '' = form.kind
      for (const { c, i } of form.kindChanges.map((c, i) => ({ c, i })).sort((a, b) => (a.c.from < b.c.from ? -1 : a.c.from > b.c.from ? 1 : 0))) {
        if (c.kind === before) problems.push({ field: kindChangeField(i), short: 'Keine Änderung', text: `Umbau, Zeile ${i + 1}: Die Einheit ist schon vorher „${UNIT_KIND_LABELS[c.kind]}“; entfernen Sie die Zeile oder wählen Sie eine andere Art.` })
        before = c.kind
      }
    }
  }
  const vacancyRents: VacancyRentEntry[] = []
  form.vacancyRents.forEach((e, i) => {
    // Eine leere Zeile zählt nicht, wie bei den Staffeln am Mietverhältnis
    if (!e.from.trim() && !e.amount.trim()) return
    const where = `Leerstandsmiete, Zeile ${i + 1}`
    const month = parseMonthText(e.from)
    const cents = parseEuro(e.amount)
    const wrong = monthProblem(e.from, where)
    if (wrong !== null) problems.push({ field: vacancyRentField(i, 'from'), ...wrong })
    else if (month.kind === 'month' && vacancyRents.some((x) => x.from === month.key)) problems.push({ field: vacancyRentField(i, 'from'), short: 'Monat doppelt', text: `${where}: Für diesen Monat steht schon ein Betrag.` })
    if (!e.amount.trim()) problems.push({ field: vacancyRentField(i, 'amount'), short: 'Betrag fehlt', text: `${where}: Geben Sie die Kaltmiete im Monat ein.` })
    else if (cents === null || cents <= 0) problems.push({ field: vacancyRentField(i, 'amount'), short: 'Kein Betrag', text: `${where}: Geben Sie einen Betrag über 0 € ein, etwa 650,00.` })
    if (month.kind === 'month') vacancyRents.push({ from: month.key, monthlyCents: cents ?? 0 })
  })
  const lockKeys = lockKeysBody(form.lockKeys, problems)
  // Die geltende Schreibweise setzt der Server.
  const taken = takeFeatures(form.features, form.featureText, [])
  if (taken.problem !== null) problems.push({ field: 'features', short: 'Merkmal passt nicht', text: `Merkmale: ${taken.problem}` })
  if (problems.length > 0) return { problems }
  return {
    body: {
      name: form.name.trim(),
      areaM2: area,
      participates: form.usage === 'vermietet',
      selfUsed: form.usage === 'eigen',
      selfPersons: usesSelf(form) && personsAsked(room ? '' : form.kind) ? selfPersons : null,
      mea,
      noConnection: form.noConnection,
      usageChanges: [...form.usageChanges].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0)).map((c) => ({ from: c.from, usage: c.usage })),
      vacancyRents: vacancyRents.length > 0 ? vacancyRents.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0)) : null,
      kind: room || form.kind === '' ? null : form.kind,
      kindChanges: room ? [] : [...form.kindChanges].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0)).map((c) => ({ from: c.from, kind: c.kind })),
      rooms,
      parentUnitId: form.parentUnitId || null,
      floor: form.floor.trim() || null,
      address: form.address.trim() || null,
      notes: form.notes.trim() || null,
      lockKeys,
      features: taken.features,
      // Nur beim Bearbeiten und nur ein anderes Objekt (#180): Es verschiebt die Wohnung, der Server prüft, ob das geht.
      ...(form.id && form.propertyId && savedPropertyId !== undefined && form.propertyId !== savedPropertyId ? { propertyId: form.propertyId } : {}),
    },
  }
}

// ---------- Wohnung in ein anderes Objekt verschieben (#180) ----------

// Die Auswahl „Objekt“ beim Bearbeiten einer Wohnung: erst ab zwei Objekten (wer ein Haus vermietet, sieht nichts davon),
// dann alle. Das gespeicherte Objekt steht immer darin, sonst zeigte die Auswahl den ersten Eintrag und speicherte ein
// anderes Objekt als das sichtbare.
export function unitPropertyOptions(properties: readonly Pick<Property, 'id' | 'name'>[], stored: string): { id: string, name: string }[] {
  if (properties.length < 2) return []
  const options = properties.map((p) => ({ id: p.id, name: p.name.trim() || 'Objekt ohne Namen' }))
  if (stored && !options.some((o) => o.id === stored)) options.push({ id: stored, name: 'unbekanntes Objekt' })
  return options
}

// Was nie wechselt, mit dem Grund (Regeln in server/src/db/rooms.ts): Ein Zimmer liegt in einer Wohnung desselben Objekts,
// und eine Wohnung mit Zimmern nimmt sie nicht mit. Gefragt wird nach dem gespeicherten Stand der Einheit.
export function unitMoveLock(saved: Pick<UnitForm, 'parentUnitId'>, hasRooms: boolean): string | null {
  if (saved.parentUnitId) return 'Ein Zimmer bleibt im Objekt seiner Wohnung. Gehört es in ein anderes Objekt, lösen Sie es zuerst aus der Wohnung.'
  if (hasRooms) return 'Eine Wohnung mit Zimmern wechselt das Objekt nicht. Lösen Sie zuerst die Zimmer aus der Wohnung.'
  return null
}

// Die Rückfrage vor dem Speichern, wenn die Wohnung das Objekt wechselt: was mitwandert und was den Wechsel ablehnt.
export function unitMoveQuestion(
  // Durchsicht K6: `address`, die eingetragene Anschrift des Eingangs; sie wandert mit und gehört womöglich zum alten Objekt.
  move: { name: string, from: string, to: string, tenancies: number, address?: string },
  properties: readonly Pick<Property, 'id' | 'name'>[],
  // #881: die Einheit nach ihrer Art; ohne Angabe „Wohnung“ wie bisher.
  w: UnitWord = FLAT_WORD,
): { title: string, message: string, confirmLabel: string } | null {
  if (!move.from || !move.to || move.from === move.to) return null
  const nameOf = (id: string) => properties.find((p) => p.id === id)?.name.trim() || 'Objekt ohne Namen'
  const from = nameOf(move.from)
  const to = nameOf(move.to)
  const tenancies = move.tenancies === 0 ? ''
    : move.tenancies === 1 ? ` und ${its(w)} Mietverhältnis samt Zahlungen, Staffeln und Kaution`
      : ` und ${its(w)}e ${move.tenancies} Mietverhältnisse samt Zahlungen, Staffeln und Kaution`
  return {
    title: `${w.noun} „${move.name}“ nach „${to}“ verschieben?`,
    message: `${capital(nominative(w))} wechselt von „${from}“ nach „${to}“. Mit ${itDative(w)} wandern ${its(w)}e Angaben (Fläche, Nutzung, Anschlüsse)${tenancies}. ` +
      `Zähler, Kostenpositionen und Heizanlage gehören zum bisherigen Objekt. Hängt daran noch etwas, oder nennt eine abgeschlossene Abrechnung ${accusative(w)}, ` +
      'lehnt Mietfuchs den Wechsel mit Begründung ab, und es wird nichts gespeichert.' +
      ((move.address ?? '').trim() === '' ? '' : ` Die Anschrift des Eingangs „${(move.address ?? '').trim()}“ bleibt eingetragen; passt sie nicht zum neuen Objekt, ändern oder leeren Sie sie.`),
    confirmLabel: 'Verschieben',
  }
}

// Einheiten der Abrechnung mit 0 m² (#135). Ob eine davon Garage-artig ist (ausdrücklich mit
// 0 Personen genutzt, die 0 also eine Angabe), entscheidet allein der Server (`isGarageLike` in
// calc.ts) und liefert es als `garageLikeUnitIds` der Abrechnung. Eine zweite Regel hier liefe
// auseinander; die frühere las die Personen aus `statements` und übersah deshalb die Garage mit
// Inklusivmiete. Kennt die Abrechnung das Feld nicht (vor #135 abgeschlossen), gilt jede 0 m² als
// fehlend wie damals.
export function zeroAreaUnits(units: Unit[], garageLikeUnitIds: string[] | undefined): { zero: Unit[], missing: Unit[] } {
  const withoutArea = units.filter((u) => usageOf(u) !== 'ausgenommen' && !u.areaM2)
  const garage = new Set(garageLikeUnitIds ?? [])
  return { zero: withoutArea.filter((u) => garage.has(u.id)), missing: withoutArea.filter((u) => !garage.has(u.id)) }
}

// Was das Cockpit zu den Einheiten mit fehlender Fläche sagt (`missing` aus `zeroAreaUnits`,
// Endprüfung rc.4). Wohnt dort im Jahr jemand, ist 0 m² eine vergessene Fläche, und der Befehl
// bleibt. Steht die Einheit leer, kann sie ebenso eine Garage sein: Dann fragt das Cockpit nach,
// denn wer bei einer leeren Garage „Wohnfläche ergänzen“ befolgte, machte sie beim
// Personenschlüssel zum Leerstand (#177) und trüge selbst mehr. Keine neue Regel: Ob jemand dort
// wohnt, hat der Server mit `garageLikeUnitIds` schon entschieden (eine Einheit mit Mietverhältnis
// steht nur dann in `missing`, wenn es Personen hat); hier zählt nur noch, ob es im Jahr eines gibt.
// Eine selbstgenutzte Einheit in `missing` ist immer bewohnt: Leer ist sie für den Server nur mit
// ausdrücklich 0 eigenen Personen, und dann steht sie nicht in `missing`.
// Gibt es eine Position nach Fläche, an der die leere Einheit teilnimmt, warnt die Abrechnung
// trotzdem (`basis.unit-no-area`, #135); das sagt der Text dann vorab, statt sich zu widersprechen.
// `period`: der gewählte Abrechnungszeitraum (#208); eine Jahreszahl ist das Kalenderjahr.
export function missingAreaCheck(missing: Unit[], tenancies: Tenancy[], period: number | BillingPeriod, yearItems: CostItem[] = []): { cta: string, detail: string } {
  const span = typeof period === 'number' ? calendarYearPeriod(period) : period
  const from = span.from
  const to = span.to
  const inhabited = (u: Unit) => (u.selfUsed && !u.participates)
    || tenancies.some((t) => t.unitId === u.id && t.start <= to && (!t.end || t.end >= from))
  const known = missing.filter(inhabited)
  const empty = missing.filter((u) => !inhabited(u))
  const parts: string[] = []
  if (known.length > 0) parts.push(`Wohnfläche fehlt bei: ${known.map((u) => u.name).join(', ')}`)
  if (empty.length > 0) {
    const names = empty.map((u) => u.name)
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}` : names[0]
    const byArea = yearItems.some((c) => c.period === span.key && c.key === 'area' && !isNotAllocable(c.category) &&
      empty.some((u) => u.participates && (!c.participantUnitIds || c.participantUnitIds.includes(u.id))))
    parts.push((empty.length === 1
      ? `${list} hat 0 m² und im Jahr keine Bewohner. Ist ${list} eine Wohnung, tragen Sie die Wohnfläche ein; eine Garage oder ein Stellplatz bleibt bei 0 m².`
      : `${list} haben 0 m² und im Jahr keine Bewohner. Ist eine davon eine Wohnung, tragen Sie dort die Wohnfläche ein; eine Garage oder ein Stellplatz bleibt bei 0 m².`) +
      (byArea ? ' Bei Positionen nach Wohnfläche weist die Abrechnung trotzdem darauf hin.' : ''))
  }
  return { cta: known.length > 0 ? 'Wohnfläche ergänzen' : 'Fläche prüfen', detail: parts.join('. ') }
}

// Die Löschfrage einer Wohnung (#142). Vorher nannte sie nur die Mietverhältnisse; die
// Fremdschlüssel nehmen aber auch Zähler, Ablesungen, Zahlungen und die Angaben der Wohnung an
// Kostenpositionen mit. Die Zahlen kommen vom Server (`/api/units/:id/dependents`); ist er nicht
// erreichbar (`null`), steht die vollständige Liste ohne Zahlen da.
// Der Verlauf kann ein Löschen zurücknehmen (#318); vorher stand hier „Das lässt sich nicht rückgängig machen“. Der Satz
// nennt die Grenzen aus server/src/db/CLAUDE.md („Rücksprung“): zurückgenommen wird immer ein Ende des Verlaufs, also
// alles Spätere mit; nicht über einen Abschluss, ein Wiederöffnen oder ein Versanddatum, ein eingespieltes Backup oder
// eine Sicherung und ein Update mit Migration hinweg (dort höchstens über eine ganze Sicherung); aufbewahrt wird er
// zwölf Monate.
export const DELETE_UNDO = 'Im Verlauf (Einstellungen, Reiter „Verlauf“) lässt sich das Löschen zurücknehmen: gleich danach für sich allein, später nur zusammen mit allem, ' +
  'was Sie seither geändert haben, längstens zwölf Monate lang und nicht über den Abschluss einer Abrechnung, ein eingespieltes Backup oder ein Update von Mietfuchs hinweg.'
// Kautionsbuchungen und abgeschlossene Abrechnungen ihrer Mietverhältnisse kennt die Seite schon (Buchungen geladen,
// Abschlüsse aus `/api/deposit-entries/statements`); fehlt die Angabe, steht nichts davon da.
// #881: `w`, die Einheit nach ihrer Art; ohne Angabe „Wohnung“ wie bisher.
export function unitDeleteMessage(deps: UnitDependents | null, more?: { depositEntries: number; closed: readonly string[] }, w: UnitWord = FLAT_WORD): string {
  if (deps === null) {
    return `Mit ${dative(w)} werden auch ${its(w)}e Mietverhältnisse, Zähler, Ablesungen und Zahlungen gelöscht, dazu ${its(w)}e Anteile an ` +
      `Kostenpositionen. ${DELETE_UNDO}`
  }
  const count = (n: number, one: string, many: string) => (n > 0 ? [`${n} ${n === 1 ? one : many}`] : [])
  const parts = [
    ...count(deps.tenancies, 'Mietverhältnis', 'Mietverhältnisse'),
    ...count(deps.meters, 'Zähler', 'Zähler'),
    ...count(deps.readings, 'Ablesung', 'Ablesungen'),
    ...count(deps.payments, 'Zahlung', 'Zahlungen'),
    ...count(more?.depositEntries ?? 0, 'Kautionsbuchung', 'Kautionsbuchungen'),
    // #801: Die Ausstattung fällt mit der Wohnung (Fremdschlüssel CASCADE).
    ...count(deps.equipment ?? 0, 'Teil der Ausstattung', 'Teile der Ausstattung'),
    // #801, PR 4: eigene Termine an der Wohnung ebenso.
    ...count(deps.reminders ?? 0, 'eigener Termin', 'eigene Termine'),
    // #801, PR 5: erledigte Arbeiten an der Wohnung ebenso; die verknüpften Kostenpositionen bleiben.
    ...count(deps.works ?? 0, 'erledigte Arbeit', 'erledigte Arbeiten'),
    // #801, PR 7: Schäden an der Wohnung ebenso; Arbeiten und Dokumente daran bleiben ohne Verweis.
    ...count(deps.damages ?? 0, 'erfasster Schaden oder Meldung', 'erfasste Schäden und Meldungen'),
    ...count(deps.costItemLinks, 'Angabe an einer Kostenposition', 'Angaben an Kostenpositionen').map((t) => `${t} (vereinbarte Anteile, Teilnahmen, Einzelbeträge)`),
  ]
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} und ${parts[parts.length - 1]}` : parts[0]
  const head = list ? `Mit ${dative(w)} werden gelöscht: ${list}.` : `${atDative(w)} hängt nichts weiter.`
  const direct = deps.directCostItems > 0
    ? ` ${deps.directCostItems === 1 ? '1 direkt zugeordnete Kostenposition bleibt' : `${deps.directCostItems} direkt zugeordnete Kostenpositionen bleiben`} erhalten; ihren Betrag trägt danach der Vermieter.`
    : ''
  // #802 (Entwurf 5.1a): Dokumente fallen nicht mit, sie bleiben zusammen in einem eigenen Ordner „<Wohnung> (gelöscht)“
  // unter Haus allgemein (db/folders.ts, `keepDocumentsOfUnit`).
  const docs = deps.documents ?? 0
  const documents = docs > 0
    ? ` ${docs === 1 ? `1 Dokument ${genitive(w)} oder ${its(w)}er Mietverhältnisse bleibt erhalten, danach` : `${docs} Dokumente ${genitive(w)} und ${its(w)}er Mietverhältnisse bleiben erhalten, danach zusammen`} in einem Ordner „(gelöscht)“ unter Haus allgemein.`
    : ''
  // #1148: Der Teil einer Wohnung fällt an ihr Objekt, damit die Teile weiter das ganze Darlehen ergeben.
  const n = deps.loans ?? 0
  const loans = n > 0 ? ` ${n === 1 ? '1 Darlehen bleibt' : `${n} Darlehen bleiben`} erhalten; der Anteil ${genitive(w)} zählt danach zum ganzen Objekt.` : ''
  // #1313: Nur die Zuordnung fällt; Bezeichnung und Miete stehen am Mietverhältnis.
  const links = deps.parkingLinks ?? 0
  const parking = links > 0 ? ` ${links === 1 ? '1 Mietverhältnis einer anderen Einheit nennt' : `${links} Mietverhältnisse anderer Einheiten nennen`} ${w.gender === 'f' ? 'sie' : w.gender === 'm' ? 'ihn' : 'es'} als Stellplatz; dort bleiben Bezeichnung und Miete stehen, die Zuordnung entfällt.` : ''
  // #1074: Der Ausweis bleibt, auch wenn er danach für keine Wohnung mehr gilt.
  const certificates = (deps.certificates ?? []).map((c) => ` Der Energieausweis ${c.name} bleibt erhalten, ohne die Zuordnung ${genitive(w)}${c.sole ? '; er gilt danach für keine Wohnung mehr' : ''}.`).join('')
  const ledger = more !== undefined && deps.payments > 0 ? ' Mietkonto und Steuerübersicht zeigen diese Zahlungen danach nicht mehr, auch für frühere Jahre.' : ''
  const closed = more !== undefined && more.closed.length > 0
    ? ` Ein Mietverhältnis ${genitive(w)} steht in einer abgeschlossenen Abrechnung (zuletzt ${andList([...more.closed])}); sie bleibt, wie sie ist, führt ${w.noun} und Mieter aber nicht mehr, sobald Sie sie wieder öffnen.`
    : ''
  return `${head}${direct}${documents}${loans}${parking}${certificates}${ledger}${closed} ${DELETE_UNDO}`
}

// Rechnungen einer Etagenheizung sperren das Löschen der Wohnung (Integrationsdurchsicht S1, Regel in
// server/src/db/repository.ts). Die Oberfläche sagt es, bevor sie fragt, statt erst „Löschen“ anzubieten.
export function unitDeleteBlocked(deps: UnitDependents | null, w: UnitWord = FLAT_WORD): string | null {
  const parts = [roomsBlocked(deps?.rooms ?? 0, w), fuelBlocked(deps?.fuelDeliveries ?? 0, w)].filter((t) => t !== null)
  return parts.length > 0 ? parts.join(' ') : null
}

// Zimmer sperren das Löschen der Wohnung (#573, Satz des Servers in server/src/db/rooms.ts: 409).
// #881 (Durchsicht S3): dasselbe Wort wie die Sperre durch die Etagenheizung daneben.
function roomsBlocked(n: number, w: UnitWord): string | null {
  if (n === 0) return null
  return `${capital(located(w))} ${n === 1 ? 'liegt 1 Zimmer' : `liegen ${n} Zimmer`}. ` +
    `Löschen oder lösen Sie zuerst die Zimmer, damit keines ohne ${w.noun} zurückbleibt; dann lässt sich ${nominative(w)} löschen.`
}

function fuelBlocked(n: number, w: UnitWord): string | null {
  if (n === 0) return null
  return n === 1
    ? `${atDative(w)} hängt 1 Rechnung der Etagenheizung. Sie belegt Brennstoffkosten und CO₂-Aufteilung und bleibt deshalb; ` +
      `${nominative(w)} lässt sich erst löschen, wenn Sie die Rechnung auf der Seite Heizkosten unter „Lieferungen“ gelöscht haben.`
    : `${atDative(w)} hängen ${n} Rechnungen der Etagenheizung. Sie belegen Brennstoffkosten und CO₂-Aufteilung und bleiben deshalb; ` +
      `${nominative(w)} lässt sich erst löschen, wenn Sie die Rechnungen auf der Seite Heizkosten unter „Lieferungen“ gelöscht haben.`
}

// ---------- Zimmer einer Wohnung (#573) ----------

// Die Wohnungen mit Zimmern: Einheiten, auf die eine andere verweist.
export function flatIdsWithRooms(units: readonly Pick<Unit, 'id' | 'parentUnitId'>[]): Set<string> {
  const ids = new Set(units.map((u) => u.id))
  return new Set(units.flatMap((u) => (u.parentUnitId && ids.has(u.parentUnitId) ? [u.parentUnitId] : [])))
}
export const roomCountOf = (units: readonly Pick<Unit, 'parentUnitId'>[], flatId: string): number =>
  units.filter((u) => u.parentUnitId === flatId).length

// Zähler, die ein Zimmer nicht an der Wohnung haben darf (db/rooms.ts): Wärme, Warmwasser und Heizkostenverteiler messen
// am Zimmer; an der Wohnung bleiben Kaltwasser, Strom und Sonstiges.
export const APARTMENT_METER_TYPES: readonly MeterType[] = ['kaltwasser', 'strom', 'sonstig']

// Die Einheiten, die eine Kostenposition als Empfänger nennt (Direktzuordnung, Anteil, Teilnehmer, Eigenbetrag, Rest, Zielgruppe);
// dieselben Stellen prüft der Server beim Speichern einer Wohnung mit Zimmern (`recipientUsers` in db/rooms.ts).
function recipientsOf(c: CostItem): string[] {
  const groups = (c.meterRest?.subMeters ?? []).flatMap((s) => (typeof s.target === 'string' ? [] : s.target.unitIds))
  return [...(c.directUnitId ? [c.directUnitId] : []), ...Object.keys(c.customShares ?? {}), ...(c.participantUnitIds ?? []),
    ...Object.keys(c.selfAmounts ?? {}), ...(c.meterRest?.unitIds ?? []), ...groups]
}

// Die Auswahl „Liegt als Zimmer in der Wohnung“: nur, was der Server annimmt, nämlich Wohnungen des Objekts (`units` ist
// die Liste des gewählten Objekts), die selbst in keiner liegen, kein Mietverhältnis haben, nicht selbstgenutzt sind, keine
// Nutzungswechsel und keine Wärme-, Warmwasser- oder Heizkostenverteilerzähler haben. Eine Wohnung mit eigenen Zimmern liegt
// in keiner anderen (eine Ebene). Der gespeicherte Verweis steht immer darin, auch wenn er nicht mehr zulässig ist: Sonst
// zeigte die Auswahl den ersten Eintrag und speicherte etwas anderes als das Sichtbare. Der Server sagt dann, was nicht geht.
export function parentUnitOptions(
  units: readonly Unit[],
  tenancies: readonly Pick<Tenancy, 'unitId'>[],
  meters: readonly Pick<Meter, 'type' | 'unitId'>[],
  selfId: string,
  stored: string,
  costItems: readonly CostItem[] = [],
): { id: string, name: string }[] {
  if (flatIdsWithRooms(units).has(selfId)) return []
  const named = new Set(costItems.flatMap(recipientsOf))
  const rented = new Set(tenancies.map((t) => t.unitId))
  const wrongMeter = new Set(meters.filter((m) => m.unitId && !APARTMENT_METER_TYPES.includes(m.type)).map((m) => m.unitId))
  const options: { id: string, name: string }[] = units
    .filter((u) => u.id !== selfId && !u.parentUnitId && !rented.has(u.id) && !wrongMeter.has(u.id) && !named.has(u.id) && !u.selfUsed && (u.usageChanges ?? []).length === 0)
    .map((u) => ({ id: u.id, name: u.name }))
  if (stored && !options.some((o) => o.id === stored)) {
    options.push({ id: stored, name: units.find((u) => u.id === stored)?.name ?? 'gelöschte Wohnung' })
  }
  return options
}

// Anschlüsse einer Einheit (#142). Gefragt wird positiv: angehakt heißt angeschlossen, und das ist
// der Normalfall. Gespeichert wird unverändert nur die Ausnahme (`noConnection`, #117), damit
// bestehende Daten ohne Umbau gelten.
//
// Angeboten werden nur Zählerarten, für die es im Objekt Zähler gibt, und Warmwasser außerdem, wenn eine selbst
// abgerechnete Heizanlage mit Warmwasser die Einheit versorgt (`water`, aus `waterConnectionAsked`): Dort nimmt eine
// Einheit ohne Warmwasseranschluss am Topf Warmwasser nicht teil, auch ohne Warmwasserzähler (#690, #749). Sonst fragt
// die Berechnung nicht nach dem Anschluss, und die Frage verwirrte nur. Eine schon gesetzte
// Ausnahme bleibt immer sichtbar, sonst stünde etwas Gespeichertes unsichtbar und unlöschbar im
// Formular. Strom bietet das Formular nur an, wenn das Objekt einen Stromzähler an einer Einheit
// hat oder er schon als Ausnahme gesetzt ist: Ein Stromzähler ohne Einheit ist der Allgemeinstrom
// des Hauses und sagt nichts über den Anschluss einer Einheit.
// Heizkostenverteiler sind kein Anschluss: Sie hängen an Heizkörpern, und eine Einheit ohne Heizung
// hat „kein Anschluss: Wärme“.
const CONNECTION_ORDER: MeterType[] = ['kaltwasser', 'warmwasser', 'waerme', 'sonstig', 'strom']
export function connectionTypes(objectMeters: Pick<Meter, 'type' | 'unitId'>[], noConnection: MeterType[], o: { water?: boolean } = {}): MeterType[] {
  const present = new Set<MeterType>(objectMeters.filter((m) => m.type !== 'strom' || m.unitId).map((m) => m.type))
  if (o.water) present.add('warmwasser')
  return CONNECTION_ORDER.filter((t) => present.has(t) || noConnection.includes(t))
}

// Versorgt eine laufende Heizanlage mit eigener Heizkostenabrechnung und Warmwasser (in irgendeinem ihrer Zeiträume) diese
// Einheit? Nur dann hat der Anschluss Warmwasser ohne Warmwasserzähler eine Wirkung (#690): beim Messdienst zählen dessen
// Beträge, bei freien Schlüsseln nur die Zähler. Eine neue Einheit ohne Kennung versorgt eine Anlage ohne Liste.
export function waterConnectionAsked(plants: readonly Pick<HeatingPlant, 'method' | 'hotWater' | 'selfSpans' | 'units' | 'endsOn'>[], unit: Pick<Unit, 'noConnection'> & { id?: string }): boolean {
  return plants.some((p) => p.method === 'self' && p.endsOn === null &&
    ((p.hotWater ?? 'combined') !== 'none' || (p.selfSpans ?? []).some((s) => (s.hotWater ?? p.hotWater ?? 'combined') !== 'none')) &&
    (unit.id === undefined ? p.units === null && !(unit.noConnection ?? []).includes('waerme') : servesUnit(p, { id: unit.id, noConnection: unit.noConnection })))
}

export function setConnected(form: UnitForm, type: MeterType, connected: boolean): UnitForm {
  const rest = form.noConnection.filter((t) => t !== type)
  return { ...form, noConnection: connected ? rest : [...rest, type] }
}

// Die Ausnahme in Worten, für die Zusammenfassung im Formular und das Kennzeichen in der Liste.
const CONNECTION_WORDS: Record<MeterType, string> = { kaltwasser: 'Wasser', warmwasser: 'Warmwasser', waerme: 'Wärme', hkv: '', strom: 'Strom', sonstig: '' }
export function connectionSummary(noConnection: MeterType[]): string {
  const sorted = CONNECTION_ORDER.filter((t) => noConnection.includes(t))
  if (sorted.length === 0) return ''
  const named = sorted.filter((t) => t !== 'sonstig').map((t) => CONNECTION_WORDS[t])
  const parts: string[] = []
  if (named.length === 1) parts.push(`ohne ${named[0]}anschluss`)
  else if (named.length > 1) parts.push(`ohne ${named.slice(0, -1).map((w) => `${w}-`).join(', ')} und ${named[named.length - 1]}anschluss`)
  if (sorted.includes('sonstig')) parts.push('ohne Anschluss für Sonstiges')
  return parts.join(', ')
}

// #964: Hinweis am Feld „Anschrift des Eingangs“. Postleitzahl und Ort ergänzt Mietfuchs aus der Anschrift des Objekts
// (`unitAddress` in shared/landlord.ts).
export const UNIT_ADDRESS_HINT = 'Nur nötig, wenn das Objekt mehrere Hausnummern hat, etwa „Lindenweg 12a“; Postleitzahl und Ort ergänzt Mietfuchs aus dem Objekt. Briefe an Mieter ohne eigene Anschrift für den Schriftverkehr gehen dorthin, und die Müllmeldung zählt je Eingang.'

// Der Platzhalter des Felds „Anschrift des Eingangs“ (Durchsicht M1): was ohne Angabe gilt, für ein Zimmer die Anschrift
// seiner Wohnung (`entranceOf`), in einer Zeile.
export function unitAddressPlaceholder(form: Pick<UnitForm, 'parentUnitId'>, units: readonly EntranceUnit[], property: Pick<Property, 'address'> | null | undefined): string {
  const fallback = unitAddress(entranceOf({ parentUnitId: form.parentUnitId || null }, units), property)
    .split(/\r?\n/).map((s) => s.trim()).filter((s) => s !== '').join(', ')
  return fallback === '' ? 'z. B. Lindenweg 12a' : `leer: ${fallback}`
}
