// Das Formular eines Zählers, ohne DOM prüfbar (meterForm.test.ts).
import { billingEnergy } from '../../shared/heatDelivery.ts'
import type { HcaScale, HeatingPlant, HeatingRole, Meter, MeterType, Reading } from './types'
import { EMPTY_HCA_FIELDS, hcaFieldsBody, hcaFieldsOf, type HcaFieldsForm } from './hcaForm'
import { hkvRemoteReadingNewDevices, hkvRemoteReadingRetrofit } from '../../shared/law/heizkostenv.ts'
import { germanDate, LAW_AS_OF, onlyVersion, valueAt } from '../../shared/law/register.ts'
import { dayBefore } from '../../shared/time/day.ts'
import { calibrationEnd } from '../../shared/calibration.ts'
import { CALIBRATION_AMENDED_ON } from '../../shared/law/messev.ts'
import { hasKnownUnits, knownUnit, meterUnitOptions, unitKey, unitLabel, unitProblem } from '../../shared/meterUnits.ts'
import { METER_TYPE_LABELS } from '../../shared/wording.ts'
import { marketLocationProblem, normalizeMarketLocation } from '../../shared/marketLocation.ts'
import type { Unit } from './types'
import { APARTMENT_METER_TYPES, DELETE_UNDO, flatIdsWithRooms } from './unitForm'
import type { Problem } from './formProblems'
import { parseQuantity } from './costForm'
import { parseYearText } from './yearText'
import { YEAR_MAX, YEAR_MIN } from './monthText'

// Die Auswahl der Einheit (#342): bekannte Einheiten der Sparte und eine gespeicherte unbekannte.
export { hasKnownUnits, meterUnitOptions }

// Fernablesbar? Leer heißt „weiß ich nicht“.
export type RemoteAnswer = '' | 'yes' | 'no'

export type MeterForm = {
  id?: string
  // #1022: Die Einheit hat Mietfuchs vorbelegt (m³ am Gaszähler), sie ist eine Vorgabe und keine Angabe des Nutzers
  unitPrefilled?: boolean
  name: string
  unitId: string
  type: MeterType
  meterNumber: string
  // #1263: nur beim Strom; nach einem Spartenwechsel bleibt der Text im Formular, gesendet wird er nicht
  marketLocation: string
  unit: string
  // Die gespeicherte Einheit (#342): Eine unbekannte, die unverändert bleibt, hindert das Speichern nicht.
  keptUnit: string
  // Die Einheit, die ein Spartenwechsel geleert hat, weil die neue Sparte sie nicht kennt (Durchsicht von #342, S6);
  // für den Hinweis am Feld. Leer, wenn nichts geleert wurde.
  unitDropped: string
  // Die gespeicherte Sparte (Durchsicht S-N1): Nach einem Wechsel lässt sich ein Zähler ohne Einheit nicht leer speichern.
  keptType: MeterType | ''
  // Heizung PR 4: Rolle an der Heizanlage (nur ohne Wohnung), Fernablesbarkeit und Einbau.
  heatingRole: HeatingRole | ''
  // Die gespeicherte Rolle (Durchsicht M1): Sie bleibt wählbar, auch wenn die Sparte sie nicht mehr
  // anbietet, und fällt erst bei einem Spartenwechsel weg.
  keptRole: HeatingRole | ''
  remote: RemoteAnswer
  installedOn: string
  // Heizung PR 9: die gewählte Heizanlage, wenn das Objekt mehrere hat.
  heatingPlantId: string
  // Heizung PR 12: Skala und Bewertungsfaktor, nur beim Heizkostenverteiler.
  hca: HcaFieldsForm
  // Die gespeicherte Skala (#723): Ein ohne Skala gespeicherter Heizkostenverteiler bleibt speicherbar, wie er ist.
  keptScale: HcaScale | ''
  // Heizung PR 21: geeicht bis Ende dieses Jahres; leer heißt „nicht angegeben“.
  calibratedUntil: string
  // #98: Was ein Zähler ohne Wohnung misst: das ganze Haus (Hauptzähler, wie bisher) oder einen Teil davon.
  scope: 'property' | 'common'
  // #1023: zwei Tarife, nur beim Strom; `keptTwoTariffs` ist die gespeicherte Angabe, `hasReadings` ob es schon Stände gibt
  twoTariffs: boolean
  keptTwoTariffs: boolean
  hasReadings: boolean
  // Warum ein Zähler mit Ständen zwei Tarife bekommt: Er wurde getauscht (dann gehört ein Zählerwechsel dazu), oder die
  // bisherigen Stände sind schon die Summe aus HT und NT. Voreingestellt ist die sichere Seite.
  tariffReason: 'replaced' | 'sum' | 'highOnly'
  // Bei `highOnly`: der Stand NT am Tag des letzten alten Stands
  lastLow: string
}

// Die Einheit, die ein Zähler seiner Sparte nach meist zeigt (#142). Vorher stand für jede Sparte
// „m³“ im Feld, und ein Wärmezähler, bei dem niemand es änderte, zeigte seinen Verbrauch in m³.
// Bei „Sonstiges“ gibt es keine sinnvolle Vorgabe; dann bleibt das Feld leer statt falsch.
const DEFAULT_UNITS: Record<MeterType, string> = { kaltwasser: 'm³', warmwasser: 'm³', waerme: 'kWh', hkv: 'Einheiten', strom: 'kWh', sonstig: '' }
export const defaultMeterUnit = (type: MeterType): string => DEFAULT_UNITS[type]

// Sparte wechseln: Stand im Feld noch die Vorgabe der bisherigen Sparte (oder nichts), wandert sie
// mit. Eine selbst eingetragene Einheit bleibt, sie ist eine Angabe. Nur bei einem neuen Zähler:
// Bei einem bestehenden ist die Einheit gespeichert und gehört zu seinen Ablesungen.
export function withMeterType(form: MeterForm, type: MeterType): MeterForm {
  if (type !== form.type) {
    // Mit der Sparte fällt eine Rolle weg, die die neue nicht anbietet (Durchsicht M1).
    const roles = rolesForType(type)
    form = { ...form, keptRole: '', heatingRole: form.heatingRole !== '' && roles.includes(form.heatingRole) ? form.heatingRole : '' }
  }
  // Eine vorbelegte Einheit (#1022) wandert wie eine Vorgabe (Durchsicht #1022, Soll 1)
  const prefilled = form.unitPrefilled === true && form.unit === 'm³'
  form = { ...form, unitPrefilled: false }
  const unit = prefilled ? '' : form.unit.trim()
  // Durchsicht von #342, S6: Eine Einheit, die die neue Sparte nicht kennt (l bei Wärme), bleibt nicht still stehen und
  // wird auch nicht still eine Vorgabe. Die Auswahl steht auf „Bitte wählen“, und ein Hinweis nennt die geleerte Einheit.
  const impossible = unit !== '' && hasKnownUnits(type) && knownUnit(type, unit) === null
  if (form.id) return impossible ? { ...form, type, unit: '', unitDropped: unit } : { ...form, type, unitDropped: '' }
  // Bei einem neuen Zähler wandert die Vorgabe der bisherigen Sparte (oder nichts) mit (#142).
  if (unit === '' || unit === defaultMeterUnit(form.type)) return { ...form, type, unit: defaultMeterUnit(type), unitDropped: '' }
  return impossible ? { ...form, type, unit: '', unitDropped: unit } : { ...form, type, unitDropped: '' }
}

// #1022: Gaszähler zählen meist in m³ (der Versorger rechnet sie mit Zustandszahl und Brennwert in kWh um). Wird ein
// neuer Zähler „Sonstiges“ ohne Einheit Versorgungszähler einer Gasheizung, steht m³ im Feld. Die Anlage ist die einzige
// des Objekts oder die gewählte. Eine eingetragene Einheit und ein bestehender Zähler bleiben, wie sie sind.
// Bei Contracting bezieht der Vermieter Wärme, nicht Gas: Es zählt `billingEnergy` (shared/heatDelivery.ts).
type PlantEnergy = Pick<HeatingPlant, 'id' | 'energy'> & { contracting?: boolean }
// Passt sie nicht mehr (Rolle zurück, Anlage ohne Gas), fällt eine vorbelegte Einheit wieder weg; eine eingetragene bleibt.
function withGasUnit(form: MeterForm, plants: readonly PlantEnergy[]): MeterForm {
  const plant = plants.length === 1 ? plants[0] : plants.find((p) => p.id === form.heatingPlantId)
  const fits = !form.id && form.type === 'sonstig' && form.heatingRole === 'supply' && plant !== undefined && billingEnergy(plant) === 'gas'
  if (form.unitPrefilled === true && form.unit === 'm³') return fits ? form : { ...form, unit: '', unitPrefilled: false }
  return fits && form.unit.trim() === '' ? { ...form, unit: 'm³', unitPrefilled: true } : form
}
export const withHeatingRole = (form: MeterForm, heatingRole: HeatingRole | '', plants: readonly PlantEnergy[]): MeterForm =>
  withGasUnit({ ...form, heatingRole }, plants)
export const withHeatingPlant = (form: MeterForm, heatingPlantId: string, plants: readonly PlantEnergy[]): MeterForm =>
  withGasUnit({ ...form, heatingPlantId }, plants)

// Der Hinweis am Feld Einheit (Durchsicht von #342, S2 und S6), oder null.
export function meterUnitHint(form: Pick<MeterForm, 'id' | 'type' | 'unit' | 'unitDropped'>): string | null {
  if (!hasKnownUnits(form.type) || form.unit.trim() !== '') return null
  if (form.unitDropped) return `„${form.unitDropped}“ ist für ${METER_TYPE_LABELS[form.type]} keine Einheit. Bitte wählen Sie die Einheit, die der Zähler zeigt.`
  return form.id ? 'Für diesen Zähler ist keine Einheit gespeichert. Bitte wählen Sie die Einheit, die er zeigt.' : 'Bitte wählen Sie die Einheit, die der Zähler zeigt.'
}

// #1263: Unstimmig ist nur ein Hinweis, gespeichert wird trotzdem.
export function marketLocationHint(form: Pick<MeterForm, 'marketLocation'>): string | null {
  const problem = marketLocationProblem(form.marketLocation)
  return problem === null ? null : `${problem} Bitte vergleichen Sie die Nummer mit der Stromrechnung. Speichern können Sie trotzdem.`
}
// Der Satz unter der Sparte, wenn mit ihr die Marktlokation wegfällt.
export function marketLocationDropped(form: Pick<MeterForm, 'marketLocation' | 'type'>): string | null {
  const text = normalizeMarketLocation(form.marketLocation)
  return form.type === 'strom' || text === '' ? null : `Die Marktlokation ${text} gibt es nur am Stromzähler; beim Speichern fällt sie weg.`
}

export const emptyMeterForm = (): MeterForm => ({
  name: '', unitId: '', type: 'kaltwasser', meterNumber: '', marketLocation: '', unit: defaultMeterUnit('kaltwasser'), keptUnit: '', unitDropped: '', keptType: '', heatingRole: '', keptRole: '', remote: '', installedOn: '', heatingPlantId: '', hca: EMPTY_HCA_FIELDS, keptScale: '', calibratedUntil: '', scope: 'property',
  twoTariffs: false, keptTwoTariffs: false, hasReadings: false, tariffReason: 'replaced', lastLow: '',
})

export const meterToForm = (m: Meter, hasReadings = false): MeterForm => ({
  id: m.id,
  name: m.name,
  unitId: m.unitId ?? '',
  type: m.type,
  meterNumber: m.meterNumber ?? '',
  marketLocation: m.marketLocation ?? '',
  // In der bekannten Schreibweise (#342), damit der Wert in der Auswahl steht („m3“ wird „m³“). Leer gespeichert
  // bleibt leer (Durchsicht S2): Die Auswahl zeigt „Bitte wählen“, und still „kWh“ einzusetzen hieße raten.
  unit: unitLabel(m.type, m.unit),
  keptUnit: m.unit,
  unitDropped: '',
  keptType: m.type,
  heatingRole: m.heatingRole ?? '',
  keptRole: m.unitId === null && m.heatingRole ? m.heatingRole : '',
  remote: m.remoteReadable === true ? 'yes' : m.remoteReadable === false ? 'no' : '',
  installedOn: m.installedOn ?? '',
  heatingPlantId: m.heatingPlantId ?? '',
  hca: hcaFieldsOf(m),
  keptScale: m.type === 'hkv' ? (m.hcaScale ?? '') : '',
  calibratedUntil: m.calibratedUntil == null ? '' : String(m.calibratedUntil),
  scope: m.scope === 'common' ? 'common' : 'property',
  twoTariffs: m.twoTariffs === true,
  keptTwoTariffs: m.twoTariffs === true,
  hasReadings,
  tariffReason: 'replaced',
  lastLow: '',
})

// Zwei Tarife (#1023): Ein Zähler mit Ständen wird nicht still umgestellt, sonst zählte der erste Stand des neuen Geräts
// gegen den letzten des alten. Dieselbe Regel wie `guardTwoTariffs` am Server.
export const asksTariffReason = (form: Pick<MeterForm, 'type' | 'twoTariffs' | 'keptTwoTariffs' | 'hasReadings'>): boolean =>
  form.type === 'strom' && form.twoTariffs && !form.keptTwoTariffs && form.hasReadings
export const TARIFF_REPLACED_TEXT = 'Ein getauschter Zähler braucht einen Zählerwechsel mit dem Endstand des alten Zählers. Dabei stellen Sie ihn auf zwei Tarife um.'
export const TARIFF_REASON_OPTIONS: { value: MeterForm['tariffReason']; label: string }[] = [
  { value: 'replaced', label: 'Der Zähler wurde getauscht' },
  { value: 'sum', label: 'Derselbe Zähler, die bisherigen Stände sind die Summe aus HT und NT' },
  { value: 'highOnly', label: 'Derselbe Zähler, bisher wurde nur HT abgelesen' },
]
export const TARIFF_REASON_HINT: Record<MeterForm['tariffReason'], string> = {
  replaced: TARIFF_REPLACED_TEXT,
  sum: 'Nur wählen, wenn das Gerät dasselbe geblieben ist. Mietfuchs rechnet dann von der letzten Summe zur nächsten weiter.',
  highOnly: 'Bis zum letzten alten Stand zählt wie bisher nur HT, danach HT und NT. Dieser Stand heißt in der Liste dann „Umstellung auf zwei Tarife“.',
}
export const LAST_LOW_HINT = 'Er steht meist auf der Stromrechnung zu diesem Tag. Kennen Sie ihn nicht, lassen Sie den Zähler noch bei einem Tarif und erfassen eine Ablesung von heute mit dem Stand HT. Stellen Sie danach um und tragen hier den Stand NT von heute ein.'

// Der Stand NT kommt an den letzten Stand. Ist der ein Zählerwechsel, fehlte NT am alten Zähler, falls schon er zwei Tarife hatte.
export const lastLowHint = (last: Pick<Reading, 'date' | 'replacement'> | undefined): string =>
  last?.replacement !== true ? LAST_LOW_HINT
    : `${LAST_LOW_HINT} Am ${germanDate(last.date)} steht ein Zählerwechsel. Hatte schon der alte Zähler zwei Tarife, fehlte sein Verbrauch in NT: Notieren und löschen Sie dann zuerst diese Ablesung, stellen Sie mit dem Stand NT der Ablesung davor um und erfassen Sie den Zählerwechsel neu, mit HT und NT auch beim Endstand.`

// #98: Die Frage „Misst dieser Zähler das ganze Haus oder einen Teil?“ nur bei einem Zähler ohne Wohnung, der nicht zur
// Heizanlage gehört (der Server nimmt `common` nur dann an), und nur in den Sparten mit Bezugszähler (Kaltwasser, Strom,
// „Sonstiges“); Wärme und Warmwasser verteilt die Heizkostenabrechnung. Ein gespeichertes `common` bleibt gefragt, damit
// die Auswahl zeigt, was gesendet wird.
const SCOPE_TYPES: readonly MeterType[] = ['kaltwasser', 'strom', 'sonstig']
export const asksScope = (form: Pick<MeterForm, 'unitId' | 'heatingRole' | 'type'> & Partial<Pick<MeterForm, 'scope'>>): boolean =>
  !form.unitId && form.heatingRole === '' && form.type !== 'hkv' && (SCOPE_TYPES.includes(form.type) || form.scope === 'common')
export const SCOPE_OPTIONS: { value: MeterForm['scope']; label: string }[] = [
  { value: 'property', label: 'das ganze Haus (Hauptzähler)' },
  { value: 'common', label: 'einen Teil des Hauses' },
]
// Ein Zähler ohne Wohnung, wie er in der Zuordnung und in der Zählerliste heißt (Browserprüfung 0.16.0, S3): Misst er
// einen Teil des Hauses, ist er kein Hauptzähler, und die Zuordnung darf das nicht behaupten. Maßgeblich ist, was
// `meterBody` mit leerer Zuordnung senden würde.
export function houseLabel(form: Pick<MeterForm, 'heatingRole' | 'type' | 'scope'>): string {
  return form.scope === 'common' && asksScope({ ...form, unitId: '' }) ? 'Haus (Teil des Hauses)' : 'Haus (Hauptzähler)'
}
export const SCOPE_HELP = 'Einen Teil des Hauses misst etwa der Allgemeinstromzähler, ein Gartenwasserzähler oder der Zähler einer Wohngemeinschaft, deren Zimmer einzeln vermietet sind. Ein Zähler für einen Teil des Hauses zählt nie als Hauptzähler; Sie wählen ihn bei einer Kostenposition als Bezugs- oder Zwischenzähler.'

export const HEATING_ROLE_LABELS: Record<HeatingRole, string> = {
  supply: 'Versorgungszähler der Heizanlage (etwa der Gaszähler)',
  dhwHeat: 'Wärmezähler für das Warmwasser an der Heizanlage',
  totalHeat: 'Gesamtwärmezähler an der Heizanlage',
}

// Welche Rolle an der Heizanlage ein Zähler des Hauses (ohne Wohnung) haben kann (Sichtprüfung E19).
// Versorgungszähler ist, was Brennstoff oder Energie zuführt: Gas oder Öl (Sparte „Sonstiges“),
// Strom einer Wärmepumpe, Fernwärme. Die Wärmezähler der Anlage haben die Sparte „Wärme“, wie der
// Server verlangt. Ein Wasserzähler hat keine Rolle; dort fragt das Formular nicht.
const rolesForType = (type: MeterType): HeatingRole[] =>
  type === 'waerme' ? ['supply', 'dhwHeat', 'totalHeat'] : type === 'sonstig' || type === 'strom' ? ['supply'] : []

// Eine gespeicherte Rolle, die die Sparte nicht anbietet, steht dazu (Durchsicht M1): Sie fiele sonst
// beim nächsten Speichern weg, und die Berechnung läse den Zähler als Hauptzähler des Hauses.
export function heatingRoleOptions(form: Pick<MeterForm, 'unitId' | 'type'> & Partial<Pick<MeterForm, 'keptRole'>>, hasPlant: boolean): HeatingRole[] {
  if (!hasPlant || form.unitId) return []
  const roles = rolesForType(form.type)
  return form.keptRole && !roles.includes(form.keptRole) ? [...roles, form.keptRole] : roles
}

export function heatingRoleLabel(form: Pick<MeterForm, 'type'>, role: HeatingRole): string {
  if (!rolesForType(form.type).includes(role)) return `bisher: ${HEATING_ROLE_LABELS[role]}`
  // #705: je Sparte ihr Beispiel. Unter „Wärme“ stand sonst „etwa der Gaszähler“ direkt unter dem Satz, dass er dort nicht hingehört.
  if (role === 'supply' && form.type === 'waerme') return 'Versorgungszähler der Heizanlage (etwa der Fernwärmezähler)'
  if (role === 'supply' && form.type === 'strom') return 'Versorgungszähler der Heizanlage (etwa der Stromzähler der Wärmepumpe)'
  return HEATING_ROLE_LABELS[role]
}

export const HEATING_ROLE_HELP = 'Ein Zähler der Heizanlage zählt nicht als Hauptzähler des Hauses; Mietfuchs ordnet ihn den Heizkosten zu. Wählen Sie „Nein“, wenn er nicht die Heizanlage versorgt.'

// Fernablesbarkeit und Einbau fragt das Formular nur bei Geräten, die § 5 HeizkostenV erfasst:
// Wärme- und Warmwasserzähler und Heizkostenverteiler der Wohnungen, dazu die Wärmezähler der
// Heizanlage. Der Gaszähler gehört dem Versorger.
// Gefragt wird erst, wenn das Objekt eine Heizanlage hat (Durchsicht von #230, M1): Ohne Anlage
// rechnet Mietfuchs mit diesen Angaben nichts, und mit einer später angelegten Anlage änderten sie
// still die Hinweise der Abrechnung.
export function asksRemote(form: MeterForm, hasPlant: boolean): boolean {
  if (!hasPlant) return false
  if (form.unitId) return form.type === 'waerme' || form.type === 'warmwasser' || form.type === 'hkv'
  return form.type === 'waerme' && (form.heatingRole === 'dhwHeat' || form.heatingRole === 'totalHeat')
}

export type MeterBody = {
  name: string
  unitId: string | null
  type: MeterType
  meterNumber: string | null
  marketLocation: string | null
  unit: string
  heatingPlantId: string | null
  heatingRole: HeatingRole | null
  // Fehlen ohne Heizanlage im Rumpf: Eine gespeicherte Angabe bleibt dann, wie sie ist.
  remoteReadable?: boolean | null
  installedOn?: string | null
  // Heizung PR 12: bei jeder anderen Sparte `null`, sonst lehnte der Server ab.
  hcaScale: HcaScale | null
  ratingFactor: number | null
  // Heizung PR 21: bei jeder Sparte, auch ohne Heizanlage; beim Heizkostenverteiler immer `null`.
  calibratedUntil: number | null
  // #98: `common` nur, wo gefragt wird (`asksScope`); sonst `null`, der Hauptzähler bzw. ein Zähler einer Wohnung.
  scope: 'common' | null
  // #1023: nur im Rumpf, wenn der Zähler zwei Tarife hat oder hatte
  twoTariffs?: boolean
  readingsAreSum?: true
  lastLowValue?: number
}

// Der Hilfetext am Einbaudatum, mit den Stichtagen aus dem Register (Durchsicht von #230, M5).
// Der Hinweis am Feld „Eingebaut am“ bei einem Zähler, für den § 12 HeizkostenV nicht gefragt wird.
export const INSTALLED_ON_HINT = 'Freiwillig. Wurde der Zähler erst im Lauf eines Abrechnungszeitraums eingebaut, erwartet Mietfuchs Ablesungen erst ab diesem Tag.'
export const REMOTE_RULE_TEXT =
  `Für die Kürzung nach § 12 HeizkostenV: Geräte, die nach dem ${germanDate(valueAt(hkvRemoteReadingNewDevices, LAW_AS_OF).installedAfter)} ` +
  `eingebaut wurden, müssen ab dem Einbau aus der Ferne ablesbar sein, ältere ab dem ${germanDate(onlyVersion(hkvRemoteReadingRetrofit).validFrom ?? '')}.`

// Der Rumpf zum Speichern. `plantId`: die Heizanlage des Objekts, `null` ohne. Eine Zählernummer
// fehlt im Rumpf, wenn das Feld leer ist, wie bisher.
// Die Anlage eines Zählers mit Rolle an der Heizanlage (Heizung PR 9): bei einer Anlage diese, ab zwei
// die gewählte. Ohne Rolle gehört der Zähler zu keiner.
// Die Felder des Zählerformulars, an denen eine Meldung stehen kann (#346, Schritt 3).
export type MeterField = 'name' | 'unitId' | 'unit' | 'heatingPlantId' | 'calibratedUntil' | 'hcaScale' | 'hcaFactor' | 'twoTariffs' | 'lastLow'
// `problems` nennt alle Angaben auf einmal (#346, Schritt 3); `error`, `field` und `short` sind die erste davon.
type MeterError = { error: string; field?: MeterField; short?: string; problems: Problem<MeterField>[] }
const failed = (problems: Problem<MeterField>[]): MeterError => {
  const first = problems[0] ?? { text: '' }
  return { error: first.text, ...(first.field ? { field: first.field } : {}), ...(first.short ? { short: first.short } : {}), problems }
}

// #723: Die Skala eines Heizkostenverteilers ist Pflicht, denn ohne sie verteilt die eigene Heizkostenabrechnung nichts
// (`heating.hca-factor-missing`: die Heizkosten bleiben beim Vermieter). Wie bei der Einheit (#342) gilt das für ein neues
// Gerät, nach einem Wechsel der Sparte und für eine gespeicherte Skala, die geleert würde; ein Gerät, das schon ohne Skala
// gespeichert ist, bleibt speicherbar, wie es ist (krumm, nicht kaputt): Wer nur den Namen berichtigt, kennt die Skala
// vielleicht noch nicht, und zählen seine Ablesungen in einer abgeschlossenen Heizperiode, nimmt der Server keine an.
// Dieselbe Regel prüft der Server (`guardMeter`); die Ausnahme mit gespeichertem Faktor (S6) verlangt nur das Formular.
// Durchsicht von #723, S6: Ein Altbestand mit Faktor, aber ohne Skala, ist nicht „krumm, aber vollständig“: Ob der
// gespeicherte Faktor gilt, sagt erst die Skala. Beim Bearbeiten verlangt das Formular sie deshalb (der Faktor bleibt
// bis dahin, `hcaFieldsBody`). Ohne Skala gibt es kein Feld für den Faktor; ein Text im Feld kommt also aus dem Bestand.
const keptWithoutScale = (form: Pick<MeterForm, 'id' | 'keptType' | 'keptScale'>): boolean =>
  form.id !== undefined && form.keptType === 'hkv' && form.keptScale === ''
const keptFactorWithoutScale = (form: Pick<MeterForm, 'id' | 'type' | 'keptType' | 'keptScale' | 'hca'>): boolean =>
  form.type === 'hkv' && keptWithoutScale(form) && form.hca.factor.trim() !== ''
export const scaleRequired = (form: Pick<MeterForm, 'id' | 'type' | 'keptType' | 'keptScale' | 'hca'>): boolean =>
  form.type === 'hkv' && (!keptWithoutScale(form) || keptFactorWithoutScale(form))
export const SCALE_MISSING = 'Bitte wählen Sie die Skala des Heizkostenverteilers: Einheitsskala oder Produktskala.'
export const SCALE_MISSING_WITH_FACTOR =
  'Für dieses Gerät ist ein Bewertungsfaktor gespeichert, aber keine Skala. Bitte wählen Sie die Skala: Erst sie sagt, ob die Abrechnung den Ablesewert mit dem Faktor malnimmt (Einheitsskala) oder ob er im Wert schon enthalten ist (Produktskala). Ohne Skala verteilt die eigene Heizkostenabrechnung die Heizkosten nicht.'
// Der Hinweis am Feld für ein Gerät, das ohne Skala gespeichert ist, oder null: ohne Faktor darf es so bleiben, mit Faktor
// verlangt das Formular die Skala und sagt schon vor dem Speichern, warum.
export function meterScaleHint(form: Pick<MeterForm, 'id' | 'type' | 'keptType' | 'keptScale' | 'hca'>): string | null {
  if (form.type !== 'hkv' || form.hca.scale !== '') return null
  if (keptFactorWithoutScale(form)) return SCALE_MISSING_WITH_FACTOR
  if (scaleRequired(form)) return null
  return 'Für dieses Gerät ist keine Skala gespeichert. Ohne Skala verteilt die eigene Heizkostenabrechnung die Heizkosten nicht; bitte wählen Sie sie, sobald Sie sie kennen.'
}
// Die Erkennungshilfe am Feld (#723), auch für Vermieter ohne Messdienst. Sie nennt nur, was aus der Bedeutung der beiden
// Skalen folgt (Lexikon `heatCostAllocator`): Bei der Einheitsskala nimmt die Abrechnung den Ablesewert mit dem
// Bewertungsfaktor mal, bei der Produktskala ist er im Wert enthalten. Merkmale am Gerät nennt sie nicht; die sind je
// Hersteller verschieden und nirgends belegt.
export const SCALE_HELP =
  'Die Skala steht in der Montage- oder Bedienungsanleitung des Herstellers, im Ableseprotokoll oder in der Geräteliste eines Messdienstes, bei manchen Geräten auch auf dem Gerät. ' +
  'Ein Anhaltspunkt ist eine frühere Heizkostenabrechnung: Nennt sie je Gerät einen Bewertungsfaktor, mit dem der Ablesewert malgenommen wird, ist es die Einheitsskala; rechnet sie mit den abgelesenen Werten ohne Faktor, ist es die Produktskala. ' +
  'Ein Gerät mit anderem Faktor, etwa nach einem Tausch, legen Sie als neuen Zähler an.'

export function meterPlantId(form: Pick<MeterForm, 'unitId' | 'heatingRole' | 'heatingPlantId'>, plants: readonly { id: string }[]): { plantId: string | null } | MeterError {
  if (form.unitId || form.heatingRole === '') return { plantId: null }
  if (plants.length === 1) return { plantId: plants[0]?.id ?? null }
  if (plants.some((p) => p.id === form.heatingPlantId)) return { plantId: form.heatingPlantId }
  return plants.length === 0 ? { plantId: null } : failed([{ text: 'Bitte wählen Sie die Heizanlage, zu der der Zähler gehört.', field: 'heatingPlantId', short: 'Heizanlage fehlt' }])
}

// `hasPlant`: ob das Objekt eine Heizanlage hat. Nicht dasselbe wie `plantId`: Ein Zähler einer Wohnung gehört keiner
// Anlage (`plantId` null), fragt aber nach § 5 HeizkostenV, sobald es eine gibt (#804: die Antwort ging sonst nie mit).
// #881: `unitNoun`, wie die Seite die Einheiten nennt (`tenancyUnitWord` ohne Wahl: „Einheit“, sobald das Objekt
// Einheiten anderer Art hat, sonst „Wohnung“).
export function meterBody(form: MeterForm, plantId: string | null, hasPlant: boolean = plantId !== null, unitNoun = 'Wohnung'): { body: MeterBody } | MeterError {
  const problems: Problem<MeterField>[] = []
  if (!form.name.trim()) problems.push({ text: 'Bitte einen Namen für den Zähler angeben.', field: 'name', short: 'Name fehlt' })
  if (form.type === 'hkv' && !form.unitId) {
    problems.push({ text: `Ein Heizkostenverteiler sitzt an einem Heizkörper einer ${unitNoun}. Bitte wählen Sie die ${unitNoun}.`, field: 'unitId', short: `${unitNoun} fehlt` })
  }
  const role = form.heatingRole !== '' && heatingRoleOptions(form, plantId !== null).includes(form.heatingRole) ? form.heatingRole : null
  const asks = asksRemote({ ...form, heatingRole: role ?? '' }, hasPlant)
  const number = form.meterNumber.trim()
  const hca = hcaFieldsBody(form.type, form.hca)
  // Praxistest 0.22: am Feld des Faktors, nicht nur in der Sammelmeldung
  if ('error' in hca) problems.push({ text: hca.error, field: 'hcaFactor', short: 'Faktor prüfen' })
  if (scaleRequired(form) && form.hca.scale === '') problems.push({ text: keptFactorWithoutScale(form) ? SCALE_MISSING_WITH_FACTOR : SCALE_MISSING, field: 'hcaScale', short: 'Skala fehlt' })
  // #342: Eine neue oder geänderte Einheit muss die Sparte kennen; eine gespeicherte, die unverändert bleibt, nicht.
  const entered = form.unit.trim()
  // Bei Sparten mit Auswahl wird nur gespeichert, was gewählt ist (Durchsicht S2, S6). Ohne Wahl darf nur ein schon
  // leer gespeicherter Zähler bleiben, wie er ist; ohne Auswahl gilt wie bisher die Vorgabe der Sparte.
  if (entered === '' && hasKnownUnits(form.type) && (!form.id || form.keptUnit.trim() !== '' || form.unitDropped !== '' || form.type !== form.keptType)) {
    problems.push({ text: 'Bitte wählen Sie die Einheit, die der Zähler zeigt.', field: 'unit', short: 'Einheit fehlt' })
  }
  const unitText = entered || (hasKnownUnits(form.type) ? '' : defaultMeterUnit(form.type))
  const unitKept = form.keptUnit !== '' && unitKey(form.type, unitText) === unitKey(form.type, form.keptUnit)
  const unitRefused = unitKept || unitText === '' ? null : unitProblem(form.type, unitText)
  if (unitRefused !== null) problems.push({ text: unitRefused, field: 'unit', short: 'Einheit passt nicht zur Sparte' })
  // Dieselbe Regel wie das Jahresfeld (yearText.ts); der Satz nennt, woher das Eichjahr kommt.
  const until = parseYearText(form.calibratedUntil)
  if (asksCalibration(form) && until.kind === 'invalid') {
    // Vierstellig, aber außerhalb der Grenzen: Der Satz „vierstellig“ stimmte dann nicht (Durchsicht von #404).
    const outside = /^\d{4}$/.test(form.calibratedUntil.trim().replace(/\s*\.$/, ''))
    const text = outside
      ? `Das Eichjahr ${form.calibratedUntil.trim().replace(/\s*\.$/, '')} liegt außerhalb von ${YEAR_MIN} bis ${YEAR_MAX}. Bitte prüfen Sie es am Eichschein, oder lassen Sie das Feld leer.`
      : 'Bitte tragen Sie das Eichjahr vierstellig ein, so wie es der Messdienst oder der Eichschein nennt, oder lassen Sie das Feld leer.'
    problems.push({ text, field: 'calibratedUntil', short: until.short })
  }
  if (asksTariffReason(form) && form.tariffReason === 'replaced') problems.push({ text: `${TARIFF_REPLACED_TEXT} Klicken Sie dafür auf „Zählerwechsel erfassen“.`, field: 'twoTariffs', short: 'Zählerwechsel nötig' })
  const highOnly = asksTariffReason(form) && form.tariffReason === 'highOnly'
  const lastLow = highOnly ? parseQuantity(form.lastLow) : null
  if (highOnly && form.lastLow.trim() === '') problems.push({ text: 'Bitte tragen Sie den Stand NT am Tag der letzten Ablesung ein.', field: 'lastLow', short: 'Stand NT fehlt' })
  else if (highOnly && (lastLow === null || lastLow < 0)) problems.push({ text: 'Den Stand NT bitte als Zahl angeben, z. B. 1.234,5.', field: 'lastLow', short: 'Keine Zahl' })
  if (problems.length > 0 || 'error' in hca) return failed(problems)
  const twoTariffs = form.type === 'strom' && form.twoTariffs
  return {
    body: {
      name: form.name.trim(),
      unitId: form.unitId || null,
      type: form.type,
      // Leer als null, nicht weggelassen: Der Server übernimmt nur genannte Felder, eine geleerte Nummer bliebe sonst stehen (Durchsicht von #931).
      meterNumber: number || null,
      marketLocation: form.type === 'strom' ? normalizeMarketLocation(form.marketLocation) || null : null,
      // Ohne Angabe die Vorgabe der Sparte (#142), nicht für jede Sparte „m³“.
      unit: unitText,
      heatingPlantId: role === null ? null : plantId,
      heatingRole: role,
      // Heizkostenverteiler sind nicht eichpflichtig (Entwurf 3.12): nie ein Eichjahr.
      calibratedUntil: asksCalibration(form) && until.kind === 'year' ? until.year : null,
      scope: asksScope({ ...form, heatingRole: role ?? '' }) && form.scope === 'common' ? 'common' : null,
      ...(!hasPlant ? {} : {
        remoteReadable: asks && form.remote !== '' ? form.remote === 'yes' : null,
      }),
      // Das Einbaudatum steht bei jedem Zähler im Formular (Systemprüfung): Ab ihm verlangt die Ampel „Zählerstände“
      // Ablesungen. Die Regeln zur Fernablesbarkeit lesen es weiter nur bei Geräten nach § 5 HeizkostenV mit Antwort
      // „nicht fernablesbar“ (remoteReading.ts, monthlyInfo.ts), für andere Zähler ändert es dort nichts.
      installedOn: form.installedOn !== '' ? form.installedOn : null,
      ...(twoTariffs || form.keptTwoTariffs ? { twoTariffs } : {}),
      ...(lastLow !== null ? { lastLowValue: lastLow } : asksTariffReason(form) ? { readingsAreSum: true as const } : {}),
      ...hca.body,
    },
  }
}

// Der Endstand des alten Geräts in der Tabelle der Ablesungen. Fehlt er, steht „fehlt“ da und kein
// leerer Platz (#142); eine eingetragene 0 ist eine Angabe und bleibt stehen (#83).
export function oldEndText(value: number | null | undefined, digits?: number): string {
  return value == null ? 'fehlt' : readingText(value, digits)
}

// Alle Stände eines Zählers mit gleich vielen Nachkommastellen, so vielen wie der genaueste, höchstens drei
// (N4 aus #341: „316“ neben „332,7“). Die Endstände alter Geräte zählen mit, sie stehen in derselben Spalte.
export function readingDigits(readings: readonly { value: number; oldEndValue?: number | null }[]): number {
  const places = (n: number) => (String(n).split('.')[1] ?? '').length
  return Math.min(3, Math.max(0, ...readings.flatMap((r) => [places(r.value), r.oldEndValue == null ? 0 : places(r.oldEndValue)])))
}

export function readingText(value: number, digits?: number): string {
  return digits === undefined ? value.toLocaleString('de-DE') : value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, 3) })
}

// ---------- Eichfrist (Heizung PR 21, #98) ----------

// Das Feld gibt es für jede Sparte außer Heizkostenverteilern (Plan PR 21, Abweichung 7): Auch Gas- und
// Stromzähler sind eichpflichtig (Anlage 7 Nr. 5.6 und Nr. 6 MessEV).
export const asksCalibration = (form: Pick<MeterForm, 'type'>): boolean => form.type !== 'hkv'

const ASK_SOURCE = 'Tragen Sie das Jahr ein, das der Messdienst oder der Eichschein nennt.'

// Der Vorschlag „geeicht bis“ aus der Jahreszahl auf dem Zähler (Eichmarke: das Jahr, in dem die Frist beginnt,
// Anlage 8 MessEV; Kennzeichnung „M22“: das Jahr der Anbringung, als Jahr des Inverkehrbringens vermutet). Das Ende
// rechnet shared/calibration.ts; alle Zahlen und Daten kommen aus dem Register.
export const MARKED_YEAR_UNREADABLE = 'Bitte nennen Sie die Jahreszahl wie auf dem Zähler: vierstellig oder als „M“ mit den letzten beiden Ziffern des Jahres (etwa „M22“).'
// Die Jahreszahl auf dem Zähler: vierstellig wie auf der Eichmarke oder wie in der Metrologie-Kennzeichnung nach der
// Messgeräterichtlinie, ein „M“ mit den letzten beiden Ziffern des Jahres (#804: „M20“ ergab vorher keinen Vorschlag,
// obwohl die Beschriftung „M22“ als Beispiel nennt). Eine bloße zweistellige Zahl bleibt unlesbar.
// Ein „M“-Jahr nach dem laufenden steht auf keinem Zähler (Durchsicht K2: „M99“ ergab sonst einen Vorschlag für 2105).
export function markedYearOf(text: string, thisYear: number = new Date().getFullYear()): number | null {
  const t = text.trim()
  if (/^[1-9]\d{3}$/.test(t)) return Number(t)
  const m = /^m\s*(\d{2})$/i.exec(t)
  if (m?.[1] === undefined) return null
  const year = 2000 + Number(m[1])
  return year > thisYear ? null : year
}
// Die Jahreszahl ist nur eine Hilfe für den Vorschlag (Durchsicht zu #804, Soll 1): Wer sie einträgt und speichert, ohne
// den Vorschlag zu übernehmen, fand sie beim nächsten Öffnen nicht wieder.
export const MARKED_YEAR_HINT = 'Nur eine Hilfe: Mietfuchs schlägt daraus das Jahr vor. Gespeichert wird „Geeicht bis Ende (Jahr)“, also erst nach „Übernehmen“ oder eigener Eingabe dort.'
export function calibrationSuggestion(type: MeterType, markedYear: string): { year: number; text: string } | { reason: string } {
  const year = markedYearOf(markedYear)
  if (year === null) return { reason: MARKED_YEAR_UNREADABLE }
  const end = calibrationEnd(type, year)
  if (end.kind === 'notInRegister') {
    return { reason: `Für diese Sparte schlägt Mietfuchs kein Jahr vor, denn ihre Eichfrist hängt von der Bauart ab. ${ASK_SOURCE.replace('der Messdienst', 'der Versorger, der Messdienst')}` }
  }
  if (end.kind === 'beforeRegister') {
    return { reason: `Für Zähler mit einer Jahreszahl vor ${end.firstYear} schlägt Mietfuchs kein Jahr vor: Bis dahin galt die Eichordnung, deren Fristen Mietfuchs nicht führt. ${ASK_SOURCE}` }
  }
  if (end.change === null) {
    return { year: end.year, text: `Vorschlag: geeicht bis Ende ${end.year} (Jahreszahl auf dem Zähler ${year}, Eichfrist ${end.years} Jahre).` }
  }
  const { from, before, after } = end.change
  const amendedOn = CALIBRATION_AMENDED_ON[from]
  const sameYear = Number(from.slice(0, 4)) === year
    ? ` Wurde der Zähler nach dem ${germanDate(dayBefore(from))} gekennzeichnet oder geeicht, galten von Anfang an ${after} Jahre; das Ende ist dasselbe.`
    : ''
  return {
    year: end.year,
    text:
      `Vorschlag: geeicht bis Ende ${end.year} (Jahreszahl auf dem Zähler ${year}). Seine Eichfrist von ${before} Jahren lief am ${germanDate(from)} noch, als sie auf ${after} Jahre stieg. ` +
      `Die Änderungsverordnung${amendedOn ? ` vom ${germanDate(amendedOn)}` : ''} enthält keine Übergangsregel. Mietfuchs wendet die Frist von ${after} Jahren auch auf Fristen an, die am ${germanDate(from)} noch liefen; eine schon abgelaufene Frist lebt nicht wieder auf. Das ist eine Auslegung. ` +
      `Steht auf dem Zähler noch das alte Ende, gilt im Zweifel das Jahr laut Messdienst oder Eichschein.${sameYear}`,
  }
}

// Der Hinweis unter dem Vorschlag (Prüfung des Plans, M4; § 34 Abs. 1 Satz 3, Anlage 8 MessEV).
export const CALIBRATION_MARK_HELP =
  'Die Jahreszahl auf der Eichmarke nennt das Jahr, in dem die Eichfrist beginnt. Wurde der Zähler erst nach Ablauf der alten Frist neu geeicht, beginnt die neue Frist mit dem Ablauf der alten; auf der Marke steht dann dieses Jahr und nicht das Jahr der Eichung (§ 34 Abs. 1 Satz 3, Anlage 8 MessEV). ' +
  'Eine Bauartzulassung nach dem früheren Eichrecht kann eine andere Frist bestimmen (§ 34 Abs. 1 Nr. 2 MessEV). Nehmen Sie im Zweifel das Jahr laut Eichschein oder Messdienst.'

// ---------- Zimmer einer Wohnung (#573) ----------

// Die Reihenfolge der Auswahl ist die der Beschriftungen (wie bisher im Formular).
const ALL_METER_TYPES = Object.keys(METER_TYPE_LABELS) as MeterType[]

// #705: Der Gaszähler der Heizung zeigt m³ und gehört in die Sparte „Sonstiges“ (shared/meterUnits.ts); unter „Wärme“
// gibt es die Einheit nicht, und nichts im Formular führte dorthin. Nur die Auswahl im Zählerformular nennt den Gaszähler;
// `METER_TYPE_LABELS` bleibt, weil Hinweise, Ableseformular und Verlauf die Sparte damit benennen. Öl steht nicht dabei:
// Heizöl rechnet über Lieferungen und Vorrat, ein Ölzähler flösse nirgends ein (`isStockEnergy` in calc.ts).
export const meterTypeOptionLabel = (type: MeterType): string =>
  type === 'sonstig' ? `${METER_TYPE_LABELS.sonstig} (z. B. Gaszähler)` : METER_TYPE_LABELS[type]

// Der Satz unter der Auswahl der Sparte, oder null.
export function meterTypeHint(type: MeterType): string | null {
  if (type === 'waerme') return `Für Wärmezähler, die kWh, MWh oder GJ zeigen. Ein Gaszähler zeigt m³ und gehört in die Sparte „${METER_TYPE_LABELS.sonstig}“.`
  if (type === 'sonstig') return 'Auch für den Gaszähler der Heizung: Tragen Sie als Einheit ein, was der Zähler zeigt, etwa m³. Für die Heizkosten zählt er erst als Versorgungszähler einer Heizanlage, die Sie unter Stammdaten → Heizung anlegen.'
  return null
}

// Das freie Feld der Einheit bei „Sonstiges“ ist nach dem Wechsel der Sparte leer; der Platzhalter sagt, was hineingehört.
export const FREE_UNIT_PLACEHOLDER = 'z. B. m³'

// Die Sparten, die das Formular zu einer Zuordnung anbietet: An einer Wohnung mit Zimmern nur Kaltwasser, Strom und
// Sonstiges (Wärme, Warmwasser und Heizkostenverteiler messen am Zimmer, db/rooms.ts). Die gespeicherte Sparte steht immer
// darin, sonst zeigte die Auswahl den ersten Eintrag und speicherte etwas anderes; der Server sagt dann, was nicht geht.
export function meterTypeChoices(unitId: string, units: readonly Pick<Unit, 'id' | 'parentUnitId'>[], stored: MeterType): MeterType[] {
  if (!unitId || !flatIdsWithRooms(units).has(unitId)) return [...ALL_METER_TYPES]
  return ALL_METER_TYPES.filter((t) => APARTMENT_METER_TYPES.includes(t) || t === stored)
}

// Die Zuordnungen, die das Formular zu einer Sparte anbietet: Wärme, Warmwasser und Heizkostenverteiler nicht an einer
// Wohnung mit Zimmern. Die gewählte bleibt immer darin.
export function meterUnitChoices<U extends Pick<Unit, 'id' | 'parentUnitId'>>(units: readonly U[], type: MeterType, selected: string): U[] {
  if (APARTMENT_METER_TYPES.includes(type)) return [...units]
  const flats = flatIdsWithRooms(units)
  return units.filter((u) => u.id === selected || !flats.has(u.id))
}

// Die Löschfrage eines Zählers: Vorher stand nur „alle zugehörigen Ablesungen“. Die Tage der Ablesungen hat die Seite
// schon geladen.
export function meterDeleteMessage(readingDates: readonly string[]): string {
  if (readingDates.length === 0) return `Der Zähler hat keine Ablesungen. ${DELETE_UNDO}`
  // Nur lesbare Tage nennen ein Jahr; ein krummes Datum im Bestand („1.1.2024“) zählt mit, aber ohne Jahr.
  const years = [...new Set(readingDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).map((d) => d.slice(0, 4)))].sort()
  const span = years.length === 0 ? '' : years.length === 1 ? ` aus dem Jahr ${years[0]}` : ` aus den Jahren ${years[0]} bis ${years[years.length - 1]}`
  const n = readingDates.length
  return `Mit dem Zähler ${n === 1 ? 'wird 1 Ablesung' : `werden ${n} Ablesungen`}${span} gelöscht. ` +
    `Der Verbrauch dieser Zeit lässt sich danach nicht mehr berechnen; abgeschlossene Abrechnungen bleiben, wie sie sind. ${DELETE_UNDO}`
}
