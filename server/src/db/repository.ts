// Die Vorgänge auf dem Datenbestand, die die Routen wirklich brauchen, und keiner mehr (#55).
//
// Bis hierher gab es nur „den ganzen Bestand lesen“ und „den ganzen Bestand schreiben“, weil der
// Umstieg nichts anderes braucht. Die Routen brauchen etwas anderes: eine Sammlung auflisten,
// einen Datensatz anlegen, ändern, löschen.
//
// ---------- Drei Entscheidungen bestimmen diese Datei ----------
//
// **1. `PUT` verschmilzt, es ersetzt nicht.** Das ist an der Oberfläche abgelesen und nicht
// angenommen: Stammdaten.tsx schickt beim Auszug nur `{ end: … }`, Abrechnung.tsx beim Ändern
// der gezahlten Vorauszahlungen nur `{ prepaymentOverrides: … }`. Würde die Zeile ersetzt, wären
// danach Name, IBAN, Kaution und alle drei Staffeln weg - ein stiller Datenverlust bei einer
// ganz gewöhnlichen Eingabe. Genau so verhält sich auch die heutige Route über die db.json
// (`Object.assign(item, body, { id })`), und dabei bleibt es.
//
// Verschmolzen wird nach **Anwesenheit** und nicht nach Wert: `{ end: null }` setzt das Ende auf
// null, ein fehlendes `end` lässt es, wie es war. In JSON gibt es kein `undefined`, die
// Anwesenheit eines Schlüssels ist also die einzige Auskunft, die der Browser geben kann.
//
// **2. Die Hauptzeile wird geändert, nicht gelöscht und neu geschrieben.** Gelesen wird nach
// `rowid`, also in der Reihenfolge des Anlegens (siehe read.ts). Ein Löschen und Einfügen schöbe
// den Datensatz ans Ende, und der Vermieter sähe seine Wohnungsliste nach jeder Änderung neu
// sortiert. Die **Untertabellen** dagegen (die drei Staffeln, die Jahreskorrektur, die
// vereinbarten Anteile) werden ganz ersetzt: Ihre Reihenfolge untereinander trägt keine
// Bedeutung, denn der zusammengesetzte Primärschlüssel schließt zwei Einträge zum selben
// Stichtag ohnehin aus.
//
// **3. Für ein unbekanntes Feld gibt es keinen Ort mehr** (#60). Über die db.json übernahm die
// Route jeden Schlüssel des Rumpfes, auch einen erfundenen, und er blieb dort für immer stehen.
// Hier wird Feld für Feld gelesen, mit `typeof` verengt wie im Validator; was nicht vorgesehen
// ist, kommt nicht an. Dass dabei kein **vorgesehenes** Feld vergessen wird, hält ein Test fest,
// der seine Erwartung aus den Spalten des Schemas ableitet: Eine Liste von Hand vergisst der
// nächste, der eine Spalte hinzufügt.

import { isCalendarDay, isCalendarMonth } from '../../../shared/calendarDay.ts'
import { claimIncreaseProblem, storedClaimProblemIn } from './tenantClaims.ts'
import { askMovedUnit, keepingArrears } from './rentElsewhere.ts'
import { countDocumentsAttachedElsewhere, countDocumentsOf, countDocumentsOfUnit, documentViolations, moveDocumentsWithUnit } from './documents.ts'
import { serialViolations } from './serials.ts'
import { folderViolations, foldersOfProperty, moveFoldersWithUnit, unitDocumentsKeptAnyway } from './folders.ts'
import { countRemindersOf, countRemindersOfUnit, reminderViolations } from './customReminders.ts'
import { certificatesOfUnit, countEquipmentOf, countEquipmentOfUnit, countHouseEquipmentOfTenancies, equipmentViolations } from './equipment.ts'
import { countWorksOf, countWorksOfUnit, detachDocumentsOfUnit, workViolations, worksOfCostItemText } from './works.ts'
import { countLoansOf, countLoansOfUnit, loanViolations, releaseLoanUnit } from './loans.ts'
import { countDamagesByKind, countDamagesOfTenanciesElsewhere, countDamagesOfUnit, damageViolations, detachDamagesOfUnit } from './damages.ts'
import type { StorableSettlement } from '../frozenStand.ts'
import { beforeBeginText } from './selfLine.ts'
import { selfActive, selfFromOf } from '../heating.ts'
import { captureOf, coversPeriod, hotWaterOf } from '../hca.ts'
import { and, count, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import type { BillingPeriod, CaretakerTaskSpan, CommercialShare, CostItem, EquipmentKind, ExternalBasis, FederalState, HeatingPlant, HeatingPrepaymentOverride, InterimGapStatus, LocalRentEntry, VacancyRentEntry, LockKey, Meter, MeterType, Payment, PeriodKey, PeriodRules, PersonEntry, PrepaymentEntry, Property, Reading, RentEntry, SplitPreviewPart, SpreadYears, Tenancy, Unit, UnitDependents, UnitKind, UnitKindChange, UsageChange, RentChangeReason, RentIndexValue, RentKind, SettlementDispatch } from '../../../shared/types.ts'
import { cleanLockKeyKind, LOCK_KEY_COUNT_MAX, LOCK_KEY_KIND_MAX, LOCK_KEYS_MAX, lockKeyId } from '../../../shared/lockKeys.ts'
import { usageChangesOf } from '../../../shared/unitUsage.ts'
import { isUnitKind, kindChangesOf } from '../../../shared/unitKind.ts'
import { normalizeMarketLocation } from '../../../shared/marketLocation.ts'
import { latestReading } from '../../../shared/readingQuestion.ts'
import { crossedReplacement, replacementUndo } from '../../../shared/meterReplacement.ts'
import { BACK_TO_ONE_TARIFF, BOTH_NEEDED, highOf, isTariffSwitch, singleStandsAfter, singleStandsText, SWITCH_NEEDS_REPLACEMENT, switchAfter, tariffProblem, tariffRemoval, withLowFrom, withoutSwitch } from '../../../shared/tariffs.ts'
import { hasKnownUnits, unitKey, unitLabel, unitProblem } from '../../../shared/meterUnits.ts'
import { CALENDAR_RULES, calendarPeriod, paymentYear, formatDayRange, isCalendarRules, parsePeriodKey, periodContaining, periodLabel, periodMonths, periodOfKey, periodOfService, periodsBetween, servicePeriodQuestion, rulesOf, spansTwoYears, startYearOf } from '../../../shared/period.ts'
import { heatingPeriodsEndingIn, isObjectPeriod, plantRules, plantSpan, servesUnit, spanOf } from '../../../shared/heatingPeriod.ts'
import { HEATING_CATEGORY } from '../../../shared/heating.ts'
import { allowsIncludesWater } from '../../../shared/includesWater.ts'
import { GEWERBE_ONLY_CATEGORY, GEWERBE_ONLY_KEYS, GEWERBE_ONLY_KEYS_TEXT, isNotAllocable, isReserveCategory, RESERVE_CONTRIBUTION_CATEGORY, RESERVE_WITHDRAWAL_CATEGORY } from '../../../shared/categories.ts'
import { isFederalState } from '../../../shared/states.ts'
import { isCaretakerTask, overlappingCaretakerSpans } from '../../../shared/caretaker.ts'
import { readSmallRepairAssignment, readSmallRepairClause, SMALL_REPAIR_CATEGORY } from '../../../shared/smallRepair.ts'
import { claimTargetOf, smallRepairDesignation } from '../../../shared/claims.ts'
import { isDeviceKeyKind } from '../../../shared/deviceKey.ts'
import { PARTICIPANT_KEYS } from '../../../shared/allocation.ts'
import { allowsCommercialShare, commercialChangingParts, commercialClosedPartText, type CommercialClosedPart, commercialShareProblem } from '../../../shared/commercialShare.ts'
// Steht für eine Art, die kein Text ist; `guardDeviceKey` lehnt sie mit Satz ab.
const NOT_A_KIND = '' as EquipmentKind
import { euro as operatingPowerEuro, GENERAL_POWER_CATEGORY, POWER_GENERATED } from '../../../shared/operatingPower.ts'
import { billingEnergy } from '../../../shared/heatDelivery.ts'
import { targetProblem } from '../heating.ts'
import { andList } from '../../../shared/wording.ts'
import { dropOpenTenancyLetters } from './letters.ts'
import type { MigratedSettings } from '../ai/settings.ts'
import { acceptIban } from '../iban.ts'
import { IBAN_LABELS } from '../../../shared/iban.ts'
import { lastPerFrom, personsOf, straightenPersonHistory } from '../schedule.ts'
import { compareText } from '../apportion.ts'
import { openingTakenOverIn } from '../fuelStock.ts'
import { isSplitPart, SPLIT_TIE, splitByService, splitInputVatParts, type InputVatPart } from '../serviceSplit.ts'
import { splitBlocker } from '../../../shared/splitPart.ts'
import { readLabor35aKind } from '../../../shared/labor35a.ts'
import { closedHeatingRefusal, COST_NOTE_MAX } from '../../../shared/costItem.ts'
import { tenancyStamp } from '../../../shared/tenancyStamp.ts'
import { recordMark } from '../../../shared/recordMark.ts'
import { costItemMark, deductionSources, isBulkKey, keyBlocker, skipReasonText, taxYearBlocker, type BulkChange } from '../../../shared/costBulk.ts'
import { balancesIn, SETTLEMENT_DESIGNATION, supplementNumberOf } from '../settlementClaims.ts'
import { readSupplements } from './supplements.ts'
import { spreadEndYears } from '../../../shared/archive.ts'
import { allowsSpread, isSpreadYears, spreadPartsRefusal, spreadQuestions, spreadRestQuestions, type SpreadEnds } from '../../../shared/spread.ts'
import { allowsPaidOn, isPaidOnDate, joinQuestions, paidOnQuestions, splitPaidOnQuestions, taxYearQuestions, type YearSpan } from '../../../shared/paidOn.ts'
import { statedOutflowYear } from '../outflow.ts'
import type { Database, Executor } from './client.ts'
import { financingOf, giveFinancing } from './financingParts.ts'
import { currentGroupId, retitleCurrentGroup } from './journal.ts'
import { readFeatures, writeUnitFeatures } from './unitFeatures.ts'
import { countParkingLinks, countParkingOfTenanciesIn, guardParkingKind, guardParkingUnit, parkingViolations } from './parkingUnits.ts'
import {
  readClosedSettlements, readCostItems, readHeatingPlants, readMeters, readPayments, readProperties, readReadings, readTenancies,
  readUnits, type StoredClosedSettlement,
} from './read.ts'
import { readHeatingPlants as readableHeatingPlants, readReadings as readableReadings, readTenancies as readableTenancies } from './readable.ts'
import { asStored, readDay } from '../readableDays.ts'
import { dispatchesByClosing, dispatchesIn, moveClosingRows } from './settlementDispatches.ts'
import {
  aiSlots, assessmentLines, assessments, baseRents, installmentPlans, co2Refunds, co2Statements, depositEntries, co2TenantReliefs, heatingPeriods, closedHeatingSettlementHistory, closedHeatingSettlements, closedSettlementHistory, closedSettlements, COST_KEYS, COST_MODELS, HEATING_MODELS, RENT_CHANGE_REASONS, RENT_DUE_RULES, RENT_KINDS, SELF_SUPPLY_KINDS, costItemAmounts, costItemContract, costItemParticipants, costItemSelfAmounts, costItemShares, costItems, costSources, DEPOSIT_FORMS, DEPOSIT_STATUS, PAYMENT_KINDS, EXTERNAL_MEASURES,
  HCA_SCALES, HEATING_PARTS, OPERATING_POWER, HEATING_ROLES, HEATING_TARGETS, INTERIM_GAP_STATUS, interimReadingGaps, heatingPeriodChanges, heatingPlants, heatingPlantUnits, heatingSelfSpans, heatingPrepaymentOverrides, heatingPrepayments, heatingSeparateSpans, heatingServiceValues, heatingEstimates,
  flatRates, tenancyDirectCharges, tenancyParking, tenancyParkingUnits, parkingRents, PARKING_MODES, tenancyCaretakerTasks, tenancyCaretakerFees, costItemCaretaker, costItemSmallRepair, tenancySmallRepair, tenantClaims, costItemCommercialShare, costItemDevice, costItemKeyAgreed, METER_TYPES, UNIT_USAGES, meters, payments, periodChanges, personHistory, prepaymentOverrides, prepaymentPaidChoices, prepayments, properties, PROPERTY_KINDS,
  readings, rentIncreases, settings, tenancies, issuedInvoices, unitLocalRents, unitNoConnection, unitKindChanges, unitUsageChanges, unitVacancyRents, unitLockKeys, propertyLockKeys, units, fuelCarryFrozen, fuelDeliveries, uploads, damages, documentFolders, operatingPowerEstimates,
} from './schema.ts'
import { linkedPaymentRefusal } from './bankGuard.ts'
import { applyOptionStatus, requirePropertyStatusConfirmed } from './vatStatusGuard.ts'
import { inputVatProblem, readInputVatByRate, readInputVatCents, readInvoiceDate, readLandlordVatSteps, readPrepaymentInvoiced, readTaxIdentifier, readVatConfirmations, readVatSteps, requireNetFromConversion, VatDataError, writeLandlordVatStatus, writePropertyVatStatus, writeTenancyVat } from './vatData.ts'
import { RENT_DATA_TEXTS, RENT_DUE_TEXTS } from './errors.ts'
import { aiSlotRows, settingsRow } from './write.ts'
import { guardRoomMeter, guardRoomRecipients, guardRooms, guardRoomsRemoval, guardRoomTenancy, roomCount, roomSplitOf, roomViolations } from './rooms.ts'
import { dropUnitFromMeterRest, guardMeterRest, meterRestUnitLinks, meterRestUnitRefs, meterRestUsedText, meterRestUsers, meterRestViolations, MeterRestError, readMeterRest, writeMeterRest } from './meterRest.ts'
import { DEPOSIT_WAY } from '../../../shared/tenancyMenu.ts'
import { offsetPaymentRefusal } from './letterOffsets.ts'
import { localDay } from '../../../shared/today.ts'

export type CollectionName = 'units' | 'tenancies' | 'costItems' | 'meters' | 'readings' | 'payments'
export type CollectionEntity = Unit | Tenancy | CostItem | Meter | Reading | Payment

// ---------- Werkzeug für den Rumpf einer Anfrage ----------
//
// Was hereinkommt, ist beliebiges JSON aus einem Browser. Verengt wird ausschließlich mit
// `typeof` und `Reflect.get`, wie im Validator: Ein angeschriebenes Typprädikat wäre nur eine
// Behauptung, deren Rumpf niemand nachrechnet.

// Die Helfer hier lesen auch den Rumpf einer Heizanlage (db/heating.ts) und sind deshalb
// exportiert; heating.ts importiert von hier, nie umgekehrt.
const isObject = (body: unknown): boolean => body !== null && typeof body === 'object'
export const has = (body: unknown, key: string): boolean => isObject(body) && Object.hasOwn(Object(body), key)
export const raw = (body: unknown, key: string): unknown => (isObject(body) ? Reflect.get(Object(body), key) : undefined)

export const asText = (value: unknown, fallback: string): string => (typeof value === 'string' ? value : fallback)
// `Number.isFinite` schließt NaN und Unendlich aus; beides ergäbe in einer Spalte einen Wert,
// mit dem niemand rechnen kann.
const asNumber = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback
const asBoolean = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback)

// Für Felder, die es auch gar nicht geben darf. `null` und ein fehlendes Feld sind dabei
// dasselbe: Beides heißt „nichts eingetragen“, und read.ts gibt für beides `undefined` zurück.
const asOptionalText = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)
const asOptionalNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined
const asOptionalBoolean = (value: unknown): boolean | undefined => (typeof value === 'boolean' ? value : undefined)

// Das offene Mietverhältnis und der Hauptzähler ohne Wohnung: Dort ist `null` ein ausdrücklicher
// Wert und kein fehlendes Feld, deshalb eine eigene Lesart.
export const asNullableText = (value: unknown): string | null => (typeof value === 'string' ? value : null)

// Eine Zeile für den Brief (#415, Teil 2): Anschrift, Kontakt, Anrede. Zeilenumbrüche werden zu „, “, außen
// getrimmt, höchstens 200 Zeichen; `null` bleibt `null`. Eine Angabe anderer Art ist eine 400, kein stilles Leer.
export const LETTER_LINE_MAX = 200
// Eine Angabe für den Brief, die keine ist (Durchsicht zu PR #427, K8): ein eigener Fehler statt `HeatingError`.
export class LetterInputError extends Error {
  status = 400 as const
}
export function nullableLine(value: unknown, label: string): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new LetterInputError(`${label} ist kein Text.`)
  const line = value.trim().replace(/\s*\n\s*/g, ', ')
  if (line.length > LETTER_LINE_MAX) throw new LetterInputError(`${label} ist zu lang (höchstens ${LETTER_LINE_MAX} Zeichen).`)
  return line
}
export function nullableBoolean(value: unknown, label: string): boolean | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'boolean') throw new LetterInputError(`${label} ist ja oder nein.`)
  return value
}

// Die Notiz an der Kostenposition (#703), wie die Notiz an einer Arbeit (db/works.ts): außen getrimmt, leer oder `null`
// heißt keine, höchstens `COST_NOTE_MAX` Zeichen. Etwas anderes als Text ist eine 400 mit Satz, kein stilles Leer.
export function readCostNote(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined
  if (typeof value !== 'string') throw new LetterInputError('Die Notiz ist kein Text.')
  const text = value.trim()
  if (text.length > COST_NOTE_MAX) throw new LetterInputError(`Die Notiz ist zu lang (höchstens ${COST_NOTE_MAX.toLocaleString('de-DE')} Zeichen).`)
  return text === '' ? undefined : text
}

// Wie `asNullableText`, aber ein leeres Feld ist keine Angabe (Kennungen, Daten aus einem Formular).
export const asNullableFilled = (value: unknown): string | null => {
  const text = asNullableText(value)
  return text === '' ? null : text
}

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
export { isCalendarDay }

// Eines der 16 Kürzel oder leer (shared/holidays.ts); sonst ein Satz statt eines Datenbankfehlers.
// HeatingError, weil die Fehlerbehandlung ihren Status weitergibt, wie bei isoDateOrNull.
function federalStateOrNull(v: unknown): FederalState | null {
  if (v === null || v === '') return null
  if (isFederalState(v)) return v
  throw new HeatingError(400, 'Das Bundesland ist unbekannt. Bitte wählen Sie es aus der Liste oder lassen Sie es leer.')
}

// Ein Kalendertag oder leer; sonst ein Satz statt eines Datenbankfehlers (Heizung PR 18; den Tag prüft es seit K2).
function isoDateOrNull(v: unknown, what: string): string | null {
  const text = asNullableFilled(v)
  if (text !== null && !isCalendarDay(text)) throw new HeatingError(400, `${what} ist kein Datum. Bitte wählen Sie ihn im Kalender.`)
  return text
}

// Ein Kalendertag beim Speichern über die Sammelrouten, nach dem Muster der IBAN (#279, iban.ts): **Abgelehnt wird nur
// ein neu gesetzter oder geänderter Tag**, den es nicht gibt („gestern“, 2025-02-31, bei einer Pflichtangabe auch leer).
// Ein gespeicherter, den eine Seite unverändert mitschickt, bleibt, wie er ist: Er kam vor der Prüfung, über ein Backup
// oder den Umstieg herein, und das Speichern der Telefonnummer darf nicht an ihm scheitern (krumm, nicht kaputt).
// `stored` ist beim Anlegen `undefined`. HeatingError, weil die Fehlerbehandlung ihren Status weitergibt, wie bei
// isoDateOrNull. Aufgerufen aus den Wächtern, weil erst sie den Stand von vorher kennen.
function requireDay(stored: string | null | undefined, value: string | null | undefined, what: string, required: boolean): void {
  if (stored !== undefined && (stored ?? '') === (value ?? '')) return
  if (value === null || value === undefined || value === '') {
    if (required) throw new HeatingError(400, `${what} fehlt. Bitte wählen Sie den Tag im Kalender.`)
    return
  }
  if (!isCalendarDay(value)) throw new HeatingError(400, `${what} ist kein Datum, das es gibt. Bitte wählen Sie den Tag im Kalender.`)
  const year = Number(value.slice(0, 4))
  if (year < DAY_YEAR_MIN || year > DAY_YEAR_MAX) {
    throw new HeatingError(400, `${what} liegt außerhalb der Jahre ${DAY_YEAR_MIN} bis ${DAY_YEAR_MAX}. Bitte prüfen Sie das Jahr.`)
  }
}
// Die Grenzen der Jahre, wie die Felder der Oberfläche sie kennen (`YEAR_MIN`/`YEAR_MAX` in client/src/monthText.ts).
const DAY_YEAR_MIN = 1900
const DAY_YEAR_MAX = 2100

// Ein Tag aus dem Rumpf: Text, oder `null` für keine Angabe. Eine Angabe anderer Art (eine Zahl, ein Wahrheitswert)
// ist eine 400 mit Satz und wird nicht still zu „fehlt“ oder „kein Auszug“.
const dayInput = (what: string) => (v: unknown): string | null => {
  if (v === null || v === undefined) return null
  if (typeof v !== 'string') throw new HeatingError(400, `${what} ist kein Datum. Bitte wählen Sie den Tag im Kalender.`)
  return v
}
const DAY_LABELS = {
  start: 'Der Einzug', personsFrom: 'Der Tag, ab dem die Personenzahl gilt,', end: 'Der Auszug', contractDate: 'Das Vertragsdatum', returnedOn: 'Der Tag der Rückgabe der Wohnung', paymentDate: 'Das Datum der Zahlung',
  readingDate: 'Das Datum der Ablesung', installedOn: 'Der Tag, an dem der Zähler eingebaut wurde,',
} as const

// Ein Verweis auf etwas, das es nicht (mehr) gibt, mit einem Satz statt des Fremdschlüsselfehlers der Datenbank.
const goneText = (what: string): string => `${what} gibt es nicht (mehr), vermutlich wurde ${what.startsWith('Das') ? 'es' : what.startsWith('Die') ? 'sie' : 'er'} inzwischen gelöscht. Bitte laden Sie die Seite neu; gespeichert wurde nichts.`

// Das Zahlungsdatum einer Kostenposition (#255 PR 3): ein Kalendertag oder keine Angabe.
function readPaidOn(v: unknown): string | undefined {
  if (v === null || v === undefined || v === '') return undefined
  if (!isPaidOnDate(v)) throw new PeriodError('Das Zahlungsdatum ist kein gültiges Datum. Bitte wählen Sie es im Kalender.')
  return v
}

// Die Verteilung nach § 82b EStDV (#262): 2 bis 5 Jahre oder keine Angabe; `null` und leer leeren. Ein anderer Wert
// wird abgelehnt statt still verworfen (wie das Zahlungsdatum).
function readSpreadYears(v: unknown): SpreadYears | undefined {
  if (v === null || v === undefined || v === '') return undefined
  if (!isSpreadYears(v)) throw new PeriodError('Für die Steuer verteilen lässt sich auf 2 bis 5 Jahre. Bitte wählen Sie einen dieser Werte oder „nicht verteilen“.')
  return v
}

// Das Jahr des vorzeitigen Endes nach § 82b Abs. 2 EStDV (#262) am Objekt: eine Jahreszahl wie beim Jahr der Zahlung
// (1900 bis 2200, Bedingung `properties_spread_rest_year_valid`) oder `null`.
function readSpreadRestYear(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1900 || v > 2200) {
    throw new PeriodError('Das Jahr, in dem das Objekt verkauft, verschenkt oder vererbt oder die Vermietung beendet wurde, ist keine Jahreszahl zwischen 1900 und 2200. Bitte tragen Sie das Jahr vierstellig ein oder lassen Sie das Feld leer.')
  }
  return v
}

// Nimmt den Wert aus dem Rumpf, wenn der Schlüssel dasteht, sonst den bisherigen.
export function merged<T>(body: unknown, key: string, current: T, read: (value: unknown) => T): T {
  return has(body, key) ? read(raw(body, key)) : current
}

// ---------- Die Staffeln ----------

// Eine Staffel ist eine Liste aus Stichtag und Wert. Steht im Rumpf etwas anderes als eine
// Liste, gilt sie als leer; ein Eintrag ohne brauchbaren Stichtag fällt weg, denn ohne ihn
// wüsste die Berechnung nicht, ab wann er gilt.
//
// **Zwei Einträge zum selben Stichtag werden angenommen, und es gilt der letzte**
// (`lastPerFrom`). Das ist kein Entgegenkommen, sondern die Regel, die legacy/migrate.ts beim Umstieg
// und calc.ts beim Rechnen ohnehin anwenden; sie steht deshalb in schedule.ts und hier nicht
// noch einmal (der Eingang trägt seit #759 eine eingefrorene Kopie, legacy/schedule.ts). Ohne sie
// wäre eine ganz gewöhnliche Eingabe ein Fehler: Stammdaten.tsx setzt für
// eine Staffelzeile ohne Monat den Einzugsmonat ein und prüft nie auf Doppelung, und der
// Stichtag ist in der Datenbank Teil des Primärschlüssels. Der Vermieter bekäme für zwei so
// ausgefüllte Zeilen einen Fehler statt eines gespeicherten Mietverhältnisses, wo die db.json
// es klaglos annahm.
function readEntries<T>(value: unknown, entry: (row: unknown) => T | null): T[] {
  if (!Array.isArray(value)) return []
  const rows: T[] = []
  for (const row of value) {
    const gelesen = entry(row)
    if (gelesen !== null) rows.push(gelesen)
  }
  return rows
}

// Vorauszahlung und Kaltmiete: Es gilt der letzte.
// Jede Stufe braucht einen Monat, den es gibt (#1374), sonst ginge ihr Betrag verloren; eine schon so gespeicherte darf
// unverändert mitkommen, wie bei der Personenzahl.
function readSchedule<T extends { from: string }>(value: unknown, entry: (row: unknown) => T | null, stored: readonly { from: string }[] | undefined, what: string): T[] {
  for (const row of Array.isArray(value) ? value : []) {
    const from = raw(row, 'from')
    if (isCalendarMonth(from) || (typeof from === 'string' && stored?.some((e) => e.from === from))) continue
    throw new RentDataError(`${what}: ${from === undefined || from === null || from === '' ? 'Der Monat, ab dem der Betrag gilt, fehlt' : 'Der Monat, ab dem der Betrag gilt, ist kein Monat, den es gibt'}. Bitte geben Sie ihn an, etwa 01.2025.`)
  }
  return lastPerFrom(readEntries(value, entry))
}

// **Die Personen-Staffel bekommt ihre eigene Regel**, und dafür braucht sie den Einzugstag:
// „es gilt der letzte“ würde hier Personentage verschieben, weil die erste Stufe ab Einzug gilt.
// Die Begründung steht in schedule.ts und ist nachgemessen.
// Jede Stufe braucht einen Tag, den es gibt (#1374); eine schon so gespeicherte darf unverändert mitkommen (`requireDay`).
function readPersonHistory(value: unknown, start: string, stored: readonly PersonEntry[]): PersonEntry[] {
  for (const row of Array.isArray(value) ? value : []) {
    const from = raw(row, 'from')
    if (typeof from === 'string' && stored.some((e) => e.from === from)) continue
    requireDay(undefined, dayInput(DAY_LABELS.personsFrom)(from), DAY_LABELS.personsFrom, true)
  }
  return straightenPersonHistory(readEntries(value, personEntry), start)
}

const personEntry = (row: unknown): PersonEntry | null => {
  const from = asOptionalText(raw(row, 'from'))
  return from === undefined ? null : { from, persons: asNumber(raw(row, 'persons'), 1) }
}
const moneyEntry = (row: unknown): PrepaymentEntry | null => {
  const from = asOptionalText(raw(row, 'from'))
  return from === undefined ? null : { from, monthlyCents: asNumber(raw(row, 'monthlyCents'), 0) }
}

// ---------- Mieterhöhung (#191) ----------

// Eine Angabe zur Mieterhöhung, die keine ist: ein Satz statt eines Datenbankfehlers (400).
export class RentDataError extends Error {
  status = 400 as const
}
const MONTH_FORMAT = /^\d{4}-(0[1-9]|1[0-2])$/
const monthText = (month: string): string => `${month.slice(5, 7)}.${month.slice(0, 4)}`
// Art der Miete: fehlend oder `null` heißt nicht beantwortet; ein unbekannter Wert ist ein Satz, denn still „nicht
// beantwortet“ verlöre die Angabe.
function rentKindOf(v: unknown): RentKind | undefined {
  if (v === null || v === undefined || v === '') return undefined
  const kind = RENT_KINDS.find((k) => k === v)
  if (kind === undefined) throw new RentDataError(RENT_DATA_TEXTS.kind)
  return kind
}
// Art einer Stufe: fehlend heißt `agreement` (die sichere Seite) und wird nicht gespeichert; ein unbekannter Wert ist ein
// Satz und wird nicht still zu `agreement`, sonst wäre eine Modernisierung als Vereinbarung erfasst.
function rentReasonOf(v: unknown): RentChangeReason | undefined {
  if (v === null || v === undefined || v === '') return undefined
  const reason = RENT_CHANGE_REASONS.find((r) => r === v)
  if (reason === undefined) throw new RentDataError(RENT_DATA_TEXTS.reason)
  return reason
}
// Der Indexwert einer Stufe: Monat, Wert mit höchstens einer Nachkommastelle (gespeichert in Zehnteln), Basisjahr.
function rentIndexOf(v: unknown, from: string): RentIndexValue | undefined {
  if (v === null || v === undefined) return undefined
  const where = MONTH_FORMAT.test(from) ? `Stufe ab ${monthText(from)}: ` : ''
  if (!isObject(v)) throw new RentDataError(`${where}${RENT_DATA_TEXTS.indexComplete}`)
  const month = raw(v, 'month')
  const value = raw(v, 'value')
  const base = raw(v, 'base')
  if (month === undefined || month === null || value === undefined || value === null || base === undefined || base === null) throw new RentDataError(`${where}${RENT_DATA_TEXTS.indexComplete}`)
  if (typeof month !== 'string' || !MONTH_FORMAT.test(month)) throw new RentDataError(`${where}${RENT_DATA_TEXTS.indexMonth}`)
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) throw new RentDataError(`${where}${RENT_DATA_TEXTS.indexValue}`)
  const tenths = Math.round(value * 10)
  if (Math.abs(value * 10 - tenths) > 1e-6 || tenths <= 0) throw new RentDataError(`${where}${RENT_DATA_TEXTS.indexValue}`)
  if (typeof base !== 'number' || !Number.isInteger(base) || base < 1950 || base > 2100) throw new RentDataError(`${where}${RENT_DATA_TEXTS.indexBase}`)
  return { month, value: tenths / 10, base }
}
// Eine Stufe der Kaltmiete mit Art und Indexwert (#191). Ohne beides wie jede andere Staffel.
const rentEntry = (row: unknown): RentEntry | null => {
  const money = moneyEntry(row)
  if (money === null) return null
  const reason = rentReasonOf(raw(row, 'reason'))
  const index = rentIndexOf(raw(row, 'index'), money.from)
  return { ...money, ...(reason !== undefined ? { reason } : {}), ...(index !== undefined ? { index } : {}) }
}
// Was nur zusammen mit der Art der Miete stimmt (Wächter am Mietverhältnis): ein Indexwert und die Art „Anpassung einer
// Indexmiete“ nur bei einer Indexmiete, „Stufe einer Staffelmiete“ nur bei einer Staffelmiete. Wer die Art der Miete
// wechselt, nimmt Stufen, die nicht mehr passen, nicht still mit.
function rentScheduleProblem(t: Tenancy): string | null {
  for (const e of t.baseRents) {
    const at = `Die Stufe ab ${monthText(e.from)}`
    if (e.index !== undefined && t.rentKind !== 'index') return `${at} trägt einen Indexwert. Einen Indexwert gibt es nur bei einer Indexmiete. Bitte wählen Sie bei „Art der Miete“ „Indexmiete“ oder entfernen Sie den Indexwert.`
    if (e.reason === 'index' && t.rentKind !== 'index') return `${at} ist als Anpassung einer Indexmiete erfasst. Die gibt es nur bei einer Indexmiete. Bitte wählen Sie bei „Art der Miete“ „Indexmiete“ oder eine andere Art der Stufe.`
    if (e.reason === 'staggered' && t.rentKind !== 'staggered') return `${at} ist als Stufe einer Staffelmiete erfasst. Die gibt es nur bei einer Staffelmiete. Bitte wählen Sie bei „Art der Miete“ „Staffelmiete“ oder eine andere Art der Stufe.`
  }
  return null
}

// Jahreskorrektur: Zeitraumschlüssel ('JJJJ-MM') auf Betrag (#208). Ein Tab von vor dem Update
// schickt noch die nackte Jahreszahl („2024“); sie ist der Kalenderzeitraum 'JJJJ-01' und geht
// einem gleichzeitig mitgeschickten 'JJJJ-01' vor, denn nur ein alter Tab schreibt sie, und dann
// ist sie seine Eingabe. Ob das Objekt diesen Zeitraum hat, prüft `guardTenancy`.
//
// **Verlangt wird genau eine dieser beiden Formen**; für die Jahreszahl gilt dieselbe Grenze, die
// der Validator beim Umstieg zieht. `Number.isInteger(Number(…))` genügte nicht und war zweifach undicht: `Number('')`
// und `Number(' ')` sind 0, ein leerer Schlüssel ergäbe also eine Jahreskorrektur für das Jahr 0.
// Und zwei verschiedene Schlüssel können auf dieselbe Zahl führen („2024“ und „2024.0“), womit
// der zusammengesetzte Primärschlüssel den ganzen Vorgang scheitern ließe: Das Mietverhältnis
// wäre dann überhaupt nicht zu speichern.
const YEAR_KEY = /^\d{4}$/

function readOverrides(value: unknown): Record<string, number> {
  if (!isObject(value)) return {}
  const rows: Record<string, number> = {}
  const legacy: Record<string, number> = {}
  for (const [schluessel, betrag] of Object.entries(Object(value))) {
    const zahl = asOptionalNumber(betrag)
    if (zahl === undefined) continue
    if (YEAR_KEY.test(schluessel)) {
      legacy[calendarPeriod(Number(schluessel))] = zahl
      continue
    }
    const key = parsePeriodKey(schluessel)
    if (key !== null) rows[key] = zahl
  }
  // Schickt der Tab Jahreszahlen, gilt sein Stand vollständig für die Kalenderzeiträume (Durchsicht
  // von #222, M1): Ein 'JJJJ-01' daneben hat er so vom Server bekommen und nicht gemeint, und ein
  // Kalenderzeitraum ohne Jahreszahl ist gelöscht. Sonst bliebe eine zurückgesetzte Korrektur stehen,
  // und die Oberfläche meldete trotzdem „zurückgesetzt“.
  if (Object.keys(legacy).length === 0) return rows
  const others = Object.fromEntries(Object.entries(rows).filter(([key]) => !key.endsWith('-01')))
  return { ...others, ...legacy }
}

// Die Korrekturen der Heizvorauszahlung (Heizung PR 5, D2): je Anlage und Heizperiode eine, die
// letzte gilt. Eine vorläufige trägt ihre Monate; ob sie zur Heizperiode passen, prüft
// `guardHeatingOverrides`. Ein Eintrag ohne Anlage, Schlüssel oder Betrag fällt weg.
function readHeatingOverrides(value: unknown): HeatingPrepaymentOverride[] | undefined {
  if (value === null) return undefined
  if (!Array.isArray(value)) return []
  const byKey = new Map<string, HeatingPrepaymentOverride>()
  for (const row of value) {
    const plantId = asNullableFilled(raw(row, 'plantId'))
    const period = parsePeriodKey(raw(row, 'period'))
    const cents = asOptionalNumber(raw(row, 'cents'))
    if (plantId === null || period === null || cents === undefined) continue
    const provisional = raw(row, 'provisional') === true
    byKey.set(`${plantId}|${period}`, {
      plantId, period, cents, provisional,
      fromMonth: provisional ? parsePeriodKey(raw(row, 'fromMonth')) : null,
      toMonth: provisional ? parsePeriodKey(raw(row, 'toMonth')) : null,
    })
  }
  return [...byKey.values()]
}

// Wohnungs-Kennung zu Prozentanteil. Ein Anteil, der keine Zahl ist, fällt weg.
function readShares(value: unknown): Record<string, number> {
  if (!isObject(value)) return {}
  const rows: Record<string, number> = {}
  for (const [unitId, anteil] of Object.entries(Object(value))) {
    const zahl = asOptionalNumber(anteil)
    if (zahl !== undefined) rows[unitId] = zahl
  }
  return rows
}

// Die Teilnehmer einer Kostenposition (#94): eine Liste von Wohnungs-Kennungen, ohne Doppel.
function readParticipants(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((v): v is string => typeof v === 'string' && v !== ''))]
}

// Die Umlagevereinbarung je Mietverhältnis (#258): eine Liste von Mietverhältnis-Kennungen, ohne Doppel.
function readTenancyIds(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((v): v is string => typeof v === 'string' && v !== ''))]
}

// Vorwegabzug für Gewerbe (#1015): `null` entfernt ihn; eine Angabe, die sich nicht lesen lässt, ist eine 400 mit Satz und
// wird nicht still verworfen (sonst rechnete die Abrechnung ohne den gewollten Vorwegabzug).
function readCommercialShare(value: unknown): CommercialShare | undefined {
  if (value === null || value === undefined) return undefined
  const v = value as { mode?: unknown; amountCents?: unknown; basisPoints?: unknown }
  if (typeof value === 'object' && v.mode === 'amount' && typeof v.amountCents === 'number' && Number.isInteger(v.amountCents)) {
    return { mode: 'amount', amountCents: v.amountCents }
  }
  if (typeof value === 'object' && v.mode === 'percent' && typeof v.basisPoints === 'number' && Number.isInteger(v.basisPoints)) {
    return { mode: 'percent', basisPoints: v.basisPoints }
  }
  throw new ContractError('Der Vorwegabzug für Gewerbe ist entweder ein Betrag in ganzen Cent oder ein Anteil in Hundertstel Prozent.')
}

// Einzelbeträge je Mietverhältnis (#94). Ganze Cent; ein negativer bleibt stehen und wird von
// der Datenbank abgewiesen, damit der Nutzer die Meldung dazu bekommt statt eines still
// verschwundenen Betrags.
function readAmounts(value: unknown): Record<string, number> {
  if (!isObject(value)) return {}
  const rows: Record<string, number> = {}
  for (const [tenancyId, betrag] of Object.entries(Object(value))) {
    const zahl = asOptionalNumber(betrag)
    if (zahl !== undefined && Number.isInteger(zahl)) rows[tenancyId] = zahl
  }
  return rows
}

// Die Angaben der Gemeinschaft (#94). Unvollständig heißt: keine Angabe; die Zahlen prüft die
// Datenbank (Summe der Anlage größer null).
function readExternalBasis(value: unknown): ExternalBasis | null {
  const measure = oneOfOrUndefined(EXTERNAL_MEASURES, raw(value, 'measure'))
  const total = asOptionalNumber(raw(value, 'total'))
  const totalCents = asOptionalNumber(raw(value, 'totalCents'))
  if (!measure || total === undefined || totalCents === undefined || !Number.isInteger(totalCents)) return null
  return { measure, total, totalCents }
}

// Die Aufzählungen kommen aus schema.ts und stehen nicht noch einmal daneben. Beim ersten
// Entwurf standen sie hier abgeschrieben, und drei der Listen waren falsch: „sonstiges“ statt
// „sonstig“, ein erfundenes „warmwasser“, ein fehlendes „teilweise“. Der Übersetzer hat es
// gemeldet, aber genau dafür gibt es die eine Quelle; eine zweite Liste ist immer eine, die
// irgendwann abweicht.
//
// Ein unbekannter Wert wird zu „nichts eingetragen“ statt zu einem Fehler: Die Spalte ließe ihn
// ohnehin nicht zu, und die Prüfbedingung meldete ihn dann als technischen Befund, wo ein leeres
// Feld die ehrlichere Antwort ist.
export const oneOfOrUndefined = <T extends string>(known: readonly T[], value: unknown): T | undefined => {
  const text = asOptionalText(value)
  return known.find((eintrag) => eintrag === text)
}

// ---------- Je Sammlung eine Verschmelzung ----------
//
// Die Gegenrichtung zu den Lesern in read.ts, und wie sie eine benannte Funktion je Sammlung.

// Das Objekt einer Wurzel. Gesetzt wird es beim Anlegen von der Route; ob ein Wechsel erlaubt
// ist und ob ein Verweis dabei über die Objektgrenze zeigte, entscheidet `sameProperty` unten.
const mergedProperty = (body: unknown, current: string): string => merged(body, 'propertyId', current, (v) => asText(v, current))

// Die ortsübliche Warmmiete einer Wohnung (#257). Anders als bei den Staffeln des Mietverhältnisses wird ein
// unvollständiger Eintrag abgelehnt und nicht geradegerückt: Ohne Quelle oder ohne Betrag wäre er kein Vergleichswert,
// und ein still verworfener Eintrag änderte die Werbungskosten. `null` oder eine leere Liste entfernt alle Einträge;
// zwei zum selben Monat: es gilt der letzte, wie bei jeder Staffel.
export class LocalRentError extends Error {
  status = 400
}
const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/
function readLocalRents(value: unknown): LocalRentEntry[] | undefined {
  if (value === null) return undefined
  if (!Array.isArray(value)) throw new LocalRentError('Die ortsübliche Miete wird als Liste von Einträgen erwartet.')
  const entries = value.map((row): LocalRentEntry => {
    const from = raw(row, 'from')
    const monthlyCents = raw(row, 'monthlyCents')
    const source = raw(row, 'source')
    const sourceDate = raw(row, 'sourceDate')
    if (typeof from !== 'string' || !MONTH_KEY.test(from)) throw new LocalRentError('Ortsübliche Miete: Geben Sie den Monat an, ab dem der Wert gilt, etwa 01.2025.')
    if (typeof monthlyCents !== 'number' || !Number.isInteger(monthlyCents) || monthlyCents <= 0) throw new LocalRentError('Ortsübliche Miete: Geben Sie die ortsübliche Warmmiete im Monat als Betrag über 0 € ein.')
    if (typeof source !== 'string' || source.trim() === '') throw new LocalRentError('Ortsübliche Miete: Nennen Sie die Quelle, etwa den Mietspiegel mit Jahr und Spanne.')
    if (typeof sourceDate !== 'string' || !isCalendarDay(sourceDate)) throw new LocalRentError('Ortsübliche Miete: Geben Sie das Datum der Quelle an.')
    return { from, monthlyCents, source: source.trim(), sourceDate }
  })
  const kept = lastPerFrom(entries).sort((a, b) => compareText(a.from, b.from))
  return kept.length > 0 ? kept : undefined
}

// Die Leerstandsmiete (#1199): wie die ortsübliche Miete abgelehnt statt geradegerückt, ohne Quelle.
function readVacancyRents(value: unknown): VacancyRentEntry[] | undefined {
  if (value === null) return undefined
  if (!Array.isArray(value)) throw new LocalRentError('Die Leerstandsmiete wird als Liste von Einträgen erwartet.')
  const entries = value.map((row): VacancyRentEntry => {
    const from = raw(row, 'from')
    const monthlyCents = raw(row, 'monthlyCents')
    if (typeof from !== 'string' || !MONTH_KEY.test(from)) throw new LocalRentError('Leerstandsmiete: Geben Sie den Monat an, ab dem der Wert gilt, etwa 01.2025.')
    if (typeof monthlyCents !== 'number' || !Number.isSafeInteger(monthlyCents) || monthlyCents <= 0) throw new LocalRentError('Leerstandsmiete: Geben Sie die Kaltmiete im Monat als Betrag über 0 € ein.')
    return { from, monthlyCents }
  })
  const kept = lastPerFrom(entries).sort((a, b) => compareText(a.from, b.from))
  return kept.length > 0 ? kept : undefined
}

// Schlüssel (#1198) an Einheit und Objekt: ganz ersetzt, leer oder `null` entfernt alle. Abgelehnt statt geradegerückt.
function readLockKeys(value: unknown): LockKey[] | undefined {
  if (value === null) return undefined
  if (!Array.isArray(value)) throw new LocalRentError('Die Schlüssel werden als Liste erwartet.')
  if (value.length > LOCK_KEYS_MAX) throw new LocalRentError(`Mehr als ${LOCK_KEYS_MAX} Arten von Schlüsseln lassen sich nicht speichern.`)
  const seen = new Set<string>()
  const keys = value.map((row): LockKey => {
    const text = raw(row, 'kind')
    const count = raw(row, 'count')
    const kind = typeof text === 'string' ? cleanLockKeyKind(text) : ''
    if (kind === '') throw new LocalRentError('Schlüssel: Geben Sie an, wofür der Schlüssel ist, etwa Haustür.')
    if (kind.length > LOCK_KEY_KIND_MAX) throw new LocalRentError(`Schlüssel: Die Bezeichnung hat höchstens ${LOCK_KEY_KIND_MAX} Zeichen.`)
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > LOCK_KEY_COUNT_MAX) throw new LocalRentError(`Schlüssel „${kind}“: Geben Sie die Anzahl als ganze Zahl von 1 bis ${LOCK_KEY_COUNT_MAX} ein.`)
    if (seen.has(lockKeyId(kind))) throw new LocalRentError(`Schlüssel „${kind}“ steht doppelt in der Liste. Bitte fassen Sie beide Zeilen zusammen.`)
    seen.add(lockKeyId(kind))
    return { kind, count }
  })
  return keys.length > 0 ? keys : undefined
}
const lockKeyRows = (keys: readonly LockKey[]) => keys.map((k, position) => ({ kind: k.kind, count: k.count, position }))
async function writePropertyLockKeys(db: Executor, propertyId: string, keys: readonly LockKey[]): Promise<void> {
  await db.delete(propertyLockKeys).where(eq(propertyLockKeys.propertyId, propertyId))
  if (keys.length > 0) await db.insert(propertyLockKeys).values(lockKeyRows(keys).map((k) => ({ propertyId, ...k })))
}

// Hauswarttätigkeiten (#830): je Eintrag Art, ab Monat und wahlweise bis Monat (Durchsicht M3, ohne Zeitraum wirkte eine
// Tätigkeit rückwirkend). Ganz ersetzt; leer oder `null` entfernt alle. Unbekanntes, ein Ende vor dem Beginn und zwei
// sich überschneidende Einträge derselben Art sind eine 400 mit Satz.
function readCaretakerTasks(value: unknown): CaretakerTaskSpan[] | undefined {
  if (value === null) return undefined
  if (!Array.isArray(value)) throw new LocalRentError('Die Hauswarttätigkeiten werden als Liste erwartet.')
  const spans = value.map((row): CaretakerTaskSpan => {
    const task = raw(row, 'task')
    const from = raw(row, 'from')
    const until = raw(row, 'until')
    if (!isCaretakerTask(task)) throw new LocalRentError('Hauswarttätigkeit: Wählen Sie Treppenhaus, Winterdienst oder Gartenpflege.')
    if (typeof from !== 'string' || !MONTH_KEY.test(from)) throw new LocalRentError('Hauswarttätigkeit: Geben Sie den Monat an, ab dem der Mieter die Arbeit erledigt, etwa 01.2025.')
    if (until !== undefined && until !== null && (typeof until !== 'string' || !MONTH_KEY.test(until) || until < from)) {
      throw new LocalRentError('Hauswarttätigkeit: Der Monat „bis“ fehlt in der richtigen Form oder liegt vor dem Monat „ab“.')
    }
    return { task, from, ...(typeof until === 'string' ? { until } : {}) }
  })
  const twice = overlappingCaretakerSpans(spans)
  if (twice) throw new LocalRentError(`Hauswarttätigkeit: Zwei Einträge „${twice.task}“ überschneiden sich. Beenden Sie den früheren vor dem Beginn des späteren.`)
  const kept = [...spans].sort((a, b) => compareText(a.task, b.task) || compareText(a.from, b.from))
  return kept.length > 0 ? kept : undefined
}

// Die mit der Miete verrechnete Vergütung für Hauswarttätigkeiten je Monat (#830), wie die direkt gezahlten Kosten ganz
// ersetzt; `null` entfernt.
function readCaretakerFees(value: unknown): PrepaymentEntry[] | undefined {
  if (value === null) return undefined
  if (!Array.isArray(value)) throw new LocalRentError('Die Vergütung für Hauswarttätigkeiten wird als Liste von Einträgen erwartet.')
  const entries = value.map((row): PrepaymentEntry => {
    const from = raw(row, 'from')
    const monthlyCents = raw(row, 'monthlyCents')
    if (typeof from !== 'string' || !MONTH_KEY.test(from)) throw new LocalRentError('Vergütung für Hauswarttätigkeiten: Geben Sie den Monat an, ab dem der Betrag gilt, etwa 01.2025.')
    if (typeof monthlyCents !== 'number' || !Number.isInteger(monthlyCents) || monthlyCents < 0) throw new LocalRentError('Vergütung für Hauswarttätigkeiten: Geben Sie den Betrag im Monat ein, 0 € oder mehr.')
    return { from, monthlyCents }
  })
  const kept = lastPerFrom(entries).sort((a, b) => compareText(a.from, b.from))
  return kept.length > 0 ? kept : undefined
}

function readDirectCharges(value: unknown): PrepaymentEntry[] | undefined {
  if (value === null) return undefined
  if (!Array.isArray(value)) throw new LocalRentError('Die direkt gezahlten Kosten werden als Liste von Einträgen erwartet.')
  const entries = value.map((row): PrepaymentEntry => {
    const from = raw(row, 'from')
    const monthlyCents = raw(row, 'monthlyCents')
    if (typeof from !== 'string' || !MONTH_KEY.test(from)) throw new LocalRentError('Direkt gezahlte Kosten: Geben Sie den Monat an, ab dem der Betrag gilt, etwa 01.2025.')
    if (typeof monthlyCents !== 'number' || !Number.isInteger(monthlyCents) || monthlyCents < 0) throw new LocalRentError('Direkt gezahlte Kosten: Geben Sie den Betrag im Monat ein, 0 € oder mehr.')
    return { from, monthlyCents }
  })
  const kept = lastPerFrom(entries).sort((a, b) => compareText(a.from, b.from))
  return kept.length > 0 ? kept : undefined
}

// Stellplatz am Mietverhältnis (#829). Art: `null` heißt kein Stellplatz, ein unbekannter Wert ist eine 400 (still „kein
// Stellplatz“ nähme dem Mieter einen Posten aus dem Soll). Bezeichnung: leer heißt keine, höchstens 100 Zeichen. Die
// Staffel wie die direkt gezahlten Kosten, ganz ersetzt, `null` entfernt. Abgelehnt wird mit derselben 400 wie dort.
const PARKING_LABEL_MAX = 100
function parkingModeOf(value: unknown): Tenancy['parking'] {
  if (value === null || value === undefined) return undefined
  const mode = PARKING_MODES.find((m) => m === value)
  if (mode === undefined) throw new LocalRentError('Stellplatz: Wählen Sie „mit der Wohnung“, „eigener Posten“ oder keinen Stellplatz.')
  return mode
}
function parkingLabelOf(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined
  if (typeof value !== 'string') throw new LocalRentError('Die Bezeichnung des Stellplatzes ist kein Text.')
  const line = value.trim().replace(/\s+/g, ' ')
  if (line.length > PARKING_LABEL_MAX) throw new LocalRentError(`Die Bezeichnung des Stellplatzes ist zu lang (höchstens ${PARKING_LABEL_MAX} Zeichen).`)
  return line === '' ? undefined : line
}
function readParkingRents(value: unknown): PrepaymentEntry[] | undefined {
  if (value === null) return undefined
  if (!Array.isArray(value)) throw new LocalRentError('Die Miete des Stellplatzes wird als Liste von Einträgen erwartet.')
  const entries = value.map((row): PrepaymentEntry => {
    const from = raw(row, 'from')
    const monthlyCents = raw(row, 'monthlyCents')
    if (typeof from !== 'string' || !MONTH_KEY.test(from)) throw new LocalRentError('Miete des Stellplatzes: Geben Sie den Monat an, ab dem der Betrag gilt, etwa 01.2025.')
    if (typeof monthlyCents !== 'number' || !Number.isInteger(monthlyCents) || monthlyCents < 0) throw new LocalRentError('Miete des Stellplatzes: Geben Sie den Betrag im Monat ein, 0 € oder mehr.')
    return { from, monthlyCents }
  })
  const kept = lastPerFrom(entries).sort((a, b) => compareText(a.from, b.from))
  return kept.length > 0 ? kept : undefined
}
// Was am Mietverhältnis steht, folgt der Art: ohne Stellplatz keine Bezeichnung und keine Staffel, mit der Wohnung keine
// Staffel (sie steckt in der Kaltmiete und zählte sonst doppelt). Geradegerückt statt abgelehnt, denn das Formular
// schickt beim Umstellen der Art die bisherige Staffel noch mit.
function parkingUnitOf(value: unknown): string | undefined {
  if (value === null || value === undefined || value === '') return undefined
  if (typeof value !== 'string') throw new LocalRentError('Der zugeordnete Stellplatz ist unlesbar. Bitte laden Sie die Seite neu.')
  return value
}
function parkingOf(current: Tenancy, body: unknown): Pick<Tenancy, 'parking' | 'parkingLabel' | 'parkingRents' | 'parkingUnitId'> {
  const parking = merged(body, 'parking', current.parking, parkingModeOf)
  if (parking === undefined) return {}
  const parkingLabel = merged(body, 'parkingLabel', current.parkingLabel, parkingLabelOf)
  const parkingRents = parking === 'separate' ? merged(body, 'parkingRents', current.parkingRents, readParkingRents) : undefined
  // Ein eigener Posten ohne Staffel stünde ohne Miete im Mietkonto; das Formular verlangt den Betrag ebenso (parkingBody).
  if (parking === 'separate' && (parkingRents ?? []).length === 0) {
    throw new LocalRentError('Stellplatz: Ein eigener Posten braucht die Miete des Stellplatzes je Monat. Geben Sie sie ein oder wählen Sie „mit der Wohnung“.')
  }
  return { parking, ...(parkingLabel !== undefined ? { parkingLabel } : {}), ...(parkingRents !== undefined ? { parkingRents } : {}), ...withValue('parkingUnitId', merged(body, 'parkingUnitId', current.parkingUnitId, parkingUnitOf)) }
}

// Nutzungswechsel aus einem Rumpf (#259): nur Einträge mit Tag und bekannter Nutzung, danach `usageChangesOf`
// (gültige Tage, am selben Tag der letzte, nach Datum), dieselbe Regel wie beim Rechnen.
// Ist der Inhalt kein Array oder fällt jeder Eintrag weg, ist das eine 400 (Durchsicht): Still geleert verlöre der
// Vermieter seine Staffel. `null` leert ausdrücklich.
const USAGE_CHANGES_TEXT = 'Die Nutzungswechsel brauchen je Zeile einen Tag (JJJJ-MM-TT) und eine Nutzung (vermietet, eigen oder ausgenommen). Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.'
function readUsageChanges(v: unknown): UsageChange[] | undefined {
  if (v === null) return undefined
  if (!Array.isArray(v)) throw new HeatingError(400, USAGE_CHANGES_TEXT)
  const raw = v.flatMap((x): UsageChange[] => {
    if (typeof x !== 'object' || x === null) return []
    const r = x as Record<string, unknown>
    const usage = oneOfOrUndefined(UNIT_USAGES, r.usage)
    return typeof r.from === 'string' && usage ? [{ from: r.from, usage }] : []
  })
  const changes = usageChangesOf({ usageChanges: raw })
  if (v.length > 0 && changes.length === 0) throw new HeatingError(400, USAGE_CHANGES_TEXT)
  return changes
}

// Art der Einheit (#316): bekannt oder nicht gewählt. Ein unbekannter Wert ist eine 400 mit Satz und wird nicht still
// gelöscht: Sonst fiele eine gewählte Art ohne Nachricht auf „nicht gewählt“ zurück.
const UNIT_KIND_TEXT = 'Die Art der Einheit ist Wohnung, Gewerbe, Stellplatz oder Lager, oder sie bleibt offen. Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.'
function readUnitKind(v: unknown): UnitKind | undefined {
  if (v === null || v === undefined || v === '') return undefined
  if (!isUnitKind(v)) throw new HeatingError(400, UNIT_KIND_TEXT)
  return v
}
// Die Staffel der Art (#316) wie die Nutzungswechsel: Einträge mit Tag und bekannter Art, danach `kindChangesOf`
// (gültige Tage, am selben Tag der letzte, nach Datum). Fällt jeder Eintrag weg, ist das eine 400; `null` leert.
const KIND_CHANGES_TEXT = 'Die Wechsel der Art brauchen je Zeile einen Tag (JJJJ-MM-TT) und eine Art (Wohnung, Gewerbe, Stellplatz oder Lager). Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.'
function readKindChanges(v: unknown): UnitKindChange[] | undefined {
  if (v === null) return undefined
  if (!Array.isArray(v)) throw new HeatingError(400, KIND_CHANGES_TEXT)
  const raw = v.flatMap((x): UnitKindChange[] => {
    if (typeof x !== 'object' || x === null) return []
    const r = x as Record<string, unknown>
    return typeof r.from === 'string' && isUnitKind(r.kind) ? [{ from: r.from, kind: r.kind }] : []
  })
  const changes = kindChangesOf({ kindChanges: raw })
  if (v.length > 0 && changes.length === 0) throw new HeatingError(400, KIND_CHANGES_TEXT)
  return changes
}

function mergeUnit(current: Unit, body: unknown): Unit {
  return {
    id: current.id,
    propertyId: mergedProperty(body, current.propertyId),
    name: merged(body, 'name', current.name, (v) => asText(v, '')),
    areaM2: merged(body, 'areaM2', current.areaM2, (v) => asNumber(v, 0)),
    // `typeof v === 'boolean'` und nicht `!!v`: In JavaScript wäre die Zeichenkette „false“ wahr.
    participates: merged(body, 'participates', current.participates, (v) => asBoolean(v, false)),
    selfUsed: merged(body, 'selfUsed', current.selfUsed, asOptionalBoolean),
    selfPersons: merged(body, 'selfPersons', current.selfPersons, asOptionalNumber),
    mea: merged(body, 'mea', current.mea, asOptionalNumber),
    // Nur bekannte Zählertypen, jeder einmal (#117).
    noConnection: merged(body, 'noConnection', current.noConnection, (v) => (Array.isArray(v) ? [...new Set(v.filter((x): x is MeterType => oneOfOrUndefined(METER_TYPES, x) !== undefined))] : undefined)),
    // Nutzungswechsel (#259): gültige Tage und bekannte Nutzungen, am selben Tag der letzte, nach Datum
    // (`usageChangesOf`, dieselbe Regel wie beim Rechnen). Krumm wird geradegerückt, nicht abgelehnt.
    usageChanges: merged(body, 'usageChanges', current.usageChanges, readUsageChanges),
    kind: merged(body, 'kind', current.kind ?? undefined, readUnitKind),
    kindChanges: merged(body, 'kindChanges', current.kindChanges, readKindChanges),
    rooms: merged(body, 'rooms', current.rooms, asOptionalNumber),
    // Die Wohnung, in der die Einheit als Zimmer liegt (#573); `null` oder leer löst die Verknüpfung.
    parentUnitId: merged(body, 'parentUnitId', current.parentUnitId, (v) => (typeof v === 'string' && v !== '' ? v : undefined)),
    floor: merged(body, 'floor', current.floor, asOptionalText),
    // Anschrift des Eingangs (#964): eine Zeile, getrimmt; leer oder `null` heißt die des Objekts.
    ...withValue('address', merged(body, 'address', current.address, (v) => nullableLine(v, 'Die Anschrift der Wohnung') || undefined)),
    notes: merged(body, 'notes', current.notes, asOptionalText),
    localRents: merged(body, 'localRents', current.localRents, readLocalRents),
    ...withValue('vacancyRents', merged(body, 'vacancyRents', current.vacancyRents, readVacancyRents)),
    ...withValue('lockKeys', merged(body, 'lockKeys', current.lockKeys, readLockKeys)),
    // Merkmale (#1156): die Schreibweise der ersten Verwendung setzt `writeUnitFeatures`.
    ...withValue('features', merged(body, 'features', current.features, readFeatures)),
  }
}

// Die Fälligkeit der Miete (#334): Regel und Tag gehören zusammen. Der Tag gilt nur beim festen Tag; wechselt die Regel,
// ohne dass der Rumpf einen Tag nennt, fällt der gespeicherte weg (wie die Art der Selbstversorgung). Ein Tag bei einer
// anderen Regel, ein fehlender oder einer außerhalb von 1 bis 31 ist eine 400 mit Satz, nie still geradegerückt: Sonst
// rechnete das Mietkonto mit einer anderen Fälligkeit als der eingetragenen. `null` heißt gesetzlich.
function mergedRentDue(current: Tenancy, body: unknown): Pick<Tenancy, 'rentDue' | 'rentDueDay'> {
  const rentDue = merged(body, 'rentDue', current.rentDue, (v) => {
    if (v === null || v === undefined) return undefined
    const rule = RENT_DUE_RULES.find((r) => r === v)
    if (rule === undefined) throw new LetterInputError(RENT_DUE_TEXTS.rule)
    return rule
  })
  const sent = has(body, 'rentDueDay') ? raw(body, 'rentDueDay') : undefined
  if (rentDue !== 'dayOfMonth') {
    if (sent !== undefined && sent !== null) throw new LetterInputError(RENT_DUE_TEXTS.dayWithoutRule)
    return rentDue === undefined ? {} : { rentDue }
  }
  const day = has(body, 'rentDueDay') ? sent : current.rentDueDay
  if (day === undefined || day === null) throw new LetterInputError(RENT_DUE_TEXTS.dayMissing)
  if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > 31) throw new LetterInputError(RENT_DUE_TEXTS.dayRange)
  return { rentDue, rentDueDay: day }
}

function mergeTenancy(current: Tenancy, body: unknown): Tenancy {
  // Der Einzugstag zuerst: Die Personen-Staffel wird gegen ihn geradegerückt, und im selben
  // Rumpf kann beides stehen.
  const start = merged(body, 'start', current.start, (v) => dayInput(DAY_LABELS.start)(v) ?? '')
  const { rentDue, rentDueDay } = mergedRentDue(current, body)
  const persons = merged(body, 'personHistory', current.personHistory, (v) => readPersonHistory(v, start, current.personHistory))
  return {
    id: current.id,
    unitId: merged(body, 'unitId', current.unitId, (v) => asText(v, '')),
    tenantName: merged(body, 'tenantName', current.tenantName, (v) => asText(v, '')),
    // Mieternummer (#902): eine Zeile, getrimmt; leer oder `null` heißt keine.
    ...withValue('tenantNumber', merged(body, 'tenantNumber', current.tenantNumber, (v) => nullableLine(v, 'Die Mieternummer') || undefined)),
    // Zahlungsweg (#945): nur Lastschrift wird gespeichert; 'ueberweisung', null und Unbekanntes heißen Überweisung.
    ...withValue('paymentMethod', merged(body, 'paymentMethod', current.paymentMethod, (v) => (v === 'lastschrift' ? 'lastschrift' as const : undefined))),
    persons: personsOf(persons, merged(body, 'persons', current.persons, (v) => asNumber(v, 1))),
    personHistory: persons,
    start,
    // Ein leerer Auszug heißt wie `null`: Das Mietverhältnis läuft.
    end: merged(body, 'end', current.end, (v) => asNullableFilled(dayInput(DAY_LABELS.end)(v))),
    prepayments: merged(body, 'prepayments', current.prepayments, (v) => readSchedule<PrepaymentEntry>(v, moneyEntry, current.prepayments, 'Vorauszahlung')),
    flatRates: merged(body, 'flatRates', current.flatRates, (v) => (v === null ? undefined : readSchedule<PrepaymentEntry>(v, moneyEntry, current.flatRates, 'Pauschale'))),
    // #257: wie die Pauschale ganz ersetzt; `null` entfernt. Ein Monat, der keiner ist, oder ein negativer Betrag ist
    // eine 400 mit eigenem Satz, denn sonst schlüge der Fremdschlüssel- oder Prüfbedingungsfehler durch.
    directCharges: merged(body, 'directCharges', current.directCharges, readDirectCharges),
    // Stellplatz am Mietverhältnis (#829).
    ...parkingOf(current, body),
    // #830: Hauswarttätigkeiten und ihre verrechnete Vergütung, je ganz ersetzt; `null` oder leer entfernt.
    caretakerTasks: merged(body, 'caretakerTasks', current.caretakerTasks, readCaretakerTasks),
    caretakerFees: merged(body, 'caretakerFees', current.caretakerFees, readCaretakerFees),
    // #982: Kleinreparaturklausel, ganz ersetzt; `null` entfernt.
    ...withValue('smallRepair', merged(body, 'smallRepair', current.smallRepair, (v) => {
      const read = readSmallRepairClause(v)
      if ('problem' in read) throw new LocalRentError(read.problem)
      return read.clause
    })),
    // Heizstaffel und Heizkorrekturen (Heizung PR 5): wie die Pauschale ganz ersetzt.
    heatingPrepayments: merged(body, 'heatingPrepayments', current.heatingPrepayments, (v) => (v === null ? undefined : readSchedule<PrepaymentEntry>(v, moneyEntry, current.heatingPrepayments, 'Heizkostenvorauszahlung'))),
    heatingPrepaymentOverrides: merged(body, 'heatingPrepaymentOverrides', current.heatingPrepaymentOverrides, readHeatingOverrides),
    prepaymentOverrides: merged(body, 'prepaymentOverrides', current.prepaymentOverrides, readOverrides),
    baseRents: merged(body, 'baseRents', current.baseRents, (v) => readSchedule<RentEntry>(v, rentEntry, current.baseRents, 'Kaltmiete')),
    email: merged(body, 'email', current.email, asOptionalText),
    phone: merged(body, 'phone', current.phone, asOptionalText),
    correspondenceAddress: merged(body, 'correspondenceAddress', current.correspondenceAddress, asOptionalText),
    // Die Anrede im Anschreiben (#415, Teil 2); leer heißt „Guten Tag {Name},“.
    letterSalutation: merged(body, 'letterSalutation', current.letterSalutation, (v) => (nullableLine(v, 'Die Anrede im Brief') ?? '') || undefined),
    // Geprüft nur, wenn sie neu gesetzt oder geändert wird (#279, siehe iban.ts).
    iban: merged(body, 'iban', current.iban, (v) => acceptIban(v, current.iban, IBAN_LABELS.tenancy) ?? undefined),
    contractDate: merged(body, 'contractDate', current.contractDate, (v) => dayInput(DAY_LABELS.contractDate)(v) ?? undefined),
    // Tag der Rückgabe der Wohnung (#1071, § 548 Abs. 1 Satz 2 BGB); leer heißt keine Angabe.
    returnedOn: merged(body, 'returnedOn', current.returnedOn, (v) => dayInput(DAY_LABELS.returnedOn)(v) || undefined),
    depositCents: merged(body, 'depositCents', current.depositCents, asOptionalNumber),
    depositStatus: merged(body, 'depositStatus', current.depositStatus, (v) => oneOfOrUndefined(DEPOSIT_STATUS, v)),
    // Form der Sicherheit (#228): null oder ein unbekannter Wert heißt keine Angabe.
    depositForm: merged(body, 'depositForm', current.depositForm, (v) => oneOfOrUndefined(DEPOSIT_FORMS, v)),
    // Einbehalt beim Auszug (#228): null oder leer heißt keiner; dass ein Betrag einen Grund hat, prüft guardTenancy.
    depositHoldCents: merged(body, 'depositHoldCents', current.depositHoldCents, holdCentsOf),
    depositHoldNote: merged(body, 'depositHoldNote', current.depositHoldNote, holdNoteOf),
    // Nebenkostenmodell (#93): ein unbekannter Wert heißt wie null die Abrechnung.
    costModel: merged(body, 'costModel', current.costModel, (v) => oneOfOrUndefined(COST_MODELS, v)),
    heatingModel: merged(body, 'heatingModel', current.heatingModel, (v) => oneOfOrUndefined(HEATING_MODELS, v)),
    // Durchsicht S-2: die Art der Selbstversorgung; gespeichert nur bei `selfSupply` (`tenancyRow`).
    selfSupplyKind: merged(body, 'selfSupplyKind', current.selfSupplyKind, (v) => oneOfOrUndefined(SELF_SUPPLY_KINDS, v)),
    // Mitteilung nach § 5d Abs. 4 CO2KostAufG (Heizung PR 18, Abweichung 3 des Plans).
    halfSplitNoticeOn: merged(body, 'halfSplitNoticeOn', current.halfSplitNoticeOn, (v) => isoDateOrNull(v, 'Der Tag der Mitteilung nach § 5d Abs. 4 CO2KostAufG') ?? undefined),
    // An Angehörige vermietet (#96 PR 2): gespeichert nur „ja“; „nein“ und leer sind das bisherige Verhalten. Ein anderer
    // Wert wird abgelehnt und nicht still zu „nein“, sonst fehlte die Angabe in Zeile 10 der Anlage V.
    relative: merged(body, 'relative', current.relative, (v) => (nullableBoolean(v, 'An Angehörige vermietet') === true ? true : undefined)),
    // Fälligkeit der Miete (#334): gespeichert nur, was vom Gesetz abweicht; die erste Miete bei Beginn nur „ja“.
    ...(rentDue !== undefined ? { rentDue } : {}),
    ...(rentDueDay !== undefined ? { rentDueDay } : {}),
    ...(merged(body, 'firstRentAtStart', current.firstRentAtStart, (v) => (nullableBoolean(v, 'Erste Miete schon bei Mietbeginn fällig') === true ? true : undefined)) === true ? { firstRentAtStart: true } : {}),
    // Mieterhöhung (#191): Art der Miete und Ausschluss; `null` heißt nicht beantwortet und wird nicht gespeichert.
    ...withValue('rentKind', merged(body, 'rentKind', current.rentKind ?? undefined, rentKindOf)),
    ...withValue('rentIncreaseExcluded', merged(body, 'rentIncreaseExcluded', current.rentIncreaseExcluded ?? undefined, (v) => nullableBoolean(v, '„Schließt der Vertrag Mieterhöhungen aus?“') ?? undefined)),
    // Umsatzsteuer (#316, S1-4): Staffel, Bestätigungen, Frage 10; `null` oder leer entfernt. Das Kurzzeichen kommt nie
    // aus dem Rumpf, es entsteht mit der ersten Rechnung.
    ...withValue('vat', merged(body, 'vat', current.vat, readVatSteps)),
    ...withValue('vatConfirmations', merged(body, 'vatConfirmations', current.vatConfirmations, readVatConfirmations)),
    ...withValue('prepaymentInvoiced', merged(body, 'prepaymentInvoiced', current.prepaymentInvoiced, readPrepaymentInvoiced)),
    ...withValue('code', current.code),
    notes: merged(body, 'notes', current.notes, asOptionalText),
  }
}

// Ein Feld nur mit Wert: So hat ein Mietverhältnis ohne Angabe den Schlüssel gar nicht, wie es read.ts liest.
const withValue = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } =>
  (value === undefined ? {} : { [key]: value }) as { [P in K]?: V }

// Der Zeitraum einer Kostenposition (#208). `period` geht vor; ein Tab von vor dem Update schickt
// stattdessen `year`, und das ist der Kalenderzeitraum dieses Jahres. Ob das Objekt den Zeitraum
// hat, prüft `guardCostItem`. Ein ungültiger Zeitraum wird abgelehnt und nicht still durch den
// bisherigen ersetzt (Durchsicht von #222, M3): Gespeichert wäre dann etwas anderes als geschickt.
function mergedPeriod(body: unknown, current: PeriodKey): PeriodKey {
  if (has(body, 'period')) {
    const key = parsePeriodKey(raw(body, 'period'))
    if (key === null) throw new PeriodError('Ungültiger Zeitraum: erwartet wird der Monat des Beginns als JJJJ-MM, etwa 2025-05.')
    return key
  }
  const year = raw(body, 'year')
  return typeof year === 'number' && Number.isInteger(year) && year > 0 && year < 10000 ? calendarPeriod(year) : current
}

function mergeCostItem(current: CostItem, body: unknown): CostItem {
  const period = mergedPeriod(body, current.period)
  const shares = merged(body, 'customShares', current.customShares, (v) => (v === null ? null : readShares(v)))
  const external = merged(body, 'externalBasis', current.externalBasis, readExternalBasis)
  const amounts = merged(body, 'tenancyAmounts', current.tenancyAmounts, (v) => (v === null ? null : readAmounts(v)))
  const amountsVat = merged(body, 'tenancyAmountsVat', current.tenancyAmountsVat, (v) => (v === null ? null : readAmounts(v)))
  const selfAmounts = merged(body, 'selfAmounts', current.selfAmounts, (v) => (v === null ? null : readAmounts(v)))
  const notAgreed = merged(body, 'notAgreedTenancyIds', current.notAgreedTenancyIds, (v) => (v === null ? null : readTenancyIds(v)))
  const named = merged(body, 'namedTenancyIds', current.namedTenancyIds, (v) => (v === null ? null : readTenancyIds(v)))
  // Bezugszähler und Rest (#98): nur beim Schlüssel `meter`. Wechselt der Schlüssel, ohne dass der Rumpf die Angabe nennt,
  // fällt sie weg (wie die Direktzuordnung beim Schlüsselwechsel); sie ausdrücklich zu schicken, prüft `guardMeterRest`.
  const key = merged(body, 'key', current.key, (v) => oneOfOrUndefined(COST_KEYS, v) ?? current.key)
  // Teilnehmer gibt es nur, wo sie wirken (#94, #1415): Bei Direktzuordnung und vereinbarten Anteilen sagt der Schlüssel selbst,
  // wer trägt. Geschickte und stehen gebliebene fallen dort weg (geradegerückt wie die übrigen Angaben des alten Schlüssels).
  const givenParticipants = merged(body, 'participantUnitIds', current.participantUnitIds, (v) => (v === null ? null : readParticipants(v)))
  const participants = givenParticipants && !PARTICIPANT_KEYS.includes(key) ? null : givenParticipants
  const meterRest = !has(body, 'meterRest') && key !== 'meter' ? undefined : merged(body, 'meterRest', current.meterRest ?? undefined, readMeterRest)
  const category = merged(body, 'category', current.category, (v) => asText(v, ''))
  const operatingPower = merged(body, 'operatingPower', current.operatingPower, (v) => oneOfOrUndefined(OPERATING_POWER, v))
  const operatingPowerItemId = merged(body, 'operatingPowerItemId', current.operatingPowerItemId, (v) => (typeof v === 'string' && v !== '' ? v : undefined))
  // #270: Ob ein Abzug ohne Verweis dem Messdienst gemeldet ist. Wird er verknüpft oder ist er kein Abzug mehr, fällt die
  // Angabe weg (geradegerückt statt abgelehnt: ein alter Tab schickt das Feld nicht mit).
  const reported = merged(body, 'operatingPowerReported', current.operatingPowerReported, (v) => (typeof v === 'boolean' ? v : undefined))
  const operatingPowerReported = operatingPower === 'deduction' && operatingPowerItemId === undefined ? reported : undefined
  // #704: Sammelbetrag des Messdienstes, nur bei „Heizung und Warmwasser“ mit Einzelbeträgen. Wechselt Kostenart oder
  // Schlüssel, fällt die Angabe weg (geradegerückt statt abgelehnt, wie beim Betriebsstrom: ein alter Tab schickt das
  // Feld nicht mit, und der Haken wäre an der neuen Position ohne Bedeutung).
  const includesWater = allowsIncludesWater({ category, key }) && merged(body, 'includesWater', current.includesWater, (v) => v === true) === true
  // #830, Durchsicht M2: vom Mieter als Hauswart erledigt, nur bei den Kostenarten der Hauswarttätigkeiten. Bei jedem
  // Wechsel der Kostenart fällt die Angabe weg, auch zwischen zwei Tätigkeiten, außer der Rumpf nennt sie ausdrücklich
  // (geradegerückt statt abgelehnt: ein alter Tab schickt das Feld nicht mit).
  const caretakerKept = category === current.category ? current.doneByCaretaker : undefined
  const doneByCaretaker = isCaretakerTask(category) && merged(body, 'doneByCaretaker', caretakerKept, (v) => (v === true ? true : undefined)) === true
  // #982: Kleinreparatur des Mieters. Wechselt die Kostenart, fällt die Zuordnung weg, außer der Rumpf nennt sie (dann
  // prüft `guardSmallRepair` die Kostenart). Ist die Erstattung schon bezahlt, lehnt `guardSmallRepair` den Wechsel ab
  // (Gegenprüfung; seit #1035 über die Zahlungen im Mietkonto). Die Route nennt eine weggefallene unbezahlte.
  const smallRepair = merged(body, 'smallRepair', category === current.category ? current.smallRepair : undefined, (v) => {
    const read = readSmallRepairAssignment(v)
    if ('problem' in read) throw new LocalRentError(read.problem)
    return read.assignment
  })
  // #801: Art der Geräte und vereinbarte Mietverhältnisse, nur beim Schlüssel nach Geräten. Wechselt der Schlüssel weg,
  // fallen beide weg (geradegerückt wie die Direktzuordnung); ob die Art passt, prüft `guardDeviceKey`.
  const deviceKind = key !== 'devices' ? undefined : merged(body, 'deviceKind', current.deviceKind, (v) => (v === null || v === undefined ? undefined : typeof v === 'string' ? v as EquipmentKind : NOT_A_KIND))
  const keyAgreed = key !== 'devices' ? undefined : merged(body, 'keyAgreedTenancyIds', current.keyAgreedTenancyIds ?? undefined, (v) => (v === null ? undefined : readTenancyIds(v)))
  // #1015: Vorwegabzug für Gewerbe. Passt er nach einem Wechsel von Schlüssel oder Kostenart nicht mehr und nennt der Rumpf
  // ihn nicht, fällt er weg (geradegerückt wie die Art der Geräte); ausdrücklich geschickt prüft ihn `guardCostItem`.
  const commercial = merged(body, 'commercialShare', current.commercialShare, readCommercialShare)
  const commercialKept = commercial !== undefined && (has(body, 'commercialShare') ||
    allowsCommercialShare({ category, key, operatingPower: operatingPower ?? null }))
  return {
    id: current.id,
    propertyId: mergedProperty(body, current.propertyId),
    period,
    category,
    description: merged(body, 'description', current.description, (v) => asText(v, '')),
    vendor: merged(body, 'vendor', current.vendor, asOptionalText),
    amountCents: merged(body, 'amountCents', current.amountCents, (v) => asNumber(v, 0)),
    key,
    // `null` ist hier ein ausdrücklicher Wert: Beim Wechsel des Umlageschlüssels wird die
    // Direktzuordnung bewusst zurückgesetzt (siehe saveItem in Kosten.tsx).
    directUnitId: merged(body, 'directUnitId', current.directUnitId, asNullableText),
    meterType: merged(body, 'meterType', current.meterType, (v) => oneOfOrUndefined(METER_TYPES, v) ?? null),
    // Das Feld nur, wenn es eines gibt: Ein `customShares: undefined` neben einer Position ohne
    // vereinbarte Anteile wäre ein Feld, das vorher nicht dastand.
    ...(shares === undefined ? {} : { customShares: shares }),
    ...(participants === undefined ? {} : { participantUnitIds: participants }),
    ...(external === undefined ? {} : { externalBasis: external }),
    ...(amounts === undefined ? {} : { tenancyAmounts: amounts }),
    // Die Steuer je Einzelbetrag (#316, S1-6d) gibt es nur bei Einzelbeträgen; ein Wechsel des Schlüssels nimmt sie mit.
    ...(key !== 'amounts' || amountsVat === undefined || amountsVat === null || Object.keys(amountsVat).length === 0 ? {} : { tenancyAmountsVat: amountsVat }),
    ...(selfAmounts === undefined ? {} : { selfAmounts }),
    ...(notAgreed === undefined ? {} : { notAgreedTenancyIds: notAgreed }),
    ...(named === undefined ? {} : { namedTenancyIds: named }),
    ...(doneByCaretaker ? { doneByCaretaker: true as const } : {}),
    ...(smallRepair === undefined ? {} : { smallRepair }),
    ...(deviceKind === undefined ? {} : { deviceKind }),
    ...(key === 'devices' ? { keyAgreedTenancyIds: keyAgreed ?? [] } : {}),
    ...(commercialKept ? { commercialShare: commercial } : {}),
    ...(meterRest === undefined ? {} : { meterRest }),
    ...roomSplitField(roomSplitOf(key, has(body, 'roomSplit') ? raw(body, 'roomSplit') : current.roomSplit)),
    labor35aCents: merged(body, 'labor35aCents', current.labor35aCents, asOptionalNumber),
    // Die Art der Arbeitskosten (#698): nur mit Wert; `null` leert, ein unbekannter Wert gilt als nicht angegeben.
    ...withValue('labor35aKind', merged(body, 'labor35aKind', current.labor35aKind, readLabor35aKind)),
    invoiceFile: merged(body, 'invoiceFile', current.invoiceFile, asOptionalText),
    // `null` leert, wie bei den übrigen optionalen Feldern (#208).
    serviceFrom: merged(body, 'serviceFrom', current.serviceFrom, asOptionalText),
    serviceTo: merged(body, 'serviceTo', current.serviceTo, asOptionalText),
    // Ein Abzug beim Betriebsstrom hat kein eigenes Jahr der Zahlung (#267): Er steht im Jahr seiner Stromrechnung,
    // abgeleitet in outflow.ts. Ein Wert, auch aus der Zeit davor, wird beim Speichern geleert.
    taxYear: operatingPower === 'deduction' ? undefined : merged(body, 'taxYear', current.taxYear, asOptionalNumber),
    // Das Zahlungsdatum (#255 PR 3): wie das Jahr nie am Abzug, der mit seiner Stromrechnung abfließt. `null` oder leer
    // leert; was kein Kalendertag ist, wird abgelehnt statt still verworfen.
    paidOn: operatingPower === 'deduction' ? undefined : merged(body, 'paidOn', current.paidOn, readPaidOn),
    heatingPart: merged(body, 'heatingPart', current.heatingPart, (v) => oneOfOrUndefined(HEATING_PARTS, v)),
    // Ziel bei Heizkosten (Heizung PR 10).
    heatingTarget: merged(body, 'heatingTarget', current.heatingTarget, (v) => oneOfOrUndefined(HEATING_TARGETS, v)),
    // Die Heizanlage der Position (Heizung PR 4). Nur die Kostenart Heizung und Warmwasser gehört zu
    // einer Anlage; wechselt die Kostenart, fällt die Anlage weg. `undefined` heißt „nicht
    // angegeben“: bei einer neuen Position und bei einer, die gerade zur Heizposition wird
    // (Durchsicht von #230). Dann setzen `insert` und `replace` die Anlage des Objekts
    // (`defaultHeatingPlant`); eine Heizposition, die schon eine Kostenart Heizung hatte, behält ihre.
    heatingPlantId: category !== HEATING_CATEGORY
      ? null
      : has(body, 'heatingPlantId')
        ? asNullableFilled(raw(body, 'heatingPlantId'))
        : current.category === HEATING_CATEGORY ? (current.heatingPlantId ?? null) : undefined,
    // Die Lieferung (Heizung PR 7); `null` löst die Verknüpfung.
    fuelDeliveryId: merged(body, 'fuelDeliveryId', current.fuelDeliveryId, asNullableFilled),
    // Betriebsstrom (Heizung PR 15). `null` leert; fehlt das Feld, bleibt die Angabe (Review Focus 3,
    // ein alter Tab). Eine leere Grundlage gilt als keine.
    operatingPower,
    operatingPowerItemId,
    operatingPowerBasis: merged(body, 'operatingPowerBasis', current.operatingPowerBasis, (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined)),
    operatingPowerGeneralId: merged(body, 'operatingPowerGeneralId', current.operatingPowerGeneralId, (v) => (typeof v === 'string' && v !== '' ? v : undefined)),
    ...(operatingPowerReported !== undefined ? { operatingPowerReported } : {}),
    ...(includesWater ? { includesWater: true } : {}),
    // Die Quelle (#455) kommt nie aus dem Rumpf: Gesetzt wird sie nur von den Schreibwegen der Teile
    // (`writeCostItemParts`), sonst hängte ein alter Tab eine Position an eine fremde Rechnung.
    ...(current.sourceId !== undefined ? { sourceId: current.sourceId } : {}),
    // Die Verteilung nach § 82b EStDV (#262); ob sie hier gewählt werden darf, prüft `requireSpread`.
    ...spreadField(merged(body, 'spreadYears', current.spreadYears, readSpreadYears)),
    // Umsatzsteuer (#316, S1-4): enthaltene Steuer, je Satz und Rechnungsdatum; ob sie zusammenpassen, prüft
    // `requireInputVat`. Nur mit Wert, damit eine Position ohne Angabe sich liest wie vorher.
    ...withValue('inputVatCents', merged(body, 'inputVatCents', current.inputVatCents ?? null, readInputVatCents) ?? undefined),
    ...withValue('inputVatByRate', merged(body, 'inputVatByRate', current.inputVatByRate ?? null, readInputVatByRate) ?? undefined),
    ...withValue('invoiceDate', merged(body, 'invoiceDate', current.invoiceDate ?? null, readInvoiceDate) ?? undefined),
    // Die Notiz (#703): nur mit Text, damit eine Position ohne sich liest wie vorher. Kein Schreibweg der Teile setzt sie
    // aus dem Rumpf; sie kommt mit `current` (`same` in SPLIT_FIELDS).
    // Durchsicht #703, S1: Die Grenze gilt nur für eine neue oder geänderte Notiz. Eine zusammengefasste darf darüber
    // liegen (`rewriteCostItemFamily` kürzt nie); schickt das Formular sie unverändert mit, sperrt sie das Speichern nicht.
    ...withValue('note', merged(body, 'note', current.note, (v) => (v === current.note ? current.note : readCostNote(v)))),
  }
}

// Die enthaltene Steuer einer Position (#316): zwischen 0 und dem Betrag, je Satz mit passender Summe (vatData.ts).
export function requireInputVat(c: CostItem): void {
  const problem = inputVatProblem(c.amountCents, { inputVatCents: c.inputVatCents ?? null, inputVatByRate: c.inputVatByRate ?? null, invoiceDate: c.invoiceDate ?? null })
  if (problem !== null) throw new VatDataError(400, problem)
}

const roomSplitField = (v: CostItem['roomSplit']): Pick<CostItem, 'roomSplit'> => (v === undefined ? {} : { roomSplit: v })

// Das Feld nur, wenn es eine Wahl gibt: Eine Position ohne Verteilung liest sich Schlüssel für Schlüssel wie vorher.
const spreadField = (v: SpreadYears | undefined): Pick<CostItem, 'spreadYears'> => (v === undefined ? {} : { spreadYears: v })

// Die Einheit eines Zählers beim Speichern (#342), nach dem Muster der IBAN (#279, iban.ts). **Abgelehnt wird nur
// eine neue oder geänderte Einheit**, die die Sparte nicht kennt (kWh, MWh, GJ bei Wärme; m³, l bei Wasser; kWh,
// MWh bei Strom; shared/meterUnits.ts). Eine gespeicherte, die eine Seite unverändert mitschickt (normiert
// verglichen), bleibt, wie sie ist, auch wenn sie unbekannt ist: Sie kam vor der Prüfung, über ein Backup oder den
// Umstieg herein, und die Abrechnung warnt, wo sie neben anderen Einheiten steht (`meter.unit-unknown`). Eine
// bekannte wird in ihrer Schreibweise gespeichert („mwh“ wird „MWh“). **Leer** (Durchsicht K1): Bei Sparten mit
// Auswahl nimmt der Server keine neue leere Einheit an; eine gespeicherte leere darf unverändert mitkommen.
function acceptMeterUnit(type: MeterType, value: string, stored: string, isNew: boolean): string {
  if (value.trim() === '') {
    if (hasKnownUnits(type) && (isNew || stored.trim() !== '')) {
      throw new HeatingError(400, 'Bitte wählen Sie die Einheit, die der Zähler zeigt; ohne Einheit lässt sich sein Verbrauch nicht mit dem anderer Zähler verrechnen.')
    }
    return value
  }
  if (unitKey(type, value) === unitKey(type, stored) && stored !== '') return stored
  const problem = unitProblem(type, value)
  if (problem !== null) throw new HeatingError(400, problem)
  return unitLabel(type, value)
}

// #1263: nur am Stromzähler. Wechselt die Sparte, fällt sie weg wie das Eichjahr am Heizkostenverteiler; der Verlauf nimmt es zurück.
function mergeMarketLocation(type: MeterType, current: Meter, body: unknown): string | null {
  const sent = merged(body, 'marketLocation', type === 'strom' ? current.marketLocation ?? null : null, (v) => {
    if (v === null || v === undefined) return null
    if (typeof v !== 'string') throw new HeatingError(400, 'Die Marktlokation ist kein Text. Bitte senden Sie sie als Text aus elf Ziffern, oder lassen Sie das Feld leer.')
    return asNullableFilled(normalizeMarketLocation(v))
  })
  if (type !== 'strom' && sent !== null) {
    throw new HeatingError(400, 'Eine Marktlokation gibt es nur am Stromzähler. Lassen Sie das Feld leer, oder wählen Sie die Sparte Strom.')
  }
  return sent
}

// #1023: nur am Stromzähler. Wechselt die Sparte, fällt die Angabe weg (Stände mit zwei Tarifen lehnt `guardTwoTariffs` dann ab).
function mergeTwoTariffs(type: MeterType, current: Meter, body: unknown): boolean {
  const sent = merged(body, 'twoTariffs', type === 'strom' && current.twoTariffs === true, (v) => {
    if (v === null || v === undefined || v === false) return false
    if (v === true) return true
    throw new HeatingError(400, 'Ob der Zähler zwei Tarife hat, geben Sie mit ja oder nein an (twoTariffs: true oder false).')
  })
  if (sent && type !== 'strom') throw new HeatingError(400, 'Zwei Tarife (HT und NT) gibt es nur am Stromzähler. Wählen Sie einen Tarif oder die Sparte Strom.')
  return sent
}

function mergeMeter(current: Meter, body: unknown): Meter {
  const heatingPlantId = merged(body, 'heatingPlantId', current.heatingPlantId ?? null, asNullableFilled)
  const type = merged(body, 'type', current.type, (v) => oneOfOrUndefined(METER_TYPES, v) ?? current.type)
  const scope = merged(body, 'scope', current.scope === 'common' ? 'common' : undefined, (v) => {
    if (v === null || v === undefined || v === 'property') return undefined
    if (v === 'common') return 'common'
    throw new MeterRestError('Ein Zähler ohne Wohnung misst entweder das ganze Haus (Hauptzähler) oder ist ein „Zähler für einen Teil des Hauses“. Bitte laden Sie die Seite neu und wählen Sie es noch einmal.')
  })
  return {
    id: current.id,
    propertyId: mergedProperty(body, current.propertyId),
    name: merged(body, 'name', current.name, (v) => asText(v, '')),
    // `null` heißt Hauptzähler für das ganze Haus; eine leere Kennung liest die Abrechnung
    // schon heute genauso (`m.unitId && …`).
    unitId: merged(body, 'unitId', current.unitId, (v) => (asNullableText(v) === '' ? null : asNullableText(v))),
    type,
    meterNumber: merged(body, 'meterNumber', current.meterNumber, asOptionalText),
    unit: merged(body, 'unit', current.unit, (v) => acceptMeterUnit(type, asText(v, ''), current.unit, current.propertyId === '')),
    // Zähler der Heizanlage selbst (Heizung PR 4). Ohne Anlage keine Rolle.
    heatingPlantId,
    heatingRole: heatingPlantId === null ? null : merged(body, 'heatingRole', current.heatingRole ?? null, (v) => oneOfOrUndefined(HEATING_ROLES, v) ?? null),
    // Fernablesbar und eingebaut am (§ 5 Abs. 2, 3 HeizkostenV); `null` heißt unbekannt.
    remoteReadable: merged(body, 'remoteReadable', current.remoteReadable ?? null, (v) => (typeof v === 'boolean' ? v : null)),
    installedOn: merged(body, 'installedOn', current.installedOn ?? null, (v) => asNullableFilled(dayInput(DAY_LABELS.installedOn)(v))),
    // Skala und Bewertungsfaktor eines Heizkostenverteilers (Heizung PR 12, Entwurf 8.1). Eine unbekannte
    // Skala ist keine Angabe; ein Faktor, der keine Zahl ist, wird nicht still geleert, sondern abgelehnt
    // (`guardMeter`), denn mit ihm steht ein Betrag in der Abrechnung.
    hcaScale: merged(body, 'hcaScale', current.hcaScale ?? null, (v) => oneOfOrUndefined(HCA_SCALES, v) ?? null),
    ratingFactor: merged(body, 'ratingFactor', current.ratingFactor ?? null, (v) => (v === null || v === undefined ? null : typeof v === 'number' && Number.isFinite(v) ? v : Number.NaN)),
    // Eichjahr (Heizung PR 21). Ein Heizkostenverteiler hat keins: Beim Umstellen der Sparte fällt es weg, statt
    // dass die Prüfbedingung ohne Satz ablehnt (Review Focus 4); ausdrücklich gesendet lehnt `guardMeter` mit
    // einem Satz ab. Anders als Skala und Faktor beim Wechsel weg vom HKV (400): Dort hinge eine Zahl der
    // Abrechnung am Feld, hier nur ein Hinweis, und das Jahr gilt für ein Gerät, das es so nicht mehr gibt.
    // Was keine Zahl ist, wird nicht still geleert, sondern als NaN von `guardMeter` abgelehnt, wie der Faktor.
    calibratedUntil: type === 'hkv' && !has(body, 'calibratedUntil')
      ? null
      : merged(body, 'calibratedUntil', current.calibratedUntil ?? null, (v) => (v === null || v === undefined ? null : typeof v === 'number' && Number.isFinite(v) ? v : Number.NaN)),
    // Was ein Zähler ohne Wohnung misst (#98): gespeichert wird nur `common`; `property` und `null` sind das Bisherige.
    ...(scope === 'common' ? { scope } : {}),
    marketLocation: mergeMarketLocation(type, current, body),
    ...(mergeTwoTariffs(type, current, body) ? { twoTariffs: true as const } : {}),
  }
}

function mergeReading(current: Reading, body: unknown): Reading {
  // Das Eichjahr des neuen Geräts gibt es nur beim Anlegen des Wechsels (`createReading`); beim Ändern einer Ablesung
  // fiele es sonst still weg und sähe aus wie gespeichert (Durchsicht).
  if (current.meterId !== '' && has(body, 'newCalibratedUntil')) {
    throw new HeatingError(400, 'Das Eichjahr eines neuen Zählers lässt sich nur beim Erfassen des Zählerwechsels mitgeben. Ändern Sie es über „Zähler bearbeiten“.')
  }
  if (current.meterId !== '' && has(body, 'newTwoTariffs')) {
    throw new HeatingError(400, 'Dass der neue Zähler zwei Tarife hat, lässt sich nur beim Erfassen des Zählerwechsels mitgeben.')
  }
  const low = mergeLowValue(current, body, 'value', 'lowValue', current.value)
  // Die Umstellung auf zwei Tarife (#1023) bleibt eine: Ihr Stand HT endet und beginnt mit demselben Wert
  const switchHigh = isTariffSwitch(current) && !has(body, 'oldEndValue') && low !== undefined ? highOf(merged(body, 'value', current.value, (v) => asNumber(v, 0)), low) : current.oldEndValue
  const oldEndValue = merged(body, 'oldEndValue', switchHigh, asOptionalNumber)
  const oldEndLow = mergeLowValue(current, body, 'oldEndValue', 'oldEndLowValue', current.oldEndValue)
  return {
    id: current.id,
    meterId: merged(body, 'meterId', current.meterId, (v) => asText(v, '')),
    date: merged(body, 'date', current.date, (v) => dayInput(DAY_LABELS.readingDate)(v) ?? ''),
    value: merged(body, 'value', current.value, (v) => asNumber(v, 0)),
    replacement: merged(body, 'replacement', current.replacement, asOptionalBoolean),
    oldEndValue,
    ...(low !== undefined ? { lowValue: low } : {}),
    ...(oldEndLow !== undefined && oldEndValue !== undefined ? { oldEndLowValue: oldEndLow } : {}),
    note: merged(body, 'note', current.note, asOptionalText),
    // Grenze einer Ablesung aus dem Mieterwechsel (Heizung PR 10): der letzte Tag des bisherigen Nutzers.
    interimFor: merged(body, 'interimFor', current.interimFor, (v) => (isCalendarDay(v) ? v : undefined)),
    ...mergeReadingEstimate(current, body),
  }
}

// Der Teil NT eines Stands (#1023). Was keine Zahl ist, wird nicht still geleert. Ändert ein Rumpf die Summe und nennt den
// Teil nicht (ein alter Tab), landete der ganze Unterschied still bei HT: Er wird abgelehnt.
function mergeLowValue(current: Reading, body: unknown, sumKey: 'value' | 'oldEndValue', key: 'lowValue' | 'oldEndLowValue', sum: number | undefined): number | undefined {
  const known = current[key]
  if (known !== undefined && !has(body, key) && has(body, sumKey) && raw(body, sumKey) !== sum && typeof raw(body, sumKey) === 'number') {
    throw new HeatingError(400, `${BOTH_NEEDED} Bitte laden Sie die Seite neu.`)
  }
  return merged(body, key, known, (v) => {
    if (v === null || v === undefined) return undefined
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v
    throw new HeatingError(400, 'Der Stand NT ist keine Zahl ab 0.')
  })
}

// Geschätzte Ablesung (#98). `estimated` nur als Wahrheitswert; was keiner ist, wird abgelehnt statt still zu „abgelesen“,
// denn gemeint war dann etwas anderes. Ohne Schätzung fällt die Begründung weg (geradegerückt, wie ein Teilrumpf, der nur
// `estimated: false` schickt). Eine Schätzung ohne Begründung lehnt `guardReadingEstimate` mit einem Satz ab.
function mergeReadingEstimate(current: Reading, body: unknown): Pick<Reading, 'estimated' | 'estimateReason'> {
  const estimated = merged(body, 'estimated', current.estimated, (v) => {
    if (v === null || v === undefined || v === false) return undefined
    if (v === true) return true
    throw new HeatingError(400, 'Ob die Ablesung geschätzt ist, geben Sie mit ja oder nein an (estimated: true oder false).')
  })
  if (estimated !== true) return {}
  const reason = merged(body, 'estimateReason', current.estimateReason, (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined))
  return { estimated, ...(reason !== undefined ? { estimateReason: reason } : {}) }
}

function guardReadingEstimate(r: Reading): void {
  if (r.estimated === true && !r.estimateReason) {
    throw new HeatingError(400, 'Eine geschätzte Ablesung braucht eine Begründung, etwa „Zähler defekt“ oder „Wohnung bei der Ablesung nicht zugänglich“. Sie steht beim Verbrauch des Mieters.')
  }
}

function mergePayment(current: Payment, body: unknown): Payment {
  return {
    id: current.id,
    tenancyId: merged(body, 'tenancyId', current.tenancyId, (v) => asText(v, '')),
    date: merged(body, 'date', current.date, (v) => dayInput(DAY_LABELS.paymentDate)(v) ?? ''),
    amountCents: merged(body, 'amountCents', current.amountCents, (v) => asNumber(v, 0)),
    note: merged(body, 'note', current.note, asOptionalText),
    // Die Art (#280): ein fehlender Schlüssel lässt sie stehen, beim Anlegen also Miete. Ein
    // unbekannter Wert wird abgelehnt und nicht still zu Miete: Gemeint war dann etwas anderes, und
    // als Miete verteilt rückte die Zahlung im Mietkonto einen anderen Monat auf „bezahlt“.
    kind: merged(body, 'kind', current.kind, (v) => {
      const kind = PAYMENT_KINDS.find((k) => k === v)
      if (kind === undefined) throw new PaymentError('Unbekannte Art der Zahlung. Erlaubt sind Miete (rent), Nachzahlung oder Guthaben aus der Abrechnung (settlement) und Forderung (tenantClaim).')
      return kind
    }),
    // Der Monat laut Verwendungszweck (#281, § 366 Abs. 1 BGB): 'JJJJ-MM'; `null` oder leer entfernt ihn. Eine andere
    // Form wird abgelehnt und nicht still verworfen, denn die Tilgung verteilte die Zahlung dann anders als gemeint.
    // Ob die Art und das Mietverhältnis dazu passen, prüft `guardPayment` (braucht die Datenbank).
    designatedMonth: merged(body, 'designatedMonth', current.designatedMonth, (v) => {
      if (v === null || v === undefined || v === '') return undefined
      const month = parsePeriodKey(v)
      if (month === null) throw new PaymentError('Der Monat laut Verwendungszweck braucht die Form JJJJ-MM, etwa 2025-03.')
      return month
    }),
    // Für welche Abrechnung eine Zahlung der Art „Abrechnung“ bestimmt ist (#763, § 366 Abs. 1 BGB): der Schlüssel des
    // Postens ohne Mietverhältnis (settlementClaims.ts, `designationOf`). `null` oder leer entfernt die Bestimmung; eine
    // andere Form wird abgelehnt, wie beim Monat. Ob es die Abrechnung gibt, prüft `guardPaymentFields`.
    designatedSettlement: merged(body, 'designatedSettlement', current.designatedSettlement, (v) => {
      if (v === null || v === undefined || v === '') return undefined
      if (typeof v !== 'string' || !SETTLEMENT_DESIGNATION.test(v)) throw new PaymentError('Die Abrechnung, für die die Zahlung bestimmt ist, ist unbekannt. Wählen Sie sie bei „Für Abrechnung“ neu.')
      return v
    }),
    // #1035, #900: für welche Forderung eine Zahlung der Art „Forderung“ bestimmt ist (shared/claims.ts). `null` oder leer
    // entfernt sie; eine andere Form wird abgelehnt. Ob es die Forderung beim Mietverhältnis gibt, prüft `guardClaimDesignation`.
    designatedClaim: merged(body, 'designatedClaim', current.designatedClaim, (v) => {
      if (v === null || v === undefined || v === '') return undefined
      if (typeof v !== 'string' || claimTargetOf(v) === null) throw new PaymentError('Die Forderung, für die die Zahlung bestimmt ist, ist unbekannt. Wählen Sie sie bei „Für Forderung“ neu.')
      return v
    }),
    // #1013: nie aus dem Rumpf; nur die Aufrechnung im Anschreiben setzt sie (db/letterOffsets.ts), und sie bleibt.
    ...(current.designatedComponent === 'baseRent' ? { designatedComponent: 'baseRent' as const } : {}),
  }
}

// Ein Monat laut Verwendungszweck gilt nur an einer Mietzahlung und nur für einen Monat, an dem das Mietverhältnis
// besteht (#281, Entwurf E3). Geprüft wird beim Setzen und beim Umstellen von Art oder Mietverhältnis; ändern sich
// später Beginn oder Ende so, dass der Monat herausfällt, bleibt er stehen (krumm, nicht kaputt): Die Tilgung
// behandelt ihn wie keine Bestimmung, und das Mietkonto nennt die Zahlung (`designatedOutside`).
// Eine Zahlung, die eine Verrechnung der Kaution angelegt hat (#228), ist gebunden: Betrag, Datum, Art und
// Mietverhältnis ändert nur die Kautionsbuchung (db/deposits.ts, über `replaceBoundPaymentIn`). Notiz und Monat laut
// Verwendungszweck bleiben frei. Unverändert gesendet ist keine Änderung.
async function guardPayment(db: Executor, before: Payment | null, after: Payment): Promise<void> {
  requireDay(before?.date, after.date, DAY_LABELS.paymentDate, true)
  if (before === null || before.tenancyId !== after.tenancyId) {
    const [t] = await db.select({ id: tenancies.id }).from(tenancies).where(eq(tenancies.id, after.tenancyId))
    if (!t) throw new PaymentError(goneText('Das Mietverhältnis dieser Zahlung'))
  }
  if (before !== null && (before.amountCents !== after.amountCents || before.date !== after.date || before.kind !== after.kind || before.tenancyId !== after.tenancyId)) {
    const [bound] = await db.select({ id: depositEntries.id }).from(depositEntries).where(eq(depositEntries.paymentId, before.id))
    if (bound) throw new BoundPaymentError(`Diese Zahlung stammt aus der Kaution. Ändern oder löschen Sie die Verrechnung ${DEPOSIT_WAY}.`)
  }
  // #1013: Eine Buchung aus der Aufrechnung im Anschreiben ändert nur das Versanddatum der Abrechnung; frei bleibt die Notiz.
  if (before !== null && (before.amountCents !== after.amountCents || before.date !== after.date || before.kind !== after.kind || before.tenancyId !== after.tenancyId || (before.designatedMonth ?? null) !== (after.designatedMonth ?? null) || (before.designatedSettlement ?? null) !== (after.designatedSettlement ?? null))) {
    const refusal = await offsetPaymentRefusal(db, before.id)
    if (refusal) throw new BoundPaymentError(refusal)
  }
  // Einem Kontoumsatz zugeordnet (#188, #764): Betrag, Datum und Mietverhältnis bleiben, bis die Zuordnung gelöst ist (db/bankGuard.ts).
  if (before !== null && (before.amountCents !== after.amountCents || before.date !== after.date || before.tenancyId !== after.tenancyId)) {
    const refusal = await linkedPaymentRefusal(db, before.id)
    if (refusal) throw new BoundPaymentError(refusal)
  }
  await guardPaymentFields(db, before, after)
}

async function guardPaymentFields(db: Executor, before: Payment | null, after: Payment): Promise<void> {
  await guardSettlementDesignation(db, before, after)
  await guardClaimDesignation(db, before, after)
  const month = after.designatedMonth
  if (month === undefined || month === null) return
  if (after.kind === 'tenantClaim') throw new PaymentError('Eine Zahlung auf eine Forderung gilt der Forderung, nicht einem Monat. Entfernen Sie den Monat laut Verwendungszweck oder stellen Sie die Art auf Miete.')
  if (after.kind === 'settlement') throw new PaymentError('Eine Zahlung aus der Abrechnung gilt dem Saldo, nicht einem Monat. Entfernen Sie den Monat laut Verwendungszweck oder stellen Sie die Art auf Miete.')
  if (before !== null && before.designatedMonth === month && before.tenancyId === after.tenancyId) return
  const t = (await readableTenancies(db)).find((x) => x.id === after.tenancyId)
  // Ein unbekanntes Mietverhältnis meldet der Fremdschlüssel beim Schreiben.
  if (!t) return
  const first = t.start.slice(0, 7)
  const last = t.end === null ? null : t.end.slice(0, 7)
  if (compareText(month, first) >= 0 && (last === null || compareText(month, last) <= 0)) return
  const span = t.end === null ? `seit ${germanDay(t.start)}` : `von ${germanDay(t.start)} bis ${germanDay(t.end)}`
  throw new PaymentError(`Der Monat laut Verwendungszweck liegt außerhalb des Mietverhältnisses. Das Mietverhältnis besteht ${span}.`)
}
const germanDay = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

// Die Bestimmung einer Zahlung für eine Abrechnung (#763) gilt nur an der Art „Abrechnung“ und nur für eine
// abgeschlossene Abrechnung des Objekts (bzw. einer Anlage des Objekts) dieses Mietverhältnisses; geprüft beim Setzen
// und beim Wechsel von Art oder Mietverhältnis. Wird die Abrechnung später wieder geöffnet, bleibt die Bestimmung stehen
// (krumm, nicht kaputt): settlementClaims.ts behandelt sie dann wie keine und nennt die Zahlung.
async function guardSettlementDesignation(db: Executor, before: Payment | null, after: Payment): Promise<void> {
  const d = after.designatedSettlement
  if (d === undefined || d === null) return
  if (after.kind !== 'settlement') throw new PaymentError('Eine Miete gilt Monaten, nicht einer Abrechnung. Entfernen Sie „Für Abrechnung“ oder stellen Sie die Art auf „Nachzahlung oder Guthaben aus der Abrechnung“.')
  if (before !== null && before.designatedSettlement === d && before.tenancyId === after.tenancyId && before.kind === after.kind) return
  const problem = await settlementDesignationProblem(db, after.tenancyId, d)
  if (problem !== null) throw new PaymentError(problem)
}

// Eine Zahlung der Art „Forderung“ (#1035, #900) braucht ihre Forderung, und die gehört zum Mietverhältnis der Zahlung.
// Geprüft beim Anlegen und beim Wechsel von Art, Mietverhältnis oder Bestimmung. Verschwindet die Forderung später
// (Position gelöscht, Zuordnung entfernt), bleibt die Bestimmung stehen (krumm, nicht kaputt): server/src/tenantClaims.ts
// nennt die Zahlung dann unter `stale`, und die Steuer zählt sie weiter.
async function guardClaimDesignation(db: Executor, before: Payment | null, after: Payment): Promise<void> {
  const d = after.designatedClaim ?? undefined
  if (after.kind !== 'tenantClaim') {
    if (d !== undefined) throw new PaymentError('Nur eine Zahlung der Art „Forderung“ gilt einer Forderung. Stellen Sie die Art auf „Forderung“ oder entfernen Sie „Für Forderung“.')
    return
  }
  if (d === undefined) throw new PaymentError('Wählen Sie bei „Für Forderung“, auf welche Forderung der Mieter gezahlt hat.')
  if (before !== null && before.kind === 'tenantClaim' && (before.designatedClaim ?? undefined) === d && before.tenancyId === after.tenancyId) {
    const refusal = after.amountCents > before.amountCents ? await claimIncreaseProblem(db, after.tenancyId, d) : null
    if (refusal !== null) throw new PaymentError(refusal)
    return
  }
  const problem = await claimDesignationProblem(db, after.tenancyId, d)
  if (problem !== null) throw new PaymentError(problem)
}

// Ob es die bestimmte Forderung bei diesem Mietverhältnis gibt, als Satz oder null. Auch der Kontoauszug fragt so.
export async function claimDesignationProblem(db: Executor, tenancyId: string, d: string): Promise<string | null> {
  const target = claimTargetOf(d)
  if (target === null) return 'Die Forderung, für die die Zahlung bestimmt ist, ist unbekannt. Wählen Sie sie bei „Für Forderung“ neu.'
  if (target.kind === 'smallRepair') {
    const [row] = await db.select({ tenancyId: costItemSmallRepair.tenancyId }).from(costItemSmallRepair).where(eq(costItemSmallRepair.costItemId, target.costItemId))
    if (!row) return 'Diese Kleinreparatur ist keinem Mieter (mehr) zugeordnet. Wählen Sie bei „Für Forderung“ eine andere.'
    if (row.tenancyId !== tenancyId) return 'Diese Kleinreparatur ist einem anderen Mietverhältnis zugeordnet. Wählen Sie das Mietverhältnis der Reparatur oder eine andere Forderung.'
    return null
  }
  return storedClaimProblem(db, tenancyId, target.claimId)
}

// Eine gespeicherte Forderung (#900) des Mietverhältnisses (db/tenantClaims.ts).
const storedClaimProblem = storedClaimProblemIn

// Ob es die bestimmte Abrechnung für dieses Mietverhältnis gibt (abgeschlossen, mit Ergebnis), als Satz oder null. Auch die
// Vorschau im Kontoauszug fragt so (#791), damit eine Bestimmung nicht erst beim Buchen scheitert.
export async function settlementDesignationProblem(db: Executor, tenancyId: string, d: string): Promise<string | null> {
  const [kind, rest] = [d.slice(0, d.indexOf(':')), d.slice(d.indexOf(':') + 1)]
  const parts = rest.split('|')
  const owner = parts[0]
  const period = parsePeriodKey(parts.at(-1) ?? '')
  const [t] = await db.select({ propertyId: units.propertyId }).from(tenancies).innerJoin(units, eq(units.id, tenancies.unitId)).where(eq(tenancies.id, tenancyId))
  if (!t || owner === undefined || period === null) return null
  // Eine Nachberechnung (#1021), `objekt:<Objekt>|supplement-<Nummer>|<Zeitraum>`
  const number = kind === 'objekt' && parts.length === 3 ? supplementNumberOf(parts[1]) : null
  if (parts.length === 3) {
    const stands = number === null || owner !== t.propertyId ? [] : (await readSupplements(db)).filter((x) => x.propertyId === owner && x.period === period)
    const stand = number === null ? undefined : stands[number - 1]?.stand
    if (stand === undefined) return 'Diese Nachberechnung gibt es nicht (mehr). Wählen Sie bei „Für Abrechnung“ eine andere oder keine.'
    return (stand.statements.find((x) => x.tenancyId === tenancyId)?.balanceCents ?? 0) !== 0 ? null : 'Das Mietverhältnis hat in dieser Nachberechnung kein Ergebnis (weder Nachzahlung noch Guthaben); eine Zahlung lässt sich ihr deshalb nicht zuordnen. Wählen Sie bei „Für Abrechnung“ eine andere oder keine.'
  }
  const [row] = kind === 'objekt'
    ? owner === t.propertyId ? await db.select({ settlement: closedSettlements.settlement }).from(closedSettlements).where(and(eq(closedSettlements.propertyId, owner), eq(closedSettlements.period, period))) : []
    : await db.select({ settlement: closedHeatingSettlements.settlement }).from(closedHeatingSettlements).innerJoin(heatingPlants, eq(heatingPlants.id, closedHeatingSettlements.plantId))
        .where(and(eq(closedHeatingSettlements.plantId, owner), eq(closedHeatingSettlements.period, period), eq(heatingPlants.propertyId, t.propertyId)))
  if (!row) return 'Diese Abrechnung ist nicht (mehr) abgeschlossen. Eine Zahlung lässt sich nur einer abgeschlossenen Abrechnung des Mietverhältnisses zuordnen; wählen Sie bei „Für Abrechnung“ eine andere oder keine.'
  // Nachprüfung (a): Ohne Ergebnis des Mietverhältnisses in dieser Abrechnung gäbe es keinen Posten, die Zahlung wäre sofort
  // veraltet. Gelesen über den Leser des Stands (settlementClaims.ts, openFrozen).
  const own = balancesIn(row.settlement, kind === 'anlage').get(tenancyId) ?? 0
  // Ergebnis 0 nach dem Wiederöffnen: Zeigt schon eine Zahlung auf die Abrechnung, besteht der Posten (settlementClaims.ts,
  // `designationKeysOf`), und eine weitere darf ihn bestimmen (zweite Durchsicht, 1: die Rückzahlung einer Auszahlung).
  const [held] = own !== 0 ? [] : await db.select({ id: payments.id }).from(payments)
    .where(and(eq(payments.tenancyId, tenancyId), eq(payments.kind, 'settlement'), eq(payments.designatedSettlement, d), ne(payments.amountCents, 0))).limit(1)
  if (own === 0 && held === undefined) return 'Das Mietverhältnis hat in dieser Abrechnung kein Ergebnis (weder Nachzahlung noch Guthaben); eine Zahlung lässt sich ihr deshalb nicht zuordnen. Wählen Sie bei „Für Abrechnung“ eine andere oder keine.'
  return null
}

// Eine Zahlung mit einer Angabe, die es nicht gibt (#280). Die Meldung ist für den Nutzer
// geschrieben; die Route gibt sie mit 400 weiter wie `CrossPropertyError`.
export class PaymentError extends Error {
  status = 400
}
// Ein Eingriff in eine gebundene Zahlung (#228): kein Fehler in der Eingabe, sondern der falsche Ort dafür.
export class BoundPaymentError extends PaymentError {
  status = 409
}

// Die gebundene Zahlung einer Verrechnung nachziehen (#228), innerhalb der Transaktion der Kautionsbuchung: dieselbe
// Verschmelzung und dieselben Prüfungen wie PUT /api/payments, nur ohne die Sperre für gebundene Zahlungen.
export async function replaceBoundPaymentIn(tx: Executor, id: string, patch: Partial<Pick<Payment, 'date' | 'amountCents' | 'kind' | 'designatedMonth' | 'designatedSettlement' | 'designatedClaim'>>): Promise<void> {
  const current = (await readPayments(tx)).find((p) => p.id === id)
  if (!current) throw new Error(`Die Zahlung ${id} der Verrechnung fehlt.`)
  const next = mergePayment(current, patch)
  await guardPaymentFields(tx, current, next)
  await paymentCollection.replace(tx, next)
}

// Eine Umlagevereinbarung je Mietverhältnis (#258), die nicht passt: verbotene Kostenart, unbekanntes
// Mietverhältnis, dieselbe Kennung in beiden Listen. Die Route gibt sie mit 400 weiter wie `CrossPropertyError`.
export class ContractError extends Error {
  status = 400
}

// Kostenart einer Position mit bezahlter Kleinreparatur (#982, Gegenprüfung): 409, erst die Zahlung entfernen.
export class SmallRepairPaidError extends ContractError {
  override status = 409
}
export const SMALL_REPAIR_PAID_CATEGORY = 'Auf diese Kleinreparatur hat der Mieter schon gezahlt (Mietkonto, Zahlung der Art „Forderung“). Ändern Sie Kostenart, Zuordnung oder Mietverhältnis erst, wenn Sie die Zahlung dort einer anderen Forderung zugeordnet oder gelöscht haben.'
export const SMALL_REPAIR_PAID_DELETE = 'Auf diese Kleinreparatur hat der Mieter schon gezahlt (Mietkonto, Zahlung der Art „Forderung“). Löschen Sie die Position erst, wenn Sie die Zahlung dort einer anderen Forderung zugeordnet oder gelöscht haben.'
// Der Satz, wenn die Zahlung aus einer Verrechnung der Kaution stammt (#900, K7): Die gebundene Zahlung ist im Mietkonto
// gesperrt, geändert wird sie über die Kautionsbuchung.
export const SMALL_REPAIR_DEPOSIT_PAID = 'Sie haben die Kaution mit dieser Kleinreparatur verrechnet. Speichern Sie die Verrechnung in den Stammdaten beim Mietverhältnis unter „Mehr“ bei „Kaution führen“ zuerst ohne diese Forderung, oder löschen Sie sie.'
// Ob eine Zahlung der Art „Forderung“ für die Kleinreparatur an dieser Position bestimmt ist (#1035), und der Satz dazu:
// `null` ohne Zahlung, sonst der Satz für die Zahlung im Mietkonto oder, wenn alle aus der Kaution stammen, der zur Kaution.
async function smallRepairPaymentOf(db: Executor, costItemId: string, mietkontoText: string): Promise<string | null> {
  const paid = await db.select({ id: payments.id, bound: depositEntries.id }).from(payments)
    .leftJoin(depositEntries, eq(depositEntries.paymentId, payments.id))
    .where(and(eq(payments.kind, 'tenantClaim'), eq(payments.designatedClaim, smallRepairDesignation(costItemId))))
  if (paid.length === 0) return null
  return paid.every((p) => p.bound !== null) ? SMALL_REPAIR_DEPOSIT_PAID : mietkontoText
}
export const smallRepairDroppedText = (tenantName: string): string =>
  `Die Zuordnung als Kleinreparatur${tenantName !== '' ? ` (${tenantName})` : ''} ist entfernt, denn eine Kleinreparatur gibt es nur bei der Kostenart „${SMALL_REPAIR_CATEGORY}“.`

// Ein frisch angelegter Datensatz ist ein leerer, in den derselbe Rumpf verschmolzen wird. Damit
// gibt es Anlegen und Ändern nur einmal, und ein Feld, das beim Anlegen anders behandelt würde
// als beim Ändern, kann gar nicht erst entstehen.
// Ein leeres Objekt (`''`) gibt es nicht; ohne `propertyId` im Rumpf scheitert das Anlegen am
// Fremdschlüssel. Die Route setzt es deshalb immer (requestProperty.ts, `propertyOf`).
const emptyUnit = (id: string): Unit => ({ id, propertyId: '', name: '', areaM2: 0, participates: false })
const emptyTenancy = (id: string): Tenancy => ({
  id, unitId: '', tenantName: '', persons: 1, personHistory: [], start: '', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
})
const emptyCostItem = (id: string): CostItem => ({
  id, propertyId: '', period: calendarPeriod(new Date().getUTCFullYear()), category: '', description: '', amountCents: 0, key: 'area',
  directUnitId: null, meterType: null,
})
const emptyMeter = (id: string): Meter => ({ id, propertyId: '', name: '', unitId: null, type: 'sonstig', unit: '' })
const emptyReading = (id: string): Reading => ({ id, meterId: '', date: '', value: 0 })
const emptyPayment = (id: string): Payment => ({ id, tenancyId: '', date: '', amountCents: 0, kind: 'rent' })

// ---------- Die Grenze zwischen den Objekten (#92) ----------
//
// Ein Zähler, eine Direktzuordnung oder ein vereinbarter Anteil darf nicht auf die Wohnung eines
// anderen Objekts zeigen: Die Berechnung sähe sie nicht (`narrowToProperty`), und die Rechnung
// fiele still dem Vermieter zu oder verschwände aus dem falschen Haus. Zusammengesetzte
// Fremdschlüssel scheiden als Zusicherung aus, weil `direct_unit_id` mit `ON DELETE SET NULL`
// alle Spalten des Schlüssels leeren würde, auch das Pflichtfeld `property_id`. Deshalb steht
// die Prüfung hier, vor jedem Schreiben, und `crossPropertyViolations` fragt denselben Befund
// über den ganzen Bestand ab (Wiederherstellen eines Backups).

export class CrossPropertyError extends Error {
  status = 400
}

// Ein Zeitraum, den es für das Objekt nicht gibt, oder die Jahreszahl eines alten Tabs bei einem
// Objekt mit eigenem Rhythmus (#208). Die Meldung ist für den Nutzer geschrieben; die Route gibt
// sie mit 400 weiter wie `CrossPropertyError`.
export class PeriodError extends Error {
  status = 400
}

// Die Rückfrage zum Zahlungsdatum (#255 PR 3, R-2, R-4): Ein Datum, das das Steuerjahr der Position ändert, einem
// angegebenen Jahr der Zahlung widerspricht oder außerhalb der üblichen Spanne liegt, wird erst mit `confirmPaidOn: true`
// im Rumpf gespeichert. Eigens erkennbar, damit die Oberfläche nur hier „Trotzdem speichern“ anbietet; die Route gibt
// sie als 409 mit `question: 'paidOn'` weiter. Die Sätze kommen aus shared/paidOn.ts, dieselben wie im Formular.
export class PaidOnQuestion extends Error {
  status = 409
}

// Die Rückfrage zum Jahr der Zahlung (#478, E2): ein Jahr außerhalb der üblichen Spanne (`paidOnSpan`), gespeichert erst
// mit `confirmTaxYear: true`. Die Route gibt sie als 409 mit `question: 'taxYear'` weiter; die Sätze kommen aus
// shared/paidOn.ts (`taxYearQuestions`), dieselben wie im Formular.
export class TaxYearQuestion extends Error {
  status = 409
}

// Die Rückfrage zur Verteilung nach § 82b EStDV (#262, E-9): Setzen, Ändern oder Entfernen der Wahl an einer
// gespeicherten Position und ein anderes Jahr der Zahlung an einer verteilten, gespeichert erst mit `confirmSpread:
// true`. Die Route gibt sie als 409 mit `question: 'spread'` weiter; die Sätze kommen aus shared/spread.ts
// (`spreadQuestions`), dieselben wie im Formular.
export class SpreadQuestion extends Error {
  status = 409
}

// Die Rückfrage zum Leistungszeitraum (#983): Er liegt ganz in einem anderen Abrechnungszeitraum als dem der Position,
// gespeichert erst mit `confirmServicePeriod: true`. Die Route gibt sie als 409 mit `question: 'servicePeriod'` und dem
// Zeitraum, in den die Leistung gehört (`servicePeriod`), weiter; der Satz kommt aus shared/period.ts.
export class ServicePeriodQuestion extends Error {
  status = 409
  readonly servicePeriod: PeriodKey
  constructor(message: string, servicePeriod: PeriodKey) {
    super(message)
    this.servicePeriod = servicePeriod
  }
}

// Eine Ablehnung rund um die Heizanlage (Heizung PR 4): 400, wenn eine Angabe nicht passt oder eine
// Funktion erst mit einer späteren Version kommt; 409, wenn sich der Bestand inzwischen geändert hat
// oder ein abgeschlossener Zeitraum betroffen ist. Die Meldung ist für den Nutzer geschrieben; die
// Route gibt sie weiter wie `CrossPropertyError`.
export class HeatingError extends Error {
  status: 400 | 409
  constructor(status: 400 | 409, message: string) {
    super(message)
    this.status = status
  }
}

const PLANT_GONE = 'Diese Heizanlage gibt es nicht (mehr). Bitte laden Sie die Seite neu; gespeichert wurde nichts.'

// Nach Heizkostenverteilern verteilt Mietfuchs nur in der eigenen Heizkostenabrechnung, denn dort stehen
// Skala und Bewertungsfaktor jedes Geräts (Heizung PR 12, Abweichung 4). Ein Schlüssel „nach Verbrauch“
// hätte sie nicht; rohe Einheiten verschiedener Heizkörper sind nicht vergleichbar.
const HKV_KEY =
  'Nach Heizkostenverteilern verteilt Mietfuchs in der eigenen Heizkostenabrechnung, denn dort stehen Skala und Bewertungsfaktor jedes Geräts. ' +
  'Richten Sie dafür unter Stammdaten bei der Heizung mit „Eigene Heizkostenabrechnung einrichten“ die Erfassung „Heizkostenverteiler“ ein, oder übernehmen Sie die Abrechnung des Messdienstes als Einzelbeträge (Schlüssel „Einzelbeträge“).'

async function plantOf(db: Executor, plantId: string): Promise<{ propertyId: string; supply: HeatingPlant['supply']; name: string } | undefined> {
  return (await db.select({ propertyId: heatingPlants.propertyId, supply: heatingPlants.supply, name: heatingPlants.name }).from(heatingPlants).where(eq(heatingPlants.id, plantId)))[0]
}

// #790: Beim Abschließen mit der Wahl „gezahlte Vorauszahlungen ansetzen“ die Jahreskorrektur des Zeitraums auf das
// Gezahlte setzen, in der Transaktion des Abschlusses (closeQuestion.ts). Dieselbe Zeile wie „✎ anpassen“.
export async function setPaidPrepayments(db: Executor, period: PeriodKey, rows: readonly { tenancyId: string; amountCents: number }[]): Promise<void> {
  for (const r of rows) {
    await db.insert(prepaymentOverrides).values({ tenancyId: r.tenancyId, period, amountCents: r.amountCents })
      .onConflictDoUpdate({ target: [prepaymentOverrides.tenancyId, prepaymentOverrides.period], set: { amountCents: r.amountCents } })
    // Durchsicht M1: festhalten, dass Mietfuchs diese Korrektur beim Abschließen eingetragen hat, damit Wiederöffnen sie
    // zurücknimmt (`dropPaidChoices`).
    await db.insert(prepaymentPaidChoices).values({ tenancyId: r.tenancyId, period, amountCents: r.amountCents })
      .onConflictDoUpdate({ target: [prepaymentPaidChoices.tenancyId, prepaymentPaidChoices.period], set: { amountCents: r.amountCents } })
  }
}

// #790, Durchsicht M1: Beim Wiederöffnen gehört die Korrektur aus „Gezahlte ansetzen“ nicht mehr zu einem Abschluss. Sie
// fällt weg, wenn sie noch den Betrag von damals trägt; danach gilt wieder das Mietkonto von jetzt, und ein neuer Abschluss
// fragt bei einem verbliebenen Rückstand erneut. Hat der Vermieter sie seitdem geändert, ist sie seine Angabe und bleibt.
// Die Vermerke des Zeitraums gehen in jedem Fall weg.
// Integrationsdurchsicht Geld S1-10, M2: Ausnahme ein Mieter mit Rechnung dieses Zeitraums im Archiv. Die Rechnung setzt
// genau diesen Betrag als gezahlt ab; fiele die Korrektur weg, zählte der neue Abschluss eine spätere Zahlung mit, und
// aus einer Zahlung nach dem Ausstellen würde eine Berichtigung (UStAE 14.11 Abs. 4). Korrektur und Vermerk bleiben dann.
async function dropPaidChoices(tx: Executor, propertyId: string, period: PeriodKey): Promise<void> {
  const marks = await tx.select({ tenancyId: prepaymentPaidChoices.tenancyId, amountCents: prepaymentPaidChoices.amountCents })
    .from(prepaymentPaidChoices)
    .innerJoin(tenancies, eq(tenancies.id, prepaymentPaidChoices.tenancyId))
    .innerJoin(units, eq(units.id, tenancies.unitId))
    .where(and(eq(units.propertyId, propertyId), eq(prepaymentPaidChoices.period, period)))
  const invoiced = new Set((await tx.select({ tenancyId: issuedInvoices.tenancyId }).from(issuedInvoices)
    .where(and(eq(issuedInvoices.propertyId, propertyId), eq(issuedInvoices.period, period), isNull(issuedInvoices.plantId)))).map((r) => r.tenancyId))
  for (const m of marks) {
    if (invoiced.has(m.tenancyId)) continue
    await tx.delete(prepaymentOverrides).where(and(
      eq(prepaymentOverrides.tenancyId, m.tenancyId), eq(prepaymentOverrides.period, period), eq(prepaymentOverrides.amountCents, m.amountCents)))
    await tx.delete(prepaymentPaidChoices).where(and(eq(prepaymentPaidChoices.tenancyId, m.tenancyId), eq(prepaymentPaidChoices.period, period)))
  }
}

// Hängt die Wohnung an der Anlage (Heizung PR 9)? Mit Liste, wenn sie darin steht; ohne Liste jede
// Wohnung des Objekts ohne „kein Anschluss: Wärme“ (#117), wie `servesUnit` in shared/heatingPeriod.ts.
export async function plantServesUnit(db: Executor, plantId: string, unitId: string): Promise<boolean> {
  const [p] = await db.select({ propertyId: heatingPlants.propertyId, limited: heatingPlants.unitsLimited }).from(heatingPlants).where(eq(heatingPlants.id, plantId))
  if (!p) return false
  const [u] = await db.select({ propertyId: units.propertyId }).from(units).where(eq(units.id, unitId))
  if (!u || u.propertyId !== p.propertyId) return false
  return plantServes(db, plantId, p.limited, unitId)
}

// Die Tage, an denen eine Anlage heizt, aus den Tabellen (für die Prüfung der Lieferungen, db/fuel.ts).
export async function plantSpanOf(db: Executor, plantId: string): Promise<{ from: string | null; to: string | null; name: string }> {
  const [p] = await db.select({ id: heatingPlants.id, name: heatingPlants.name, endsOn: heatingPlants.endsOn, replacesPlantId: heatingPlants.replacesPlantId }).from(heatingPlants).where(eq(heatingPlants.id, plantId))
  if (!p) return { from: null, to: null, name: '' }
  const before = p.replacesPlantId === null
    ? []
    : await db.select({ id: heatingPlants.id, endsOn: heatingPlants.endsOn, replacesPlantId: heatingPlants.replacesPlantId }).from(heatingPlants).where(eq(heatingPlants.id, p.replacesPlantId))
  const readable = <T extends { endsOn: string | null }>(x: T): T => ({ ...x, endsOn: readDay(x.endsOn) })
  return { ...plantSpan(readable(p), before.map(readable)), name: p.name }
}

const PER_UNIT_DIRECT = 'Die Kosten einer Etagenheizung gehören zu genau einer Wohnung. Bitte wählen Sie den Schlüssel „Direktzuordnung“ und die Wohnung, deren Heizung die Rechnung betrifft.'

async function isPeriodClosed(db: Executor, propertyId: string, period: CostItem['period']): Promise<boolean> {
  const rows = await db.select({ id: closedSettlements.id }).from(closedSettlements)
    .where(and(eq(closedSettlements.propertyId, propertyId), eq(closedSettlements.period, period)))
  return rows.length > 0
}

// Ist der Zeitraum einer Position abgeschlossen? Bei einer Heizposition mit eigener Heizperiode
// (Heizung PR 5): ihre Heizkostenabrechnung (Weg d) oder die Abrechnung, in der ihre Heizperiode endet.
export async function itemPeriodClosed(db: Executor, c: Pick<CostItem, 'heatingPlantId' | 'propertyId' | 'period'>): Promise<boolean> {
  const heating = c.heatingPlantId ? await heatingRulesOf(db, c.heatingPlantId) : null
  if (!heating?.own || !c.heatingPlantId) return isPeriodClosed(db, c.propertyId, c.period)
  const h = periodOfKey(heating.rules, c.period)
  if (h === null) return false
  const zu = await db.select({ id: closedHeatingSettlements.id }).from(closedHeatingSettlements)
    .where(and(eq(closedHeatingSettlements.plantId, c.heatingPlantId), eq(closedHeatingSettlements.period, c.period)))
  if (zu.length > 0) return true
  return isPeriodClosed(db, c.propertyId, periodContaining(await rulesForProperty(db, c.propertyId), h.to).key)
}

// Die Heizperiode einer Anlage an einem Tag und ob sie abgeschlossen ist (Heizung PR 7): mit ihrer
// Heizkostenabrechnung nach Weg d oder mit der Abrechnung des Objektzeitraums, in dem sie endet (W1,
// B3), dieselbe Regel wie `itemPeriodClosed`. Gefragt wird in der laufenden Transaktion, deshalb
// unmittelbar an den Tabellen.
export async function heatingPeriodAt(db: Executor, plantId: string, date: string): Promise<{ period: BillingPeriod; closed: boolean } | null> {
  const heating = await heatingRulesOf(db, plantId)
  const day = readDay(date)
  if (!heating || day === null) return null
  const h = periodContaining(heating.rules, day)
  if (!heating.own) return { period: h, closed: await isPeriodClosed(db, heating.propertyId, h.key) }
  const zu = await db.select({ id: closedHeatingSettlements.id }).from(closedHeatingSettlements)
    .where(and(eq(closedHeatingSettlements.plantId, plantId), eq(closedHeatingSettlements.period, h.key)))
  if (zu.length > 0) return { period: h, closed: true }
  return { period: h, closed: await isPeriodClosed(db, heating.propertyId, periodContaining(await rulesForProperty(db, heating.propertyId), h.to).key) }
}

// Hat die Heizperiode nach der, in die `date` fällt, beim Abschluss ihren Anfangsbestand aus dieser
// übernommen (Heizung PR 8, Durchsicht von #237, C2)? Dann gibt diese Heizperiode genau den
// eingefrorenen Bestand weiter, und Menge, Einheit, Lieferdatum und Verknüpfungen ihrer Lieferungen
// bleiben; Beträge dürfen sich ändern. Gibt die Bezeichnung der Folgeperiode zurück, sonst `null`.
export async function stockTakenOverBy(db: Executor, plantId: string, date: string): Promise<{ label: string } | null> {
  const heating = await heatingRulesOf(db, plantId)
  const day = readDay(date)
  if (!heating || day === null) return null
  const h = periodContaining(heating.rules, day)
  const next = periodContaining(heating.rules, dayAfterIso(h.to))
  const [zu] = await db.select({ settlement: closedHeatingSettlements.settlement }).from(closedHeatingSettlements)
    .where(and(eq(closedHeatingSettlements.plantId, plantId), eq(closedHeatingSettlements.period, next.key)))
  let settlement: unknown = zu?.settlement
  if (settlement === undefined) {
    const p = periodContaining(await rulesForProperty(db, heating.propertyId), next.to)
    const [gesamt] = await db.select({ settlement: closedSettlements.settlement }).from(closedSettlements)
      .where(and(eq(closedSettlements.propertyId, heating.propertyId), eq(closedSettlements.period, p.key)))
    settlement = gesamt?.settlement
  }
  return openingTakenOverIn(settlement, plantId, next.key) ? { label: periodLabel(next) } : null
}
const dayAfterIso = (iso: string): string => new Date(Date.parse(`${iso}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)
export const stockTakenOverText = (label: string, what: string): string =>
  `Die abgeschlossene Heizperiode ${label} hat den Endbestand dieser Heizperiode als Anfangsbestand übernommen; ${what} lassen sich deshalb nicht mehr ändern, Beträge schon. Öffnen Sie die Abrechnung ${label} wieder, um etwas zu ändern.`

// Ablesungen des Versorgungszählers einer Heizanlage mit Datum in einer abgeschlossenen Heizperiode
// sind gesperrt (Heizung PR 7, A10): Die Abgrenzung der Lieferungen dieser Heizperiode ist
// eingefroren, und ein später erfasster Stand änderte nur noch die Rechnung danach (8.2 Fall d).
async function guardSupplyReading(db: Executor, reading: Pick<Reading, 'meterId' | 'date'>): Promise<void> {
  const [m] = await db.select({ plantId: meters.heatingPlantId, role: meters.heatingRole }).from(meters).where(eq(meters.id, reading.meterId))
  if (!m || m.plantId === null || m.role !== 'supply') return
  const at = await heatingPeriodAt(db, m.plantId, reading.date)
  if (at?.closed) {
    throw new HeatingError(409,
      `Die Heizperiode ${periodLabel(at.period)} ist abgeschlossen; Ablesungen des Versorgungszählers mit einem Datum darin lassen sich nicht mehr ändern, denn die Aufteilung der Rechnungen ist eingefroren. Öffnen Sie die Abrechnung wieder, um etwas zu ändern.`)
  }
}

// Zwei Tarife (#1023, shared/tariffs.ts): Jeder Weg zu einer Ablesung kommt hier vorbei. `switching`: Der Zähler bekommt
// im selben Vorgang zwei Tarife, mit dieser Ablesung als Übergang (`createReading`, `meterCollection`).
const readingsOfMeter = async (db: Executor, meterId: string, without: string): Promise<Reading[]> =>
  (await readableReadings(db)).filter((r) => r.meterId === meterId && r.id !== without)
async function guardTariffs(db: Executor, before: Reading | null, after: Reading, switching = false, isSum = false): Promise<void> {
  const [m] = await db.select({ twoTariffs: meters.twoTariffs }).from(meters).where(eq(meters.id, after.meterId))
  const twoTariffs = switching || m?.twoTariffs === true
  if (!twoTariffs && after.lowValue === undefined && after.oldEndLowValue === undefined) return
  if (switching && after.lowValue === undefined) throw new HeatingError(400, BOTH_NEEDED)
  const others = await readingsOfMeter(db, after.meterId, after.id)
  const known = before !== null && before.meterId === after.meterId ? before : null
  // NT an der letzten Ablesung vor der Umstellung nachgetragen: Geprüft wird, was `moveSwitch` danach schreibt
  const from = known !== null && known.lowValue === undefined && after.lowValue !== undefined && after.oldEndLowValue === undefined ? switchAfter(after, others) : null
  if (from !== null) {
    const problem = tariffProblem({ twoTariffs }, movedSwitch(after), others.map((r) => (r.id === from.id ? withoutSwitch(r) : r)), { switching: true })
    if (problem !== null) throw new HeatingError(400, problem)
    return
  }
  const problem = tariffProblem(twoTariffs ? { twoTariffs } : {}, after, others, { switching, before: known, isSum })
  if (problem !== null) throw new HeatingError(400, problem)
  const single = singleStandsAfter(after, others)
  if (single.length > 0) throw new HeatingError(409, singleStandsText(single))
}

const movedSwitch = (r: Reading): Reading => {
  const { lowValue, ...single } = r
  return lowValue === undefined ? r : withLowFrom({ ...single, value: highOf(r.value, lowValue) }, lowValue)
}
// Die Umstellung rückt auf die Ablesung vor, deren Stand NT nachgetragen wurde: HT und NT zählen dann ab ihr.
async function moveSwitch(db: Executor, before: Reading, after: Reading): Promise<void> {
  if (before.meterId !== after.meterId || before.lowValue !== undefined || after.lowValue === undefined) return
  const from = switchAfter(after, await readingsOfMeter(db, after.meterId, after.id))
  if (from === null) return
  await guardSupplyReading(db, from)
  await readingCollection.replace(db, movedSwitch(after))
  await readingCollection.replace(db, asStored('readings', (await readReadings(db)).find((r) => r.id === from.id), withoutSwitch(from)))
}

// Der Übergang auf zwei Stände bleibt, solange Stände mit NT an ihm hängen (`tariffRemoval`); mit dem letzten Stand NT
// verliert der Zähler auch den zweiten Tarif, und das Umstellen fragt wieder, was die bisherigen Stände sind.
async function releaseTariffStart(db: Executor, r: Reading): Promise<void> {
  const answer = tariffRemoval(r, await readingsOfMeter(db, r.meterId, r.id))
  if ('problem' in answer) throw new HeatingError(409, answer.problem)
  if (answer.toOneTariff) await db.update(meters).set({ twoTariffs: null }).where(eq(meters.id, r.meterId))
}

// Einen Zählerwechsel löschen, abhaken oder verschieben (#1334, shared/meterReplacement.ts). `sameDevice` im Rumpf: Der
// Vermieter sagt ausdrücklich, dass nicht getauscht wurde.
async function guardReplacementUndo(db: Executor, before: Reading, after: Reading | null, body: unknown): Promise<void> {
  const kept = after !== null && after.meterId === before.meterId ? after : null
  if (before.replacement !== true && (kept === null || kept.date === before.date)) return
  const [m] = await db.select({ type: meters.type, unit: meters.unit }).from(meters).where(eq(meters.id, before.meterId))
  if (!m) return
  const others = await readingsOfMeter(db, before.meterId, before.id)
  const undo = replacementUndo(m.type, before, kept, others)
  if (undo !== null && 'problem' in undo) throw new HeatingError(409, undo.problem)
  if (undo !== null && raw(body, 'sameDevice') !== true) throw new HeatingError(409, undo.needed)
  // Eine Ablesung auf der anderen Seite eines Wechsels: `otherDevice` bestätigt, dass ihr Stand dort stimmt
  const crossed = kept === null ? null : crossedReplacement(m.type, before, kept, others, m.unit ?? '')
  if (crossed !== null && raw(body, 'otherDevice') !== true) throw new HeatingError(409, crossed.needed)
}

async function guardReading(db: Executor, before: Reading | null, after: Reading, switching = false, isSum = false): Promise<void> {
  // Nur die Form: Rückfragen zu Rücklauf und Zukunft gehören nicht hierher.
  requireDay(before?.date, after.date, DAY_LABELS.readingDate, true)
  if (before === null || before.meterId !== after.meterId) {
    const [m] = await db.select({ id: meters.id }).from(meters).where(eq(meters.id, after.meterId))
    if (!m) throw new HeatingError(400, goneText('Der Zähler dieser Ablesung'))
  }
  guardReadingEstimate(after)
  if (before !== null && before.meterId !== after.meterId) await releaseTariffStart(db, before)
  await guardTariffs(db, before, after, switching, isSum)
  if (before) await guardSupplyReading(db, before)
  await guardSupplyReading(db, after)
}

// Die Lieferung einer Position (Heizung PR 7, Entwurf 5.4): nur bei der Kostenart Heizung, nur eine
// echte Lieferung der eigenen Anlage mit freien Schlüsseln, und die Position steht in der
// Heizperiode, die das Ende der Rechnung enthält. Sonst stünde die Rechnung in einer Heizperiode, in
// die sie nicht gehört, und ihr Teil liefe in die falsche Richtung (N1).
// Der Satz, wenn ein Teil einer Lieferung in einer abgeschlossenen Heizperiode eingefroren ist (db/fuel.ts
// nimmt ihn von hier, denn repository.ts kennt db/fuel.ts nicht).
export const frozenDeliveryText = (label: string): string =>
  `Ein Teil der Lieferung „${label}“ ist in einer abgeschlossenen Heizperiode eingefroren; Mengen, Zeiträume und Beträge lassen sich deshalb nicht mehr ändern, und ihre Positionen bleiben mit ihr verknüpft. Öffnen Sie die Abrechnung dieser Heizperiode wieder, um etwas zu ändern.`

// Hat eine abgeschlossene Heizperiode einen Teil der Lieferung herein- oder hinausgebucht (nicht 0)?
// Dann hängt an ihren Positionen Geld, das schon verteilt ist (Durchsicht von #233, I2). Eine 0 heißt:
// Beim Abschluss hatte die Lieferung noch keine Position; dann ist Verknüpfen ungefährlich, die
// Abrechnung trägt den Teil dieser Heizperiode beim Vermieter (I1).
async function frozenDeliveryLabel(db: Executor, deliveryId: string): Promise<string | null> {
  const rows = await db.select({ cents: fuelCarryFrozen.cents }).from(fuelCarryFrozen).where(eq(fuelCarryFrozen.deliveryId, deliveryId))
  if (!rows.some((r) => r.cents !== 0)) return null
  const [d] = await db.select({ label: fuelDeliveries.label }).from(fuelDeliveries).where(eq(fuelDeliveries.id, deliveryId))
  return d?.label || 'Lieferung'
}

// Lösen, Umhängen, Verschieben in eine andere Heizperiode und Löschen einer Position, deren Lieferung
// einen eingefrorenen Teil hat, verteilte dieselbe Rechnung doppelt (Durchsicht I2: 9.210,22 € für
// 6.500,00 €); ebenso eine weitere Position an einer solchen Lieferung.
// Nachprüfung (I-b): Gesperrt ist nur, was die letzte Position der Lieferung wegnähme; eine weitere
// Position (Abschlag, Gutschrift, Schlussrechnung) ist erlaubt, und solange eine bleibt, darf eine
// andere gelöst oder gelöscht werden. Die Heizperiode, die den Teil abgeschlossen hat, bleibt bei
// ihrem eingefrorenen Wert, und die verbleibenden Positionen buchen ihn weiter hinaus.
async function guardFrozenLink(db: Executor, before: Pick<CostItem, 'id' | 'fuelDeliveryId' | 'period'> | null, after: Pick<CostItem, 'fuelDeliveryId' | 'period'> | null): Promise<void> {
  const was = before?.fuelDeliveryId ?? null
  if (!before || !was) return
  if (after !== null && after.fuelDeliveryId === was && after.period === before.period) return
  const label = await frozenDeliveryLabel(db, was)
  if (!label) return
  const [others] = await db.select({ n: count() }).from(costItems).where(and(eq(costItems.fuelDeliveryId, was), ne(costItems.id, before.id)))
  if ((others?.n ?? 0) > 0) return
  throw new HeatingError(409,
    `Ein Teil der Lieferung „${label}“ ist in einer abgeschlossenen Heizperiode eingefroren, und dies ist ihre letzte Position. Ohne sie stünde dieser Teil doppelt in den Abrechnungen; die Position bleibt deshalb mit der Lieferung verknüpft. ` +
      'Öffnen Sie die Abrechnung der abgeschlossenen Heizperiode wieder, um etwas zu ändern.')
}

async function guardFuelLink(db: Executor, before: CostItem | null, after: CostItem): Promise<void> {
  await guardFrozenLink(db, before, after)
  // Vorrat (C2): Lösen oder Umhängen einer Position, deren Lieferung die abgeschlossene Folgeperiode
  // übernommen hat, änderte den weitergegebenen Bestand.
  // Eine neue Position an der Lieferung ändert nur den Betrag und bleibt erlaubt.
  for (const id of [before?.fuelDeliveryId ?? null]) {
    if (!id || id === (after.fuelDeliveryId ?? null)) continue
    const [d] = await db.select({ plantId: fuelDeliveries.plantId, deliveredAt: fuelDeliveries.deliveredAt, invoiceTo: fuelDeliveries.invoiceTo }).from(fuelDeliveries).where(eq(fuelDeliveries.id, id))
    if (!d || d.invoiceTo !== null || d.deliveredAt === null) continue
    const took = await stockTakenOverBy(db, d.plantId, d.deliveredAt)
    if (took) throw new HeatingError(409, stockTakenOverText(took.label, 'die Verknüpfungen ihrer Lieferungen'))
  }
  if (!after.fuelDeliveryId) return
  if (after.category !== HEATING_CATEGORY) {
    throw new HeatingError(400, `Eine Lieferung gehört nur zu einer Position der Kostenart „${HEATING_CATEGORY}“.`)
  }
  // Der Teil einer anderen Heizperiode folgt dem Schlüssel der Position; Einzelbeträge gelten für die
  // ganze Position und kommen vom Messdienst, nicht aus der Rechnung des Versorgers.
  if (after.key === 'amounts') {
    throw new HeatingError(400, 'Eine Rechnung des Versorgers verteilen Sie nach einem Schlüssel, nicht als Einzelbeträge; Einzelbeträge kommen vom Messdienst.')
  }
  const [d] = await db
    .select({ plantId: fuelDeliveries.plantId, from: fuelDeliveries.invoiceFrom, to: fuelDeliveries.invoiceTo, deliveredAt: fuelDeliveries.deliveredAt, estimated: fuelDeliveries.estimated, label: fuelDeliveries.label })
    .from(fuelDeliveries).where(eq(fuelDeliveries.id, after.fuelDeliveryId))
  if (!d) throw new HeatingError(400, 'Die gewählte Lieferung gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
  if (d.estimated) throw new HeatingError(400, 'Eine geschätzte Lieferung hat keine Kostenposition. Verknüpfen Sie die echte Rechnung, wenn sie da ist.')
  if (after.heatingPlantId != null && after.heatingPlantId !== d.plantId) {
    throw new HeatingError(400, 'Die Lieferung gehört zu einer anderen Heizanlage als die Position.')
  }
  const [plant] = await db.select({ method: heatingPlants.method, propertyId: heatingPlants.propertyId }).from(heatingPlants).where(eq(heatingPlants.id, d.plantId))
  // Objektgrenze (Durchsicht I5): Sonst ließe sich auch das eigene Backup nicht mehr einspielen.
  if (plant && plant.propertyId !== after.propertyId) {
    throw new CrossPropertyError(
      `Die Kostenposition gehört zu Objekt ${await propertyName(db, after.propertyId)}, die Lieferung aber zur Heizanlage von Objekt ${await propertyName(db, plant.propertyId)}. ` +
        'Eine Position zeigt nur auf eine Lieferung einer Heizanlage desselben Objekts.')
  }
  // Heizung PR 10 (N2): verknüpft wird bei freien Schlüsseln und bei der eigenen Heizkostenabrechnung.
  if (plant?.method === 'service') {
    throw new HeatingError(400,
      'Rechnet ein Messdienst oder die Gemeinschaft ab, steckt der Brennstoff in deren Einzelbeträgen; eine Lieferung wird dort mit keiner Position verknüpft. Tragen Sie die Rechnung nur als Lieferung ein.')
  }
  const end = d.to ?? d.deliveredAt
  const heating = await heatingRulesOf(db, d.plantId)
  if (end === null || heating === null) return
  const h = periodContaining(heating.rules, end)
  if (after.period !== h.key) {
    throw new HeatingError(400,
      `Die Rechnung „${d.label || formatDayRange(d.from ?? end, end)}“ endet am ${formatDayRange(end, end)} und gehört deshalb in die Heizperiode ${periodLabel(h)}. ` +
        'Bitte wählen Sie für die Position diesen Zeitraum; den Teil der Heizperiode davor bucht Mietfuchs selbst hinüber.')
  }
}

// Die Wohnungen, die eine Position selbst nennt (Heizung PR 9): bei Direktzuordnung ihre Wohnung, mit
// Teilnehmern diese, bei Einzelbeträgen die Wohnungen der Mietverhältnisse und die eigenen Wohnungen
// mit Betrag. Ohne solche Angabe verteilt die Position über das ganze Haus und nennt keine.
async function namedUnitsOf(db: Executor, c: CostItem): Promise<string[]> {
  if (c.key === 'direct') return c.directUnitId ? [c.directUnitId] : []
  if (c.participantUnitIds) return [...new Set(c.participantUnitIds)]
  if (c.key === 'amounts') {
    const ids = Object.keys(c.tenancyAmounts ?? {})
    const rows = ids.length > 0 ? await db.select({ unitId: tenancies.unitId }).from(tenancies).where(inArray(tenancies.id, ids)) : []
    return [...new Set([...rows.map((r) => r.unitId), ...Object.keys(c.selfAmounts ?? {})])]
  }
  return []
}

// Die Anlage einer neuen Heizposition ohne Angabe (Heizung PR 9, Festlegung 4): die einzige des
// Objekts; bei mehreren die, an der alle von der Position genannten Wohnungen hängen. Nennt sie keine
// oder liegen sie an verschiedenen Anlagen, keine, und der Vermieter ordnet zu. Ab zwei Anlagen hat
// jede ihre Liste (heating.ts, `guardPlantsOfProperty`).
export async function plantForNewItem(db: Executor, c: CostItem): Promise<string | null> {
  // Mit verknüpfter Lieferung deren Anlage (Recht I7 der Durchsicht von #238); eine abweichende Angabe
  // lehnt `guardFuelLink` ab.
  if (c.fuelDeliveryId) {
    const [d] = await db.select({ plantId: fuelDeliveries.plantId }).from(fuelDeliveries).where(eq(fuelDeliveries.id, c.fuelDeliveryId))
    if (d) return d.plantId
  }
  const plants = (await readableHeatingPlants(db)).filter((p) => p.propertyId === c.propertyId)
  if (plants.length === 0) return null
  const named = await namedUnitsOf(db, c)
  // Ohne Liste tragen die Zeilen nur Werte für die Grundkosten (#322): zählt nur bei `units_limited`.
  const rows = await db.select({ plantId: heatingPlantUnits.plantId, unitId: heatingPlantUnits.unitId }).from(heatingPlantUnits)
    .innerJoin(heatingPlants, eq(heatingPlantUnits.plantId, heatingPlants.id))
    .where(and(inArray(heatingPlantUnits.plantId, plants.map((p) => p.id)), eq(heatingPlants.unitsLimited, true)))
  const fits = named.length === 0 || plants.length === 1 ? plants : plants.filter((p) => named.every((u) => rows.some((r) => r.plantId === p.id && r.unitId === u)))
  // Kesseltausch: nur die Anlage, die zu Beginn des Leistungszeitraums heizt (ohne Leistungszeitraum zu
  // Beginn des Zeitraums der Position). Eine stillgelegte Anlage bekommt nie eine Position für die Zeit
  // danach (Durchsicht von #238, I1).
  const day = c.serviceFrom ?? periodOfKey(await rulesForProperty(db, c.propertyId), c.period)?.from
  if (day === undefined) return null
  const active = fits.filter((p) => {
    const span = plantSpan(p, plants)
    return (span.from === null || span.from <= day) && (span.to === null || span.to >= day)
  })
  return active.length === 1 && active[0] ? active[0].id : null
}

// Die Anlage, die eine neue Heizposition ohne Angabe bekommt (Heizung PR 4, PR 5, PR 9): die aus
// `plantForNewItem`, außer ihr Zeitraum ist abgeschlossen (Entwurf 3.0). Rechnet die Anlage in eigenen
// Heizperioden ab (PR 5), kommt die Position in die Heizperiode, die in ihrem Objektzeitraum endet,
// mit dem Jahr der Zahlung des Objektzeitraums, wenn die Heizperiode über zwei Kalenderjahre reicht; so
// legt ein Tab von vor dem Update oder die Belegbuchung keine Position unter einem Schlüssel an, den es
// für die Anlage nicht gibt. Endet dort keine oder mehr als eine Heizperiode, bleibt sie ohne Anlage,
// und der Vermieter ordnet sie zu.
// `invoiceDate` (Belegbuchung): Das Jahr der Zahlung einer Heizperiode über zwei Kalenderjahre ist das
// Jahr des Rechnungsdatums, geklemmt in ihre Spanne (Entwurf 3.10, `paymentYear`). `heatingPeriod`: die Heizperiode, in der
// die Leistung der Zeile liegt; sie entscheidet, wenn nach einem Wechsel zwei im selben Objektzeitraum enden (#1315).
// `planned` (Belegbuchung): Anlage, Heizperiode und Jahr der Zahlung, wie der Planer sie nach der Leistung bestimmt und die Vorschau
// sie genannt hat (`plantServing`); hier wird dann nichts neu bestimmt. In eine abgeschlossene getrennte Heizkostenabrechnung bucht
// die Belegbuchung nie: Ohne Anlage würde die Position in der offenen Abrechnung noch einmal verteilt.
type PlannedHeating = { plantId?: string; period?: PeriodKey; taxYear?: number | null }
async function defaultHeatingPlant(db: Executor, c: CostItem, invoiceDate?: string | null, planned?: PlannedHeating): Promise<Pick<CostItem, 'heatingPlantId' | 'period' | 'taxYear'>> {
  const none = { heatingPlantId: null, period: c.period, taxYear: c.taxYear }
  if (c.category !== HEATING_CATEGORY) return none
  const plantId = planned?.plantId ?? await plantForNewItem(db, c)
  if (plantId === null) return none
  if (await isPeriodClosed(db, c.propertyId, c.period)) return none
  const heating = await heatingRulesOf(db, plantId)
  if (!heating?.own) return { ...none, heatingPlantId: plantId }
  const p = periodOfKey(await rulesForProperty(db, c.propertyId), c.period)
  const enden = p === null ? [] : heatingPeriodsEndingIn(heating.rules, p)
  const h = enden.length === 1 ? enden[0] : enden.find((x) => x.key === planned?.period)
  if (h === undefined) return none
  // Eine Regel mit Formular und Belegbuchung (`paymentYear`, Durchsicht von #231): Aus der Buchung
  // (mit `invoiceDate`) das Rechnungsdatum, geklemmt in die Heizperiode; sonst ein angegebenes Jahr,
  // ohne Angabe das Jahr des Endes der Heizperiode.
  // Das angegebene Jahr (Zahlungsdatum vor Jahr der Zahlung) aus outflow.ts, wie überall (#255 PR 3).
  const stated = statedOutflowYear(c) ?? undefined
  const year = invoiceDate !== undefined ? paymentYear(h, invoiceDate, stated).year : stated ?? paymentYear(h, null).year
  const neu = { heatingPlantId: plantId, period: h.key, taxYear: planned?.period === h.key ? planned.taxYear ?? undefined : spansTwoYears(h) ? year : undefined }
  if (planned !== undefined && (await db.select({ id: closedHeatingSettlements.id }).from(closedHeatingSettlements).where(and(eq(closedHeatingSettlements.plantId, plantId), eq(closedHeatingSettlements.period, h.key)))).length > 0) {
    throw new HeatingError(409, `${closedHeatingRefusal(periodLabel(h), p === null ? c.period : periodLabel(p))}.`)
  }
  return (await itemPeriodClosed(db, { ...c, ...neu })) ? none : neu
}

// Eine Heizposition an der Anlage (Heizung PR 4): dieselbe Objektgrenze wie bei den Wohnungen, und in
// einem abgeschlossenen Zeitraum keine neue Zuordnung.
async function guardCostItemHeating(db: Executor, before: CostItem | null, after: CostItem): Promise<void> {
  if (after.key === 'meter' && after.meterType === 'hkv') throw new HeatingError(400, HKV_KEY)
  await guardHeatingSystem(db, after)
  const plantId = after.heatingPlantId
  if (!plantId) return
  const plant = await plantOf(db, plantId)
  if (!plant) throw new HeatingError(400, PLANT_GONE)
  if (plant.propertyId !== after.propertyId) {
    throw new CrossPropertyError(
      `Die Kostenposition gehört zu Objekt ${await propertyName(db, after.propertyId)}, die Heizanlage aber zu ` +
        `${await propertyName(db, plant.propertyId)}. Eine Heizposition gehört zur Heizanlage ihres eigenen Objekts.`,
    )
  }
  // Etagenheizung (Heizung PR 9, Entwurf 11.2): jede Heizposition direkt bei einer Wohnung der Anlage;
  // eine verknüpfte Rechnung gehört zu derselben Wohnung, sonst stammten C_u und A_u aus zwei Wohnungen.
  if (plant.supply === 'perUnit') {
    if (after.key !== 'direct' || !after.directUnitId) throw new HeatingError(400, PER_UNIT_DIRECT)
    if (!(await plantServesUnit(db, plantId, after.directUnitId))) {
      throw new HeatingError(400, `Die Wohnung dieser Position hängt nicht an der Etagenheizung „${plant.name}“. Bitte wählen Sie eine Wohnung der Anlage oder ordnen Sie die Position einer anderen Heizanlage zu.`)
    }
    if (after.fuelDeliveryId) {
      const [d] = await db.select({ unitId: fuelDeliveries.unitId }).from(fuelDeliveries).where(eq(fuelDeliveries.id, after.fuelDeliveryId))
      if (d && d.unitId !== after.directUnitId) {
        throw new HeatingError(400, 'Die verknüpfte Rechnung gehört zu einer anderen Wohnung als die Position. Bitte verknüpfen Sie die Rechnung der Wohnung, der die Position zugeordnet ist.')
      }
    }
  }
  if ((before?.heatingPlantId ?? null) !== plantId && (await itemPeriodClosed(db, after))) {
    throw new HeatingError(409,
      'Die Abrechnung dieses Zeitraums ist abgeschlossen; ihre Positionen bekommen keine Heizanlage mehr, denn der eingefrorene Stand bleibt maßgeblich. ' +
        'Öffnen Sie die Abrechnung wieder, wenn Sie die Position zuordnen wollen.')
  }
}

// Eigene Heizkostenabrechnung (Heizung PR 10, Entwurf 5.3, Abweichung 18): Nach Heizkostenverordnung
// verteilt nur eine Position einer Anlage mit `method = 'self'`, mit Teil und Ziel, und deren
// Positionen verteilen nur so. Das Ziel passt zur Warmwasserbereitung (heating.ts, `targetProblem`).
// „Nur Heizung“ bei freien Schlüsseln bleibt erlaubt (A2, B7).
export async function guardHeatingSystem(db: Executor, after: CostItem): Promise<void> {
  const target = after.heatingTarget ?? null
  if (target !== null && after.category !== HEATING_CATEGORY) {
    throw new HeatingError(400, 'Ein Ziel (Heizung, Warmwasser) gibt es nur bei der Kostenart „Heizung und Warmwasser“.')
  }
  // Ohne Angabe bekommt eine neue Heizposition die Anlage erst beim Schreiben (`defaultHeatingPlant`);
  // geprüft wird gegen dieselbe, die sie dann bekommt.
  const plantId = after.heatingPlantId === undefined && after.category === HEATING_CATEGORY ? await plantForNewItem(db, after) : (after.heatingPlantId ?? null)
  const [row] = plantId === null ? [] : await db.select({ method: heatingPlants.method, hotWater: heatingPlants.hotWater }).from(heatingPlants).where(eq(heatingPlants.id, plantId))
  const plant = row && plantId !== null
    ? { ...row, selfSpans: await db.select({ from: heatingSelfSpans.from, until: heatingSelfSpans.until, hotWater: heatingSelfSpans.hotWater }).from(heatingSelfSpans).where(eq(heatingSelfSpans.plantId, plantId)) }
    : undefined
  if (after.key === 'heatingSystem') {
    // Durchsicht von #239: nur in Heizperioden der eigenen Abrechnung (`selfActive`), also ab ihrem Beginn
    // und, nach dem Zurückschalten, bis vor ihr Ende.
    const begin = plant ? selfFromOf(plant) : null
    if (begin !== null && String(after.period) < begin && !selfActive(plant ?? { method: 'manual' }, String(after.period))) {
      throw new HeatingError(400, beforeBeginText(begin))
    }
    if (after.category !== HEATING_CATEGORY || !plant || !selfActive(plant, String(after.period))) {
      throw new HeatingError(400,
        'Nach der Heizkostenverordnung verteilt Mietfuchs nur Positionen einer Heizanlage mit eigener Heizkostenabrechnung. Richten Sie sie in den Stammdaten unter „Heizung“ ein oder wählen Sie einen anderen Schlüssel.')
    }
    // Die Warmwasserbereitung der Heizperiode der Position (Durchsicht von #241, I2).
    const problem = targetProblem(hotWaterOf(plant, String(after.period)), after.heatingPart ?? null, target)
    if (problem !== null) throw new HeatingError(400, `${problem}.`)
    return
  }
  if (plant && selfActive(plant, String(after.period)) && after.category === HEATING_CATEGORY) {
    throw new HeatingError(400,
      'Diese Heizanlage rechnet die Heizkosten selbst nach der Heizkostenverordnung ab. Wählen Sie den Schlüssel „nach Heizkostenverordnung“ mit Teil und Ziel.')
  }
}

// Für die Einrichtung der eigenen Heizkostenabrechnung (Heizung PR 10): innerhalb einer fremden
// Transaktion anlegen, durch dieselbe Verschmelzung und denselben Wächter wie die Routen (wie
// `insertCostItemIn` für die Belegbuchung).
export async function insertEntityIn(tx: Executor, coll: CollectionName, id: string, body: unknown): Promise<void> {
  await withCollection<Promise<void>>(coll, async (c) => {
    const entity = c.merge(c.empty(id), body)
    await c.guard(tx, null, entity, body)
    await c.insert(tx, entity)
  })
}

// Mehrere Zahlungen in einer Transaktion, ganz oder gar nicht (#608, „Offene Monate als bezahlt erfassen“): je Rumpf
// dieselbe Verschmelzung und derselbe Wächter wie POST /api/payments. `title` gibt der Gruppe im Verlauf einen Satz mit
// der Zahl. Ergibt die Kennungen in der Reihenfolge der Rümpfe.
// Ergibt die Kennungen und die Gruppe im Verlauf (#1004: „Rückgängig“ an der Seite nimmt genau diesen Lauf zurück).
export async function insertPayments(db: Database, bodies: readonly unknown[], newId: () => string, title: string): Promise<{ ids: string[], groupId: number | null }> {
  const ids = bodies.map(() => newId())
  let groupId: number | null = null
  await db.transaction((tx) => keepingArrears(tx, async () => {
    for (const [i, body] of bodies.entries()) await insertEntityIn(tx, 'payments', ids[i] ?? newId(), body)
    if (bodies.length > 0) {
      await retitleCurrentGroup(tx, title)
      groupId = await currentGroupId(tx)
    }
  }))
  return { ids, groupId }
}

// Was der Wächter beim Anlegen dieser Zahlung ablehnte, als Satz, ohne zu schreiben; für die Vorschau des Einlesens (#1024).
export async function paymentRefusal(db: Executor, body: unknown): Promise<string | null> {
  try {
    await guardPayment(db, null, mergePayment(emptyPayment(''), body))
    return null
  } catch (e) {
    if (e instanceof PaymentError || e instanceof HeatingError) return e.message
    throw e
  }
}

// Wohnungen aus einer Tabelle (#1019): was der Wächter beim Anlegen (`id` null) oder Ergänzen ablehnte, und das Schreiben beider in
// einer Transaktion, wie POST und PUT /api/units.
export async function unitRefusal(db: Executor, id: string | null, body: unknown): Promise<string | null> {
  try {
    const before = id === null ? null : (await readUnits(db)).find((u) => u.id === id) ?? null
    await guardUnit(db, before, mergeUnit(before ?? emptyUnit(''), body))
    return null
  } catch (e) {
    if (e instanceof HeatingError || e instanceof CrossPropertyError || e instanceof LetterInputError) return e.message
    throw e
  }
}
export async function writeTableUnits(db: Database, writes: { creates: readonly object[]; fills: readonly { id: string; body: unknown }[] }, propertyId: string, newId: () => string, title: string): Promise<void> {
  await db.transaction((tx) => keepingArrears(tx, async () => {
    for (const body of writes.creates) await insertEntityIn(tx, 'units', newId(), { ...body, propertyId })
    const stored = new Map((await readUnits(tx)).map((u) => [u.id, u]))
    for (const { id, body } of writes.fills) {
      const before = stored.get(id)
      if (!before) throw new HeatingError(409, 'Eine Wohnung der Tabelle gibt es nicht mehr. Bitte laden Sie die Seite neu.')
      const after = mergeUnit(before, body)
      await guardUnit(tx, before, after)
      await unitCollection.replace(tx, after)
    }
    if (writes.creates.length + writes.fills.length > 0) await retitleCurrentGroup(tx, title)
  }))
}

// Zählerstände aus einer Tabelle (#695): alle in einer Transaktion, ganz oder gar nicht, je Rumpf dieselbe
// Verschmelzung und derselbe Wächter wie POST /api/readings. Ein Eintrag im Verlauf mit der Zahl im Satz; „Rückgängig“
// nimmt genau diese Ablesungen wieder heraus.
// Ergibt die Kennungen und die Gruppe im Verlauf (#1004: „Rückgängig“ an der Seite nach den Ständen zu einem Stichtag).
export async function insertReadings(db: Database, bodies: readonly unknown[], newId: () => string, title: string): Promise<{ ids: string[], groupId: number | null }> {
  const ids = bodies.map(() => newId())
  let groupId: number | null = null
  await db.transaction(async (tx) => {
    for (const [i, body] of bodies.entries()) await insertEntityIn(tx, 'readings', ids[i] ?? newId(), body)
    if (bodies.length > 0) {
      await retitleCurrentGroup(tx, title)
      groupId = await currentGroupId(tx)
    }
  })
  return { ids, groupId }
}

// Was der Wächter beim Anlegen dieser Ablesung ablehnte, als Satz, ohne zu schreiben; `null`, wenn er sie annähme. Für
// die Vorschau des Einlesens aus einer Tabelle (#695): Sie zeigt die Ablehnung je Zeile, bevor etwas gespeichert wird.
export async function readingRefusal(db: Executor, body: unknown): Promise<string | null> {
  try {
    await guardReading(db, null, mergeReading(emptyReading(''), body))
    return null
  } catch (err) {
    if (err instanceof HeatingError) return err.message
    throw err
  }
}

// Mietverhältnisse aus einer Tabelle (#695, zweite Stufe): wie `insertReadings`, je Rumpf dieselbe Verschmelzung und
// derselbe Wächter wie POST /api/tenancies.
export async function insertTenancies(db: Database, bodies: readonly unknown[], newId: () => string, title: string): Promise<string[]> {
  const ids = bodies.map(() => newId())
  await db.transaction(async (tx) => {
    for (const [i, body] of bodies.entries()) await insertEntityIn(tx, 'tenancies', ids[i] ?? newId(), body)
    if (bodies.length > 0) await retitleCurrentGroup(tx, title)
  })
  return ids
}

// Was der Wächter beim Anlegen dieses Mietverhältnisses ablehnte, als Satz, ohne zu schreiben; `null`, wenn er es
// annähme. Abgefangen werden nur die Ablehnungen mit Satz (400); alles andere ist ein Fehler und kracht.
export async function tenancyRefusal(db: Executor, body: unknown): Promise<string | null> {
  try {
    await guardTenancy(db, null, mergeTenancy(emptyTenancy(''), body), body)
    return null
  } catch (err) {
    if (err instanceof HeatingError || err instanceof RentDataError || err instanceof DepositHoldError) return err.message
    throw err
  }
}

// Das Formular eines Mietverhältnisses kennt einen älteren Stand als den gespeicherten
// (Laienprobe B1, shared/tenancyStamp.ts). Gespeichert wird dann nichts: Das Formular schickt alle
// Staffeln, und ein Ersetzen mit dem alten Stand löschte, was ein anderer Weg inzwischen geschrieben
// hat, etwa die Heizvorauszahlung nach dem Aufteilen.
export class StaleTenancyError extends Error {
  status = 409
}

// Dieselbe Lage für jeden Datensatz der generischen Routen und für das Objekt: Zwei Fenster (zwei Tabs, Handy und
// Rechner im Heimnetz) öffnen denselben Datensatz, das erste speichert, das zweite schickt danach sein ganzes Formular
// und schrieb damit den Stand von vorher zurück, ohne Meldung. Schickt das Formular den Datensatz mit, wie es ihn
// geladen hat (`ifUnchanged`, das Objekt aus der Liste), muss er dem gespeicherten noch gleichen, sonst 409 mit dem
// Stand von jetzt (`current`). Verglichen wird der Inhalt, deshalb braucht es keine Spalte für eine Fassung. **Ohne die
// Angabe gilt wie bisher der letzte** (ältere Tabs, Skripte, Teilrümpfe wie „Beleg zuordnen“), und **ein Rumpf, der
// genau den Stand herstellt, der schon gilt, ist Erfolg** (Doppelklick, Wiederholung nach verlorener Antwort). Das
// Mietverhältnis hat seine eigene Marke als Text (`tenancyStamp`, oben), weil die Liste dort Schlüssel umschreibt.
export class StaleRecordError extends Error {
  status = 409
  current: unknown
  constructor(message: string, current: unknown) {
    super(message)
    this.current = current
  }
}
const dayDe = (iso: string): string => iso.split('-').reverse().join('.')
export function requireUnchanged(what: string, current: object, next: object | null, body: unknown): void {
  const seen = raw(body, 'ifUnchanged')
  if (!isObject(seen)) return
  const now = recordMark(current)
  if (recordMark(seen) === now || (next !== null && recordMark(next) === now)) return
  throw new StaleRecordError(
    // Wo geändert wurde, weiß der Server nicht (auch ein anderer Weg im selben Tab schreibt): kein „zweites Fenster“.
    `${what} wurde inzwischen geändert. ` +
      'Gespeichert wurde nichts, damit diese Änderung nicht verloren geht. Bitte schließen Sie das Formular, öffnen Sie es erneut und tragen Sie Ihre Änderung noch einmal ein.',
    current,
  )
}

// Die Einstellungen sind eine Zeile, in die mehrere Karten je ihren Teil schreiben (Vermieter und Bank, Druck, KI), und
// ihre Antwort ist angereichert. Eine Karte schickt deshalb als `ifUnchanged` nur die Schlüssel mit, die sie selbst
// schreibt, wie sie sie geladen hat; verglichen wird **nur, was dort steht**, in die Tiefe (`ai.text`), Listen und
// einfache Werte mit `recordMark`. Was `seen` nicht nennt, hat die Karte nicht gesehen und stört nicht.
const isPlainObject = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x)
// Fehlend, `null` und leerer Text gelten als dasselbe (Durchsicht K2): Ein Speichern ohne Änderung schreibt leeren Text,
// wo vorher nichts stand, und ein zweites Fenster mit dem Stand davor lehnte sonst zu Unrecht ab.
const blankSeen = (x: unknown): boolean => x === undefined || x === null || x === ''
export function seenPartChanged(seen: unknown, current: unknown): boolean {
  if (blankSeen(seen) && blankSeen(current)) return false
  if (!isPlainObject(seen)) return recordMark(seen, false) !== recordMark(current, false)
  if (!isPlainObject(current)) return true
  return Object.entries(seen).some(([key, value]) => seenPartChanged(value, current[key]))
}
const RECORD_NAMES: Record<Exclude<CollectionName, 'tenancies'>, (x: Record<string, unknown>) => string> = {
  units: (x) => `Die Wohnung „${String(x.name ?? '')}“`,
  costItems: (x) => `Die Kostenposition „${String(x.description ?? '')}“`,
  meters: (x) => `Der Zähler „${String(x.name ?? '')}“`,
  readings: (x) => `Die Ablesung vom ${dayDe(String(x.date ?? ''))}`,
  payments: (x) => `Die Zahlung vom ${dayDe(String(x.date ?? ''))}`,
}

// Ein Vorgang, der eine abgeschlossene Abrechnung träfe (#208). Wie bei `findClosedSettlement`
// bleibt der eingefrorene Stand maßgeblich; wer ändern will, öffnet sie wieder (#56).
export class PeriodConflict extends Error {
  status = 409
}

const OLD_TAB =
  'Diese Seite ist älter als das Programm und kennt die Abrechnungszeiträume dieses Objekts noch nicht. ' +
  'Bitte laden Sie die Seite neu; gespeichert wurde nichts.'

const YEAR_ONLY = /^\d{4}$/

export async function rulesForProperty(db: Executor, propertyId: string): Promise<PeriodRules> {
  const [row] = await db.select({ startMonth: properties.periodStartMonth }).from(properties).where(eq(properties.id, propertyId))
  const changes = await db.select({ fromMonth: periodChanges.fromMonth }).from(periodChanges)
    .where(eq(periodChanges.propertyId, propertyId)).orderBy(periodChanges.fromMonth)
  return { startMonth: row?.startMonth ?? 1, changes: changes.map((c) => c.fromMonth) }
}

// Die Regeln, nach denen die Heizperioden einer Anlage gezählt werden (Heizung PR 5): die eigenen
// oder die des Objekts. `own` false heißt: Jede Heizperiode ist ein Abrechnungszeitraum des Objekts,
// und die Positionen tragen dessen Schlüssel wie bisher.
export async function heatingRulesOf(db: Executor, plantId: string): Promise<{ propertyId: string; own: boolean; rules: PeriodRules } | null> {
  const [plant] = await db.select({ propertyId: heatingPlants.propertyId, startMonth: heatingPlants.periodStartMonth }).from(heatingPlants).where(eq(heatingPlants.id, plantId))
  if (!plant) return null
  const objectRules = await rulesForProperty(db, plant.propertyId)
  if (plant.startMonth === null) return { propertyId: plant.propertyId, own: false, rules: objectRules }
  const changes = await db.select({ fromMonth: heatingPeriodChanges.fromMonth }).from(heatingPeriodChanges)
    .where(eq(heatingPeriodChanges.plantId, plantId)).orderBy(heatingPeriodChanges.fromMonth)
  return { propertyId: plant.propertyId, own: true, rules: plantRules({ periodStartMonth: plant.startMonth, periodChanges: changes.map((c) => c.fromMonth) }, objectRules) }
}

// Die Regeln des Schlüssels einer Kostenposition: bei einer Heizposition einer Anlage mit eigener
// Heizperiode deren, sonst die des Objekts.
async function itemRules(db: Executor, c: CostItem): Promise<PeriodRules> {
  const heating = c.heatingPlantId ? await heatingRulesOf(db, c.heatingPlantId) : null
  return heating?.own ? heating.rules : rulesForProperty(db, c.propertyId)
}

// G-A2: Eine Heizposition einer Anlage mit eigener Heizperiode steht unter einer Heizperiode der
// Anlage. Ein Objektzeitraum wäre dort ein Schlüssel ohne Abrechnung.
function requireHeatingPeriod(rules: PeriodRules, after: CostItem): void {
  if (periodOfKey(rules, after.period) !== null) return
  const nah = periodContaining(rules, `${after.period}-01`)
  throw new PeriodError(
    `Die Heizposition „${after.description}“ steht unter ${after.period}; die Heizanlage rechnet aber in eigenen Heizperioden ab. ` +
      `Bitte wählen Sie die Heizperiode; meinen Sie ${periodLabel(nah)}?`,
  )
}

// Wirft, wenn ein Schlüssel keinen Zeitraum des Objekts bezeichnet. `legacyYear` heißt: Der Rumpf
// kam mit einer nackten Jahreszahl, also von einem Tab von vor dem Update. Sie gilt nur bei einem
// reinen Kalenderobjekt; sonst fiele die Eingabe still in einen Zeitraum, der zufällig im Januar
// beginnt (bei einem Wechsel ab Mai der Rumpf).
async function requirePeriods(db: Executor, propertyId: string, keys: readonly string[], legacyYear: boolean, what: string): Promise<void> {
  if (keys.length === 0 && !legacyYear) return
  const rules = await rulesForProperty(db, propertyId)
  if (legacyYear && !isCalendarRules(rules)) throw new PeriodError(OLD_TAB)
  for (const key of keys) {
    const period = parsePeriodKey(key)
    if (period === null || periodOfKey(rules, period) === null) {
      throw new PeriodError(
        `${what} steht unter dem Zeitraum ${key}, den es für Objekt ${await propertyName(db, propertyId)} nicht gibt. ` +
          'Bitte wählen Sie einen Abrechnungszeitraum des Objekts.',
      )
    }
  }
}

// Was eine Kostenposition mit Leistungszeitraum und Zeitraum über zwei Kalenderjahre braucht
// (#208, Entwurf 3.4, 3.10). Die Datenbank prüft Form und Reihenfolge (0017), nicht aber, was an
// den Zeiträumen des Objekts hängt.
//
// **Eine kalte Rechnung über zwei Zeiträume wird nicht als eine Position angenommen.** Nach dem
// Leistungsprinzip gehört sie anteilig in jeden (VIII ZR 49/07 lässt beides zu, Mietfuchs wählt
// das Leistungsprinzip, Entwurf 3.4); als eine Position stünde sie ganz in einem und fehlte im
// anderen. Aufgeteilt wird sie mit `saveCostItemSplit` (Task 3), dessen Teile `splitPart` tragen.
// Ein Teil, dessen Leistungszeitraum und Zeitraum unverändert bleiben (der Betrag wird berichtigt),
// ist weiter erlaubt. **Heizkosten werden nie nach Tagen geteilt** (G-C1, VIII ZR 156/11); sie
// nimmt die Prüfung an, und die Abrechnung warnt (`period.heating-mismatch`).
// `periodChange` (Nachprüfung von #252, G2-N-W1): Beim Wechsel des Abrechnungszeitraums wandern Stromrechnung
// und Abzüge nacheinander; die Prüfungen auf denselben Zeitraum und die Summe gelten dann für den
// Endstand (`settleOperatingPowerLinks`), nicht für jeden Zwischenschritt.
export type CostItemGuardOptions = { splitPart?: boolean; periodChange?: boolean }

// Liefert die Sätze der Rückfrage zum Jahr der Zahlung (`requireTaxYear`); gestellt wird sie mit den übrigen (`askOnce`).
async function requireServiceAndTax(db: Executor, before: CostItem | null, after: CostItem, body: unknown, options: CostItemGuardOptions): Promise<string[]> {
  const what = `„${after.description}“`
  const from = after.serviceFrom
  const to = after.serviceTo
  if ((from === undefined) !== (to === undefined)) {
    throw new PeriodError(`Für ${what} fehlt ein Ende des Leistungszeitraums. Bitte tragen Sie Beginn und Ende ein oder lassen Sie beide leer.`)
  }
  if (from !== undefined && to !== undefined) {
    if (!isCalendarDay(from) || !isCalendarDay(to)) throw new PeriodError(`Der Leistungszeitraum von ${what} ist kein gültiges Datum.`)
    if (from > to) throw new PeriodError(`Der Leistungszeitraum von ${what} endet vor seinem Beginn.`)
  }
  if (after.heatingPart !== undefined && after.category !== HEATING_CATEGORY) {
    throw new PeriodError(`„Teil der Heizkosten“ gibt es nur bei der Kostenart „${HEATING_CATEGORY}“.`)
  }
  // Heizung PR 5: das Jahr der Zahlung einer Heizposition richtet sich nach ihrer Heizperiode.
  const rules = await itemRules(db, after)
  const period = periodOfKey(rules, after.period)
  // Einen Zeitraum, den es nicht gibt, hat `requirePeriods` schon abgelehnt.
  if (period === null) return []
  requireServiceHome(before, after, rules, period, body, options)
  const asked = requireTaxYear(period, before, after, what, body, options)
  // Ein Teil einer aufgeteilten Rechnung wird nur berichtigt (Durchsicht von #226, C1): Mit einem
  // anderen Leistungszeitraum oder Zeitraum stimmte sein Anteil nicht mehr zum Schnitt nach Tagen,
  // und die Geschwisterteile blieben stehen. Den Wechsel des Rhythmus (`splitPart`) betrifft das nicht.
  // Auch nicht zur Heizposition (Nachprüfung von #226): Heizkosten werden nie nach Tagen geteilt.
  if (before !== null && !options.splitPart && (before.sourceId !== undefined || isSplitPart(rules, before)) &&
    (before.serviceFrom !== from || before.serviceTo !== to || before.period !== after.period || after.category === HEATING_CATEGORY)) {
    throw new PeriodError(splitPartMessage(before))
  }
  if (from === undefined || to === undefined || after.category === HEATING_CATEGORY || options.splitPart) return asked
  // Wird aus einer Heizposition eine kalte, ist das keine unveränderte Position (Nachprüfung von
  // #226): Die Heizposition durfte über zwei Zeiträume reichen, die kalte muss aufgeteilt werden.
  const unchanged = before !== null && before.serviceFrom === from && before.serviceTo === to && before.period === after.period &&
    before.category !== HEATING_CATEGORY
  if (unchanged) return asked
  const touched = periodsBetween(rules, from, to)
  if (touched.length > 1) {
    // Einzelbeträge lassen sich nicht aufteilen (#454); der Rat zum Aufteilen führte dort in die nächste Ablehnung.
    const blocker = splitBlocker(after)
    throw new PeriodError(
      `Die Rechnung ${what} betrifft die Abrechnungszeiträume ${andList(touched.map(periodLabel))} (Leistungszeitraum ${formatDayRange(from, to)}). ` +
        (blocker ?? 'Kalte Betriebskosten gehören anteilig in jeden dieser Zeiträume; speichern Sie die Rechnung mit „Aufteilen und speichern“.'),
    )
  }
  return asked
}

// Eine kalte Position, deren Leistungszeitraum ganz in einem anderen Abrechnungszeitraum liegt als ihrem (#983): Rückfrage,
// vor der Frage nach dem Jahr der Zahlung, denn ein anderer Zeitraum ändert sie. Vorher nahm das Speichern sie still an, und
// erst die Abrechnung warnte (`period.item-outside`). Bestätigt bleibt sie stehen (etwa eine Nachberechnung, die bewusst im
// laufenden Zeitraum verteilt wird); die Warnung der Abrechnung bleibt. Nicht gefragt wird bei Heizkosten (eigene Regeln,
// `period.heating-mismatch`), bei nicht umlagefähigen Kosten und Rücklagen, beim Aufteilen und beim Wechsel des Rhythmus, und wenn Leistungszeitraum und Zeitraum
// unverändert bleiben (eine bestehende Position lässt sich weiter berichtigen).
function requireServiceHome(before: CostItem | null, after: CostItem, rules: PeriodRules, period: BillingPeriod, body: unknown, options: CostItemGuardOptions): void {
  if (after.category === HEATING_CATEGORY || options.splitPart || options.periodChange || raw(body, 'confirmServicePeriod') === true) return
  // Nicht umlagefähige Kosten und Rücklagen verteilt die Abrechnung nicht; ihr Zeitraum fehlt keinem Mieter.
  if (isNotAllocable(after.category) || isReserveCategory(after.category)) return
  const from = after.serviceFrom
  const to = after.serviceTo
  if (from === undefined || to === undefined) return
  if (before !== null && before.category !== HEATING_CATEGORY && before.serviceFrom === from && before.serviceTo === to && before.period === after.period) return
  // Ein Teil einer aufgeteilten Rechnung wird nur berichtigt; dazu sagt die Prüfung danach ihren eigenen Satz.
  if (before !== null && (before.sourceId !== undefined || isSplitPart(rules, before))) return
  const home = periodOfService(rules, from, to)
  if (home === null || home.key === period.key) return
  throw new ServicePeriodQuestion(servicePeriodQuestion(after.description, from, to, home, period), home.key)
}

// Ein Teil einer aufgeteilten Rechnung (#208): eine kalte Position, deren Leistungszeitraum mehr
// als einen Zeitraum des Objekts berührt. Anders entsteht so eine Position nicht, denn das
// gewöhnliche Speichern lehnt sie ab (oben); sie kommt aus `saveCostItemSplit` oder dem Wechsel des
// Rhythmus, und jeder Teil trägt den ganzen Leistungszeitraum der Rechnung.
export { isSplitPart }

const splitPartMessage = (c: CostItem): string =>
  `„${c.description}“ ist ein Teil einer aufgeteilten Rechnung (Leistungszeitraum ${formatDayRange(c.serviceFrom ?? '', c.serviceTo ?? '')}). ` +
  'Leistungszeitraum und Abrechnungszeitraum ändern Sie nicht an einem einzelnen Teil, sonst passten die Anteile nicht mehr zusammen. ' +
  'Betrag, Rechnungssteller und Beleg lassen sich berichtigen; für einen anderen Leistungs- oder Abrechnungszeitraum löschen Sie alle Teile und erfassen die Rechnung neu mit „Aufteilen und speichern“.'

// Das Zahlungsdatum (#255 PR 3). Bei „laut Gemeinschaftsabrechnung“ gibt es keines (R-6): Die Position trägt den
// Anteil eines Jahres laut Hausgeldabrechnung, weder eine einzelne Zahlung noch die Summe der Zahlungen im Jahr. Ändert
// das Datum das Steuerjahr, widerspricht es dem angegebenen Jahr der Zahlung oder liegt es außerhalb der üblichen
// Spanne, braucht es die Bestätigung (`paidOnQuestions`). Nicht gefragt wird beim Aufteilen und beim Wechsel des
// Zeitraums (`splitPart`, `periodChange`): Dort ändert sich das Datum nicht, oder `saveCostItemSplit` hat für die
// ganze Rechnung schon gefragt.
// Liefert die Sätze der Rückfrage; gestellt wird sie mit den übrigen (`askOnce`).
async function requirePaidOn(db: Executor, before: CostItem | null, after: CostItem, body: unknown, options: CostItemGuardOptions): Promise<string[]> {
  if (after.paidOn === undefined && before?.paidOn === undefined) return []
  // #96 A3: An der Erhaltungsrücklage gibt es kein Datum; der Server leert nichts still. Abgelehnt wird ein neues oder
  // geändertes Datum (Durchsicht K2): Eine Altposition aus der Zeit vor #96 (über die API datiert) lässt sich teilweise
  // ändern, ohne das Datum anzufassen, und ein Wechsel des Zeitraums trägt es nur weiter.
  if (after.paidOn !== undefined && isReserveCategory(after.category) && !options.periodChange && after.paidOn !== before?.paidOn) {
    throw new PeriodError(`„${after.description}“: An Zuführung und Entnahme der Erhaltungsrücklage gibt es kein Zahlungsdatum. Für die Steuer zählt das Jahr, in dem die Gemeinschaft das Geld ausgibt (laut Hausgeldabrechnung dieses Jahres), nicht Ihre eigene Hausgeldzahlung; geben Sie bei Bedarf das Jahr der Zahlung an und lassen Sie das Datum leer.`)
  }
  if (after.paidOn !== undefined && !allowsPaidOn(after) && !isReserveCategory(after.category)) {
    throw new PeriodError(`„${after.description}“ ist laut Gemeinschaftsabrechnung verteilt; ein Zahlungsdatum gibt es dort nicht. Für die Steuer zählen die Vorschüsse im Jahr ihrer Zahlung, eine Nachzahlung oder ein Guthaben im Jahr der Zahlung bzw. Gutschrift. Bitte lassen Sie das Feld leer.`)
  }
  if (options.splitPart || options.periodChange || raw(body, 'confirmPaidOn') === true) return []
  return paidOnQuestions(before, after, await yearSpanOf(db, after))
}

// Die Rückfragen eines Speicherns in einer (Durchsicht von #262, S1): Ändert ein Zahlungsdatum an einer verteilten
// Position Steuerjahr und Beginn der Verteilung, kam sonst erst die eine 409 und nach ihrer Bestätigung die andere, jede
// mit demselben Rat. Jetzt eine 409 mit allen Sätzen und dem Rat einmal (`joinQuestions`); `question` ist das erste
// Kennzeichen, das noch fehlt (Zahlungsdatum, Jahr der Zahlung, Verteilung). Bestätigt wird jedes Kennzeichen für sich
// (`confirmPaidOn`, `confirmTaxYear`, `confirmSpread`); das Formular schickt nach einer Rückfrage alle mit, wie heute
// `confirmPaidOn` und `confirmTaxYear` (Kosten.tsx), so bestätigt ein Dialog alles, was er gezeigt hat.
type Asked = { paidOn: readonly string[]; taxYear: readonly string[]; spread: readonly string[] }
function askOnce(asked: Asked): void {
  const text = joinQuestions(asked.paidOn, asked.taxYear, asked.spread).join(' ')
  if (asked.paidOn.length > 0) throw new PaidOnQuestion(text)
  if (asked.taxYear.length > 0) throw new TaxYearQuestion(text)
  if (asked.spread.length > 0) throw new SpreadQuestion(text)
}

// Die Verteilung nach § 82b EStDV (#262, E-1, E-9). **Abgelehnt** (400) wird eine Wahl an einer Position, an der nicht
// verteilt werden kann (`allowsSpread`), sei es, dass die Wahl neu oder geändert ist, sei es, dass Kostenart, Betrag
// oder Betriebsstrom einer verteilten Position sich so ändern. Eine so gespeicherte Wahl (Ablage von Hand,
// wiederhergestellt) bleibt bei anderen Änderungen stehen: krumm, nicht kaputt; die Steuer verteilt dort nicht und
// sagt es (Hinweis `spreadIgnored`, #262 PR 3). **Gefragt** (409) wird an einer gespeicherten Position, wenn sich die
// Wahl oder an einer verteilten das Jahr der Zahlung ändert; nicht beim Anlegen, Aufteilen (`saveCostItemSplit` fragt
// selbst) und beim Wechsel des Zeitraums, der die Wahl nur weiterträgt.
// Liefert die Sätze der Rückfrage; gestellt wird sie mit den übrigen (`askOnce`), erst nach jeder Ablehnung hier.
async function requireSpread(db: Executor, before: CostItem | null, after: CostItem, body: unknown, options: CostItemGuardOptions): Promise<string[]> {
  // Der Wechsel des Zeitraums trägt die Wahl nur weiter (`spreadYears: 'same'`), auch an neu entstehende Teile; eine
  // krumme hält ihn nicht auf.
  if (after.spreadYears !== undefined && !allowsSpread(after) && !options.periodChange) {
    const unchanged = before !== null && before.spreadYears === after.spreadYears && !allowsSpread(before)
    if (!unchanged) throw new PeriodError(spreadRefusal(after))
  }
  if (before === null || options.splitPart || options.periodChange) return []
  // Eine Wahl je Rechnung (E-11): Die übrigen Teile bekommen sie mit (`syncSourceSpread`). Kann an einem nicht verteilt
  // werden, wird vor der Rückfrage abgelehnt (Durchsicht S2), nicht erst nach ihrer Bestätigung.
  if (after.spreadYears !== undefined && after.spreadYears !== before.spreadYears) await requireSiblingsSpread(db, after)
  // Eine Rechnung, ein Jahr des Beginns (Integrationsdurchsicht 0.14, S1): geprüft, wenn die Wahl oder das Jahr der
  // Zahlung dieses Teils sich ändert.
  if (after.spreadYears !== undefined && (after.spreadYears !== before.spreadYears || (before.paidOn ?? null) !== (after.paidOn ?? null) || (before.taxYear ?? null) !== (after.taxYear ?? null))) {
    await requireSourceOneYear(db, after)
  }
  if (raw(body, 'confirmSpread') === true) return []
  return spreadQuestions(before, after, await otherPartLabels(db, before), await spreadRestYearOf(db, after.propertyId))
}

// Das Ende am Objekt (§ 82b Abs. 2 EStDV), eingetragen oder aus dem Verkauf (#1521): Die Rückfrage an der Position rechnet damit (Durchsicht S3).
async function spreadRestYearOf(db: Executor, propertyId: string): Promise<SpreadEnds> {
  const [row] = await db.select({ spreadRestYear: properties.spreadRestYear, archivedOn: properties.archivedOn, archiveReason: properties.archiveReason }).from(properties).where(eq(properties.id, propertyId))
  return row ? spreadEndYears(row) : null
}

async function requireSourceOneYear(db: Executor, c: CostItem): Promise<void> {
  if (c.sourceId === undefined) return
  const siblings = await db.select({ period: costItems.period, paidOn: costItems.paidOn, taxYear: costItems.taxYear })
    .from(costItems).where(and(eq(costItems.sourceId, c.sourceId), ne(costItems.id, c.id)))
  const refusal = spreadPartsRefusal(c.description, [c, ...siblings])
  if (refusal !== null) throw new PeriodError(refusal)
}

async function requireSiblingsSpread(db: Executor, c: CostItem): Promise<void> {
  if (c.sourceId === undefined) return
  // Die Beschreibung eines Teils nennt seinen Anteil (`anteilig 01.07.–31.12.2025`), das genügt als Name.
  const siblings = await db.select({ description: costItems.description, category: costItems.category, amountCents: costItems.amountCents, operatingPower: costItems.operatingPower })
    .from(costItems).where(and(eq(costItems.sourceId, c.sourceId), ne(costItems.id, c.id))).orderBy(costItems.period)
  const blocked = siblings.find((p) => !allowsSpread(p))
  if (blocked === undefined) return
  const why = blocked.amountCents <= 0
    ? `Er hat den Betrag ${operatingPowerEuro(blocked.amountCents)}; verteilen lässt sich nur ein Betrag über 0 €`
    : blocked.operatingPower === 'deduction'
      ? 'Er ist ein Abzug beim Betriebsstrom'
      : `Seine Kostenart „${blocked.category}“ lässt sich nicht verteilen`
  throw new PeriodError(`Die Wahl gilt für die ganze Rechnung, aber am Teil „${blocked.description}“ lässt sich nicht verteilen. ${why}. Berichtigen Sie zuerst diesen Teil oder wählen Sie „nicht verteilen“; gespeichert wurde nichts.`)
}

function spreadRefusal(c: CostItem): string {
  const what = `„${c.description}“`
  if (c.category === RESERVE_CONTRIBUTION_CATEGORY) {
    return `${what}: Die Zuführung zur Erhaltungsrücklage zählt nicht zu den Werbungskosten und lässt sich nicht verteilen; abziehbar ist erst die Entnahme, wenn die Gemeinschaft das Geld ausgibt (BFH, Urteil vom 14.01.2025, IX R 19/24). Bitte wählen Sie „nicht verteilen“.`
  }
  if (c.category === 'Nicht umlagefähig' || c.category === RESERVE_WITHDRAWAL_CATEGORY) {
    return c.operatingPower === 'deduction'
      ? `${what} ist ein Abzug beim Betriebsstrom; verteilen lässt er sich nicht. Bitte wählen Sie „nicht verteilen“.`
      : `${what} ist eine Gutschrift oder ohne Betrag. Eine Gutschrift mindert die Werbungskosten im Jahr, in dem sie eingeht, und wird nicht verteilt. Bitte wählen Sie „nicht verteilen“.`
  }
  return `${what}: Verteilen nach § 82b EStDV lässt sich nur „Nicht umlagefähig“ oder „Entnahme Erhaltungsrücklage“, denn Erhaltungsaufwand zählt nicht zu den Betriebskosten (§ 1 Abs. 2 Nr. 2 BetrKV). Bitte wählen Sie „nicht verteilen“ oder die passende Kostenart.`
}

// Die Zeiträume der übrigen Teile derselben Rechnung (#455), für die Rückfrage: An sie schreibt `syncSourceSpread` die
// Wahl mit (E-11).
async function otherPartLabels(db: Executor, c: CostItem): Promise<string[]> {
  if (c.sourceId === undefined) return []
  const rows = await db.select({ period: costItems.period }).from(costItems).where(and(eq(costItems.sourceId, c.sourceId), ne(costItems.id, c.id))).orderBy(costItems.period)
  if (rows.length === 0) return []
  const rules = await rulesForProperty(db, c.propertyId)
  return rows.map((r) => {
    const p = periodOfKey(rules, r.period)
    return p === null ? r.period : periodLabel(p)
  })
}

// Eine Wahl je Rechnung (#262, E-11, Entscheidung U-2): Ändert sich die Wahl an einem Teil einer Quelle, schreibt der
// Server sie an alle Teile derselben Quelle, in derselben Transaktion und damit in einer Gruppe des Verlaufs. Ob jeder
// Teil sie tragen kann, hat der Wächter schon geprüft (`requireSiblingsSpread`, vor der Rückfrage).
export async function syncSourceSpread(tx: Executor, before: CostItem, after: CostItem): Promise<void> {
  if (after.sourceId === undefined || before.spreadYears === after.spreadYears) return
  await tx.update(costItems).set({ spreadYears: after.spreadYears ?? null }).where(and(eq(costItems.sourceId, after.sourceId), ne(costItems.id, after.id)))
}

// Vorwegabzug für Gewerbe (#1015, Integrationsdurchsicht vor 0.26.0): Er beschreibt die ganze Rechnung (`whole` in
// SPLIT_FIELDS). Wird er an einem Teil gesetzt, geändert oder entfernt, schreibt der Server ihn an alle Teile derselben
// Quelle, in derselben Transaktion und damit in einer Gruppe des Verlaufs. Vorher stand er nur am bearbeiteten Teil:
// „fest 300 €“ am Teil 2025 zog dort den Tagesanteil ab, der Teil 2026 blieb ohne, und der Laden trug 349,59 € statt 300,00 €.
// Durchsicht des Zweigs (M1, S1, S2):
// - Übertragen wird nur, wenn der Rumpf `commercialShare` ausdrücklich nennt und der Wert sich gegenüber dem gespeicherten
//   ändert. Fällt die Angabe still weg, weil sich am Teil Schlüssel oder Kostenart geändert haben, gilt das nur für ihn.
//   Ebenso ein `null` an einem Teil, der keinen Vorwegabzug tragen kann (das Formular zeigt das Feld dort nicht).
// - Jeder übrige Teil wird mit seinem eigenen Schlüssel und seiner Kostenart geprüft; kann er keinen Vorwegabzug tragen,
//   wird er übersprungen und bleibt ohne.
// - Liegt ein Teil, an dem sich etwas änderte, in einer abgeschlossenen Abrechnung, lehnt der Server ab (409), statt still
//   in den eingefrorenen Zeitraum durchzugreifen.
// - Die Grenze eines festen Betrags ist die ganze Rechnung, die Summe der vorhandenen Teile der Quelle (`cost_sources`
//   hält keinen ursprünglichen Betrag); geprüft nur bei geänderter Angabe, wie im Formular.
export async function syncSourceCommercialShare(tx: Executor, before: CostItem, after: CostItem, body: unknown): Promise<void> {
  if (after.sourceId === undefined || !has(body, 'commercialShare')) return
  const share = after.commercialShare
  const siblings = await tx.select({
    id: costItems.id, amountCents: costItems.amountCents, description: costItems.description, category: costItems.category, key: costItems.key,
    operatingPower: costItems.operatingPower, period: costItems.period, propertyId: costItems.propertyId, heatingPlantId: costItems.heatingPlantId,
  }).from(costItems).where(and(eq(costItems.sourceId, after.sourceId), ne(costItems.id, after.id))).orderBy(costItems.period)
  const stored = await storedCommercialShares(tx, siblings.map((x) => x.id))
  // Dritte Durchsicht, S1: Welche Teile sich ändern, entscheidet eine Regel für Server und Formular (shared/commercialShare.ts).
  const ownCarries = allowsCommercialShare({ ...after, operatingPower: after.operatingPower ?? null })
  const parts = [
    { own: true, carries: ownCarries, share: before.commercialShare ?? null, row: null },
    ...siblings.map((row) => ({
      own: false, carries: allowsCommercialShare({ category: row.category, key: row.key, operatingPower: row.operatingPower ?? null }),
      share: stored.get(row.id) ?? null, row,
    })),
  ]
  const changing = commercialChangingParts({ share: before.commercialShare ?? null, carries: ownCarries }, parts, share ?? null)
  if (changing.length === 0) return
  if (share !== undefined) {
    const wholeCents = siblings.reduce((sum, x) => sum + x.amountCents, after.amountCents)
    const problem = commercialShareProblem({ ...after, wholeCents }, share)
    if (problem !== null) throw new ContractError(problem)
  }
  const rules = await rulesForProperty(tx, after.propertyId)
  // Zweite Durchsicht, S1: Auch der bearbeitete Teil selbst. Liegt er in einer abgeschlossenen Abrechnung, wanderte der neue
  // Wert sonst in die offenen Teile, und der eigene eingefrorene Zeitraum wiche ab.
  for (const part of changing) {
    const label = commercialPartLabel(rules, part.row?.period ?? after.period)
    const closed = part.row === null ? await itemPeriodClosed(tx, after) : await itemPeriodClosed(tx, { ...part.row, heatingPlantId: part.row.heatingPlantId ?? undefined })
    if (closed) throw new PeriodConflict(commercialClosedPartText(label))
  }
  for (const part of changing) {
    const sibling = part.row
    if (sibling === null) continue
    const next = share !== undefined && part.carries ? share : undefined
    if (next !== undefined) {
      const problem = commercialShareProblem({ ...sibling, operatingPower: sibling.operatingPower ?? null, sourceId: after.sourceId }, next)
      if (problem !== null) throw new ContractError(`Der Vorwegabzug gilt für die ganze Rechnung, auch für ihren Teil in der Abrechnung ${commercialPartLabel(rules, sibling.period)}. ${problem}`)
    }
    await tx.delete(costItemCommercialShare).where(eq(costItemCommercialShare.costItemId, sibling.id))
    if (next !== undefined) {
      await tx.insert(costItemCommercialShare).values(next.mode === 'amount'
        ? { costItemId: sibling.id, mode: 'amount', amountCents: next.amountCents, basisPoints: null }
        : { costItemId: sibling.id, mode: 'percent', amountCents: null, basisPoints: next.basisPoints })
    }
  }
}

// Für den Hinweis im Formular (Durchsicht S1, zweite Durchsicht S1): die Teile derselben Quelle in einer abgeschlossenen
// Abrechnung, der bearbeitete eingeschlossen, mit Vorwegabzug und ob sie einen tragen können. Welche davon eine Änderung
// sperren, entscheidet `commercialChangingParts` (shared/commercialShare.ts) für beide. `null`: Die
// Position gibt es nicht. Ohne Quelle eine leere Liste, eine einzelne Position bleibt, wie sie war.
export async function closedCommercialParts(db: Executor, id: string): Promise<CommercialClosedPart[] | null> {
  const [item] = await db.select({ sourceId: costItems.sourceId, propertyId: costItems.propertyId }).from(costItems).where(eq(costItems.id, id))
  if (item === undefined) return null
  if (item.sourceId === null) return []
  const parts = await db.select({
    id: costItems.id, category: costItems.category, key: costItems.key, operatingPower: costItems.operatingPower,
    period: costItems.period, propertyId: costItems.propertyId, heatingPlantId: costItems.heatingPlantId,
  }).from(costItems).where(eq(costItems.sourceId, item.sourceId)).orderBy(costItems.period, costItems.id)
  const stored = await storedCommercialShares(db, parts.map((x) => x.id))
  const rules = await rulesForProperty(db, item.propertyId)
  const closed: CommercialClosedPart[] = []
  for (const part of parts) {
    if (!await itemPeriodClosed(db, { ...part, heatingPlantId: part.heatingPlantId ?? undefined })) continue
    closed.push({
      id: part.id, label: commercialPartLabel(rules, part.period), own: part.id === id,
      carries: allowsCommercialShare({ category: part.category, key: part.key, operatingPower: part.operatingPower ?? null }),
      share: stored.get(part.id) ?? null,
    })
  }
  return closed
}

async function storedCommercialShares(db: Executor, ids: readonly string[]): Promise<Map<string, CommercialShare>> {
  if (ids.length === 0) return new Map()
  const rows = await db.select().from(costItemCommercialShare).where(inArray(costItemCommercialShare.costItemId, [...ids]))
  return new Map(rows.map((r) => [r.costItemId, r.mode === 'amount' ? { mode: 'amount' as const, amountCents: r.amountCents ?? 0 } : { mode: 'percent' as const, basisPoints: r.basisPoints ?? 0 }]))
}

function commercialPartLabel(rules: PeriodRules, period: PeriodKey): string {
  const p = periodOfKey(rules, period)
  return p === null ? period : periodLabel(p)
}

// Die Jahre des Zeitraums, in dem eine Position steht, bei einer Heizposition unter eigener Heizperiode deren Jahre.
async function yearSpanOf(db: Executor, c: CostItem): Promise<YearSpan> {
  const p = periodOfKey(await itemRules(db, c), c.period)
  const startYear = p === null ? startYearOf(c.period) : Number(p.from.slice(0, 4))
  return { startYear, endYear: p === null ? startYear : Number(p.to.slice(0, 4)) }
}

// Das Jahr der Zahlung (Entwurf 3.10, #478 E2): Pflicht nur, wenn der Zeitraum über zwei Kalenderjahre reicht (oder
// ein Zahlungsdatum beantwortet es). Angegeben ist es in beiden Arten von Zeiträumen erlaubt, auch ein anderes als das
// Kalenderjahr eines Kalenderzeitraums (eine Rechnung für 2025, bezahlt 2026); vorher lehnte Mietfuchs das ab, und ein
// Wechsel des Zeitraums verlor deshalb das Jahr. Außerhalb der üblichen Spanne (`paidOnSpan`, dieselbe wie beim Datum)
// fragt es nach (`TaxYearQuestion`), nicht beim Aufteilen und nicht beim Wechsel des Zeitraums (`splitPart`,
// `periodChange`): Dort ändert sich das Jahr nicht, oder es wurde für die ganze Rechnung schon gefragt.
function requireTaxYear(period: BillingPeriod, before: CostItem | null, after: CostItem, what: string, body: unknown, options: CostItemGuardOptions): string[] {
  // Ein Abzug beim Betriebsstrom steht im Jahr seiner Stromrechnung (#267, outflow.ts); `mergeCostItem` leert sein Jahr.
  if (after.operatingPower === 'deduction') return []
  // Ein Zahlungsdatum (#255 PR 3) beantwortet die Frage ebenso: Es geht dem Jahr vor (outflow.ts).
  if (after.taxYear === undefined) {
    if (!spansTwoYears(period) || after.paidOn !== undefined) return []
    throw new PeriodError(`Der Abrechnungszeitraum ${periodLabel(period)} reicht über zwei Kalenderjahre. Bitte geben Sie bei ${what} das Jahr der Zahlung oder das Zahlungsdatum an (für die Steuer, § 11 Abs. 2 EStG).`)
  }
  if (options.splitPart || options.periodChange || raw(body, 'confirmTaxYear') === true) return []
  return taxYearQuestions(before, after, { startYear: Number(period.from.slice(0, 4)), endYear: Number(period.to.slice(0, 4)) })
}

async function propertyName(db: Executor, propertyId: string): Promise<string> {
  const rows = await db.select({ name: properties.name }).from(properties).where(eq(properties.id, propertyId))
  const name = rows[0]?.name
  return name ? `„${name}“` : 'ohne Namen'
}

// Wirft, wenn eine der Wohnungen zu einem anderen Objekt gehört. `what` beschreibt den
// Datensatz, der verweist, für die Meldung.
export async function sameProperty(db: Executor, propertyId: string, unitIds: string[], what: string): Promise<void> {
  if (unitIds.length === 0) return
  const fremd = await db
    .select({ name: units.name, propertyId: units.propertyId })
    .from(units)
    .where(and(inArray(units.id, unitIds), ne(units.propertyId, propertyId)))
  const erste = fremd[0]
  if (!erste) return
  throw new CrossPropertyError(
    `${what} gehört zu Objekt ${await propertyName(db, propertyId)}, die Wohnung „${erste.name}“ aber zu ` +
      `${await propertyName(db, erste.propertyId)}. Ein Verweis über die Grenze eines Objekts ginge in keiner ` +
      `Abrechnung auf. Bitte wählen Sie eine Wohnung desselben Objekts.`,
  )
}

const noGuard = async (): Promise<void> => {}

// Die erste abgeschlossene Heizperiode, in der eine Ablesung des Heizkostenverteilers mit dieser Erfassung
// zählt (Heizung PR 12), als Bezeichnung; sonst `null`.
async function closedHcaPeriodOf(db: Executor, m: Meter): Promise<string | null> {
  if (!m.unitId) return null
  const unit = (await db.select({ id: units.id, propertyId: units.propertyId }).from(units).where(eq(units.id, m.unitId)))[0]
  if (!unit) return null
  const plants = (await readableHeatingPlants(db)).filter((p) => p.propertyId === unit.propertyId && servesUnit(p, unit))
  const own = (await db.select({ meterId: readings.meterId, date: readings.date }).from(readings).where(eq(readings.meterId, m.id))).flatMap((r) => { const date = readDay(r.date); return date === null ? [] : [{ ...r, date }] })
  const dates = own.map((r) => r.date).sort()
  const first = dates[0]
  const last = dates[dates.length - 1]
  if (first === undefined || last === undefined) return null
  // Jede Heizperiode, die die Ablesungen überdecken (Durchsicht von #241, M1), nicht nur die, in die ein
  // Ablesedatum fällt: Mit Ablesungen am 31.12.2024 und 04.01.2026 zählt das Gerät in 2025.
  for (const plant of plants) {
    for (let day = first; day <= last;) {
      const at = await heatingPeriodAt(db, plant.id, day)
      if (!at) break
      const key = String(at.period.key)
      if (at.closed && coversPeriod(m.id, own, at.period) && selfActive(plant, key) && captureOf(plant, key) === 'hca') return periodLabel(at.period)
      day = dayAfterIso(at.period.to)
    }
  }
  return null
}

// Ein Zähler mit Ständen bekommt oder verliert zwei Tarife (#1023). Meist wurde das Gerät getauscht, dann gehört ein
// Zählerwechsel dazu: Sonst zählte der erste Stand des neuen Geräts gegen den letzten des alten. Dass die bisherigen
// Stände schon die Summe aus HT und NT sind (`readingsAreSum`) oder nur HT (`lastLowValue`: der Stand NT am Tag des letzten,
// geschrieben in `afterReplace`), sagt nur der Vermieter.
async function guardTwoTariffs(db: Executor, before: Meter | null, after: Meter, body: unknown): Promise<void> {
  const low = raw(body, 'lastLowValue') ?? undefined
  if (low !== undefined && !(typeof low === 'number' && Number.isFinite(low) && low >= 0)) throw new HeatingError(400, 'Der Stand NT ist keine Zahl ab 0.')
  const readingsAreSum = raw(body, 'readingsAreSum') === true
  if (low !== undefined && readingsAreSum) throw new HeatingError(400, 'Die bisherigen Stände sind entweder die Summe aus HT und NT oder nur HT. Bitte geben Sie nur eines davon an.')
  if (before === null || (before.twoTariffs === true) === (after.twoTariffs === true)) return
  const own = await db.select({ lowValue: readings.lowValue, oldEndLowValue: readings.oldEndLowValue }).from(readings).where(eq(readings.meterId, before.id))
  if (after.twoTariffs === true && own.length > 0 && !readingsAreSum && low === undefined) throw new HeatingError(409, SWITCH_NEEDS_REPLACEMENT)
  if (after.twoTariffs !== true && own.some((r) => r.lowValue !== null || r.oldEndLowValue !== null)) throw new HeatingError(409, BACK_TO_ONE_TARIFF)
}

async function guardMeter(db: Executor, before: Meter | null, after: Meter, body?: unknown): Promise<void> {
  await guardTwoTariffs(db, before, after, body)
  requireDay(before === null ? undefined : before.installedOn ?? null, after.installedOn, DAY_LABELS.installedOn, false)
  await sameProperty(db, after.propertyId, after.unitId ? [after.unitId] : [], 'Der Zähler')
  await guardRoomMeter(db, after)
  // Ein Zähler für einen Teil des Hauses (#98) hat keine Wohnung und gehört nicht zur Heizanlage.
  if (after.scope === 'common' && (after.unitId || after.heatingPlantId)) {
    throw new MeterRestError('Ein Zähler für einen Teil des Hauses gehört zu keiner Wohnung und nicht zur Heizanlage. Wählen Sie „Haus (Hauptzähler)“ bei der Zuordnung oder lassen Sie die Kennzeichnung weg.')
  }
  // M2 der Abschlussdurchsicht: nur die Sparten mit verteiltem Rest (db/meterRest.ts). Geprüft wird nur eine neu gesetzte
  // Kennzeichnung oder eine geänderte Sparte (krumm, nicht kaputt: ein so gespeicherter Zähler bleibt speicherbar).
  if (after.scope === 'common' && !['kaltwasser', 'strom', 'sonstig'].includes(after.type) && (before?.scope !== 'common' || before.type !== after.type)) {
    throw new MeterRestError('Einen Zähler für einen Teil des Hauses gibt es für Wasser, Strom und „Sonstiges“. Wärme und Warmwasser verteilt die Heizkostenabrechnung; lassen Sie die Kennzeichnung bei diesem Zähler weg.')
  }
  // Ein Zähler, den eine Position als Bezugs-, Zwischen- oder Zähler dahinter nennt, behält Objekt, Sparte, Anlage und
  // Rolle; sonst stünde die Angabe der Position nach dem Speichern gegen die Regeln von `guardMeterRest`.
  if (before && (before.propertyId !== after.propertyId || before.type !== after.type || (before.heatingPlantId ?? null) !== (after.heatingPlantId ?? null)
    || (before.scope === 'common') !== (after.scope === 'common') || (!before.unitId) !== (!after.unitId))) {
    const text = meterRestUsedText(`Der Zähler „${before.name}“`, await meterRestUsers(db, [before.id]))
    if (text !== null) throw new HeatingError(409, `${text} Objekt, Sparte, Wohnung und die Kennzeichnung als Zähler für einen Teil des Hauses ändern sich dann nicht.`)
  }
  if (after.type === 'hkv' && !after.unitId) {
    throw new HeatingError(400, 'Ein Heizkostenverteiler sitzt an einem Heizkörper einer Wohnung. Bitte wählen Sie bei der Zuordnung die Wohnung.')
  }
  // Eichjahr (Heizung PR 21); sonst lehnten die Prüfbedingungen ohne Satz ab.
  const until = after.calibratedUntil ?? null
  if (until !== null && (!Number.isInteger(until) || until < 1000 || until > 9999)) {
    throw new HeatingError(400, 'Das Eichjahr ist keine Jahreszahl. Bitte tragen Sie das Jahr vierstellig ein, so wie es der Messdienst oder der Eichschein nennt, oder lassen Sie das Feld leer.')
  }
  if (until !== null && after.type === 'hkv') {
    throw new HeatingError(400, 'Heizkostenverteiler sind keine eichpflichtigen Messgeräte; ein Eichjahr gibt es für sie nicht. Bitte lassen Sie das Feld leer.')
  }
  // Skala und Faktor nur am Heizkostenverteiler (Heizung PR 12); sonst lehnte die Prüfbedingung ohne Satz ab.
  if (after.type !== 'hkv' && ((after.hcaScale ?? null) !== null || (after.ratingFactor ?? null) !== null)) {
    throw new HeatingError(400, 'Skala und Bewertungsfaktor gibt es nur bei einem Heizkostenverteiler. Lassen Sie beide Felder leer oder wählen Sie die Sparte „Heizkostenverteiler“.')
  }
  // #723: Ein Heizkostenverteiler braucht seine Skala, sonst verteilt die eigene Heizkostenabrechnung nichts
  // (`heating.hca-factor-missing`). Geprüft wird nur ein neues Gerät, ein Wechsel der Sparte und eine Skala, die geleert
  // würde (wie die Einheit, `acceptMeterUnit`): Ein Gerät, das schon ohne Skala gespeichert ist, bleibt speicherbar, und
  // Wiederherstellen und Umstieg laufen nicht hier durch. Dieselbe Regel im Formular (`scaleRequired` in meterForm.ts).
  if (after.type === 'hkv' && (after.hcaScale ?? null) === null && (!before || before.type !== 'hkv' || (before.hcaScale ?? null) !== null)) {
    throw new HeatingError(400, 'Bitte wählen Sie die Skala des Heizkostenverteilers: Einheitsskala oder Produktskala. Ohne Skala verteilt die eigene Heizkostenabrechnung die Heizkosten nicht. Sie steht in der Montage- oder Bedienungsanleitung des Herstellers, im Ableseprotokoll oder in der Geräteliste eines Messdienstes.')
  }
  if (after.ratingFactor !== undefined && after.ratingFactor !== null && !(after.ratingFactor > 0)) {
    throw new HeatingError(400, 'Der Bewertungsfaktor ist eine Zahl über 0, etwa 0,8 oder 1,25. Er steht in der Geräteliste des Messdienstes oder in den Unterlagen des Herstellers.')
  }
  // Skala oder Faktor eines Geräts, dessen Ablesungen in einer abgeschlossenen Heizperiode mit
  // Heizkostenverteilern zählen (Review Focus 1): Mit anderem Faktor rechnete sie anders, als sie zugestellt
  // wurde, und jede offene Heizperiode danach still mit. Ein Gerät mit anderem Faktor ist ein neuer Zähler.
  if (before && before.type === 'hkv' && ((before.hcaScale ?? null) !== (after.hcaScale ?? null) || (before.ratingFactor ?? null) !== (after.ratingFactor ?? null))) {
    const closed = await closedHcaPeriodOf(db, before)
    if (closed !== null) {
      throw new HeatingError(409,
        `Die Ablesungen von „${before.name}“ zählen in der abgeschlossenen Heizperiode ${closed}; mit anderer Skala oder anderem Faktor rechnete sie anders, als sie zugestellt wurde. ` +
          'Hat das Gerät einen anderen Faktor bekommen, etwa nach einem Tausch, legen Sie es als neuen Zähler an. War der Faktor falsch eingetragen, öffnen Sie die Abrechnung wieder und berichtigen ihn dann.')
    }
  }
  const plantId = after.heatingPlantId
  if (!plantId) return
  // Ein Zähler der Anlage hängt an keiner Wohnung; sonst lehnte die Prüfbedingung ab, ohne Satz.
  if (after.unitId) {
    throw new HeatingError(400,
      'Ein Zähler an einer Wohnung gehört nicht zur Heizanlage selbst. Zur Anlage gehören nur Zähler ohne Wohnung, etwa der Gaszähler oder ein Wärmezähler am Warmwasserspeicher. ' +
        'Wählen Sie „Haus (Hauptzähler)“ oder nehmen Sie den Zähler aus der Anlage.')
  }
  const plant = await plantOf(db, plantId)
  if (!plant) throw new HeatingError(400, PLANT_GONE)
  if (plant.propertyId !== after.propertyId) {
    throw new CrossPropertyError(
      `Der Zähler gehört zu Objekt ${await propertyName(db, after.propertyId)}, die Heizanlage aber zu ` +
        `${await propertyName(db, plant.propertyId)}. Ein Zähler gehört zur Heizanlage seines eigenen Objekts.`,
    )
  }
  if (!after.heatingRole) {
    throw new HeatingError(400, 'Was misst der Zähler an der Heizanlage? Bitte wählen Sie Versorgungszähler, Wärmezähler Warmwasser oder Gesamtwärmezähler.')
  }
  if (after.heatingRole !== 'supply' && after.type !== 'waerme') {
    throw new HeatingError(400, 'Ein Wärmezähler an der Heizanlage hat die Sparte „Wärme“.')
  }
}

// Was an einem Teil mit Quelle (#455) nicht geändert wird, denn die Teile teilen Kostenart und Verteilung der Rechnung:
// keine andere Kostenart, nicht Einzelbeträge (die teilt Mietfuchs nicht nach Tagen, `splitBlocker`), kein Betriebsstrom.
// Entschieden wird allein nach `sourceId`, nicht nach `isSplitPart`: Eine Quelle kann Teile haben, die in einem einzigen
// Zeitraum liegen. `splitPart` und `periodChange` kommen nur aus der Ableitung der Teile und lassen die Prüfung aus.
function requireSourcePartStays(before: CostItem | null, after: CostItem, options: CostItemGuardOptions): void {
  if (!before?.sourceId || options.splitPart || options.periodChange) return
  const what = `„${after.description}“ ist ein Teil einer aufgeteilten Rechnung. `
  if (after.category !== before.category) {
    throw new PeriodError(`${what}Die Kostenart ändern Sie nicht an einem einzelnen Teil, sonst passten die Teile nicht mehr zusammen. Löschen Sie alle Teile und erfassen Sie die Rechnung neu mit „Aufteilen und speichern“, oder, ohne Aufteilen, je Abrechnungszeitraum eine Position.`)
  }
  // Durchsicht von PR 2, M3: Auch ein Teil, dessen übrige Teile schon gelöscht sind, bleibt ein Teil mit Quelle; jeder
  // Satz nennt deshalb den Ausweg, der wirklich geht: alle Teile löschen und die Rechnung neu erfassen.
  if (after.key === 'amounts' && before.key !== 'amounts') {
    // `splitBlocker` antwortet bei Einzelbeträgen immer; er nennt auch den Weg, die Rechnung je Zeitraum neu zu erfassen.
    throw new PeriodError(`${what}Um nach Einzelbeträgen zu verteilen, löschen Sie zuerst alle Teile. ${splitBlocker(after)}`)
  }
  if (after.operatingPower !== before.operatingPower) {
    throw new PeriodError(`${what}Als Betriebsstrom (Abzug oder Stromrechnung) lässt sich ein einzelner Teil nicht verbuchen. Löschen Sie dafür alle Teile und erfassen Sie die Rechnung neu, je Abrechnungszeitraum eine Position mit dem Leistungszeitraum in diesem Zeitraum.`)
  }
}

async function guardCostItem(db: Executor, before: CostItem | null, after: CostItem, body: unknown, options: CostItemGuardOptions = {}): Promise<void> {
  // Die Teile einer aufgeteilten Rechnung (#455) gehören zusammen und damit zu einem Objekt.
  if (before?.sourceId && after.propertyId !== before.propertyId) {
    throw new CrossPropertyError(`„${after.description}“ ist Teil einer aufgeteilten Rechnung; die Teile gehören zusammen und können nicht in ein anderes Objekt wechseln. Erfassen Sie die Rechnung im anderen Objekt neu.`)
  }
  // #801, PR 5: Eine mit einer Arbeit verknüpfte Position gehört zum Objekt der Arbeit.
  if (before && after.propertyId !== before.propertyId) {
    const linked = await worksOfCostItemText(db, before.id)
    if (linked !== '') throw new CrossPropertyError(`„${after.description}“ ist mit ${linked} verknüpft und kann deshalb nicht in ein anderes Objekt wechseln. Nehmen Sie die Position dort erst aus der Arbeit heraus.`)
  }
  requireSourcePartStays(before, after, options)
  requireInputVat(after)
  // Der Zeitraum (#208) muss zum Objekt gehören, bei einer Heizposition mit eigener Heizperiode zur
  // Anlage (Heizung PR 5). `year` ohne `period` schickt nur ein alter Tab.
  const heating = after.heatingPlantId ? await heatingRulesOf(db, after.heatingPlantId) : null
  if (heating?.own) requireHeatingPeriod(heating.rules, after)
  else await requirePeriods(db, after.propertyId, [after.period], has(body, 'year') && !has(body, 'period'), 'Die Kostenposition')
  const taxYear = await requireServiceAndTax(db, before, after, body, options)
  const paidOn = await requirePaidOn(db, before, after, body, options)
  const spread = await requireSpread(db, before, after, body, options)
  askOnce({ paidOn, taxYear, spread })
  const vertragsWohnungen = await guardContract(db, after)
  // Die Wohnungen der Einzelbeträge über ihr Mietverhältnis (#94).
  const mietverhaeltnisse = Object.keys(after.tenancyAmounts ?? {})
  const ihreWohnungen = mietverhaeltnisse.length === 0
    ? []
    : (await db.select({ unitId: tenancies.unitId }).from(tenancies).where(inArray(tenancies.id, mietverhaeltnisse))).map((r) => r.unitId)
  const ziele = [
    ...(after.directUnitId ? [after.directUnitId] : []),
    ...Object.keys(after.customShares ?? {}),
    ...(after.participantUnitIds ?? []),
    ...ihreWohnungen,
    ...Object.keys(after.selfAmounts ?? {}),
    ...vertragsWohnungen,
  ]
  await sameProperty(db, after.propertyId, ziele, 'Die Kostenposition')
  await guardCostItemHeating(db, before, after)
  await guardMeterRest(db, after)
  await guardDeviceKey(db, after)
  await guardSmallRepair(db, before, after)
  guardCommercialShare(after)
  guardAmountsVat(after)
  if (after.category === GEWERBE_ONLY_CATEGORY && !GEWERBE_ONLY_KEYS.includes(after.key)) throw new ContractError(`„${after.description || 'Kostenposition'}“: ${GEWERBE_ONLY_KEYS_TEXT}`)
  await guardRoomRecipients(db, after)
  await guardFuelLink(db, before, after)
  await guardOperatingPower(db, before, after, options)
}

// Für die Löschfrage des Mietverhältnisses (Durchsicht S5 zu #982): wie viele Reparaturen ihm als Kleinreparatur
// zugeordnet sind, davon bezahlt (deren Erstattung zählt in der Steuer und fehlt nach dem Löschen).
export async function tenancySmallRepairCounts(db: Executor, tenancyId: string): Promise<{ smallRepairs: number; smallRepairsPaid: number }> {
  const rows = await db.select({ costItemId: costItemSmallRepair.costItemId }).from(costItemSmallRepair).where(eq(costItemSmallRepair.tenancyId, tenancyId))
  // #1035: bezahlt heißt, eine Zahlung der Art „Forderung“ dieses Mietverhältnisses ist für die Reparatur bestimmt.
  const paid = new Set((await db.select({ d: payments.designatedClaim }).from(payments).where(and(eq(payments.kind, 'tenantClaim'), eq(payments.tenancyId, tenancyId)))).map((r) => r.d))
  return { smallRepairs: rows.length, smallRepairsPaid: rows.filter((r) => paid.has(smallRepairDesignation(r.costItemId))).length }
}

// Kleinreparatur des Mieters (#982): nur an einer Rechnung der Kostenart „Nicht umlagefähig“, die nicht in Teile
// aufgeteilt ist (die Grenze je Reparatur misst die ganze Rechnung), an einem Mietverhältnis desselben Objekts. Neu oder
// mit anderem Mieter oder Tag nur, wenn das Mietverhältnis eine Klausel hat und am Tag der Reparatur besteht; eine
// bestehende Zuordnung bleibt speicherbar, auch wenn die Klausel inzwischen fehlt (der Mieter trägt dann nichts).
async function guardSmallRepair(db: Executor, before: CostItem | null, after: CostItem): Promise<void> {
  // #1035: Hat der Mieter auf die Reparatur gezahlt (Zahlung der Art „Forderung“), bleiben Kostenart, Zuordnung und
  // Mietverhältnis, bis die Zahlung im Mietkonto einer anderen Forderung zugeordnet oder gelöscht ist (Gegenprüfung zu
  // #982; Durchsicht des Entwurfs S1: sonst zeigte die Zahlung des einen Mieters auf die Forderung eines anderen).
  const b0 = before?.smallRepair
  if (before !== null && b0 !== undefined && (after.category !== before.category || after.smallRepair === undefined || after.smallRepair.tenancyId !== b0.tenancyId)) {
    const paidText = await smallRepairPaymentOf(db, before.id, SMALL_REPAIR_PAID_CATEGORY)
    if (paidText !== null) throw new SmallRepairPaidError(paidText)
  }
  const a = after.smallRepair
  if (a === undefined) return
  const what = `„${after.description || 'Kostenposition'}“: `
  if (after.category !== SMALL_REPAIR_CATEGORY) throw new ContractError(`${what}Eine Kleinreparatur ordnen Sie nur einer Reparatur der Kostenart „${SMALL_REPAIR_CATEGORY}“ zu.`)
  if (after.sourceId !== undefined) throw new ContractError(`${what}Die Rechnung ist auf mehrere Abrechnungszeiträume aufgeteilt. Eine Kleinreparatur ordnen Sie nur einer ganzen Rechnung zu, denn die Grenze je Reparatur gilt für die ganze Rechnung.`)
  const t = (await readableTenancies(db)).find((x) => x.id === a.tenancyId)
  if (t === undefined) throw new ContractError(`${what}Das Mietverhältnis der Kleinreparatur gibt es nicht (mehr).`)
  await sameProperty(db, after.propertyId, [t.unitId], 'Die Kostenposition')
  const b = before?.smallRepair
  if (b !== undefined && b.tenancyId === a.tenancyId && b.repairedOn === a.repairedOn) return
  const [clause] = await db.select({ id: tenancySmallRepair.tenancyId }).from(tenancySmallRepair).where(eq(tenancySmallRepair.tenancyId, a.tenancyId))
  if (clause === undefined) throw new ContractError(`${what}Am Mietverhältnis ist keine Kleinreparaturklausel eingetragen. Tragen Sie sie zuerst in den Stammdaten ein (Mietverhältnis bearbeiten, „Kleinreparaturklausel“).`)
  if (a.repairedOn < t.start || (t.end !== null && a.repairedOn > t.end)) throw new ContractError(`${what}Der Tag der Reparatur liegt außerhalb des Mietverhältnisses.`)
}

// Schlüssel nach Anzahl der Geräte (#801, Entwurf 7.1): nur bei umlagefähigen Kostenarten außer „Heizung und
// Warmwasser“ (HeizkostenV), ohne Einzelbeträge und Gemeinschaftsabrechnung, mit einer Art, die an einer Wohnung steht
// (nie „Sonstiges“, `DEVICE_KEY_KINDS`). Die vereinbarten Mietverhältnisse gehören zum Objekt der Position.
// Vorwegabzug für Gewerbe (#1015): Schlüssel, Kostenart und Betrag nach `commercialShareProblem` (shared/commercialShare.ts),
// dieselbe Prüfung wie im Formular.
function guardCommercialShare(after: CostItem): void {
  if (after.commercialShare === undefined) return
  const problem = commercialShareProblem(after, after.commercialShare)
  if (problem !== null) throw new ContractError(problem)
}

// Umsatzsteuer je Einzelbetrag (#316, S1-6d, Spezifikation 6.5): nur beim Schlüssel „Einzelbeträge“, nur für ein
// Mietverhältnis mit Einzelbetrag und zwischen 0 und diesem Betrag.
function guardAmountsVat(after: CostItem): void {
  const vat = Object.entries(after.tenancyAmountsVat ?? {})
  if (vat.length === 0) return
  const what = `„${after.description || 'Kostenposition'}“: `
  if (after.key !== 'amounts') throw new ContractError(`${what}Die Umsatzsteuer je Mieter gibt es nur bei Einzelbeträgen.`)
  for (const [tenancyId, cents] of vat) {
    const amount = after.tenancyAmounts?.[tenancyId]
    if (amount === undefined) throw new ContractError(`${what}Umsatzsteuer für einen Mieter ohne Einzelbetrag. Tragen Sie zuerst den Einzelbetrag ein.`)
    if (cents < 0 || cents > amount) throw new ContractError(`${what}Die Umsatzsteuer je Mieter liegt zwischen 0 und seinem Einzelbetrag.`)
  }
}

async function guardDeviceKey(db: Executor, after: CostItem): Promise<void> {
  if (after.key !== 'devices') return
  const what = `„${after.description || 'Kostenposition'}“: `
  if (after.category === HEATING_CATEGORY) throw new ContractError(`${what}Heizkosten verteilt die Heizkostenverordnung; nach Anzahl der Geräte lassen sie sich nicht umlegen.`)
  if (isNotAllocable(after.category) || isReserveCategory(after.category)) throw new ContractError(`${what}Nach Anzahl der Geräte lassen sich nur umlagefähige Kosten verteilen. Wählen Sie eine andere Kostenart oder einen anderen Schlüssel.`)
  // Praxisprüfung: Das Formular schickt beide als `null` (shared/costItem.ts, `CostItemBody`); `null` und leere
  // Einzelbeträge sind keine Angabe, nur Beträge oder eine Grundlage der Gemeinschaft passen nicht.
  if (Object.keys(after.tenancyAmounts ?? {}).length > 0 || (after.externalBasis ?? null) !== null) throw new ContractError(`${what}Einzelbeträge und Angaben einer Gemeinschaftsabrechnung passen nicht zum Schlüssel nach Anzahl der Geräte.`)
  if (!isDeviceKeyKind(after.deviceKind)) throw new ContractError(`${what}Wählen Sie, nach welcher Art von Geräten verteilt wird, etwa Rauchwarnmelder. „Sonstiges“ und Geräte am Haus gehen nicht.`)
  const agreed = after.keyAgreedTenancyIds ?? []
  if (agreed.length === 0) return
  const rows = await db.select({ id: tenancies.id, propertyId: units.propertyId }).from(tenancies).innerJoin(units, eq(units.id, tenancies.unitId)).where(inArray(tenancies.id, agreed))
  if (rows.length !== new Set(agreed).size || rows.some((r) => r.propertyId !== after.propertyId)) {
    throw new CrossPropertyError(`${what}Die Vereinbarung nennt ein Mietverhältnis, das es in diesem Objekt nicht gibt. Bitte laden Sie die Seite neu.`)
  }
}

// Die Umlagevereinbarung je Mietverhältnis (#258, Entwurf Entscheidung 1). Leere Listen sind keine Angabe. Liefert
// die Wohnungen der genannten Mietverhältnisse; ob sie zum Objekt der Position gehören, prüft `sameProperty`.
async function guardContract(db: Executor, after: CostItem): Promise<string[]> {
  const notAgreed = after.notAgreedTenancyIds ?? []
  const named = after.namedTenancyIds ?? []
  const ids = [...new Set([...notAgreed, ...named])]
  if (ids.length === 0) return []
  if (after.category === HEATING_CATEGORY) {
    throw new ContractError(
      `Bei der Kostenart „${HEATING_CATEGORY}“ gibt es keine Angabe je Mietverhältnis, ob der Mietvertrag die Kosten umlegt: ` +
        'Die Heizkostenverordnung schreibt die Verteilung nach Verbrauch vor, sie gilt auch ohne Vereinbarung im Mietvertrag.',
    )
  }
  if (isNotAllocable(after.category)) {
    throw new ContractError(
      `Bei der Kostenart „${after.category}“ gibt es keine Angabe je Mietverhältnis, ob der Mietvertrag die Kosten umlegt: ` +
        'Diese Kosten trägt ohnehin der Vermieter.',
    )
  }
  const rows = await db.select({ id: tenancies.id, unitId: tenancies.unitId, tenantName: tenancies.tenantName }).from(tenancies).where(inArray(tenancies.id, ids))
  if (rows.length < ids.length) {
    throw new ContractError('Ein Mietverhältnis bei der Umlagevereinbarung gibt es nicht (mehr). Bitte laden Sie die Seite neu; gespeichert wurde nichts.')
  }
  const both = rows.find((r) => notAgreed.includes(r.id) && named.includes(r.id))
  if (both) {
    throw new ContractError(
      `Das Mietverhältnis „${both.tenantName}“ steht zugleich bei „nicht vereinbart“ und bei „im Vertrag benannt“. Bitte wählen Sie eines von beiden.`,
    )
  }
  return [...new Set(rows.map((r) => r.unitId))]
}

// Betriebsstrom und Abzug (Heizung PR 15, #212). Ein Abzug gehört zu genau einer Betriebsstrom-Position
// desselben Objekts; ohne Verweis gehört er zu einer Anlage mit Messdienst. Die Datenbank prüft Kostenart
// und Vorzeichen (Bedingungen), hier steht, was an einer anderen Zeile hängt. Die Energie der Anlage
// prüft diese Funktion bewusst nicht (R2-W1): Auch bei einer Wärmepumpe ist der Strom von Umwälzpumpen
// und Regelung Betriebsstrom; abgelehnt wird dort nur die Schätzhilfe (db/operatingPower.ts).
async function guardOperatingPower(db: Executor, before: CostItem | null, after: CostItem, options: CostItemGuardOptions = {}): Promise<void> {
  // Durchsicht von #252, G-W2: Zeigt ein Abzug auf diese Position (als Betriebsstrom oder als
  // Stromrechnung), bleibt sie in ihrem Objekt; sonst minderte der Abzug den Allgemeinstrom des einen
  // Hauses für den Betriebsstrom des anderen. Den Abzug selbst prüfen die Verweise weiter unten.
  if (before && before.propertyId !== after.propertyId) {
    const abzuege = await db.select({ description: costItems.description }).from(costItems)
      .where(or(eq(costItems.operatingPowerItemId, after.id), eq(costItems.operatingPowerGeneralId, after.id)))
    if (abzuege.length > 0) {
      throw new CrossPropertyError(`Zu „${after.description}“ gehört der Abzug ${abzuege.map((a) => `„${a.description}“`).join(', ')} beim Allgemeinstrom; er zeigte dann auf eine Position in einem anderen Objekt. Löschen Sie zuerst den Abzug.`)
    }
  }
  if (after.operatingPower === 'included') {
    if (after.category !== HEATING_CATEGORY) {
      throw new HeatingError(400, `Betriebsstrom gibt es nur bei der Kostenart „${HEATING_CATEGORY}“.`)
    }
    // Durchsicht von #252, G-K4: Eine Gutschrift ist kein Strom, der im Allgemeinstrom steckt.
    if (!(after.amountCents > 0)) {
      throw new HeatingError(400, `„${after.description}“ ist als Betriebsstrom gekennzeichnet, der auch im Allgemeinstrom steckt, und braucht deshalb einen positiven Betrag.`)
    }
    if (after.heatingPart === 'fuel') {
      // R-W2 (Durchsicht von #252): Strom zur Wärmeerzeugung über den Hauszähler gibt es nur bei einer
      // Anlage, die mit Strom heizt.
      // Heizung PR 16: bei Contracting nach der Energie der Abrechnung; den Strom zur Wärmeerzeugung bezahlt dann der Lieferant.
      const [p] = after.heatingPlantId ? await db.select({ energy: heatingPlants.energy, contracting: heatingPlants.contracting }).from(heatingPlants).where(eq(heatingPlants.id, after.heatingPlantId)) : []
      if (!p || !POWER_GENERATED.includes(billingEnergy(p))) {
        throw new HeatingError(400, `„${after.description}“ ist Brennstoff/Energie einer Anlage, die nicht mit Strom heizt; „steckt auch im Allgemeinstrom“ gibt es beim Teil „Brennstoff/Energie“ nur für den Strom einer Wärmepumpe oder Stromheizung.`)
      }
    } else if (after.heatingPart !== undefined && after.heatingPart !== 'operating') {
      throw new HeatingError(400, `„${after.description}“ ist als Teil der Heizkosten nicht „Betrieb“; Betriebsstrom gibt es nur beim Teil „Betrieb“ oder ohne Teil.`)
    }
  }
  if (after.operatingPower === 'deduction') {
    if (after.category !== GENERAL_POWER_CATEGORY) {
      throw new HeatingError(400, `Ein Abzug des Betriebsstroms gehört zur Kostenart „${GENERAL_POWER_CATEGORY}“.`)
    }
    if (!(after.amountCents < 0)) {
      throw new HeatingError(400, `„${after.description}“ ist ein Abzug und braucht einen negativen Betrag.`)
    }
  }
  if (after.operatingPowerItemId !== undefined) {
    if (after.operatingPower !== 'deduction') {
      throw new HeatingError(400, 'Nur ein Abzug beim Allgemeinstrom zeigt auf eine Betriebsstrom-Position.')
    }
    const [target] = await db
      .select({ propertyId: costItems.propertyId, operatingPower: costItems.operatingPower, description: costItems.description })
      .from(costItems).where(eq(costItems.id, after.operatingPowerItemId))
    if (!target) throw new HeatingError(400, 'Die Betriebsstrom-Position, zu der dieser Abzug gehört, gibt es nicht (mehr).')
    if (target.propertyId !== after.propertyId) {
      throw new CrossPropertyError(`Der Abzug „${after.description}“ gehört zu einem anderen Objekt als der Betriebsstrom „${target.description}“.`)
    }
    if (target.operatingPower !== 'included') {
      throw new HeatingError(400, `„${target.description}“ ist nicht als Betriebsstrom gekennzeichnet, der auch im Allgemeinstrom steckt; ein Abzug kann nicht zu ihr gehören.`)
    }
  }
  if (before?.operatingPower === 'included' && after.operatingPower !== 'included') {
    const abzuege = await db.select({ description: costItems.description }).from(costItems).where(eq(costItems.operatingPowerItemId, after.id))
    if (abzuege.length > 0) {
      throw new HeatingError(400, `Zu „${after.description}“ gehört der Abzug ${abzuege.map((a) => `„${a.description}“`).join(', ')} beim Allgemeinstrom. Löschen Sie zuerst den Abzug, sonst stünde er ohne Betriebsstrom da.`)
    }
  }
  // P-W1: Die Grundlage der Schätzung gehört zu Betriebsstrom oder Abzug.
  if (after.operatingPowerBasis !== undefined && after.operatingPower === undefined) {
    throw new HeatingError(400, 'Eine Grundlage der Schätzung gibt es nur bei Betriebsstrom oder seinem Abzug beim Allgemeinstrom.')
  }
  await guardDeductionSource(db, after, options)
  await guardGeneralWithDeductions(db, before, after, options)
}

// Durchsicht von #252, G-K3: Ein Abzug zeigt auf die Stromrechnung, aus der er gerechnet wurde, im selben
// Objekt und Zeitraum. Ohne diesen Verweis bliebe ein Abzug nach dem Löschen oder Umstellen der Rechnung
// still stehen, und der Allgemeinstrom wäre netto negativ oder anders verteilt als die Rechnung.
async function guardDeductionSource(db: Executor, after: CostItem, options: CostItemGuardOptions = {}): Promise<void> {
  if (after.operatingPowerGeneralId !== undefined && after.operatingPower !== 'deduction') {
    throw new HeatingError(400, 'Nur ein Abzug des Betriebsstroms zeigt auf eine Stromrechnung.')
  }
  if (after.operatingPower !== 'deduction') return
  if (after.operatingPowerGeneralId === undefined) {
    throw new HeatingError(400, `Bitte wählen Sie zu „${after.description}“ die Stromrechnung des Allgemeinstroms, aus der der Abzug gerechnet wurde.`)
  }
  const [g] = await db
    .select({ propertyId: costItems.propertyId, period: costItems.period, category: costItems.category, amountCents: costItems.amountCents, operatingPower: costItems.operatingPower, description: costItems.description })
    .from(costItems).where(eq(costItems.id, after.operatingPowerGeneralId))
  if (!g) throw new HeatingError(400, 'Die Stromrechnung, aus der dieser Abzug gerechnet wurde, gibt es nicht (mehr).')
  if (g.propertyId !== after.propertyId) {
    throw new CrossPropertyError(`Der Abzug „${after.description}“ gehört zu einem anderen Objekt als die Stromrechnung „${g.description}“.`)
  }
  if (g.category !== GENERAL_POWER_CATEGORY || !(g.amountCents > 0) || g.operatingPower !== null) {
    throw new HeatingError(400, `„${g.description}“ ist keine Stromrechnung des Allgemeinstroms mit positivem Betrag; ein Abzug kann nicht aus ihr gerechnet sein.`)
  }
  if (g.period !== after.period && !options.periodChange) {
    throw new HeatingError(400, `Ein Abzug steht im selben Zeitraum wie seine Stromrechnung „${g.description}“.`)
  }
  // Nachprüfung von #252, G2-K1: dieselbe Summenregel wie in der Schätzhilfe. Beim Zeitraumwechsel gilt sie
  // für den Endstand (`settleOperatingPowerLinks`).
  if (!options.periodChange) {
    const others = await db.select({ amountCents: costItems.amountCents }).from(costItems)
      .where(and(eq(costItems.operatingPowerGeneralId, after.operatingPowerGeneralId), ne(costItems.id, after.id)))
    const deducted = -others.reduce((a, c) => a + c.amountCents, 0) - after.amountCents
    if (deducted > g.amountCents) {
      throw new HeatingError(400, `Aus der Stromrechnung „${g.description}“ (${operatingPowerEuro(g.amountCents)}) wären damit ${operatingPowerEuro(deducted)} abgezogen, mehr als die Rechnung. Prüfen Sie die Abzüge.`)
    }
  }
}

// Die Abzüge, die aus einer Stromrechnung gerechnet wurden (G-K3).
async function deductionsFrom(db: Executor, generalId: string): Promise<string[]> {
  return (await db.select({ description: costItems.description }).from(costItems).where(eq(costItems.operatingPowerGeneralId, generalId))).map((a) => `„${a.description}“`)
}

// Eine Stromrechnung mit Abzügen bleibt Stromrechnung: Kostenart, positiver Betrag, keine Kennzeichnung,
// derselbe Zeitraum (G-K3).
async function guardGeneralWithDeductions(db: Executor, before: CostItem | null, after: CostItem, options: CostItemGuardOptions = {}): Promise<void> {
  if (!before || before.category !== GENERAL_POWER_CATEGORY || before.operatingPower !== undefined) return
  const stillGeneral = after.category === GENERAL_POWER_CATEGORY && after.amountCents > 0 && after.operatingPower === undefined && (after.period === before.period || options.periodChange === true)
  if (stillGeneral) {
    // G2-K1: Die Rechnung wird nicht kleiner als die Abzüge aus ihr (beim Zeitraumwechsel: Endstand).
    if (options.periodChange || after.amountCents >= before.amountCents) return
    const abgezogen = -(await db.select({ amountCents: costItems.amountCents }).from(costItems).where(eq(costItems.operatingPowerGeneralId, after.id)))
      .reduce((a, c) => a + c.amountCents, 0)
    if (abgezogen > after.amountCents) {
      throw new HeatingError(400, `Aus „${before.description}“ sind ${operatingPowerEuro(abgezogen)} abgezogen; die Rechnung kann nicht kleiner sein. Ändern Sie zuerst die Abzüge.`)
    }
    return
  }
  const abzuege = await deductionsFrom(db, after.id)
  if (abzuege.length > 0) {
    throw new HeatingError(400, `Aus „${before.description}“ ist der Abzug ${abzuege.join(', ')} gerechnet. Kostenart, Zeitraum und positiver Betrag der Stromrechnung bleiben, solange er besteht; löschen oder ändern Sie zuerst den Abzug.`)
  }
}

// Eine Wohnung darf das Objekt wechseln, solange nichts Objektgebundenes an ihr hängt. Ihr
// Mietverhältnis nimmt sie mit, denn es erbt das Objekt über sie; ein Zähler, eine
// Direktzuordnung oder ein vereinbarter Anteil gehören dagegen zum alten Objekt.
// Welche Wohnungen eine Anlage mit getrennter Heizkostenabrechnung versorgt, entscheidet, welche
// Abrechnung eine Heizvorauszahlung anrechnet (`separateOwner` nur für versorgte Wohnungen, sonst P).
// Wechselte das still, stünde eine schon angerechnete Heizvorauszahlung in einer anderen Abrechnung
// als bisher, auch in einer abgeschlossenen (Durchsicht von #231, Critical 1). Deshalb abgelehnt, solange
// eine betroffene Wohnung ein Mietverhältnis mit Heizvorauszahlung hat und die Anlage Spannen nach
// Weg d führt. Eine Vorschau, die die Staffeln zusammenführt, verschöbe dieselben Monate ebenso; die
// Ablehnung mit Satz ist die ehrlichere Antwort.
export async function guardServedChange(db: Executor, plantId: string, unitIds: readonly string[]): Promise<void> {
  if (unitIds.length === 0) return
  const spans = await db.select({ from: heatingSeparateSpans.from }).from(heatingSeparateSpans).where(eq(heatingSeparateSpans.plantId, plantId))
  if (spans.length === 0) return
  const rows = await db
    .select({ name: tenancies.tenantName })
    .from(heatingPrepayments)
    .innerJoin(tenancies, eq(heatingPrepayments.tenancyId, tenancies.id))
    .where(and(inArray(tenancies.unitId, [...unitIds]), sql`${heatingPrepayments.monthlyCents} > 0`))
  const names = [...new Set(rows.map((r) => r.name))]
  if (names.length === 0) return
  throw new HeatingError(409,
    `Für ${andList(names.map((n) => `„${n}“`))} ist eine Heizvorauszahlung erfasst, und die Heizkosten werden getrennt abgerechnet. ` +
      'Ob die Heizanlage diese Wohnung versorgt, entscheidet, welche Abrechnung die Heizvorauszahlung anrechnet; nach der Änderung stünde sie in einer anderen als bisher, auch in einer schon abgeschlossenen. ' +
      'Das lässt Mietfuchs deshalb nicht zu, solange es diese Heizvorauszahlung gibt. Stimmt die Zuordnung nicht, tragen Sie bei diesen Mietverhältnissen die Heizvorauszahlung als übrige Vorauszahlung ein (Stammdaten → Mietverhältnis) und prüfen dabei die abgeschlossenen Abrechnungen. Gespeichert wurde nichts.')
}

type MovedTenancy = { id: string; tenantName: string; start: string; end: string | null }
// Was das Objekt wechselt: eine Wohnung mit allen ihren Mietverhältnissen (#180) oder ein einzelnes Mietverhältnis (#1290).
type PropertyMove = { from: string; to: string; unit: Unit | null; tenancies: readonly MovedTenancy[] }
const propertyNameOf = async (db: Executor, propertyId: string): Promise<string> =>
  (await db.select({ name: properties.name }).from(properties).where(eq(properties.id, propertyId)))[0]?.name ?? ''

// Abgeschlossene Abrechnungen beim Objektwechsel einer Wohnung (#180). Der eingefrorene Stand ändert sich nie; aber
// nennt eine abgeschlossene Abrechnung des bisherigen Objekts die Wohnung oder eines ihrer Mietverhältnisse, gehörte
// dieses zugestellte Schriftstück danach zu einer Wohnung eines anderen Hauses, und ein Wiederöffnen rechnete ohne
// sie. Im neuen Objekt stünde ein Mietverhältnis in einem Zeitraum, den das Haus ohne es abgeschlossen hat; seine
// Kosten dieser Zeit rechnete dann keine Abrechnung ab. Beides wird mit Satz abgelehnt. Gesucht wird die Kennung als
// JSON-Zeichenkette (mit Anführungszeichen) im eingefrorenen Stand: `statements` tragen `unitId` und `tenancyId`.
async function guardMoveSettlements(db: Executor, { from: oldProperty, to: newProperty, unit, tenancies: moved }: PropertyMove): Promise<void> {
  const mine = moved.map((t) => `„${t.tenantName}“`)
  const way = unit
    ? 'Gehört die Wohnung ab jetzt zum anderen Objekt, legen Sie sie dort neu an und beenden Sie hier die Mietverhältnisse. Gespeichert wurde nichts.'
    : 'Zieht der Mieter um, beenden Sie das Mietverhältnis hier und legen Sie es im anderen Objekt neu an. Gespeichert wurde nichts.'
  const ids = [...(unit ? [unit.id] : []), ...moved.map((t) => t.id)]
  const names = (column: typeof closedSettlements.settlement | typeof closedHeatingSettlements.settlement) =>
    or(...ids.map((id) => sql`instr(${column}, ${JSON.stringify(id)}) > 0`))
  const labelOf = (rules: PeriodRules, key: PeriodKey): string => {
    const p = periodOfKey(rules, key)
    return p === null ? key : periodLabel(p)
  }
  const genannt: string[] = []
  const altRules = await rulesForProperty(db, oldProperty)
  for (const c of await db.select({ period: closedSettlements.period }).from(closedSettlements)
    .where(and(eq(closedSettlements.propertyId, oldProperty), names(closedSettlements.settlement)))) {
    genannt.push(`Abrechnung ${labelOf(altRules, c.period)}`)
  }
  for (const plant of await db.select({ id: heatingPlants.id }).from(heatingPlants).where(eq(heatingPlants.propertyId, oldProperty))) {
    const rules = (await heatingRulesOf(db, plant.id))?.rules ?? altRules
    for (const c of await db.select({ period: closedHeatingSettlements.period }).from(closedHeatingSettlements)
      .where(and(eq(closedHeatingSettlements.plantId, plant.id), names(closedHeatingSettlements.settlement)))) {
      genannt.push(`Heizkostenabrechnung ${labelOf(rules, c.period)}`)
    }
  }
  if (genannt.length > 0) {
    throw new CrossPropertyError(
      (unit
        ? `Die Wohnung „${unit.name}“ steht in der abgeschlossenen ${andList(genannt)} des bisherigen Objekts und kann deshalb nicht in ein anderes Objekt wechseln: ` +
          'Die zugestellte Abrechnung nennte sonst eine Wohnung, die nicht mehr zum Haus gehört. '
        : `Das Mietverhältnis ${andList(mine)} steht in der abgeschlossenen ${andList(genannt)} des bisherigen Objekts und kann deshalb nicht in eine Wohnung eines anderen Objekts wechseln: ` +
          'Die zugestellte Abrechnung und ihr Ergebnis gehören zum bisherigen Haus. ') + way,
    )
  }
  if (moved.length === 0) return
  // Integrationsdurchsicht Daten S1-10, 2: Eine geltende Rechnung (#316, Art B, H, K) eines Mietverhältnisses der Wohnung
  // nennt das bisherige Objekt. Danach fände sie keine Abrechnung mehr, und der nächste Abschluss im neuen Objekt stellte
  // für denselben Zeitraum eine zweite Rechnung aus statt einer Berichtigung. Art D zählt nicht (wie `currentInvoiceRows`).
  const byId = new Map(moved.map((t) => [t.id, t]))
  const rechnungen = (await db.select({ number: issuedInvoices.number, kind: issuedInvoices.kind, tenancyId: issuedInvoices.tenancyId }).from(issuedInvoices)
    .where(eq(issuedInvoices.propertyId, oldProperty)))
    .filter((r) => r.kind !== 'D' && byId.has(r.tenancyId))
  if (rechnungen.length > 0) {
    const nummern = andList(rechnungen.map((r) => r.number).sort(compareText))
    const mieter = andList([...new Set(rechnungen.map((r) => `„${byId.get(r.tenancyId)?.tenantName ?? ''}“`))])
    throw new CrossPropertyError(
      `Für ${mieter} ${unit ? `in der Wohnung „${unit.name}“ ` : ''}hat Mietfuchs im bisherigen Objekt die Rechnung ${nummern} ausgestellt; ${unit ? 'die Wohnung' : 'das Mietverhältnis'} kann deshalb nicht in ein anderes Objekt wechseln. ` +
        'Die Rechnung gehört zum Haus, für das sie ausgestellt ist, und eine spätere Abrechnung im anderen Objekt stellte für denselben Zeitraum eine zweite aus. ' + way,
    )
  }
  const zielRules = await rulesForProperty(db, newProperty)
  const betroffen = (from: string, to: string): MovedTenancy[] => moved.filter((t) => t.start <= to && (t.end === null || t.end >= from))
  const zu: string[] = []
  const wer = new Set<string>()
  const pruefe = (rules: PeriodRules, key: PeriodKey, was: string): void => {
    const p = periodOfKey(rules, key)
    if (p === null) return
    const t = betroffen(p.from, p.to)
    if (t.length === 0) return
    zu.push(`${was} ${periodLabel(p)}`)
    for (const x of t) wer.add(`„${x.tenantName}“`)
  }
  for (const c of await db.select({ period: closedSettlements.period }).from(closedSettlements).where(eq(closedSettlements.propertyId, newProperty))) {
    pruefe(zielRules, c.period, 'Abrechnung')
  }
  for (const plant of await db.select({ id: heatingPlants.id }).from(heatingPlants).where(eq(heatingPlants.propertyId, newProperty))) {
    const rules = (await heatingRulesOf(db, plant.id))?.rules ?? zielRules
    for (const c of await db.select({ period: closedHeatingSettlements.period }).from(closedHeatingSettlements).where(eq(closedHeatingSettlements.plantId, plant.id))) {
      pruefe(rules, c.period, 'Heizkostenabrechnung')
    }
  }
  if (zu.length > 0) {
    throw new CrossPropertyError(
      `Das Objekt „${await propertyNameOf(db, newProperty)}“ hat die ${andList(zu)} schon abgeschlossen, und ${andList([...wer])} ${unit ? `wohnte in dieser Zeit in der Wohnung „${unit.name}“` : 'lief in dieser Zeit schon'}. ` +
        'Nach dem Wechsel stünde das Mietverhältnis in einem Zeitraum, der ohne es abgerechnet ist. ' +
        (unit ? 'Öffnen Sie dort die Abrechnung zuerst wieder, wenn die Wohnung wirklich schon damals dazugehörte. Gespeichert wurde nichts.' : way),
    )
  }
}

// Die Jahreskorrektur (#208) steht unter Zeiträumen des bisherigen Objekts. Rechnet das neue in anderem Rhythmus ab,
// gäbe es diese Zeiträume dort nicht; die Korrektur fiele aus jeder Abrechnung, und das nächste Backup ließe sich nicht
// einspielen (`orphanPeriodKeys`).
async function guardMovePeriods(db: Executor, after: Unit, tenancyIds: readonly string[]): Promise<void> {
  if (tenancyIds.length === 0) return
  const zielRules = await rulesForProperty(db, after.propertyId)
  const rows = await db.select({ period: prepaymentOverrides.period, tenantName: tenancies.tenantName })
    .from(prepaymentOverrides).innerJoin(tenancies, eq(prepaymentOverrides.tenancyId, tenancies.id))
    .where(inArray(prepaymentOverrides.tenancyId, [...tenancyIds]))
  const fremd = rows.filter((r) => periodOfKey(zielRules, r.period) === null)
  if (fremd.length === 0) return
  const namen = [...new Set(fremd.map((r) => `„${r.tenantName}“`))]
  throw new CrossPropertyError(
    `Die Jahreskorrektur von ${andList(namen)} steht unter einem Abrechnungszeitraum, den es im Objekt „${await propertyNameOf(db, after.propertyId)}“ nicht gibt, weil es in einem anderen Rhythmus abrechnet. ` +
      'Entfernen Sie zuerst diese Jahreskorrektur (Stammdaten → Mietverhältnis) und tragen Sie sie nach dem Wechsel neu ein. Gespeichert wurde nichts.',
  )
}

async function guardOpenRentIncreases(db: Executor, tenancyIds: readonly string[], subject: string): Promise<void> {
  const offen = await db.select({ tenantName: tenancies.tenantName }).from(rentIncreases)
    .innerJoin(tenancies, eq(rentIncreases.tenancyId, tenancies.id))
    .where(and(inArray(rentIncreases.tenancyId, [...tenancyIds]), or(eq(rentIncreases.status, 'draft'), and(eq(rentIncreases.kind, 'comparison'), eq(rentIncreases.status, 'sent')))))
  if (offen.length === 0) return
  throw new CrossPropertyError(
    `Für ${andList([...new Set(offen.map((x) => `„${x.tenantName}“`))])} gibt es ein offenes Verlangen einer Mieterhöhung (Entwurf oder versandt ohne Antwort), das Anschrift und Kappungsgrenze des bisherigen Objekts nennt. ` +
      `${subject} kann deshalb noch nicht in ein anderes Objekt wechseln. Tragen Sie zuerst die Antwort des Mieters ein oder nehmen Sie das Verlangen zurück; einen Entwurf löschen Sie. Gespeichert wurde nichts.`,
  )
}

async function guardUnit(db: Executor, before: Unit | null, after: Unit): Promise<void> {
  // Ein Satz statt der Prüfbedingung der Datenbank (`units_area_not_negative`).
  if (after.areaM2 < 0) throw new HeatingError(400, 'Die Wohnfläche ist negativ. Bitte tragen Sie 0 oder mehr Quadratmeter ein.')
  await guardRooms(db, before, after)
  await guardParkingKind(db, before, after)
  // „Kein Anschluss: Wärme“ ändert, welche Anlage ohne Liste die Wohnung versorgt (#117, Heizung PR 5).
  if (before && before.propertyId === after.propertyId) {
    const plants = await db.select({ id: heatingPlants.id }).from(heatingPlants)
      .where(and(eq(heatingPlants.propertyId, after.propertyId), eq(heatingPlants.unitsLimited, false)))
    for (const plant of plants) {
      if (servesUnit({ units: null }, before) !== servesUnit({ units: null }, after)) await guardServedChange(db, plant.id, [after.id])
    }
  }
  if (!before || before.propertyId === after.propertyId) return
  // An einer Heizanlage (Heizung PR 4, Durchsicht von #230): Die Anlage gehört zum bisherigen
  // Objekt; wechselte die Wohnung mit, versorgte sie eine Anlage über die Objektgrenze, und das
  // eigene Backup würde beim Einspielen abgelehnt.
  const anlagen = await db
    .select({ name: heatingPlants.name })
    .from(heatingPlantUnits)
    .innerJoin(heatingPlants, eq(heatingPlantUnits.plantId, heatingPlants.id))
    // Ohne Liste tragen die Zeilen nur Werte für die Grundkosten (#322), keine Versorgung; sie entfallen unten.
    .where(and(eq(heatingPlantUnits.unitId, after.id), eq(heatingPlants.unitsLimited, true)))
  if (anlagen.length > 0) {
    throw new CrossPropertyError(
      `Die Wohnung „${after.name}“ hängt an der Heizanlage des bisherigen Objekts und kann deshalb nicht in ein anderes Objekt wechseln. ` +
        'Nehmen Sie sie zuerst in den Stammdaten unter „Heizung“ aus der Liste der angeschlossenen Wohnungen.',
    )
  }
  const haengt: string[] = []
  const zaehler = await db.select({ n: count() }).from(meters).where(eq(meters.unitId, after.id))
  if ((zaehler[0]?.n ?? 0) > 0) haengt.push('Zähler')
  const direkt = await db.select({ n: count() }).from(costItems).where(eq(costItems.directUnitId, after.id))
  if ((direkt[0]?.n ?? 0) > 0) haengt.push('direkt zugeordnete Kostenpositionen')
  const anteile = await db.select({ n: count() }).from(costItemShares).where(eq(costItemShares.unitId, after.id))
  if ((anteile[0]?.n ?? 0) > 0) haengt.push('vereinbarte Anteile')
  // Teilnehmer und Einzelbeträge (#94) gehören ebenso zum alten Objekt; der Wächter kannte sie
  // anfangs nicht, und die Position verlor den Teilnehmer dann still.
  const teilnahme = await db.select({ n: count() }).from(costItemParticipants).where(eq(costItemParticipants.unitId, after.id))
  if ((teilnahme[0]?.n ?? 0) > 0) haengt.push('Teilnahmen an Kostenpositionen')
  const eigenbetraege = await db.select({ n: count() }).from(costItemSelfAmounts).where(eq(costItemSelfAmounts.unitId, after.id))
  if ((eigenbetraege[0]?.n ?? 0) > 0) haengt.push('Eigenbeträge von Kostenpositionen')
  const betraege = await db
    .select({ n: count() })
    .from(costItemAmounts)
    .innerJoin(tenancies, eq(costItemAmounts.tenancyId, tenancies.id))
    .where(eq(tenancies.unitId, after.id))
  if ((betraege[0]?.n ?? 0) > 0) haengt.push('Einzelbeträge ihrer Mietverhältnisse')
  // Die Umlagevereinbarung je Mietverhältnis (#258) gehört ebenso zum Objekt der Position.
  const vertrag = await db
    .select({ n: count() })
    .from(costItemContract)
    .innerJoin(tenancies, eq(costItemContract.tenancyId, tenancies.id))
    .where(eq(tenancies.unitId, after.id))
  if ((vertrag[0]?.n ?? 0) > 0) haengt.push('Angaben zur Umlagevereinbarung ihrer Mietverhältnisse')
  // Die Vereinbarung zum Schlüssel nach Geräten (#801, Durchsicht S1) ebenso.
  const geraete = await db
    .select({ n: count() })
    .from(costItemKeyAgreed)
    .innerJoin(tenancies, eq(costItemKeyAgreed.tenancyId, tenancies.id))
    .where(eq(tenancies.unitId, after.id))
  if ((geraete[0]?.n ?? 0) > 0) haengt.push('Vereinbarungen ihrer Mietverhältnisse zum Schlüssel nach Geräten')
  // #982: Kleinreparaturen ihrer Mietverhältnisse sind Kostenpositionen des bisherigen Objekts.
  const kleinreparaturen = await db
    .select({ n: count() })
    .from(costItemSmallRepair)
    .innerJoin(tenancies, eq(costItemSmallRepair.tenancyId, tenancies.id))
    .where(eq(tenancies.unitId, after.id))
  if ((kleinreparaturen[0]?.n ?? 0) > 0) haengt.push('Kleinreparaturen ihrer Mietverhältnisse')
  // #900 (Durchsicht S4): Forderungen ihrer Mietverhältnisse, die auf einen Schaden des bisherigen Objekts verweisen.
  const forderungen = await db.select({ n: count() }).from(tenantClaims).innerJoin(tenancies, eq(tenantClaims.tenancyId, tenancies.id))
    .where(and(eq(tenancies.unitId, after.id), isNotNull(tenantClaims.damageId)))
  if ((forderungen[0]?.n ?? 0) > 0) haengt.push('Forderungen ihrer Mietverhältnisse mit einem Schaden')
  // Schätzungen nach § 9a und Werte eines Ablesedienstes gehören zur Heizanlage des bisherigen Objekts
  // (Durchsicht von #242, G-I3); ohne Zähler griff keine der Prüfungen darüber, und das eigene Backup wurde
  // danach beim Wiederherstellen abgelehnt.
  const schaetzungen = await db.select({ n: count() }).from(heatingEstimates).where(eq(heatingEstimates.unitId, after.id))
  if ((schaetzungen[0]?.n ?? 0) > 0) haengt.push('Schätzungen nach § 9a HeizkostenV')
  const ablesedienst = await db.select({ n: count() }).from(heatingServiceValues).where(eq(heatingServiceValues.unitId, after.id))
  if ((ablesedienst[0]?.n ?? 0) > 0) haengt.push('Werte des Ablesedienstes')
  // Bezugszähler und Rest (#98): Empfänger des Rests und Gruppen der Zwischenzähler gehören zur Position des bisherigen
  // Objekts (Integrationsdurchsicht); sonst ging der Rest still an den Vermieter, und Rücksprung, Speichern der Position
  // und Einspielen des Backups scheiterten an der Prüfung über die Objektgrenze.
  const rest = await meterRestUnitRefs(db, after.id)
  if (rest.recipients > 0) haengt.push('Empfänger des Allgemeinverbrauchs von Kostenpositionen')
  if (rest.groups > 0) haengt.push('Zielgruppen von Zwischenzählern')
  // #180, mit der Oberfläche zum Verschieben: Was der Wächter bis dahin nicht kannte. Die Rechnung einer Etagenheizung
  // gehört zur Anlage des bisherigen Objekts, ebenso CO₂-Beträge, Korrekturen der Heizvorauszahlung und eine in einer
  // Abrechnung des bisherigen Objekts verrechnete CO₂-Erstattung (ihr Zeitraum gehört zu dessen Rhythmus).
  const lieferungen = await db.select({ n: count() }).from(fuelDeliveries).where(eq(fuelDeliveries.unitId, after.id))
  if ((lieferungen[0]?.n ?? 0) > 0) haengt.push('Rechnungen einer Heizung der Wohnung')
  // Durchsicht zu #180: Antworten zu fehlenden Zwischenablesungen beschreiben Grenzen bei der Heizanlage des bisherigen
  // Objekts; im neuen gälten sie still für dessen Anlage.
  const luecken = await db.select({ n: count() }).from(interimReadingGaps).where(eq(interimReadingGaps.unitId, after.id))
  if ((luecken[0]?.n ?? 0) > 0) haengt.push('Antworten zu fehlenden Zwischenablesungen')
  // #801: Die Ausstattung kann auf eine Heizanlage des bisherigen Objekts zeigen und gehört zu dessen Pflichten.
  if ((await countEquipmentOfUnit(db, after.id)) > 0) haengt.push('Teile der Ausstattung')
  // #1074: Der Ausweis gilt für ein Gebäude des bisherigen Objekts.
  const certificates = await certificatesOfUnit(db, after.id)
  if (certificates.length > 0) haengt.push(`die Zuordnung ${certificates.length === 1 ? 'zum Energieausweis' : 'zu den Energieausweisen'} ${andList(certificates.map((c) => c.name))}`)
  // #801, PR 5: Ein Dokument der Wohnung an Gerät oder Arbeit einer anderen Wohnung bliebe dort hängen.
  if ((await countDocumentsAttachedElsewhere(db, after.id)) > 0) haengt.push('Dokumente an Geräten oder Arbeiten einer anderen Wohnung')
  // #801, PR 4: Eigene Termine der Wohnung gehören zum bisherigen Objekt (im neuen erschienen sie bei dessen Terminen).
  if ((await countRemindersOfUnit(db, after.id)) > 0) haengt.push('eigene Termine')
  // #801, PR 5: Arbeiten der Wohnung verweisen auf Kostenpositionen und Geräte des bisherigen Objekts.
  if ((await countWorksOfUnit(db, after.id)) > 0) haengt.push('erledigte Arbeiten')
  // #801, PR 7: Schäden der Wohnung können auf Geräte und Arbeiten des bisherigen Objekts zeigen; ebenso ein Schaden
  // anderswo, der ein Mietverhältnis der Wohnung als Verursacher nennt.
  if ((await countDamagesOfUnit(db, after.id)) > 0 || (await countDamagesOfTenanciesElsewhere(db, after.id)) > 0) haengt.push('Schäden oder Meldungen')
  // #1313: Stellplatz und Mietverhältnis liegen im selben Objekt.
  if ((await countParkingLinks(db, after.id)) > 0) haengt.push('Zuordnungen als Stellplatz an einem Mietverhältnis')
  if ((await countParkingOfTenanciesIn(db, after.id)) > 0) haengt.push('Stellplätze, die ihren Mietverhältnissen zugeordnet sind')
  if ((await countLoansOfUnit(db, after.id)) > 0) haengt.push('Anteile an einem Darlehen')
  const ihreMietverhaeltnisse = (await readableTenancies(db)).filter((t) => t.unitId === after.id)
  const tenancyIds = ihreMietverhaeltnisse.map((t) => t.id)
  if (tenancyIds.length > 0) {
    const co2 = await db.select({ n: count() }).from(co2TenantReliefs).where(inArray(co2TenantReliefs.tenancyId, tenancyIds))
    if ((co2[0]?.n ?? 0) > 0) haengt.push('CO₂-Beträge „vom Vermieter übernommen“ ihrer Mietverhältnisse')
    const heiz = await db.select({ n: count() }).from(heatingPrepaymentOverrides).where(inArray(heatingPrepaymentOverrides.tenancyId, tenancyIds))
    if ((heiz[0]?.n ?? 0) > 0) haengt.push('Korrekturen der Heizvorauszahlung ihrer Mietverhältnisse')
    if ((await countHouseEquipmentOfTenancies(db, tenancyIds)) > 0) haengt.push('Ausstattung am Haus, die ein Mieter der Wohnung eingebaut hat')
    const erstattung = await db.select({ n: count() }).from(co2Refunds).where(and(inArray(co2Refunds.tenancyId, tenancyIds), isNotNull(co2Refunds.settlePeriod)))
    if ((erstattung[0]?.n ?? 0) > 0) haengt.push('in einer Abrechnung verrechnete CO₂-Erstattungen ihrer Mietverhältnisse')
  }
  // Integrationsdurchsicht zu #191, K-Daten-1: Ein offenes Mieterhöhungsverlangen (Entwurf oder versandt ohne Antwort) hat
  // Absender, Anschrift und Kappungsgrenze des bisherigen Objekts eingefroren; Antwort und Staffel gehören zu ihm.
  if (tenancyIds.length > 0) {
    await guardOpenRentIncreases(db, tenancyIds, `Die Wohnung „${after.name}“`)
  }
  if (haengt.length === 0) {
    await guardMoveSettlements(db, { from: before.propertyId, to: after.propertyId, unit: after, tenancies: ihreMietverhaeltnisse })
    await guardMovePeriods(db, after, tenancyIds)
    // Eine Anlage ohne Liste versorgt jede Wohnung ihres Objekts (#117): Mit dem Wechsel verlässt die Wohnung die
    // Anlagen des bisherigen und kommt zu denen des neuen Objekts. Mit getrennter Heizkostenabrechnung stünde eine
    // Heizvorauszahlung danach in einer anderen Abrechnung als bisher; dieselbe Ablehnung wie bei „Kein Anschluss“.
    const ohneListeAlt = await db.select({ id: heatingPlants.id }).from(heatingPlants)
      .where(and(eq(heatingPlants.propertyId, before.propertyId), eq(heatingPlants.unitsLimited, false)))
    for (const plant of ohneListeAlt) if (servesUnit({ units: null }, before)) await guardServedChange(db, plant.id, [after.id])
    const ohneListeNeu = await db.select({ id: heatingPlants.id }).from(heatingPlants)
      .where(and(eq(heatingPlants.propertyId, after.propertyId), eq(heatingPlants.unitsLimited, false)))
    for (const plant of ohneListeNeu) if (servesUnit({ units: null }, after)) await guardServedChange(db, plant.id, [after.id])
    // Durchsicht zu PR #427, K4: Die offenen Anschreiben ihrer Mieter gehören zum bisherigen Haus und entfallen im selben
    // Vorgang; die abgeschlossener Abrechnungen bleiben.
    const ihre = await db.select({ id: tenancies.id }).from(tenancies).where(eq(tenancies.unitId, after.id))
    for (const t of ihre) await dropOpenTenancyLetters(db, t.id)
    // #802: Die Dokumente der Wohnung und ihrer Mietverhältnisse ziehen mit ins neue Objekt.
    if (before.propertyId !== after.propertyId) {
      await moveDocumentsWithUnit(db, after.id, after.propertyId)
      await moveFoldersWithUnit(db, after.id, after.propertyId)
    }
    // #322: Beheizte Fläche und umbauter Raum an einer Anlage ohne Liste gehören zum bisherigen Objekt.
    const ohneListe = (await db.select({ id: heatingPlants.id }).from(heatingPlants).where(eq(heatingPlants.unitsLimited, false))).map((x) => x.id)
    if (ohneListe.length > 0) await db.delete(heatingPlantUnits).where(and(eq(heatingPlantUnits.unitId, after.id), inArray(heatingPlantUnits.plantId, ohneListe)))
    return
  }
  throw new CrossPropertyError(
    `Die Wohnung „${after.name}“ kann nicht in ein anderes Objekt wechseln, weil noch ${haengt.join(', ')} ` +
      `an ihr hängen, die zum bisherigen Objekt gehören. Bitte lösen Sie diese Verweise zuerst.${certificateWay(certificates)}`,
  )
}

// Wie die Wohnung aus einem Energieausweis kommt (#1074). Ein Ausweis braucht mindestens eine Wohnung, die einzige lässt sich nicht
// abwählen; einen ersetzten zeigt die Seite nur auf Wunsch.
function certificateWay(certificates: Awaited<ReturnType<typeof certificatesOfUnit>>): string {
  if (certificates.length === 0) return ''
  const one = certificates.length === 1
  const sole = certificates.some((c) => c.sole)
  const change = one && sole ? 'Er nennt nur diese Wohnung, wählen Sie eine andere oder löschen Sie den Ausweis.'
    : `Wählen Sie diese Wohnung ab.${sole ? ' Nennt ein Ausweis nur sie, wählen Sie eine andere oder löschen Sie den Ausweis.' : ''}`
  return ` Öffnen Sie dazu unter „Ausstattung & Wartung“ ${one ? 'den Ausweis' : 'jeden dieser Ausweise'} und ändern Sie „Gilt für“: ${change}` +
    (certificates.some((c) => c.replaced) ? ' Ein ersetzter Ausweis steht dort unter „Ausgebaute zeigen“.' : '')
}

// Der Einbehalt beim Auszug (#228): ein Betrag über 0, ein Grund bis 200 Zeichen. Abgelehnt mit Satz statt still verworfen.
export class DepositHoldError extends Error {
  status = 400
}
const HOLD_NOTE_MAX = 200
function holdCentsOf(v: unknown): number | undefined {
  if (v === null || v === undefined) return undefined
  if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0) throw new DepositHoldError('Der Einbehalt ist ein Betrag größer als 0.')
  return v
}
function holdNoteOf(v: unknown): string | undefined {
  if (v === null || v === undefined) return undefined
  if (typeof v !== 'string') throw new DepositHoldError('Der Grund für den Einbehalt ist kein Text.')
  const note = v.trim()
  if (note.length > HOLD_NOTE_MAX) throw new DepositHoldError(`Der Grund für den Einbehalt ist zu lang (höchstens ${HOLD_NOTE_MAX} Zeichen).`)
  return note === '' ? undefined : note
}

async function guardTenancy(db: Executor, before: Tenancy | null, after: Tenancy, body: unknown): Promise<void> {
  requireDay(before?.start, after.start, DAY_LABELS.start, true)
  requireDay(before?.end, after.end, DAY_LABELS.end, false)
  requireDay(before === null ? undefined : before.contractDate ?? null, after.contractDate, DAY_LABELS.contractDate, false)
  requireDay(before === null ? undefined : before.returnedOn ?? null, after.returnedOn, DAY_LABELS.returnedOn, false)
  // Rückgabe vor dem Einzug (#1071): Die Verjährung nach § 548 BGB begänne vor dem Mietverhältnis.
  if ((before === null || before.returnedOn !== after.returnedOn || before.start !== after.start) && after.returnedOn !== undefined
    && isCalendarDay(after.returnedOn) && isCalendarDay(after.start) && compareText(after.returnedOn, after.start) < 0) {
    throw new HeatingError(400, `Die Rückgabe der Wohnung (${isoToGerman(after.returnedOn)}) liegt vor dem Einzug (${isoToGerman(after.start)}). Bitte prüfen Sie beide Daten; gespeichert wurde nichts.`)
  }
  // Auszug vor Einzug: Der Mieter stünde in keiner Abrechnung, und sein Anteil liefe still als Leerstand zum Vermieter.
  // Geprüft wie die Tage selbst nur, wenn eines der beiden Daten neu oder geändert ist.
  const moved = before === null || before.start !== after.start || before.end !== after.end
  const [moveIn, moveOut] = [readDay(after.start), readDay(after.end)]
  if (moved && moveIn !== null && moveOut !== null && compareText(moveOut, moveIn) < 0) {
    throw new HeatingError(400, `Der Auszug (${isoToGerman(moveOut)}) liegt vor dem Einzug (${isoToGerman(moveIn)}). Bitte prüfen Sie beide Daten; gespeichert wurde nichts.`)
  }
  const rentProblem = rentScheduleProblem(after)
  if (rentProblem !== null) throw new RentDataError(rentProblem)
  if (after.depositHoldCents !== undefined && after.depositHoldNote === undefined) throw new DepositHoldError('Bitte nennen Sie den Grund für den Einbehalt.')
  // Laienprobe B1: Schickt das Formular die Marke des Stands, den es geladen hat, muss sie noch
  // stimmen. Ein Rumpf ohne Marke (Mieterwechsel, Jahreskorrektur aus der Abrechnung, ein alter Tab)
  // ändert nur, was er nennt, und braucht sie nicht.
  const expected = raw(body, 'ifUnchanged')
  if (before && typeof expected === 'string' && expected !== tenancyStamp(before)) {
    throw new StaleTenancyError(
      `Das Mietverhältnis „${before.tenantName}“ wurde inzwischen an anderer Stelle geändert, etwa beim Aufteilen der Vorauszahlung ` +
        'für die Heizung oder beim Wechsel des Abrechnungszeitraums. Gespeichert wurde nichts, damit diese Änderung nicht verloren geht. ' +
        'Bitte schließen Sie das Formular, öffnen Sie das Mietverhältnis erneut und tragen Sie Ihre Änderung noch einmal ein.',
    )
  }
  // Die Jahreskorrektur (#208): jeder Schlüssel ein Zeitraum des Objekts der Wohnung. Eine
  // vierstellige Jahreszahl im Rumpf schickt nur ein alter Tab.
  const sent = raw(body, 'prepaymentOverrides')
  const legacyYear = isObject(sent) && Object.keys(Object(sent)).some((k) => YEAR_ONLY.test(k))
  const [unit] = await db.select({ propertyId: units.propertyId }).from(units).where(eq(units.id, after.unitId))
  if (!unit) throw new HeatingError(400, goneText('Die Wohnung dieses Mietverhältnisses'))
  if (unit) await requirePeriods(db, unit.propertyId, Object.keys(after.prepaymentOverrides), legacyYear, `Die Jahreskorrektur von „${after.tenantName}“`)
  await guardHeatingOverrides(db, after)
  await guardRoomTenancy(db, after.unitId)
  await guardParkingUnit(db, before, after)
  await guardTenancyMove(db, before, after)
}

// Ein Mietverhältnis erbt sein Objekt über die Wohnung. Wechselt es in eine Wohnung eines anderen
// Objekts, bleiben seine Einzelbeträge (#94) und seine Umlagevereinbarung (#258) beim alten zurück; dann lieber ablehnen.
async function guardTenancyMove(db: Executor, before: Tenancy | null, after: Tenancy): Promise<void> {
  if (!before || before.unitId === after.unitId) return
  await guardHeatingMove(db, before, after)
  const objektVon = async (unitId: string) =>
    (await db.select({ propertyId: units.propertyId }).from(units).where(eq(units.id, unitId)))[0]?.propertyId
  const from = await objektVon(before.unitId)
  const to = await objektVon(after.unitId)
  if (from === undefined || to === undefined || from === to) return
  const betraege = await db.select({ n: count() }).from(costItemAmounts).where(eq(costItemAmounts.tenancyId, after.id))
  const vertrag = await db.select({ n: count() }).from(costItemContract).where(eq(costItemContract.tenancyId, after.id))
  const geraete = await db.select({ n: count() }).from(costItemKeyAgreed).where(eq(costItemKeyAgreed.tenancyId, after.id))
  // CO₂-Beträge „vom Vermieter übernommen“ (Heizung PR 6) gehören ebenso zur Heizanlage des alten Objekts.
  const co2 = await db.select({ n: count() }).from(co2TenantReliefs).where(eq(co2TenantReliefs.tenancyId, after.id))
  // #801, PR 7: Ein Schaden des bisherigen Objekts nennt das Mietverhältnis als Verursacher bzw. Betroffenen.
  const schaeden = await db.select({ kind: damages.kind }).from(damages).where(eq(damages.tenancyId, after.id))
  // #982: Eine Kleinreparatur ist eine Kostenposition des bisherigen Objekts.
  const kleinreparaturen = await db.select({ n: count() }).from(costItemSmallRepair).where(eq(costItemSmallRepair.tenancyId, after.id))
  if ((kleinreparaturen[0]?.n ?? 0) > 0) {
    throw new CrossPropertyError(`Das Mietverhältnis „${after.tenantName}“ kann nicht in eine Wohnung eines anderen Objekts wechseln, weil ihm Kleinreparaturen des bisherigen Objekts zugeordnet sind. Bitte lösen Sie die Zuordnung zuerst an den Kostenpositionen. Gespeichert wurde nichts.`)
  }
  // #900 (Durchsicht S4): Eine Forderung mit Schaden verweist auf einen Schaden des bisherigen Objekts.
  const forderungen = await db.select({ n: count() }).from(tenantClaims).where(and(eq(tenantClaims.tenancyId, after.id), isNotNull(tenantClaims.damageId)))
  if ((forderungen[0]?.n ?? 0) > 0) {
    throw new CrossPropertyError(`Das Mietverhältnis „${after.tenantName}“ kann nicht in eine Wohnung eines anderen Objekts wechseln, weil eine seiner Forderungen auf einen Schaden des bisherigen Objekts verweist. Bitte nehmen Sie den Schaden zuerst an der Forderung im Mietkonto heraus.`)
  }
  if (schaeden.length > 0) {
    // Nur Meldungen (#893): Der Satz nennt die Meldung.
    const onlyRequests = schaeden.every((d) => d.kind === 'request')
    throw new CrossPropertyError(onlyRequests
      ? `Das Mietverhältnis „${after.tenantName}“ kann nicht in eine Wohnung eines anderen Objekts wechseln, weil eine Meldung des bisherigen Objekts es nennt. Bitte entfernen Sie es zuerst bei der Meldung.`
      : `Das Mietverhältnis „${after.tenantName}“ kann nicht in eine Wohnung eines anderen Objekts wechseln, weil ein Schaden des bisherigen Objekts es nennt. Bitte entfernen Sie es zuerst beim Schaden.`)
  }
  if ((betraege[0]?.n ?? 0) === 0 && (vertrag[0]?.n ?? 0) === 0 && (geraete[0]?.n ?? 0) === 0 && (co2[0]?.n ?? 0) === 0) {
    // #1290: dieselbe Sperre wie beim Verschieben einer Wohnung, dazu, was mit einer ganzen Wohnung mitzieht, hier aber aus
    // dem bisherigen Haus stammt: Danach nennte jede Ansicht einen anderen offenen Betrag. Eine nur eingegangene Kaution
    // gehört zum Vertrag und zieht mit; verrechnet ist sie mit einer Schuld des bisherigen Objekts.
    await guardMoveSettlements(db, { from, to, unit: null, tenancies: [after] })
    await guardOpenRentIncreases(db, [after.id], `Das Mietverhältnis „${after.tenantName}“`)
    const haengt: string[] = []
    if ((await db.select({ id: tenantClaims.id }).from(tenantClaims).where(eq(tenantClaims.tenancyId, after.id)).limit(1)).length > 0) haengt.push('sonstige Forderungen')
    if ((await db.select({ id: installmentPlans.id }).from(installmentPlans).where(eq(installmentPlans.tenancyId, after.id)).limit(1)).length > 0) haengt.push('Ratenvereinbarungen')
    if ((await db.select({ id: depositEntries.id }).from(depositEntries).where(and(eq(depositEntries.tenancyId, after.id), eq(depositEntries.kind, 'applied'))).limit(1)).length > 0) haengt.push('Verrechnungen der Kaution')
    if ((await db.select({ id: co2Refunds.id }).from(co2Refunds).where(and(eq(co2Refunds.tenancyId, after.id), isNotNull(co2Refunds.settlePeriod))).limit(1)).length > 0) haengt.push('in einer Abrechnung verrechnete CO₂-Erstattungen')
    if (haengt.length > 0) {
      throw new CrossPropertyError(
        `Das Mietverhältnis „${after.tenantName}“ kann nicht in eine Wohnung eines anderen Objekts wechseln, weil ${andList(haengt)} an ihm hängen, die zum bisherigen Objekt gehören. ` +
          'Zieht der Mieter um, beenden Sie das Mietverhältnis hier und legen Sie es im anderen Objekt neu an. Gespeichert wurde nichts.',
      )
    }
    // Integrationsdurchsicht zu #415: Die offenen Anschreiben gehören zum bisherigen Haus und entfallen, im selben
    // Vorgang wie der Wechsel; die abgeschlossener Abrechnungen sind eingefroren und bleiben.
    await dropOpenTenancyLetters(db, after.id)
    return
  }
  throw new CrossPropertyError(
    `Das Mietverhältnis „${after.tenantName}“ kann nicht in eine Wohnung eines anderen Objekts wechseln, weil noch ` +
      'Einzelbeträge, Angaben zur Umlagevereinbarung, Vereinbarungen zum Schlüssel nach Geräten von Kostenpositionen oder CO₂-Angaben des bisherigen Objekts an ihm hängen. Bitte lösen Sie diese Verweise zuerst. Gespeichert wurde nichts.',
  )
}

// Die Korrekturen der Heizvorauszahlung (Heizung PR 5): Anlage desselben Objekts, Schlüssel einer
// getrennt abgerechneten Heizperiode der Anlage, eine vorläufige nur mit Monaten dieser
// Heizperiode (D2).
async function guardHeatingOverrides(db: Executor, after: Tenancy): Promise<void> {
  const overrides = after.heatingPrepaymentOverrides ?? []
  if (overrides.length === 0) return
  const [unit] = await db.select({ propertyId: units.propertyId }).from(units).where(eq(units.id, after.unitId))
  for (const o of overrides) {
    const heating = await heatingRulesOf(db, o.plantId)
    if (!heating) throw new HeatingError(400, 'Diese Heizanlage gibt es nicht (mehr). Bitte laden Sie die Seite neu; gespeichert wurde nichts.')
    if (unit && heating.propertyId !== unit.propertyId) {
      throw new CrossPropertyError(
        `Die Heizvorauszahlung von „${after.tenantName}“ gehört zu Objekt ${await propertyName(db, unit.propertyId)}, die Heizanlage aber zu ` +
          `${await propertyName(db, heating.propertyId)}. Eine Korrektur gehört zur Heizanlage des eigenen Objekts.`,
      )
    }
    const h = periodOfKey(heating.rules, o.period)
    if (h === null) {
      throw new PeriodError(`Die Korrektur der Heizvorauszahlung von „${after.tenantName}“ steht unter ${o.period}, einer Heizperiode, die es für die Heizanlage nicht gibt.`)
    }
    // Eine Heizkorrektur gibt es nur für eine getrennt abgerechnete Heizperiode (Weg d). Sonst
    // rechnet die Abrechnung des Objekts die Heizstaffel an, und ihre Jahreskorrektur gilt für alles,
    // was sie anrechnet (3.7).
    const spans = await db.select({ from: heatingSeparateSpans.from, until: heatingSeparateSpans.until }).from(heatingSeparateSpans).where(eq(heatingSeparateSpans.plantId, o.plantId))
    if (!heating.own || isObjectPeriod(await rulesForProperty(db, heating.propertyId), h) || spanOf(spans, h) === undefined) {
      throw new PeriodError(
        `Die Korrektur der Heizvorauszahlung von „${after.tenantName}“ für ${periodLabel(h)}: Eine solche Korrektur gibt es nur für eine getrennt abgerechnete Heizperiode. ` +
          'Tragen Sie den tatsächlich gezahlten Betrag als Jahreskorrektur der Abrechnung ein.',
      )
    }
    if (!o.provisional) continue
    const months = periodMonths(h)
    if (o.fromMonth === null || o.toMonth === null || !months.includes(o.fromMonth) || !months.includes(o.toMonth) || o.toMonth < o.fromMonth) {
      throw new PeriodError(`Die vorläufige Korrektur der Heizvorauszahlung von „${after.tenantName}“ nennt Monate außerhalb der Heizperiode ${periodLabel(h)}.`)
    }
  }
}

// Versorgt eine Anlage die Wohnung? Ohne Liste jede ohne „kein Anschluss: Wärme“, mit Liste genau
// die genannten (`servesUnit`, hier aus den Tabellen gelesen).
async function plantServes(db: Executor, plantId: string, unitsLimited: boolean, unitId: string): Promise<boolean> {
  if (unitsLimited) {
    return (await db.select({ unitId: heatingPlantUnits.unitId }).from(heatingPlantUnits)
      .where(and(eq(heatingPlantUnits.plantId, plantId), eq(heatingPlantUnits.unitId, unitId)))).length > 0
  }
  return (await db.select({ unitId: unitNoConnection.unitId }).from(unitNoConnection)
    .where(and(eq(unitNoConnection.unitId, unitId), eq(unitNoConnection.meterType, 'waerme')))).length === 0
}

// Ein Mietverhältnis mit Heizvorauszahlung wechselt in eine Wohnung, die eine Anlage mit Spannen nach
// Weg d anders versorgt als die bisherige (Durchsicht von #231, Minor 5): wie `guardServedChange`,
// denn auch dann stünde eine angerechnete Heizvorauszahlung danach in einer anderen Abrechnung.
// Bei H = P (Anlage ohne eigene Heizperiode, getrennte Vorauszahlung nur ausgewiesen) gibt es keine
// Spannen und damit keinen Monat, den eine eigene Heizkostenabrechnung anrechnet (`separateOwner` ist
// dort immer `null`): Jede Heizvorauszahlung rechnet die Abrechnung P an, gleich welche Wohnung die
// Anlage versorgt. Ein Wohnungswechsel verschiebt dann nichts; geprüft wird nur bei Spannen.
async function guardHeatingMove(db: Executor, before: Tenancy, after: Tenancy): Promise<void> {
  if (!(after.heatingPrepayments ?? before.heatingPrepayments ?? []).some((e) => e.monthlyCents > 0)) return
  const propertyIds = (await db.select({ propertyId: units.propertyId }).from(units).where(inArray(units.id, [before.unitId, after.unitId]))).map((u) => u.propertyId)
  if (propertyIds.length === 0) return
  const plants = await db.select({ id: heatingPlants.id, unitsLimited: heatingPlants.unitsLimited }).from(heatingPlants).where(inArray(heatingPlants.propertyId, propertyIds))
  for (const plant of plants) {
    const spans = await db.select({ from: heatingSeparateSpans.from }).from(heatingSeparateSpans).where(eq(heatingSeparateSpans.plantId, plant.id))
    if (spans.length === 0) continue
    if ((await plantServes(db, plant.id, plant.unitsLimited, before.unitId)) === (await plantServes(db, plant.id, plant.unitsLimited, after.unitId))) continue
    throw new HeatingError(409,
      `Für „${after.tenantName}“ ist eine Heizvorauszahlung erfasst, und die Heizkosten werden getrennt abgerechnet. Die neue Wohnung versorgt die Heizanlage anders als die bisherige; ` +
        'die Heizvorauszahlung stünde danach in einer anderen Abrechnung als bisher, auch in einer schon abgeschlossenen. Legen Sie für die neue Wohnung ein neues Mietverhältnis an (Mieterwechsel). Gespeichert wurde nichts.')
  }
}

// Verweise über Objektgrenzen im ganzen Bestand, als lesbare Sätze. Leer heißt in Ordnung.
export async function crossPropertyViolations(db: Executor): Promise<string[]> {
  const befunde: string[] = await parkingViolations(db)
  const zaehler = await db
    .select({ id: meters.id, name: meters.name })
    .from(meters)
    .innerJoin(units, eq(meters.unitId, units.id))
    .where(ne(meters.propertyId, units.propertyId))
  for (const z of zaehler) befunde.push(`Der Zähler „${z.name}“ gehört zu einem anderen Objekt als seine Wohnung.`)
  const direkt = await db
    .select({ description: costItems.description })
    .from(costItems)
    .innerJoin(units, eq(costItems.directUnitId, units.id))
    .where(ne(costItems.propertyId, units.propertyId))
  for (const c of direkt) befunde.push(`Die Kostenposition „${c.description}“ ist einer Wohnung eines anderen Objekts zugeordnet.`)
  const anteile = await db
    .select({ description: costItems.description })
    .from(costItemShares)
    .innerJoin(costItems, eq(costItemShares.costItemId, costItems.id))
    .innerJoin(units, eq(costItemShares.unitId, units.id))
    .where(ne(costItems.propertyId, units.propertyId))
  for (const c of anteile) befunde.push(`Die Kostenposition „${c.description}“ hat einen Anteil an einer Wohnung eines anderen Objekts.`)
  const teilnehmer = await db
    .select({ description: costItems.description })
    .from(costItemParticipants)
    .innerJoin(costItems, eq(costItemParticipants.costItemId, costItems.id))
    .innerJoin(units, eq(costItemParticipants.unitId, units.id))
    .where(ne(costItems.propertyId, units.propertyId))
  for (const c of teilnehmer) befunde.push(`Die Kostenposition „${c.description}“ hat eine Wohnung eines anderen Objekts als Teilnehmer.`)
  const betraege = await db
    .select({ description: costItems.description })
    .from(costItemAmounts)
    .innerJoin(costItems, eq(costItemAmounts.costItemId, costItems.id))
    .innerJoin(tenancies, eq(costItemAmounts.tenancyId, tenancies.id))
    .innerJoin(units, eq(tenancies.unitId, units.id))
    .where(ne(costItems.propertyId, units.propertyId))
  for (const c of betraege) befunde.push(`Die Kostenposition „${c.description}“ hat einen Einzelbetrag für ein Mietverhältnis eines anderen Objekts.`)
  const vertrag = await db
    .select({ description: costItems.description })
    .from(costItemContract)
    .innerJoin(costItems, eq(costItemContract.costItemId, costItems.id))
    .innerJoin(tenancies, eq(costItemContract.tenancyId, tenancies.id))
    .innerJoin(units, eq(tenancies.unitId, units.id))
    .where(ne(costItems.propertyId, units.propertyId))
  for (const c of vertrag) befunde.push(`Die Kostenposition „${c.description}“ hat eine Angabe zur Umlagevereinbarung für ein Mietverhältnis eines anderen Objekts.`)
  const geraete = await db
    .select({ description: costItems.description })
    .from(costItemKeyAgreed)
    .innerJoin(costItems, eq(costItemKeyAgreed.costItemId, costItems.id))
    .innerJoin(tenancies, eq(costItemKeyAgreed.tenancyId, tenancies.id))
    .innerJoin(units, eq(tenancies.unitId, units.id))
    .where(ne(costItems.propertyId, units.propertyId))
  for (const c of geraete) befunde.push(`Die Kostenposition „${c.description}“ hat eine Vereinbarung zum Schlüssel nach Geräten für ein Mietverhältnis eines anderen Objekts.`)
  // #982: Eine Kleinreparatur gehört zu einem Mietverhältnis im Objekt der Position.
  const kleinreparatur = await db
    .select({ description: costItems.description })
    .from(costItemSmallRepair)
    .innerJoin(costItems, eq(costItemSmallRepair.costItemId, costItems.id))
    .innerJoin(tenancies, eq(costItemSmallRepair.tenancyId, tenancies.id))
    .innerJoin(units, eq(tenancies.unitId, units.id))
    .where(ne(costItems.propertyId, units.propertyId))
  for (const c of kleinreparatur) befunde.push(`Die Kostenposition „${c.description}“ ist als Kleinreparatur einem Mietverhältnis eines anderen Objekts zugeordnet.`)
  // #900 (Durchsicht S4): Eine Forderung verweist nur auf einen Schaden im Objekt ihres Mietverhältnisses.
  const forderung = await db
    .select({ reason: tenantClaims.reason })
    .from(tenantClaims)
    .innerJoin(damages, eq(tenantClaims.damageId, damages.id))
    .innerJoin(tenancies, eq(tenantClaims.tenancyId, tenancies.id))
    .innerJoin(units, eq(tenancies.unitId, units.id))
    .where(ne(damages.propertyId, units.propertyId))
  for (const c of forderung) befunde.push(`Die Forderung „${c.reason}“ verweist auf einen Schaden eines anderen Objekts.`)
  const eigen = await db
    .select({ description: costItems.description })
    .from(costItemSelfAmounts)
    .innerJoin(costItems, eq(costItemSelfAmounts.costItemId, costItems.id))
    .innerJoin(units, eq(costItemSelfAmounts.unitId, units.id))
    .where(ne(costItems.propertyId, units.propertyId))
  for (const c of eigen) befunde.push(`Die Kostenposition „${c.description}“ hat einen Eigenbetrag für eine Wohnung eines anderen Objekts.`)
  // Bezugszähler und Rest (#98): Zähler und Wohnungen im Objekt der Position.
  befunde.push(...(await meterRestViolations(db)))
  // Zimmer einer Wohnung (#573): Objekt, Ebene und was eine Wohnung mit Zimmern nicht haben darf.
  befunde.push(...(await roomViolations(db)))
  // Eine aufgeteilte Rechnung (#455) gehört zum Objekt ihrer Teile.
  const quelle = await db
    .select({ description: costItems.description })
    .from(costItems)
    .innerJoin(costSources, eq(costItems.sourceId, costSources.id))
    .where(ne(costItems.propertyId, costSources.propertyId))
  for (const c of quelle) befunde.push(`Die Kostenposition „${c.description}“ gehört zu einer aufgeteilten Rechnung eines anderen Objekts.`)
  // #802: Ein Dokument gehört zum Objekt seiner Wohnung bzw. seines Mietverhältnisses.
  befunde.push(...(await documentViolations(db)))
  befunde.push(...(await serialViolations(db)))
  befunde.push(...(await folderViolations(db)))
  // #801: Ausstattung mit Wohnung, Mietverhältnis oder Heizanlage eines anderen Objekts.
  befunde.push(...(await equipmentViolations(db)))
  // #801, PR 4: ein eigener Termin mit Wohnung oder Gerät eines anderen Objekts.
  befunde.push(...(await reminderViolations(db)))
  // #801, PR 5: eine Arbeit mit Wohnung, Gerät oder Kostenposition eines anderen Objekts.
  befunde.push(...(await workViolations(db)))
  // #801, PR 7: ein Schaden mit Wohnung, Gerät oder Mietverhältnis eines anderen Objekts, eine Arbeit an einem fremden.
  befunde.push(...(await damageViolations(db)))
  befunde.push(...(await loanViolations(db)))
  // Heizung PR 5: eine Heizkorrektur auf die Anlage eines anderen Objekts.
  const anlagen = new Map((await db.select({ id: heatingPlants.id, propertyId: heatingPlants.propertyId }).from(heatingPlants)).map((p) => [p.id, p.propertyId]))
  const heiz = await db
    .select({ plantId: heatingPrepaymentOverrides.plantId, tenantName: tenancies.tenantName, propertyId: units.propertyId })
    .from(heatingPrepaymentOverrides)
    .innerJoin(tenancies, eq(heatingPrepaymentOverrides.tenancyId, tenancies.id))
    .innerJoin(units, eq(tenancies.unitId, units.id))
  for (const h of heiz) {
    if (anlagen.get(h.plantId) !== h.propertyId) befunde.push(`Die Korrektur der Heizvorauszahlung von „${h.tenantName}“ zeigt auf die Heizanlage eines anderen Objekts.`)
  }
  // CO₂-Angaben (Heizung PR 6): Beträge für Mietverhältnisse und die Position mit L gehören zum
  // Objekt der Heizanlage.
  const co2 = await db
    .select({ tenantName: tenancies.tenantName })
    .from(co2TenantReliefs)
    .innerJoin(co2Statements, eq(co2TenantReliefs.statementId, co2Statements.heatingPeriodId))
    .innerJoin(heatingPeriods, eq(co2Statements.heatingPeriodId, heatingPeriods.id))
    .innerJoin(heatingPlants, eq(heatingPeriods.plantId, heatingPlants.id))
    .innerJoin(tenancies, eq(co2TenantReliefs.tenancyId, tenancies.id))
    .innerJoin(units, eq(tenancies.unitId, units.id))
    .where(ne(heatingPlants.propertyId, units.propertyId))
  for (const c of co2) befunde.push(`Ein CO₂-Betrag „vom Vermieter übernommen“ für ${c.tenantName} gehört zu einer Heizanlage eines anderen Objekts.`)
  const co2Position = await db
    .select({ description: costItems.description })
    .from(co2Statements)
    .innerJoin(heatingPeriods, eq(co2Statements.heatingPeriodId, heatingPeriods.id))
    .innerJoin(heatingPlants, eq(heatingPeriods.plantId, heatingPlants.id))
    .innerJoin(costItems, eq(co2Statements.serviceCostItemId, costItems.id))
    .where(ne(costItems.propertyId, heatingPlants.propertyId))
  for (const c of co2Position) befunde.push(`Die CO₂-Angaben einer Heizanlage verweisen auf die Kostenposition „${c.description}“ eines anderen Objekts.`)
  // Lieferungen (Heizung PR 7): Eine Position zeigt nur auf eine Lieferung einer Anlage ihres Objekts.
  const lieferungen = await db
    .select({ description: costItems.description })
    .from(costItems)
    .innerJoin(fuelDeliveries, eq(costItems.fuelDeliveryId, fuelDeliveries.id))
    .innerJoin(heatingPlants, eq(fuelDeliveries.plantId, heatingPlants.id))
    .where(ne(heatingPlants.propertyId, costItems.propertyId))
  for (const c of lieferungen) befunde.push(`Die Kostenposition „${c.description}“ zeigt auf eine Lieferung einer Heizanlage eines anderen Objekts.`)
  // Werte eines Ablesedienstes gehören zu einer Wohnung im Objekt ihrer Heizanlage (Heizung PR 12).
  const ablesedienst = await db
    .select({ unitName: units.name })
    .from(heatingServiceValues)
    .innerJoin(heatingPeriods, eq(heatingServiceValues.heatingPeriodId, heatingPeriods.id))
    .innerJoin(heatingPlants, eq(heatingPeriods.plantId, heatingPlants.id))
    .innerJoin(units, eq(heatingServiceValues.unitId, units.id))
    .where(ne(heatingPlants.propertyId, units.propertyId))
  for (const v of ablesedienst) befunde.push(`Ein Wert des Ablesedienstes gehört zur Wohnung „${v.unitName}“ eines anderen Objekts als seine Heizanlage.`)
  // Schätzungen nach § 9a gehören zu einer Wohnung im Objekt ihrer Heizanlage (Heizung PR 13).
  const schaetzungen = await db
    .select({ unitName: units.name })
    .from(heatingEstimates)
    .innerJoin(heatingPeriods, eq(heatingEstimates.heatingPeriodId, heatingPeriods.id))
    .innerJoin(heatingPlants, eq(heatingPeriods.plantId, heatingPlants.id))
    .innerJoin(units, eq(heatingEstimates.unitId, units.id))
    .where(ne(heatingPlants.propertyId, units.propertyId))
  for (const s of schaetzungen) befunde.push(`Eine Schätzung nach § 9a gehört zur Wohnung „${s.unitName}“ eines anderen Objekts als ihre Heizanlage.`)
  // Betriebsstrom (Durchsicht von #252, G-W2): Ein Abzug zeigt nur auf Betriebsstrom und Stromrechnung
  // seines Objekts.
  const ziel = alias(costItems, 'ziel')
  for (const [spalte, was] of [[costItems.operatingPowerItemId, 'den Betriebsstrom'], [costItems.operatingPowerGeneralId, 'die Stromrechnung']] as const) {
    const quer = await db
      .select({ description: costItems.description, target: ziel.description })
      .from(costItems)
      .innerJoin(ziel, eq(spalte, ziel.id))
      .where(ne(costItems.propertyId, ziel.propertyId))
    for (const c of quer) befunde.push(`Der Abzug „${c.description}“ zeigt auf ${was} „${c.target}“ eines anderen Objekts.`)
  }
  return befunde
}

// Zeitraumschlüssel, die für ihr Objekt keinen Zeitraum bezeichnen (#208), als lesbare Sätze. Über
// die Routen entsteht keiner (die Schreibprüfungen oben); in einem Archiv kann einer stehen, etwa von
// Hand bearbeitet. Was darunter steht, erschiene in keiner Abrechnung.
export async function orphanPeriodKeys(db: Executor): Promise<string[]> {
  const rulesById = new Map((await readProperties(db)).map((p) => [p.id, rulesOf(p)]))
  const befunde: string[] = []
  const pruefe = (propertyId: string | null, key: string, was: string): void => {
    const rules = propertyId === null ? undefined : rulesById.get(propertyId)
    if (!rules) return
    const period = parsePeriodKey(key)
    if (period === null || periodOfKey(rules, period) === null) befunde.push(`${was} steht unter dem Zeitraum ${key}, den es für das Objekt nicht gibt.`)
  }
  // Heizpositionen und Heizkorrekturen einer Anlage mit eigener Heizperiode tragen deren Schlüssel
  // (Heizung PR 5); ohne eigene die des Objekts.
  const plantRulesById = new Map((await readHeatingPlants(db)).map((p) => [p.id, {
    propertyId: p.propertyId,
    rules: p.periodStartMonth === null ? null : plantRules(p, rulesById.get(p.propertyId) ?? CALENDAR_RULES),
  }]))
  const pruefeHeizung = (plantId: string | null, propertyId: string | null, key: string, was: string): void => {
    const plant = plantId === null ? undefined : plantRulesById.get(plantId)
    if (!plant?.rules) return pruefe(plant?.propertyId ?? propertyId, key, was)
    const period = parsePeriodKey(key)
    if (period === null || periodOfKey(plant.rules, period) === null) befunde.push(`${was} steht unter der Heizperiode ${key}, die es für die Heizanlage nicht gibt.`)
  }
  for (const c of await db.select({ propertyId: costItems.propertyId, period: costItems.period, description: costItems.description, plantId: costItems.heatingPlantId }).from(costItems)) {
    pruefeHeizung(c.plantId, c.propertyId, c.period, `Die Kostenposition „${c.description}“`)
  }
  for (const c of await db.select({ propertyId: closedSettlements.propertyId, period: closedSettlements.period }).from(closedSettlements)) {
    pruefe(c.propertyId, c.period, 'Eine abgeschlossene Abrechnung')
  }
  for (const c of await db.select({ propertyId: closedSettlementHistory.propertyId, period: closedSettlementHistory.period }).from(closedSettlementHistory)) {
    pruefe(c.propertyId, c.period, 'Ein früherer Abschluss')
  }
  const korrekturen = await db
    .select({ propertyId: units.propertyId, period: prepaymentOverrides.period, tenantName: tenancies.tenantName })
    .from(prepaymentOverrides)
    .innerJoin(tenancies, eq(prepaymentOverrides.tenancyId, tenancies.id))
    .innerJoin(units, eq(tenancies.unitId, units.id))
  for (const k of korrekturen) pruefe(k.propertyId, k.period, `Die Jahreskorrektur von „${k.tenantName}“`)
  for (const a of await db.select({ propertyId: assessments.propertyId, period: assessments.requestedPeriod, file: assessments.file }).from(assessments)) {
    if (a.period !== null) pruefe(a.propertyId, a.period, `Die Auswertung des Belegs „${a.file}“`)
  }
  const heizkorrekturen = await db
    .select({ plantId: heatingPrepaymentOverrides.plantId, period: heatingPrepaymentOverrides.period, tenantName: tenancies.tenantName })
    .from(heatingPrepaymentOverrides)
    .innerJoin(tenancies, eq(heatingPrepaymentOverrides.tenancyId, tenancies.id))
  for (const k of heizkorrekturen) pruefeHeizung(k.plantId, null, k.period, `Die Korrektur der Heizvorauszahlung von „${k.tenantName}“`)
  for (const c of await db.select({ plantId: closedHeatingSettlements.plantId, period: closedHeatingSettlements.period }).from(closedHeatingSettlements)) {
    pruefeHeizung(c.plantId, null, c.period, 'Eine abgeschlossene Heizkostenabrechnung')
  }
  for (const c of await db.select({ plantId: closedHeatingSettlementHistory.plantId, period: closedHeatingSettlementHistory.period }).from(closedHeatingSettlementHistory)) {
    pruefeHeizung(c.plantId, null, c.period, 'Ein früherer Abschluss einer Heizkostenabrechnung')
  }
  // #891, Integrationsdurchsicht S1: die gespeicherte Schätzung des Betriebsstroms trägt den Schlüssel der Heizperiode.
  for (const e of await db.select({ plantId: operatingPowerEstimates.plantId, period: operatingPowerEstimates.period }).from(operatingPowerEstimates)) {
    pruefeHeizung(e.plantId, null, e.period, 'Die Schätzung des Betriebsstroms')
  }
  // Heizung PR 19: der Verrechnungszeitraum einer CO₂-Erstattung gehört zum Objekt des Mietverhältnisses.
  const erstattungen = await db
    .select({ propertyId: units.propertyId, period: co2Refunds.settlePeriod, tenantName: tenancies.tenantName })
    .from(co2Refunds)
    .innerJoin(tenancies, eq(co2Refunds.tenancyId, tenancies.id))
    .innerJoin(units, eq(tenancies.unitId, units.id))
  for (const e of erstattungen) if (e.period !== null) pruefe(e.propertyId, e.period, `Die CO₂-Erstattung von „${e.tenantName}“`)
  return befunde
}

// ---------- Die Objekte selbst (#92) ----------

function mergeProperty(current: Property, body: unknown): Property {
  // `null` ist bei den drei abweichenden Angaben ein ausdrücklicher Wert („die Vorgabe gilt“),
  // deshalb dieselbe Lesart wie beim offenen Mietverhältnis.
  const nullableNumber = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const next: Property = {
    id: current.id,
    name: merged(body, 'name', current.name, (v) => asText(v, '')),
    kind: merged(body, 'kind', current.kind, (v) => oneOfOrUndefined(PROPERTY_KINDS, v) ?? current.kind),
    address: merged(body, 'address', current.address, (v) => asText(v, '')),
    landlordName: merged(body, 'landlordName', current.landlordName, asNullableText),
    iban: merged(body, 'iban', current.iban, (v) => acceptIban(v, current.iban, IBAN_LABELS.property)),
    paymentDeadlineDays: merged(body, 'paymentDeadlineDays', current.paymentDeadlineDays, nullableNumber),
    // Teil 2 von #415: Anschrift und Kontakt des Vermieters, „Anschreiben mitdrucken“; `null` heißt „die Vorgabe gilt“.
    landlordAddress: merged(body, 'landlordAddress', current.landlordAddress ?? null, (v) => nullableLine(v, 'Die Anschrift des Vermieters')),
    landlordContact: merged(body, 'landlordContact', current.landlordContact ?? null, (v) => nullableLine(v, 'Der Kontakt des Vermieters')),
    printLetter: merged(body, 'printLetter', current.printLetter ?? null, (v) => nullableBoolean(v, '„Anschreiben mitdrucken“')),
    // #946: ja oder nein; `null` heißt nein. Am Objekt steht es nur bei ja.
    ...(merged(body, 'combineSameCategory', current.combineSameCategory ?? null, (v) => nullableBoolean(v, '„Positionen gleicher Kostenart zusammenfassen“')) === true ? { combineSameCategory: true } : {}),
    // #1119: aus dem Rumpf nie übernommen; den Monat setzt der Server (`internal` in `updateProperty`, db/rentElsewhere.ts).
    ...(current.rentElsewhereFrom !== undefined ? { rentElsewhereFrom: current.rentElsewhereFrom } : {}),
    // `null` heißt unbekannt und ist ein ausdrücklicher Wert (#121).
    cableBuiltBeforeDec2021: merged(body, 'cableBuiltBeforeDec2021', current.cableBuiltBeforeDec2021 ?? null, (v) => (typeof v === 'boolean' ? v : null)),
    // § 5d CO2KostAufG (Heizung PR 18); `null` heißt unbekannt, ein anderer Wert als true/false ebenso.
    tightMarket: merged(body, 'tightMarket', current.tightMarket ?? null, (v) => (typeof v === 'boolean' ? v : null)),
    tightMarketFrom: merged(body, 'tightMarketFrom', current.tightMarketFrom ?? null, (v) => isoDateOrNull(v, 'Der Beginn der Verordnung')),
    tightMarketTo: merged(body, 'tightMarketTo', current.tightMarketTo ?? null, (v) => isoDateOrNull(v, 'Das Ende der Verordnung')),
    // Fristen und Feiertage (shared/holidays.ts). Leer heißt unbekannt; ein unbekanntes Kürzel wird
    // abgelehnt und nicht still zu „unbekannt“, sonst verlöre eine vertippte Angabe die Feiertage des
    // Landes, ohne dass es jemand merkt.
    state: merged(body, 'state', current.state ?? null, federalStateOrNull),
    // Kopf der Anlage V (#96 PR 2); leer heißt nicht eingetragen. Das Aktenzeichen bleibt, wie eingegeben (ohne Rand).
    groundTaxFileNumber: merged(body, 'groundTaxFileNumber', current.groundTaxFileNumber ?? null, groundTaxFileNumberOrNull),
    purchaseContractOn: merged(body, 'purchaseContractOn', current.purchaseContractOn ?? null, (v) => headerDateOrNull(v, 'Der Tag des Notar- oder Kaufvertrags')),
    ownershipTransferOn: merged(body, 'ownershipTransferOn', current.ownershipTransferOn ?? null, (v) => headerDateOrNull(v, 'Der Tag des Eigentumsübergangs')),
    buildingApplicationOn: merged(body, 'buildingApplicationOn', current.buildingApplicationOn ?? null, (v) => headerDateOrNull(v, 'Der Tag des Bauantrags, der Bauanzeige oder der Baubeginnsanzeige')),
    completedOn: merged(body, 'completedOn', current.completedOn ?? null, (v) => headerDateOrNull(v, 'Der Tag der Fertigstellung')),
    // § 82b Abs. 2 EStDV (#262): das Jahr, in dem der Rest aller Verteilungen des Objekts abgezogen wird.
    spreadRestYear: merged(body, 'spreadRestYear', current.spreadRestYear ?? null, readSpreadRestYear),
    // Kappungsgrenzen-Verordnung (#191): ja, nein oder `null` (weiß nicht); ein anderer Wert ist ein Satz.
    rentCapReduced: merged(body, 'rentCapReduced', current.rentCapReduced ?? null, rentCapReducedOf),
    // Hinweis zur 15-%-Grenze (#261, #801 PR 7): leer heißt nicht eingetragen.
    buildingAcquisitionCostCents: merged(body, 'buildingAcquisitionCostCents', current.buildingAcquisitionCostCents ?? null, buildingCostOf),
    acquisitionWarnPercent: merged(body, 'acquisitionWarnPercent', current.acquisitionWarnPercent ?? null, warnPercentOf),
    // Kauf (#1148): leer heißt nicht eingetragen; Nebenkosten dürfen 0 sein (geerbt, geschenkt, keine angefallen).
    purchasePriceCents: merged(body, 'purchasePriceCents', current.purchasePriceCents ?? null, (v) => purchaseCentsOf(v, 'Der Kaufpreis', 1)),
    purchaseCostsCents: merged(body, 'purchaseCostsCents', current.purchaseCostsCents ?? null, (v) => purchaseCentsOf(v, 'Die Kaufnebenkosten', 0)),
    rentedPurchasePriceCents: merged(body, 'rentedPurchasePriceCents', current.rentedPurchasePriceCents ?? null, (v) => purchaseCentsOf(v, 'Der Kaufpreis des vermieteten Teils', 1)),
    // Umsatzsteuer (#316, S1-4): Steuernummer und USt-IdNr. am Objekt (`null`: die der Einstellungen), eigener Status.
    // Die Stufen des eigenen Status stehen in `property_vat_status` (`writeOwnVatStatus`); das Kurzzeichen kommt nie
    // aus dem Rumpf.
    taxNumber: merged(body, 'taxNumber', current.taxNumber ?? null, (v) => readTaxIdentifier(v, 'Die Steuernummer')),
    vatId: merged(body, 'vatId', current.vatId ?? null, (v) => readTaxIdentifier(v, 'Die USt-IdNr.')),
    ...(merged(body, 'ownVatEntity', current.ownVatEntity === true, (v) => v === true) ? { ownVatEntity: true } : {}),
    ...withValue('vatStatus', merged(body, 'vatStatus', current.vatStatus, readLandlordVatSteps)),
    ...withValue('lockKeys', merged(body, 'lockKeys', current.lockKeys, readLockKeys)),
    ...withValue('code', current.code),
  }
  // Die Geltung gehört nur zu „ja“; „nein“ und „unbekannt“ nehmen sie mit (Bedingung
  // properties_tight_market_dates_valid).
  if (next.tightMarket !== true) {
    next.tightMarketFrom = null
    next.tightMarketTo = null
  }
  if (next.tightMarketFrom && next.tightMarketTo && next.tightMarketFrom > next.tightMarketTo) {
    throw new HeatingError(400, 'Der Beginn der Verordnung liegt nach dem Ende. Bitte prüfen Sie beide Tage.')
  }
  if (next.purchasePriceCents != null && next.rentedPurchasePriceCents != null && next.rentedPurchasePriceCents > next.purchasePriceCents) {
    throw new HeatingError(400, 'Der Kaufpreis des vermieteten Teils ist höher als der ganze Kaufpreis. Bitte prüfen Sie beide Beträge.')
  }
  return next
}

// Kaufpreis und Kaufnebenkosten in Cent (#1148), Grenze nach oben wie beim Gebäude.
function purchaseCentsOf(v: unknown, what: string, min: 0 | 1): number | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > BUILDING_COST_MAX_CENTS) {
    throw new HeatingError(400, `${what}: ein Betrag ${min === 0 ? 'ab' : 'über'} 0 €, höchstens 100 Mio. €. Bitte prüfen Sie die Angabe oder lassen Sie das Feld leer.`)
  }
  return v
}

// Anschaffungskosten des Gebäudes in Cent (#261, #801 PR 7): ganze Cent über 0, höchstens 100 Mio. €. Ohne Bedingung
// in der Datenbank (Schritt 0122), deshalb hier.
export const BUILDING_COST_MAX_CENTS = 10_000_000_000
function buildingCostOf(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0 || v > BUILDING_COST_MAX_CENTS) {
    throw new HeatingError(400, 'Die Anschaffungskosten des Gebäudes sind ein Betrag über 0 € (ohne Grund und Boden). Bitte prüfen Sie die Angabe oder lassen Sie das Feld leer.')
  }
  return v
}
function warnPercentOf(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 100) {
    throw new HeatingError(400, '„Warnen ab“ ist ein ganzer Prozentsatz von 1 bis 100. Bitte prüfen Sie die Angabe oder lassen Sie das Feld leer.')
  }
  return v
}

function rentCapReducedOf(v: unknown): boolean | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v !== 'boolean') throw new RentDataError('Ob in der Gemeinde eine Kappungsgrenzen-Verordnung gilt, ist ja, nein oder „weiß nicht“. Bitte wählen Sie eins davon.')
  return v
}

// Kopf der Anlage V (#96 PR 2): dieselben Sätze wie die Bedingungen in errors.ts. HeatingError, weil die
// Fehlerbehandlung ihren Status weitergibt (wie bei isoDateOrNull).
const GROUND_TAX_FILE_NUMBER_MAX = 40
function groundTaxFileNumberOrNull(v: unknown): string | null {
  if (v === null || v === undefined) return null
  if (typeof v !== 'string') throw new HeatingError(400, 'Das Aktenzeichen laut Grundsteuermessbescheid ist ein Text, etwa 2141/123/45678.')
  const text = v.trim()
  if (text.length > GROUND_TAX_FILE_NUMBER_MAX) throw new HeatingError(400, `Das Aktenzeichen laut Grundsteuermessbescheid hat höchstens ${GROUND_TAX_FILE_NUMBER_MAX} Zeichen. Bitte prüfen Sie, ob versehentlich mehr eingefügt wurde.`)
  return text === '' ? null : text
}
function headerDateOrNull(v: unknown, what: string): string | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v !== 'string' || !isCalendarDay(v)) throw new HeatingError(400, `${what} ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.`)
  return v
}

const emptyProperty = (id: string): Property => ({
  id, name: '', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null,
})

export const listProperties = readProperties

async function findProperty(db: Database, id: string): Promise<Property | undefined> {
  return (await readProperties(db)).find((p) => p.id === id)
}

// Die Spalten eines Objekts; der eigene Status und die Schlüssel stehen in ihren Tabellen.
const propertyRow = ({ vatStatus: _status, lockKeys: _keys, ...rest }: Property) => ({ ...rest, combineSameCategory: rest.combineSameCategory === true ? true : null, ownVatEntity: rest.ownVatEntity === true ? true : null, taxNumber: rest.taxNumber ?? null, vatId: rest.vatId ?? null, code: rest.code ?? null })

export async function createProperty(db: Database, id: string, body: unknown): Promise<Property> {
  const next = mergeProperty(emptyProperty(id), body)
  await db.insert(properties).values(propertyRow(next))
  await writePropertyVatStatus(db, id, next.vatStatus ?? [])
  await writePropertyLockKeys(db, id, next.lockKeys ?? [])
  const gespeichert = await findProperty(db, id)
  if (!gespeichert) throw new Error('Das Objekt ist nach dem Anlegen nicht auffindbar.')
  return gespeichert
}

export async function updateProperty(db: Database, id: string, body: unknown, internal: { rentElsewhereFrom?: string | null } = {}): Promise<Property | null> {
  const current = await findProperty(db, id)
  if (!current) return null
  const merged = mergeProperty(current, body)
  requireUnchanged(`Das Objekt „${current.name}“`, current, merged, body)
  const { id: _id, ...rest } = propertyRow(merged)
  await requireSpreadRest(db, id, spreadEndYears(current), spreadEndYears({ ...current, spreadRestYear: rest.spreadRestYear ?? null }), body)
  // Umsatzsteuer (#316): Ein Wechsel des Status, der Mietverhältnisse mit Umsatzsteuer berührt, fragt nach.
  if (has(body, 'vatStatus') || has(body, 'ownVatEntity')) await requirePropertyStatusConfirmed(db, current, merged, raw(body, 'confirmVatStatus') === true)
  await db.update(properties).set({ ...rest, ...internal }).where(eq(properties.id, id))
  if (has(body, 'vatStatus')) await writePropertyVatStatus(db, id, merged.vatStatus ?? [])
  if (has(body, 'lockKeys')) await writePropertyLockKeys(db, id, merged.lockKeys ?? [])
  return (await findProperty(db, id)) ?? null
}

// Die Rückfrage zum vorzeitigen Ende nach § 82b Abs. 2 EStDV (#262 PR 4, E-7): Ändert sich das Jahr und damit der Abzug
// einer verteilten Position des Objekts, wird erst mit `confirmSpread: true` gespeichert (409 `question: 'spread'` wie an
// der Position). Die Sätze kommen aus shared/spread.ts, dieselben wie im Formular. Eine ungültige Jahreszahl hat
// `mergeProperty` schon vorher abgelehnt (400).
async function requireSpreadRest(db: Executor, propertyId: string, before: SpreadEnds, after: SpreadEnds, body: unknown): Promise<void> {
  if (JSON.stringify(before) === JSON.stringify(after) || raw(body, 'confirmSpread') === true) return
  const spread = await db.select({
    description: costItems.description, period: costItems.period, paidOn: costItems.paidOn, taxYear: costItems.taxYear, spreadYears: costItems.spreadYears,
    category: costItems.category, amountCents: costItems.amountCents, operatingPower: costItems.operatingPower,
  }).from(costItems).where(and(eq(costItems.propertyId, propertyId), isNotNull(costItems.spreadYears))).orderBy(costItems.period, costItems.description)
  const questions = spreadRestQuestions(before, after, spread)
  if (questions.length > 0) throw new SpreadQuestion(questions.join(' '))
}

// Was das Löschen einer Wohnung mitnähme (#142), damit die Löschfrage es nennen kann. Gezählt wird
// entlang derselben Fremdschlüssel, die beim Löschen kaskadieren (db/schema.ts): Mietverhältnisse
// und über sie Zahlungen und Einzelbeträge, Zähler und über sie Ablesungen, dazu die vereinbarten
// Anteile, Teilnahmen und Eigenbeträge der Wohnung. Direkt zugeordnete Rechnungen bleiben
// (`SET NULL`) und stehen deshalb getrennt da. `null`, wenn es die Wohnung nicht gibt.
export async function unitDependents(db: Executor, unitId: string, today: string = localDay(new Date())): Promise<UnitDependents | null> {
  const unit = await db.select({ id: units.id }).from(units).where(eq(units.id, unitId))
  if (unit.length === 0) return null
  const n = async (rows: Promise<{ n: number }[]>) => (await rows)[0]?.n ?? 0
  const parkingLinks = await countParkingLinks(db, unitId)
  const ihreMietverhaeltnisse = db.select({ id: tenancies.id }).from(tenancies).where(eq(tenancies.unitId, unitId))
  const ihreZaehler = db.select({ id: meters.id }).from(meters).where(eq(meters.unitId, unitId))
  const verweise = await n(db.select({ n: count() }).from(costItemShares).where(eq(costItemShares.unitId, unitId))) +
    await n(db.select({ n: count() }).from(costItemParticipants).where(eq(costItemParticipants.unitId, unitId))) +
    await n(db.select({ n: count() }).from(costItemSelfAmounts).where(eq(costItemSelfAmounts.unitId, unitId))) +
    await n(db.select({ n: count() }).from(costItemAmounts).where(inArray(costItemAmounts.tenancyId, ihreMietverhaeltnisse))) +
    // #258: die Angaben zum Mietvertrag ihrer Mietverhältnisse, die mit ihnen wegfallen.
    await n(db.select({ n: count() }).from(costItemContract).where(inArray(costItemContract.tenancyId, ihreMietverhaeltnisse))) +
    // #801: die Vereinbarungen zum Schlüssel nach Geräten, die mit ihnen wegfallen.
    await n(db.select({ n: count() }).from(costItemKeyAgreed).where(inArray(costItemKeyAgreed.tenancyId, ihreMietverhaeltnisse))) +
    // #982: Zuordnungen von Kleinreparaturen, die mit ihnen wegfallen.
    await n(db.select({ n: count() }).from(costItemSmallRepair).where(inArray(costItemSmallRepair.tenancyId, ihreMietverhaeltnisse))) +
    // #98: Empfänger des Allgemeinverbrauchs und Gruppen der Zwischenzähler, aus denen die Wohnung fällt.
    await meterRestUnitLinks(db, unitId)
  return {
    tenancies: await n(db.select({ n: count() }).from(tenancies).where(eq(tenancies.unitId, unitId))),
    meters: await n(db.select({ n: count() }).from(meters).where(eq(meters.unitId, unitId))),
    readings: await n(db.select({ n: count() }).from(readings).where(inArray(readings.meterId, ihreZaehler))),
    payments: await n(db.select({ n: count() }).from(payments).where(inArray(payments.tenancyId, ihreMietverhaeltnisse))),
    costItemLinks: verweise,
    directCostItems: await n(db.select({ n: count() }).from(costItems).where(eq(costItems.directUnitId, unitId))),
    fuelDeliveries: await n(db.select({ n: count() }).from(fuelDeliveries).where(eq(fuelDeliveries.unitId, unitId))),
    rooms: await roomCount(db, unitId),
    documents: await countDocumentsOfUnit(db, unitId),
    documentsKeptAnyway: await unitDocumentsKeptAnyway(db, unitId, today),
    equipment: await countEquipmentOfUnit(db, unitId),
    reminders: await countRemindersOfUnit(db, unitId),
    works: await countWorksOfUnit(db, unitId),
    damages: await countDamagesOfUnit(db, unitId),
    loans: await countLoansOfUnit(db, unitId),
    certificates: (await certificatesOfUnit(db, unitId)).map(({ name, sole }) => ({ name, sole })),
    ...(parkingLinks > 0 ? { parkingLinks } : {}),
  }
}

export type PropertyRemoval = { removed: true } | { removed: false, reason: 'missing' | 'last' } | { removed: false, reason: 'inUse', inUse: string }

// Was ein Objekt enthält (#761): alles, was das Löschen sperrt, auch Mietverhältnisse und Zahlungen (sie hängen an den
// Wohnungen und wurden vorher nicht genannt), und die Belege, die beim Löschen ohne Objekt im Ordner bleiben. Dieselbe
// Zählung für die Auskunft vor der Rückfrage (`GET /api/properties/:id/removal`) und die Ablehnung beim Löschen.
export type PropertyContents = { exists: boolean; last: boolean; inUse: string[]; receipts: number }
export async function propertyContents(db: Executor, id: string): Promise<PropertyContents> {
  const alle = await readProperties(db)
  if (!alle.some((p) => p.id === id)) return { exists: false, last: false, inUse: [], receipts: 0 }
  const zahl = async (table: typeof units | typeof meters | typeof costItems | typeof closedSettlements | typeof closedSettlementHistory | typeof heatingPlants) =>
    (await db.select({ n: count() }).from(table).where(eq(table.propertyId, id)))[0]?.n ?? 0
  const mietverhaeltnisse = (await db.select({ n: count() }).from(tenancies).innerJoin(units, eq(tenancies.unitId, units.id)).where(eq(units.propertyId, id)))[0]?.n ?? 0
  const zahlungen = (await db.select({ n: count() }).from(payments).innerJoin(tenancies, eq(payments.tenancyId, tenancies.id)).innerJoin(units, eq(tenancies.unitId, units.id)).where(eq(units.propertyId, id)))[0]?.n ?? 0
  const byKind = await countDamagesByKind(db, id)
  const teile = [
    [await zahl(units), 'Wohnung', 'Wohnungen'],
    [mietverhaeltnisse, 'Mietverhältnis', 'Mietverhältnisse'],
    [zahlungen, 'Zahlung', 'Zahlungen'],
    [await zahl(meters), 'Zähler', 'Zähler'],
    [await zahl(costItems), 'Kostenposition', 'Kostenpositionen'],
    [await zahl(heatingPlants), 'Heizanlage', 'Heizanlagen'],
    [await zahl(closedSettlements), 'abgeschlossene Abrechnung', 'abgeschlossene Abrechnungen'],
    [await zahl(closedSettlementHistory), 'früherer Abschluss', 'frühere Abschlüsse'],
    [await countDocumentsOf(db, id), 'Dokument', 'Dokumente'],
    [await countEquipmentOf(db, id), 'Teil der Ausstattung', 'Teile der Ausstattung'],
    [await countRemindersOf(db, id), 'eigener Termin', 'eigene Termine'],
    [await countWorksOf(db, id), 'erledigte Arbeit', 'erledigte Arbeiten'],
    [byKind.damages, 'Schaden', 'Schäden'],
    [byKind.requests, 'Meldung', 'Meldungen'],
    [await countLoansOf(db, id), 'Darlehen', 'Darlehen'],
    // Integrationsdurchsicht 0.22: eigene Ordner mit Inhalt; leere gehen mit dem Objekt (`removeProperty`).
    [(await foldersOfProperty(db, id)).filled, 'Ordner mit Inhalt', 'Ordner mit Inhalt'],
  ] as const
  const receipts = (await db.select({ n: count() }).from(uploads).where(and(eq(uploads.propertyId, id), eq(uploads.kind, 'receipt'))))[0]?.n ?? 0
  return { exists: true, last: alle.length === 1, inUse: teile.filter(([n]) => n > 0).map(([n, eins, viele]) => `${n} ${n === 1 ? eins : viele}`), receipts }
}

// Die Sätze dazu, eine Stelle für Auskunft und Ablehnung.
export const PROPERTY_LAST_TEXT = 'Das letzte Objekt lässt sich nicht löschen: Jede Wohnung gehört zu einem Objekt.'
export const propertyInUseText = (inUse: readonly string[]): string =>
  `Dieses Objekt enthält noch ${andList([...inUse])}. Gelöscht wird nur ein leeres Objekt, damit keine Abrechnung und keine bezahlte Rechnung verloren geht.`
export const propertyReceiptsText = (receipts: number): string =>
  receipts === 0 ? '' : `${receipts === 1 ? 'Ein Beleg dieses Objekts bleibt' : `${receipts} Belege dieses Objekts bleiben`} erhalten, danach ohne Objekt.`

// Gelöscht wird nur ein leeres Objekt, und nie das letzte: Eine neue Wohnung braucht eines.
// Was noch darin steht, nennt die Antwort, damit die Oberfläche es sagen kann.
export async function removeProperty(db: Database, id: string): Promise<PropertyRemoval> {
  const c = await propertyContents(db, id)
  if (!c.exists) return { removed: false, reason: 'missing' }
  if (c.last) return { removed: false, reason: 'last' }
  if (c.inUse.length > 0) return { removed: false, reason: 'inUse', inUse: andList(c.inUse) }
  // Eine Auswertung verliert mit ihrem Objekt auch den gewählten Zeitraum (#208): Der Fremdschlüssel
  // setzt `property_id` auf NULL, und ein Zeitraum ohne Objekt verletzte die Prüfbedingung.
  await db.transaction(async (tx) => {
    await tx.update(assessments).set({ requestedPeriod: null }).where(eq(assessments.propertyId, id))
    // Ebenso der Zeitraum eines Belegs im Posteingang (#1029, Durchsicht K2): Ohne Objekt gälte er nach keinen Regeln.
    await tx.update(uploads).set({ period: null }).where(eq(uploads.propertyId, id))
    // Eine Quelle ohne Teile (krumm, etwa aus einem bearbeiteten Backup) hielte den Fremdschlüssel fest (#455).
    await tx.delete(costSources).where(eq(costSources.propertyId, id))
    // Leere eigene Ordner gehen mit (Integrationsdurchsicht 0.22; `document_folders.property_id` ist RESTRICT). Ordner mit
    // Inhalt sperren oben; Unterordner fallen mit ihrem Ordner (CASCADE), der Rücksprung kennt sie aus dem Journal.
    const { empty } = await foldersOfProperty(tx, id)
    if (empty.length > 0) await tx.delete(documentFolders).where(inArray(documentFolders.id, empty))
    await tx.delete(properties).where(eq(properties.id, id))
  })
  return { removed: true }
}

// ---------- Die Zeilen ----------

const orNull = <T>(value: T | undefined): T | null => value ?? null

const unitRow = (u: Unit) => ({
  id: u.id, propertyId: u.propertyId, name: u.name, areaM2: u.areaM2, participates: u.participates,
  selfUsed: orNull(u.selfUsed), selfPersons: orNull(u.selfPersons), mea: orNull(u.mea), rooms: orNull(u.rooms),
  floor: orNull(u.floor), notes: orNull(u.notes), address: orNull(u.address), parentUnitId: orNull(u.parentUnitId), kind: orNull(u.kind),
})
const tenancyRow = (t: Tenancy) => ({
  id: t.id, unitId: t.unitId, tenantName: t.tenantName, tenantNumber: orNull(t.tenantNumber), paymentMethod: t.paymentMethod === 'lastschrift' ? 'lastschrift' as const : null, persons: t.persons, start: t.start, end: t.end,
  email: orNull(t.email), phone: orNull(t.phone), correspondenceAddress: orNull(t.correspondenceAddress),
  letterSalutation: orNull(t.letterSalutation),
  iban: orNull(t.iban), contractDate: orNull(t.contractDate), returnedOn: orNull(t.returnedOn), depositCents: orNull(t.depositCents),
  depositStatus: orNull(t.depositStatus), depositForm: orNull(t.depositForm), notes: orNull(t.notes),
  depositHoldCents: orNull(t.depositHoldCents), depositHoldNote: orNull(t.depositHoldNote),
  costModel: orNull(t.costModel), heatingModel: orNull(t.heatingModel),
  selfSupplyKind: t.heatingModel === 'selfSupply' ? orNull(t.selfSupplyKind) : null,
  halfSplitNoticeOn: orNull(t.halfSplitNoticeOn),
  relative: t.relative === true ? true : null,
  rentDue: orNull(t.rentDue),
  rentDueDay: t.rentDue === 'dayOfMonth' ? orNull(t.rentDueDay) : null,
  firstRentAtStart: t.firstRentAtStart === true ? true : null,
  rentKind: t.rentKind ?? null,
  rentIncreaseExcluded: t.rentIncreaseExcluded ?? null,
  code: t.code ?? null,
})
const costItemRow = (c: CostItem) => ({
  id: c.id, propertyId: c.propertyId, period: c.period, category: c.category, description: c.description, vendor: orNull(c.vendor),
  amountCents: c.amountCents, key: c.key, directUnitId: c.directUnitId ?? null,
  meterType: c.meterType ?? null, labor35aCents: orNull(c.labor35aCents), labor35aKind: orNull(c.labor35aKind), invoiceFile: orNull(c.invoiceFile),
  externalMeasure: c.externalBasis?.measure ?? null, externalTotal: c.externalBasis?.total ?? null,
  externalTotalCents: c.externalBasis?.totalCents ?? null,
  participantsLimited: Array.isArray(c.participantUnitIds),
  serviceFrom: orNull(c.serviceFrom), serviceTo: orNull(c.serviceTo), taxYear: orNull(c.taxYear), paidOn: orNull(c.paidOn), heatingPart: orNull(c.heatingPart),
  heatingTarget: orNull(c.heatingTarget),
  heatingPlantId: c.heatingPlantId ?? null,
  fuelDeliveryId: c.fuelDeliveryId ?? null,
  operatingPower: orNull(c.operatingPower), operatingPowerItemId: orNull(c.operatingPowerItemId),
  operatingPowerBasis: orNull(c.operatingPowerBasis), operatingPowerGeneralId: orNull(c.operatingPowerGeneralId),
  operatingPowerReported: orNull(c.operatingPowerReported),
  sourceId: orNull(c.sourceId),
  spreadYears: orNull(c.spreadYears),
  roomSplit: c.key === 'meter' ? orNull(c.roomSplit) : null,
  includesWater: c.includesWater === true && allowsIncludesWater(c) ? true : null,
  inputVatCents: c.inputVatCents ?? null,
  inputVatByRate: c.inputVatByRate != null && c.inputVatCents != null ? JSON.stringify(c.inputVatByRate) : null,
  invoiceDate: c.invoiceDate ?? null,
  note: orNull(c.note),
})
const meterRow = (m: Meter) => ({
  id: m.id, propertyId: m.propertyId, name: m.name, unitId: m.unitId, type: m.type, meterNumber: orNull(m.meterNumber), unit: m.unit,
  heatingPlantId: m.heatingPlantId ?? null, heatingRole: m.heatingRole ?? null, remoteReadable: m.remoteReadable ?? null, installedOn: m.installedOn ?? null,
  hcaScale: m.hcaScale ?? null, ratingFactor: m.ratingFactor ?? null, calibratedUntil: m.calibratedUntil ?? null,
  scope: m.scope === 'common' ? ('common' as const) : null, marketLocation: m.marketLocation ?? null,
  twoTariffs: m.twoTariffs === true ? true : null,
})
const readingRow = (r: Reading) => ({
  id: r.id, meterId: r.meterId, date: r.date, value: r.value,
  replacement: orNull(r.replacement), oldEndValue: orNull(r.oldEndValue), note: orNull(r.note),
  lowValue: orNull(r.lowValue), oldEndLowValue: orNull(r.oldEndLowValue),
  interimFor: orNull(r.interimFor),
  estimated: r.estimated === true ? true : null, estimateReason: r.estimated === true ? orNull(r.estimateReason) : null,
})
const paymentRow = (p: Payment) => ({
  id: p.id, tenancyId: p.tenancyId, date: p.date, amountCents: p.amountCents, note: orNull(p.note), kind: p.kind,
  designatedMonth: orNull(p.designatedMonth),
  designatedSettlement: orNull(p.designatedSettlement),
  designatedComponent: p.designatedComponent ?? null,
  designatedClaim: orNull(p.designatedClaim),
})

// Die Untertabellen eines Mietverhältnisses, ganz ersetzt. Siehe die Begründung am Kopf. Die Staffeln stehen nach
// Stichtag sortiert in der Datei (#494, Durchsicht S1): Ihre Reihenfolge ist kein Inhalt (der Stichtag ist Teil des
// Schlüssels, gerechnet wird nach Stichtag sortiert, `monthRate`, `personHistoryOf`), und so ergibt dieselbe Staffel
// in anderer Reihenfolge keine Änderung und keinen Eintrag im Verlauf.
const byFrom = <T extends { from: string }>(entries: readonly T[]): T[] => entries.slice().sort((a, b) => compareText(a.from, b.from))
async function writeTenancyChildren(db: Executor, t: Tenancy): Promise<void> {
  // Umsatzsteuer (#316): Staffel, Bestätigungen, Frage 10.
  await writeTenancyVat(db, t)
  await db.delete(personHistory).where(eq(personHistory.tenancyId, t.id))
  await db.delete(prepayments).where(eq(prepayments.tenancyId, t.id))
  await db.delete(tenancyDirectCharges).where(eq(tenancyDirectCharges.tenancyId, t.id))
  const direkt = byFrom(t.directCharges ?? [])
  if (direkt.length > 0) await db.insert(tenancyDirectCharges).values(direkt.map((e) => ({ tenancyId: t.id, from: e.from, monthlyCents: e.monthlyCents })))
  await db.delete(tenancyParking).where(eq(tenancyParking.tenancyId, t.id))
  await db.delete(parkingRents).where(eq(parkingRents.tenancyId, t.id))
  await db.delete(tenancyParkingUnits).where(eq(tenancyParkingUnits.tenancyId, t.id))
  if (t.parking !== undefined) {
    await db.insert(tenancyParking).values({ tenancyId: t.id, mode: t.parking, label: orNull(t.parkingLabel) })
    if (t.parkingUnitId !== undefined) await db.insert(tenancyParkingUnits).values({ tenancyId: t.id, unitId: t.parkingUnitId })
    const stellplatz = t.parking === 'separate' ? byFrom(t.parkingRents ?? []) : []
    if (stellplatz.length > 0) await db.insert(parkingRents).values(stellplatz.map((e) => ({ tenancyId: t.id, from: e.from, monthlyCents: e.monthlyCents })))
  }
  await db.delete(tenancyCaretakerTasks).where(eq(tenancyCaretakerTasks.tenancyId, t.id))
  const taten = [...(t.caretakerTasks ?? [])].sort((a, b) => compareText(a.task, b.task) || compareText(a.from, b.from))
  if (taten.length > 0) await db.insert(tenancyCaretakerTasks).values(taten.map((x) => ({ tenancyId: t.id, task: x.task, from: x.from, until: x.until ?? null })))
  await db.delete(tenancyCaretakerFees).where(eq(tenancyCaretakerFees.tenancyId, t.id))
  const verguetung = byFrom(t.caretakerFees ?? [])
  if (verguetung.length > 0) await db.insert(tenancyCaretakerFees).values(verguetung.map((e) => ({ tenancyId: t.id, from: e.from, monthlyCents: e.monthlyCents })))
  await db.delete(tenancySmallRepair).where(eq(tenancySmallRepair.tenancyId, t.id))
  if (t.smallRepair !== undefined) {
    const k = t.smallRepair
    await db.insert(tenancySmallRepair).values({ tenancyId: t.id, perRepairCents: k.perRepairCents, yearCents: k.yearCents ?? null, yearPercentTenths: k.yearPercentTenths ?? null, yearBasis: k.yearBasis ?? null })
  }
  await db.delete(flatRates).where(eq(flatRates.tenancyId, t.id))
  const pauschalen = byFrom(t.flatRates ?? [])
  if (pauschalen.length > 0) {
    await db.insert(flatRates).values(pauschalen.map((e) => ({ tenancyId: t.id, from: e.from, monthlyCents: e.monthlyCents })))
  }
  await db.delete(baseRents).where(eq(baseRents.tenancyId, t.id))
  await db.delete(prepaymentOverrides).where(eq(prepaymentOverrides.tenancyId, t.id))
  await db.delete(heatingPrepayments).where(eq(heatingPrepayments.tenancyId, t.id))
  const heizstaffel = byFrom(t.heatingPrepayments ?? [])
  if (heizstaffel.length > 0) {
    await db.insert(heatingPrepayments).values(heizstaffel.map((e) => ({ tenancyId: t.id, from: e.from, monthlyCents: e.monthlyCents })))
  }
  await db.delete(heatingPrepaymentOverrides).where(eq(heatingPrepaymentOverrides.tenancyId, t.id))
  const heizkorrekturen = (t.heatingPrepaymentOverrides ?? []).slice().sort((a, b) => compareText(a.plantId, b.plantId) || compareText(a.period, b.period))
  if (heizkorrekturen.length > 0) await db.insert(heatingPrepaymentOverrides).values(heizkorrekturen.map((o) => ({ tenancyId: t.id, ...o })))
  if (t.personHistory.length > 0) {
    await db.insert(personHistory).values(byFrom(t.personHistory).map((e) => ({ tenancyId: t.id, from: e.from, persons: e.persons })))
  }
  if (t.prepayments.length > 0) {
    await db.insert(prepayments).values(byFrom(t.prepayments).map((e) => ({ tenancyId: t.id, from: e.from, monthlyCents: e.monthlyCents })))
  }
  if (t.baseRents.length > 0) {
    await db.insert(baseRents).values(byFrom(t.baseRents).map((e) => ({
      tenancyId: t.id, from: e.from, monthlyCents: e.monthlyCents,
      // Art und Indexwert der Stufe (#191); der Wert in Zehnteln, wie geprüft (`rentIndexOf`).
      reason: e.reason ?? null,
      indexMonth: e.index?.month ?? null,
      indexTenths: e.index !== undefined ? Math.round(e.index.value * 10) : null,
      indexBase: e.index?.base ?? null,
    })))
  }
  const korrekturen = Object.entries(t.prepaymentOverrides).flatMap(([schluessel, betrag]) => {
    const period = parsePeriodKey(schluessel)
    return period === null ? [] : [{ tenancyId: t.id, period, amountCents: betrag }]
  })
  korrekturen.sort((a, b) => compareText(a.period, b.period))
  if (korrekturen.length > 0) await db.insert(prepaymentOverrides).values(korrekturen)
}

// Die Untertabellen einer Kostenposition, ganz ersetzt: vereinbarte Anteile, Teilnehmer (#94),
// Einzelbeträge (#94), Eigenbeträge (#104) und die Umlagevereinbarung je Mietverhältnis (#258).
async function writeCostItemShares(db: Executor, c: CostItem): Promise<void> {
  await db.delete(costItemShares).where(eq(costItemShares.costItemId, c.id))
  const anteile = Object.entries(c.customShares ?? {})
  if (anteile.length > 0) {
    await db.insert(costItemShares).values(anteile.map(([unitId, percent]) => ({ costItemId: c.id, unitId, percent })))
  }
  await db.delete(costItemParticipants).where(eq(costItemParticipants.costItemId, c.id))
  const teilnehmer = c.participantUnitIds ?? []
  if (teilnehmer.length > 0) {
    await db.insert(costItemParticipants).values(teilnehmer.map((unitId) => ({ costItemId: c.id, unitId })))
  }
  await db.delete(costItemAmounts).where(eq(costItemAmounts.costItemId, c.id))
  const betraege = Object.entries(c.tenancyAmounts ?? {})
  if (betraege.length > 0) {
    await db.insert(costItemAmounts).values(betraege.map(([tenancyId, amountCents]) => ({ costItemId: c.id, tenancyId, amountCents, vatCents: c.tenancyAmountsVat?.[tenancyId] ?? null })))
  }
  await db.delete(costItemSelfAmounts).where(eq(costItemSelfAmounts.costItemId, c.id))
  const eigen = Object.entries(c.selfAmounts ?? {})
  if (eigen.length > 0) {
    await db.insert(costItemSelfAmounts).values(eigen.map(([unitId, amountCents]) => ({ costItemId: c.id, unitId, amountCents })))
  }
  await db.delete(costItemContract).where(eq(costItemContract.costItemId, c.id))
  const vertrag = [
    ...(c.notAgreedTenancyIds ?? []).map((tenancyId) => ({ costItemId: c.id, tenancyId, inContract: false })),
    ...(c.namedTenancyIds ?? []).map((tenancyId) => ({ costItemId: c.id, tenancyId, inContract: true })),
  ]
  if (vertrag.length > 0) await db.insert(costItemContract).values(vertrag)
  await db.delete(costItemCaretaker).where(eq(costItemCaretaker.costItemId, c.id))
  if (c.doneByCaretaker === true) await db.insert(costItemCaretaker).values({ costItemId: c.id })
  // #982: dem Mieter als Kleinreparatur zugeordnet.
  await db.delete(costItemSmallRepair).where(eq(costItemSmallRepair.costItemId, c.id))
  if (c.smallRepair !== undefined) await db.insert(costItemSmallRepair).values({ costItemId: c.id, tenancyId: c.smallRepair.tenancyId, repairedOn: c.smallRepair.repairedOn })
  // #801: Schlüssel nach Geräten; außerhalb fallen beide Tabellen leer.
  await db.delete(costItemDevice).where(eq(costItemDevice.costItemId, c.id))
  if (c.key === 'devices' && c.deviceKind !== undefined) await db.insert(costItemDevice).values({ costItemId: c.id, deviceKind: c.deviceKind })
  await db.delete(costItemKeyAgreed).where(eq(costItemKeyAgreed.costItemId, c.id))
  const agreed = c.key === 'devices' ? [...new Set(c.keyAgreedTenancyIds ?? [])] : []
  if (agreed.length > 0) await db.insert(costItemKeyAgreed).values(agreed.map((tenancyId) => ({ costItemId: c.id, tenancyId })))
  // #1015: Vorwegabzug für Gewerbe, ganz ersetzt.
  await db.delete(costItemCommercialShare).where(eq(costItemCommercialShare.costItemId, c.id))
  const share = c.commercialShare
  if (share !== undefined) {
    await db.insert(costItemCommercialShare).values(share.mode === 'amount'
      ? { costItemId: c.id, mode: 'amount', amountCents: share.amountCents, basisPoints: null }
      : { costItemId: c.id, mode: 'percent', amountCents: null, basisPoints: share.basisPoints })
  }
}

// ---------- Ein Deskriptor je Sammlung ----------
//
// **Die Fallunterscheidung steht genau einmal**, nämlich in `withCollection` unten. Alles andere
// arbeitet mit dem Deskriptor, und der hält je Sammlung zusammen, was zusammengehört: lesen,
// leer anlegen, verschmelzen, einfügen, ändern, löschen.
//
// Der erste Entwurf dieser Datei hat die Sammlungen an ihren Feldern erkannt (`'areaM2' in
// current`). Das ist Duck-Typing: Der Übersetzer sichert dabei nichts zu, zwei Sammlungen mit
// ähnlichen Feldern lassen sich verwechseln, und beim nächsten Datentyp bricht es still. Hier
// bindet `Collection<T>` die sechs Funktionen aneinander; wer eine Sammlung hinzufügt, bekommt
// vom Übersetzer gesagt, was ihr noch fehlt.
type Collection<T extends CollectionEntity> = {
  read: (db: Database) => Promise<T[]>
  // Hält die Grenze zwischen den Objekten (#92), vor dem Schreiben. `before` ist beim Anlegen
  // `null`. Eigens und nicht in `merge`, weil die Prüfung die Datenbank fragen muss.
  guard: (db: Executor, before: T | null, after: T, body: unknown) => Promise<void>
  empty: (id: string) => T
  merge: (current: T, body: unknown) => T
  insert: (db: Executor, entity: T) => Promise<void>
  replace: (db: Executor, entity: T) => Promise<void>
  // `body`: was die Löschanfrage dazu sagt (Ablesung: `sameDevice`, #1334)
  remove: (db: Executor, id: string, body?: unknown) => Promise<void>
  // Was nach dem Ändern an anderen Zeilen mitgeht, in derselben Transaktion (#262: die Wahl der Verteilung an allen
  // Teilen einer Quelle).
  afterReplace?: (db: Executor, before: T, after: T, body: unknown) => Promise<void>
}

async function writeUnitChildren(db: Executor, u: Unit): Promise<void> {
  await db.delete(unitNoConnection).where(eq(unitNoConnection.unitId, u.id))
  const types = u.noConnection ?? []
  if (types.length > 0) await db.insert(unitNoConnection).values(types.map((meterType) => ({ unitId: u.id, meterType })))
  await db.delete(unitLocalRents).where(eq(unitLocalRents.unitId, u.id))
  const rents = u.localRents ?? []
  if (rents.length > 0) await db.insert(unitLocalRents).values(rents.map((e) => ({ unitId: u.id, from: e.from, monthlyCents: e.monthlyCents, source: e.source, sourceDate: e.sourceDate })))
  await db.delete(unitVacancyRents).where(eq(unitVacancyRents.unitId, u.id))
  const vacancyRents = u.vacancyRents ?? []
  if (vacancyRents.length > 0) await db.insert(unitVacancyRents).values(vacancyRents.map((e) => ({ unitId: u.id, from: e.from, monthlyCents: e.monthlyCents })))
  await db.delete(unitLockKeys).where(eq(unitLockKeys.unitId, u.id))
  if ((u.lockKeys ?? []).length > 0) await db.insert(unitLockKeys).values(lockKeyRows(u.lockKeys ?? []).map((k) => ({ unitId: u.id, ...k })))
  await db.delete(unitUsageChanges).where(eq(unitUsageChanges.unitId, u.id))
  const changes = u.usageChanges ?? []
  if (changes.length > 0) await db.insert(unitUsageChanges).values(changes.map((c) => ({ unitId: u.id, from: c.from, usage: c.usage })))
  await db.delete(unitKindChanges).where(eq(unitKindChanges.unitId, u.id))
  const kinds = u.kindChanges ?? []
  if (kinds.length > 0) await db.insert(unitKindChanges).values(kinds.map((c) => ({ unitId: u.id, from: c.from, kind: c.kind })))
  await writeUnitFeatures(db, u.id, u.features)
}

const unitCollection: Collection<Unit> = {
  guard: guardUnit,
  read: readUnits,
  empty: emptyUnit,
  merge: mergeUnit,
  insert: async (db, u) => {
    await db.insert(units).values(unitRow(u))
    await writeUnitChildren(db, u)
  },
  replace: async (db, u) => {
    await db.update(units).set(unitRow(u)).where(eq(units.id, u.id))
    await writeUnitChildren(db, u)
  },
  // #180: Netz unter dem Wächter beim Objektwechsel. Dieselben Prüfungen wie beim Wiederherstellen und beim Rücksprung;
  // findet eine etwas, das `guardUnit` nicht kennt, rollt die Transaktion zurück, statt einen Bestand zu hinterlassen,
  // den das eigene Backup nicht mehr einspielt.
  afterReplace: async (db, before, after, body) => {
    if (before.propertyId === after.propertyId) return
    const [befund] = [...(await crossPropertyViolations(db)), ...(await orphanPeriodKeys(db))]
    if (befund !== undefined) {
      throw new CrossPropertyError(`Die Wohnung „${after.name}“ kann nicht in ein anderes Objekt wechseln: ${befund} Gespeichert wurde nichts.`)
    }
    await askMovedUnit(db, before, body)
    await retitleCurrentGroup(db, 'Wohnung in ein anderes Objekt verschoben')
  },
  // Die Rechnungen einer Etagenheizung hängen an der Wohnung (`fuel_deliveries.unit_id`, CASCADE). Mit ihr
  // verschwänden Betrag, kg CO₂ und CO₂-Kosten einer bezahlten Rechnung still, und hängt eine Position daran,
  // scheiterte das Löschen an deren Fremdschlüssel mit einer Meldung, die das Gegenteil sagt (Integrationsdurchsicht
  // S1). Gesperrt wie das Löschen einer Lieferung mit Position und eines Objekts mit Heizanlage: Die Rechnung ist
  // Beleg der CO₂-Aufteilung, und wer sie wirklich nicht mehr braucht, löscht sie auf der Seite Heizkosten.
  remove: async (db, id) => {
    await guardRoomsRemoval(db, id)
    const rechnungen = await db.select({ label: fuelDeliveries.label }).from(fuelDeliveries).where(eq(fuelDeliveries.unitId, id))
    if (rechnungen.length > 0) {
      const namen = andList(rechnungen.map((r) => `„${r.label || 'Rechnung'}“`))
      throw new HeatingError(409, `An der Wohnung ${rechnungen.length === 1 ? 'hängt die Rechnung' : `hängen die ${rechnungen.length} Rechnungen`} ${namen} der Etagenheizung. Sie ${rechnungen.length === 1 ? 'belegt' : 'belegen'} Brennstoffkosten und CO₂-Aufteilung und würden mit der Wohnung gelöscht. Löschen Sie die ${rechnungen.length === 1 ? 'Rechnung' : 'Rechnungen'} zuerst auf der Seite Heizkosten unter „Lieferungen“, wenn Sie sie nicht mehr brauchen.`)
    }
    // Die Zähler der Wohnung fielen mit ihr weg (#98): Nennt eine Position einen davon, ein Satz statt des Fremdschlüssels.
    const mine = await db.select({ id: meters.id, name: meters.name }).from(meters).where(eq(meters.unitId, id))
    for (const x of mine) {
      const used = meterRestUsedText(`Der Zähler „${x.name}“ dieser Wohnung`, await meterRestUsers(db, [x.id]))
      if (used !== null) throw new HeatingError(409, used)
    }
    await dropUnitFromMeterRest(db, id)
    // #801, PR 5: Dokumente an Geräten und Arbeiten der Wohnung bleiben am Objekt (Verweis ohne Fremdschlüssel).
    await detachDocumentsOfUnit(db, id)
    // #801, PR 7: Schäden fallen mit der Wohnung; Arbeiten anderswo und Dokumente verlieren nur den Verweis.
    await detachDamagesOfUnit(db, id)
    await releaseLoanUnit(db, id)
    await db.delete(units).where(eq(units.id, id))
  },
}

const tenancyCollection: Collection<Tenancy> = {
  // Nach dem Wächter der Status zur Option (#316, E6): schreibt im selben Vorgang, nie im Probelauf `tenancyRefusal`.
  guard: async (db, before, after, body) => {
    await guardTenancy(db, before, after, body)
    requireNetFromConversion(before, after, body)
    await applyOptionStatus(db, before, after, body)
  },
  read: readTenancies,
  empty: emptyTenancy,
  merge: mergeTenancy,
  insert: async (db, t) => {
    await db.insert(tenancies).values(tenancyRow(t))
    await writeTenancyChildren(db, t)
  },
  replace: async (db, t) => {
    await db.update(tenancies).set(tenancyRow(t)).where(eq(tenancies.id, t.id))
    await writeTenancyChildren(db, t)
  },
  // #1290: dasselbe Netz wie bei der Wohnung, etwa für ein Dokument oder Gerät des bisherigen Objekts, das am
  // Mietverhältnis hängt; das eigene Backup ließe sich sonst nicht mehr einspielen.
  afterReplace: async (db, before, after) => {
    if (before.unitId === after.unitId) return
    const homes = await db.select({ propertyId: units.propertyId }).from(units).where(inArray(units.id, [before.unitId, after.unitId]))
    if (new Set(homes.map((u) => u.propertyId)).size < 2) return
    const [befund] = [...(await crossPropertyViolations(db)), ...(await orphanPeriodKeys(db))]
    if (befund !== undefined) {
      throw new CrossPropertyError(`Das Mietverhältnis „${after.tenantName}“ kann nicht in eine Wohnung eines anderen Objekts wechseln: ${befund} Gespeichert wurde nichts.`)
    }
  },
  remove: async (db, id) => { await db.delete(tenancies).where(eq(tenancies.id, id)) },
}

const costItemCollection: Collection<CostItem> = {
  guard: guardCostItem,
  afterReplace: async (db, before, after, body) => {
    await syncSourceSpread(db, before, after)
    await syncSourceCommercialShare(db, before, after, body)
    // Netz unter dem Wächter beim Objektwechsel wie bei der Wohnung (#180): Was `guardCostItem` nicht kennt, rollt die
    // Transaktion zurück, statt einen Bestand zu hinterlassen, den das eigene Backup nicht mehr einspielt.
    if (before.propertyId === after.propertyId) return
    const [befund] = await crossPropertyViolations(db)
    if (befund !== undefined) throw new CrossPropertyError(`„${after.description}“ kann nicht in ein anderes Objekt wechseln: ${befund} Gespeichert wurde nichts.`)
  },
  read: readCostItems,
  empty: emptyCostItem,
  merge: mergeCostItem,
  insert: async (db, c) => {
    // Eine neue Heizposition ohne Angabe gehört zur Anlage ihres Objekts (Heizung PR 4). `undefined`
    // heißt „nicht angegeben“, `null` „ausdrücklich ohne“; nur das Erste wird ergänzt.
    const entity = c.heatingPlantId === undefined ? { ...c, ...(await defaultHeatingPlant(db, c)) } : c
    await db.insert(costItems).values(costItemRow(entity))
    await writeCostItemShares(db, entity)
    await writeMeterRest(db, entity)
  },
  replace: async (db, c) => {
    // Wird eine Position zur Heizposition, bekommt sie die Anlage wie beim Anlegen (Durchsicht von #230).
    const entity = c.heatingPlantId === undefined ? { ...c, ...(await defaultHeatingPlant(db, c)) } : c
    await db.update(costItems).set(costItemRow(entity)).where(eq(costItems.id, entity.id))
    await writeCostItemShares(db, entity)
    await writeMeterRest(db, entity)
  },
  remove: async (db, id) => {
    // #1035 (Durchsicht des Entwurfs S1): Eine Kleinreparatur, auf die der Mieter gezahlt hat, bleibt, bis die Zahlung
    // im Mietkonto einer anderen Forderung zugeordnet oder gelöscht ist; sonst zeigte die Zahlung ins Leere. Hier und
    // nicht in `removeEntity`, damit auch das gemeinsame Löschen und das Zusammenführen es prüfen (Durchsicht M2).
    const paidText = await smallRepairPaymentOf(db, id, SMALL_REPAIR_PAID_DELETE)
    if (paidText !== null) throw new SmallRepairPaidError(paidText)
    // Heizung PR 15: ein Satz statt des Fremdschlüssels (Review Focus 2), für den Betriebsstrom wie für die
    // Stromrechnung, aus der ein Abzug gerechnet wurde (Durchsicht von #252, G-K3).
    const abzuege = await db.select({ description: costItems.description }).from(costItems)
      .where(or(eq(costItems.operatingPowerItemId, id), eq(costItems.operatingPowerGeneralId, id)))
    if (abzuege.length > 0) {
      throw new HeatingError(400, `Zu dieser Position gehört ${abzuege.length === 1 ? 'der Abzug' : 'die Abzüge'} ${abzuege.map((a) => `„${a.description}“`).join(', ')} beim Allgemeinstrom. Löschen Sie zuerst den Abzug, damit der Allgemeinstrom nicht still gemindert bleibt.`)
    }
    const [c] = await db.select({ fuelDeliveryId: costItems.fuelDeliveryId, period: costItems.period, sourceId: costItems.sourceId }).from(costItems).where(eq(costItems.id, id))
    if (c) await guardFrozenLink(db, { id, fuelDeliveryId: c.fuelDeliveryId, period: c.period }, null)
    if (c?.sourceId) await moveBookedLines(db, id, c.sourceId)
    await db.delete(costItems).where(eq(costItems.id, id))
    // Mit dem letzten Teil fällt seine Quelle weg (#455), im selben Vorgang.
    await dropEmptySource(db, c?.sourceId ?? undefined)
  },
}

const meterCollection: Collection<Meter> = {
  guard: guardMeter,
  read: readMeters,
  empty: emptyMeter,
  merge: mergeMeter,
  insert: async (db, m) => { await db.insert(meters).values(meterRow(m)) },
  replace: async (db, m) => { await db.update(meters).set(meterRow(m)).where(eq(meters.id, m.id)) },
  // #1023: Bisher war nur HT abgelesen; der Stand NT kommt an den letzten Stand (`withLowFrom`).
  afterReplace: async (db, before, after, body) => {
    const low = raw(body, 'lastLowValue')
    if (typeof low !== 'number' || before.twoTariffs === true || after.twoTariffs !== true) return
    const stored = (await readReadings(db)).filter((r) => r.meterId === after.id)
    const latest = latestReading((await readableReadings(db)).filter((r) => r.meterId === after.id))
    const last = stored.find((r) => r.id === latest?.id)
    if (!last) return
    const next = withLowFrom(last, low)
    await guardReading(db, last, next, true)
    await readingCollection.replace(db, next)
  },
  // Heizung PR 12 (Durchsicht von #241, M1): Ein Heizkostenverteiler, der in einer abgeschlossenen
  // Heizperiode zählt, bleibt; mit ihm fielen seine Ablesungen (CASCADE).
  remove: async (db, id) => {
    const m = (await readMeters(db)).find((x) => x.id === id)
    // Eine Position, die den Zähler nennt (#98): ein Satz statt des Fremdschlüssels.
    const used = meterRestUsedText(`Der Zähler „${m?.name ?? ''}“`, await meterRestUsers(db, [id]))
    if (used !== null) throw new HeatingError(409, used)
    const closed = m && m.type === 'hkv' ? await closedHcaPeriodOf(db, m) : null
    if (m && closed !== null) {
      throw new HeatingError(409, `Die Ablesungen von „${m.name}“ zählen in der abgeschlossenen Heizperiode ${closed}; mit dem Gerät fielen sie weg. Ein ausgebautes Gerät lassen Sie stehen; es zählt in späteren Heizperioden nicht mehr mit.`)
    }
    await db.delete(meters).where(eq(meters.id, id))
  },
}

const readingCollection: Collection<Reading> = {
  // `valueIsSum` (#1023): Das Feld fragte beim Berichtigen ausdrücklich nach der Summe aus HT und NT
  guard: async (db, before, after, body) => {
    await guardReading(db, before, after, false, raw(body, 'valueIsSum') === true)
    if (before !== null) await guardReplacementUndo(db, before, after, body)
  },
  afterReplace: moveSwitch,
  read: readReadings,
  empty: emptyReading,
  merge: mergeReading,
  insert: async (db, r) => { await db.insert(readings).values(readingRow(r)) },
  replace: async (db, r) => { await db.update(readings).set(readingRow(r)).where(eq(readings.id, r.id)) },
  // Eine Ablesung des Versorgungszählers in einer abgeschlossenen Heizperiode bleibt (Heizung PR 7).
  remove: async (db, id, body) => {
    const r = (await readReadings(db)).find((x) => x.id === id)
    if (r) {
      await guardSupplyReading(db, r)
      await releaseTariffStart(db, r)
      await guardReplacementUndo(db, r, null, body)
    }
    await db.delete(readings).where(eq(readings.id, id))
  },
}

const paymentCollection: Collection<Payment> = {
  guard: guardPayment,
  read: readPayments,
  empty: emptyPayment,
  merge: mergePayment,
  insert: async (db, p) => { await db.insert(payments).values(paymentRow(p)) },
  replace: async (db, p) => { await db.update(payments).set(paymentRow(p)).where(eq(payments.id, p.id)) },
  remove: async (db, id) => {
    // #1013: Die Buchungen einer Aufrechnung entstehen und entfallen nur gemeinsam (Versanddatum, Wiederöffnen).
    const refusal = await offsetPaymentRefusal(db, id)
    if (refusal) throw new BoundPaymentError(refusal)
    await db.delete(payments).where(eq(payments.id, id))
  },
}

// Der Rückruf bekommt den Deskriptor **mit seinem eigenen Typ**, nicht als Vereinigung der
// sechs. Nur so hält der Übersetzer `current`, `merge` und `insert` zusammen; über einen
// Zugriff wie `DESKRIPTOREN[coll]` wäre jedes davon eine Vereinigung, und jeder Aufruf müsste
// behaupten, welcher Fall gerade vorliegt. Der `switch` ist erschöpfend, einen Rückfall gibt es
// deshalb nicht: Kommt eine Sammlung hinzu, meldet der Übersetzer den fehlenden Zweig.
function withCollection<R>(coll: CollectionName, use: <T extends CollectionEntity>(c: Collection<T>) => R): R {
  switch (coll) {
    case 'units': return use(unitCollection)
    case 'tenancies': return use(tenancyCollection)
    case 'costItems': return use(costItemCollection)
    case 'meters': return use(meterCollection)
    case 'readings': return use(readingCollection)
    case 'payments': return use(paymentCollection)
  }
}

// ---------- Lesen ----------

export async function listCollection(db: Database, coll: CollectionName): Promise<CollectionEntity[]> {
  return withCollection<Promise<CollectionEntity[]>>(coll, (c) => c.read(db))
}

export async function findEntity(db: Database, coll: CollectionName, id: string): Promise<CollectionEntity | undefined> {
  const alle = await listCollection(db, coll)
  return alle.find((eintrag) => eintrag.id === id)
}

// ---------- Anlegen und Ändern ----------
//
// Beide Wege gehen durch dieselbe Verschmelzung, damit kein Feld beim Anlegen anders behandelt
// wird als beim Ändern. Geschrieben wird in einer Transaktion, denn ein Mietverhältnis und eine
// Kostenposition liegen über mehrere Tabellen; bricht etwas dazwischen ab, bleibt nichts Halbes
// zurück.
//
// Zurückgegeben wird, was **in der Datenbank steht**, und nicht, was hineingeschickt wurde. Der
// Unterschied ist keiner auf dem Papier: Was die Spalten nicht aufnehmen, fehlt danach, und die
// Oberfläche soll denselben Stand sehen wie der nächste Aufruf.

export async function createEntity(db: Database, coll: CollectionName, id: string, body: unknown): Promise<CollectionEntity> {
  await withCollection<Promise<void>>(coll, async (c) => {
    const entity = c.merge(c.empty(id), body)
    await db.transaction(async (tx) => {
      await c.guard(tx, null, entity, body)
      if (coll === 'payments') await keepingArrears(tx, () => c.insert(tx, entity))
      else await c.insert(tx, entity)
    })
  })
  const gespeichert = await findEntity(db, coll, id)
  if (!gespeichert) throw new Error('Der Datensatz ist nach dem Anlegen nicht auffindbar.')
  return gespeichert
}

// Eine Ablesung, beim Zählerwechsel mit dem Eichjahr des neuen Geräts (Praxistest, Befund „Eichfrist nach dem
// Wechsel“). Das Eichjahr am Zähler gilt für das heutige Gerät (calibration.ts); ohne diese Angabe blieb nach dem
// Wechsel die Warnung des ausgebauten Geräts stehen, und wer sie ernst nahm, musste den Zähler eigens bearbeiten.
// `newCalibratedUntil` ist keine Spalte der Ablesung, sondern ein Teilrumpf für den Zähler: Ablesung und Jahr gehen in
// einer Transaktion hinein, eine abgelehnte Jahreszahl nimmt also die Ablesung mit. Ohne den Schlüssel bleibt alles
// wie bisher (createEntity). `newTwoTariffs` ebenso (#1023): Das neue Gerät hat zwei Tarife. Nur bei einem Wechsel, denn sonst ist es dasselbe Gerät und das Jahr gehört ins
// Zählerformular; geprüft wird das Jahr wie dort (`guardMeter`, auch: nie am Heizkostenverteiler). `null` gilt wie
// nicht gesendet (Durchsicht): Es löschte sonst still das Jahr am Zähler, und die Oberfläche sendet ein leeres Feld nie.
export async function createReading(db: Database, id: string, body: unknown): Promise<CollectionEntity> {
  const { newCalibratedUntil: year, newTwoTariffs, ...rest } = isObject(body) ? Object(body) as Record<string, unknown> : {}
  const newCalibratedUntil = year ?? undefined
  const switching = newTwoTariffs === true
  const already = switching && (await readMeters(db)).some((m) => m.id === raw(body, 'meterId') && m.twoTariffs === true)
  if (newCalibratedUntil === undefined && !switching) return createEntity(db, 'readings', id, isObject(body) ? rest : body)
  const reading = mergeReading(emptyReading(id), rest)
  if (reading.replacement !== true && switching) throw new HeatingError(400, 'Zwei Tarife bekommt ein Zähler hier nur mit einem Zählerwechsel. Haken Sie „Zählerwechsel“ an.')
  if (reading.replacement !== true) {
    throw new HeatingError(400, 'Das Eichjahr eines neuen Zählers gibt es nur bei einem Zählerwechsel. Ändern Sie das Eichjahr sonst über „Zähler bearbeiten“.')
  }
  await db.transaction(async (tx) => {
    await guardReading(tx, null, reading, switching && !already)
    await readingCollection.insert(tx, reading)
    const meter = (await readMeters(tx)).find((m) => m.id === reading.meterId)
    if (!meter) return
    const next = mergeMeter(meter, { ...(newCalibratedUntil !== undefined ? { calibratedUntil: newCalibratedUntil } : {}), ...(switching ? { twoTariffs: true } : {}) })
    // Der Zählerwechsel steht jetzt da, die Stände davor gehören zum alten Gerät
    await guardMeter(tx, meter, next, { readingsAreSum: switching })
    await meterCollection.replace(tx, next)
  })
  const gespeichert = await findEntity(db, 'readings', id)
  if (!gespeichert) throw new Error('Der Datensatz ist nach dem Anlegen nicht auffindbar.')
  return gespeichert
}

// `null`, wenn es den Datensatz nicht gibt; die Route macht daraus ihre 404.
export async function updateEntity(db: Database, coll: CollectionName, id: string, body: unknown): Promise<CollectionEntity | null> {
  const geschrieben = await withCollection<Promise<boolean>>(coll, async (c) => {
    const current = (await c.read(db)).find((eintrag) => eintrag.id === id)
    if (!current) return false
    const entity = c.merge(current, body)
    if (coll !== 'tenancies') requireUnchanged(RECORD_NAMES[coll]({ ...current }), current, entity, body)
    await db.transaction(async (tx) => {
      await c.guard(tx, current, entity, body)
      // Vor `afterReplace`: Die Sperre geht der Rückfrage beim Verschieben vor, die man sonst umsonst beantwortete.
      if (coll === 'payments' || coll === 'tenancies' || coll === 'units') await keepingArrears(tx, () => c.replace(tx, entity))
      else await c.replace(tx, entity)
      await c.afterReplace?.(tx, current, entity, body)
    })
    return true
  })
  if (!geschrieben) return null
  return (await findEntity(db, coll, id)) ?? null
}

// ---------- Umsatzsteuer nachtragen (#316, Plan S1-4.3, Stelle 68) ----------
// Die enthaltene Umsatzsteuer, ihre Aufstellung je Satz und das Rechnungsdatum vieler Positionen in einer Transaktion
// (`PUT /api/cost-items/input-vat`, eine Gruppe im Verlauf). Nur diese drei Angaben; sonst derselbe Weg wie das
// Ändern einer Position (Verschmelzung, Wächter). Eine falsche Angabe lehnt alles ab und nennt die Position.
export async function setCostItemsInputVat(db: Database, body: unknown): Promise<CostItem[]> {
  const rows = raw(body, 'items')
  if (!Array.isArray(rows) || rows.length === 0) throw new VatDataError(400, 'Es fehlt die Liste der Positionen mit ihrer Umsatzsteuer.')
  const all = new Map((await readCostItems(db)).map((c) => [c.id, c]))
  const next = rows.map((row: unknown) => {
    const id = raw(row, 'id')
    const current = typeof id === 'string' ? all.get(id) : undefined
    if (current === undefined) throw new VatDataError(404, 'Eine der Positionen gibt es nicht mehr. Bitte laden Sie die Seite neu; gespeichert wurde nichts.')
    const patch = { inputVatCents: raw(row, 'inputVatCents') ?? null, inputVatByRate: raw(row, 'inputVatByRate') ?? null, invoiceDate: raw(row, 'invoiceDate') ?? null }
    const entity = mergeCostItem(current, patch)
    const problem = inputVatProblem(entity.amountCents, { inputVatCents: entity.inputVatCents ?? null, inputVatByRate: entity.inputVatByRate ?? null, invoiceDate: entity.invoiceDate ?? null })
    if (problem !== null) throw new VatDataError(400, `„${current.description}“: ${problem} Gespeichert wurde nichts.`)
    return { current, entity }
  })
  await db.transaction(async (tx) => {
    for (const { current, entity } of next) {
      await guardCostItem(tx, current, entity, {}, current.sourceId !== undefined ? { splitPart: true } : {})
      await costItemCollection.replace(tx, entity)
    }
  })
  const saved = new Map((await readCostItems(db)).map((c) => [c.id, c]))
  return next.flatMap(({ entity }) => { const c = saved.get(entity.id); return c ? [c] : [] })
}

// ---------- Mehrere Positionen gemeinsam (#1012) ----------
//
// Entwurf docs/superpowers/specs/2026-12-19-kosten-mehrfachauswahl-design.md. Ganz oder gar nicht: Prüfen und Schreiben
// in einer Transaktion des einen Schreibvorgangs der Route, also eine Gruppe im Verlauf. Welche Position eine Änderung
// zulässt, sagt shared/costBulk.ts (dieselbe Regel wie die Seite); geschrieben wird über denselben Wächter wie das
// Fenster „Bearbeiten“ (`updateEntity`). Eine Position eines abgeschlossenen Zeitraums lehnt alles ab: Wer dort ändert,
// tut es einzeln mit den Hinweisen des Formulars.
export class CostBulkError extends Error {
  status: 400 | 404 | 409
  constructor(status: 400 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}
export const COST_BULK_MAX = 1000
const quoted = (list: readonly CostItem[]): string => list.map((c) => `„${c.description}“`).join(', ')

// Die Positionen der Anfrage, gegen ihren Stand aus der Liste (`mark`, Pflicht) und das Objekt geprüft.
async function bulkSelection(db: Executor, propertyId: string, body: unknown, nothing: string): Promise<CostItem[]> {
  const rows = raw(body, 'items')
  if (!Array.isArray(rows) || rows.length === 0) throw new CostBulkError(400, `Es fehlt die Liste der Positionen. ${nothing}`)
  if (rows.length > COST_BULK_MAX) throw new CostBulkError(400, `Auf einmal lassen sich höchstens ${COST_BULK_MAX} Positionen bearbeiten. Bitte wählen Sie weniger aus.`)
  const all = new Map((await readCostItems(db)).map((c) => [c.id, c]))
  const seen = new Set<string>()
  const out: CostItem[] = []
  for (const row of rows) {
    const id = raw(row, 'id')
    const mark = raw(row, 'mark')
    if (typeof id !== 'string' || typeof mark !== 'string') throw new CostBulkError(400, `Zu jeder Position gehören Kennung und Stand. ${nothing}`)
    if (seen.has(id)) throw new CostBulkError(400, `Eine Position steht doppelt in der Liste. ${nothing}`)
    seen.add(id)
    const current = all.get(id)
    if (current === undefined) throw new CostBulkError(404, `Eine der Positionen gibt es nicht mehr. Bitte laden Sie die Seite neu. ${nothing}`)
    if (current.propertyId !== propertyId) throw new CostBulkError(409, `„${current.description}“ gehört zu einem anderen Objekt. Bitte laden Sie die Seite neu. ${nothing}`)
    if (costItemMark(current) !== mark) {
      throw new StaleRecordError(`„${current.description}“ wurde inzwischen geändert. ${nothing} Die Liste ist neu geladen; prüfen Sie die Auswahl und versuchen Sie es erneut.`, current)
    }
    out.push(current)
  }
  const closed: CostItem[] = []
  for (const c of out) if (await itemPeriodClosed(db, c)) closed.push(c)
  if (closed.length > 0) {
    throw new CostBulkError(409, `Die Abrechnung ist abgeschlossen für ${quoted(closed)}; sie bleibt, wie sie verschickt wurde. ` +
      `Positionen darin ändern Sie einzeln im Fenster „Bearbeiten“, oder Sie öffnen die Abrechnung wieder. ${nothing}`)
  }
  return out
}

function bulkChangeOf(body: unknown): BulkChange {
  const change = raw(body, 'change')
  const key = raw(change, 'key')
  const taxYear = raw(change, 'taxYear')
  if (key !== undefined && taxYear === undefined) {
    if (!isBulkKey(key)) throw new CostBulkError(400, 'Gemeinsam lässt sich nur „nach Wohnfläche“, „nach Personenzahl“ oder „nach Wohneinheiten“ setzen. Gespeichert wurde nichts.')
    return { key }
  }
  if (taxYear !== undefined && key === undefined && typeof taxYear === 'number' && Number.isInteger(taxYear)) return { taxYear }
  throw new CostBulkError(400, 'Es fehlt, was geändert werden soll. Gespeichert wurde nichts.')
}

export async function bulkCostItems(db: Database, propertyId: string, body: unknown): Promise<CostItem[]> {
  const nothing = 'Gespeichert wurde nichts.'
  const change = bulkChangeOf(body)
  const patch = 'key' in change ? { key: change.key } : { taxYear: change.taxYear }
  const ids: string[] = []
  await db.transaction(async (tx) => {
    const chosen = await bulkSelection(tx, propertyId, body, nothing)
    const sources = deductionSources(await readCostItems(tx))
    for (const current of chosen) {
      const blocker = 'key' in change ? keyBlocker(current, sources) : taxYearBlocker(current, await yearSpanOf(tx, current), change.taxYear)
      if (blocker !== null) throw new CostBulkError(400, `„${current.description}“ lässt sich so nicht gemeinsam ändern: ${skipReasonText(blocker)}. ${nothing}`)
    }
    for (const current of chosen) {
      const entity = mergeCostItem(current, patch)
      await guardCostItem(tx, current, entity, patch)
      await costItemCollection.replace(tx, entity)
      await costItemCollection.afterReplace?.(tx, current, entity, patch)
      ids.push(current.id)
    }
  })
  const saved = new Map((await readCostItems(db)).map((c) => [c.id, c]))
  return ids.flatMap((id) => { const c = saved.get(id); return c ? [c] : [] })
}

export async function deleteCostItems(db: Database, propertyId: string, body: unknown): Promise<number> {
  let n = 0
  await db.transaction(async (tx) => {
    const chosen = await bulkSelection(tx, propertyId, body, 'Gelöscht wurde nichts.')
    // Abzüge beim Betriebsstrom zuerst (Gegenprüfung M4): Ihre Stromrechnung lässt sich erst ohne sie löschen.
    const ordered = [...chosen.filter((c) => c.operatingPower === 'deduction'), ...chosen.filter((c) => c.operatingPower !== 'deduction')]
    for (const c of ordered) {
      await costItemCollection.remove(tx, c.id)
      n++
    }
  })
  return n
}

// ---------- Löschen ----------
//
// **Die Kaskade erledigen die Fremdschlüssel**, nicht eine Schleife in der Route. Heute geht
// index.ts von Hand durch Mietverhältnisse, Zähler, Ablesungen und Zahlungen; bricht das
// mittendrin ab, bleiben Reste. Das Schema beschreibt dieselben Wege als `ON DELETE CASCADE`
// (Wohnung zu Mietverhältnissen zu Zahlungen, Wohnung zu Zählern zu Ablesungen, Wohnung zu
// vereinbarten Anteilen, Kostenposition zu vereinbarten Anteilen), und die Datenbank führt sie
// in einem Schritt aus.
//
// **Eine Ausnahme steht im Schema und gilt weiter:** `cost_items.direct_unit_id` ist `SET NULL`
// und nicht `CASCADE`. Die Rechnung ist bezahlt worden und gehört weiter in die Abrechnung des
// Jahres; sie mitzulöschen veränderte die Summe einer bereits abgerechneten Vergangenheit.
// `before` läuft im selben Vorgang vor dem Löschen (#802: Unterlagen von Wohnung und Mietverhältnis zusammenhalten);
// scheitert das Löschen, ist auch das zurückgenommen.
export async function removeEntity(db: Database, coll: CollectionName, id: string, before?: (tx: Executor) => Promise<void>, body?: unknown): Promise<boolean> {
  return withCollection<Promise<boolean>>(coll, async (c) => {
    if (!(await c.read(db)).some((eintrag) => eintrag.id === id)) return false
    await db.transaction(async (tx) => {
      if (before) await before(tx)
      // Auch ohne eine Miete kann ein Konto früher beginnen (Regel zum Dauerauftrag) und einen Mietrückstand ablösen (#1119)
      if (coll === 'payments') await keepingArrears(tx, () => c.remove(tx, id))
      else await c.remove(tx, id, body)
    })
    return true
  })
}

// ---------- Für die Belegbuchung (#170) ----------
//
// Die Buchung legt Positionen an und ändert ihre Beträge **innerhalb ihrer eigenen Transaktion**
// (db/booking.ts). `createEntity` und `updateEntity` öffnen jeweils eine eigene; SQLite kennt
// keine geschachtelte. Deshalb hier dieselbe Verschmelzung, derselbe Wächter und dasselbe Schreiben,
// nur ohne Transaktion: Ein Weg mit eigenen Regeln wäre ein zweiter, der auseinanderläuft.
// `sourceId` (#1027): ein Teil einer nach Tagen geteilten Zeile. Er trägt die Quelle (ein Rumpf setzt sie nie,
// `mergeCostItem`) und geht durch den Wächter der Teile wie beim Aufteilen im Formular (`writeCostItemParts`).
export async function insertCostItemIn(tx: Executor, id: string, body: unknown, hints: { invoiceDate?: string | null; sourceId?: string; heating?: PlannedHeating } = {}): Promise<void> {
  const merged = mergeCostItem(emptyCostItem(id), body)
  const sourced = hints.sourceId === undefined ? merged : { ...merged, sourceId: hints.sourceId }
  // Mit Rechnungsdatum (Belegbuchung) schon hier die Anlage und ihre Heizperiode, damit das Jahr der
  // Zahlung aus dem Beleg kommt; die Schreibprüfung sieht dann die Heizperiode.
  const entity = hints.invoiceDate !== undefined && sourced.heatingPlantId === undefined ? { ...sourced, ...(await defaultHeatingPlant(tx, sourced, hints.invoiceDate, hints.heating)) } : sourced
  // Das Jahr der Zahlung einer Belegbuchung hat die Vorschau genannt; die Frage nach einem Jahr weit neben dem Zeitraum ist beantwortet.
  await guardCostItem(tx, null, entity, hints.heating === undefined ? body : { ...(body as object), confirmTaxYear: true }, hints.sourceId === undefined ? {} : { splitPart: true })
  await costItemCollection.insert(tx, entity)
}

// ---------- Kosten aus einer Tabelle (#1024) ----------

export type CostImportWrite = { body: { invoiceDate?: string | null }; split: boolean }
const invoiceDateOf = (body: unknown): string | null => asNullableFilled(raw(body, 'invoiceDate'))
// Die Teile einer Rechnung über mehrere Zeiträume, wie `saveCostItemSplit` sie schreibt. Das Jahr der Zahlung kommt wie bei der
// Belegbuchung je Teil aus dem Rechnungsdatum; ohne Datum fragt der Wächter danach.
async function importParts(db: Database, body: unknown): Promise<{ base: CostItem; parts: PartWrite[]; preview: SplitPreviewPart[] }> {
  const { base } = await splitBase(db, asText(raw(body, 'propertyId'), ''), body, null)
  const preview = await previewCostItemSplit(db, base.propertyId, body, null)
  const rules = await rulesForProperty(db, base.propertyId)
  const invoiceDate = invoiceDateOf(body)
  const yearOf = (p: SplitPreviewPart): number | null => {
    const period = p.needsTaxYear && base.paidOn === undefined && invoiceDate !== null ? periodOfKey(rules, p.period) : null
    return period === null ? null : paymentYear(period, invoiceDate).year
  }
  const parts = withInputVat(base, preview.map((p) => ({ period: p.period, amountCents: p.amountCents, labor35aCents: p.labor35aCents, description: p.description, taxYear: yearOf(p) })))
  return { base, parts, preview }
}
// Was das Anlegen dieser Position ergäbe, ohne zu schreiben: die Positionen, ein abgeschlossener Zeitraum mit seinem Namen und
// jede Rückfrage, die auch das Formular stellt; sonst die Ablehnung als Satz.
export async function previewCostItem(db: Database, { body, split }: CostImportWrite): Promise<{ items: CostItem[]; closed: string | null; questions: string[] } | { refusal: string }> {
  try {
    if (split) {
      const { base, parts, preview } = await importParts(db, body)
      const items: CostItem[] = []
      for (const part of parts) {
        const item = mergeCostItem(base, partFields(part))
        await guardCostItem(db, null, item, {}, { splitPart: true })
        items.push(item)
      }
      return { items, closed: preview.find((p) => p.closed)?.label ?? null, questions: splitPaidOnQuestions(null, base, preview) }
    }
    const merged = mergeCostItem(emptyCostItem(''), body)
    const labelOf = async (item: CostItem) => {
      const period = periodOfKey(await itemRules(db, item), item.period)
      return period === null ? item.period : periodLabel(period)
    }
    if (await isPeriodClosed(db, merged.propertyId, merged.period)) return { items: [merged], closed: await labelOf(merged), questions: [] }
    const item = { ...merged, ...(await defaultHeatingPlant(db, merged, invoiceDateOf(body))) }
    // Ist die Heizperiode abgeschlossen, legte das Formular die Position ohne Heizanlage an; aus einer Tabelle sähe das niemand
    if (merged.category === HEATING_CATEGORY && item.heatingPlantId === null) {
      const plantId = await plantForNewItem(db, merged)
      const heating = plantId === null ? null : await heatingRulesOf(db, plantId)
      const period = periodOfKey(await rulesForProperty(db, merged.propertyId), merged.period)
      for (const h of plantId !== null && heating?.own && period ? heatingPeriodsEndingIn(heating.rules, period) : []) {
        if (await itemPeriodClosed(db, { heatingPlantId: plantId, propertyId: merged.propertyId, period: h.key })) return { items: [merged], closed: periodLabel(h), questions: [] }
      }
    }
    const questions: string[] = []
    // Der Wächter stellt eine Rückfrage nach der anderen; die Vorschau zeigt alle
    let confirmed: Record<string, unknown> = {}
    for (;;) {
      try {
        await guardCostItem(db, null, item, { ...body, ...confirmed })
        return { items: [item], closed: null, questions }
      } catch (err) {
        const service = err instanceof ServicePeriodQuestion
        if (!service && !(err instanceof PaidOnQuestion) && !(err instanceof TaxYearQuestion)) throw err
        if (confirmed[service ? 'confirmServicePeriod' : 'confirmPaidOn'] === true) throw err
        questions.push(err.message)
        confirmed = { ...confirmed, ...(service ? { confirmServicePeriod: true } : { confirmPaidOn: true, confirmTaxYear: true }) }
      }
    }
  } catch (err) {
    // Jede Ablehnung mit Satz trägt einen Status (die Klassen oben); alles andere ist ein Fehler und kracht
    if (err instanceof Error && 'status' in err && (err.status === 400 || err.status === 409)) return { refusal: err.message }
    throw err
  }
}
// Alle in einer Transaktion und einem Eintrag im Verlauf, ganz oder gar nicht; je Position dieselbe Verschmelzung und derselbe
// Wächter wie beim Anlegen und beim Aufteilen.
export async function insertCostItems(db: Database, writes: readonly CostImportWrite[], newId: () => string, title: string): Promise<void> {
  // Gelesen wird vor der Transaktion, wie in `saveCostItemSplit`
  const ready: { body: CostImportWrite['body']; split: Awaited<ReturnType<typeof importParts>> | null }[] = []
  for (const w of writes) ready.push({ body: w.body, split: w.split ? await importParts(db, w.body) : null })
  await db.transaction(async (tx) => {
    for (const { body, split } of ready) {
      if (split === null) await insertCostItemIn(tx, newId(), body, { invoiceDate: invoiceDateOf(body) })
      else {
        const sourceId = newId()
        await insertCostSource(tx, split.base.propertyId, sourceId)
        await writeCostItemParts(tx, split.base, split.parts, newId, null, { splitPart: true }, sourceId)
      }
    }
    if (writes.length > 0) await retitleCurrentGroup(tx, title)
  })
}

// #317: die angekündigte Anpassung als Stufe der Staffel, innerhalb der Transaktion der Route, mit derselben
// Verschmelzung und demselben Wächter wie `PUT /api/tenancies/:id`.
export async function patchTenancyIn(tx: Executor, current: Tenancy, body: unknown): Promise<void> {
  // Die Aufrufer rechnen mit dem bereinigten Stand; was sie nicht ändern, bleibt, wie es gespeichert ist (#1374)
  const stored = (await readTenancies(tx)).find((t) => t.id === current.id)
  const before = asStored('tenancies', stored, current)
  const entity = asStored('tenancies', stored, mergeTenancy(before, body))
  await guardTenancy(tx, before, entity, body)
  await tenancyCollection.replace(tx, entity)
}

// Die Position, wie sie gespeichert ist, nur wenn einer ihrer Tage krumm ist; sonst gibt es nichts zu bewahren
async function storedCostItem(tx: Executor, id: string): Promise<CostItem | undefined> {
  const [row] = await tx.select({ a: costItems.serviceFrom, b: costItems.serviceTo, c: costItems.paidOn, d: costItems.invoiceDate, e: costItemSmallRepair.repairedOn }).from(costItems)
    .leftJoin(costItemSmallRepair, eq(costItemSmallRepair.costItemId, costItems.id)).where(eq(costItems.id, id))
  return row === undefined || Object.values(row).every((day) => day === null || isCalendarDay(day)) ? undefined : (await readCostItems(tx)).find((c) => c.id === id)
}
export async function patchCostItemIn(tx: Executor, read: CostItem, body: unknown): Promise<void> {
  // Wie bei `patchTenancyIn`
  const current = asStored('costItems', await storedCostItem(tx, read.id), read)
  const entity = mergeCostItem(current, body)
  await guardCostItem(tx, current, entity, body)
  await costItemCollection.replace(tx, entity)
  await syncSourceSpread(tx, current, entity)
  await syncSourceCommercialShare(tx, current, entity, body)
}

// ---------- Eine Rechnung aufteilen (#208, Entwurf 3.4) ----------

// Eine Quelle für die Teile einer aufgeteilten Rechnung (#455), heute nur nach Tagen. Ohne Transaktion, der Aufrufer
// schreibt die Teile im selben Vorgang.
export async function insertCostSource(tx: Executor, propertyId: string, id: string): Promise<void> {
  await tx.insert(costSources).values({ id, propertyId, rule: 'days' })
}

// Gebuchte Zeilen einer Belegauswertung an einem Teil, der gelöscht wird, wandern zu einem übrigen Teil derselben Quelle
// (#1027), wie beim Wechsel des Rhythmus (`rewriteCostItemFamily`): Mit `SET NULL` stünde der Beleg sonst wieder offen im
// Eingang, obwohl die übrigen Teile der Rechnung in den Kosten stehen, und ließe sich ein zweites Mal buchen (#184). Erst
// mit dem letzten Teil ist die Zeile wieder offen.
// Erbe ist der Teil im Zeitraum des gelöschten mit dem größten Betrag, sonst der zeitlich nächste, bei Gleichstand der
// frühere (Durchsicht S2b): Der früheste Teil zöge die übrigen Zeilen des Belegs sonst in einen fernen Zeitraum.
async function moveBookedLines(tx: Executor, id: string, sourceId: string): Promise<void> {
  const [gone] = await tx.select({ period: costItems.period }).from(costItems).where(eq(costItems.id, id))
  const siblings = await tx.select({ id: costItems.id, period: costItems.period, amountCents: costItems.amountCents }).from(costItems)
    .where(and(eq(costItems.sourceId, sourceId), ne(costItems.id, id)))
  const month = (key: string): number => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7))
  const at = gone === undefined ? 0 : month(gone.period)
  const heir = [...siblings].sort((x, y) => Math.abs(month(x.period) - at) - Math.abs(month(y.period) - at)
    || Math.abs(y.amountCents) - Math.abs(x.amountCents) || compareText(x.period, y.period) || compareText(x.id, y.id))[0]
  if (heir !== undefined) await tx.update(assessmentLines).set({ costItemId: heir.id }).where(eq(assessmentLines.costItemId, id))
}

// Löscht eine Quelle, auf die keine Position mehr zeigt (#455, Invariante 3). Eine mit Teilen bleibt.
export async function dropEmptySource(tx: Executor, sourceId: string | undefined): Promise<void> {
  if (sourceId === undefined) return
  const [rest] = await tx.select({ n: count() }).from(costItems).where(eq(costItems.sourceId, sourceId))
  if ((rest?.n ?? 0) === 0) await tx.delete(costSources).where(eq(costSources.id, sourceId))
}

// `inputVat` (#316, I8): die enthaltene Umsatzsteuer des Teils (`splitInputVatParts`); ohne bleibt die der Vorlage, was
// nur richtig ist, wenn der Teil die ganze Rechnung trägt (Umzug in einen anderen Zeitraum).
export type PartWrite = { period: PeriodKey; amountCents: number; labor35aCents: number | null; description: string; taxYear: number | null; inputVat?: InputVatPart }
const partFields = (part: PartWrite) => ({
  period: part.period, amountCents: part.amountCents, labor35aCents: part.labor35aCents, description: part.description, taxYear: part.taxYear,
  ...(part.inputVat === undefined ? {} : { inputVatCents: part.inputVat.inputVatCents, inputVatByRate: part.inputVat.inputVatByRate }),
})
// Die Teile mit ihrem Anteil an der Steuer der Rechnung `vat`.
export const withInputVat = <T extends Omit<PartWrite, 'inputVat'>>(vat: Pick<CostItem, 'inputVatCents' | 'inputVatByRate'>, parts: readonly T[]): (T & { inputVat: InputVatPart })[] => {
  const shares = splitInputVatParts({ inputVatCents: vat.inputVatCents ?? null, inputVatByRate: vat.inputVatByRate ?? null }, parts.map((p) => p.amountCents))
  return parts.map((p, i) => ({ ...p, inputVat: shares[i] ?? { inputVatCents: null, inputVatByRate: null } }))
}

// Schreibt die Teile einer Rechnung durch dieselbe Verschmelzung, denselben Wächter und dasselbe
// Schreiben wie das gewöhnliche Anlegen; `base` gibt alles Übrige (Schlüssel, Anteile, Beleg).
// `keepId`: Die Kennung bleibt am Teil dieses Zeitraums, sonst am ersten. Ohne Transaktion, denn
// beide Aufrufer (Aufteilen, Wechsel des Rhythmus) laufen schon in einer. `sourceId` (#455): die Quelle, die jeder Teil
// trägt; `null` lässt die von `base`. Ein Rumpf setzt sie nie (`mergeCostItem`), deshalb hier ausdrücklich.
export async function writeCostItemParts(tx: Executor, base: CostItem, parts: readonly PartWrite[], newId: () => string, keepId: string | null, guardOptions: CostItemGuardOptions = { splitPart: true }, sourceId: string | null = null): Promise<string[]> {
  const keepAt = Math.max(0, parts.findIndex((p) => p.period === base.period))
  const written: string[] = []
  for (const [i, part] of parts.entries()) {
    const id = keepId !== null && i === keepAt ? keepId : newId()
    const merged = mergeCostItem(keepId !== null && i === keepAt ? base : { ...base, id }, partFields(part))
    const entity = sourceId === null ? merged : { ...merged, sourceId }
    await guardCostItem(tx, keepId !== null && i === keepAt ? base : null, entity, {}, guardOptions)
    if (keepId !== null && i === keepAt) await costItemCollection.replace(tx, entity)
    else await costItemCollection.insert(tx, entity)
    written.push(id)
  }
  await giveFinancing(tx, written, await financingOf(tx, [base.id]))
  return written
}

// Schreibt eine aufgeteilte Rechnung neu (Nachprüfung von #226, 2): `members` sind ihre bisherigen
// Teile, `parts` die neuen. Ein Teil behält die Kennung des bisherigen Teils desselben Zeitraums,
// sonst die eines übrigen; was übrig bleibt, wird gelöscht. Vorher wandern die gebuchten Zeilen
// einer Belegauswertung und der Beleg auf einen verbleibenden Teil derselben Rechnung: Mit
// `SET NULL` stünde die schon gebuchte Rechnung sonst wieder offen im Posteingang und ließe sich ein
// zweites Mal buchen (#184). Ohne Transaktion, der Aufrufer läuft in einer. `heirs` (#455): stehende Teile derselben
// Quelle, zu denen Teile zusammengefasst werden; der erste übernimmt Belegzeilen und Beleg, wenn kein neuer Teil bleibt.
export async function rewriteCostItemFamily(tx: Executor, members: readonly CostItem[], parts: readonly PartWrite[], newId: () => string, guardOptions: CostItemGuardOptions = { splitPart: true }, heirs: readonly CostItem[] = []): Promise<string[]> {
  const heir = heirs[0]
  const first = members[0]
  if (first === undefined) return []
  const unused = [...members]
  const take = (m: CostItem | undefined): CostItem | undefined => {
    if (m !== undefined) unused.splice(unused.indexOf(m), 1)
    return m
  }
  const exact = parts.map((p) => take(unused.find((m) => m.period === p.period)))
  const chosen = exact.map((m) => m ?? take(unused[0]))
  // Die Zuordnung zur Finanzierung (#1148): Neue und zusammengelegte Teile bekommen die der Rechnung. Widersprechen sich die
  // Teile, entscheidet das der Vermieter: Sonst ginge eine still verloren, oder, bei gleicher Zahl der Teile, ein Betrag wechselte
  // still die Zuordnung, denn sie hängt an der Kennung. Bleibt jeder Teil, wie er ist, stört der Widerspruch nicht.
  const financing = await financingOf(tx, [...members, ...heirs].map((m) => m.id))
  if (financing === 'conflict' && (unused.length > 0 || parts.some((p, i) => p.period !== chosen[i]?.period || p.amountCents !== chosen[i]?.amountCents))) {
    throw new PeriodConflict(`Die Teile von „${first.description}“ sind der Finanzierung verschieden zugeordnet, und der Wechsel würde sie neu aufteilen oder zusammenlegen. Ordnen Sie sie zuerst gleich zu, an der Kostenposition unter „Finanzierung“. Gespeichert wurde nichts.`)
  }
  const written: string[] = []
  for (const [i, part] of parts.entries()) {
    const fields = partFields(part)
    const member = chosen[i]
    if (member !== undefined) {
      const entity = mergeCostItem(member, fields)
      await guardCostItem(tx, member, entity, {}, guardOptions)
      await costItemCollection.replace(tx, entity)
      written.push(member.id)
    } else {
      const id = newId()
      const entity = mergeCostItem({ ...first, id }, fields)
      await guardCostItem(tx, null, entity, {}, guardOptions)
      await costItemCollection.insert(tx, entity)
      written.push(id)
    }
  }
  const keep = chosen.find((m) => m !== undefined) ?? heir
  // Die Notizen, die `keep` schon trägt (#703, Durchsicht H3): seine eigene als Ganzes und jede angehängte. Erkannt wird
  // eine Notiz nur, wenn sie genau so schon dasteht, nicht weil sie einem Absatz einer anderen gleicht.
  let keptNotes: Set<string> | undefined
  for (const m of unused) {
    const booked = await tx.select({ idx: assessmentLines.idx }).from(assessmentLines).where(eq(assessmentLines.costItemId, m.id))
    if (keep === undefined && (booked.length > 0 || m.invoiceFile !== undefined)) {
      throw new PeriodConflict(`An „${m.description}“ hängen ein Beleg oder gebuchte Zeilen einer Belegauswertung, und nach dem Wechsel bliebe kein Teil dieser Rechnung, der sie übernehmen könnte. Gespeichert wurde nichts.`)
    }
    if (keep !== undefined) {
      await tx.update(assessmentLines).set({ costItemId: keep.id }).where(eq(assessmentLines.costItemId, m.id))
      if (m.invoiceFile !== undefined && keep.invoiceFile === undefined) await tx.update(costItems).set({ invoiceFile: m.invoiceFile }).where(eq(costItems.id, keep.id))
      // Die Notiz (#703) geht nicht verloren: Hat der bleibende Teil keine, bekommt er die des wegfallenden; tragen beide
      // verschiedene, stehen beide da, die des bleibenden zuerst (nicht gekürzt, auch über `COST_NOTE_MAX`: Kürzen hieße
      // verlieren; die Grenze prüft erst ein Speichern, das die Notiz ändert, siehe `mergeCostItem`). Gelesen wird der Stand
      // der Datenbank, denn `keep` kann aus einer früheren Runde dieser Schleife schon eine bekommen haben.
      if (m.note !== undefined) {
        const [row] = await tx.select({ note: costItems.note }).from(costItems).where(eq(costItems.id, keep.id))
        const kept = row?.note ?? null
        keptNotes ??= new Set(kept === null ? [] : [kept])
        if (!keptNotes.has(m.note)) {
          keptNotes.add(m.note)
          await tx.update(costItems).set({ note: kept === null ? m.note : `${kept}\n\n${m.note}` }).where(eq(costItems.id, keep.id))
        }
      }
      // Durchsicht von PR 2 zu #455, I1: Ein Abzug beim Betriebsstrom, der noch auf den gelöschten Teil zeigt, wandert
      // vorläufig zum verbleibenden; den Teil seines Zeitraums setzt danach `settleOperatingPowerLinks`. Sonst lehnte
      // das Löschen ab, obwohl der Abzug seiner Rechnung im selben Wechsel folgt.
      await tx.update(costItems).set({ operatingPowerGeneralId: keep.id }).where(eq(costItems.operatingPowerGeneralId, m.id))
    }
    await costItemCollection.remove(tx, m.id)
  }
  await giveFinancing(tx, [...written, ...heirs.map((h) => h.id)], financing)
  // Die Art der Arbeitskosten (#698) gilt für die ganze Rechnung: Fehlt sie am bleibenden Teil, kommt die der
  // wegfallenden; widersprechen sie sich, gilt sie als nicht angegeben, statt still einer der beiden zu folgen.
  const kinds = [...new Set([keep, ...unused].flatMap((m) => m?.labor35aKind ?? []))]
  const kind = kinds.length === 1 ? kinds[0] : undefined
  if (keep !== undefined && unused.length > 0 && kind !== keep.labor35aKind) await tx.update(costItems).set({ labor35aKind: kind ?? null }).where(eq(costItems.id, keep.id))
  return written
}

// Die Rechnung, wie sie aufgeteilt würde: aus der gespeicherten Position (`currentId`) und dem
// Rumpf, sonst aus dem Rumpf allein. Das Objekt kommt bei einer vorhandenen Position von ihr.
async function splitBase(db: Database, propertyId: string | null, body: unknown, currentId: string | null): Promise<{ base: CostItem; from: string; to: string }> {
  const current = currentId === null ? undefined : (await readCostItems(db)).find((c) => c.id === currentId)
  if (currentId !== null && !current) throw new PeriodError('Diese Kostenposition gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
  // Ein schon aufgeteilter Teil ist nicht die ganze Rechnung (Durchsicht von #226, C1): Ihn noch
  // einmal aufzuteilen, verteilte seinen Anteil ein zweites Mal über beide Zeiträume.
  if (current && (current.sourceId !== undefined || isSplitPart(await rulesForProperty(db, current.propertyId), current))) throw new PeriodError(splitPartMessage(current))
  const base = mergeCostItem(current ?? emptyCostItem(currentId ?? SPLIT_TIE), current ? body : { ...Object(body), propertyId })
  if (base.category === HEATING_CATEGORY) {
    throw new PeriodError('Heizkosten teilt Mietfuchs nicht nach Tagen auf: Sie müssen den Verbrauch im Abrechnungszeitraum abbilden (BGH VIII ZR 156/11).')
  }
  if (base.serviceFrom === undefined || base.serviceTo === undefined || !isCalendarDay(base.serviceFrom) || !isCalendarDay(base.serviceTo) || base.serviceFrom > base.serviceTo) {
    throw new PeriodError(`Zum Aufteilen braucht „${base.description}“ einen Leistungszeitraum mit Beginn und Ende.`)
  }
  return { base, from: base.serviceFrom, to: base.serviceTo }
}

export async function previewCostItemSplit(db: Database, propertyId: string | null, body: unknown, currentId: string | null): Promise<SplitPreviewPart[]> {
  const { base, from, to } = await splitBase(db, propertyId, body, currentId)
  const rules = await rulesForProperty(db, base.propertyId)
  const closed = new Set((await readClosedSettlements(db)).filter((c) => c.propertyId === base.propertyId).map((c) => c.period))
  const parts = splitByService(rules, { ...base, serviceFrom: from, serviceTo: to })
  // Einzelbeträge teilt Mietfuchs nicht nach Tagen (#454). Abgelehnt wird erst, was wirklich geteilt würde: Das Formular
  // fragt die Vorschau bei jedem Leistungszeitraum, auch bei einem in einem einzigen Zeitraum (Durchsicht, Befund 1).
  const blocker = parts.length > 1 ? splitBlocker(base) : null
  if (blocker !== null) throw new PeriodError(blocker)
  return parts.map((p) => ({
    period: p.period.key,
    label: periodLabel(p.period),
    days: p.days,
    amountCents: p.amountCents,
    labor35aCents: p.labor35aCents,
    description: p.description,
    needsTaxYear: spansTwoYears(p.period),
    closed: closed.has(p.period.key),
    startYear: Number(p.period.from.slice(0, 4)),
    endYear: Number(p.period.to.slice(0, 4)),
  }))
}

// Speichert eine Rechnung als ihre Teile, in einer Transaktion: alle oder keiner. Ein Teil in
// einem abgeschlossenen Zeitraum lehnt ab (409), bevor etwas geschrieben ist. Das Jahr der Zahlung
// des Rumpfes gilt für jeden Teil über zwei Kalenderjahre; ein Teil in einem Kalenderjahr hat
// keines (Entwurf 3.10). Gelesen wird vor der Transaktion: Die Lesefunktionen aus read.ts nehmen
// die Verbindung und keine Transaktion, und die Schlange in open.ts lässt zwischen Lesen und
// Schreiben keine andere Anfrage herein.
export async function saveCostItemSplit(db: Database, propertyId: string | null, body: unknown, currentId: string | null, newId: () => string): Promise<CostItem[]> {
  const parts = await previewCostItemSplit(db, propertyId, body, currentId)
  if (parts.length < 2) throw new PeriodError('Diese Rechnung liegt in einem einzigen Abrechnungszeitraum; speichern Sie sie bitte gewöhnlich.')
  const zu = parts.find((p) => p.closed)
  if (zu) throw new PeriodConflict(`Die Abrechnung ${zu.label} ist abgeschlossen und bleibt, wie sie verschickt wurde. Öffnen Sie sie wieder, wenn die Rechnung anteilig hinein soll.`)
  const { base } = await splitBase(db, propertyId, body, currentId)
  // Das Zahlungsdatum gilt für die ganze Rechnung, also für jeden Teil (#255 PR 3); gefragt wird einmal, mit den Sätzen
  // aller Teile, bevor etwas geschrieben ist, und mit derselben Regel wie das Formular (`splitPaidOnQuestions`). Der
  // Wächter der Teile fragt danach nicht mehr (`splitPart`).
  const current = currentId === null ? null : (await readCostItems(db)).find((c) => c.id === currentId) ?? null
  // Das offene Formular kennt einen älteren Stand (`requireUnchanged`): Aufteilen ersetzte ihn sonst ebenso still.
  if (current !== null) requireUnchanged(RECORD_NAMES.costItems({ ...current }), current, null, body)
  // Das Jahr der Zahlung eines Teils: über zwei Kalenderjahre das des Rumpfes; mit Verteilung an jedem Teil, sonst
  // begänne jeder Teil seine Verteilung in einem anderen Jahr (Durchsicht des Zweigs, S6a).
  const partTaxYear = (p: { needsTaxYear: boolean }): number | null => (p.needsTaxYear || base.spreadYears !== undefined ? base.taxYear ?? null : null)
  const paidOn = raw(body, 'confirmPaidOn') === true ? [] : splitPaidOnQuestions(current, base, parts)
  // Ebenso das Jahr der Zahlung (#478, Durchsicht Befund 2): Es gilt für jeden Teil über zwei Kalenderjahre, gefragt wird
  // einmal mit den Sätzen aller Teile, wenn es außerhalb der üblichen Spanne eines Teils liegt.
  const taxYear = raw(body, 'confirmTaxYear') === true ? [] : parts.filter((p) => p.needsTaxYear).flatMap((p) =>
    taxYearQuestions(current !== null && current.period === p.period ? current : null, { taxYear: base.taxYear ?? null, period: p.period }, p))
  // Die Verteilung nach § 82b EStDV (#262, E-9): Ändert das Aufteilen einer gespeicherten Position die Wahl, wird einmal
  // gefragt; die Teile tragen sie danach alle (`spreadYears: 'same'`), ihr Wächter fragt nicht mehr (`splitPart`). Kann
  // ein Teil sie nicht tragen (Gutschrift, ein Teil ohne Betrag), wird vor der Rückfrage abgelehnt (Durchsicht S2).
  if (base.spreadYears !== undefined) {
    const blocked = parts.find((p) => !allowsSpread({ ...base, amountCents: p.amountCents }))
    if (blocked !== undefined) throw new PeriodError(spreadRefusal({ ...base, amountCents: blocked.amountCents }))
    // Eine Rechnung, ein Jahr des Beginns (Integrationsdurchsicht 0.14, S1), mit dem Datum und dem Jahr der Zahlung, wie
    // die Teile sie tragen werden.
    const refusal = spreadPartsRefusal(base.description, parts.map((p) => ({ period: p.period, paidOn: base.paidOn ?? null, taxYear: partTaxYear(p) })))
    if (refusal !== null) throw new PeriodError(refusal)
  }
  const spread = current === null || raw(body, 'confirmSpread') === true ? [] : spreadQuestions(current, base, [], await spreadRestYearOf(db, current.propertyId))
  // Alle in einer Rückfrage (Durchsicht S1).
  askOnce({ paidOn, taxYear, spread })
  const ids = await db.transaction(async (tx) => {
    // Die Quelle entsteht vor den Teilen, die auf sie zeigen (Fremdschlüssel), und fällt mit einer Ablehnung weg.
    const sourceId = newId()
    await insertCostSource(tx, base.propertyId, sourceId)
    const written = await writeCostItemParts(tx, base, withInputVat(base, parts.map((p) => ({
      period: p.period, amountCents: p.amountCents, labor35aCents: p.labor35aCents, description: p.description,
      taxYear: partTaxYear(p),
    }))), newId, currentId, { splitPart: true }, sourceId)
    return written
  })
  const all = await readCostItems(db)
  return ids.map((id) => all.find((c) => c.id === id)).filter((c): c is CostItem => c !== undefined)
}

// ---------- Der Mieterwechsel (#150) ----------
//
// **Alles oder nichts.** Der Assistent in Stammdaten.tsx schickte drei Anfragen nacheinander:
// altes Mietverhältnis beenden, Zwischenablesungen anlegen, Nachmieter anlegen. Lehnte der
// Server den dritten Schritt ab (etwa eine negative Vorauszahlung an der Prüfbedingung), standen
// die ersten beiden schon da, und ein zweiter Versuch legte die Ablesungen doppelt an. Hier läuft
// der ganze Wechsel in einer Transaktion, und zwar durch dieselben Verschmelzungen, Wächter und
// Einfügungen wie die einzelnen Routen: Ein Mietverhältnis, das beim Wechsel anders gelesen
// würde als beim gewöhnlichen Anlegen, wäre ein zweiter Weg mit eigenen Regeln.
//
// **Geprüft wird vorher, was die Datenbank nicht prüfen kann**: dass der Auszug nach dem Einzug
// und der Einzug des Nachmieters nach dem Auszug liegt, dass jeder Stand eine Zahl ist und dass
// jeder Zähler zur Wohnung gehört oder der Hauptzähler desselben Objekts ist. Der Nachmieter zieht
// immer in dieselbe Wohnung; eine andere Kennung im Rumpf ist ein Fehler und kein Umzug.
//
// **Nur ein offenes Mietverhältnis wird gewechselt.** Ein zweimal abgeschickter Wechsel trifft
// sonst ein schon beendetes und legt Ablesungen und Nachmieter ein zweites Mal an.

// Eine Ablehnung mit einer Meldung für den Nutzer; die Fehlerbehandlung in index.ts gibt sie
// unverändert weiter.
export class TenantChangeError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export type TenantChange = { ended: Tenancy, newTenancy: Tenancy | null, readings: Reading[] }

// „2025-06-30“ als „30.06.2025“, für Meldungen an den Nutzer.
function isoToGerman(iso: string): string {
  return iso.split('-').reverse().join('.')
}

// Neue Anschrift, E-Mail und Telefon des ausziehenden Mieters (#229), alles freiwillig und in den Feldern, die das
// Mietverhältnis schon hat. Nur, was mitkommt, ändert sich (wie bei `PUT`); leer entfernt die Angabe. Die Anschrift ist
// eine Zeile wie die des Vermieters (Umbrüche werden „, “), höchstens 200 Zeichen.
const CONTACT_FIELDS = [
  ['correspondenceAddress', 'Die neue Anschrift'], ['email', 'Die E-Mail-Adresse'], ['phone', 'Die Telefonnummer'],
] as const
function departingContact(input: unknown): Partial<Record<(typeof CONTACT_FIELDS)[number][0], string | undefined>> {
  if (input === undefined || input === null) return {}
  if (!isObject(input)) throw new TenantChangeError(400, 'Die Angaben zur Erreichbarkeit des bisherigen Mieters sind unlesbar.')
  const out: Partial<Record<(typeof CONTACT_FIELDS)[number][0], string | undefined>> = {}
  for (const [key, label] of CONTACT_FIELDS) {
    if (!has(input, key)) continue
    const value = raw(input, key)
    if (value !== null && typeof value !== 'string') throw new TenantChangeError(400, `${label} des bisherigen Mieters ist kein Text.`)
    const line = (value ?? '').trim().replace(/\s*\n\s*/g, ', ')
    if (line.length > LETTER_LINE_MAX) throw new TenantChangeError(400, `${label} des bisherigen Mieters ist zu lang (höchstens ${LETTER_LINE_MAX} Zeichen).`)
    out[key] = line === '' ? undefined : line
  }
  return out
}

// `null`, wenn es das Mietverhältnis nicht gibt; die Route macht daraus ihre 404.
// **Heizung PR 10 (Entwurf 3.5, 11.4):** Eine Ablesung darf ein eigenes Datum tragen, wenn sie neben
// dem Auszug liegt (Brunata erfasst Wechsel- und Ablesedatum getrennt); gerechnet wird mit dem Wert,
// wie er ist. Gibt es keine Zwischenablesung, sagt `interimGap`, ob sie nicht möglich war oder nicht
// durchgeführt wurde (§ 9b Abs. 3); gespeichert für die Grenze am Auszugstag.
export async function changeTenant(
  db: Database, propertyId: string, tenancyId: string, body: unknown, nextId: () => string,
): Promise<TenantChange | null> {
  const current = (await readTenancies(db)).find((t) => t.id === tenancyId)
  if (!current) return null
  const wohnung = (await db.select({ propertyId: units.propertyId }).from(units).where(eq(units.id, current.unitId)))[0]
  if (wohnung?.propertyId !== propertyId) {
    throw new CrossPropertyError(
      `Das Mietverhältnis „${current.tenantName}“ gehört nicht zu Objekt ${await propertyName(db, propertyId)}. ` +
        'Bitte laden Sie die Seite neu.',
    )
  }
  if (current.end !== null) {
    throw new TenantChangeError(409,
      `Das Mietverhältnis „${current.tenantName}“ ist bereits zum ${isoToGerman(current.end)} beendet. Der Mieterwechsel ist ` +
        'vermutlich schon gespeichert; bitte laden Sie die Seite neu.')
  }

  const end = raw(body, 'end')
  // Ohne lesbaren Einzug lässt sich nichts vergleichen; ihn nennt die Abrechnung als Fehler
  if (!isCalendarDay(end) || end < (readDay(current.start) ?? '')) {
    throw new TenantChangeError(400, 'Bitte ein gültiges Auszugsdatum angeben, das nicht vor dem Einzug liegt.')
  }

  // Die Zwischenablesungen: je Zähler höchstens eine, nur Zähler der Wohnung und Hauptzähler.
  const zaehler = (await readMeters(db)).filter((m) => m.propertyId === propertyId)
  const angaben = raw(body, 'readings') ?? []
  if (!Array.isArray(angaben)) throw new TenantChangeError(400, 'Die Zwischenablesungen fehlen oder sind unlesbar.')
  const gesehen = new Set<string>()
  const ablesungen: Reading[] = []
  for (const angabe of angaben) {
    const meterId = raw(angabe, 'meterId')
    const meter = zaehler.find((m) => m.id === meterId)
    if (!meter || (meter.unitId !== null && meter.unitId !== current.unitId)) {
      throw new TenantChangeError(400,
        'Ein Zähler der Zwischenablesung gehört nicht zu dieser Wohnung oder zu diesem Objekt. Bitte laden Sie die Seite neu.')
    }
    const value = asOptionalNumber(raw(angabe, 'value'))
    if (value === undefined) throw new TenantChangeError(400, `Der Zählerstand für „${meter.name}“ ist keine gültige Zahl.`)
    if (gesehen.has(meter.id)) throw new TenantChangeError(400, `Für den Zähler „${meter.name}“ stehen zwei Stände da.`)
    gesehen.add(meter.id)
    const lowValue = raw(angabe, 'lowValue')
    const datum = raw(angabe, 'date')
    if (datum !== undefined && datum !== null && !isCalendarDay(datum)) {
      throw new TenantChangeError(400, `Das Ablesedatum für „${meter.name}“ ist kein Datum. Bitte wählen Sie es im Kalender.`)
    }
    ablesungen.push(mergeReading(emptyReading(nextId()), {
      meterId: meter.id, date: typeof datum === 'string' ? datum : end, value, ...(lowValue != null ? { lowValue } : {}), note: `Zwischenablesung Mieterwechsel ${current.tenantName}`, interimFor: end,
    }))
  }
  // Keine Zwischenablesung: nicht möglich oder nicht durchgeführt (Heizung PR 10, Abweichung 8).
  const lueckeRumpf = raw(body, 'interimGap')
  let luecke: { status: InterimGapStatus; reason: string } | null = null
  if (lueckeRumpf !== null && lueckeRumpf !== undefined) {
    const s = oneOfOrUndefined(INTERIM_GAP_STATUS, raw(lueckeRumpf, 'status'))
    if (s === undefined) throw new TenantChangeError(400, 'Bitte wählen Sie, ob die Zwischenablesung nicht möglich war oder nicht durchgeführt wurde.')
    const grund = raw(lueckeRumpf, 'reason')
    luecke = { status: s, reason: typeof grund === 'string' ? grund.trim() : '' }
    // Durchsicht von #239, I3: „nicht möglich“ nur mit Grund.
    if (s === 'impossible' && luecke.reason === '') throw new TenantChangeError(400, 'Bitte nennen Sie den Grund für die Teilung nach § 9b Abs. 3 HeizkostenV, also warum die Zwischenablesung nicht möglich war; er steht in der Abrechnung.')
  }

  // Der Nachmieter, oder Leerstand.
  const nachmieterRumpf = raw(body, 'newTenancy')
  let nachmieter: Tenancy | null = null
  if (nachmieterRumpf !== null && nachmieterRumpf !== undefined) {
    if (!isObject(nachmieterRumpf)) throw new TenantChangeError(400, 'Die Angaben zum neuen Mietverhältnis sind unlesbar.')
    if (has(nachmieterRumpf, 'unitId') && raw(nachmieterRumpf, 'unitId') !== current.unitId) {
      throw new CrossPropertyError('Beim Mieterwechsel zieht der neue Mieter in dieselbe Wohnung. Bitte laden Sie die Seite neu.')
    }
    // Die Angaben zur Umsatzsteuer gehören zum Vertrag des Vormieters (#316, Stelle 58): Der Nachmieter beginnt ohne sie,
    // auch wenn ein Formular sie mitschickt; sie werden für ihn neu beantwortet.
    const { vat: _vat, vatConfirmations: _confirmations, prepaymentInvoiced: _invoiced, ...ohneSteuer } = Object(nachmieterRumpf) as Record<string, unknown>
    nachmieter = mergeTenancy(emptyTenancy(nextId()), { ...ohneSteuer, unitId: current.unitId, end: null })
    if (!isCalendarDay(nachmieter.start) || nachmieter.start <= end) {
      throw new TenantChangeError(400, 'Der Einzug des neuen Mieters muss ein gültiges Datum nach dem Auszug sein.')
    }
  }

  const beendet = mergeTenancy(current, { end, ...departingContact(raw(body, 'contact')) })
  await db.transaction(async (tx) => {
    await guardTenancy(tx, current, beendet, { end })
    await keepingArrears(tx, () => tenancyCollection.replace(tx, beendet))
    for (const ablesung of ablesungen) {
      try {
        await guardTariffs(tx, null, ablesung)
      } catch (e) {
        // Mehrere Zähler in einem Formular: Der Satz nennt den gemeinten
        if (e instanceof HeatingError) throw new TenantChangeError(400, `${zaehler.find((m) => m.id === ablesung.meterId)?.name ?? 'Zähler'}: ${e.message}`)
        throw e
      }
      await readingCollection.insert(tx, ablesung)
    }
    if (luecke) {
      await tx.delete(interimReadingGaps).where(and(eq(interimReadingGaps.unitId, current.unitId), eq(interimReadingGaps.date, end)))
      await tx.insert(interimReadingGaps).values({ unitId: current.unitId, date: end, status: luecke.status, reason: luecke.reason })
    }
    if (nachmieter) {
      await guardTenancy(tx, null, nachmieter, nachmieterRumpf)
      await tenancyCollection.insert(tx, nachmieter)
    }
  })

  // Zurück kommt, was in der Datenbank steht, wie beim Anlegen.
  const mietverhaeltnisse = await readTenancies(db)
  const gelesen = (id: string): Tenancy => {
    const t = mietverhaeltnisse.find((eintrag) => eintrag.id === id)
    if (!t) throw new Error('Das Mietverhältnis ist nach dem Mieterwechsel nicht auffindbar.')
    return t
  }
  const neueIds = new Set(ablesungen.map((r) => r.id))
  return {
    ended: gelesen(current.id),
    newTenancy: nachmieter ? gelesen(nachmieter.id) : null,
    readings: (await readReadings(db)).filter((r) => neueIds.has(r.id)),
  }
}

// ---------- Die Einstellungen ----------

// Sie sind genau eine Zeile, dazu bis zu zwei für die KI-Plätze; die Prüfbedingung des Schemas
// sagt es. Geschrieben wird deshalb nicht Feld für Feld, sondern die Zeile als Ganzes ersetzt.
// Gebaut wird sie mit derselben Funktion wie beim Umstieg (db/write.ts): Zwei Fassungen liefen
// auseinander, sobald jemand ein Feld ergänzt, und gemerkt hätte man es erst daran, dass eine
// Einstellung nach dem Umstieg anders dasteht als nach dem Speichern.
export async function writeSettings(db: Database, settingsToStore: MigratedSettings): Promise<void> {
  await db.transaction((tx) => writeSettingsIn(tx, settingsToStore))
}

// Dasselbe innerhalb einer Transaktion des Aufrufers (Anschreiben, #415: Vorlage und Vorgabe der
// Anpassung in einem Vorgang).
export async function writeSettingsIn(tx: Executor, settingsToStore: MigratedSettings): Promise<void> {
  await tx.delete(aiSlots)
  await tx.delete(settings)
  await tx.insert(settings).values(settingsRow(settingsToStore))
  await tx.insert(aiSlots).values(aiSlotRows(settingsToStore.ai))
  // Umsatzsteuer (#316): der Status des Vermieters ab Tag, ganz ersetzt wie jede Staffel.
  await writeLandlordVatStatus(tx, settingsToStore.vatStatus ?? [])
}

// ---------- Die abgeschlossene Abrechnung ----------
//
// Sie ist keine gewöhnliche Sammlung, deshalb eigene Vorgänge und keine Verschmelzung: Angelegt
// wird sie nicht mit einem beliebigen Rumpf, sondern mit dem Berechnungsstand, den der Server
// selbst gerade gerechnet hat. Der eingefrorene Stand bleibt dabei JSON, siehe die Begründung am
// Schema: Er ist ein Archivstück, das wortgleich erhalten bleiben soll, auch wenn spätere
// Versionen anders rechnen.

// Immer je Objekt und Zeitraum (#92, #208): Vorher genügte das Jahr, und mit einem zweiten Objekt
// hätten Versanddatum und Wiederöffnen die Abrechnung des falschen Hauses getroffen.
export async function findClosedSettlement(db: Database, propertyId: string, period: PeriodKey): Promise<StoredClosedSettlement | undefined> {
  return (await readClosedSettlements(db)).find((eintrag) => eintrag.propertyId === propertyId && eintrag.period === period)
}

const closedOf = (propertyId: string, period: PeriodKey) =>
  and(eq(closedSettlements.propertyId, propertyId), eq(closedSettlements.period, period))

export async function closeSettlement(
  db: Executor,
  entry: { id: string, propertyId: string, period: PeriodKey, closedAt: string, sentAt: string | null, settlement: StorableSettlement },
): Promise<void> {
  await db.insert(closedSettlements).values(entry)
}

// `false`, wenn es für den Zeitraum keine abgeschlossene Abrechnung gibt; die Route macht daraus
// ihre 404.
export async function setSentAt(db: Database, propertyId: string, period: PeriodKey, sentAt: string | null): Promise<boolean> {
  if (!(await findClosedSettlement(db, propertyId, period))) return false
  await db.update(closedSettlements).set({ sentAt }).where(closedOf(propertyId, period))
  return true
}

// Wiederöffnen verschiebt den Stand in den Verlauf (#56, Teil 2), statt ihn zu löschen, und zwar
// in einer Transaktion: Scheiterte das Löschen nach dem Einfügen, stünde der Zeitraum sonst zugleich
// als abgeschlossen und im Verlauf da (Befund der Durchsicht). `alsoInTransaction` läuft im selben
// Vorgang mit dem eingefrorenen Stand (Heizung PR 7: die eingefrorenen Lieferungsteile freigeben);
// repository.ts kennt db/fuel.ts nicht, deshalb reicht die Route es herein.
export async function reopenSettlement(
  db: Database,
  propertyId: string,
  period: PeriodKey,
  historyId: string,
  alsoInTransaction: (tx: Executor, settlement: unknown) => Promise<void> = async () => {},
): Promise<boolean> {
  const eintrag = await findClosedSettlement(db, propertyId, period)
  if (!eintrag) return false
  await db.transaction(async (tx) => {
    await tx.insert(closedSettlementHistory).values({
      id: historyId, propertyId, period, closedAt: eintrag.closedAt, sentAt: eintrag.sentAt,
      reopenedAt: new Date().toISOString(), settlement: eintrag.settlement,
    })
    await moveClosingRows(tx, false, eintrag.id, historyId)
    await tx.delete(closedSettlements).where(closedOf(propertyId, period))
    await dropPaidChoices(tx, propertyId, period)
    await alsoInTransaction(tx, eintrag.settlement)
  })
  return true
}

export type SettlementHistoryEntry = { id: string, closedAt: string, sentAt: string | null, dispatches?: SettlementDispatch[], reopenedAt: string, settlement: unknown }

// Frühere Abschlüsse eines Zeitraums, der zuletzt wiedergeöffnete zuerst.
export async function settlementHistory(db: Database, propertyId: string, period: PeriodKey): Promise<SettlementHistoryEntry[]> {
  const rows = await db
    .select()
    .from(closedSettlementHistory)
    .where(and(eq(closedSettlementHistory.propertyId, propertyId), eq(closedSettlementHistory.period, period)))
    .orderBy(desc(closedSettlementHistory.reopenedAt), desc(sql`rowid`))
  const dispatches = await dispatchesByClosing(db, 'history')
  return rows.map((r) => ({ id: r.id, closedAt: r.closedAt, sentAt: r.sentAt, ...dispatchesIn(dispatches, r.id), reopenedAt: r.reopenedAt, settlement: r.settlement }))
}

// ---------- Was die Sonderrouten brauchen ----------

// Beim Löschen eines Belegs fragt die Route, ob er noch an einer Kostenposition hängt: über
// `invoice_file` oder über eine gebuchte Zeile seiner Auswertung (Belegbuchung, #170). Ein
// Beleg, der nur so an einer Position hängt, belegt sie genauso.
export async function invoiceFilesInUse(db: Database, files: string[]): Promise<Set<string>> {
  if (files.length === 0) return new Set()
  const direct = await db.select({ file: costItems.invoiceFile }).from(costItems).where(inArray(costItems.invoiceFile, files))
  const booked = await db.select({ file: assessments.file }).from(assessmentLines)
    .innerJoin(assessments, eq(assessments.id, assessmentLines.assessmentId))
    .where(and(inArray(assessments.file, files), isNotNull(assessmentLines.costItemId)))
  return new Set([...direct, ...booked].map((r) => r.file).filter((file) => file !== null))
}

// Ob die Kaskade die vereinbarten Anteile einer gelöschten Wohnung wirklich weggeräumt hat,
// fragt ein Test über diese Abfrage. Sie steht hier und nicht im Test, damit die Tabelle nur an
// einer Stelle bekannt sein muss.
export async function sharesForUnit(db: Database, unitId: string): Promise<number> {
  const rows = await db.select({ unitId: costItemShares.unitId }).from(costItemShares).where(eq(costItemShares.unitId, unitId))
  return rows.length
}

// Nachprüfung von #252, G2-N-W1: Nach dem Wechsel des Abrechnungszeitraums zeigt jeder Abzug auf den Teil
// seiner Stromrechnung im selben Zeitraum (`parts`: je ursprünglicher Position die geschriebenen Teile),
// und die Prüfungen des Betriebsstroms gelten für den Endstand. Scheitert eine, wirft die Funktion einen
// `PeriodError`; der Wechsel antwortet dann mit 409 und Vorschau, die Transaktion schreibt nichts.
export async function settleOperatingPowerLinks(tx: Executor, propertyId: string, parts: ReadonlyMap<string, readonly { id: string; period: PeriodKey }[]>): Promise<void> {
  const all = (await readCostItems(tx)).filter((c) => c.propertyId === propertyId)
  const byId = new Map(all.map((c) => [c.id, c]))
  // Je bisheriger Position ihre Teile; ein Teil, der im Wechsel zusammengefasst und gelöscht wurde, findet sie unter seiner
  // eigenen Kennung (#455).
  const familyOf = (id: string) => parts.get(id) ?? [...parts.values()].find((list) => list.some((p) => p.id === id)) ?? []
  for (const d of all) {
    if (d.operatingPower !== 'deduction' || d.operatingPowerGeneralId === undefined) continue
    const g = byId.get(d.operatingPowerGeneralId)
    if (g && g.period === d.period) continue
    const same = familyOf(d.operatingPowerGeneralId).find((p) => p.period === d.period)
    if (same) {
      await tx.update(costItems).set({ operatingPowerGeneralId: same.id }).where(eq(costItems.id, d.id))
      byId.set(d.id, { ...d, operatingPowerGeneralId: same.id })
    }
  }
  const deductions = [...byId.values()].filter((c) => c.operatingPower === 'deduction')
  for (const d of deductions) {
    const g = d.operatingPowerGeneralId === undefined ? undefined : byId.get(d.operatingPowerGeneralId)
    if (!g || g.period !== d.period || g.category !== GENERAL_POWER_CATEGORY || !(g.amountCents > 0)) {
      throw new PeriodError(`Nach dem Wechsel stünde der Abzug „${d.description}“ ohne seine Stromrechnung im selben Zeitraum. Löschen Sie den Abzug vor dem Wechsel und legen Sie ihn danach neu an.`)
    }
  }
  // #468: nur Rechnungen, an denen ein Abzug hängt. Ohne Abzüge ist 0 abgezogen, und jede Gutschrift
  // (negativer Betrag) sperrte sonst den Wechsel.
  for (const g of byId.values()) {
    if (g.operatingPower !== undefined) continue
    const from = deductions.filter((d) => d.operatingPowerGeneralId === g.id)
    if (from.length === 0) continue
    const deducted = -from.reduce((a, d) => a + d.amountCents, 0)
    if (deducted > g.amountCents) {
      throw new PeriodError(`Nach dem Wechsel wäre aus „${g.description}“ mehr abgezogen, als die Rechnung beträgt. Löschen Sie die Abzüge vor dem Wechsel und legen Sie sie danach neu an.`)
    }
  }
}
