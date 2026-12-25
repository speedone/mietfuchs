// Die Aktionen zu Zählern und Ablesungen (#1244), nur beschrieben; Rümpfe in meters.ts. Stände und Verbräuche stehen in der
// Einheit, die daneben steht, nie umgerechnet.
//
// **Die Marktlokation verlangt „Kontakt- und Bankdaten“**: Über sie findet ein Lieferant oder Netzbetreiber den Anschlussnutzer.
import * as z from 'zod'
import type { ConsumptionProblem, HcaScale, HeatingRole, Meter, MeterType, Reading, UnitConsumptionReport, UnitConsumptionRow } from '../../../shared/types.ts'
import { describeAction, inputOf, only, text, type Assert, type Flat, type Same } from './define.ts'
import { day, ID, id, NoticeSchema, period, PeriodSchema, propertyId, SpanSchema } from './specs.ts'

// So viele Ablesungen stehen höchstens in einer Antwort
export const READINGS_PER_ANSWER = 500

const unit = z.string().nullable().describe('Maßeinheit, etwa m³ oder kWh; „Einheiten“ beim Heizkostenverteiler; null, wenn keine oder keine übliche eingetragen ist')
const queryDay = (what: string) => z.iso.date({ error: `Die Angabe ${what} ist kein gültiger Tag: Erwartet wird JJJJ-MM-TT, etwa 2025-12-31.` }).optional()

export const MeterTypeSchema = z.enum(['kaltwasser', 'warmwasser', 'strom', 'waerme', 'hkv', 'sonstig'])
export const MeterPlaceSchema = z.enum(['unit', 'house', 'common', 'plant'])
const type = MeterTypeSchema.describe('Zählerart: kaltwasser Kaltwasser, warmwasser Warmwasser, strom Strom, waerme Wärmemenge, hkv Heizkostenverteiler, sonstig etwa Gas oder Gartenwasser')
const place = MeterPlaceSchema.describe('unit: Zähler einer Wohnung oder anderen Einheit; house: Hauptzähler des Objekts, misst mit, was die Zähler der Wohnungen messen, also nie zusammenzählen; common: ein Teil des Hauses, etwa Allgemeinstrom; plant: Zähler der Heizanlage')
const unitFields = {
  unitId: z.string().nullable().describe('Kennung der Einheit bei place unit, sonst null'),
  unitName: z.string().nullable().describe('wie in list_units'),
}

const lowValue = z.number().nullable().describe('Teil NT des Stands bei einem Zähler mit zwei Tarifen; null bei einem Tarif oder wenn nur die Summe erfasst ist')

// ---------- Zähler ----------
export const HeatingRoleSchema = z.enum(['supply', 'dhwHeat', 'totalHeat'])
export const HcaScaleSchema = z.enum(['unit', 'product'])
export const MeterSchema = z.object({
  id: z.string().describe('Kennung des Zählers: eindeutig über alle Objekte, bleibt bei Umbenennung, neuer Zählernummer und einem als Zählerwechsel erfassten Tausch dieselbe'),
  type, unit, place, ...unitFields,
  heatingPlantId: z.string().nullable().describe('Kennung der Heizanlage bei place plant'),
  heatingRole: HeatingRoleSchema.nullable().describe('nur bei place plant: supply Versorgungszähler, dhwHeat Wärme für Warmwasser, totalHeat gesamte Wärme'),
  installedOn: day.nullable().describe('eingebaut am; null ohne Angabe'),
  twoTariffs: z.boolean().describe('true: Stromzähler mit zwei Tarifen (HT und NT); value ist die Summe, lowValue der Teil NT, HT ist der Rest. Zwei getrennte Zähler für HT und NT stehen als zwei Einträge in der Liste'),
  retired: z.boolean().describe('true: erkennbar außer Betrieb (Heizkostenverteiler mit Nachfolger, stillgelegte Heizanlage); bei anderen Zählern weiß Mietfuchs es nicht'),
  calibratedUntil: z.int().nullable().describe('Jahr, mit dessen 31.12. die Eichfrist endet; null ohne Angabe, immer null beim Heizkostenverteiler (nicht eichpflichtig)'),
  remoteReadable: z.boolean().nullable().describe('fernablesbar; null ohne Angabe'),
  hcaScale: HcaScaleSchema.nullable().describe('nur beim Heizkostenverteiler: unit Einheitsskala, der Stand zählt mal ratingFactor; product Produktskala, der Faktor ist im Stand enthalten'),
  ratingFactor: z.number().nullable().describe('Bewertungsfaktor des Heizkörpers beim Heizkostenverteiler'),
  replacements: z.array(z.object({
    on: day.describe('Tag des Zählerwechsels'),
    oldEndValue: z.number().nullable().describe('Endstand des alten Geräts; null: nicht erfasst, der Verbrauch davor fehlt dann'),
    newStartValue: z.number().describe('Anfangsstand des neuen Geräts'),
    oldEndLowValue: z.number().nullable().describe('bei zwei Tarifen der Teil NT von oldEndValue; sonst null'),
    newStartLowValue: z.number().nullable().describe('bei zwei Tarifen der Teil NT von newStartValue; sonst null'),
    tariffSwitch: z.boolean().describe('true: kein Tausch. Dasselbe Gerät wurde auf zwei Tarife umgestellt: bis zu diesem Tag zählt nur HT (oldEndValue), danach die Summe aus HT und NT (newStartValue)'),
  })).describe('Tausch des Geräts unter derselben Kennung, oder mit tariffSwitch true die Umstellung desselben Geräts auf zwei Tarife. Wurde das neue Gerät als eigener Zähler angelegt, steht es als eigener Eintrag in der Liste'),
  lastReading: z.object({ date: day.describe('Tag der Ablesung'), value: z.number().describe('Stand, bei zwei Tarifen die Summe aus HT und NT'), lowValue, estimated: z.boolean().describe('true: geschätzt statt abgelesen') }).nullable().describe('jüngster Stand bis heute, in der Einheit des Zählers'),
  name: z.string().optional().describe('Bezeichnung, die der Vermieter vergeben hat'),
  meterNumber: z.string().optional().describe('Zählernummer des heutigen Geräts'),
  marketLocation: only('bank', z.string(), 'Marktlokation (MaLo), elfstellige Nummer der Verbrauchsstelle beim Strom'),
}).meta({ id: 'Meter' })

export const listMeters = describeAction({
  name: 'list_meters',
  title: 'Zähler auflisten',
  description: 'Listet die Zähler eines Objekts mit Art, Einheit, Zuordnung, Eichfrist, Zählerwechseln und letztem Stand. Eine Marktlokation gehört zur Verbrauchsstelle, eine Messlokation führt Mietfuchs nicht.',
  path: '/properties/{propertyId}/meters',
  permission: 'read',
  input: inputOf({ propertyId }),
  output: z.object({ meters: z.array(MeterSchema) }),
})

// ---------- Ablesungen ----------
export const ReadingSchema = z.object({
  id: id('der Ablesung'),
  meterId: id('des Zählers aus list_meters'),
  date: day.describe('Tag der Ablesung; der Stand gilt am Ende dieses Tages'),
  value: z.number().describe('Zählerstand (nicht der Verbrauch) in unit; bei replacement der Anfangsstand des neuen Geräts; bei zwei Tarifen die Summe aus HT und NT'),
  lowValue,
  unit,
  estimated: z.boolean().describe('true: Der Stand ist geschätzt; false: abgelesen'),
  replacement: z.boolean().describe('true: Ab diesem Tag zählt der Stand neu, der Verbrauch davor endet bei oldEndValue; das Gerät wurde getauscht oder, mit tariffSwitch true, auf zwei Tarife umgestellt'),
  tariffSwitch: z.boolean().describe('true: kein Tausch. Dasselbe Gerät, bis zu diesem Tag zählt nur HT, danach die Summe aus HT und NT'),
  oldEndValue: z.number().nullable().describe('bei replacement der Endstand des alten Geräts; null, wenn er fehlt'),
  oldEndLowValue: z.number().nullable().describe('bei zwei Tarifen der Teil NT von oldEndValue; sonst null'),
  interimFor: day.nullable().describe('Zwischenablesung zu einem Mieterwechsel: letzter Tag des bisherigen Nutzers'),
  estimateReason: z.string().optional().describe('Begründung einer Schätzung'),
}).meta({ id: 'Reading' })

export const listReadings = describeAction({
  name: 'list_readings',
  title: 'Ablesungen auflisten',
  description: `Listet abgelesene und geschätzte Zählerstände eines Objekts, nach Tag aufsteigend. Ohne from beginnt die Liste am Tag vor dem zuletzt beendeten Abrechnungszeitraum. Höchstens ${READINGS_PER_ANSWER} Stände je Antwort, der Rest folgt mit offset = nextOffset.`,
  path: '/properties/{propertyId}/readings',
  permission: 'read',
  input: inputOf({
    propertyId,
    meterId: text(ID, 'Die Kennung des Zählers ist ungültig.').optional().describe('nur dieser Zähler, Kennung aus list_meters'),
    from: queryDay('from').describe('erster Tag, JJJJ-MM-TT'),
    to: queryDay('to').describe('letzter Tag, JJJJ-MM-TT; ohne Angabe bis zur jüngsten Ablesung'),
    offset: text(/^\d{1,7}$/, 'Die Angabe offset ist ungültig: Erwartet wird eine ganze Zahl ab 0.').optional().describe('so viele Stände überspringen, Wert aus nextOffset'),
  }),
  output: z.object({
    from: day.describe('erster Tag der Liste'),
    to: day.nullable().describe('letzter Tag der Liste; null: ohne Ende'),
    total: z.int().describe('Zahl der Stände in diesem Zeitraum, über alle Antworten'),
    withoutDate: z.int().describe('Stände der gewählten Zähler, deren Datum sich nicht lesen lässt (aus sehr alten Beständen); sie stehen nicht in readings'),
    limit: z.int().describe('höchste Zahl je Antwort'),
    nextOffset: z.int().nullable().describe('offset der nächsten Antwort; null, wenn nichts mehr folgt'),
    readings: z.array(ReadingSchema),
  }),
})

// ---------- Verbrauch ----------
export const ConsumptionProblemSchema = z.enum(['negative', 'replacement', 'sameDay', 'future'])
const QUALITY = ['read', 'estimated', 'interpolated', 'none'] as const
export const ConsumptionValueSchema = z.object({
  value: z.number().nullable().describe('gemessener Verbrauch in unit, nie auf den Zeitraum hochgerechnet; null: an keinem Tag gemessen (nicht 0)'),
  quality: z.enum(QUALITY).describe('read: aus abgelesenen Ständen; estimated: mindestens ein benutzter Stand ist geschätzt; interpolated: Der Stand an Beginn oder Ende ist tagesanteilig zwischen zwei Ablesungen gerechnet; none: kein Verbrauch. Trifft beides zu, steht estimated'),
  complete: z.boolean().describe('true: über den ganzen Zeitraum gemessen (am Rand dürfen wenige Tage fehlen) und ohne Widerspruch; nur dann mit anderen Zeiträumen vergleichbar'),
  coveredDays: z.int().describe('Tage mit gemessenem Verbrauch'),
  periodDays: z.int().describe('Tage des Zeitraums'),
  estimatedOn: z.array(day).describe('Tage der geschätzten Stände, aus denen der Wert entsteht'),
  interpolated: z.array(z.object({ day: day.describe('Tag des gerechneten Stands'), before: day.describe('Ablesung davor'), after: day.describe('Ablesung danach') })).describe('gerechneter Stand am Tag day zwischen den Ablesungen vom before und after'),
  problems: z.array(ConsumptionProblemSchema).describe('negative: ein Stand ist kleiner als der davor; replacement: Zählerwechsel ohne Endstand des alten Geräts; sameDay: zwei Stände am selben Tag; future: Ablesung mit Datum in der Zukunft'),
}).meta({ id: 'ConsumptionValue' })
const exchange = z.object({ day: day.describe('Tag des Tauschs'), gap: z.boolean().describe('true: Zwischen beiden Geräten fehlen einige Tage; day ist dann die letzte bzw. erste Ablesung') })
export const ConsumptionRowSchema = z.object({
  place, ...unitFields, type,
  meterIds: z.array(z.string()).describe('die zusammengezählten Zähler, etwa Küche und Bad oder altes und neues Gerät'),
  unit,
  rated: z.boolean().describe('true: Heizkostenverteiler, mit dem Bewertungsfaktor malgenommen'),
  replacedOn: exchange.nullable().describe('getauscht gegen einen eigens angelegten Zähler'),
  replacesSince: exchange.nullable().describe('ersetzt einen anderen, eigens angelegten Zähler'),
  current: ConsumptionValueSchema.describe('im angefragten Zeitraum'),
  previous: ConsumptionValueSchema.describe('im Zeitraum davor'),
  tenants: z.array(z.object({
    tenancyId: id('des Mietverhältnisses'), tenantName: z.string().describe('wie in list_tenancies'), from: day.describe('erster Tag im Zeitraum'), to: day.describe('letzter Tag im Zeitraum'),
    value: z.number().nullable().describe('gemessener Verbrauch in dieser Zeit, unvollständig, wenn current.complete false ist; null: nicht gemessen'),
    measured: z.boolean().nullable().describe('wie value entstand: true, an jedem Mieterwechsel liegt eine Ablesung, false, nach Tagen geteilt; null, wenn value null ist'),
  })).describe('wer im angefragten Zeitraum dort wohnte, mit seinem Teil'),
}).meta({ id: 'ConsumptionRow' })
export const MeterCheckSchema = z.object({
  meterId: id('des Zählers aus list_meters'),
  consumption: z.number().nullable().describe('Verbrauch dieses Zählers in unit, abgelesene Werte ohne Bewertungsfaktor, auf zwei Stellen gerundet, unvollständig, wenn missing gesetzt ist; null: nicht gemessen (nicht 0)'),
  unit,
  missing: SpanSchema.nullable().describe('Es fehlt eine Ablesung: Tage des Zeitraums ohne gemessenen Verbrauch, vom ersten bis zum letzten; null: nichts fehlt. Reicht die Spanne bis zum Ende, fehlt der Endstand, beginnt sie am Anfang, der Anfangsstand'),
  tolerated: z.array(SpanSchema).describe('wenige Tage am Rand ohne Ablesung, die Mietfuchs hinnimmt'),
  lastReadingOn: day.nullable().describe('jüngste Ablesung überhaupt; null: noch nie abgelesen'),
  usedByCosts: z.boolean().describe('true: Eine Kostenposition des Zeitraums wird nach dieser Zählerart umgelegt, eine fehlende Ablesung wirkt also auf die Abrechnung. Die eigene Heizkostenabrechnung zählt hier nicht mit'),
  notices: z.array(NoticeSchema).describe('Hinweise zu diesem Zähler, etwa abgelaufene Eichfrist'),
}).meta({ id: 'MeterCheck' })

export const getConsumption = describeAction({
  name: 'get_consumption',
  title: 'Verbrauch und fehlende Ablesungen',
  description: 'Der Verbrauch eines Abrechnungszeitraums je Wohnung und Zählerart mit dem Zeitraum davor (rows), dazu je Zähler, ob eine Ablesung fehlt (meters). Im laufenden Zeitraum fehlt naturgemäß der Endstand. Gerechnet wird aus den heutigen Ablesungen, auch wenn die Abrechnung des Zeitraums abgeschlossen ist.',
  path: '/properties/{propertyId}/consumption/{period}',
  permission: 'read',
  input: inputOf({ propertyId, period }),
  output: z.object({
    period: PeriodSchema,
    previousPeriod: PeriodSchema,
    running: z.boolean().describe('true: Der Zeitraum ist noch nicht zu Ende, alle Verbräuche in ihm sind vorläufig'),
    rows: z.array(ConsumptionRowSchema),
    meters: z.array(MeterCheckSchema),
    subMeters: z.array(z.object({
      costItemId: id('der Kostenposition'),
      mainMeterId: z.string().nullable().describe('Bezugszähler; null: der Hauptzähler des Objekts in dieser Zählerart'),
      type,
      unitMeterIds: z.array(z.string()).nullable().describe('Zähler von Einheiten dahinter; null: alle dieser Zählerart'),
      commonMeterIds: z.array(z.string()).describe('Zwischenzähler für Teile des Hauses dahinter'),
    })).describe('welche Zähler hinter welchem hängen, soweit eine Kostenposition des Zeitraums es festlegt; der Rest ist der Allgemeinverbrauch'),
  }),
})

// ---------- Übereinstimmung mit shared/types.ts, zur Übersetzungszeit ----------
type Fields<S extends z.ZodObject, K extends keyof z.output<S>> = Flat<Pick<z.output<S>, K>>
export type Checks = [
  Assert<Same<z.output<typeof MeterTypeSchema>, MeterType>>,
  Assert<Same<z.output<typeof MeterPlaceSchema>, UnitConsumptionRow['place']>>,
  Assert<Same<z.output<typeof HeatingRoleSchema>, HeatingRole>>,
  Assert<Same<z.output<typeof HcaScaleSchema>, HcaScale>>,
  Assert<Same<z.output<typeof ConsumptionProblemSchema>, ConsumptionProblem['kind']>>,
  Assert<Same<Fields<typeof MeterSchema, 'id' | 'type' | 'unitId'>, Flat<Pick<Meter, 'id' | 'type' | 'unitId'>>>>,
  Assert<Same<Fields<typeof ReadingSchema, 'id' | 'meterId' | 'date' | 'value'>, Flat<Pick<Reading, 'id' | 'meterId' | 'date' | 'value'>>>>,
  Assert<Same<Fields<typeof ConsumptionRowSchema, 'type' | 'unitId' | 'rated' | 'replacedOn' | 'replacesSince'>, Flat<Pick<UnitConsumptionReport['rows'][number], 'type' | 'unitId' | 'rated' | 'replacedOn' | 'replacesSince'>>>>,
  Assert<Same<Fields<typeof ConsumptionValueSchema, 'value' | 'coveredDays' | 'periodDays' | 'interpolated'>, Flat<Pick<UnitConsumptionRow['current'], 'value' | 'coveredDays' | 'periodDays' | 'interpolated'>>>>,
]
