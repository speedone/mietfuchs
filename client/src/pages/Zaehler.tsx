import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useFormError } from '../components/ErrorSummary'
import { ClosedStandNote } from '../components/ClosedStandNote'
import Field from '../components/Field'
import YearField from '../components/YearField'
import type { CostItem, HeatingPlant, HeatingRole, Meter, MeterType, Reading, Unit } from '../types'
import { METER_TYPE_LABELS } from '../types'
import { askedTariffs, asksNewTwoTariffs, asksReplacementCalibration, buildReadingBody, buildReadingUpdate, EMPTY_READING, ESTIMATE_HELP, latestReading, newReadingForm, PREFILLED_DATE_HINT, READING_STALE_FIELDS, readingQuestion, readingsForQuestion, readingToForm, replacementCalibrationHint, type ReadingField, type ReadingForm } from '../readingForm'
import { asksTariffReason, lastLowHint, TARIFF_REASON_HINT, TARIFF_REASON_OPTIONS, asksCalibration, asksRemote, asksScope, CALIBRATION_MARK_HELP, MARKED_YEAR_HINT, SCOPE_HELP, SCOPE_OPTIONS, calibrationSuggestion, emptyMeterForm, FREE_UNIT_PLACEHOLDER, hasKnownUnits, HEATING_ROLE_HELP, heatingRoleLabel, heatingRoleOptions, houseLabel, marketLocationDropped, marketLocationHint, meterBody, meterDeleteMessage, meterPlantId, meterScaleHint, meterToForm, SCALE_HELP, scaleRequired, meterTypeChoices, meterTypeHint, meterTypeOptionLabel, meterUnitChoices, meterUnitHint, meterUnitOptions, oldEndText, readingDigits, readingText, INSTALLED_ON_HINT, REMOTE_RULE_TEXT, withHeatingPlant, withHeatingRole, withMeterType, type MeterField, type MeterForm, type RemoteAnswer } from '../meterForm'
import { plantOptions } from '../heatingForm'
import { orderReadings } from '../../../shared/readingOrder.ts'
import { isTariffSwitch, TARIFF_SWITCH_LABEL, tariffRemoval } from '../../../shared/tariffs.ts'
import { standText, TARIFF_CODES, TARIFF_HELP, TARIFF_PAIR, tariffNote } from '../tariffInput'
import { api, errorText, fmtDate } from '../api'
import { useLoad } from '../useLoad'
import LoadGate from '../components/LoadGate'
import { usePeriod } from '../period'
import { useProperty, withProperty } from '../property'
import Drawer from '../components/Drawer'
import DisclosureButton from '../components/DisclosureButton'
import ReadingSheetDrawer from '../components/ReadingSheetDrawer'
import ReadingImportDrawer from '../components/ReadingImportDrawer'
import ReadingsOnDateDrawer from '../components/ReadingsOnDateDrawer'
import UndoRun, { type UndoableRun } from '../components/UndoRun'
import { SheetPrinter } from '../components/ReadingSheet'
import type { PrintOutput } from '../printJob'
import { todayIso, type ReadingSheet } from '../readingSheet'
import { CalcNotice, NoticeBox } from '../components/Notice'
import { useSaving } from '../useSaving'
import Card, { CardHeader } from '../components/Card'
import PageHeader from '../components/PageHeader'
import Term from '../components/Term'
import { useToast, useConfirm } from '../components/feedback'
import Table from '../components/Table'
import TableTools, { groupedRows, SortHeader } from '../components/TableTools'
import { useTableView } from '../useTableView'
import { meterTableSpecOf, type MeterTableRow } from '../meterTable'
import HcaFields from '../components/HcaFields'
import CutoffReadingForm from '../components/CutoffReadingForm'
import { CROSSED_LABEL, CROSSED_TITLE, CROSSED_TITLE_HCA, crossedReplacement, replacementUndo, SAME_DEVICE_LABEL, UNDO_TITLE } from '../../../shared/meterReplacement.ts'
import { hcaSummary, isCutoffReading, ratedText } from '../hcaForm'
import { isSubject, useFocusTarget, useScrollToFocus, type FocusProps } from '../focus'
import { gapNotice, heatingDeviceMeter, reportedMeters, unitJumpMeter, type MeterConsumption } from '../meterCheck'
import { itemsOfSettlement } from '../costPeriods'
import { ifUnchanged, isStale, staleText, useSeenRecord, type StaleFields } from '../staleRecord'
import { tenancyUnitWord } from '../tenancyModel'

const METER_STALE_FIELDS: StaleFields = { name: 'Name', unitId: 'Wohnung', type: 'Zählertyp', meterNumber: 'Zählernummer', marketLocation: 'Marktlokation', unit: 'Einheit', twoTariffs: 'Zwei Tarife', installedOn: 'Eingebaut am' }

// `onOpenSettlement` (#762): der Sprung zur Seite Abrechnung im Hinweis zum abgeschlossenen Stand
// `onOpenAiSettings`: aus dem Fenster „Zählerstände einlesen“ in die KI-Einstellungen (#896)
type Props = { units: Unit[]; onOpenSettlement?: () => void; onOpenAiSettings?: () => void } & FocusProps

// Die Angaben zur Deckung des Zeitraums (`periodGap` …) kommen mit derselben Antwort und gehören `MeterConsumption`.
type Consumption = MeterConsumption & { consumption: number; tariffs?: { high: number; low: number } }

export default function Zaehler({ units, focus, onFocusDone, onOpenSettlement, onOpenAiSettings }: Props) {
  const { param, label, period, key, rules } = usePeriod()
  const { property } = useProperty()
  const propertyId = property?.id
  const toast = useToast()
  // Kein doppeltes Speichern (Durchsicht S1): `busy` an Fenster und Knopf, ein zweiter Aufruf fällt weg.
  const saving = useSaving()
  // #881: Wie die Seite eine noch nicht gewählte Einheit nennt: „Einheit“, sobald das Objekt Einheiten anderer Art hat.
  const anyUnitNoun = tenancyUnitWord(units, '', '', todayIso()).noun
  const confirm = useConfirm()
  const [meters, setMeters] = useState<Meter[]>([])
  const [plants, setPlants] = useState<HeatingPlant[]>([])
  const [readings, setReadings] = useState<Reading[]>([])
  const [consumption, setConsumption] = useState<Consumption[]>([])
  // #693: Die Kostenpositionen sagen, welche Zähler das Cockpit meldet (Umlage nach Verbrauch im Zeitraum). Eigener
  // Abruf neben der Liste: Scheitert er, steht nur der Satz am Zähler nicht da.
  const [costItems, setCostItems] = useState<CostItem[]>([])
  useEffect(() => {
    let current = true
    api<CostItem[]>(withProperty('/api/costItems', propertyId)).then((c) => { if (current) setCostItems(Array.isArray(c) ? c : []) }).catch(() => { if (current) setCostItems([]) })
    return () => { current = false }
  }, [propertyId, param])
  const reported = useMemo(
    () => new Set(reportedMeters(meters, consumption, itemsOfSettlement(costItems, key, rules, plants)).incomplete.map((m) => m.id)),
    [meters, consumption, costItems, key, rules, plants],
  )
  const [meterForm, setMeterForm] = useState<MeterForm | null>(null)
  // Der Stand des Zählers beim Öffnen des Formulars, als `ifUnchanged` beim Speichern (staleRecord.ts).
  // Beim Öffnen gegen den Bestand abgeglichen: Ein Zählerwechsel mit Eichjahr oder ein anderes Fenster ändert den Zähler.
  const seenMeter = useSeenRecord(meterForm?.id, meters, {
    load: () => api<Meter[]>(withProperty('/api/meters', propertyId)),
    adopt: (now) => {
      setMeterForm(meterToForm(now, readings.some((r) => r.meterId === now.id)))
      load().catch(() => { /* das Formular zeigt den Stand schon */ })
    },
  })
  // Heizung PR 21: die Jahreszahl auf dem Zähler, nur für den Vorschlag; gespeichert wird „geeicht bis“.
  const [markedYear, setMarkedYear] = useState('')
  const [openMeterId, setOpenMeterId] = useState<string | null>(null)
  // Die Ablesung im Seitenfenster (#346 Schritt 7, N16a): der Zähler, für den das Fenster offen ist.
  const [readingFor, setReadingFor] = useState<string | null>(null)
  const [readingForm, setReadingForm] = useState<ReadingForm>({ ...EMPTY_READING })
  // Die Ablesung, die das Fenster bearbeitet; `null` heißt: eine neue.
  const [editedReading, setEditedReading] = useState<Reading | null>(null)
  // Ihr Stand beim Öffnen, als `ifUnchanged` beim Speichern (staleRecord.ts): Das Fenster schickt alle Angaben, ein
  // zweites Fenster mit altem Stand schriebe sonst einen inzwischen berichtigten Zählerstand still zurück. Beim Öffnen
  // gegen den Bestand abgeglichen wie der Zähler.
  const seenReading = useSeenRecord(editedReading?.id, readings, {
    load: () => api<Reading[]>(withProperty('/api/readings', propertyId)),
    adopt: (now) => {
      setEditedReading(now)
      setReadingForm(readingToForm(now))
      load().catch(() => { /* das Formular zeigt den Stand schon */ })
    },
  })
  // Das vorbelegte Datum einer neuen Ablesung, solange es unberührt ist; dann steht der Hinweis am Feld. Bloße Hilfe,
  // kein Teil von `value` des Fensters.
  const [prefilledDate, setPrefilledDate] = useState('')
  const estimateHelpId = useId()
  // Ableseformular (#320): Auswahl im Seitenfenster, danach das Blatt zum Drucken.
  const [sheetChoice, setSheetChoice] = useState(false)
  // Zählerstände aus einer Tabelle einlesen (#695): ein eigenes Seitenfenster mit Vorschau.
  const [importing, setImporting] = useState(false)
  // Stände zu einem Stichtag (#1004): das Fenster und danach die Bestätigung mit „Rückgängig …“ für diesen Lauf.
  const [onDate, setOnDate] = useState(false)
  const [undoRun, setUndoRun] = useState<UndoableRun | null>(null)
  const [sheet, setSheet] = useState<{ sheet: ReadingSheet; output: PrintOutput } | null>(null)
  const closeSheet = useCallback(() => setSheet(null), [])
  const readingError = useFormError<ReadingField>()
  const meterErrors = useFormError<MeterField>()
  // „Hier beheben →“ aus der Abrechnung (#142): die Ablesungen des betroffenen Zählers aufklappen,
  // denn dort liegt, was ein Hinweis zu einem Zähler meint.
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const scrollToFocus = useScrollToFocus()
  // #1051: ein Sprung nimmt Suche und Filter der Tabelle zurück und hält den Zähler fest (`meterView` steht unten)
  useFocusTarget(focus, 'meter', meters, (m) => m.id, (m) => { meterView.reveal(); meterView.pin(m.id); setOpenMeterId(m.id); setFocusedId(m.id); scrollToFocus() }, onFocusDone)
  // #761 (Durchsicht K3): Geräte einer Anlage mit eigener Heizkostenabrechnung (`heatingDevices`): ein Gerät dieser Anlage
  // aufklappen, zuerst eines, dem etwas fehlt.
  const devicesOf = focus && isSubject(focus) && focus.kind === 'heatingDevices' && plants.length > 0 && meters.length > 0 ? focus.id : null
  const deviceMeterId = devicesOf === null ? null : heatingDeviceMeter(devicesOf, plants, units, meters, reported)
  const deviceJump = useRef({ scrollToFocus, onFocusDone, reveal: (_id: string) => {} })
  deviceJump.current = { scrollToFocus, onFocusDone, reveal: (id: string) => { meterView.reveal(); meterView.pin(id) } }
  useEffect(() => {
    if (devicesOf === null) return
    if (deviceMeterId !== null) {
      deviceJump.current.reveal(deviceMeterId)
      setOpenMeterId(deviceMeterId)
      setFocusedId(deviceMeterId)
      deviceJump.current.scrollToFocus()
    }
    deviceJump.current.onFocusDone?.()
  }, [devicesOf, deviceMeterId])
  // Eine angefangene Ablesung meldet das Seitenfenster selbst bei useOpenForm an, sobald etwas eingetragen ist
  // (#145, #346 Schritt 7a); ein Wechsel von Seite, Objekt oder Zeitraum fragt dann nach.

  const fetchAll = useCallback(async (signal: AbortSignal) => {
    const [m, r, c, h] = await Promise.all([
      api<Meter[]>(withProperty('/api/meters', propertyId), { signal }),
      api<Reading[]>(withProperty('/api/readings', propertyId), { signal }),
      api<Consumption[]>(withProperty(`/api/consumption/${param}`, propertyId), { signal }),
      api<HeatingPlant[]>(withProperty('/api/heating-plants', propertyId), { signal }),
    ])
    if (signal.aborted) return
    setMeters(m)
    setPlants(h)
    setReadings(r)
    setConsumption(c)
  }, [param, propertyId])

  const { state: loadState, retry, reload: load } = useLoad(fetchAll)
  // #1560: Ein Hinweis, der an der Wohnung hängt und mit einer Ablesung behoben wird (noticeTarget): einen Zähler dieser Wohnung
  // zeigen, zuerst einen mit Lücke. Erst wenn die Zähler geladen sind; hat die Wohnung keinen, bleibt die Liste, wie sie ist.
  useFocusTarget(focus, 'unit', loadState.phase === 'ready' ? units : null, (u) => u.id, (u) => {
    const id = unitJumpMeter(u.id, meters, consumption, units)
    if (id === null) return
    meterView.reveal(); meterView.pin(id); setOpenMeterId(id); setFocusedId(id); scrollToFocus()
  }, onFocusDone)

  async function saveMeter() {
    if (!meterForm) return
    // Die Heizanlage des Zählers (Heizung PR 9): bei einer die des Objekts, ab zwei die gewählte.
    // Alle Angaben auf einmal (#346, Schritt 3): die Anlage und der übrige Rumpf.
    const plant = meterPlantId(meterForm, plants)
    const result = meterBody(meterForm, 'error' in plant ? null : plant.plantId, plants.length > 0, anyUnitNoun)
    if ('error' in plant || 'error' in result) {
      meterErrors.report([...('error' in plant ? plant.problems : []), ...('error' in result ? result.problems : [])])
      return
    }
    meterErrors.clear()
    const editing = !!meterForm.id
    const body = JSON.stringify({ ...result.body, ...(editing ? ifUnchanged(seenMeter.current) : {}) })
    // Lehnt der Server ab (#146), bleibt der Dialog offen und zeigt seinen Satz.
    try {
      if (editing) await api(withProperty(`/api/meters/${meterForm.id}`, propertyId), { method: 'PUT', body })
      else {
        // #1051, Integrationsdurchsicht S3: Der neue Zähler bleibt zu sehen, auch unter Suche oder Filter; sonst sähe es
        // aus, als fehle er. Ohne Kennung in der Antwort gehen Suche und Filter zurück.
        const created = await api<unknown>(withProperty('/api/meters', propertyId), { method: 'POST', body })
        const id = typeof created === 'object' && created !== null && 'id' in created && typeof created.id === 'string' ? created.id : null
        if (id !== null) meterView.pin(id)
        else if (meterView.result.narrowed) { meterView.reveal(); toast('Suche und Filter sind zurückgesetzt, damit Sie den neuen Zähler sehen.') }
      }
    } catch (e) {
      meterErrors.show(staleText(e, seenMeter.current, METER_STALE_FIELDS) ?? errorText(e))
      // Abgelehnt, weil der Stand älter ist: Die Liste lädt neu, damit das erneut geöffnete Formular den von jetzt zeigt.
      if (isStale(e)) load().catch(() => { /* die Meldung im Fenster steht schon */ })
      return
    }
    const name = meterForm.name.trim()
    setMeterForm(null)
    await load()
    toast(editing ? `Zähler „${name}“ gespeichert.` : `Zähler „${name}“ angelegt.`)
  }

  async function deleteMeter(m: Meter) {
    const ok = await confirm({
      title: `Zähler „${m.name}“ löschen?`,
      message: meterDeleteMessage(readings.filter((r) => r.meterId === m.id).map((r) => r.date)),
      confirmLabel: 'Löschen',
      danger: true,
    })
    if (!ok) return
    try {
      await api(withProperty(`/api/meters/${m.id}`, propertyId), { method: 'DELETE' })
    } catch (e) {
      // Gelöscht wird im Fenster „Zähler bearbeiten“ (#991): der Fehler in dessen Sammelmeldung
      meterErrors.show(errorText(e))
      return
    }
    meterErrors.clear()
    setMeterForm(null)
    await load()
    toast(`Zähler „${m.name}“ gelöscht.`)
  }

  // Die Meldung zur Ablesung steht im Fuß des Seitenfensters über „Anlegen“ (UI-Durchsicht H3, #346 Schritt 7).
  function openReading(meterId: string) {
    readingError.clear()
    setEditedReading(null)
    // Heute nur, wenn heute im gewählten Zeitraum liegt; sonst bleibt das Pflichtfeld leer.
    const form = newReadingForm(todayIso(), period)
    setReadingForm(form)
    setPrefilledDate(form.date)
    setReadingFor(meterId)
  }

  // #1023: aus dem Zählerformular in den Zählerwechsel, der den Zähler auf zwei Tarife umstellt
  function openTariffReplacement(meterId: string) {
    meterErrors.clear()
    setMeterForm(null)
    openReading(meterId)
    setReadingForm((f) => ({ ...f, replacement: true, newTwoTariffs: true }))
  }

  function openEditReading(r: Reading) {
    readingError.clear()
    setEditedReading(r)
    setPrefilledDate('')
    setReadingForm(readingToForm(r))
    setReadingFor(r.meterId)
  }

  function closeReading() {
    readingError.clear()
    setReadingFor(null)
    setEditedReading(null)
  }

  async function saveReading(meterId: string) {
    const meter = meters.find((m) => m.id === meterId)
    // Bearbeiten schickt nur, was der Server im PUT annimmt (kein Eichjahr des neuen Zählers, kein anderer Zähler).
    const tariffs = meter && askedTariffs(readingForm, meter, readings, editedReading)
    const built = editedReading
      ? buildReadingUpdate(readingForm, tariffs)
      : buildReadingBody(readingForm, meterId, meter !== undefined && asksReplacementCalibration(meter), tariffs)
    if ('problems' in built) {
      readingError.report(built.problems)
      return
    }
    readingError.clear()
    // Rückfrage statt Verbot: Ein Stand unter dem vorigen oder ein Datum nach heute ist meist ein Tippfehler,
    // speichern darf der Vermieter trotzdem. „Abbrechen“ lässt das Fenster mit der Eingabe offen.
    const question = readingQuestion(
      { meterId, date: built.body.date, value: built.body.value, replacement: built.body.replacement === true, oldEndValue: built.body.oldEndValue, lowValue: built.body.lowValue, oldEndLowValue: built.body.oldEndLowValue },
      tariffs ? readingsForQuestion(readings, meterId, tariffs, built.body.date, editedReading?.id) : readings,
      { today: todayIso(), unit: meter?.unit, editingId: editedReading?.id, meterType: meter?.type },
    )
    if (question && !(await confirm(question))) return
    // Der Haken „Zählerwechsel“ ist weg (#1334): Ob wirklich nicht getauscht wurde, weiß nur der Vermieter
    const after = { date: built.body.date, value: built.body.value, replacement: built.body.replacement === true }
    const neighbors = readings.filter((r) => r.meterId === meterId && r.id !== editedReading?.id)
    const undo = editedReading && meter ? replacementUndo(meter.type, editedReading, after, neighbors) : null
    const sameDevice = undo !== null && 'question' in undo
    if (sameDevice && !(await confirm({ title: UNDO_TITLE, message: undo.question, confirmLabel: SAME_DEVICE_LABEL }))) return
    // Das neue Datum liegt auf der anderen Seite eines Wechsels; lehnt der Server ohnehin ab, fragt hier niemand
    const crossed = editedReading && meter && !(undo && 'problem' in undo) ? crossedReplacement(meter.type, editedReading, after, neighbors, meter.unit) : null
    if (crossed && !(await confirm({ title: meter?.type === 'hkv' ? CROSSED_TITLE_HCA : CROSSED_TITLE, message: crossed.question, confirmLabel: CROSSED_LABEL }))) return
    try {
      if (editedReading) await api(withProperty(`/api/readings/${editedReading.id}`, propertyId), { method: 'PUT', body: JSON.stringify({ ...built.body, ...(sameDevice ? { sameDevice: true } : {}), ...(crossed ? { otherDevice: true } : {}), ...ifUnchanged(seenReading.current) }) })
      else await api(withProperty('/api/readings', propertyId), { method: 'POST', body: JSON.stringify(built.body) })
    } catch (e) {
      readingError.show(staleText(e, seenReading.current, READING_STALE_FIELDS) ?? errorText(e))
      // Abgelehnt, weil der Stand älter ist: Die Liste lädt neu, damit das erneut geöffnete Fenster den von jetzt zeigt.
      if (isStale(e)) load().catch(() => { /* die Meldung im Fenster steht schon */ })
      return
    }
    const editing = editedReading !== null
    setReadingFor(null)
    setEditedReading(null)
    setReadingForm({ ...EMPTY_READING })
    await load()
    toast(editing ? 'Ablesung gespeichert.' : 'Ablesung angelegt.')
  }

  async function deleteReading(r: Reading) {
    const removal = tariffRemoval(r, readings.filter((x) => x.meterId === r.meterId && x.id !== r.id))
    const dropsTariffs = 'toOneTariff' in removal && removal.toOneTariff
    const type = meters.find((m) => m.id === r.meterId)?.type
    const undo = type === undefined ? null : replacementUndo(type, r, null, readings.filter((x) => x.meterId === r.meterId && x.id !== r.id))
    const sameDevice = undo !== null && 'question' in undo && !('problem' in removal)
    const ok = await confirm(sameDevice ? { title: UNDO_TITLE, message: undo.question, confirmLabel: type === 'hkv' ? 'Nicht auf null gesetzt, löschen' : 'Kein Zähler getauscht, löschen', danger: true } : {
      title: 'Ablesung löschen?',
      message: `Ablesung vom ${fmtDate(r.date)} wird gelöscht.${dropsTariffs ? ' Damit gibt es keinen Stand NT mehr; der Zähler hat danach wieder einen Tarif.' : ''}`,
      confirmLabel: 'Löschen',
      danger: true,
    })
    if (!ok) return
    const inDrawer = editedReading?.id === r.id
    try {
      await api(withProperty(`/api/readings/${r.id}${sameDevice ? '?sameDevice=1' : ''}`, propertyId), { method: 'DELETE' })
    } catch (e) {
      // Aus dem Fenster gelöscht in dessen Sammelmeldung, sonst (Stichtagswert in der Zeile) als Mitteilung (H3)
      if (inDrawer) readingError.show(errorText(e))
      else toast(errorText(e), 'error')
      return
    }
    if (inDrawer) closeReading()
    await load()
    toast('Ablesung gelöscht.')
  }

  const readingMeter = readingFor === null ? null : meters.find((m) => m.id === readingFor) ?? null
  const asked = readingMeter && askedTariffs(readingForm, readingMeter, readings, editedReading)
  const readingUnit = readingMeter?.unit ? ` (${readingMeter.unit})` : ''
  const unitName = (id: string | null, scope?: Meter['scope']) => (id ? units.find((u) => u.id === id)?.name ?? '?' : scope === 'common' ? 'Haus (Teil des Hauses)' : 'Haus (Hauptzähler)')
  // #1051: je Zähler einmal gesammelt statt je Zeile gesucht, und die Tabelle mit Sortierung, Suche und Sparte
  const consumptionOf = useMemo(() => new Map(consumption.map((c) => [c.meterId, c])), [consumption])
  const readingsOf = useMemo(() => {
    const map = new Map<string, Reading[]>()
    for (const r of readings) {
      const list = map.get(r.meterId)
      if (list) list.push(r)
      else map.set(r.meterId, [r])
    }
    // Jüngste zuerst; mehrere Zählerwechsel eines Tages in der Folge, in der gerechnet wird (#1361)
    return new Map([...map].map(([id, list]) => [id, orderReadings(list).reverse()]))
  }, [readings])
  const meterRows = useMemo(() => meters.map((m): MeterTableRow => {
    const c = consumptionOf.get(m.id)
    return { meter: m, place: unitName(m.unitId, m.scope), consumption: c && c.readingCount >= 2 ? c.consumption : null }
  // `unitName` liest nur `units`
  }), [meters, consumptionOf, units])
  const meterView = useTableView({ id: 'zaehler', rows: meterRows, spec: meterTableSpecOf(meterRows) })

  return (
    <>
      <PageHeader
        title="Zähler"
        subtitle={'Zählerstände dokumentieren - Jahresablesung, Zwischenablesung beim Mieterwechsel, Zählerwechsel. Wohnungszähler ermöglichen den Umlageschlüssel „nach Verbrauch“.'}
        // Die Seitenaktion steht im Seitenkopf wie „+ Kostenposition anlegen“ (#346 Schritt 7b); vorher unten in der Karte.
        actions={<>
          <button className="btn" onClick={() => { meterErrors.clear(); setMarkedYear(''); setMeterForm(emptyMeterForm()) }}>+ Zähler anlegen</button>
          {meters.length > 0 && <button className="btn secondary" onClick={() => setOnDate(true)}>Stände zu einem Stichtag erfassen</button>}
          <button className="btn secondary" onClick={() => setImporting(true)}>Zählerstände einlesen</button>
          <button className="btn secondary" onClick={() => setSheetChoice(true)}>Ableseformular drucken</button>
        </>}
      />
      <LoadGate state={loadState} retry={retry} what="Zähler und Ablesungen">
      {undoRun && <div className="mb-6"><UndoRun key={undoRun.groupId} run={undoRun} onClose={() => setUndoRun(null)} onUndone={async (shown) => { if (shown) setUndoRun(null); await load() }} /></div>}
      {/* #762: Stände eines abgeschlossenen Zeitraums ändern dessen Abrechnung nicht */}
      <div className="no-print"><ClosedStandNote page="zaehler" onNavigate={onOpenSettlement} /></div>

      <Card title="Zähler">
        {meters.length === 0 && (
          <div className="empty">
            Noch keine Zähler angelegt. Legen Sie oben rechts mit „+ Zähler anlegen“ z. B. den Hauptwasserzähler an, um die
            Jahresstände zu dokumentieren, oder Wohnungszähler, um nach Verbrauch abzurechnen.
          </div>
        )}
        {meters.length > 0 && (
          <>
          {/* #1051: ab zehn Zählern Suche und Chip „Sparte“; die Köpfe sortieren immer */}
          <TableTools view={meterView} noun={{ one: 'Zähler', many: 'Zähler', of: 'Zählern', none: 'Kein Zähler' }} searchIn="Name, Zählernummer, Zuordnung"
            list={{ title: 'Zähler', context: [{ label: 'Verbrauch', value: label }], tag: label }} />
          <div hidden={meterView.noMatch}>
          <Table className="stacked">
            <thead>
              <tr>
                <SortHeader view={meterView} column="name">Zähler</SortHeader>
                <SortHeader view={meterView} column="place">Zuordnung</SortHeader>
                <SortHeader view={meterView} column="type">Sparte</SortHeader>
                <SortHeader view={meterView} column="consumption" className="num">{`Verbrauch ${label}`}</SortHeader>
                <th className="no-print"></th>
              </tr>
            </thead>
            <tbody>
              {groupedRows(meterView, 5, ({ meter: m }) => {
                const c = consumptionOf.get(m.id)
                const mReadings = readingsOf.get(m.id) ?? []
                return (
                  <FragmentRow
                    key={m.id}
                    hidden={!meterView.isShown(m.id)}
                    meter={m}
                    cons={c}
                    gap={reported.has(m.id) ? gapNotice(c) : null}
                    open={openMeterId === m.id}
                    focused={focusedId === m.id}
                    readings={mReadings}
                    unitName={unitName(m.unitId, m.scope)}
                    consumptionLabel={label}
                    onToggle={() => setOpenMeterId(openMeterId === m.id ? null : m.id)}
                    onEdit={() => { meterView.pin(m.id); meterErrors.clear(); setMarkedYear(''); setMeterForm(meterToForm(m, mReadings.length > 0)) }}
                    onNewReading={() => { meterView.pin(m.id); openReading(m.id) }}
                    onEditReading={openEditReading}
                    onDeleteReading={deleteReading}
                    onSaved={() => { void load(); toast('Stichtagswert gespeichert.') }}
                  />
                )
              })}
            </tbody>
          </Table>
          </div>
          </>
        )}
      </Card>
      </LoadGate>

      {onDate && (
        <ReadingsOnDateDrawer propertyId={propertyId ?? null} meters={meters} readings={readings} today={todayIso()}
          placeOf={(m) => unitName(m.unitId, m.scope)} onClose={() => setOnDate(false)}
          onDone={({ groupId, text }) => {
            setOnDate(false)
            if (groupId !== null) setUndoRun({ groupId, text })
            else toast(text)
            void load()
          }} />
      )}
      {importing && (
        <ReadingImportDrawer propertyId={propertyId} twoTariffs={meters.some((m) => m.twoTariffs === true)} onClose={() => setImporting(false)} onOpenAiSettings={onOpenAiSettings}
          onDone={(message) => {
            setImporting(false)
            toast(message)
            void load()
          }} />
      )}
      {sheetChoice && (
        <ReadingSheetDrawer
          meters={meters}
          readings={readings}
          units={units}
          plants={plants}
          today={todayIso()}
          onClose={() => setSheetChoice(false)}
          onPrint={(next, output) => { setSheetChoice(false); setSheet({ sheet: next, output }) }}
        />
      )}
      {sheet && <SheetPrinter {...sheet} propertyName={property?.name ?? ''} onDone={closeSheet} />}

      {readingMeter && (
        <Drawer
          // Ein anderer Zähler im offenen Fenster ist ein neues Formular (Durchsicht S3)
          key={`${readingMeter.id}:${editedReading?.id ?? 'neu'}`}
          open
          title={editedReading ? 'Ablesung bearbeiten' : 'Ablesung anlegen'}
          subtitle={`${readingMeter.name}${readingMeter.meterNumber ? `, Nr. ${readingMeter.meterNumber}` : ''}`}
          onClose={closeReading}
          onSubmit={() => void saving.run(() => saveReading(readingMeter.id))}
          busy={saving.busy}
          value={readingForm}
          errors={readingError}
          remove={editedReading ? { onRemove: () => void deleteReading(editedReading) } : undefined}
          actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(() => saveReading(readingMeter.id))}>{editedReading ? 'Speichern' : 'Anlegen'}</button>}
        >
          <div className="field-grid">
            <Field label="Datum" required hint={prefilledDate !== '' && readingForm.date === prefilledDate ? PREFILLED_DATE_HINT : undefined} {...readingError.field('date')}>
              <input type="date" value={readingForm.date} onChange={(e) => { setPrefilledDate(''); setReadingForm({ ...readingForm, date: e.target.value }) }} />
            </Field>
          </div>
          <div className={asked?.value || asked?.laterLow ? TARIFF_PAIR : 'field-grid'}>
            <Field label={`${readingForm.replacement && !asked?.switched ? 'Startstand neuer Zähler' : 'Zählerstand'}${asked?.value || asked?.laterLow ? ' HT' : asked?.isSum ? ' (Summe aus HT und NT)' : ''}${readingUnit}`} required hint={lastReadingText(readingMeter, editedReading ? readings.filter((r) => r.id !== editedReading.id) : readings)} {...readingError.field('value')}>
              <input value={readingForm.value} inputMode="decimal" onChange={(e) => setReadingForm({ ...readingForm, value: e.target.value })} className="input-num" />
            </Field>
            {(asked?.value || asked?.laterLow) && (
              <Field label={`${readingForm.replacement && !asked?.switched ? 'Startstand neuer Zähler' : 'Zählerstand'} NT${readingUnit}`} required={!asked.laterLow} {...readingError.field('lowValue')}>
                <input value={readingForm.lowValue} inputMode="decimal" onChange={(e) => setReadingForm({ ...readingForm, lowValue: e.target.value })} className="input-num" />
              </Field>
            )}
          </div>
          {(asked?.value || asked?.oldEnd) && <small className="muted">{TARIFF_CODES}</small>}
          {asked?.hint && <small className="muted">{asked.hint}</small>}
          {asked?.laterLow && <small className="muted">Bis zur Umstellung auf zwei Tarife zählt nur HT. Kennen Sie den Stand NT von diesem Tag, etwa von der Stromrechnung, tragen Sie ihn ein: Dann zählen HT und NT schon ab hier. Sonst lassen Sie das Feld leer.</small>}
          {asked?.switched && <small className="muted">{TARIFF_SWITCH_LABEL}: Bis zu diesem Tag zählt nur HT, danach HT und NT. Das Gerät ist dasselbe geblieben.</small>}
          {!asked?.switched && <label className="checkline">
            <input type="checkbox" checked={readingForm.replacement} onChange={(e) => setReadingForm({ ...readingForm, replacement: e.target.checked })} />
            <span>Zählerwechsel (der alte Zähler wurde an diesem Tag ausgebaut)</span>
          </label>}
          {readingForm.replacement && !asked?.switched && (
            <div className={asked?.oldEnd ? TARIFF_PAIR : 'field-grid'}>
              <Field label={`Endstand alter Zähler${asked?.oldEnd ? ' HT' : ''}${readingUnit}`} hint="Leer lassen, wenn er fehlt." {...readingError.field('oldEndValue')}>
                <input value={readingForm.oldEndValue} inputMode="decimal" onChange={(e) => setReadingForm({ ...readingForm, oldEndValue: e.target.value })} className="input-num" />
              </Field>
              {asked?.oldEnd && (
                <Field label={`Endstand alter Zähler NT${readingUnit}`} {...readingError.field('oldEndLowValue')}>
                  <input value={readingForm.oldEndLowValue} inputMode="decimal" onChange={(e) => setReadingForm({ ...readingForm, oldEndLowValue: e.target.value })} className="input-num" />
                </Field>
              )}
            </div>
          )}
          {/* #1023: Der Wechsel stellt den Zähler auf zwei Tarife um; zurück geht es nur mit einem eigenen Zähler. */}
          {readingForm.replacement && !editedReading && asksNewTwoTariffs(readingMeter) && (
            <label className="checkline">
              <input type="checkbox" checked={readingForm.newTwoTariffs} onChange={(e) => setReadingForm({ ...readingForm, newTwoTariffs: e.target.checked })} />
              <span>Der neue Zähler hat <Term id="twoTariffs">zwei Tarife</Term> (HT und NT)</span>
            </label>
          )}
          {readingForm.replacement && !editedReading && readingMeter.twoTariffs && (
            <small className="muted">Hat der neue Zähler nur einen Tarif, legen Sie ihn mit „+ Zähler anlegen“ als eigenen Zähler an und tragen hier nur den letzten Stand ohne Zählerwechsel ein.</small>
          )}
          {/* Praxistest: Das Eichjahr gilt für das heutige Gerät; ohne neues Jahr bliebe die Warnung des ausgebauten stehen. */}
          {/* Beim Bearbeiten nimmt der Server kein Eichjahr an (400); das Fenster nennt stattdessen den Weg. */}
          {readingForm.replacement && !asked?.switched && editedReading && asksReplacementCalibration(readingMeter) && (
            <small className="muted">Das Eichjahr des neuen Zählers ändern Sie über „Zähler bearbeiten“.</small>
          )}
          {readingForm.replacement && !editedReading && asksReplacementCalibration(readingMeter) && (
            <YearField
              label="Neuer Zähler geeicht bis Ende (Jahr)"
              hint={<>{replacementCalibrationHint(readingMeter)} Die <Term id="meterCalibration">Eichfrist</Term> endet mit dem Ende dieses Jahres; das Jahr steht in der Mitteilung des Messdienstes oder auf dem Eichschein.</>}
              // Blättern beginnt beim Jahr des Wechsels, nicht bei heute (Durchsicht).
              today={readingForm.date || undefined}
              value={readingForm.newCalibratedUntil}
              onChange={(newCalibratedUntil) => setReadingForm({ ...readingForm, newCalibratedUntil })}
              {...readingError.field('newCalibratedUntil')}
            />
          )}
          {/* #98: geschätzt statt abgelesen, mit Begründung (Pflicht); sie steht beim Verbrauch des Mieters. Der Hilfetext
              gehört zum Häkchen, nicht unter die Begründung (Browserprüfung 0.16.0, S2). */}
          <label className="checkline">
            <input type="checkbox" checked={readingForm.estimated} aria-describedby={estimateHelpId} onChange={(e) => setReadingForm({ ...readingForm, estimated: e.target.checked })} />
            <span>Stand geschätzt (nicht abgelesen)</span>
          </label>
          <small id={estimateHelpId} className="muted">{ESTIMATE_HELP}</small>
          {readingForm.estimated && (
            <Field label="Begründung der Schätzung" required {...readingError.field('estimateReason')}>
              <input value={readingForm.estimateReason} onChange={(e) => setReadingForm({ ...readingForm, estimateReason: e.target.value })} placeholder="z. B. Zähler defekt" />
            </Field>
          )}
          <Field label="Hinweis">
            <input value={readingForm.note} onChange={(e) => setReadingForm({ ...readingForm, note: e.target.value })} placeholder="z. B. Zwischenablesung Auszug Müller" />
          </Field>
          <p className="muted">
            Tipp: Beim Mieterwechsel am Auszugstag eine Zwischenablesung erfassen - dann wird der
            Verbrauch exakt statt tagesanteilig geschätzt aufgeteilt.
          </p>
        </Drawer>
      )}

      {meterForm && (
        <Drawer
          // Ein anderer Datensatz im offenen Fenster ist ein neues Formular (Durchsicht S3)
          key={meterForm.id ?? 'neu'}
          open
          title={meterForm.id ? 'Zähler bearbeiten' : 'Zähler anlegen'}
          subtitle={meterForm.id ? meterForm.name : undefined}
          onClose={() => { meterErrors.clear(); setMeterForm(null) }}
          onSubmit={() => void saving.run(saveMeter)}
          busy={saving.busy}
          value={meterForm}
          errors={meterErrors}
          remove={(() => { const saved = meterForm.id ? meters.find((x) => x.id === meterForm.id) : undefined; return saved ? { onRemove: () => void deleteMeter(saved) } : undefined })()}
          actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(saveMeter)}>{meterForm.id ? 'Speichern' : 'Anlegen'}</button>}
        >
          <div className="row">
            <Field label="Name" required {...meterErrors.field('name')}>
              <input value={meterForm.name} onChange={(e) => setMeterForm({ ...meterForm, name: e.target.value })} placeholder={meterForm.type === 'hkv' ? 'z. B. Wohnzimmer' : 'z. B. Hauptwasserzähler'} />
            </Field>
            <Field
              label={<>Zuordnung (<Term id="mainMeter">Haupt- oder Zwischenzähler</Term>)</>}
              required={meterForm.type === 'hkv'}
              hint={meterForm.type !== 'hkv' ? <>Bei einer <Term id="granny">Einliegerwohnung</Term> mit eigenem Zwischenzähler: den Zähler des Hauses als Hauptzähler anlegen, den Zwischenzähler an der Wohnung.</> : undefined}
              {...meterErrors.field('unitId')}
            >
              <select value={meterForm.unitId} onChange={(e) => setMeterForm({ ...meterForm, unitId: e.target.value })}>
                {/* Ein Heizkostenverteiler sitzt an einem Heizkörper einer Wohnung (Durchsicht von #241, Minor 11). */}
                <option value="">{meterForm.type === 'hkv' ? `Bitte ${anyUnitNoun} wählen` : houseLabel(meterForm)}</option>
                {/* Zimmer (#573): Wärme, Warmwasser und Heizkostenverteiler hängen nicht an einer Wohnung mit Zimmern. */}
                {meterUnitChoices(units, meterForm.type, meterForm.unitId).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </Field>
            {/* #98: Ein Zähler ohne Wohnung ist der Hauptzähler, außer er misst nur einen Teil des Hauses. */}
            {asksScope(meterForm) && (
              <Field label="Misst dieser Zähler das ganze Haus oder einen Teil?" hint={SCOPE_HELP}>
                <select value={meterForm.scope} onChange={(e) => setMeterForm({ ...meterForm, scope: e.target.value === 'common' ? 'common' : 'property' })}>
                  {SCOPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
            )}
            <label className="field">
              Sparte
              <select value={meterForm.type} onChange={(e) => setMeterForm(withMeterType(meterForm, e.target.value as MeterType))}>
                {meterTypeChoices(meterForm.unitId, units, meterForm.type).map((t) => (
                  <option key={t} value={t}>{meterTypeOptionLabel(t)}</option>
                ))}
              </select>
              {meterTypeHint(meterForm.type) && <small className="muted">{meterTypeHint(meterForm.type)}</small>}
              {marketLocationDropped(meterForm) && <small className="muted"><strong>{marketLocationDropped(meterForm)}</strong></small>}
              {meterForm.unitId && meterTypeChoices(meterForm.unitId, units, meterForm.type).length < 6 && (
                <small className="muted">An einer Wohnung mit Zimmern hängen nur Zähler für Kaltwasser, Strom und Sonstiges; Wärme, Warmwasser und Heizkostenverteiler gehören an das Zimmer.</small>
              )}
            </label>
            <Field label="Zählernummer" width="m">
              <input value={meterForm.meterNumber} onChange={(e) => setMeterForm({ ...meterForm, meterNumber: e.target.value })} />
            </Field>
            {/* #1263: nur beim Strom; beim Zählerwechsel bleibt sie, denn der Wechsel ist eine Ablesung am selben Zähler */}
            {meterForm.type === 'strom' && (
              <Field
                label={<Term id="marketLocation">Marktlokation</Term>}
                width="m"
                hint={marketLocationHint(meterForm)
                  ? <strong>{marketLocationHint(meterForm)}</strong>
                  : 'Freiwillig. Elf Ziffern, sie steht auf der Stromrechnung und bleibt beim Zählerwechsel. Die Abrechnung nutzt sie nicht.'}
              >
                <input value={meterForm.marketLocation} inputMode="numeric" onChange={(e) => setMeterForm({ ...meterForm, marketLocation: e.target.value })} />
              </Field>
            )}
            {/* #342: bei Wasser, Wärme und Strom eine Auswahl, denn Mietfuchs rechnet diese Einheiten ineinander um. */}
            <Field label={<Term id="meterUnit">Einheit</Term>} required={hasKnownUnits(meterForm.type)} hint={meterUnitHint(meterForm) || undefined} {...meterErrors.field('unit')}>
              {hasKnownUnits(meterForm.type)
                ? (
                  <select value={meterForm.unit} onChange={(e) => setMeterForm({ ...meterForm, unit: e.target.value, unitDropped: '', unitPrefilled: false })}>
                    {/* Durchsicht von #342, S2 und S6: ohne Einheit „Bitte wählen“ statt einer still eingesetzten Vorgabe. */}
                    {meterForm.unit === '' && <option value="">Bitte wählen</option>}
                    {meterUnitOptions(meterForm.type, meterForm.unit).map((u) => <option key={u} value={u}>{u}</option>)}
                  </select>
                )
                : <input value={meterForm.unit} placeholder={meterForm.type === 'sonstig' ? FREE_UNIT_PLACEHOLDER : undefined} onChange={(e) => setMeterForm({ ...meterForm, unit: e.target.value, unitPrefilled: false })} />}
            </Field>
            {/* #1023: zwei Tarife, nur beim Strom */}
            {meterForm.type === 'strom' && (
              <Field label={<Term id="twoTariffs">Tarife</Term>} hint={asksTariffReason(meterForm) ? undefined : TARIFF_HELP} {...(asksTariffReason(meterForm) ? {} : meterErrors.field('twoTariffs'))}>
                <select value={meterForm.twoTariffs ? 'two' : 'one'} onChange={(e) => { meterErrors.clearField('twoTariffs'); setMeterForm({ ...meterForm, twoTariffs: e.target.value === 'two' }) }}>
                  <option value="one">ein Tarif</option>
                  <option value="two">zwei Tarife (HT und NT)</option>
                </select>
              </Field>
            )}
            {asksTariffReason(meterForm) && (
              <Field
                label="Was hat sich geändert?"
                hint={TARIFF_REASON_HINT[meterForm.tariffReason]}
                {...meterErrors.field('twoTariffs')}
              >
                <select value={meterForm.tariffReason} onChange={(e) => { meterErrors.clearField('twoTariffs'); setMeterForm({ ...meterForm, tariffReason: TARIFF_REASON_OPTIONS.find((o) => o.value === e.target.value)?.value ?? 'replaced' }) }}>
                  {TARIFF_REASON_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
            )}
            {asksTariffReason(meterForm) && meterForm.tariffReason === 'highOnly' && (
              <Field label={`Stand NT am ${fmtDate(latestReading(readings.filter((r) => r.meterId === meterForm.id))?.date ?? '')}`} required className="w-full" hint={lastLowHint(latestReading(readings.filter((r) => r.meterId === meterForm.id)) ?? undefined)} {...meterErrors.field('lastLow')}>
                <input value={meterForm.lastLow} inputMode="decimal" onChange={(e) => setMeterForm({ ...meterForm, lastLow: e.target.value })} />
              </Field>
            )}
            {asksTariffReason(meterForm) && meterForm.tariffReason === 'replaced' && meterForm.id && (
              <button type="button" className="btn small secondary" onClick={() => openTariffReplacement(meterForm.id ?? '')}>Zählerwechsel erfassen</button>
            )}
            {/* Heizung PR 12: Skala und Bewertungsfaktor des Heizkostenverteilers. */}
            {meterForm.type === 'hkv' && (
              <HcaFields
                form={meterForm.hca}
                onChange={(hca) => setMeterForm({ ...meterForm, hca })}
                // #723: Pflicht, außer das Gerät ist schon ohne Skala gespeichert; dann sagt der Hinweis, was fehlt.
                required={scaleRequired(meterForm)}
                hint={<>{meterScaleHint(meterForm) && <><strong>{meterScaleHint(meterForm)}</strong>{' '}</>}{SCALE_HELP}</>}
                field={meterErrors.field('hcaScale')}
                factorField={meterErrors.field('hcaFactor')}
              />
            )}
            {heatingRoleOptions(meterForm, plants.length > 0).length > 0 && (
              <label className="field">
                Gehört zur Heizanlage?
                <select value={heatingRoleOptions(meterForm, true).includes(meterForm.heatingRole as HeatingRole) ? meterForm.heatingRole : ''} onChange={(e) => setMeterForm(withHeatingRole(meterForm, e.target.value as HeatingRole | '', plants))}>
                  <option value="">Nein</option>
                  {heatingRoleOptions(meterForm, true).map((r) => <option key={r} value={r}>{heatingRoleLabel(meterForm, r)}</option>)}
                </select>
                <small className="muted">{HEATING_ROLE_HELP}</small>
              </label>
            )}
            {!meterForm.unitId && meterForm.heatingRole !== '' && plantOptions(plants).length > 0 && (
              <Field label="Heizanlage" required {...meterErrors.field('heatingPlantId')}>
                <select value={meterForm.heatingPlantId} onChange={(e) => setMeterForm(withHeatingPlant(meterForm, e.target.value, plants))}>
                  <option value="">Bitte wählen</option>
                  {plantOptions(plants).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
            )}
            {asksRemote(meterForm, plants.length > 0) && (
              <>
                <label className="field">
                  Aus der Ferne ablesbar?
                  <select value={meterForm.remote} onChange={(e) => setMeterForm({ ...meterForm, remote: e.target.value as RemoteAnswer })}>
                    <option value="">Weiß ich nicht</option>
                    <option value="yes">Ja</option>
                    <option value="no">Nein</option>
                  </select>
                </label>
              </>
            )}
            {/* Bei jedem Zähler (Systemprüfung): Ab dem Einbau verlangt die Ampel „Zählerstände“ Ablesungen. */}
            <label className="field">
              Eingebaut am
              <input type="date" value={meterForm.installedOn} onChange={(e) => setMeterForm({ ...meterForm, installedOn: e.target.value })} />
              <small className="muted">{asksRemote(meterForm, plants.length > 0) ? REMOTE_RULE_TEXT : INSTALLED_ON_HINT}</small>
            </label>
            {asksCalibration(meterForm) && (
              <>
                <YearField
                  label="Geeicht bis Ende (Jahr)"
                  hint={<>Die <Term id="meterCalibration">Eichfrist</Term> endet mit dem Ende dieses Jahres. Hat der Messdienst sie im Stichprobenverfahren verlängern lassen (§ 35 MessEV), tragen Sie das verlängerte Jahr ein.</>}
                  value={meterForm.calibratedUntil}
                  onChange={(calibratedUntil) => setMeterForm({ ...meterForm, calibratedUntil })}
                  {...meterErrors.field('calibratedUntil')}
                />
                <label className="field">
                  Jahreszahl auf dem Zähler (etwa „M22“ oder die Jahresangabe der Eichmarke)
                  <input value={markedYear} onChange={(e) => setMarkedYear(e.target.value)} placeholder="z. B. M22" />
                  <small className="muted">{MARKED_YEAR_HINT}</small>
                  {markedYear.trim() !== '' && (() => {
                    const s = calibrationSuggestion(meterForm.type, markedYear)
                    return 'reason' in s
                      ? <small className="muted">{s.reason}</small>
                      : (
                        <small>
                          {s.text}{' '}
                          <button type="button" className="btn small secondary" onClick={() => setMeterForm({ ...meterForm, calibratedUntil: String(s.year) })}>Übernehmen</button>
                          <br />
                          <span className="muted">{CALIBRATION_MARK_HELP}</span>
                        </small>
                      )
                  })()}
                </label>
              </>
            )}
          </div>
        </Drawer>
      )}
    </>
  )
}

// Der letzte Stand des Zählers als Anhalt im Fenster „Ablesung anlegen“ (Durchsicht K1): Die Liste dahinter ist verdeckt.
export function lastReadingText(meter: Pick<Meter, 'id' | 'unit'>, readings: readonly Reading[]): string | undefined {
  const last = latestReading(readings.filter((r) => r.meterId === meter.id))
  if (!last) return undefined
  return `Letzter Stand: ${standText(last, meter.unit)} am ${fmtDate(last.date)}`
}

function FragmentRow(props: {
  meter: Meter
  // #1051: passt der Zähler nicht zu Suche oder Filter, sind seine Zeilen ausgeblendet (nicht ausgehängt)
  hidden: boolean
  focused?: boolean
  cons?: Consumption
  // Der Satz zur Lücke im Zeitraum, nur an einem Zähler, den das Cockpit meldet (#693).
  gap: string | null
  open: boolean
  readings: Reading[]
  unitName: string
  // Der Zeitraum im Spaltenkopf „Verbrauch …“, am Handy an der Zelle (data-label)
  consumptionLabel: string
  onToggle: () => void
  onEdit: () => void
  onNewReading: () => void
  onEditReading: (r: Reading) => void
  onDeleteReading: (r: Reading) => void
  onSaved: () => void
}) {
  const { meter: m, hidden, focused, cons, gap, open, readings, unitName, consumptionLabel, onToggle, onEdit, onNewReading, onEditReading, onDeleteReading, onSaved } = props
  const digits = readingDigits(readings)
  const panelId = useId()
  const hasNotices = (cons?.warnings.length ?? 0) > 0 || !!gap
  // Wie `rowProps` (useTableView.ts): Attribut und Klasse, denn `table.stacked tr` ist am Handy ein Raster
  const rowProps = (className?: string) => (hidden ? { hidden: true as const, className: className ? `${className} hidden` : 'hidden' } : className ? { className } : {})
  return (
    <>
      <tr {...rowProps(focused ? 'focus-target' : undefined)}>
        <td data-label="Zähler">
          {m.name}
          {m.meterNumber && <div className="muted">Nr. {m.meterNumber}</div>}
          {m.marketLocation && <div className="muted">Marktlokation {m.marketLocation}</div>}
          {hcaSummary(m) && <div className="muted">{hcaSummary(m)}</div>}
          {m.twoTariffs && <div className="muted">zwei Tarife (HT und NT)</div>}
          {m.calibratedUntil != null && <div className="muted">geeicht bis Ende {m.calibratedUntil}</div>}
        </td>
        <td data-label="Zuordnung">{unitName}</td>
        <td data-label="Sparte">{METER_TYPE_LABELS[m.type] ?? m.type}</td>
        <td className="num" data-label={`Verbrauch ${consumptionLabel}`}>
          {cons && cons.readingCount >= 2
            ? `${cons.consumption.toLocaleString('de-DE')}${m.unit ? ` ${m.unit}` : ''}`
            : <span className="muted">zu wenig Ablesungen</span>}
          {cons && cons.readingCount >= 2 && ratedText(m, cons.consumption) && <div className="muted">{ratedText(m, cons.consumption)}</div>}
          {cons?.tariffs && <div className="muted">{tariffNote({ value: cons.tariffs.high + cons.tariffs.low, lowValue: cons.tariffs.low })}</div>}
        </td>
        <td className="actions no-print">
          <DisclosureButton open={open} onToggle={onToggle} closedLabel={`Ablesungen (${readings.length})`} openLabel="Ablesungen schließen" controls={panelId} className="btn small secondary" />
          {' '}
          <button className="btn small secondary" aria-label={`Zähler bearbeiten: ${m.name}`} onClick={onEdit}>✎ Bearbeiten</button>
        </td>
      </tr>
      {/* Hinweise in eigener Zeile (Sichtprüfung Browserlauf, seit 0.20.0): Am Handy ist die erste Zelle der fette Titel
          der Karte links neben den Knöpfen (index.css, `table.stacked`); ein Hinweis darin stand fett in einer halben
          Spalte. In `tr.row-notices` steht er am Handy in voller Breite der Karte, am Rechner wie bisher unter dem Namen. */}
      {hasNotices && (
        <tr {...rowProps(focused ? 'row-notices focus-target' : 'row-notices')}>
          <td>
            {/* Die Stufe kommt aus der Meldung des Servers (Browserprüfung 0.16.0, M1): Eichfrist Warnung, Schätzung Hinweis. */}
            {/* Über den Baustein Notice (Durchsicht K3, S26): Stufe als Zeichen und Wort; ein Fehler steht ganz offen. */}
            {cons?.warnings.map((w, i) => {
              const n = cons.notices?.[i]
              return <CalcNotice key={i} notice={{ code: n?.code ?? 'legacy', level: n?.level ?? 'error', title: n?.title ?? '', text: w }} />
            })}
            {/* #693: derselbe Satz und dieselbe Stufe wie die Cockpit-Zeile „Zählerstände“ (rot, also Fehler, notices.ts) und
                nur an den Zählern, die sie meldet (meterCheck.ts), mit dem Weg zur neuen Ablesung. */}
            {/* Aufgeklappt steht „+ Ablesung anlegen“ schon im Kopf der Ablesungen darunter: kein zweiter Knopf (#991) */}
            {gap && <NoticeBox level="error" title="Zeitraum nicht durch Ablesungen gedeckt" action={gap} fix={open ? undefined : { label: '+ Ablesung anlegen', onClick: onNewReading }} />}
          </td>
          <td colSpan={4}></td>
        </tr>
      )}
      {open && (
        <tr id={panelId} {...rowProps()}>
          <td colSpan={5} className="stack reading-panel">
            {/* Die Listenaktion steht oben rechts im Kopf der Liste (#346 Schritt 7b), vorher unter ihr. */}
            <CardHeader level={3} title={`Ablesungen ${m.name}`} aside={<button className="btn small secondary" onClick={onNewReading}>+ Ablesung anlegen</button>} />
            {readings.length > 0 && (
              <Table>
                <thead>
                  <tr>
                    <th>Datum</th>
                    <th className="num">Stand{m.unit ? ` (${m.unit})` : ''}</th>
                    <th>Hinweis</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {readings.map((r) => (
                    <tr key={r.id}>
                      <td>{fmtDate(r.date)}</td>
                      <td className="num">
                        {readingText(r.value, digits)}
                        {tariffNote(r) && <div className="muted">{tariffNote(r)}</div>}
                        {r.replacement && !isTariffSwitch(r) && <div className="muted">{isCutoffReading(m.type, r) ? 'Stichtagswert' : 'Endstand alt'}: {oldEndText(r.oldEndValue, digits)}{r.oldEndValue != null && r.oldEndLowValue != null && ` (${tariffNote({ value: r.oldEndValue, lowValue: r.oldEndLowValue })})`}</div>}
                      </td>
                      <td className="muted">
                        {r.replacement && <span className="badge gray">{isCutoffReading(m.type, r) ? 'Stichtag' : isTariffSwitch(r) ? TARIFF_SWITCH_LABEL : 'Zählerwechsel'}</span>}
                        {r.estimated && <span className="badge amber">geschätzt</span>} {r.note}
                        {r.estimated && r.estimateReason && <div>Begründung: {r.estimateReason}</div>}
                      </td>
                      <td className="actions">
                        {/* Ein Stichtagswert hat sein eigenes Formular unter der Liste; das allgemeine Fenster passt nicht zu ihm. */}
                        {!isCutoffReading(m.type, r) && <button className="btn small secondary" aria-label={`Ablesung bearbeiten: ${fmtDate(r.date)}`} onClick={() => onEditReading(r)}>✎ Bearbeiten</button>}
                        {/* Gelöscht wird im Fenster „Ablesung bearbeiten“ (#991); der Stichtagswert hat keins und behält den Knopf */}
                        {isCutoffReading(m.type, r) && <button className="btn small ghost danger-ghost" aria-label={`Ablesung löschen: ${fmtDate(r.date)}`} onClick={() => onDeleteReading(r)}>Löschen …</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
            {readings.length === 0 && <p className="muted">Noch keine Ablesung für diesen Zähler.</p>}
            {m.type === 'hkv' && <CutoffReadingForm meterId={m.id} onSaved={onSaved} />}
          </td>
        </tr>
      )}
    </>
  )
}
