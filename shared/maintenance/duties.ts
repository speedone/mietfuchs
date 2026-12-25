// Prüfpflichten der Ausstattung (#801, Entwurf 2026-12-04-wartung-design.md, 5.1): reine Funktionen in UTC, ohne
// Uhr. Jede Frist kommt aus dem Register (shared/law/maintenance.ts); im Code hier steht keine Zahl außer 0 und 1
// (law-literals.test.ts). Aufrufer: server/src/duties.ts (Liste „Prüfungen“ und „Demnächst fällig“, PR 4).
//
// - **Bezugstag**: die letzte erledigte Arbeit zu dieser Pflicht, sonst der Einbau, sonst unbekannt; ohne Bezugstag
//   kein Termin.
// - **Kalenderjahre** (KÜO, 1. BImSchV): fällig bis 31.12. des Jahres „letztes Jahr + n“.
// - **Einmalige Pflichten** (§ 14 Abs. 2 1. BImSchV, § 60b, § 60c GModG): nach der erledigten Arbeit trifft die
//   Pflicht nicht mehr zu.
// - **Feuerstättenbescheid**: Das Fristende aus der Einstellung (`dueOverride`) geht dem Vorschlag vor.
// - **Ausgebaut**: keine Pflicht mehr.
// - **Fehlt eine Antwort**, trifft die Pflicht „vielleicht“ zu (`applies: 'unknown'`), nie „fällig“.
// - „fällig“ (`due`) und „Pflicht ohne Abstand“ nur mit einer Quelle vom Rang Gesetz (duties.test.ts).
// - **Letztes Datum fehlt** (Praxisrunde A): Eine wiederkehrende Pflicht ohne eingetragene Prüfung rechnet vom Einbau;
//   `lastDoneMissing` sagt es, damit die Oberfläche einen Termin in der Vergangenheit nicht „überfällig“ nennt,
//   sondern nach dem Datum fragt.
// - **Erstmessung nach mehr als einem Jahr** (`today` im Kontext): ohne Eintrag „vermutlich erledigt“ (Auslegung; das
//   Register kennt für § 14 Abs. 2 1. BImSchV nur die Frist, keine spätere Pflicht und keine Rechtsfolge).
import { effectiveResponsible } from '../equipment.ts'
import type { Equipment, EquipmentDutySetting, EquipmentResponsible, FederalState, PropertyKind } from '../types.ts'
import { LAW_AS_OF, monthEnd, monthStart, partialDayEnd, partialDayStart, shiftWeeks, shiftYears, valueAt, yearEnd, yearOf, type LawParam } from '../law/register.ts'
import { dayAfter } from '../time/day.ts'
import { shiftMonths } from '../time/month.ts'
import type { LawValue } from '../types.ts'
import {
  awsvHeatingOilWgk, awsvTankInspection, betrsichvElevatorInterim, betrsichvElevatorMain, bimschvFirstMeasurement, bimschvMeasurementOilGas,
  bimschvMeasurementSolid, din14676Inspection, din14676Replacement, gmodgHeatingCheck, gmodgHeatPumpCheck, gmodgHydraulicBalance,
  gmodgOptimizationFollowup, kuoIntervals, practiceBackflowService, practiceExtinguisherService, practiceGasPipeCheck, practiceHeatingServiceMonths,
  practicePlaygroundInspection, schfhwgInspection, SMOKE_ALARM_BY_STATE, SMOKE_ALARM_NATIONWIDE, trinkwvLegionella, trinkwvRecordRetention,
} from '../law/maintenance.ts'
import { DUTY_SPECS, kindSpec, type DutyKey } from './catalog.ts'

// fällig; gesetzliche Pflicht ohne Abstand (§ 60 GModG „regelmäßig“) mit empfohlenem Abstand; Empfehlung; Information
export type DutyRank = 'due' | 'dutyNoInterval' | 'recommended' | 'info'
export type DutyApplies = 'yes' | 'no' | 'unknown'
export type Duty = {
  // `${equipmentId}:${dutyKey}`
  id: string
  equipmentId: string | null
  dutyKey: string
  title: string
  rank: DutyRank
  // Register-Parameter mit Fundstelle; null nur beim Landesrecht der Rauchwarnmelder ohne Land am Objekt
  lawParam: string | null
  applies: DutyApplies
  // wirksam: Einstellung, sonst Register
  intervalMonths: number | null
  // „jedes n-te Kalenderjahr“: fällig bis 31.12.
  calendarYears: boolean
  lastDoneOn: string | null
  nextDue: string | null
  // Empfehlung mit Spielraum (Rauchwarnmelder: +3 Monate), Feuerstättenschau: spätestens
  latestDue: string | null
  responsible: EquipmentResponsible
  // Voreinstellung beim Buchen (Entwurf 3.3)
  costCategory: string | null
  // Satz zur Pflicht (einmalig erledigt, laut Feuerstättenbescheid prüfen, Land der Bauordnung …)
  note: string | null
  // Wiederkehrend, aber kein Datum der letzten Prüfung eingetragen: Der Termin rechnet vom Einbau (Praxisrunde A).
  lastDoneMissing: boolean
}

// Eine Zeile der Liste im Reiter „Anstehend“ (PR 4, GET /api/duties, server/src/duties.ts): die Pflicht mit dem, was die Zeile
// nennt. Bei der Eichfrist eines Zählers (Entwurf E14) ist `equipmentId` null und `meterId` gesetzt; sie hat keine
// Einstellung. `setting`: die gespeicherte Abweichung, wie sie das Fenster „Einstellen“ zeigt.
export type DutyListItem = Duty & {
  equipmentLabel: string
  kindLabel: string
  unitId: string | null
  unitName: string | null
  meterId: string | null
  norm: string | null
  setting: EquipmentDutySetting | null
}

// Die jüngste erledigte Arbeit zu einer Pflicht. `optimizationNeeded`: Die Prüfung nach § 60a oder § 60b GModG hat
// Optimierungsbedarf festgestellt (Entwurf 3.1, Nachweis gegenüber dem Mieter).
// `dueMonth` ('JJJJ-MM'): der Fälligkeitstermin, zu dem die Prüfung gehörte, wo die Frist nach Monat und Jahr läuft
// (§ 14 Abs. 5 BetrSichV, Aufzug).
export type DutyDone = { readonly on: string; readonly optimizationNeeded?: boolean | null; readonly dueMonth?: string | null }
// Abweichung je Pflicht (Entwurf 5.2, `equipment_duty_settings`): eigener Abstand, Fristende aus einem Bescheid,
// abgeschaltet mit Grund.
export type DutySetting = { readonly intervalMonths?: number | null; readonly dueOverride?: string | null; readonly disabled?: string | null }
export type DutyContext = {
  readonly property: { readonly kind: PropertyKind; readonly state?: FederalState | null }
  // Wohnungen und sonstige selbständige Nutzungseinheiten des Objekts; null: unbekannt
  readonly unitCount: number | null
  readonly done: Readonly<Record<string, DutyDone>>
  readonly settings: Readonly<Record<string, DutySetting>>
  // Heute (JJJJ-MM-TT), nur für „Erstmessung vermutlich erledigt“; ohne Angabe wie vorher.
  readonly today?: string | null
}

type Calc = {
  rank: DutyRank
  applies: DutyApplies
  intervalMonths: number | null
  calendarYears: boolean
  nextDue: string | null
  latestDue: string | null
  note: string | null
  lawParam?: string | null
}

// ---------- Dreiwertige Logik ----------

const tri = (b: boolean | null | undefined): DutyApplies => (b === true ? 'yes' : b === false ? 'no' : 'unknown')
const all = (...xs: DutyApplies[]): DutyApplies => (xs.includes('no') ? 'no' : xs.includes('unknown') ? 'unknown' : 'yes')
const any = (...xs: DutyApplies[]): DutyApplies => (xs.includes('yes') ? 'yes' : xs.includes('unknown') ? 'unknown' : 'no')

const value = <T extends LawValue>(param: LawParam<T>, date: string | null): T => valueAt(param, date ?? LAW_AS_OF)
const plus = (base: string | null, months: number | null): string | null => (base === null || months === null ? null : shiftMonths(base, months))

const ONCE_DONE = 'Einmalige Pflicht, erledigt.'
const FIRST_PROBABLY_DONE = 'Einbau vor mehr als einem Jahr: vermutlich bei der Inbetriebnahme erledigt (Auslegung von Mietfuchs). Tragen Sie die Messung ein, wenn Sie das Protokoll haben.'

export function dutiesOf(eq: Equipment, ctx: DutyContext): Duty[] {
  if (eq.removedOn) return []
  const answers = eq.answers ?? {}
  const installed = partialDayStart(eq.installedOn)
  const installedLast = partialDayEnd(eq.installedOn)
  // Liegt ein Stichtag in dem Zeitraum, den ein ungenaues Einbaudatum meint, ist offen, auf welcher Seite der Einbau liegt.
  const straddles = (lastBefore: string): boolean => installed !== null && installedLast !== null && installed <= lastBefore && installedLast > lastBefore
  const VAGUE = 'Einbaudatum genauer angeben; bis dahin gilt die frühere Frist.'
  // Ob der Termin einer Pflicht aus einer eingetragenen Prüfung folgt, auch einer anderen (die Zwischenprüfung des Aufzugs
  // aus der Hauptprüfung): Nur ohne jede solche ist das Datum der letzten Prüfung „fehlt“ (Durchsicht M2).
  let fromRecord = false
  const recorded = (key: DutyKey): DutyDone | undefined => {
    const d = ctx.done[key]
    if (d) fromRecord = true
    return d
  }
  const lastDone = (key: DutyKey): string | null => recorded(key)?.on ?? null
  const base = (key: DutyKey): string | null => lastDone(key) ?? installed
  // Eigener Abstand: bei einer Empfehlung frei, bei einer gesetzlichen Frist nur kürzer (Entwurf 5.2).
  const interval = (key: DutyKey, registered: number, rank: DutyRank): number => {
    const own = ctx.settings[key]?.intervalMonths
    return own && (rank !== 'due' || own < registered) ? own : registered
  }
  // Bei der vermieteten Eigentumswohnung sagt die Zahl der Wohnungen im Objekt nichts über das Gebäude (Entwurf 4.3).
  const unitsKnown = ctx.property.kind !== 'etw' && ctx.unitCount !== null
  const unitsAtLeast = (min: number): DutyApplies =>
    answers.buildingUnits6Plus !== undefined && answers.buildingUnits6Plus !== null ? tri(answers.buildingUnits6Plus) : unitsKnown ? tri((ctx.unitCount ?? 0) >= min) : 'unknown'
  const fuel = eq.kind === 'gasHeater' ? (answers.fuel ?? 'gas') : (answers.fuel ?? null)
  // Fernwärme und Strom: keine Feuerung, also weder Messung noch Kehren noch Feuerstättenschau.
  const noFiring = fuel === 'district' || fuel === 'electric'
  const NO_FIRING = 'Keine Feuerung (Fernwärme oder Strom).'
  const CONDENSING_GAS = 'Gas-Brennwertgerät: keine wiederkehrende Messung (§ 15 Abs. 4 Nr. 1, § 14 Abs. 3 Nr. 4 1. BImSchV).'
  // Ist es ein Gas-Brennwertgerät? 'yes' heißt: von der Messung ausgenommen.
  const condensingGas: DutyApplies = fuel !== 'gas' ? 'no' : tri(answers.condensing)
  const none = (rank: DutyRank, applies: DutyApplies, note: string | null = null): Calc =>
    ({ rank, applies, intervalMonths: null, calendarYears: false, nextDue: null, latestDue: null, note })
  const every = (key: DutyKey, rank: DutyRank, months: number, applies: DutyApplies = 'yes'): Calc => {
    const m = interval(key, months, rank)
    return { rank, applies, intervalMonths: m, calendarYears: false, nextDue: plus(base(key), m), latestDue: null, note: null }
  }
  // Ein kürzerer eigener Abstand gilt auch bei einer Frist in Kalenderjahren (Entwurf 5.2).
  const calendar = (key: DutyKey, years: number, applies: DutyApplies, note: string | null = null): Calc => {
    const from = base(key)
    const byYear = from === null ? null : yearEnd(yearOf(from) + years)
    const own = ctx.settings[key]?.intervalMonths
    const byOwn = own ? plus(from, own) : null
    if (own && byOwn !== null && byYear !== null && byOwn < byYear) return { rank: 'due', applies, intervalMonths: own, calendarYears: false, nextDue: byOwn, latestDue: null, note }
    return { rank: 'due', applies, intervalMonths: null, calendarYears: true, nextDue: byYear, latestDue: null, note }
  }

  const compute = (key: DutyKey): Calc => {
    switch (key) {
      case 'smokeAlarm.inspection': {
        const v = value(din14676Inspection, base(key))
        const mode = answers.inspectionMode ?? 'A'
        if (mode === 'C') return none('recommended', 'no', 'Vollständige Ferninspektion: keine Prüfung vor Ort fällig (Empfehlung nach DIN 14676-1).')
        const m = interval(key, v.months, 'recommended')
        const from = base(key)
        return { rank: 'recommended', applies: 'yes', intervalMonths: m, calendarYears: false, nextDue: plus(from, m), latestDue: plus(from, m + v.graceMonths), note: mode === 'B' ? 'Ferninspektion; die Prüfung vor Ort steht getrennt.' : null }
      }
      case 'smokeAlarm.onSite': {
        // Nur bei Teil-Ferninspektion getrennt; die Ferninspektion verschiebt den Termin vor Ort nicht.
        if ((answers.inspectionMode ?? 'A') !== 'B') return none('recommended', 'no')
        return every(key, 'recommended', value(din14676Inspection, base(key)).remoteOnSiteMonths)
      }
      case 'smokeAlarm.replacement': {
        if (lastDone(key)) return none('recommended', 'no', 'Ausgetauscht; die neuen Melder als neue Ausstattung eintragen.')
        const v = value(din14676Replacement, installed)
        const next = installed === null ? null : shiftYears(installed, v.years)
        return { rank: 'recommended', applies: 'yes', intervalMonths: null, calendarYears: false, nextDue: next, latestDue: plus(next, v.graceMonths), note: null }
      }
      case 'smokeAlarm.law': {
        const state = ctx.property.state ?? null
        if (state === null) return { ...none('info', 'yes', SMOKE_ALARM_NATIONWIDE), lawParam: null }
        const p = SMOKE_ALARM_BY_STATE[state]
        return { ...none('info', 'yes', p.describe(valueAt(p, LAW_AS_OF))), lawParam: p.id }
      }
      case 'heating.measurement': {
        if (noFiring) return none('due', 'no', NO_FIRING)
        if (fuel === null) return none('due', 'unknown')
        const kw = tri(answers.nominalKw4Plus)
        if (fuel === 'solid') {
          const v = value(bimschvMeasurementSolid, base(key))
          return { ...calendar(key, v.every, kw), lawParam: bimschvMeasurementSolid.id }
        }
        const v = value(bimschvMeasurementOilGas, base(key))
        if (v.condensingGasExempt && condensingGas === 'yes') return none('due', 'no', CONDENSING_GAS)
        const applies = all(kw, v.condensingGasExempt && condensingGas === 'unknown' ? 'unknown' : 'yes')
        const from = base(key)
        if (answers.selfCalibrating === true) return calendar(key, v.selfCalibratingEvery, applies)
        // Wird die Anlage vor Ablauf des längeren Abstands älter als zwölf Jahre, gilt schon der kürzere (vorsichtig
        // gerechnet; § 15 Abs. 3 Satz 1 stellt auf das Alter im Kalenderjahr der Messung ab).
        if (installed === null) return calendar(key, v.oldEvery, applies, 'Einbau unbekannt; gerechnet mit dem kürzeren Abstand.')
        const old = from !== null && shiftYears(installed, v.youngYears) < yearEnd(yearOf(from) + v.youngEvery)
        return calendar(key, old ? v.oldEvery : v.youngEvery, applies)
      }
      case 'heating.firstMeasurement': {
        if (noFiring) return none('due', 'no', NO_FIRING)
        if (lastDone(key)) return none('due', 'no', ONCE_DONE)
        if (installed === null) return none('due', 'unknown')
        const v = value(bimschvFirstMeasurement, installed)
        if (installedLast !== null && installedLast < v.builtFrom) return none('due', 'no')
        if (ctx.today && installedLast !== null && installedLast < shiftYears(ctx.today, -1)) return none('due', 'no', FIRST_PROBABLY_DONE)
        // Ohne Leistungsgrenze und auch beim Brennwertgerät (§ 14 Abs. 2 mit § 6 Abs. 1, § 4 Abs. 1); offen nur, ob
        // überhaupt eine Feuerung.
        const applies = all(fuel === null ? 'unknown' : 'yes', installed < v.builtFrom ? 'unknown' : 'yes')
        return { ...none('due', applies), nextDue: shiftWeeks(installed < v.builtFrom ? v.builtFrom : installed, v.weeks), latestDue: null }
      }
      case 'heating.chimney':
      case 'stove.chimney': {
        if (noFiring) return none('due', 'no', NO_FIRING)
        const v = value(kuoIntervals, base(key))
        const sealed = answers.condensingOverpressureOrSealed
        const self = answers.selfCalibrating === true
        // Unbekannte Bauart: der kürzeste Abstand.
        const years = eq.kind === 'stove' || fuel === null || fuel === 'solid' ? null
          : fuel === 'gas' ? (sealed === true ? (self ? v.gasSelfCalibrating : v.gasSealed) : v.gas)
            : (sealed === true ? (self ? v.oilSelfCalibrating : v.oilSealed) : v.oil)
        const applies: DutyApplies = eq.kind === 'stove' || fuel !== null ? 'yes' : 'unknown'
        if (years === null) return none('due', applies, 'Frist laut Feuerstättenbescheid eintragen.')
        return calendar(key, years, applies, 'Vorschlag nach der Kehr- und Überprüfungsordnung; maßgeblich ist das Fristende im Feuerstättenbescheid.')
      }
      case 'heating.inspection':
      case 'stove.inspection': {
        if (noFiring) return none('info', 'no', NO_FIRING)
        const v = value(schfhwgInspection, lastDone(key))
        const from = lastDone(key)
        const applies: DutyApplies = eq.kind === 'stove' || fuel !== null ? 'yes' : 'unknown'
        return { ...none('info', applies, 'Führt der Bezirksschornsteinfeger durch.'), nextDue: from === null ? null : shiftYears(from, v.minYears), latestDue: from === null ? null : shiftYears(from, v.maxYears) }
      }
      case 'heating.maintenance':
      case 'heatPump.maintenance':
      case 'hotWater.maintenance':
        return { ...every(key, 'dutyNoInterval', value(practiceHeatingServiceMonths, base(key))), note: 'Gesetzliche Pflicht ohne festen Abstand; der Abstand ist eine Herstellerangabe.' }
      case 'heating.check': {
        if (lastDone(key)) return none('due', 'no', ONCE_DONE)
        const v = value(gmodgHeatingCheck, installed)
        if (answers.gmodgExempt === true) return none('due', 'no', 'Ausnahme nach § 60b Abs. 7 GModG.')
        const units = unitsAtLeast(v.minUnits)
        if (installed === null) return none('due', units === 'no' ? 'no' : 'unknown')
        const after = shiftYears(dayAfter(v.cutoff), v.afterYears + v.withinYears)
        // Nur Jahr oder Monat bekannt und der Stichtag darin: die frühere der beiden Fristen, mit Satz.
        if (straddles(v.cutoff)) return { ...none('due', units, VAGUE), nextDue: after < v.oldDeadline ? after : v.oldDeadline }
        const next = installed <= v.cutoff ? v.oldDeadline : shiftYears(installed, v.afterYears + v.withinYears)
        return { ...none('due', units), nextDue: next }
      }
      case 'heating.optimization':
      case 'heatPump.optimization': {
        const check = recorded(key === 'heatPump.optimization' ? 'heatPump.check' : 'heating.check')
        if (!check || check.optimizationNeeded !== true) return none('due', 'no')
        const own = lastDone(key)
        if (own !== null && own >= check.on) return none('due', 'no', 'Optimierung erledigt.')
        return { ...none('due', 'yes'), nextDue: plus(check.on, value(gmodgOptimizationFollowup, check.on).months) }
      }
      case 'heating.hydraulicBalance':
      case 'heatPump.hydraulicBalance': {
        if (lastDone(key)) return none('info', 'no', ONCE_DONE)
        // § 60c GEG gilt für Heizungen mit Wasser als Wärmeträger; eine Luft-Luft-Wärmepumpe hat keins.
        if (key === 'heatPump.hydraulicBalance' && answers.airToAir === true) return none('info', 'no')
        const water: DutyApplies = key === 'heatPump.hydraulicBalance' && answers.airToAir !== false ? 'unknown' : 'yes'
        return none('info', all(unitsAtLeast(value(gmodgHydraulicBalance, installed).minUnits), water))
      }
      case 'heatPump.check': {
        if (answers.airToAir === true) return none('due', 'no')
        const v = value(gmodgHeatPumpCheck, installed)
        if (installed === null) return none('due', 'unknown')
        if (installedLast !== null && installedLast <= v.installedAfter) return none('due', 'no')
        // Ob Luft-Luft, ist eine Frage; ohne Antwort nie „fällig“. Ebenso ein Einbaujahr, das den Stichtag enthält.
        const units = all(unitsAtLeast(v.minUnits), answers.airToAir === false ? 'yes' : 'unknown', straddles(v.installedAfter) ? 'unknown' : 'yes')
        const done = lastDone(key)
        if (done === null) return { ...none('due', units), nextDue: plus(installed, v.firstMonths) }
        if (answers.remoteMonitored === true) return none('due', 'no', 'Mit Fernkontrolle keine Wiederholung.')
        const repeat = interval(key, v.repeatMonths, 'due')
        return { ...none('due', all(units, answers.remoteMonitored === false ? 'yes' : 'unknown')), intervalMonths: repeat, nextDue: plus(done, repeat) }
      }
      case 'drinkingWater.legionella':
      case 'drinkingWater.records': {
        const v = value(trinkwvLegionella, base('drinkingWater.legionella'))
        const kind = ctx.property.kind
        // Bei der Eigentumswohnung sagt das Objekt nichts über das Gebäude: Rückfrage (Entwurf 4.3).
        const house: DutyApplies = answers.buildingUnits3Plus !== undefined && answers.buildingUnits3Plus !== null ? tri(answers.buildingUnits3Plus)
          : kind === 'efh' || kind === 'zfh' ? 'no'
          : unitsKnown ? tri((ctx.unitCount ?? 0) > v.maxUnitsExempt) : kind === 'mfh' ? 'yes' : 'unknown'
        const applies = all(any(tri(answers.storageOver400l), tri(answers.pipeOver3l)), tri(answers.showers), house)
        if (key === 'drinkingWater.records') return none('info', applies, trinkwvRecordRetention.describe(value(trinkwvRecordRetention, lastDone('drinkingWater.legionella'))))
        const m = interval(key, v.intervalMonths, 'due')
        const done = lastDone(key)
        const next = done !== null ? plus(done, m) : plus(installed, v.firstToMonths)
        return { rank: 'due', applies, intervalMonths: m, calendarYears: false, nextDue: next, latestDue: null, note: null }
      }
      case 'elevator.main':
      case 'elevator.interim': {
        // § 14 Abs. 5 BetrSichV: Die Frist beginnt mit dem Fälligkeitsmonat der letzten Hauptprüfung, bei früherer
        // Prüfung mit deren Monat. Ohne eingetragenen Fälligkeitsmonat wird er aus dem Einbau fortgeschrieben; ergibt
        // er sich nicht eindeutig, wird vorsichtig gerechnet und nach dem Prüfbuch gefragt.
        const mainDone = recorded('elevator.main')
        const doneMonth = mainDone ? monthStart(mainDone.on) : null
        const installMonth = installed === null ? null : monthStart(installed)
        const v = value(betrsichvElevatorMain, doneMonth ?? installMonth)
        const chosen = answers.mainIntervalMonths
        const main = interval('elevator.main', chosen && chosen < v.maxMonths ? chosen : v.maxMonths, 'due')
        const ASK = 'Fälligkeitsmonat aus dem Prüfbuch eintragen; bis dahin vorsichtig gerechnet.'
        let start: string | null = installMonth
        let note: string | null = 'War der Aufzug zum Fälligkeitstermin außer Betrieb, beginnt die Frist mit der Prüfung (§ 14 Abs. 5 Satz 5 BetrSichV).'
        if (doneMonth !== null) {
          let dueMonth = mainDone?.dueMonth ? partialDayStart(mainDone.dueMonth) : null
          if (dueMonth === null && installMonth !== null) {
            // der letzte fortgeschriebene Termin bis zum Monat der Prüfung
            let next = shiftMonths(installMonth, main)
            let last: string | null = null
            while (next <= doneMonth) { last = next; next = shiftMonths(next, main) }
            if (last === null || doneMonth <= shiftMonths(last, v.graceMonths)) dueMonth = last ?? next
            else { dueMonth = last; note = ASK }
          }
          if (dueMonth === null) { start = shiftMonths(doneMonth, -v.graceMonths); note = ASK }
          else start = doneMonth >= dueMonth ? dueMonth : doneMonth
        }
        const due = (months: number): Calc => ({
          rank: 'due', applies: 'yes', intervalMonths: months, calendarYears: false,
          nextDue: start === null ? null : monthEnd(shiftMonths(start, months)),
          latestDue: start === null ? null : monthEnd(shiftMonths(start, months + v.graceMonths)), note,
        })
        if (key === 'elevator.main') return due(main)
        const interim = lastDone('elevator.interim')
        const since = mainDone?.on ?? installed
        if (interim !== null && since !== null && interim >= since) return none('due', 'yes', 'Als Nächstes ist die Hauptprüfung fällig.')
        // Die Mitte einer ungeraden Frist auf den früheren Monat (Auslegung).
        return due(Math.floor(main * value(betrsichvElevatorInterim, start).fractionOfMain))
      }
      case 'oilTank.inspection': {
        const v = value(awsvTankInspection, base(key))
        const litres = answers.litres ?? null
        if (litres === null || answers.underground == null || answers.protectedArea == null) return none('due', 'unknown')
        const wgk = value(awsvHeatingOilWgk, base(key))
        const row = v.hazardLevels.find((r) => r.upToLitres === null || litres <= r.upToLitres)
        const level = row?.levels[wgk - 1]
        const area = answers.protectedArea ? v.protectedArea : v.outside
        const rule = answers.underground ? area.underground : area.aboveGround
        if (level === undefined || !rule.levels.includes(level)) return none('due', 'no')
        const m = interval(key, rule.months, 'due')
        const from = base(key)
        const next = from === null ? null : v.endOfMonth ? monthEnd(shiftMonths(from, m)) : shiftMonths(from, m)
        return { rank: 'due', applies: 'yes', intervalMonths: m, calendarYears: false, nextDue: next, latestDue: null, note: null }
      }
      case 'backflow.service':
        return every(key, 'recommended', value(practiceBackflowService, base(key)).months)
      case 'playground.inspection':
        return every(key, 'recommended', value(practicePlaygroundInspection, base(key)))
      case 'extinguisher.service':
        return every(key, 'recommended', value(practiceExtinguisherService, base(key)))
      case 'gasPipe.visual':
        return every(key, 'recommended', value(practiceGasPipeCheck, base(key)).visualMonths)
      case 'gasPipe.usability': {
        const own = ctx.settings[key]?.intervalMonths
        if (own) return every(key, 'recommended', own)
        const from = base(key)
        return { ...none('recommended', 'yes'), nextDue: from === null ? null : shiftYears(from, value(practiceGasPipeCheck, from).usabilityYears) }
      }
    }
  }

  const responsible: EquipmentResponsible = effectiveResponsible(eq, ctx.property.kind)

  return kindSpec(eq.kind).duties.map((key) => {
    const spec = DUTY_SPECS[key]
    fromRecord = false
    const c = compute(key)
    const recordBased = fromRecord
    const setting = ctx.settings[key]
    const disabled = setting?.disabled?.trim()
    const override = setting?.dueOverride ?? null
    const applies = disabled ? 'no' : c.applies
    const nextDue = disabled ? null : override !== null && applies !== 'no' ? override : c.nextDue
    const latestDue = disabled ? null : override !== null && applies !== 'no' ? override : c.latestDue
    return {
      id: `${eq.id}:${key}`,
      equipmentId: eq.id,
      dutyKey: key,
      title: spec.title,
      rank: c.rank,
      lawParam: c.lawParam === undefined ? spec.lawParam : c.lawParam,
      applies,
      intervalMonths: c.intervalMonths,
      calendarYears: c.calendarYears,
      lastDoneOn: lastDone(key),
      nextDue,
      latestDue,
      responsible,
      costCategory: spec.costCategory,
      note: disabled ? disabled : c.note,
      lastDoneMissing: applies !== 'no' && override === null && !recordBased && nextDue !== null && (c.intervalMonths !== null || c.calendarYears),
    }
  })
}
