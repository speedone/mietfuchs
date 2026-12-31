// Das Begriffslexikon (#113): jeder Fachbegriff, dem ein Vermieter in Mietfuchs begegnet, mit
// einer Erklärung in einem Satz, einem Beispiel mit Zahlen, der Rechtsgrundlage und der Antwort
// auf „Brauche ich das?“.
//
// Es liegt in shared/, weil beide Seiten es brauchen: Der Server hängt an jeden Hinweis die
// passenden Begriffe (`noticeKinds` in calc.ts), der Client zeigt sie an. Es ist der erste
// Laufzeitanteil hier; das Docker-Image übernimmt den Ordner (siehe scripts/CLAUDE.md, Docker-Image).
//
// Maßstab für die Texte: einfache Worte, eine Rechtsaussage nur, wo sie im Gesetz steht, und
// Rechtsprechung ohne Aktenzeichen, wenn das Aktenzeichen nicht sicher belegt ist. Wer einen
// Eintrag ändert, prüft ihn bei der jährlichen Durchsicht mit (#110).
//
// Rechtszahlen kommen aus dem Rechtsregister (shared/law/, Heizung PR 1), und zwar in der Fassung
// von `LAW_AS_OF`: Das Lexikon erklärt das geltende Recht. Die Zahlen einer Beispielrechnung („70 %
// nach Verbrauch“) sind gewählt und bleiben stehen.
import { bgbHeatDeliverySwitch, bgbIndexRent, bgbObjectionMonths, bgbRentCap, bgbRentDueAtStart, bgbRentIncreaseConsent, bgbRentIncreaseLockMonths, bgbRentIncreaseWaitMonths, bgbRentSurveyUpdateYears, bgbStaggeredRent } from './law/bgb-betrkv.ts'
import { hkvConsumptionShare, hkvConsumptionShareForced, hkvCutInformation, hkvCutNotByConsumption, hkvCutRemoteReading, hkvDegreeDays, hkvDhwAreaFormula, hkvDhwFactors, hkvDhwVolumeFormula, hkvEstimateThreshold, hkvRemoteReadingNewDevices, hkvRemoteReadingRetrofit } from './law/heizkostenv.ts'
import { eventPeriodEnd, germanDate, LAW_AS_OF, onlyVersion, valueAt } from './law/register.ts'
import { dayAfter as dayAfterIso, dayBefore as dayBeforeIso } from './time/day.ts'
import { shiftMonths } from './time/month.ts'
import { practiceEvaporatorWindow, practiceMeterRestHigh, practiceVpiSeries } from './law/practice.ts'
import { messevCalibrationYears } from './law/messev.ts'
import { OPERATING_POWER_HANDLING_LABELS, OPERATING_POWER_HANDLING_QUESTION } from './operatingPower.ts'
import { ENCLOSED_SELF_USED, enclosedWay } from './co2Probe.ts'
import { CALENDAR_OVERDUE_TEXT, CALENDAR_OWN_TEXT } from './calendarTexts.ts'
import { COMBINED_LINE_NORM, COMBINED_LINE_RISK, INCLUDES_WATER_LABEL, INCLUDES_WATER_SUFFIX } from './includesWater.ts'
import { co2CutMissing, co2DistrictEtsNew, co2EbevFactors, co2FirstPeriodStart, co2HalfSplit, co2HalfSplitTwoFamily, co2NonResidential, co2Restriction, co2RoundingDecimals, co2SelfSupply, co2StageTable, halfSplitBioFirstDay, halfSplitEnactedOn, halfSplitFirstDay } from './law/co2kostaufg.ts'
import { bioCapFrom, gmodgHeating43 } from './law/gmodg.ts'
import { estgAcquisitionRelated, estgCheapRent, estgShortPeriodDays, yearsWord } from './law/estg.ts'
import { ustgAdvanceReturnDay, ustgEInvoiceTolerance, ustgEInvoiceTransition, ustgInvoiceDueMonths, ustgInvoiceRetentionYears, ustgSmallBusiness, ustgSmallInvoiceLimit, ustgStandardRate } from './law/ustg.ts'
import { betrsichvElevatorMain, din14676Inspection } from './law/maintenance.ts'
import { SUBSTANCE_DAMAGE_CONDITION, TENANT_USE_NOT_CULPABLE } from './damages.ts'

// Hälftige Teilung nach § 5a (Heizung PR 18): Stichtage, Grenze beim Biobrennstoff, Zweifamilienhaus und § 43 GModG.
const HALF = valueAt(co2HalfSplit, halfSplitBioFirstDay())
const TWO = valueAt(co2HalfSplitTwoFamily, LAW_AS_OF)
const HEATING43 = valueAt(gmodgHeating43, LAW_AS_OF)
// Erstattung an Mieter, die selbst heizen (Heizung PR 19).
const SELF = valueAt(co2SelfSupply, LAW_AS_OF)
// Verbilligte Vermietung (#257): die Grenzen von § 21 Abs. 2 EStG.
const CHEAP = valueAt(estgCheapRent, LAW_AS_OF)
// Anschaffungsnahe Herstellungskosten (#96 PR 2): Grenze und Zeitraum nach § 6 Abs. 1 Nr. 1a EStG.
const ACQ = valueAt(estgAcquisitionRelated, LAW_AS_OF)
const ACQ_YEARS = yearsWord(ACQ.years)
const acqDe = (euro: number): string => euro.toLocaleString('de-DE', { maximumFractionDigits: 0 })
// Zehn-Tage-Regel (#312 PR 3): die kurze Zeit in Tagen und der Stichtag der Fälligkeit am Monatsende.
const SHORT_DAYS = valueAt(estgShortPeriodDays, LAW_AS_OF)
const OLD_LEASE_UNTIL = germanDate(bgbRentDueAtStart.versions.find((v) => v.value === false)?.validTo ?? '')
// Garage und Umsatzsteuer (#323): die Grenzen der Kleinunternehmerregelung nach § 19 Abs. 1 UStG.
const SMALL = valueAt(ustgSmallBusiness, LAW_AS_OF)
// E-Rechnung für die Abrechnung 2026 (#316, Stufe 0): Termine aus § 27 Abs. 38 UStG, die Frist nach § 14 Abs. 2 Satz 2, die
// Duldung der Verwaltung und die Frist der Voranmeldung, alle aus dem Register. Das Beispiel rechnet mit dem Regelsatz im
// Dezember 2026 und 2.400 € netto (Beispielzahl).
const E_INVOICE = valueAt(ustgEInvoiceTransition, LAW_AS_OF)
const OTHER_INVOICE_UNTIL = germanDate(E_INVOICE.otherInvoiceUntil)
const E_INVOICE_FROM = germanDate(dayAfterIso(E_INVOICE.otherInvoiceUntil))
const E_TOLERANCE_UNTIL = germanDate(valueAt(ustgEInvoiceTolerance, LAW_AS_OF))
const INVOICE_DUE = valueAt(ustgInvoiceDueMonths, LAW_AS_OF)
const INVOICE_DUE_WORD = ({ 6: 'sechs' } as Readonly<Record<number, string>>)[INVOICE_DUE] ?? String(INVOICE_DUE)
// Die Frist für die Miete Dezember 2026, gerechnet vom letzten Tag dieses Monats (Auslegung, Spezifikation 0.1)
const INVOICE_DUE_DECEMBER = germanDate(eventPeriodEnd(E_INVOICE.otherInvoiceUntil, INVOICE_DUE))
const RETURN_DAY = valueAt(ustgAdvanceReturnDay, LAW_AS_OF)
const E_EXAMPLE_NET_EURO = 2400
const E_EXAMPLE_VAT_EURO = (E_EXAMPLE_NET_EURO * valueAt(ustgStandardRate, E_INVOICE.otherInvoiceUntil)) / 100
// #316, Stufe 1 (S1-9): Grenze der Kleinbetragsrechnung und Aufbewahrungsfrist aus dem Register
const SMALL_INVOICE_EURO = valueAt(ustgSmallInvoiceLimit, LAW_AS_OF)
const RETENTION_YEARS = valueAt(ustgInvoiceRetentionYears, LAW_AS_OF)
const RETENTION_WORD = ({ 8: 'acht', 10: 'zehn' } as Readonly<Record<number, string>>)[RETENTION_YEARS] ?? String(RETENTION_YEARS)
const RETENTION_ORDINAL = ({ 8: 'achten', 10: 'zehnten' } as Readonly<Record<number, string>>)[RETENTION_YEARS] ?? `${RETENTION_YEARS}.`

// Allgemeinverbrauch (#98): Schwelle der Warnung bei ganz gemessener Gruppe.
const REST_HIGH = valueAt(practiceMeterRestHigh, LAW_AS_OF)

const SHARE = valueAt(hkvConsumptionShare, LAW_AS_OF)
const CUT = valueAt(hkvCutNotByConsumption, LAW_AS_OF)
// Wärmelieferung (Heizung PR 16): der Pflichtanteil nach § 7 Abs. 1 Satz 2 und die Frist der Ankündigung.
const FORCED = valueAt(hkvConsumptionShareForced, LAW_AS_OF)
const SWITCH = valueAt(bgbHeatDeliverySwitch, LAW_AS_OF)
// Warmwasseranteil (Heizung PR 11): das Beispiel aus dem Entwurf 8.3, gerechnet mit den Werten des
// Registers. Die Mengen des Hauses sind Beispielzahlen und keine Rechtswerte.
const DHW_VOLUME = valueAt(hkvDhwVolumeFormula, LAW_AS_OF)
const DHW_AREA = valueAt(hkvDhwAreaFormula, LAW_AS_OF)
const DHW_FACTORS = valueAt(hkvDhwFactors, LAW_AS_OF)
const dhwDe = (n: number, digits = 0) => n.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })
const dhwPct = (part: number, whole: number) => `${dhwDe((part / whole) * 100, 2)} %`
const DHW_EXAMPLE = { areaM2: 200, volumeM3: 120, tempC: 60, gasKwh: 60000, measuredKwh: 9000, shareEuro: 1000 }
const DHW_Q_VOLUME = DHW_VOLUME.effort * DHW_EXAMPLE.volumeM3 * (DHW_EXAMPLE.tempC - DHW_VOLUME.coldWaterC)
const DHW_Q_AREA = DHW_AREA.kwhPerM2 * DHW_EXAMPLE.areaM2
const REMOTE_CUT = valueAt(hkvCutRemoteReading, LAW_AS_OF)
// Eichfrist (Heizung PR 21): die Fassung von heute; das Beispiel rechnet mit einem Zähler aus 2022.
const CALIBRATION = valueAt(messevCalibrationYears, LAW_AS_OF).kaltwasser
const CALIBRATION_EXAMPLE_YEAR = 2022
const ESTIMATE_THRESHOLD = valueAt(hkvEstimateThreshold, LAW_AS_OF)
const INFO_CUT = valueAt(hkvCutInformation, LAW_AS_OF)
// Monatliche Verbrauchsinformation (Heizung PR 22): Beispielzahlen eines Haushalts; die Umrechnung des
// Warmwassers mit den Werten des Registers.
const MONTHLY = { areaM2: 60, heatKwh: 700, dhwM3: 2.5, tempC: 55, prevHeatKwh: 400, prevM3: 2, lastYearHeatKwh: 350, refPerM2: 10 }
const MONTHLY_DHW_KWH = DHW_VOLUME.effort * MONTHLY.dhwM3 * (MONTHLY.tempC - DHW_VOLUME.coldWaterC)
const NEW_DEVICES_AFTER = germanDate(valueAt(hkvRemoteReadingNewDevices, LAW_AS_OF).installedAfter)
const RETROFIT_FROM = germanDate(onlyVersion(hkvRemoteReadingRetrofit).validFrom ?? '')
// Heizkostenverteiler (Heizung PR 12): Beispiel mit zwei Bewertungsfaktoren. Die Zahlen des Hauses
// sind Beispielzahlen und keine Rechtswerte.
const EVAPORATOR = valueAt(practiceEvaporatorWindow, LAW_AS_OF)
// Standardwerte der EBeV 2030 für das Beispiel (Heizung PR 17, Durchsicht von #246, Runde 2, N2): Erdgas nach
// Brennwert, 100.000 kWh × t CO₂/GJ × GJ/MWh.
const EBEV = valueAt(co2EbevFactors, LAW_AS_OF)
const ebevDe = (n: number, digits: number) => n.toLocaleString('de-DE', { maximumFractionDigits: digits })
const HCA = { livingRaw: 500, livingFactor: 1.25, bathRaw: 200, bathFactor: 0.8, houseUnits: 7850, consumptionEuro: 2100 }
const hcaDe = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 2 })
const HCA_LIVING = HCA.livingRaw * HCA.livingFactor
const HCA_BATH = Math.round(HCA.bathRaw * HCA.bathFactor * 100) / 100
const HCA_FLAT = HCA_LIVING + HCA_BATH

// CO₂ (Heizung PR 6): die Stufentabelle, die Rundung und die 3 % aus dem Register. Die Stufe eines
// Beispielwerts wird hier nachgeschlagen wie in server/src/co2.ts (unten einschließend), damit das
// Beispiel dieselbe Stufe nennt wie die Rechnung.
const CO2_CUT = valueAt(co2CutMissing, LAW_AS_OF)
const CO2_FROM = germanDate(co2FirstPeriodStart())
const CO2_DECIMALS = valueAt(co2RoundingDecimals, LAW_AS_OF)
// Heizung PR 7: § 8, § 9 und § 2 Abs. 4 Satz 2 CO2KostAufG aus dem Register.
const NON_RES_PERCENT = valueAt(co2NonResidential, LAW_AS_OF) / 10
const RESTRICTION = valueAt(co2Restriction, LAW_AS_OF)
const ETS_AFTER = germanDate(valueAt(co2DistrictEtsNew, LAW_AS_OF).connectedAfter)
const deCents = (cents: number): string => (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const STAGES = valueAt(co2StageTable, LAW_AS_OF)
function stageText(value: number): { range: string; percent: number } {
  let i = 0
  for (let k = 0; k < STAGES.length; k++) if (value >= (STAGES[k]?.from ?? Infinity)) i = k
  const stage = STAGES[i]
  const next = STAGES[i + 1]
  if (!stage) throw new Error('Stufentabelle leer')
  return { range: next ? `${stage.from} bis unter ${next.from} kg` : `ab ${stage.from} kg`, percent: stage.landlordPercent }
}
const B1 = stageText(40.2)
// Etagenheizung (Heizung PR 9): 3.000 kg auf 100 m² = 30,0 kg je m².
const E1 = stageText(30)
// Kesseltausch: 15.043,35 kg auf 300 m² = 50,1 kg je m², Öl allein 12.043,35 kg = 40,1 kg je m².
const K1 = stageText(50.1)
const K0 = stageText(40.1)
const FIRST = STAGES[0]
const SECOND = STAGES[1]
const LAST = STAGES[STAGES.length - 1]
if (!FIRST || !SECOND || !LAST) throw new Error('Stufentabelle unvollständig')

// Die Themen des Lexikons (Seite „Hilfe & Begriffe“): Jeder Begriff gehört zu genau einem, damit er auf der Startseite
// der Hilfe unter seinem Thema steht. Die Beschriftungen stehen im Client (client/src/helpView.ts).
// `operation`: Betrieb, etwa die Anmeldung im Netz (#528)
export const TERM_TOPICS = ['costs', 'tenants', 'period', 'meters', 'heating', 'co2', 'condo', 'tax', 'operation'] as const
export type TermTopic = (typeof TERM_TOPICS)[number]

// Ein Abschnitt der ausführlichen Erklärung mit kurzer Überschrift (höchstens sechs Wörter, ohne Doppelpunkt)
export type MoreSection = { heading: string; text: string }

export type Term = {
  // das Thema, unter dem der Begriff in der Hilfe steht
  topic: TermTopic
  title: string
  // was der Begriff ist und woran man es in Mietfuchs merkt: höchstens 60 Wörter und drei Sätze (#765); das Popover zeigt
  // nur dies und das Beispiel
  short: string
  // die ausführliche Erklärung, ein Absatz je Sinnabschnitt: nur auf der Seite „Hilfe & Begriffe“, nicht im Popover.
  // Jede neue Regel eines Begriffs gehört hierher, nicht an `short` (Wächter in server/test/glossary.test.ts)
  more?: readonly (string | MoreSection)[]
  // kurze Punkte unter dem Satz (höchstens vier, je höchstens 16 Wörter), im Popover und in der Hilfe als Liste gezeigt
  points?: readonly string[]
  // mit Zahlen gerechnet, im Popover höchstens 45 Wörter
  example: string
  // Fortsetzung des Beispiels, nur auf der Seite „Hilfe & Begriffe“ direkt hinter dem Beispiel, nicht im Popover
  exampleMore?: readonly string[]
  // Rechtsgrundlage, wo es eine gibt
  norm?: string
  // „Brauche ich das?“
  needed: string
}

// Die Gradtagstabelle kommt aus dem Register (Entwurf 10.3: „Die Zahlen kommen aus dem Register“).
const DEGREE_DAYS = onlyVersion(hkvDegreeDays).value
// Prüfpflichten (#801, PR 4): die Zahlen kommen aus dem Register.
const SMOKE_INSPECTION = onlyVersion(din14676Inspection).value
const ELEVATOR_MAIN = onlyVersion(betrsichvElevatorMain).value
const winterPermille = ['01', '02', '03', '04'].reduce((a, m) => a + (DEGREE_DAYS.months[m] ?? 0), 0)
const deEuro = (cents: number): string => (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Mieterhöhung (#191): Fristen, Kappungsgrenze, Index- und Staffelmiete aus dem Register. Die Beispiele rechnen mit den
// Werten; die Rundung ist die von `practice.rent-increase-rounding` (abrunden auf den Cent).
const WAIT = valueAt(bgbRentIncreaseWaitMonths, LAW_AS_OF)
const LOCK = valueAt(bgbRentIncreaseLockMonths, LAW_AS_OF)
const CAP = valueAt(bgbRentCap, LAW_AS_OF)
const CONSENT = valueAt(bgbRentIncreaseConsent, LAW_AS_OF)
const INDEX = valueAt(bgbIndexRent, LAW_AS_OF)
const STAGGERED = valueAt(bgbStaggeredRent, LAW_AS_OF)
const VPI = valueAt(practiceVpiSeries, LAW_AS_OF)
const ORDINAL: Readonly<Record<number, string>> = { 1: 'ersten', 2: 'zweiten', 3: 'dritten', 4: 'vierten' }
const ordinal = (n: number): string => ORDINAL[n] ?? `${n}.`
const NUMBER_WORD: Readonly<Record<number, string>> = { 1: 'einem', 2: 'zwei', 3: 'drei', 4: 'vier' }
const numberWord = (n: number): string => NUMBER_WORD[n] ?? String(n)
const floorCents = (exact: number): number => Math.floor(exact * 100 + 1e-9)
const factorDe = (percent: number): string => ((100 + percent) / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 })
// Das Fristbeispiel des Entwurfs: Zugang am 20.11.2026, Monate nach § 558b aus dem Register.
const RECEIVED = '2026-11-20'
const RECEIVED_MONTH = `${RECEIVED.slice(0, 7)}-01`
const CONSENT_END = dayBeforeIso(shiftMonths(RECEIVED_MONTH, CONSENT.consentMonths + 1))
const EFFECTIVE = shiftMonths(RECEIVED_MONTH, CONSENT.effectiveMonth)
const SUIT_END = dayBeforeIso(shiftMonths(shiftMonths(RECEIVED_MONTH, CONSENT.consentMonths + 1), CONSENT.suitMonths))
const UNCHANGED_SINCE = shiftMonths(EFFECTIVE, -WAIT)

export const GLOSSARY = {
  allocable: {
    topic: 'costs',
    title: 'Umlagefähige Betriebskosten',
    short: 'Laufende Kosten des Hauses, die Sie auf die Mieter umlegen dürfen, wenn der Mietvertrag das vorsieht; welche das sind, zählt die Betriebskostenverordnung auf. Umgangssprachlich heißen sie oft Nebenkosten.',
    example: 'Grundsteuer 600 €, Müllabfuhr 360 €, Gebäudeversicherung 540 € im Jahr: zusammen 1.500 € umlagefähig.',
    norm: '§ 556 Abs. 1 BGB, § 2 BetrKV',
    needed: 'Ja, das ist der Kern jeder Betriebskostenabrechnung.',
  },
  notAllocable: {
    topic: 'costs',
    title: 'Nicht umlagefähige Kosten',
    short: 'Kosten, die der Vermieter selbst trägt, vor allem Verwaltung, Reparaturen und Instandhaltung; Mietfuchs rechnet sie ganz dem Vermieter zu.',
    example: 'Reparatur der Heizung 800 € und Kontoführung 60 €: beide 860 € trägt der Vermieter, auf der Abrechnung erscheinen sie nicht beim Mieter.',
    norm: '§ 1 Abs. 2 BetrKV',
    needed: 'Nur wenn Sie solche Rechnungen trotzdem erfassen, etwa für die Steuer (Anlage V). Die Zuführung zur Erhaltungsrücklage einer Eigentumswohnung erfassen Sie bitte nicht hier, sondern als Kostenart „Zuführung Erhaltungsrücklage“: Sie ist erst abziehbar, wenn die Gemeinschaft das Geld ausgibt. Ihren Anteil an einer Maßnahme, die die Gemeinschaft aus der Rücklage bezahlt hat, erfassen Sie als „Entnahme Erhaltungsrücklage“ (siehe Erhaltungsrücklage).',
  },
  allocationKey: {
    topic: 'costs',
    title: 'Umlageschlüssel',
    short: 'Die Regel, nach der eine Rechnung auf die Wohnungen verteilt wird: nach Wohnfläche, Personen, Wohneinheiten, Verbrauch oder einer vereinbarten Quote.',
    example: '900 € Müllabfuhr nach Wohnfläche: Eine Wohnung mit 60 von 180 m² trägt 300 €.',
    norm: '§ 556a Abs. 1 BGB',
    needed: 'Ja, für jede Kostenposition. Ist im Mietvertrag nichts vereinbart, gilt die Wohnfläche; für gemessenen Verbrauch der Verbrauch, für Heizung die Heizkostenverordnung und bei einer Eigentumswohnung der Schlüssel der Gemeinschaft.',
  },
  // #141: Der Hinweis „Umlageschlüssel anders als im Vorjahr“ verweist hierher. Wortlaut des
  // § 556a BGB und des § 6 Abs. 4 HeizkostenV nachgelesen auf gesetze-im-internet.de am 01.10.2026.
  keyChange: {
    topic: 'costs',
    title: 'Wechsel des Umlageschlüssels',
    short: 'Ein vereinbarter Umlageschlüssel gilt weiter, bis er geändert wird: mit Zustimmung der Mieter, oder einseitig durch Ihre Erklärung in Textform, aber nur vor Beginn eines Abrechnungszeitraums und nur hin zu einer Verteilung nach erfasstem Verbrauch oder erfasster Verursachung.',
    example: `Müllabfuhr 900 € bisher nach Personen: Ein Haushalt mit 4 von 6 Personen trug 600 €. Nach Wohnfläche mit 60 von 180 m² wären es 300 €. Ohne Zustimmung der Mieter bleibt es bei den Personen, denn ein Wechsel zur Fläche ist keiner hin zum Verbrauch.`,
    norm: '§ 556a Abs. 2 und Abs. 3 BGB, § 6 Abs. 4 HeizkostenV',
    needed: 'Nur wenn Sie einen Schlüssel anders wählen als im Vorjahr. Bei einer vermieteten Eigentumswohnung gilt, soweit nichts anderes vereinbart ist, der jeweils geltende Maßstab der Gemeinschaft; ändert die Gemeinschaft ihn, ändert er sich auch gegenüber dem Mieter. Widerspricht er billigem Ermessen, wird nach Absatz 1 umgelegt, in der Regel nach Wohnfläche. Für Heizung und Warmwasser gilt vorrangig § 6 Abs. 4 HeizkostenV: Dort darf der Maßstab für künftige Abrechnungszeiträume auch aus anderen sachgerechten Gründen geändert werden.',
  },
  distributionBasis: {
    topic: 'costs',
    title: 'Verteilbasis',
    short: 'Die Gesamtmenge, durch die geteilt wird, etwa die Summe aller Wohnflächen; jede Wohnung trägt ihren Teil davon.',
    example: 'Drei Wohnungen mit 50, 60 und 70 m² ergeben eine Verteilbasis von 180 m². Die Wohnung mit 60 m² trägt 60/180 = ein Drittel.',
    needed: 'Sie rechnen sie nicht selbst aus, Mietfuchs zeigt sie im Rechenweg. Wichtig ist nur, dass für jede Wohnung der Wert eingetragen ist.',
  },
  // #946: Schalter am Objekt. Gelesen am 13.12.2026 (BGH, Urteil vom 20.01.2016, VIII ZR 93/15, Volltext lexetius.com/2016,65).
  combinedPositions: {
    topic: 'costs',
    title: 'Positionen zusammenfassen',
    short: 'Mehrere Rechnungen derselben Kostenart stehen in der Abrechnung des Mieters als eine Zeile mit ihrer Summe, etwa drei Rechnungen des Schornsteinfegers. Sie schalten es am Objekt ein; erfasst bleibt jede Rechnung einzeln.',
    more: [
      { heading: 'Was zusammengefasst wird', text: 'Nur Positionen mit derselben Kostenart, demselben Umlageschlüssel und derselben Verteilung: dieselben Wohnungen, dieselbe Gesamtmenge, derselbe Anteil des Mieters und dieselben Tage des Mieters im Zeitraum. Ist ein Leistungszeitraum angegeben, muss er gleich sein und im Abrechnungszeitraum liegen. Weicht eine Position davon ab, bleibt sie eine eigene Zeile, damit der Mieter jede Zeile nachrechnen kann.' },
      { heading: 'Was nie zusammengefasst wird', text: '„Sonstige Betriebskosten“ und „Sonstige, nur Gewerbe laut Vertrag“: Das sind Sammelbegriffe, und der Mieter muss jede Position einzeln prüfen können. Heizung und Warmwasser, weil Brennstoff und Mengen zur Heizkostenabrechnung gehören. Abzüge und Gutschriften, etwa der Abzug des Betriebsstroms vom Allgemeinstrom, damit sie auf dem Ausdruck sichtbar bleiben. Dazu eine Position, deren Leistungszeitraum über den Abrechnungszeitraum hinausgeht oder außerhalb liegt, etwa eine Nachveranlagung für das Vorjahr.' },
      { heading: 'Warum das zulässig ist', text: 'Die Abrechnung muss je Kostenart die Gesamtkosten nennen, nicht jede einzelne Rechnung; die Einzelbeträge sieht der Mieter bei der Belegeinsicht. Der Anteil der Zeile ist die Summe der Anteile je Rechnung, also centgenau derselbe Betrag wie ohne Zusammenfassen.' },
      { heading: 'Was einzeln bleibt', text: 'Rechenweg, Kontrollansicht, Belegmappe, die Tabelle nach § 35a EStG, die Steuerübersicht und eine E-Rechnung nennen weiter jede Position. Eine abgeschlossene Abrechnung druckt so, wie sie beim Abschluss stand.' },
    ],
    example: 'Schornsteinfeger 120 €, 80 € und 40 €, verteilt nach 60 von 240 m²: Die Zeile nennt 240 € Gesamtkosten und Ihren Anteil 30 € + 20 € + 10 € = 60 €.',
    norm: 'BGH, Urteil vom 20.01.2016, VIII ZR 93/15, Rn. 11, 17, 20 und 21',
    needed: 'Nein. Es ist nur eine Frage der Übersicht, etwa bei vielen kleinen Rechnungen; ohne den Schalter steht jede Position in einer eigenen Zeile.',
  },
  billingUnit: {
    topic: 'costs',
    title: 'Abrechnungseinheit',
    short: 'Die Wohnungen, die gemeinsam abgerechnet werden; eine Wohnung außerhalb, etwa ein Laden mit eigener Abrechnung, bleibt ganz außen vor.',
    example: 'Haus mit drei Wohnungen und einem Laden: Die drei Wohnungen bilden die Abrechnungseinheit. Von 1.200 € Grundsteuer ziehen Sie zuerst den Anteil des Ladens ab, etwa 300 €; nur die übrigen 900 € verteilen sich auf die Wohnungen.',
    needed: 'Nur wenn nicht alle Einheiten gemeinsam abgerechnet werden. Sonst gehört jede Wohnung dazu. Nehmen Sie eine Einheit heraus, gehört auch ihr Anteil an gemeinsamen Rechnungen heraus, sonst tragen ihn die Mieter mit.',
  },
  granny: {
    topic: 'tenants',
    title: 'Einliegerwohnung',
    short: 'Eine kleinere zweite Wohnung in einem Haus, das Sie selbst bewohnen; Sie rechnen die Betriebskosten nur mit dieser einen Mietpartei ab, Ihren eigenen Anteil tragen Sie selbst.',
    example: 'Ihre Wohnung hat 120 m², die Einliegerwohnung 45 m², zusammen 165 m². Von 600 € Grundsteuer nach Wohnfläche trägt die Mieterin 600 € × 45/165 = 163,64 €, die übrigen 436,36 € sind Ihr Eigenanteil.',
    norm: '§ 556a Abs. 1 BGB, § 2 HeizkostenV',
    needed: 'Wenn Sie im eigenen Haus eine Einliegerwohnung vermieten. Legen Sie ein Objekt an, Ihre eigene Wohnung als selbstgenutzt mit Fläche und Personen, die Einliegerwohnung als vermietet. Hat nur die Einliegerwohnung einen Zwischenzähler, legen Sie den Zähler des Hauses als Hauptzähler ohne Wohnung an: Dann zahlt die Mieterin ihren gemessenen Verbrauch, und der Rest ist Ihr Eigenanteil. Dieser Eigenanteil ist privat und steuerlich nicht abziehbar; in die Anlage V gehören die Kosten des Gebäudes nur zu dem Teil, der auf die vermietete Fläche entfällt. Bei den Heizkosten dürfen Sie in einem Gebäude mit höchstens zwei Wohnungen, von denen Sie eine selbst bewohnen, mit der Mieterin etwas anderes vereinbaren als die Heizkostenverordnung, etwa eine Warmmiete; ohne eine solche Vereinbarung gilt sie.',
  },
  ownShare: {
    topic: 'tax',
    title: 'Eigenanteil',
    short: 'Der Teil der Kosten, der auf Ihre selbstgenutzte oder unentgeltlich überlassene Wohnung entfällt; Sie tragen ihn selbst, und er ist privat, also nicht als Werbungskosten abziehbar. Für die darin enthaltenen Arbeitskosten können Sie als Bewohner selbst die Steuerermäßigung nach § 35a nutzen. Was Sie wegen Leerstand oder als Rundungsrest tragen, gehört nicht dazu und bleibt Werbungskosten.',
    example: 'Grundsteuer 1.000 € nach Fläche, Ihre Wohnung hat 80 von 200 m²: 400 € sind Eigenanteil, nur die übrigen 600 € gehören in die Anlage V.',
    norm: '§ 9 Abs. 1, § 12 Nr. 1, § 35a EStG',
    needed: 'Wenn Sie selbst im Haus wohnen. Legen Sie Ihre Wohnung dann als selbstgenutzt an, sonst zahlen die Mieter Ihren Teil mit. Das gilt auch für eine Wohnung, die Sie unentgeltlich überlassen. Im Jahr eines Kaufs oder Verkaufs zählt für die Anlage V nur Ihre Eigennutzung in der Zeit, in der Ihnen das Objekt gehört; der private Teil kann dann von der Abrechnung abweichen.',
  },
  mixedUse: {
    topic: 'tax',
    title: 'Teilweise selbstgenutztes Gebäude',
    short: 'Wohnen Sie selbst im Haus, sind dessen Kosten nur zu dem Teil Werbungskosten, der auf den vermieteten Teil entfällt: Was einer Wohnung direkt zuzuordnen ist, gehört ganz zu ihr, die Kosten des ganzen Gebäudes werden nach dem Verhältnis der Wohn- und Nutzflächen aufgeteilt.',
    example: 'Ihre Wohnung hat 120 m², die Einliegerwohnung 60 m², zusammen 180 m². Die Dachreparatur über 1.800 € ist zu 60/180 abziehbar, also 600 €; 1.200 € sind privat. Die Badrenovierung der Einliegerwohnung über 4.000 € ist ganz abziehbar, die in Ihrer Wohnung gar nicht.',
    norm: '§ 9 Abs. 1, § 12 Nr. 1 EStG; BFH, Urteil vom 24.06.2008, IX R 26/06',
    needed: 'Wenn Sie in einem Haus, in dem Sie vermieten, selbst wohnen oder eine Wohnung unentgeltlich überlassen. Legen Sie die eigene Wohnung als selbstgenutzt mit Fläche an; die Steuerübersicht teilt die Werbungskosten dann auf und zeigt den Rechenweg. Eine Reparatur, die nur eine Wohnung betrifft, ordnen Sie unter Kosten bei „Betrifft (für die Steuer)“ dieser Wohnung zu (beim Buchen eines Belegs schon im Eingang), eine Reparatur am Dach nur eines Gebäudeteils den betroffenen Einheiten. Wer zum ersten Mal verhältnismäßig aufteilt, erläutert dem Finanzamt den Maßstab in einer gesonderten Aufstellung; dafür taugt der Ausdruck der Steuerübersicht.',
  },
  // #257: verbilligte Vermietung, an der Wohnung und in der Steuerübersicht. Beispiel aus calc-steuer-verbilligt.test.ts.
  cheapRent: {
    topic: 'tax',
    title: 'Verbilligte Vermietung',
    short: `Vermieten Sie eine Wohnung deutlich unter der ortsüblichen Miete, etwa an Angehörige, sind die Werbungskosten dieser Wohnung nur zum entgeltlichen Teil abziehbar: Liegt das Entgelt unter ${CHEAP.split} % der ortsüblichen Warmmiete, wird geteilt; ab ${CHEAP.paid} % gilt eine auf Dauer angelegte Vermietung als entgeltlich (§ 21 Abs. 2 Satz 2 EStG).`,
    more: [
      `Dazwischen prüft das Finanzamt mit einer Totalüberschussprognose, ob Sie auf Dauer einen Überschuss erzielen.`,
      `Ortsüblich ist die Kaltmiete laut Mietspiegel, jeder Wert innerhalb der Spanne, zuzüglich der umlagefähigen Betriebskosten, auch der, die der Mieter unmittelbar an Versorger zahlt; das Entgelt ist die vereinbarte Kaltmiete zuzüglich der gezahlten Umlagen.`,
      `Welcher Teil einer Rechnung auf die Wohnung entfällt, folgt der Betriebskostenabrechnung. Wo sie nichts sagt, gilt eine Auslegung von Mietfuchs: Gehört eine Wohnung zeitweise nicht zur Abrechnung, zählt ihr Teil dort nach Wohnfläche und Tagen. Fehlt eine Angabe, etwa ein Zählerstand, zählt der Rest des Hauptzählers, ohne Hauptzähler die Wohnfläche. Trägt der Mieter Kosten nicht, etwa bei einer Pauschale, zählt der Anteil, den die Abrechnung dafür bei Ihnen führt.`,
    ],
    example: `Die Tochter zahlt 200 € kalt ohne Vorauszahlung, ortsüblich wären 900 € warm: 2.400 € von 10.800 € im Jahr, also 22,22 %.`,
    exampleMore: [
      `Von einer Dachreparatur über 1.000 €, zu 60/100 nach Fläche dieser Wohnung zuzurechnen, sind 600 € × 2.400/10.800 = 133,33 € abziehbar und 466,67 € nicht.`,
    ],
    norm: '§ 21 Abs. 2 EStG; BFH, Urteil vom 22.02.2021, IX R 7/20 (ortsübliche Miete, Rz. 11 bis 14 und 21); BMF-Schreiben vom 08.10.2004, BStBl I S. 933, Rz. 11 und 13 (Entgelt, Totalüberschussprognose)',
    needed: 'Nur wenn Sie eine Wohnung günstiger als üblich vermieten. Tragen Sie dann an der Wohnung die ortsübliche Warmmiete ein, mit Quelle (meist der Mietspiegel) und Datum; die Steuerübersicht zeigt die Quote, kürzt die Werbungskosten dieser Wohnung, wo das Gesetz es verlangt, und zeigt den Rechenweg. Zahlt der Mieter umlagefähige Kosten unmittelbar an Dritte, etwa Gas für die eigene Heizung oder die Müllabfuhr an die Gemeinde, gehören sie in die ortsübliche Warmmiete und ebenso zum Entgelt; tragen Sie sie in derselben Karte beim Mietverhältnis unter „Direkt gezahlte Kosten“ als Betrag im Monat ein. Sie zählen nur für die Quote, nicht zu Ihren Werbungskosten. Heizt der Mieter selbst und fehlt der Betrag, kürzt Mietfuchs nicht; gehörte die Wohnung zeitweise nicht zur Abrechnung, zählen für diese Zeit die vereinbarten Vorauszahlungen von selbst. Gibt es keine, nennt Mietfuchs die Zeit und kürzt nur, wenn die fehlenden Umlagen nichts ändern könnten; tragen Sie dann auch hier ein, was der Mieter gezahlt hat (0 € genügt). Vorauszahlungen an Sie gehören nicht unter „Direkt gezahlte Kosten“, sie zählten sonst doppelt. Die Abschreibung der Wohnung und Schuldzinsen, die nicht unter den Kosten stehen, sind nach derselben Quote zu kürzen. Umlagefähige Kosten rechnet Mietfuchs der Wohnung mit dem Anteil des Mieters laut Abrechnung zu, die übrigen nach Wohnfläche, ebenso Kosten, die die Abrechnung etwa ohne Zählerstände nicht verteilt hat; Tage ohne verbilligtes Mietverhältnis, auch Leerstand, zählen als entgeltlich. Beides ist eine Auslegung von Mietfuchs. Im Jahr eines Kaufs oder Verkaufs zählt nur die Zeit Ihres Besitzes; Kosten, die Sie nach dem Jahr des Verkaufs zahlen, folgen der Quote des letzten Jahres im Besitz. Zahlt der Mieter die vereinbarte Miete nicht wie vereinbart, prüft das Finanzamt außerdem, ob das Mietverhältnis einem Fremdvergleich standhält (OFD Frankfurt am Main, Rundverfügung vom 17.06.2025, Tz. 1.2); das rechnet Mietfuchs nicht.',
  },
  // #323: getrennt vermietete Garage und Umsatzsteuer; gerechnet seit #890 (Stufe `parking` am Mietverhältnis). § 4 Nr. 12 und § 19 UStG
  // am 24.10.2026 auf gesetze-im-internet.de gelesen, Abschnitt 4.12.2 Abs. 3 UStAE im Umsatzsteuer-Anwendungserlass
  // des BMF (Stand 02.06.2026), die Zeilen am Vordruck „2025AnlV101 – September 2025 –“, Seite 2.
  garageVat: {
    topic: 'tax',
    title: 'Umsatzsteuer bei Garage und Stellplatz',
    short: 'Die Vermietung von Wohnungen ist von der Umsatzsteuer befreit, die Vermietung von Plätzen zum Abstellen von Fahrzeugen nicht. Eine getrennt vermietete Garage oder ein getrennt vermieteter Stellplatz ist deshalb grundsätzlich umsatzsteuerpflichtig, auch wenn eine Privatperson sie mietet.',
    points: [
      `Kleinunternehmerregelung: Wohnungsmieten zählen nicht mit, Garagenmiete und übrige Umsätze schon.`,
      `Steuerfrei, wenn diese Summe im Vorjahr ${SMALL.previousYearEuro.toLocaleString('de-DE')} € und im laufenden Jahr ${SMALL.currentYearEuro.toLocaleString('de-DE')} € nicht überschreitet.`,
      `Garage an Ihren Wohnungsmieter auf demselben Grundstück: laut Finanzverwaltung Nebenleistung der Wohnung, befreit.`,
    ],
    example: `Sie vermieten eine Garage für 60 € im Monat an einen Nachbarn, der keine Wohnung bei Ihnen hat: 720 € im Jahr sind ein steuerpflichtiger Umsatz.`,
    exampleMore: [
      `Für die Kleinunternehmerregelung zählen die Wohnungsmieten nicht mit, wohl aber die Garagenmiete und Ihre übrigen Umsätze als Unternehmer.`,
      `Hat diese Summe im Vorjahr ${SMALL.previousYearEuro.toLocaleString('de-DE')} € nicht überschritten und überschreitet sie im laufenden Jahr ${SMALL.currentYearEuro.toLocaleString('de-DE')} € nicht, ist die Garagenmiete steuerfrei.`,
      `Mietet dagegen Ihr Wohnungsmieter die Garage auf demselben Grundstück, auch mit eigenem Vertrag, ist sie nach Auffassung der Finanzverwaltung eine Nebenleistung zur Wohnung und wie diese befreit.`,
      // #890, Durchsicht M1: auffindbar in der Hilfe-Suche („keine Stellplatz-Einheit“ in Abrechnung und Mietkonto).
      `Mietfuchs rechnet die Umsatzsteuer nur an einer Stellplatz-Einheit, also einer Einheit der Art „Stellplatz oder Garage“. Stellen Sie die Einheit auf eine andere Art um, rechnet es ohne Umsatzsteuer und warnt mit dem Betrag in Abrechnung und Mietkonto.`,
    ],
    norm: '§ 4 Nr. 12 Satz 2, § 19 Abs. 1 und 2 UStG; Abschnitt 4.12.2 Abs. 3 UStAE (Nebenleistung)',
    needed: 'Nur wenn Sie eine Garage oder einen Stellplatz an jemanden vermieten, der nicht zugleich bei Ihnen eine Wohnung im selben Gebäudekomplex oder in unmittelbarer Nähe mietet. Nach Auffassung der Finanzverwaltung ist es auch dann keine Nebenleistung, wenn ein anderer den Stellplatz mietet als die Wohnung, selbst ein Angehöriger im selben Haushalt. Legen Sie die Garage oder den Stellplatz als eigene Einheit der Art „Stellplatz oder Garage“ an; am Mietverhältnis fragt Mietfuchs dann „Vermieten Sie den Stellplatz mit Umsatzsteuer?“. Mit „Ja“ rechnet es die Umsatzsteuer in Mietkonto, Abrechnung und Steuerübersicht, als Kleinunternehmer nicht. Hängt der Stellplatz als eigener Posten am Mietverhältnis der Wohnung, ist er Nebenleistung und wie sie steuerfrei. Ob Umsatzsteuer anfällt und was Sie dem Finanzamt dafür erklären müssen, klären Sie bitte mit Ihrem Steuerberater. Im Vordruck der Anlage V für 2025 stehen die Einnahmen aus der Vermietung von Garagen in Zeile 26, die vereinnahmte Umsatzsteuer in Zeile 27.',
  },
  // #316, Stufe 0 (Spezifikation „Gewerbe und Umsatzsteuer“, sechste Fassung, 0.1, 0.2, 2.4, 15.9): was für die Abrechnung 2026
  // an einen Mieter mit Option gilt; seit S1-7 stellt Mietfuchs die Rechnung beim Abschluss aus. Jede Aussage mit der Quelle,
  // die die Spezifikation nennt; die Duldung der Verwaltung als solche benannt.
  eInvoice2026: {
    topic: 'tax',
    title: 'E-Rechnung für die Abrechnung 2026 an Mieter mit Option',
    short: `Haben Sie bei einem Gewerbemieter auf die Steuerbefreiung verzichtet (Option), ist seine Abrechnung 2026 eine Rechnung mit Umsatzsteuer. Ab ${E_INVOICE_FROM} ausgestellt, muss sie eine E-Rechnung sein; Papier bis ${E_TOLERANCE_UNTIL} duldet nur die Verwaltung, das Gesetz nicht. Mietfuchs stellt sie beim Abschluss der Abrechnung aus, als E-Rechnung, wo das Gesetz sie verlangt.`,
    more: [
      { heading: 'Was das Gesetz sagt', text: `Für Umsätze vor dem ${E_INVOICE_FROM} ist eine sonstige Rechnung, also auf Papier oder, mit Zustimmung des Mieters, als PDF, nur bis ${OTHER_INVOICE_UNTIL} zulässig (§ 27 Abs. 38 Nr. 1 UStG). Nr. 2 hilft bei der Abrechnung 2026 nicht, denn sie gilt nur für Umsätze ab ${E_INVOICE_FROM}. Die E-Rechnung ist Pflicht, wenn Sie und Ihr Mieter im Inland ansässig sind und er die Räume für sein Unternehmen mietet (§ 14 Abs. 2 Satz 2 Nr. 1 UStG); ausgenommen sind Kleinbetragsrechnungen (§ 33 Satz 4 UStDV).` },
      { heading: 'Frist und Ordnungswidrigkeit', text: `Die Rechnung ist innerhalb von ${INVOICE_DUE_WORD} Monaten nach Ausführung der Leistung auszustellen (§ 14 Abs. 2 Satz 2 UStG), für die Miete Dezember 2026 also bis ${INVOICE_DUE_DECEMBER}. Dass die Frist der Abrechnung an der letzten Monatsmiete des Zeitraums hängt, ist eine Auslegung. Wer die Rechnung vorsätzlich oder leichtfertig nicht oder nicht rechtzeitig ausstellt, handelt ordnungswidrig (§ 26a Abs. 2 Nr. 1 UStG).` },
      { heading: 'Duldung der Verwaltung', text: `Nach den Antworten des Bundesfinanzministeriums auf häufige Fragen zur E-Rechnung (Frage 11, Stand 30.11.2026) kann eine bis ${E_TOLERANCE_UNTIL} ausgestellte und übermittelte Rechnung über einen Umsatz vor dem ${E_INVOICE_FROM} auch als sonstige Rechnung erteilt werden. Das steht nicht im Gesetz und nicht im Bundessteuerblatt, es widerspricht dem Wortlaut von § 27 Abs. 38 Nr. 1 UStG, und ein Gericht ist daran nicht gebunden. Eine sonstige statt der geschuldeten E-Rechnung ist keine Ordnungswidrigkeit (BMF-Schreiben vom 15.10.2026, Rn. 28). Außerhalb der Übergangsregeln berechtigt sie Ihren Mieter dem Grunde nach nicht zum Vorsteuerabzug (UStAE 15.2a Abs. 1 Sätze 3 und 4); eine später ausgestellte E-Rechnung, die auf sie verweist, berichtigt sie aber rückwirkend (UStAE 15.2a Abs. 7; BMF-FAQ Frage 12b).` },
      { heading: 'Ab Januar 2027 außerdem', text: `Die Voranmeldungen für 2027 sind jeweils bis zum ${RETURN_DAY}. Tag nach Ablauf des Voranmeldungszeitraums abzugeben, sofern das Finanzamt Sie nicht davon befreit hat (§ 18 Abs. 1 Satz 1, Abs. 2 UStG). Vermieten Sie daneben steuerpflichtig, etwa Stellplätze an Fremde: Lag Ihr Gesamtumsatz 2026 über ${SMALL.previousYearEuro.toLocaleString('de-DE')} €, sind Sie 2027 kein Kleinunternehmer mehr (§ 19 Abs. 1 Satz 1 UStG); steuerfreie Mieten zählen dabei nicht mit (§ 19 Abs. 2 Satz 1 Nr. 1 UStG). Mietfuchs rechnet für beides nichts.` },
      { heading: 'Mietvertrag als Dauerrechnung', text: `Dient Ihr Mietvertrag als Dauerrechnung, genügt er ohne E-Rechnung nur, wenn er zulässigerweise als sonstige Rechnung erteilt wurde: vor dem ${E_INVOICE_FROM} oder für Umsätze 2027 bei einem Gesamtumsatz des Vorjahres bis ${E_INVOICE.smallFirmTurnoverEuro.toLocaleString('de-DE')} € (§ 27 Abs. 38 Nr. 2 UStG; UStAE 14.1 Abs. 19 Satz 4).` },
    ],
    example: `Sie schreiben die Abrechnung 2026 Ihres Ladenmieters mit Option im März 2027: ${E_EXAMPLE_NET_EURO.toLocaleString('de-DE')} € netto und ${E_EXAMPLE_VAT_EURO.toLocaleString('de-DE')} € Umsatzsteuer. Sie muss eine E-Rechnung sein und, ${INVOICE_DUE_WORD} Monate nach der Miete für Dezember gerechnet, spätestens am ${INVOICE_DUE_DECEMBER} ausgestellt werden.`,
    norm: '§ 14 Abs. 2 Satz 2 Nr. 1, § 18 Abs. 1 Satz 1 und Abs. 2, § 19 Abs. 1 Satz 1 und Abs. 2 Satz 1 Nr. 1, § 26a Abs. 2 Nr. 1, § 27 Abs. 38 Nr. 1 und 2 UStG; § 33 Satz 4 UStDV; UStAE 14.1 Abs. 19 Satz 4',
    needed: 'Nur wenn Sie Gewerberäume an einen Unternehmer vermieten und auf die Steuerbefreiung verzichtet haben (§ 9 UStG). Geben Sie die Option am Mietverhältnis an, weist Mietfuchs die Umsatzsteuer auf der Abrechnung aus und stellt beim Abschluss die Rechnung aus, als E-Rechnung, wo das Gesetz sie verlangt. Mietfuchs erklärt hier nur die Rechtslage und ersetzt keine Steuerberatung.',
  },
  // #316, Stufe 0 (Spezifikation 2.3, 15.16; § 14c UStG): Endet die Umsatzsteuer, hängt die Berichtigung am Grund.
  optionEnd: {
    topic: 'tax',
    title: 'Option beenden',
    short: 'Endet die Umsatzsteuer eines Gewerbemietverhältnisses, während Rechnungen mit Steuer für die Zeit danach bestehen, hängt die Berichtigung am Grund. Fallen die Voraussetzungen beim Mieter weg, berichtigen Sie ohne Zustimmung des Finanzamts; nehmen Sie die Option zurück, nur auf Antrag und mit seiner Zustimmung.',
    more: [
      { heading: 'Voraussetzungen fallen weg', text: 'Verliert der Mieter eine Voraussetzung des Verzichts (§ 9 UStG), etwa weil in den Räumen nun eine Arztpraxis steuerfreie Umsätze ausführt oder er Kleinunternehmer wird, ist die Option ab dann unwirksam und die ausgewiesene Steuer unrichtig (§ 14c Abs. 1 Satz 1 UStG). Sie berichtigen sie gegenüber dem Mieter entsprechend § 17 Abs. 1 UStG, ohne Zustimmung des Finanzamts (§ 14c Abs. 1 Satz 2 UStG).' },
      { heading: 'Sie nehmen die Option zurück', text: 'Dann gilt § 14c Abs. 2 Sätze 3 bis 5 UStG entsprechend (§ 14c Abs. 1 Satz 3 UStG). Berichtigen dürfen Sie nur, soweit die Gefährdung des Steueraufkommens beseitigt ist, Ihr Mieter also die Vorsteuer nicht abgezogen oder an das Finanzamt zurückgezahlt hat. Die Berichtigung beantragen Sie schriftlich beim Finanzamt und nehmen sie nach dessen Zustimmung für den Zeitraum vor, in dem diese Voraussetzungen eingetreten sind.' },
      { heading: 'Das Mietverhältnis endet', text: 'Endet das Mietverhältnis selbst, ist nichts zu berichtigen: Die Steuer war bis zum Ende richtig. Bestehen keine Rechnungen mit Steuer für die Zeit nach dem Ende, ist ebenfalls nichts zu tun.' },
      { heading: 'Kleinunternehmer mit Steuerausweis', text: 'Weist ein Kleinunternehmer Umsatzsteuer aus, obwohl er dazu nicht berechtigt ist, schuldet er sie (§ 14c Abs. 2 Satz 1 UStG); berichtigen darf er ebenfalls nur auf Antrag und mit Zustimmung des Finanzamts (§ 14c Abs. 2 Sätze 3 bis 5 UStG).' },
    ],
    example: 'Ihr Mietvertrag weist als Dauerrechnung 190 € Umsatzsteuer im Monat aus, die Option endet zum 30.06. Für Juli bis Dezember stehen 6 × 190 € = 1.140 € Steuer in der Rechnung, die Sie schulden, bis Sie sie berichtigen.',
    norm: '§ 14c Abs. 1 Sätze 1 bis 3, Abs. 2 Sätze 1, 3 bis 5, § 17 Abs. 1 UStG',
    needed: 'Nur wenn Sie für einen Gewerbemieter auf die Steuerbefreiung verzichtet haben (§ 9 UStG) und diese Umsatzsteuer endet, während Rechnungen mit Steuer für die Zeit danach bestehen, etwa ein Mietvertrag als Dauerrechnung. Eine Rechnung, die Mietfuchs ausgestellt hat, berichtigt es beim neuen Abschluss der Abrechnung: beim Wegfall der Voraussetzungen sofort, nach Rücknahme der Option erst, wenn Sie am Mietverhältnis den Tag der Zustimmung des Finanzamts eingetragen haben. Den Antrag beim Finanzamt stellen Sie selbst; einen Mietvertrag als Dauerrechnung berichtigt Mietfuchs nicht. Mietfuchs erklärt hier nur die Rechtslage und ersetzt keine Steuerberatung.',
  },
  // #316, Stufe 1 (Plan S1-9; Spezifikation „Gewerbe und Umsatzsteuer“, 2.1 bis 2.4, 5.6, 15.1, 15.14, 15.16, 16.1, 17.3):
  // die Begriffe zur Abrechnung mit Umsatzsteuer, so wie S1-1 bis S1-7 sie rechnen. Jede Rechtsaussage mit der Quelle, die
  // die Spezifikation im Original gelesen hat; was offen ist, steht als offen da. Keine Zusage für spätere Fassungen.
  vatOption: {
    topic: 'tax',
    title: 'Option zur Umsatzsteuer',
    short: 'Die Miete für Gewerberäume ist wie die für Wohnungen von der Umsatzsteuer befreit. Vermieten Sie an einen Unternehmer, der die Räume ausschließlich für Umsätze nutzt, die den Vorsteuerabzug nicht ausschließen, können Sie auf die Befreiung verzichten. Dann tragen Miete und Nebenkosten Umsatzsteuer, und Mietfuchs rechnet sie, wenn Sie es am Mietverhältnis angeben.',
    more: [
      { heading: 'Wer optieren kann', text: 'Nur gegenüber einem Unternehmer für dessen Unternehmen und nur, soweit er die Räume ausschließlich für Umsätze verwendet, die den Vorsteuerabzug nicht ausschließen; die Voraussetzungen weisen Sie nach (§ 9 Abs. 1 und 2 UStG). Bis 5 % schädlicher Nutzung beanstandet die Verwaltung nicht (UStAE 9.2 Abs. 3). Arztpraxen, Banken und Versicherungsvertreter erfüllen das meist nicht. Kleinunternehmer können nicht optieren (§ 19 Abs. 1 Satz 2 UStG); Mietfuchs rechnet dann keine Umsatzsteuer und warnt mit dem Betrag, der sonst angefallen wäre.' },
      { heading: 'Nur ein Teil der Räume', text: 'Verzichten lässt sich nur nach räumlichen Teilen, nicht nach einer Quote (UStAE 9.1 Abs. 6). Eine Option nur für einen Teil der Räume rechnet Mietfuchs nicht, und an der Frage zur Nutzung wählen Sie nur „Ja, bestätigt am …“ oder „Nein oder weiß nicht“. Nutzt der Mieter nur einen Teil der Räume für Umsätze mit Vorsteuerabzug, klären Sie mit Ihrem Steuerberater, was gilt: Die volle Steuer auf alle Räume wiese zu viel aus, und zu viel ausgewiesene Steuer schulden Sie (§ 14c Abs. 1 UStG).' },
      { heading: 'Nur wenn vereinbart', text: 'Zusätzlich zur Miete zahlt der Mieter die Umsatzsteuer nur, wenn das vereinbart ist (BGH XII ZR 29/24, Leitsatz 1). Kommt sie laut Vertrag nicht hinzu oder wissen Sie es nicht, rechnet Mietfuchs die Steuer aus den Beträgen heraus (UStAE 10.1 Abs. 3 Satz 4), und Sie tragen sie aus der vereinbarten Miete.' },
    ],
    example: 'Ein Steuerbüro mietet Ihren Laden für 1.500 € netto im Monat, die Umsatzsteuer ist zusätzlich vereinbart. Mit Option zahlt es 1.500 € + 285 € = 1.785 € im Monat und zieht die 285 € als Vorsteuer ab.',
    norm: '§ 9 Abs. 1 und 2, § 14c Abs. 1, § 19 Abs. 1 Satz 2 UStG; UStAE 9.1 Abs. 6, 9.2 Abs. 3; BGH XII ZR 29/24, Leitsatz 1; UStAE 10.1 Abs. 3 Satz 4',
    needed: 'Nur wenn Sie Gewerberäume an einen Unternehmer vermieten und auf die Steuerbefreiung verzichtet haben. Die Fragen dazu stehen am Mietverhältnis, sobald die Einheit die Art „Gewerbe (Laden, Praxis, Büro)“ hat; wer nur Wohnungen vermietet, sieht sie nicht. Mietfuchs erklärt hier nur die Rechtslage und ersetzt keine Steuerberatung.',
  },
  vatConfirmation: {
    topic: 'tax',
    title: 'Bestätigung der Nutzung je Jahr',
    short: 'Dass der Mieter die Räume weiter für Umsätze mit Vorsteuerabzug nutzt, weisen Sie nach; die Verwaltung erwartet im Einzelfall zumindest eine jährliche Bestätigung. Mietfuchs fragt deshalb je Jahr am Mietverhältnis danach. Fehlt die Antwort für das laufende Jahr, erinnert das Cockpit.',
    more: [
      { heading: 'Was die Antwort bewirkt', text: '„Ja, bestätigt am …“ hält den Tag der Bestätigung fest. „Nein oder weiß nicht“ heißt, dass die Voraussetzungen der Option in diesem Jahr fehlen: Mietfuchs rechnet dann keine Umsatzsteuer und warnt mit dem Betrag, der sonst angefallen wäre. Eine schon ausgestellte Rechnung mit Steuer für dieses Jahr berichtigt es beim nächsten Abschluss ohne Zustimmung des Finanzamts (§ 14c Abs. 1 Satz 2 UStG).' },
    ],
    example: 'Ihr Mieter, ein Handwerksbetrieb, bestätigt Ihnen am 15.01.2027 schriftlich, dass er die Räume 2027 weiter nur für seinen Betrieb nutzt. Sie wählen für 2027 „Ja, bestätigt am …“ und tragen den 15.01.2027 ein.',
    norm: '§ 9 Abs. 2 UStG; UStAE 9.2 Abs. 4; § 14c Abs. 1 Satz 2 UStG',
    needed: 'Nur bei einem Mietverhältnis mit Option zur Umsatzsteuer, einmal je Jahr.',
  },
  prepaymentInvoice: {
    topic: 'tax',
    title: 'Rechnung über die Vorauszahlungen',
    short: 'Weist Ihr Mietvertrag die monatlichen Beträge mit Umsatzsteuer als Rechnung aus, setzt die Abrechnung die gezahlten Vorauszahlungen und ihre Steuer ab. Ohne solche Rechnung weist sie die Steuer des ganzen Jahres aus und zieht die Vorauszahlungen nur als Zahlung ab. Mietfuchs fragt das am Mietverhältnis und stellt erst mit einer klaren Antwort eine Rechnung aus.',
    more: [
      { heading: 'Was als Rechnung zählt', text: '„Ja“ nur, wenn der Vertrag Ihre Steuernummer, eine Nummer und die Umsatzsteuer als festen Betrag nennt. Eine Klausel „zuzüglich Umsatzsteuer, sofern der Vermieter optiert“ ist kein Ausweis, denn die Steuer muss eindeutig, klar und unbedingt ausgewiesen sein (UStAE 14.1 Abs. 18 Satz 3; BFH XI B 33/12 Rn. 12).' },
      { heading: 'Weiß ich nicht', text: 'Beide Wege können falsch sein: Setzt die Abrechnung trotz solcher Rechnungen nichts ab, weisen Sie die Steuer doppelt aus und schulden den Mehrbetrag (§ 14c Abs. 1 UStG), bis eine berichtigte Endrechnung ihn beseitigt (UStAE 14.8 Abs. 10); setzt sie ab, ohne dass es Rechnungen gab, fehlt Ihrem Mieter die Rechnung für seine Vorsteuer. Ohne Antwort und mit „Weiß ich nicht“ wartet die Rechnung deshalb; der Abschluss der Abrechnung geht trotzdem.' },
      { heading: 'Restrechnung', text: 'Statt der Endrechnung, die die Vorauszahlungen absetzt (§ 14 Abs. 5 Satz 2 UStG; UStAE 14.8 Abs. 7), erlaubt die Verwaltung auch eine Rechnung nur über das restliche Entgelt und die Steuer darauf (UStAE 14.8 Abs. 11). Mietfuchs stellt immer die Endrechnung aus, eine Restrechnung nicht.' },
    ],
    example: 'Ihr Laden zahlt im Jahr 2.400 € Vorauszahlungen netto und 456 € Umsatzsteuer, die Kosten sind 2.300 € netto und 437 € Steuer. Mit Rechnung über die Vorauszahlungen weist die Abrechnung 100 € netto und 19 € Steuer als Guthaben aus.',
    exampleMore: [
      'Ohne solche Rechnung weist sie das Entgelt des ganzen Jahres aus, 2.300 € netto und 437 € Umsatzsteuer, und zieht die gezahlten 2.856 € nur als Zahlung ab. Das Guthaben ist mit 119 € dasselbe.',
    ],
    norm: '§ 14 Abs. 5 Satz 2 UStG; § 14c Abs. 1 UStG; UStAE 14.1 Abs. 18 Satz 3; UStAE 14.8 Abs. 7, 10 und 11; BFH XI B 33/12 Rn. 12',
    needed: 'Nur bei einem Mietverhältnis mit Option zur Umsatzsteuer. Die Frage „Enthält Ihr Mietvertrag (oder ein Nachtrag) die Angaben einer Rechnung …“ steht am Mietverhältnis. Mietfuchs erklärt hier nur die Rechtslage und ersetzt keine Steuerberatung.',
  },
  vatOnBackPayment: {
    topic: 'tax',
    title: 'Steuer der Nachzahlung',
    short: 'Die Umsatzsteuer auf eine Nachzahlung aus der Abrechnung gehört nach Auffassung der Verwaltung in den Zeitraum, in dem der Mieter zahlt, nicht in den Monat der Abrechnung. Der Satz richtet sich weiter nach dem Monat der Miete. Ein Guthaben mindert die Steuer erst, wenn Sie es auszahlen oder verrechnen.',
    more: [
      { heading: 'Woher das kommt', text: 'Ändert sich die Bemessungsgrundlage, wird für den Zeitraum berichtigt, in dem die Änderung eingetreten ist (§ 17 Abs. 1 Satz 8, § 18 Abs. 1 Satz 3 UStG). Für eine Rückzahlung ist das der Zeitraum der Rückzahlung (UStAE 17.1 Abs. 2 Satz 3), und für eine nachträgliche Erhöhung des Entgelts gilt das entsprechend (UStAE 17.1 Abs. 2 Satz 4 mit BFH XI R 4/17): maßgeblich ist die tatsächliche Zahlung. Der Satz folgt dem Monat der Miete (BMF-Schreiben vom 30.06.2020, Rz. 24).' },
      { heading: 'Die andere Lesart', text: 'Ob eine Nachzahlung aus der Betriebskostenabrechnung eine solche nachträgliche Erhöhung ist oder schon Teil des vereinbarten Entgelts der monatlichen Mieten (UStAE 13.1 Abs. 1 Satz 3; 13.4 Satz 6), sagt keine Quelle zur Betriebskostenabrechnung ausdrücklich. Nach der anderen Lesart entstünde die Steuer schon mit den Mieten des Jahres. Mietfuchs folgt der Verwaltung; klären Sie die Frage im Zweifel mit Ihrem Steuerberater.' },
      { heading: 'Was Mietfuchs tut', text: 'Mietfuchs weist die Steuer der Nachzahlung in der Rechnung aus. Eine Umsatzsteuer-Voranmeldung erstellt es nicht; den Zeitraum der Zahlung ordnen Sie dort selbst zu.' },
    ],
    example: 'Die Abrechnung 2026 Ihres Ladens ergibt eine Nachzahlung von 1.071 €, darin 171 € Umsatzsteuer. Zahlt der Mieter am 15.04.2027, gehören die 171 € in die Voranmeldung für April oder das zweite Quartal 2027.',
    exampleMore: [
      'Zahlt er zunächst nur 500 €, gehören davon 171 € × 500 / 1.071 = 79,83 € Steuer in den Zeitraum dieser Zahlung.',
    ],
    norm: 'UStAE 17.1 Abs. 2 Satz 4; § 17 Abs. 1 Satz 8, § 18 Abs. 1 Satz 3 UStG; UStAE 17.1 Abs. 2 Satz 3; BFH XI R 4/17 vom 10.04.2019, Rn. 31 und 46; BMF-Schreiben vom 30.06.2020, Rz. 24',
    needed: 'Nur wenn ein Mieter mit Option zur Umsatzsteuer nachzahlt und Sie Umsatzsteuer-Voranmeldungen abgeben. Mietfuchs erklärt hier nur die Rechtslage und ersetzt keine Steuerberatung.',
  },
  parkingComplex: {
    topic: 'tax',
    title: 'Stellplatz im selben Gebäudekomplex',
    short: 'Vermieten Sie einem Wohnungsmieter auch einen Stellplatz, ist dieser als Nebenleistung zur Wohnung steuerfrei. Der Gerichtshof der Europäischen Union verlangt dafür denselben Gebäudekomplex, denselben Vermieter und denselben Mieter. Die Finanzverwaltung lässt auch einen Platz in unmittelbarer Nähe genügen; wie nah das ist, sagt keine Quelle.',
    more: [
      { heading: 'Was das für Sie heißt', text: 'Liegt der Stellplatz im selben Gebäudekomplex wie die Wohnung, sind sich beide einig. Liegt er auf einem anderen Grundstück in der Nähe, hängt die Befreiung an der weiteren Auffassung der Verwaltung (UStAE 4.12.2 Abs. 3); ob eine Entfernung noch unmittelbare Nähe ist, bleibt offen. Mietet ein anderer als der Wohnungsmieter den Platz, auch ein Angehöriger, ist er steuerpflichtig.' },
      { heading: 'Was Mietfuchs rechnet', text: 'Umsatzsteuer für einen Stellplatz rechnet Mietfuchs nur an einer Einheit der Art „Stellplatz oder Garage“ mit eigenem Mietverhältnis: Dort fragt das Mietverhältnis „Vermieten Sie den Stellplatz mit Umsatzsteuer?“, und Nein ist die Voreinstellung. Ein Stellplatz als Posten am Mietverhältnis der Wohnung bleibt ohne Umsatzsteuer. Ob Umsatzsteuer anfällt und was Sie dem Finanzamt dafür erklären, klären Sie bitte mit Ihrem Steuerberater.' },
    ],
    example: 'Der Mieter Ihrer Wohnung im Vorderhaus mietet für 50 € im Monat einen Stellplatz im Hof desselben Grundstücks: steuerfrei als Nebenleistung. Mietet ihn sein erwachsener Sohn, sind 600 € im Jahr ein steuerpflichtiger Umsatz.',
    norm: 'EuGH C-173/88, Rn. 15 und 16; § 4 Nr. 12 Satz 2 UStG; UStAE 4.12.2 Abs. 3',
    needed: 'Nur wenn Sie einem Wohnungsmieter zusätzlich einen Stellplatz vermieten, besonders auf einem anderen Grundstück in der Nähe. Mietfuchs erklärt hier nur die Rechtslage und ersetzt keine Steuerberatung.',
  },
  inputVat: {
    topic: 'tax',
    title: 'Enthaltene Umsatzsteuer der Kosten',
    short: 'Wer mit Option vermietet, legt Kosten mit Umsatzsteuer netto um und rechnet die Steuer auf die Summe; sie fällt auf alle Umlagen, auch auf Grundsteuer und Versicherung. Dafür braucht Mietfuchs an jeder Position, die einen solchen Mieter trifft, die Angabe „Darin enthaltene Umsatzsteuer“, auch „keine“. Fehlt sie, lässt sich die Abrechnung nicht abschließen.',
    more: [
      { heading: 'Viele Positionen auf einmal', text: 'Mit „Umsatzsteuer nachtragen …“ auf der Seite Kosten tragen Sie die Steuer aller Positionen des Zeitraums in einer Liste ein; Grundsteuer, Versicherung und Kosten laut Gemeinschaftsabrechnung sind dort mit „keine“ vorbelegt. Aus einer E-Rechnung im Eingang übernimmt Mietfuchs die Steuer selbst.' },
      { heading: 'Eigentumswohnung', text: 'Kosten aus der Jahresabrechnung der Gemeinschaft legen Sie brutto um, wenn die Gemeinschaft nicht selbst auf die Steuerbefreiung verzichtet hat (BGH XII ZR 29/24, Leitsatz 3, Rn. 22 und 31).' },
      { heading: 'Ohne vereinbarten Zuschlag', text: 'Kommt die Umsatzsteuer laut Vertrag nicht zur Miete hinzu, zahlt der Mieter nicht mehr als ohne Option: Mietfuchs rechnet die Steuer aus seinem Anteil heraus (UStAE 10.1 Abs. 3 Satz 4), und Sie tragen sie aus dem vereinbarten Betrag.' },
    ],
    example: 'Der Hauswart kostet 2.380 €, darin 380 € Umsatzsteuer; auf den Laden entfallen 40 %. Er trägt 952 € − 152 € = 800 € netto, und darauf kommen 19 % Umsatzsteuer, 152 €.',
    norm: '§ 10 Abs. 1 UStG; BGH XII ZR 29/24, Rn. 19, Leitsatz 3; BGH XII ZR 6/20 vom 30.09.2020, Rn. 14; UStAE 10.1 Abs. 3 Satz 4',
    needed: 'Nur wenn im Objekt ein Mietverhältnis mit Option zur Umsatzsteuer besteht; sonst erscheint das Feld an der Kostenposition nicht.',
  },
  municipalFees: {
    topic: 'tax',
    title: 'Gebühren der Gemeinde und Umsatzsteuer',
    short: 'Ob in Gebühren für Müll, Abwasser oder Straßenreinigung Umsatzsteuer steckt, entscheidet der Aussteller, nicht die Kostenart. Eine Gemeinde, die die alte Regel nicht widerrufen hat, rechnet Leistungen bis 2026 regelmäßig ohne Steuer ab; ab 2027 kann auch ein Gebührenbescheid Umsatzsteuer ausweisen. Ein privater Entsorger rechnet mit Steuer.',
    more: [
      { heading: 'Was Mietfuchs fragt', text: 'An einer Gebühr fragt das Feld „Darin enthaltene Umsatzsteuer“, ob der Bescheid oder die Rechnung Umsatzsteuer ausweist. Mietfuchs belegt dort nichts still vor; tragen Sie ein, was auf dem Bescheid steht, auch „keine“.' },
    ],
    example: 'Der Abfallbescheid der Gemeinde über 600 € für 2026 weist keine Umsatzsteuer aus: Sie tragen „keine“ ein. Weist der Bescheid für 2027 714 € aus, darin 114 € Umsatzsteuer, tragen Sie 114 € ein.',
    norm: '§ 2b, § 27 Abs. 22a UStG',
    needed: 'Nur wenn ein Mietverhältnis mit Option zur Umsatzsteuer die Gebühr mitträgt.',
  },
  invoiceNumber: {
    topic: 'tax',
    title: 'Rechnungsnummer',
    short: 'Eine Rechnung braucht eine Nummer, die nur einmal vergeben wird; Lücken sind erlaubt, eigene Nummernkreise etwa je Objekt auch. Mietfuchs bildet sie beim Ausstellen aus dem Kurzzeichen des Objekts, der Art, dem Zeitraum, dem Kurzzeichen des Mietverhältnisses und dem Zeitpunkt in Weltzeit (UTC). Eine vergebene Nummer ändert sich nicht.',
    more: [
      { heading: 'Die Arten', text: 'B steht für die Abrechnung der Betriebskosten, H für eine getrennte Heizkostenabrechnung, K für eine Berichtigung. Die Kurzzeichen vergibt Mietfuchs beim ersten Ausstellen und behält sie.' },
    ],
    example: 'HS4K-B-2026-M7K3-20270115093012 ist die Abrechnung 2026 (B) des Mietverhältnisses M7K3 im Objekt HS4K, ausgestellt am 15.01.2027 um 09:30:12 Uhr Weltzeit, 10:30:12 Uhr in Deutschland.',
    norm: '§ 14 Abs. 4 Satz 1 Nr. 4 UStG; UStAE 14.5 Abs. 10 und 11',
    needed: 'Nur bei Rechnungen mit Umsatzsteuer; Mietfuchs vergibt die Nummer selbst.',
  },
  // #890, Durchsicht S2: „Nutzung ohne Vorsteuerabzug“ beschreibt die Option. Am Stellplatz heißt der Grund `usageLeft`
  // „Gehört ab dann zu Räumen desselben Mieters“; kommen Rechnungen für Stellplätze (Stufe B), braucht er hier eigenen Text.
  invoiceCorrection: {
    topic: 'tax',
    title: 'Berichtigung einer Rechnung',
    short: 'Ändert sich eine ausgestellte Rechnung, stellt Mietfuchs beim nächsten Abschluss eine Berichtigung mit eigener Nummer aus, die auf die erste Rechnung verweist. Endet die Umsatzsteuer, hängt sie am Grund, den Sie am Mietverhältnis wählen. Eine Zahlung nach dem Abschluss ist keine Berichtigung.',
    more: [
      { heading: 'Die Gründe', text: '„Nutzung ohne Vorsteuerabzug“: Die Voraussetzungen der Option sind weggefallen, und Mietfuchs berichtigt sofort, ohne Zustimmung des Finanzamts (§ 14c Abs. 1 Satz 2 UStG). „Option zurückgenommen“ und „Falsch eingetragen: Die Option bestand in diesen Monaten nie“: Berichtigt wird erst, wenn Sie am Mietverhältnis „Zustimmung des Finanzamts vom“ eingetragen haben (§ 14c Abs. 1 Satz 3 mit Abs. 2 Sätze 3 bis 5 UStG); eine Rechnung mit gesondert ausgewiesener Steuer gilt als Ausübung der Option, und deren Rückgängigmachen wirkt erst, wenn die Gefährdung des Steueraufkommens beseitigt ist (UStAE 9.1 Abs. 3 Sätze 6 und 7, Abs. 4 Satz 2). Bis dahin bleibt die Rechnung maßgeblich, und die Abrechnung sagt es. „Mietverhältnis endet“: Die Steuer war bis zum Ende richtig, zu berichtigen ist nichts. Fällt Steuer ohne Grund weg, berichtigt Mietfuchs nicht und fragt am Mietverhältnis nach dem Grund. Nutzt der Mieter die Räume nur teilweise für Umsätze mit Vorsteuerabzug, lässt sich das an der Frage zur Nutzung nicht angeben, und Mietfuchs berichtigt eine Rechnung deshalb nicht von selbst; klären Sie die Berichtigung dann mit Ihrem Steuerberater.' },
      { heading: 'Steuer aus den Vorauszahlungen', text: 'Hat die erste Rechnung Vorauszahlungen mit Steuer abgesetzt, setzt die Berichtigung nur noch deren Entgelt ab. Die Steuer, die der Mieter mit den Vorauszahlungen gezahlt hat, steht als Guthaben im Mietkonto, und Berichtigung und Anschreiben nennen sie. Nach Auffassung der Verwaltung wirkt die Berichtigung erst, wenn Sie diese Steuer zurückzahlen oder verrechnen (UStAE 14c.1 Abs. 5 Satz 4, Abs. 7 Satz 3, Abs. 11).' },
      { heading: 'Form', text: 'Die Berichtigung bezieht sich mit Nummer und Tag auf die erste Rechnung (§ 31 Abs. 5 UStDV; UStAE 14.11 Abs. 1). War die erste eine E-Rechnung, ist auch die Berichtigung eine. Ein Guthaben, das Sie nach dem Abschluss auszahlen, oder eine Zahlung des Mieters danach ändert die Rechnung nicht (UStAE 14.11 Abs. 4).' },
    ],
    example: 'Ihr Laden mit 2.504 € Kosten und 2.400 € Vorauszahlungen netto verliert die Option. Die Berichtigung fordert 104 € nach; die 456 € Umsatzsteuer aus den Vorauszahlungen stehen als Guthaben im Mietkonto.',
    norm: '§ 14c Abs. 1 Sätze 2 und 3, Abs. 2 Sätze 3 bis 5, § 17 Abs. 1 UStG; § 31 Abs. 5 UStDV; UStAE 14.11 Abs. 1 und 4; UStAE 9.1 Abs. 3 Sätze 6 und 7, Abs. 4 Satz 2; UStAE 14c.1 Abs. 5 Satz 4, Abs. 7 Satz 3, Abs. 11',
    needed: 'Nur wenn Mietfuchs für ein Mietverhältnis schon eine Rechnung mit Umsatzsteuer ausgestellt hat und sich danach etwas ändert. Den Antrag beim Finanzamt stellen Sie selbst. Mietfuchs erklärt hier nur die Rechtslage und ersetzt keine Steuerberatung.',
  },
  eInvoiceFormat: {
    topic: 'tax',
    title: 'E-Rechnung im Kernformat',
    short: 'Eine E-Rechnung ist eine Datei in einem strukturierten Format nach der europäischen Norm EN 16931, keine PDF. Mietfuchs schreibt sie als XML-Datei und legt eine lesbare PDF daneben; mit „Rechnung als ZIP herunterladen“ bekommen Sie beide. Maßgeblich ist die XML-Datei.',
    more: [
      { heading: 'Welches Format', text: 'Jedes Format nach EN 16931 ist zulässig (UStAE 14.1 Abs. 11 Satz 3); welches, vereinbaren Sie mit Ihrem Mieter. Mietfuchs schreibt das Kernformat als Cross Industry Invoice (CII). Die PDF trägt dieselben Angaben und den Satz, dass die XML-Datei maßgeblich ist. Übermitteln dürfen Sie die Dateien etwa per E-Mail; einer Zustimmung des Mieters bedarf eine E-Rechnung nicht.' },
      { heading: 'Wann keine E-Rechnung', text: `Eine E-Rechnung verlangt das Gesetz für eine Leistung an einen anderen Unternehmer für dessen Unternehmen, wenn Sie und er im Inland ansässig sind (§ 14 Abs. 2 Satz 2 Nr. 1 UStG); mit Option ist Ihr Mieter ein solcher Unternehmer, und Mietfuchs geht davon aus, dass beide im Inland ansässig sind. Eine Rechnung bis ${SMALL_INVOICE_EURO} € Gesamtbetrag einschließlich Steuer darf immer eine sonstige Rechnung sein, etwa eine PDF (§ 33 Satz 1 und 4 UStDV). Mietfuchs misst die Grenze am Gesamtbetrag der Abrechnung, nicht am Saldo; darunter ist die PDF die Rechnung.` },
    ],
    example: `Die Abrechnung Ihres Ladens weist 2.737 € einschließlich Umsatzsteuer aus, mehr als ${SMALL_INVOICE_EURO} €: Mietfuchs legt beim Abschluss die XML-Datei als E-Rechnung ab und die PDF daneben.`,
    norm: '§ 14 Abs. 1 und Abs. 2 Satz 2 Nr. 1 UStG; § 33 Satz 1 und 4 UStDV; UStAE 14.1 Abs. 11 Satz 3',
    needed: 'Nur wenn Mietfuchs Ihnen eine Rechnung mit Umsatzsteuer ausstellt.',
  },
  invoiceRetention: {
    topic: 'tax',
    title: 'Aufbewahrung ausgestellter Rechnungen',
    short: `Rechnungen bewahren Sie ${RETENTION_WORD} Jahre auf, gerechnet ab dem Ende des Jahres, in dem sie ausgestellt wurden. Mietfuchs legt jede ausgestellte Rechnung in der Dokumentenablage ab und sperrt sie bis zum 31.12. des ${RETENTION_ORDINAL} Jahres. Bis dahin lässt sie sich weder löschen noch ändern, auch nicht über den Verlauf oder ein Backup.`,
    more: [
      { heading: 'Länger, solange Steuern offen sind', text: 'Die Frist läuft nicht ab, soweit und solange die Unterlagen für Steuern von Bedeutung sind, deren Festsetzungsfrist noch nicht abgelaufen ist (§ 147 Abs. 3 Satz 5 AO, über § 14b Abs. 1 Satz 3 UStG). Das kann Mietfuchs nicht berechnen; die Sperre ist eine Mindestfrist, und gelöscht wird nichts von selbst.' },
      { heading: 'Erhaltene Rechnungen', text: `Auch Rechnungen, die Sie erhalten, bewahren Sie als Unternehmer ${RETENTION_WORD} Jahre auf (§ 14b Abs. 1 Satz 1 UStG). An den Belegen Ihrer Kosten setzt Mietfuchs dafür keine Sperre.` },
    ],
    example: `Eine Rechnung vom 15.03.2027 ist bis zum 31.12.${2027 + RETENTION_YEARS} gesperrt.`,
    norm: '§ 14b Abs. 1 Sätze 1 und 3 UStG; § 147 Abs. 3 Satz 5 AO',
    needed: 'Nur wenn Mietfuchs Rechnungen mit Umsatzsteuer ausstellt.',
  },
  useCompensation: {
    topic: 'tax',
    title: 'Nutzungsentschädigung und Umsatzsteuer',
    short: 'Gibt ein Gewerbemieter die Räume nach dem Ende des Mietverhältnisses nicht zurück, schuldet er eine Nutzungsentschädigung in Höhe der vereinbarten oder der ortsüblichen Miete. Ob sie bei einer Option Umsatzsteuer trägt, ist offen; die Verwaltung regelt die Frage nur für Leasing. Mietfuchs führt sie im Mietkonto wie Miete.',
    example: 'Das Mietverhältnis Ihres Ladens endet am 31.03., der Mieter räumt erst am 30.04. Für April schuldet er 1.500 € Nutzungsentschädigung; ob darauf 285 € Umsatzsteuer kommen, ist offen.',
    norm: '§ 546a BGB; UStAE 1.3',
    needed: 'Nur wenn ein Gewerbemieter mit Option nach dem Vertragsende in den Räumen bleibt. Klären Sie die Steuer dann mit Ihrem Steuerberater; Mietfuchs erklärt hier nur die Rechtslage und ersetzt keine Steuerberatung.',
  },
  reverseCharge: {
    topic: 'tax',
    title: 'Steuerschuld des Leistungsempfängers',
    short: 'Beauftragen Sie einen im Ausland ansässigen Handwerker, schulden Sie für seine Werklieferung die Umsatzsteuer selbst, denn als Vermieter sind Sie Unternehmer, auch wenn Sie nur steuerfrei vermieten. Seine Rechnung trägt dann den Vermerk „Steuerschuldnerschaft des Leistungsempfängers“. Mietfuchs rechnet diese Steuer nicht.',
    example: 'Ein Dachdecker mit Sitz in Österreich deckt Ihr Dach für 10.000 € netto neu ein. Sie schulden darauf 19 % Umsatzsteuer, 1.900 €, und melden sie selbst beim Finanzamt an.',
    norm: '§ 13b Abs. 2 Nr. 1, Abs. 5 Satz 1 UStG; § 2 Abs. 1 UStG',
    needed: 'Nur wenn Sie Handwerker oder andere Unternehmer aus dem Ausland beauftragen. Klären Sie den Fall mit Ihrem Steuerberater.',
  },
  // #336: vom Mieter übernommene Kosten als Einnahme, nur benannt. Das Urteil des FG Berlin-Brandenburg am Volltext
  // gelesen (IWW-Abrufnummer 253577, Entscheidungsgründe II. 2. a und b); das dort zitierte BFH-Urteil vom
  // 30.09.2003, IX R 9/03, nicht im Volltext, deshalb hier nicht genannt.
  tenantPaidCosts: {
    topic: 'tax',
    title: 'Vom Mieter übernommene Kosten',
    short: 'Übernimmt ein Mieter Kosten, die Sie als Vermieter zu tragen haben, etwa eine Renovierung, die er mit der Miete verrechnet, ist das für die Steuer eine Einnahme aus Vermietung, und zwar im Jahr, in dem der Mieter zahlt. Die Kosten selbst können zugleich Ihre Werbungskosten sein.',
    example: `Der Mieter lässt für 3.000 € renovieren und verrechnet das wie vereinbart mit zwei Monatsmieten zu je 1.500 €. Auf Ihrem Konto kommt in diesen Monaten nichts an, für die Steuer haben Sie trotzdem 3.000 € Einnahmen.`,
    exampleMore: [
      `Ist die Renovierung sofort abziehbarer Erhaltungsaufwand, stehen 3.000 € Werbungskosten dagegen, und der Überschuss ändert sich nicht.`,
    ],
    norm: '§ 8 Abs. 1, § 11 Abs. 1 EStG; FG Berlin-Brandenburg, Urteil vom 11.03.2026, 11 K 11216/24',
    needed: 'Nur wenn ein Mieter Arbeiten oder Rechnungen bezahlt hat, die eigentlich Sie schulden. Mietfuchs kennt solche Zahlungen nicht: Bei „tatsächlich gezahlt“ zählen nur die Zahlungen, die Sie im Mietkonto erfasst haben, und bei den Werbungskosten nur Ihre Kostenpositionen. Ob die Kosten sofort abziehbar sind oder nur über die Abschreibung, und ob auch Arbeiten dazugehören, die der Mieter nach dem Mietvertrag ohnehin schuldet, klären Sie bitte mit Ihrem Steuerberater.',
  },
  vacancy: {
    topic: 'tenants',
    title: 'Leerstand',
    short: 'Eine Wohnung ohne Mieter; ihren Anteil an den Kosten trägt der Vermieter und nicht die übrigen Mieter.',
    example: `Eine von drei gleich großen Wohnungen steht vier Monate leer: Von 1.200 € Grundsteuer trägt der Vermieter für diese Zeit 400 € × 4/12 = 133,33 €.`,
    exampleMore: [
      `Beim Personenschlüssel setzt Mietfuchs für die leere Wohnung je Leerstandstag eine Person an: Wohnen in den beiden anderen das ganze Jahr 2 und 1 Personen und steht die dritte leer, trägt der Vermieter von 600 € Müllabfuhr 600 € × 365/1.460 = 150 €.`,
    ],
    norm: 'BGH, Urteil vom 31.05.2006, VIII ZR 159/05 (entschieden am Flächenschlüssel); beim Personenschlüssel Auslegung von Mietfuchs, angelehnt an BGH, Beschluss vom 08.01.2013, VIII ZR 180/12 (Einzelfall)',
    needed: 'Mietfuchs rechnet ihn von selbst heraus. Sie müssen nur Ein- und Auszug richtig eintragen. Was Ihnen an Miete entgeht, schätzt der Bericht „Leerstand und Mietausfall“ mit der letzten Miete oder mit der Leerstandsmiete, die Sie an der Wohnung eintragen. Wie eine leere Wohnung beim Personenschlüssel anzusetzen ist, regelt kein Gesetz und ist nicht abschließend geklärt; nach dem BGH kommt es auf den Einzelfall an, und eine fiktive Person für die Zeit des Leerstands kommt in Betracht; im Einzelfall hält er es auch für vertretbar, den Leerstand ganz außer Acht zu lassen. Mietfuchs setzt eine Person je Leerstandstag an; das ist eine Auslegung von Mietfuchs. Bei Kosten, die von der Personenzahl abhängen (etwa Wasser nach Personen), kann eine andere Aufteilung angemessener sein, zum Beispiel in Grund- und Verbrauchskosten.',
  },
  // #259: Die Hinweise `usage.changed` und `usage.tenancy-conflict` verweisen hierher. Das Beispiel rechnet
  // calc-nutzungswechsel.test.ts in derselben Gestalt nach (Fläche, 181 und 184 Tage).
  usageChange: {
    topic: 'tenants',
    title: 'Nutzungswechsel',
    short: 'Ziehen Sie in eine Wohnung ein, die vorher vermietet war, oder vermieten Sie Ihre bisher selbstgenutzte Wohnung, wechselt ihre Nutzung im Laufe des Jahres. Mietfuchs rechnet jeden Abschnitt nach seinen Tagen: in der Zeit der Eigennutzung ist der Anteil Ihr Eigenanteil, in der vermieteten Zeit trägt ihn der Mieter, und eine Zeit ohne Mieter ist Leerstand.',
    example: 'Grundsteuer 1.000 € nach Fläche, Ihre Wohnung hat 80 von 200 m². Sie wohnen dort bis 30.06.2025 und vermieten ab 01.07.2025: Ihr Eigenanteil ist 1.000 € × 80/200 × 181/365 = 198,36 €, der Mieter trägt 1.000 € × 80/200 × 184/365 = 201,64 €.',
    norm: '§ 556a Abs. 1 BGB (Verteilung nach dem Anteil der Wohnfläche); zum Leerstand BGH, Urteil vom 31.05.2006, VIII ZR 159/05. Steuerlich sind Aufwendungen für eine zunächst selbst bewohnte, danach leer stehende Wohnung nur abziehbar, wenn der Entschluss zu vermieten durch ernsthafte und nachhaltige Vermietungsbemühungen belegt ist (BFH, Urteil vom 28.10.2008, IX R 1/07).',
    needed: 'Wenn eine Einheit im Jahr die Nutzung wechselt. Tragen Sie den Wechsel in den Stammdaten der Einheit unter „Nutzungswechsel“ mit dem Tag ein, ab dem die neue Nutzung gilt; die Angabe „Nutzung“ gilt dann bis zum ersten Wechsel. Ein Mietverhältnis zählt nur in der vermieteten Zeit. Mietfuchs nimmt an, dass die Kosten gleichmäßig über das Jahr anfallen, und teilt sie nach Tagen; das ist eine Auslegung von Mietfuchs.',
  },
  // #573: Die Hinweise `unit.rooms-area`, `rooms.outside-basis`, `rooms.household-cost`, `rooms.zero-area` und `rooms.zero-area-outside` verweisen hierher. Das Beispiel
  // rechnet glossary.test.ts nach (Fläche je Zimmer und Verbrauch).
  roomOfFlat: {
    topic: 'tenants',
    title: 'Zimmer einer Wohnung (WG)',
    short: 'Vermieten Sie die Zimmer einer Wohnung einzeln, jeweils mit eigenem Vertrag, legen Sie die Wohnung an und jedes Zimmer als Einheit „in der Wohnung“; die Wohnung selbst hat kein Mietverhältnis, die Zimmer zählen mit ihrer Fläche anteilig an der Wohnung.',
    example: `Die Wohnung hat 90 m² und drei Zimmer mit 20, 15 und 25 m², zusammen 60 m². Jedes Zimmer zählt mit dem Anteil an den 90 m²: 90 m² × 20/60 = 30 m², 90 m² × 15/60 = 22,5 m² und 90 m² × 25/60 = 37,5 m²; so zählt die ganze Wohnung mit Küche, Bad und Flur genau einmal.`,
    exampleMore: [
      `Der Kaltwasserzähler der Wohnung zeigt 30 m³: Nach Fläche der Zimmer entfallen 30 m³ × 20/60 = 10 m³, 7,5 m³ und 12,5 m³ auf die Zimmer, nach Personentagen im Verhältnis der Tage, an denen die Mieter im Zimmer wohnten.`,
    ],
    norm: '§ 556a Abs. 1 BGB (ohne Vereinbarung die Wohnfläche; ein erfasster Verbrauch ist nach einem Maßstab umzulegen, der ihm Rechnung trägt); BGH, Urteil vom 25.11.2009, VIII ZR 69/09 (Vorwegabzug unbedenklich, Rest nach Wohnfläche zulässig); §§ 1, 2, 4 Abs. 3, § 12 Abs. 1 HeizkostenV; § 556 Abs. 1 BGB, § 1 BetrKV',
    needed: `Wenn Sie eine Wohnung zimmerweise vermieten, jeder Mieter mit eigenem Vertrag. Legen Sie die Wohnung mit ihrer Gesamtfläche an und jedes Zimmer als eigene Einheit; dort wählen Sie „Liegt als Zimmer in der Wohnung“. Mietverhältnisse, Nutzung und Personen gehören an die Zimmer, nicht an die Wohnung. Jeder Zimmermieter ist eigener Mieter, seine Abrechnung richtet sich nach seinem Vertrag und § 556a BGB; fehlt eine Vereinbarung, gilt die Wohnfläche. Der Zähler der Wohnung (Kaltwasser, Strom, Sonstiges) erfasst den Verbrauch der Wohnung, nicht den des Zimmers: Er geht deshalb zuerst auf die Wohnung, und innerhalb teilen Sie ihn bei der Kostenposition nach Fläche oder Personentagen auf die Zimmer. Für Zimmer ohne eigenen Zähler gibt es keinen erfassten Verbrauch, der vorginge. Heizung: Jeder Zimmermieter ist Nutzer im Sinne von § 1 HeizkostenV, die Verordnung geht abweichenden Vereinbarungen vor (§ 2). Mietfuchs legt § 4 Abs. 3 so aus, dass die Erfassung in den Zimmern genügt: Wärme-, Warmwasser- und Heizkostenverteilerzähler hängen an den Zimmern. Ein Wärmezähler der ganzen Wohnung, nach Fläche auf die Zimmer geteilt, wäre nach dieser Auslegung keine Verbrauchserfassung je Nutzer; die Mieter dürften dann um ${CUT} % kürzen (§ 12 Abs. 1 HeizkostenV). Einen solchen Zähler an der Wohnung nimmt Mietfuchs nicht an; wird die Heizung der WG nach Fläche oder Personen geteilt, gelten die vorhandenen Hinweise zum Kürzungsrecht nach § 12 HeizkostenV. Ob eine Gastherme, die nur die Wohngemeinschaft beheizt, unter die Verordnung fällt, ist ungeklärt. Eine Wohnung mit vermieteten Zimmern gilt nicht als selbst bewohnt im Sinne von § 2 HeizkostenV; das ist eine vorsichtige Festlegung von Mietfuchs, entschieden ist die Frage nicht. Strom der Wohnung und Internet sind keine Betriebskosten (§ 556 Abs. 1 BGB, § 1 BetrKV), und eine Vereinbarung macht sie nicht dazu (§ 556 Abs. 4 BGB); Sie dürfen sie gesondert vereinbaren, etwa als Pauschale oder nach Zähler, wer Strom nach Zähler weitergibt, ist dabei Energielieferant mit Pflichten nach dem EnWG. Mietfuchs rechnet solche Positionen auf Wunsch mit ab und weist darauf hin. Wechsel zur WG: Eine Wohnung mit Zimmern hat selbst kein Mietverhältnis. Wollen Sie eine bisher im Ganzen vermietete Wohnung zur WG machen, behalten Sie die Wohnung für die alten Jahre, nehmen sie ab dem Umbau per Nutzungswechsel heraus („nicht beteiligt“) und legen eine neue Wohnung mit Zimmern an.`,
  },
  // #258: Die Hinweise `allocation.not-agreed` und `allocation.other-unanswered` verweisen hierher. Das Beispiel ist
  // das aus calc-vertrag.test.ts.
  notAgreedCosts: {
    topic: 'costs',
    title: 'Nicht vereinbarte Betriebskosten',
    short: 'Betriebskosten trägt ein Mieter nur, soweit sein Mietvertrag es vereinbart. Legt der Vertrag eine Kostenart nicht um, trägt ihren Anteil der Vermieter und nicht die übrigen Mieter.',
    example: `Zwei Wohnungen mit je 50 m², Gartenpflege 1.000 € nach Fläche. Der Vertrag von Mieter A nennt die Gartenpflege nicht: A trägt 0 €, Mieter B wie bisher 1.000 € × 50/100 = 500 €, und die übrigen 500 € trägt der Vermieter.`,
    exampleMore: [
      `Nähme man die Wohnung von A aus den Teilnehmern der Position, trüge B die ganzen 1.000 €; das wäre zu viel.`,
    ],
    norm: '§ 556 Abs. 1 Satz 1 BGB; zur Aufzählung einzelner Kostenarten BGH, Urteil vom 10.10.2007, VIII ZR 279/06. Dass der Anteil beim Vermieter bleibt, ist eine Auslegung von Mietfuchs nach dem Grundsatz zum Leerstand (BGH, Urteil vom 31.05.2006, VIII ZR 159/05).',
    needed: 'Nur wenn ein Mietvertrag einzelne Kostenarten aufzählt und eine davon fehlt, oder bei sonstigen Betriebskosten, die er nicht beim Namen nennt. Verweist der Vertrag allgemein auf die Betriebskosten, trägt der Mieter die Kostenarten der Betriebskostenverordnung außer den sonstigen (BGH, Urteil vom 10.02.2016, VIII ZR 137/15). Tragen Sie bei der Kostenposition ein, welches Mietverhältnis sie laut Vertrag nicht trägt; Mietfuchs rechnet den Anteil dann Ihnen zu und lässt die Position in der Abrechnung dieses Mieters weg.',
  },
  // #316, S1-9 (Nachtrag zu #258): die Hinweise `allocation.not-agreed-commercial` und
  // `allocation.other-unanswered-commercial` verweisen hierher. Leitsätze a bis d und Rn. 14, 24 von XII ZR 120/18
  // gelesen am 07.12.2026 (Regel `commercial-allocation` in shared/law/rules.ts).
  commercialAllocation: {
    topic: 'costs',
    title: 'Nebenkosten bei Gewerbe, Stellplatz oder Lager',
    short: 'Für Mietverhältnisse über Gewerbe, Stellplatz oder Lager gelten § 556 BGB und die Betriebskostenverordnung nicht, denn sie regeln nur Wohnraum. Nebenkosten trägt der Mieter, soweit sein Vertrag ihre Umlage bestimmt oder zumindest bestimmbar vereinbart. Was der Vertrag nicht erfasst, trägt der Vermieter.',
    more: [
      { heading: 'Was der Vertrag erfasst', text: 'Spricht der Vertrag von „Betriebskosten“, erfasst das ohne abweichendes Verständnis der Parteien alle Kostenarten, die bei Vertragsschluss in § 2 der Betriebskostenverordnung standen, auch wenn eine Aufzählung mit dem Wort insbesondere folgt (BGH, Urteil vom 08.04.2020, XII ZR 120/18, Leitsätze b bis d). Kosten außerhalb dieses Katalogs erfasst der Begriff regelmäßig nicht; sie trägt der Mieter nur, wenn der Vertrag sie gesondert nennt (Rn. 24). Dazu gehören nach Auffassung von Mietfuchs die Kosten der Verwaltung, denn § 1 Abs. 2 Nr. 1 BetrKV nimmt sie aus den Betriebskosten aus. Mietfuchs bietet dafür die Kostenart „Sonstige, nur Gewerbe laut Vertrag“.' },
      { heading: 'Ohne Vereinbarung', text: 'Die Lasten der Mietsache trägt der Vermieter (§ 535 Abs. 1 Satz 3 BGB); das Gesetz geht davon aus, dass er sie in die Miete einrechnet. Wer davon abweichen will, braucht eine Vereinbarung, die auch stillschweigend geschlossen sein kann (BGH XII ZR 120/18, Rn. 13).' },
      { heading: 'Formularvertrag', text: 'Ein ausgehandelter Vertrag muss nur bestimmt oder bestimmbar sein. Eine Klausel in einem vorformulierten Vertrag muss die Kosten zudem ausdrücklich und inhaltlich bestimmt nennen, damit der Mieter absehen kann, was auf ihn zukommt (Rn. 14; § 307 Abs. 1 Satz 2 BGB).' },
    ],
    example: 'Ihr Laden mit 100 m² und eine Wohnung mit 100 m², Gartenpflege 1.000 € nach Fläche. Der Gewerbemietvertrag nennt die Gartenpflege nicht und verweist auch nicht allgemein auf die Betriebskosten: Der Laden trägt 0 €, die Wohnung 500 €, Sie 500 €.',
    norm: 'BGH, Urteil vom 08.04.2020, XII ZR 120/18, Leitsätze a bis d, Rn. 13, 14 und 24; § 535 Abs. 1 Satz 3, § 307 Abs. 1 Satz 2 BGB; § 1 Abs. 2 Nr. 1 BetrKV',
    needed: 'Nur wenn Sie eine Einheit als Gewerbe, Stellplatz oder Lager eingetragen haben. Tragen Sie bei der Kostenposition unter „Steht nicht im Mietvertrag von:“ ein, welcher Mieter sie laut Vertrag nicht trägt. Mietfuchs erklärt hier nur die Rechtslage; im Zweifel klären Sie die Auslegung Ihres Vertrags mit einem Anwalt.',
  },
  // #1015: Vorwegabzug für Gewerbe je Kostenposition. Fundstellen gelesen am 18.12.2026 (Entwurf
  // docs/superpowers/specs/2026-12-18-vorwegabzug-design.md); das Beispiel rechnet calc-vorwegabzug.test.ts nach.
  commercialPreDeduction: {
    topic: 'costs',
    title: 'Vorwegabzug für Gewerbe',
    short: 'Verursacht ein Gewerbe im Haus deutlich mehr Kosten als die Wohnungen, ziehen Sie seinen Teil vorweg ab: Ein fester Betrag oder ein Prozentsatz der Rechnung geht an die Gewerbeeinheiten, der Rest wie gewohnt an die übrigen Einheiten.',
    points: [
      'Eintragen bei der Kostenposition unter „Vorwegabzug für Gewerbe“.',
      'Unter mehreren Gewerbeeinheiten verteilt Mietfuchs nach Fläche, bei „nach Einheiten“ nach Einheiten.',
      'Gemessenen Verbrauch ziehen Sie besser über einen Zwischenzähler ab.',
    ],
    example: 'Müllabfuhr 1.000 €, ein Laden und zwei Wohnungen mit je 50 m², 30 % vorweg auf den Laden: Der Laden trägt 300 €, die übrigen 700 € gehen nach Fläche an die Wohnungen, je 350 €.',
    more: [
      { heading: 'Wann er geboten ist', text: 'Bei preisfreiem Wohnraum verlangt ihn das Gesetz nicht (§ 556a Abs. 1 BGB kennt keinen). Ob er im Einzelfall geboten ist, hängt davon ab, wie stark das Gewerbe die Kosten erhöht; das entscheidet Mietfuchs nicht und warnt deshalb auch nicht, wenn er fehlt. Bei preisgebundenem Wohnraum sind Kosten, die nicht für Wohnraum entstanden sind, stets vorweg abzuziehen (§ 20 Abs. 2 Satz 2 NMV 1970).' },
      { heading: 'Fehlt er, wo er geboten wäre', text: 'Dann ist die Abrechnung inhaltlich falsch, nicht formell unwirksam: Der Mieter kann die Zahl beanstanden, die Abrechnung bleibt eine (BGH, Urteil vom 11.08.2010, VIII ZR 45/10). Für die Grundsteuer ist er nicht nötig (BGH, Urteil vom 10.05.2017, VIII ZR 79/16).' },
      { heading: 'Was in der Abrechnung steht', text: 'Als Gesamtkosten genügt der umgelegte Betrag; den Vorwegabzug muss die Abrechnung nicht vorrechnen (BGH, Urteil vom 20.01.2016, VIII ZR 93/15, Rn. 21). Mietfuchs zeigt ihn trotzdem im Rechenweg, damit jeder Mieter seinen Anteil nachrechnen kann.' },
      { heading: 'Betrag brutto oder netto', text: 'Ein fester Betrag ist brutto wie die Rechnung, also einschließlich Umsatzsteuer, wenn die Rechnung sie enthält. Netto eingetragen trügen die übrigen Einheiten die Steuer auf den Teil des Gewerbes mit.' },
      { heading: 'Umbau im Zeitraum', text: 'Ist eine Einheit nur einen Teil des Zeitraums Gewerbe, gehört sie an diesen Tagen zu den Gewerbeeinheiten und an den übrigen zu den übrigen Einheiten; gewogen wird nach Fläche mal Tagen. Ein Wohnungsmieter trägt so nie einen Teil des Vorwegabzugs. Der Vorwegabzug liegt gleichmäßig auf den Tagen, an denen es Gewerbe gibt, der Rest auf den Tagen mit einer Wohnung; Tage ganz ohne Gewerbe oder ganz ohne Wohnung tragen davon nichts. Gibt es an einem Tag zwar eine solche Einheit, gehört aber keine davon zur Abrechnung, tragen Sie den Teil dieses Tages selbst. Eine Einheit, die im ganzen Zeitraum nicht zur Abrechnung gehört, zählt dabei nicht mit. Das ist eine Auslegung von Mietfuchs.' },
      { heading: 'Wie Sie den Betrag finden', text: 'Am genauesten ist eine getrennte Rechnung oder ein Zwischenzähler; dann ist der Abzug der gemessene Teil (BGH, Urteil vom 25.11.2009, VIII ZR 69/09). Sonst schätzen Sie nach einem nachvollziehbaren Maßstab, etwa der Zahl der Mülltonnen des Ladens, und notieren die Grundlage an der Position.' },
    ],
    norm: '§ 556a Abs. 1 BGB; § 20 Abs. 2 Satz 2 NMV 1970; BGH, Urteile vom 25.11.2009, VIII ZR 69/09; vom 11.08.2010, VIII ZR 45/10; vom 20.01.2016, VIII ZR 93/15; vom 10.05.2017, VIII ZR 79/16',
    needed: 'Wenn im Haus eine Einheit als Gewerbe gewählt ist und deren Nutzung bei einer Kostenart spürbar mehr verursacht als die Wohnungen, etwa Müll eines Restaurants, Wasser eines Friseursalons oder die Versicherung wegen eines gefährlichen Betriebs. Ob ein Vorwegabzug in Ihrem Fall geboten ist, entscheidet Mietfuchs nicht; es rechnet, was Sie festlegen. Ist der Mietvertrag dazu ausdrücklich, gilt er.',
  },
  // #830: Mieter mit Hauswarttätigkeiten. Die Hinweise `caretaker.exempt` und `caretaker.fee` verweisen hierher; das
  // Beispiel ist das aus calc-hauswart.test.ts. Wortlaut von § 1 und § 2 BetrKV gelesen am 05.12.2026
  // (gesetze-im-internet.de).
  caretakerTenant: {
    topic: 'costs',
    title: 'Mieter mit Hauswarttätigkeiten',
    short: 'Erledigt ein Mieter Arbeiten im Haus selbst, etwa Treppenhaus, Winterdienst oder Garten, entstehen dafür keine umlagefähigen Kosten. Eine Vergütung dafür sind Kosten für den Hauswart.',
    points: [
      'Markierte Positionen trägt er für diese Zeit nicht; seinen Anteil tragen Sie, nicht die übrigen.',
      'Eine mit der Miete verrechnete Vergütung zählt im Mietkonto als bezahlte Miete, höchstens bis zur Miete.',
      'Umgelegt wird sie nur als Kostenposition „Hauswart“, die Sie erfassen.',
    ],
    example: 'Zwei Wohnungen mit je 50 m², Gartenpflege 1.000 € nach Fläche. Mieter A pflegt den Garten selbst: A trägt 0 €, Mieter B wie bisher 1.000 € × 50/100 = 500 €, und die übrigen 500 € tragen Sie.',
    exampleMore: [
      'Erhält A dafür 50 € im Monat und zahlt nur 450 € statt 500 € Miete, ist jeder Monat im Mietkonto bezahlt; die 600 € im Jahr erfassen Sie als Kosten für den Hauswart.',
    ],
    norm: '§ 556 Abs. 1 BGB; § 1 Abs. 1 BetrKV (nur laufend entstehende Kosten; fiktive Kosten nach Satz 2 nur für Sach- und Arbeitsleistungen des Eigentümers, BGH, Urteil vom 14.11.2012, VIII ZR 41/12); § 2 Nr. 8, 9, 10 und 14 BetrKV; zum Abzug der nicht umlagefähigen Anteile der Hauswartkosten BGH, Urteil vom 20.02.2008, VIII ZR 27/07. Dass der Anteil des Mieters beim Vermieter bleibt, ist eine Auslegung von Mietfuchs nach dem Grundsatz zum Leerstand (BGH, Urteil vom 31.05.2006, VIII ZR 159/05).',
    needed: 'Wenn ein Mieter Arbeiten im Haus selbst übernimmt oder dafür eine Vergütung erhält. Die Tätigkeit tragen Sie beim Mietverhältnis mit dem Monat ein, ab dem er sie erledigt, und wenn sie endet, mit dem letzten Monat. Bei den Kosten markieren Sie nur die Positionen als „vom Mieter als Hauswart erledigt“, die genau diese Arbeit betreffen: Gebühren der Gemeinde, Material oder eine Firma für andere Arbeiten der Kostenart trägt er wie jeder andere. Für die Monate, in denen er die Arbeit erledigt, entfällt sein Anteil nach Tagen. Die Vergütung ist umlagefähig, soweit sie nicht auf Instandhaltung, Instandsetzung, Erneuerung, Schönheitsreparaturen oder Verwaltung entfällt; diesen Teil erfassen Sie gesondert als „Nicht umlagefähig“ und können zeigen, wie Sie ihn ermittelt haben. Soweit der Hauswart Arbeiten wie Reinigung, Winterdienst oder Gartenpflege erledigt, dürfen Kosten für diese Arbeitsleistungen nicht zusätzlich angesetzt werden (§ 2 Nr. 14 BetrKV). Die eigene Arbeit des Mieters dürfen Sie nicht als Kosten ansetzen. Dass die verrechnete Vergütung steuerlich als eingenommene Miete und zugleich als Ausgabe zählt, ist eine Auslegung von Mietfuchs; ob die Tätigkeit ein Arbeitsverhältnis ist, etwa ein Minijob mit Anmeldung und Abgaben, prüft Mietfuchs nicht. Fragen Sie im Zweifel Ihre Steuerberatung.',
  },
  // #982: Kleinreparaturklausel (Entwurf docs/superpowers/specs/2026-12-18-kleinreparatur-design.md). BGH VIII ZR 91/88
  // (Haufe) und VIII ZR 129/91 (dejure.org) gelesen am 18.12.2026; die Beispiele rechnet kleinreparatur.test.ts nach.
  smallRepairClause: {
    topic: 'costs',
    title: 'Kleinreparaturklausel',
    short: 'Nach dieser Klausel zahlt der Mieter kleine Reparaturen an Dingen, die er häufig benutzt, etwa Wasserhähne oder Fenstergriffe. Wirksam ist sie nur mit einer Grenze je Reparatur und einer für das Jahr.',
    points: [
      'Rechnung über der Grenze je Reparatur: Der Mieter zahlt nichts davon.',
      'Jahresgrenze erreicht: Er zahlt nur den Rest bis zur Grenze.',
      'Sie beauftragen die Handwerker; eine Pflicht des Mieters dazu ist unwirksam.',
    ],
    example: 'Grenze 100 € je Reparatur, 300 € im Jahr. Wasserhahn 80 €: der Mieter zahlt 80 €. Therme 450 €: er zahlt nichts. Nach 280 € im Jahr kostet ein Griff 60 €: er zahlt 20 €, Sie 40 €.',
    norm: '§ 535 Abs. 1 Satz 2, § 307 Abs. 1, § 306 Abs. 2 BGB; BGH, Urteil vom 07.06.1989, VIII ZR 91/88; BGH, Urteil vom 06.05.1992, VIII ZR 129/91',
    needed: 'Wenn Ihr Mietvertrag eine solche Klausel enthält und Sie eine Reparatur dem Mieter in Rechnung stellen wollen. Tragen Sie die Grenzen beim Mietverhältnis ein, wie sie im Vertrag stehen, und ordnen Sie die Reparatur auf der Seite Kosten dem Mieter zu. Ob die Reparatur einen Gegenstand des häufigen Zugriffs betrifft, prüft Mietfuchs nicht.',
    more: [
      { heading: 'Welche Grenzen halten', text: 'Das gilt für Wohnraum in einem vorformulierten Mietvertrag; eine einzeln ausgehandelte Vereinbarung kann anders zu beurteilen sein (§ 305 Abs. 1 Satz 3 BGB). Einen Betrag in Euro nennt der Bundesgerichtshof nicht. Je Reparatur sind 120 € umstritten: Das AG Neukölln (10 C 332/12) hat sie gehalten, das AG Bingen (25 C 19/13) verworfen und 75 bis 100 € für zulässig gehalten. Eine gesicherte Obergrenze für das Jahr fehlt; Gerichte haben bis 8 % der Jahresmiete gehalten (AG Würzburg, 13 C 670/10). Liegt eine Grenze darüber, warnt Mietfuchs, rechnet aber nach Ihrem Vertrag. Ist eine Grenze zu hoch oder fehlt die Jahresgrenze, ist die ganze Klausel unwirksam; der Mieter zahlt dann nichts, und die Klausel wird nicht auf eine zulässige Grenze gekürzt (BGH, VIII ZR 91/88).' },
      { heading: 'Gewerbe und Umsatzsteuer', text: 'Die Urteile betreffen Wohnraum. Ist die Einheit am Tag der Reparatur Gewerbe, Stellplatz oder Lager oder ist das Mietverhältnis dann mit Umsatzsteuer vermietet, rechnet Mietfuchs nach Ihrem Vertrag, ohne Warnung zu den Grenzen. Gewerblich heißt hier also: Gewerbe, Stellplatz, Lager oder Vermietung mit Umsatzsteuer. Das ist eine andere Frage als der Vorwegabzug gewerblicher Kosten in der Betriebskostenabrechnung, der nur die Verteilung der Betriebskosten betrifft. Mit Umsatzsteuer an diesem Tag zählt der Nettobetrag der Rechnung, denn die Vorsteuer bekommen Sie vom Finanzamt zurück; die Erstattung des Mieters gehört zum steuerpflichtigen Entgelt (§ 10 Abs. 1 Satz 2 UStG). Für eine steuerfreie Wohnung zählt der Bruttobetrag, auch wenn ein anderes Mietverhältnis im Haus mit Umsatzsteuer vermietet ist: Für sie gibt es keine Vorsteuer (§ 15 Abs. 2 Satz 1 Nr. 1 UStG).' },
      { heading: 'Zahlung im Mietkonto und im Kontoauszug', text: 'Der Anteil des Mieters steht im Mietkonto unter „Sonstige Forderungen“. Was er zahlt, erfassen Sie dort mit „Zahlung anlegen“ als Art „Forderung“, oder Sie ordnen die Überweisung im Kontoauszug der Art „Forderung“ und dieser Reparatur zu. Eine solche Zahlung ist keine Miete und keine Vorauszahlung. Ordnen Sie dieselbe Überweisung nicht zusätzlich als Miete zu, sonst zählt sie doppelt. Findet Mietfuchs eine Mietzahlung in gleicher Höhe bis 14 Tage um die Zahlung und ging in diesem Monat mehr Miete ein als geschuldet, weist es darauf hin.' },
      { heading: 'Kalenderjahr oder Mietjahr', text: 'Mietfuchs rechnet die Jahresgrenze nach Kalenderjahren, gezählt nach dem Tag der Reparatur. Stehen ein Betrag und ein Anteil der Jahresmiete im Vertrag, gilt der kleinere. Die Jahresmiete zählt nur die Monate, in denen das Mietverhältnis besteht.' },
      { heading: 'Steuer', text: 'Die Reparatur bleibt in voller Höhe Werbungskosten. Was der Mieter erstattet, ist eine Einnahme in dem Jahr, in dem das Geld eingeht (§ 8 Abs. 1 Satz 2 EStG). Mietfuchs nimmt dafür die Zahlungen der Art „Forderung“ für die Reparatur mit ihrem Tag. In welche Zeile der Anlage V die Erstattung gehört, nennt die Anleitung nicht ausdrücklich; naheliegend sind die sonstigen Einnahmen. Fragen Sie im Zweifel Ihre Steuerberatung.' },
    ],
  },
  // #714: Rauchwarnmelder. Beide Leitsätze gelesen am 27.11.2026 (bundesgerichtshof.de).
  smokeDetectors: {
    topic: 'costs',
    title: 'Rauchwarnmelder: Miete und Wartung',
    short: 'Die Miete von Rauchwarnmeldern ist nicht umlagefähig, denn sie steht dem Kauf der Geräte gleich, der es ebenso wenig ist. Umlegbar sind nur die Kosten der Wartung, also der regelmäßigen Prüfung der Betriebsbereitschaft, als sonstige Betriebskosten, wenn der Mietvertrag sie nennt.',
    example: 'Die Rechnung nennt 13,66 € Miete und 8,02 € Wartung je Wohnung. Die Wartung über 8,02 € erfassen Sie als „Sonstige Betriebskosten“, die Miete über 13,66 € als eigene Position „Nicht umlagefähig“; sie bleibt bei Ihnen und zählt in der Steuerübersicht weiter als Ausgabe.',
    norm: '§ 2 Nr. 17 BetrKV; BGH, Urteil vom 11.05.2022, VIII ZR 379/20 (Miete); BGH, Urteil vom 05.10.2022, VIII ZR 117/21 (Wartung)',
    needed: 'Wenn Sie Rauchwarnmelder gemietet haben oder warten lassen und die Kosten umlegen wollen. Nennt die Beschreibung einer umgelegten Position die Miete, weist die Abrechnung darauf hin und nennt den Betrag. Nennt die Rechnung nur einen Gesamtbetrag für Miete und Wartung, fragen Sie den Anbieter nach dem Anteil der Miete.',
    more: [
      'Welche Melder in welcher Wohnung hängen, seit wann und ob sie gekauft oder gemietet sind, tragen Sie auf der Seite „Ausstattung & Wartung“ ein; „+ Rauchwarnmelder für alle Wohnungen anlegen“ nimmt die Anzahl je Wohnung in einem Schritt auf und nennt, was das Landesrecht Ihres Objekts verlangt.',
    ],
  },
  // #801 (Entwurf 2026-12-04-wartung-design.md, 10.2): die Seite „Ausstattung & Wartung“; Prüfpflichten unter `inspectionDuty`.
  equipment: {
    topic: 'operation',
    title: 'Ausstattung',
    short: 'Was in Haus und Wohnungen eingebaut ist, etwa Rauchwarnmelder, Heizung, Küche oder Aufzug, mit Anzahl und dem Jahr des Einbaus. Ein Jahr genügt; „Erneuern“ hält fest, was ersetzt wurde, und der Verlauf eines Geräts bleibt sichtbar.',
    example: 'Drei Rauchwarnmelder seit 2016 in der Wohnung EG werden am 01.03.2025 erneuert. Die Zeile zeigt danach „seit 2016, erneuert 01.03.2025“; die alten Melder gelten als ausgebaut am 28.02.2025.',
    needed: 'Wenn Sie den Überblick über Geräte und ihr Alter behalten wollen. Für die Abrechnung brauchen Sie es nicht; Kosten erfassen Sie weiter auf der Seite Kosten.',
    more: [
      { heading: 'Vom Mieter eingebaut', text: 'Hat der Mieter etwas auf eigene Kosten eingebaut und Sie haben es ihm nicht erstattet, bleibt es bei einer Mieterhöhung auf die Vergleichsmiete außer Betracht (BGH, Urteil vom 24.10.2018, VIII ZR 52/18). Das Fenster „Mieterhöhung“ zeigt die Ausstattung der Wohnung und trägt solche Geräte auf Wunsch als Merkmal ein, das nicht zählt.' },
      { heading: 'Energieausweis', text: 'Die energetische Beschaffenheit des Hauses zählt bei der Vergleichsmiete mit (§ 558 Abs. 2 Satz 1 BGB). Legen Sie den Energieausweis am ganzen Haus als Art „Energieausweis“ an, mit Art des Ausweises (Bedarf oder Verbrauch), Endenergie in kWh je m² und Jahr, Effizienzklasse und Energieträger, wie sie auf dem Ausweis stehen (§ 87 Abs. 1 GModG). Hat das Objekt mehrere Gebäude, legen Sie je Gebäude einen an und wählen bei „Gilt für“ seine Wohnungen. Ein Ausweis gilt zehn Jahre (§ 79 Abs. 3 GModG); einen neuen tragen Sie mit „Erneuern“ ein und danach im Fenster zum Bearbeiten seine Werte, denn die des alten gehen nicht mit. Das Schreiben einer Mieterhöhung kann ihn nennen, und der Vorschlag für Vergleichswohnungen aus Ihrem Bestand nennt den ihres Hauses.' },
      { heading: 'Im Schreiben einer Mieterhöhung', text: 'Im Fenster „Mieterhöhung“ haken Sie an, welche Ausstattung das Schreiben aufzählt, getrennt nach Ausstattung und Geräten und Anlagen. Geräte mit bloßer Prüfpflicht wie Rauchwarnmelder nennt es nur zur Übersicht, ohne Zu- oder Abschlag. Das Schreiben übernimmt den Stand beim Anlegen.' },
    ],
  },
  // #801, PR 6 (Entwurf 2026-12-04-wartung-design.md, 7): der Schlüssel „nach Anzahl der Geräte“.
  deviceKey: {
    topic: 'costs',
    title: 'Umlage nach Anzahl der Geräte',
    short: 'Ein Umlageschlüssel für Kosten, die je Gerät anfallen, etwa die Wartung der Rauchwarnmelder. Jede Wohnung trägt nach der Zahl ihrer Geräte der gewählten Art, tagesgenau aus „Eingebaut seit“ und „Ausgebaut am“ der Ausstattung.',
    points: [
      'Leerstand und Eigennutzung tragen Sie wie bei jedem Schlüssel.',
      'Geräte im Gemeinschaftsbereich und vom Mieter eingebaute zählen nicht.',
      'Ohne Vereinbarung im Mietvertrag gilt die Wohnfläche.',
    ],
    example: '12 Rauchwarnmelder im Haus, Wartung 60,00 €: Wohnung A mit 3 Meldern trägt 3 von 12, also 15,00 €.',
    norm: '§ 556a Abs. 1 Satz 1, Abs. 3 BGB; § 2 Nr. 17 BetrKV; BGH, Urteil vom 05.10.2022, VIII ZR 117/21',
    needed: 'Wenn Ihr Mietvertrag die Verteilung nach Geräten vorsieht. Geben Sie bei der Position an, welche Mietverträge das tun; für die übrigen nennt die Abrechnung den Betrag, den der Mieter nach Fläche weniger trüge.',
    more: [
      { heading: 'Ohne Vereinbarung', text: 'Haben die Parteien nichts anderes vereinbart, sind Betriebskosten nach dem Anteil der Wohnfläche umzulegen (§ 556a Abs. 1 Satz 1 BGB); bei einer vermieteten Eigentumswohnung nach dem Maßstab der Gemeinschaft (Abs. 3). Mietfuchs verteilt trotzdem nach Geräten und nennt in einer Warnung, was ein Mieter kürzen könnte.' },
      { heading: 'Wechsel im Jahr', text: 'Kommt ein Gerät dazu oder wird eines ausgebaut, rechnet jeder Abschnitt des Jahres mit seiner Zahl. Ist nur das Jahr eingetragen, gilt der 01.01. bzw. der 31.12.; tragen Sie dann den Tag nach.' },
      { heading: 'Miete der Geräte', text: 'Die Miete von Rauchwarnmeldern ist nie umlagefähig (BGH, Urteil vom 11.05.2022, VIII ZR 379/20), gleich nach welchem Schlüssel. Sind alle Melder als gemietet eingetragen, fragt die Abrechnung danach.' },
    ],
  },
  // #801, PR 4 (Entwurf 2026-12-04-wartung-design.md, 5.3, 9.2): Reiter „Prüfungen“, seit Entwurf 2026-12-05 9.2 Reiter „Anstehend“
  // der Seite „Ausstattung & Wartung“.
  inspectionDuty: {
    topic: 'operation',
    title: 'Prüfpflicht',
    short: 'Eine Prüfung, die für ein Gerät ansteht, etwa die Wartung der Rauchwarnmelder. Mietfuchs rechnet sie aus Ausstattung und Land des Objekts. Gesetzliche Pflichten nennen ihre Fundstelle, Empfehlungen sagen, dass sie keine Pflicht sind.',
    points: [
      'Rot heißt abgelaufen, gelb fällig in den nächsten 90 Tagen.',
      'Eine Empfehlung bleibt zur Information, bis ihr spätester Tag vorbei ist.',
    ],
    example: `Rauchwarnmelder zuletzt am 10.01.2026 gewartet: Empfohlen ist der nächste Termin nach ${SMOKE_INSPECTION.months} Monaten, also am 10.01.2027, spätestens nach ${SMOKE_INSPECTION.months + SMOKE_INSPECTION.graceMonths} Monaten am 10.04.2027.`,
    norm: `${din14676Inspection.norm}; ${betrsichvElevatorMain.norm}`,
    needed: 'Wenn Sie wissen wollen, welche Prüfungen für Ihre Geräte anstehen. Ist eine Prüfung erledigt, tragen Sie sie im Reiter „Anstehend“ mit „Erledigt eintragen“ ein; daraus rechnet Mietfuchs den nächsten Termin.',
    more: [
      { heading: 'Eigener Abstand', text: 'Bei einer Empfehlung können Sie einen eigenen Abstand wählen, bei einer gesetzlichen Frist nur einen kürzeren. Steht der Termin in einem Bescheid, etwa dem Feuerstättenbescheid, tragen Sie ihn als „Termin laut Bescheid oder Prüfbuch“ ein; er geht dem errechneten vor.' },
      { heading: 'Aufzug', text: `Die Hauptprüfung des Aufzugs rechnet von Monat und Jahr der letzten Fälligkeit aus, höchstens ${ELEVATOR_MAIN.maxMonths} Monate; fristgerecht ist sie bis ${ELEVATOR_MAIN.graceMonths} Monate danach. Tragen Sie deshalb den Fälligkeitsmonat laut Prüfbuch mit ein.` },
      { heading: 'Fällt nicht an', text: 'Trifft eine Prüfung nicht zu, etwa weil der Mieter die Wartung laut Vertrag übernimmt, schalten Sie sie mit Grund aus. Sie steht dann mit dem Grund unter „Ausgeschaltet oder trifft nicht zu“.' },
      { heading: 'Gemeinschaft der Eigentümer', text: 'Gehört ein Gerät zum Gemeinschaftseigentum, beauftragt die Gemeinschaft die Prüfung. Mietfuchs nennt die Frist, damit Sie den Nachweis bei der Verwaltung anfordern können.' },
      { heading: 'Tag der letzten Prüfung unbekannt', text: 'Kennen Sie ihn nicht, steht die Prüfung unter „Datum der letzten Prüfung fehlt“ und nicht als überfällig; das Cockpit nennt dann nur die Zahl der gesetzlichen Prüfungen ohne Datum in einer Zeile. Einen bekannten Tag ohne eingetragene Arbeit tragen Sie mit „Einstellen“ ein.' },
    ],
  },
  // #801, PR 5 (Entwurf 2026-12-04-wartung-design.md, 6): Arbeiten (seit Entwurf 2026-12-05 9.5 im Reiter „Erledigt & Schäden“)
  // und „Kosten je Wohnung“ (seither eine Karte im Kostenvergleich, seit #1010 ein Reiter der Kosten, seit #1128 ein
  // Bericht der Seite „Berichte“).
  work: {
    topic: 'operation',
    title: 'Erledigte Arbeit',
    short: 'Eine Prüfung, Wartung, Reparatur oder Erneuerung, die erledigt ist: Tag, Ort, Ausführender und die Rechnung als verknüpfte Kostenposition. Der Betrag steht nur an der Kostenposition, so zählt er einmal.',
    points: [
      'Erledigt eine Prüfung oder Wartung eine Prüfpflicht, gilt ihr Tag als letzte Prüfung.',
      'Verknüpfte Kosten stehen im Bericht „Kosten je Wohnung“ (Seite „Berichte“) als Kosten aus Arbeiten.',
    ],
    example: 'Wartung der Gastherme in Wohnung EG am 04.03.2026, die Rechnung über 189,00 € als Kostenposition verknüpft. Die Wartung gilt als erledigt, und die 189,00 € stehen unter „Kosten je Wohnung“ bei EG.',
    needed: 'Wenn Sie festhalten wollen, was wann an Haus und Geräten gemacht wurde. Für die Abrechnung brauchen Sie es nicht.',
    more: [
      { heading: 'Mehrere Geräte auf einmal', text: 'Prüft eine Firma alle Rauchwarnmelder des Hauses, tragen Sie eine Arbeit ein und wählen unter „Erledigt die Prüfung für:“ die Melder; die Prüfung gilt dann für jeden von ihnen als erledigt.' },
      { heading: 'Dienstleister', text: 'Im Reiter „Dienstleister“ führen Sie Handwerker, Wartungsfirmen und Hausmeister für alle Objekte, mit Telefon, Notdienst und Ihrer Kundennummer. An „Ausgeführt von“ schlägt Mietfuchs sie vor und zeigt, wie Sie sie erreichen. Nötig ist das nicht, Sie können dort jeden Namen eintippen. Namen, die schon an Arbeiten und Rechnungen stehen, übernehmen Sie mit „Mehrere übernehmen …“ auf einmal, eine vorhandene Liste mit „Dienstleister einlesen“. „Brief schreiben …“ druckt einen freien Brief an sie, etwa eine Reklamation; Fristen und Rechtsfolgen nennt Mietfuchs darin nicht.' },
    ],
  },
  // #801, PR 7 (Entwurf 2026-12-04-wartung-design.md, 8): Schäden (seit Entwurf 2026-12-05 9.5 im Reiter „Erledigt & Schäden“). Kein Betrag am Schaden (E4, E30).
  damage: {
    topic: 'operation',
    title: 'Schaden',
    short: 'Ein Schaden an Haus, Wohnung oder Gerät: wann bemerkt, wer ihn gemeldet hat, Ursache und Stand bis erledigt. Kosten stehen nicht am Schaden, sondern an den Arbeiten, die ihn beseitigen, und deren Kostenpositionen.',
    points: [
      'Fotos und Schreiben hängen Sie mit „Dokument anlegen“ an.',
      'Verursacht ihn der Mieter, führt „Zur Kaution“ in die Kaution.',
      'Eine Erstattung der Versicherung erfassen Sie als Gutschrift.',
    ],
    example: 'Am 02.11.2026 meldet die Mieterin eine gesprungene Scheibe der Balkontür. Die Arbeit der Glaserei vom 20.11.2026 gehört zum Schaden, ihre Rechnung über 420,00 € ist verknüpft. Ergebnis: Der Schaden zeigt Kosten von 420,00 €.',
    needed: 'Wenn Sie festhalten wollen, was wann beschädigt war und was die Beseitigung gekostet hat. Für die Abrechnung brauchen Sie es nicht.',
    more: [
      { heading: 'Steuer nach dem Kauf', text: `Haben Sie das Gebäude in den letzten ${ACQ_YEARS} Jahren gekauft, zählt die Beseitigung eines Substanzschadens nicht zu den anschaffungsnahen Herstellungskosten, wenn Sie nachweisen, dass er ${SUBSTANCE_DAMAGE_CONDITION} (BMF-Schreiben vom 26.01.2026, Rn. 61). ${TENANT_USE_NOT_CULPABLE} Mietfuchs nennt den Betrag dieser Schäden in der Steuerübersicht, zieht ihn aber nicht ab; ob ein Schaden des Mieters dazu zählt, ist Auslegung.` },
      { heading: 'Versicherung', text: 'Eine Erstattung mindert die Summe zur Grenze (Rn. 67) und die Werbungskosten, wenn Sie sie als Gutschrift auf der Seite Kosten erfassen und mit der Arbeit zum Schaden verknüpfen.' },
    ],
  },
  // #893 (Entwurf 2026-12-19-meldungen-design.md): Anliegen des Mieters, erledigt durch eine Arbeit. Keine Pflicht
  // unterstellen (Durchsicht S6): Ein Wunsch ist kein Mangel.
  tenantRequest: {
    topic: 'operation',
    title: 'Meldung',
    short: 'Ein Anliegen des Mieters, etwa ein verstopfter Abfluss: wann gemeldet, von wem und ob erledigt. Offen steht sie im Reiter „Anstehend“ und im Cockpit.',
    points: [
      'Anlegen mit „+ Meldung anlegen“ auf der Seite „Ausstattung & Wartung“.',
      'Erledigt mit einer Arbeit und „Meldung damit erledigt“, Kleinigkeiten mit „Heute erledigt“.',
      'Abgelehnt oder zurückgezogen: Stand „abgelehnt oder zurückgezogen“.',
      'Spielen Ursache oder Versicherung eine Rolle, führen Sie sie als Schaden.',
    ],
    example: 'Am 02.11.2026 meldet die Mieterin, dass der Abfluss im Bad verstopft ist. Der Installateur kommt am 05.11.2026; seine Arbeit tragen Sie mit „Meldung damit erledigt“ ein. Ergebnis: Die Meldung steht auf erledigt am 05.11.2026, offen war sie 3 Tage.',
    norm: '§§ 535 Abs. 1 Satz 2, 536, 536a, 536c BGB',
    needed: 'Wenn Sie den Überblick behalten wollen, welche Anliegen Ihrer Mieter noch offen sind. Für die Abrechnung brauchen Sie es nicht.',
    more: [
      { heading: 'Warum es zählt', text: 'Ist die Meldung ein Mangel der Wohnung, ist die Miete gemindert, solange er besteht (§ 536 BGB). Kommen Sie mit der Beseitigung in Verzug, darf der Mieter ihn selbst beheben lassen und die Kosten verlangen (§ 536a Abs. 2 BGB). Der Tag der Meldung und der Tag der Erledigung halten fest, wie lange das war.' },
      { heading: 'Wunsch oder Mangel', text: 'Nicht jede Meldung ist ein Mangel: Ein Nachschlüssel oder ein neues Bad ist ein Wunsch, den Sie nicht erfüllen müssen. Lehnen Sie ab, setzen Sie den Stand auf „abgelehnt oder zurückgezogen“; die Meldung zählt dann nicht mehr als offen.' },
      { heading: 'Meldung oder Schaden', text: 'Beide stehen in der Liste „Erledigt & Schäden“. Ein Schaden hat zusätzlich Ursache und Versicherung, etwa wenn der Mieter etwas beschädigt hat. Unter „Art“ im Fenster lässt sich eine Meldung zum Schaden machen und umgekehrt, solange die Ursache „unbekannt“ und die Versicherung leer ist.' },
      { heading: 'Ein Gerät tauschen', text: 'Wird für eine Meldung ein Gerät ersetzt, tragen Sie die Arbeit „Erneuerung“ am Gerät ein; „Gerät erneuern“ im Fenster der Arbeit führt in das Fenster, in dem Sie das neue Gerät anlegen.' },
      { heading: 'Kosten vom Mieter ersetzt verlangen', text: 'Hat der Mieter etwa einen Schlüssel verloren und Sie lassen ihn ersetzen, klicken Sie im Fenster der Meldung auf „+ Forderung anlegen“: Das Formular im Mietkonto öffnet sich mit Mieter, Grund und dem Betrag der verknüpften Rechnung als Vorschlag. Der Mieter haftet nur, wenn er den Schaden zu vertreten hat (§ 280 Abs. 1 BGB).' },
    ],
  },
  // #801, PR 8 (Entwurf 2026-12-04-wartung-design.md, 9.3, 9.4): Kalenderdatei und Abo-Adresse.
  calendarFeed: {
    topic: 'operation',
    title: 'Termine im Kalender',
    short: 'Die Termine aus „Demnächst fällig“ der nächsten zwei Jahre in Ihrem Kalenderprogramm: als Datei zum Herunterladen (Reiter „Anstehend“) oder als Abo-Adresse, die sich aktuell hält (Einstellungen). Namen der Mieter und Beträge stehen ab Werk nicht darin.',
    points: [
      CALENDAR_OWN_TEXT,
      'Wer die Abo-Adresse kennt, sieht Ihre Termine ohne Passwort.',
      'Das Abo funktioniert nur, solange Mietfuchs läuft und erreichbar ist.',
    ],
    example: 'Die Abrechnung 2025 muss bis 31.12.2026 zugehen. Im Kalender steht am 31.12.2026 ganztägig „Lindenstraße 5: Abrechnung 2025 versenden (Frist)“, ohne Namen und Beträge.',
    needed: 'Wenn Sie Fristen und Prüfungen neben Ihren übrigen Terminen sehen wollen. Für die Abrechnung brauchen Sie es nicht.',
    more: [
      { heading: 'Namen in der Datei', text: 'Ihr Kalenderprogramm kann die Termine an einen Dienst im Internet weitergeben. Deshalb stehen Namen der Mieter und Notizen eigener Termine nur in der Datei, wenn Sie das beim Herunterladen ankreuzen, und nie in der Abo-Adresse. Beträge stehen nie darin.' },
      { heading: 'Erreichbarkeit', text: 'Läuft Mietfuchs nur auf diesem Rechner, kann auch nur ein Kalenderprogramm auf diesem Rechner die Adresse abonnieren. Für das Handy muss Mietfuchs im Heimnetz erreichbar sein; außerhalb des Heimnetzes geht es nicht. Ist Mietfuchs beendet, zeigt der Kalender den letzten Stand. Eine neue Adresse macht die alte ungültig.' },
      { heading: 'Erledigte und überfällige Termine', text: `Rückt ein wiederkehrender Termin nach „Erledigt“ weiter, erscheint er als neuer Termin; im Abo verschwindet der alte beim nächsten Abruf. Eine heruntergeladene Datei ändert sich nicht: Laden Sie sie neu, und löschen Sie den alten Termin aus einer früheren Datei in Ihrem Kalenderprogramm von Hand. ${CALENDAR_OVERDUE_TEXT}` },
      { heading: 'Eigene Bezeichnungen', text: `${CALENDAR_OWN_TEXT} Das gilt für Titel eigener Termine und für die Namen von Objekt, Wohnung, Gerät und Zähler, im Abo wie in der Datei. Steht darin ein Name eines Mieters, steht er auch im Kalender.` },
    ],
  },
  costsByUnit: {
    topic: 'operation',
    title: 'Kosten je Wohnung',
    short: 'Was im Kalenderjahr bezahlt wurde, je Wohnung und für das ganze Haus, getrennt nach Betriebskosten und Erhaltung. Einer Wohnung zugeordnet ist nur, was allein sie betrifft; nichts wird nach Fläche verteilt.',
    example: 'Dachreparatur 3.000 € und Grundsteuer 600 € betreffen das ganze Haus, eine Spüle für 450 € ist nicht umlagefähig und direkt OG zugeordnet. Ergebnis: OG 450 € Erhaltung, ganzes Haus 600 € Betriebskosten und 3.000 € Erhaltung.',
    needed: 'Wenn Sie sehen wollen, welche Wohnung wie viel kostet, etwa vor einer Modernisierung oder einem Verkauf.',
    more: [
      'Filtern Sie nach Nutzungsart oder Wohnfläche, zählen nur die Kosten der passenden Einheiten; was das ganze Haus betrifft, gehört zu keiner von ihnen, und der Bericht nennt den Betrag, der deshalb fehlt.',
    ],
  },
  customReminder: {
    topic: 'operation',
    title: 'Eigener Termin',
    short: 'Ein Termin, den Sie selbst anlegen, etwa „Dachrinne reinigen“ oder „Heizöl bestellen“, am Objekt, an einer Wohnung, an einem Gerät oder für alle Objekte. Er steht in „Demnächst fällig“, sobald er näher als 90 Tage ist.',
    example: 'Dachrinne reinigen am 31.01.2027, jährlich. Nach „Erledigt“ steht der nächste Termin am 31.01.2028; ein einmaliger Termin gilt danach als erledigt.',
    needed: 'Wenn Sie an etwas erinnert werden wollen, das Mietfuchs nicht selbst kennt. Ein Termin für alle Objekte lässt sich später nicht einem einzelnen zuordnen; legen Sie ihn dann neu an.',
    more: [
      'Wiederkehrende Termine rücken auf denselben Tag im Monat weiter. Hat ein Monat den Tag nicht, gilt sein letzter, und danach kehrt der Termin zum ursprünglichen Tag zurück: 31.01., 28.02., 31.03.',
      { heading: 'Zu einer Meldung oder einem Schaden', text: 'Mit „Termin anlegen“ an einer Meldung oder einem Schaden halten Sie fest, wann etwa der Handwerker kommt; Titel und Ort sind vorbelegt. Von beiden Seiten führt ein Klick zur anderen. Ein erledigter Termin schließt die Meldung nicht, bietet aber an, die Arbeit einzutragen. Was im Titel steht, steht auch im Kalender: Erkennt Mietfuchs im Titel der Meldung einen Namen, schlägt es einen neutralen Titel vor, etwa „Meldung vom 02.11.2026“. Prüfen Sie den Titel trotzdem, denn nicht jeder Name lässt sich erkennen.' },
    ],
  },
  namedOtherCosts: {
    topic: 'costs',
    title: 'Sonstige Betriebskosten im Mietvertrag benannt',
    short: 'Sonstige Betriebskosten (§ 2 Nr. 17 BetrKV), etwa die Dachrinnenreinigung, trägt ein Mieter nur, wenn sein Mietvertrag sie ausdrücklich beim Namen nennt; ein Verweis auf die Betriebskostenverordnung genügt dafür nicht.',
    example: 'Dachrinnenreinigung 200 € nach Fläche, zwei Wohnungen mit je 50 m². Nennt nur der Vertrag von Mieter B die Dachrinnenreinigung, trägt B 200 € × 50/100 = 100 €; den Anteil von Mieter A über 100 € trägt der Vermieter.',
    norm: '§ 556 Abs. 1 BGB, § 2 Nr. 17 BetrKV; BGH, Urteil vom 07.04.2004, VIII ZR 167/03',
    needed: 'Nur wenn Sie Kosten unter der Kostenart Sonstige Betriebskosten erfassen. Mietfuchs fragt dann je Mieter, ob sein Vertrag die Position nennt; ohne Antwort verteilt es wie erfasst und weist in der Abrechnung darauf hin. Gehört die Position eigentlich zu einer anderen Kostenart, wählen Sie diese.',
  },
  // #204: Der Hinweis „Mietverhältnisse überschneiden sich“ verweist hierher. Keine Rechtsgrundlage:
  // Es geht um einen Fehler in den erfassten Daten, nicht um eine Regel.
  tenancyOverlap: {
    topic: 'tenants',
    title: 'Überschneidende Mietverhältnisse',
    short: 'Zwei Mietverhältnisse derselben Wohnung bestehen laut Ihren Angaben an mindestens einem Tag zugleich; für diese Zeit wird die Wohnung doppelt berechnet.',
    example: 'Auszug am 30.09. eingetragen, Nachmieter ab 01.09.: Bei 1.200 € Grundsteuer und einer Wohnung mit 50 von 100 m² tragen beide Mieter für dieselben 30 Tage je 1.200 € × 50/100 × 30/365 = 49,32 €, die Wohnung also 49,32 € zu viel.',
    needed: 'Nur wenn es Ihnen angezeigt wird. Meist ist ein Datum vertippt: Berichtigen Sie dann Auszug oder Einzug in den Stammdaten. Für den Wechsel gibt es dort den Mieterwechsel, der die Daten lückenlos setzt. Mietfuchs rechnet bis dahin wie erfasst.',
  },
  personDays: {
    topic: 'costs',
    title: 'Personentage',
    short: 'Beim Personenschlüssel zählt, wie viele Personen wie viele Tage im Jahr in der Wohnung gewohnt haben.',
    example: 'Zwei Personen das ganze Jahr sind 2 × 365 = 730 Personentage; zieht im Juli eine dritte ein, kommen 1 × 184 dazu.',
    needed: 'Nur beim Umlageschlüssel „Personen“. Tragen Sie Änderungen der Personenzahl mit Datum ein. Tage, an denen eine Wohnung leer steht, zählen mit einer Person; diesen Anteil tragen Sie als Vermieter (siehe Leerstand). Wohnen Sie selbst im Haus, tragen Sie auch die Personen Ihres Haushalts ein: Fehlt die Zahl, ist dieser Anteil in der Anlage V nicht abziehbar.',
    more: [
      { heading: 'Tage, an denen niemand Personen trägt', text: 'Wohnt an einem Tag in keiner der beteiligten Wohnungen jemand mit eingetragener Personenzahl und steht keine als Wohnung leer (etwa weil die einzige Wohnung ab diesem Tag außerhalb der Abrechnungseinheit ist), tragen Sie die Kosten dieses Tages selbst; die Mieter tragen nur die übrige Zeit. Ist an einem solchen Tag nur Ihre selbst genutzte Wohnung ohne eingetragene Personenzahl beteiligt, ist der Teil Ihr Eigenanteil. Eine leere Einheit ohne Fläche, die keine Wohnung ist, füllt einen solchen Tag nicht.' },
    ],
  },
  prepayment: {
    topic: 'tenants',
    title: 'Vorauszahlung',
    short: 'Ein monatlicher Betrag auf die Betriebskosten, über den einmal im Jahr abgerechnet wird; danach gibt es eine Nachzahlung oder ein Guthaben. Abgezogen werden die Vorauszahlungen, die der Mieter für den Abrechnungszeitraum tatsächlich geleistet hat.',
    example: '150 € im Monat sind 1.800 € im Jahr. Betragen die Kosten 2.000 €, zahlt der Mieter 200 € nach.',
    norm: '§ 556 Abs. 2 und 3, § 560 Abs. 4 BGB; BGH, Urteil vom 18.05.2011, VIII ZR 240/10',
    needed: 'Ja, wenn der Mietvertrag Vorauszahlungen vorsieht, der Normalfall. Mietfuchs setzt die vereinbarte Staffel an, im Ein- und Auszugsmonat anteilig nach Kalendertagen. Hat der Mieter anders gezahlt, tragen Sie die gezahlte Summe in der Abrechnung mit „✎ anpassen“ ein. Nach der Abrechnung dürfen Sie die Vorauszahlung angemessen anpassen. Das Anschreiben nennt dazu den Monat, ab dem sie gilt; Vorgabe ist der übernächste Monat nach dem Tag des Briefs. Als bisherige Vorauszahlung nennt es die Rate im Monat davor, und einem Mieter, dessen Mietverhältnis vor diesem Monat endet, kündigt es keine Anpassung an. Das ist eine vorsichtige Entscheidung von Mietfuchs, denn § 560 Abs. 4 BGB nennt keine Frist (nach AG Mannheim, Urteil vom 06.02.2008, 8 C 552/06, wirkt die Anpassung schon zum nächsten Fälligkeitstermin). Nach dem Abschluss trägt „In die Staffel übernehmen“ die angekündigte Vorauszahlung als Stufe ein; den Monat dieser Stufe nennt der Brief auch, wenn Sie die Abrechnung später wieder öffnen, solange er denselben Betrag ankündigt und die Stufe in der Staffel steht.',
    more: [
      { heading: 'Rückstand beim Abschluss', text: 'Führen Sie das Mietkonto und sind Vorauszahlungen des Zeitraums nicht ganz gezahlt, fragt Mietfuchs beim Abschließen je Mieter, ob die Abrechnung die gezahlten oder die vereinbarten Vorauszahlungen ansetzt, und nennt beide Beträge. Mit den gezahlten steckt der offene Betrag im Ergebnis; Mietfuchs trägt die gezahlte Summe dann wie mit „✎ anpassen“ ein. Bleiben Sie bei den vereinbarten, fehlt die Differenz in der Abrechnung, und einzeln verlangen können Sie rückständige Vorauszahlungen nach Abrechnungsreife nicht mehr, nur noch den Saldo der Abrechnung (BGH, Urteil vom 16.06.2010, VIII ZR 258/09).' },
      // #947: § 560 Abs. 4 BGB am 13.12.2026 auf gesetze-im-internet.de gelesen („so kann jede Vertragspartei …“)
      { heading: 'Schwellen, Richtung und Rundung', text: 'Nach § 560 Abs. 4 BGB „kann“ jede Vertragspartei nach einer Abrechnung die Vorauszahlung durch Erklärung in Textform anpassen; es ist ein Recht, keine Pflicht. Wer nicht anpasst, behält die bisherige Vorauszahlung. In der Vorlage des Anschreibens legen Sie deshalb für alle Objekte und abweichend je Objekt fest, ob der Brief Erhöhungen und Senkungen überhaupt vorschlägt, ab welchem Betrag im Monat jeweils, und auf welchen Schritt der Vorschlag gerundet wird (1, 5, 10, 20 oder 50 €). Brächte das Runden den Vorschlag auf 0 € oder über die bisherige Vorauszahlung hinweg, bleibt er auf volle Euro gerundet; landet er genau auf ihr, ändert sich nichts, und der Brief kündigt keine Anpassung an. Maßgeblich für die Schwelle ist der gerundete Vorschlag, also der Betrag, den der Brief ankündigen würde; liegt die Änderung darunter, kündigt der Brief keine Anpassung an. Ohne Angabe schlägt er jede Änderung vor, auf volle Euro gerundet. Was Sie am einzelnen Mieter wählen, geht immer vor, und ein abgeschlossenes Anschreiben ändert sich durch neue Vorgaben nicht mehr. Haben Sie eine angekündigte Anpassung schon in die Staffel übernommen, kündigt der Brief sie auch nach dem Wiederöffnen weiter an.' },
    ],
  },
  // #228: Kaution je Mietverhältnis führen (Entwurf 2026-11-12). § 551 Abs. 1 bis 4 BGB am 12.11.2026 auf
  // gesetze-im-internet.de gelesen; zum Einbehalt beim Auszug steht hier bewusst nichts, die Entscheidungen dazu sind
  // nicht gelesen. Beispiel nachgerechnet in server/test/deposit.test.ts.
  deposit: {
    topic: 'tenants',
    title: 'Kaution',
    short: `Die Sicherheit, die der Mieter für seine Pflichten aus dem Mietverhältnis leistet.`,
    points: [
      `Höchstens das Dreifache der Monatsmiete, ohne Betriebskosten als Pauschale oder Vorauszahlung.`,
      `Eine Geldsumme darf der Mieter in drei gleichen Monatsraten zahlen.`,
      `Solange Sie sie nur verwahren, ist sie keine Mieteinnahme: nicht im Mietkonto, nicht in der Steuerübersicht.`,
    ],
    more: [
      { heading: `Raten`, text: `Die erste Rate zahlt der Mieter zu Beginn des Mietverhältnisses, die weiteren mit den unmittelbar folgenden Mieten; früher zahlen darf er. Solange noch etwas fehlt, zeigt das Fenster „Kaution führen“ jede Rate mit Fälligkeit und Stand, und das Cockpit nennt unter „Demnächst fällig“, was überfällig ist, und die nächste Rate. Als überfällig gilt eine Rate erst, wenn auch eine am Fälligkeitstag beauftragte Überweisung da sein müsste. Ist der Mieter mit einem Betrag von zwei Monatsmieten ohne Betriebskosten in Verzug, kann das ein Grund zur fristlosen Kündigung sein, wenn das Mietverhältnis nicht vor dem 01.05.2013 entstanden ist. Für Gewerbe, Stellplatz und Lager zeigt Mietfuchs keine Raten: Die Regel gilt für Wohnraum.` },
      { heading: `Mit Stellplatz`, text: `Mietet der Mieter einen Stellplatz als eigenen Posten im selben Vertrag, rechnet Mietfuchs dessen Miete zur Monatsmiete: 600 € Kaltmiete und 50 € Stellplatz ergeben höchstens 1.950 €. Das leitet Mietfuchs daraus ab, dass Wohnung und Stellplatz in einem Vertrag ein Mietverhältnis sind; ausdrücklich entschieden ist es nicht.` },
      { heading: `Anlage und Erträge`, text: `Eine Geldsumme legen Sie getrennt von Ihrem Vermögen bei einem Kreditinstitut zum üblichen Zinssatz für Spareinlagen mit dreimonatiger Kündigungsfrist an, oder in einer anderen Form, die Sie mit dem Mieter vereinbart haben; die Erträge stehen dem Mieter zu und erhöhen die Sicherheit.` },
      { heading: `Sparbuch und Bürgschaft`, text: `Bei einem verpfändeten Sparbuch oder einer Bürgschaft (auch als Kautionsversicherung) liegt kein Geld bei Ihnen. Nach dem Auszug druckt das Fenster „Kaution führen“ ein Schreiben zur Freigabe: Das Pfandrecht heben Sie durch Erklärung gegenüber dem Verpfänder auf, die Bürgschaftsurkunde geht an den Bürgen zurück. Mit einem Einbehalt gibt das Schreiben nur frei, was darüber hinausgeht.` },
      { heading: `Einbehalten und Verrechnen`, text: `Behalten Sie sie für einen Schaden oder eine andere Forderung ein, ist das eine Einnahme aus Vermietung; tragen Sie sie selbst in der Anlage V ein. Verrechnen Sie sie mit einem Mietrückstand oder einer Nachzahlung aus der Abrechnung, behandelt Mietfuchs das wie eine Zahlung an diesem Tag: Es legt sie im Mietkonto an, und die Steuerübersicht zählt sie wie jede andere.` },
      { heading: `Haus verkauft oder übertragen`, text: `Bleibt der Mieter, tritt der Erwerber in die Kaution ein. Geben Sie sie ihm weiter, buchen Sie das am Mietverhältnis unter „Mehr“, „Kaution führen“ mit „Übergabe erfassen“: Bei Ihnen liegt dann nichts mehr, und eine Rückzahlung an den Mieter ist es nicht. Ihre Haftung endet damit nicht. Bekommt der Mieter die Kaution, soweit sie ihm zusteht, am Ende des Mietverhältnisses vom Erwerber nicht zurück, müssen Sie sie ihm zahlen; bewahren Sie den Beleg der Übergabe deshalb auf. Die Kaution eines Mieters, der vor dem Eigentumswechsel ausgezogen ist, rechnen Sie selbst ab.` },
    ],
    example: 'Kaltmiete 800 €: höchstens 2.400 € Kaution, zahlbar in drei Raten zu 800 €. Sind zwei Raten eingegangen, zeigt Mietfuchs „teilweise erhalten“ und 1.600 € bei Ihnen; mit 12,34 € Zinsen liegen nach der dritten Rate 2.412,34 € bei Ihnen.',
    norm: '§ 551 Abs. 1 bis 4 BGB; § 569 Abs. 2a BGB, Art. 229 § 29 Abs. 2 EGBGB (Kündigung bei Verzug mit der Kaution); BFH IX R 48/96 (einbehaltene Kaution als Einnahme); § 1255 Abs. 1, § 1273 Abs. 2 BGB (Freigabe des Sparbuchs); BGH VII ZR 502/99 (Rückgabe der Bürgschaft); § 566a BGB, BGH VIII ZR 143/12, BGH VIII ZR 219/06 (Verkauf des Hauses)',
    needed: 'Wenn Sie festhalten wollen, was eingegangen ist und was Sie zurückzahlen: Unter Stammdaten steht am Mietverhältnis unter „Mehr“ der Eintrag „Kaution führen“. Dort buchen Sie Eingänge, Zinsen, Verrechnungen und Rückzahlungen; den Stand rechnet Mietfuchs daraus. Ohne Buchungen gilt der Stand, den Sie am Mietverhältnis gewählt haben. Nach dem Auszug zeigt das Fenster eine Aufstellung mit dem, was auszuzahlen bleibt, und das Cockpit erinnert, solange noch Geld bei Ihnen liegt.',
  },
  // #191: Mieterhöhung (Entwurf 2026-11-20). Wortlaut der §§ 557, 557a, 557b, 558, 558a, 558b BGB am 20.11.2026 auf
  // gesetze-im-internet.de gelesen, die Urteile im Volltext; Beispiele nachgerechnet in glossary-mieterhoehung.test.ts.
  comparisonRent: {
    topic: 'tenants',
    title: 'Ortsübliche Vergleichsmiete',
    short: `Die Miete, die in der Gemeinde für vergleichbare Wohnungen nach Art, Größe, Ausstattung, Beschaffenheit und Lage üblicherweise vereinbart oder geändert worden ist.`,
    more: [
      `Bis zu ihr können Sie die Zustimmung zu einer höheren Kaltmiete verlangen, wenn die Miete an dem Tag, an dem die Erhöhung wirken soll, seit ${WAIT} Monaten unverändert ist; das Verlangen geht frühestens ${LOCK} Monate nach der letzten Erhöhung zu.`,
      `Erhöhungen nach Modernisierung oder wegen gestiegener Betriebskosten (§§ 559 bis 560 BGB) zählen dabei nicht. Maßgeblich ist die tatsächliche Wohnfläche, und die Kappungsgrenze gilt zusätzlich.`,
    ],
    example: `Wohnung mit 70 m², Mietspiegel 9,50 € je m²: Vergleichsmiete 70 × 9,50 € = ${deEuro(70 * 950)} €. Bisher zahlt der Mieter 560 € kalt, vor drei Jahren ebenso. Die Kappungsgrenze erlaubt 560 € × ${factorDe(CAP.percent)} = ${deEuro(floorCents(560 * (100 + CAP.percent) / 100))} €; verlangen können Sie also höchstens ${deEuro(Math.min(70 * 950, floorCents(560 * (100 + CAP.percent) / 100)))} €.`,
    norm: '§ 558 Abs. 1, 2, 3, § 558a BGB; BGH, Urteil vom 18.11.2015, VIII ZR 266/14 (tatsächliche Wohnfläche)',
    needed: 'Wenn Sie die Kaltmiete eines Mietverhältnisses mit Miete „nach Vertrag“ erhöhen wollen. Mietfuchs ermittelt die Vergleichsmiete nicht; Sie entnehmen sie dem Mietspiegel Ihrer Gemeinde, einem Gutachten oder drei vergleichbaren Wohnungen. Bei einer Staffelmiete ist die Erhöhung bis zur Vergleichsmiete bis zur letzten Stufe ausgeschlossen, bei einer Indexmiete ganz. Damit die Fristen stimmen, tragen Sie unter Stammdaten am Mietverhältnis die Art der Miete und je Stufe der Kaltmiete ihre Art ein.',
  },
  // #831: Zu- und Abschläge für Merkmale. § 558 Abs. 2 Satz 1 BGB am 05.12.2026 gelesen; BGH VIII ZR 315/09 über den
  // Leitsatz (Register bgb.tenant-fixtures-excluded). Beispiel nachgerechnet in glossary-mieterhoehung.test.ts.
  rentFeatures: {
    topic: 'tenants',
    title: 'Merkmale der Wohnung',
    short: `Weicht die Wohnung in Ausstattung, Beschaffenheit oder Lage von den Wohnungen ab, aus denen die Vergleichsmiete stammt, setzen Sie je Merkmal einen Zuschlag oder Abschlag an, in Prozent oder in Euro je m². Was der Mieter auf eigene Kosten geschaffen hat, bleibt außer Betracht.`,
    more: [
      `Das Gesetz nennt für die Vergleichsmiete Art, Größe, Ausstattung, Beschaffenheit und Lage einschließlich der energetischen Ausstattung und Beschaffenheit. Viele Mietspiegel geben dafür eigene Zu- und Abschläge an; Mietfuchs rechnet sie, ermittelt sie aber nicht.`,
      `Prozente beziehen sich auf den Ausgangswert und werden je Merkmal auf den Cent zugunsten des Mieters gerundet. Das Schreiben nennt Ausgangswert, jedes Merkmal und das Ergebnis.`,
      `Eine Ausstattung, die der Mieter auf eigene Kosten eingebaut hat, etwa Bad, Heizung oder Küche, zählt nach dem BGH auf Dauer nicht, außer der Vermieter hat die Kosten erstattet. Eine Vereinbarung im Mietvertrag, die sie dem Vermieter zurechnet, ändert daran nichts. Das Schreiben nennt sie als außer Betracht geblieben.`,
      `Merkmale ohne Betrag gibt es auch: Unter „Ausstattung der Wohnung“ haken Sie an, was das Schreiben nur aufzählen soll, etwa wenn die Wohnung dem Standard der Vergleichswohnungen entspricht. Das macht das Verlangen nachvollziehbar und erspart Rückfragen; gerechnet wird damit nicht.`,
      `Auch der Ausgangswert muss die Wohnung ohne diese Ausstattung betreffen: Ordnen Sie die Wohnung im Mietspiegel so ein, als fehlte sie, etwa ohne Einbauküche oder mit dem Bad, das Sie selbst gestellt haben.`,
    ],
    example: `Ausgangswert 9,00 € je m², Zuschlag 5 % für den Balkon, also 0,45 €, Abschlag 0,30 € für Einfachverglasung: 9,15 € je m², bei 60 m² also 549,00 €. Das vom Mieter eingebaute Bad bleibt außer Betracht.`,
    norm: '§ 558 Abs. 2 Satz 1 BGB; BGH, Urteile vom 07.07.2010, VIII ZR 315/09, und vom 24.10.2018, VIII ZR 52/18 (vom Mieter geschaffene Ausstattung)',
    needed: 'Wenn die Wohnung Merkmale hat, für die Ihr Mietspiegel oder Ihre Begründung einen Zu- oder Abschlag vorsieht. Im Fenster „Mieterhöhung“ tragen Sie den Ausgangswert als Vergleichsmiete je m² ein und darunter die Merkmale. Ohne Merkmale rechnet Mietfuchs mit dem eingegebenen Wert.',
  },
  rentCap: {
    topic: 'tenants',
    title: 'Kappungsgrenze',
    short: `Bei einer Erhöhung bis zur Vergleichsmiete darf die Kaltmiete innerhalb von ${CAP.years} Jahren um höchstens ${CAP.percent} % steigen, in Gemeinden oder Teilen von Gemeinden, die eine Verordnung der Landesregierung bestimmt, um höchstens ${CAP.reducedPercent} %. Ausgangspunkt ist die vereinbarte, nicht geminderte Miete ${CAP.years} Jahre vor dem Tag, an dem die Erhöhung wirken soll.`,
    points: [
      `Erhöhungen für Modernisierung oder Betriebskosten (§§ 559 bis 560 BGB) kommen in diesen ${CAP.years} Jahren hinzu.`,
    ],
    more: [
      `Erhöhungen nach Modernisierung oder wegen gestiegener Betriebskosten (§§ 559 bis 560 BGB) in diesen Jahren kommen hinzu.`,
    ],
    example: `Miete vor ${CAP.years} Jahren 272,31 €: höchstens 272,31 € × ${factorDe(CAP.percent)} = ${deEuro(floorCents(272.31 * (100 + CAP.percent) / 100))} € (genau 326,772 €, auf den Cent abgerundet), mit Verordnung 272,31 € × ${factorDe(CAP.reducedPercent)} = ${deEuro(floorCents(272.31 * (100 + CAP.reducedPercent) / 100))} €.`,
    norm: '§ 558 Abs. 3 BGB; BGH, Urteile vom 28.04.2004, VIII ZR 177/03 (Ausgangsmiete), und vom 17.04.2019, VIII ZR 33/18 (vereinbarte, nicht geminderte Miete)',
    needed: `Bei jeder Erhöhung bis zur Vergleichsmiete. Unter Stammdaten geben Sie am Objekt unter „Weitere Angaben“ an, ob in der Gemeinde eine Kappungsgrenzen-Verordnung gilt; bei „weiß nicht“ rechnet Mietfuchs mit ${CAP.reducedPercent} %, denn ein kleineres Verlangen ist nie unwirksam. Die Verordnungen erlassen die Landesregierungen befristet, oft mit neuer Liste der Gemeinden. Sie stehen im Gesetz- und Verordnungsblatt Ihres Landes und im Landesrecht-Portal, meist unter einem Namen wie „Kappungsgrenzenverordnung“ oder zusammen mit der Mietpreisbremse in einer „Mieterschutzverordnung“; prüfen Sie dort die Fassung, die beim Zugang Ihres Verlangens gilt.`,
  },
  indexRent: {
    topic: 'tenants',
    title: 'Indexmiete',
    short: `Die Kaltmiete folgt dem Verbraucherpreisindex für Deutschland des Statistischen Bundesamts; das muss schriftlich vereinbart sein. Sie ändert sich im selben Verhältnis wie der Index, nicht um die Differenz der Punkte. Die Miete muss jeweils mindestens ${INDEX.minMonths} Monate unverändert bleiben, Erhöhungen nach Modernisierung ausgenommen.`,
    more: [
      `Eine Änderung machen Sie in Textform geltend, mit beiden Indexwerten und der bisherigen und neuen Miete oder der Erhöhung in Euro; geschuldet ist sie ab dem ${INDEX.effectiveMonthOffset === 2 ? 'übernächsten' : `${INDEX.effectiveMonthOffset}.`} Monat nach Zugang.`,
      `Eine Erhöhung bis zur Vergleichsmiete ist ausgeschlossen.`,
    ],
    example: `Ausgangsmiete 685,00 € bei Index 94,2, heute 106,1: 685,00 € × 106,1 / 94,2 = ${deEuro(floorCents(685 * 106.1 / 94.2))} € (rechnerisch 771,53397… €, auf den Cent abgerundet), also ${deEuro(floorCents(685 * 106.1 / 94.2) - 68500)} € mehr.`,
    norm: '§ 557b BGB; BGH, Urteile vom 22.11.2017, VIII ZR 291/16 (Verhältnis, Prozentangabe nicht nötig), und vom 26.05.2021, VIII ZR 42/20 (Basisjahr, Monatswerte)',
    needed: `Wenn Ihr Vertrag eine Indexmiete vereinbart. Wählen Sie dann unter Stammdaten am Mietverhältnis bei „Art der Miete“ „Indexmiete“ und tragen Sie an jeder Stufe der Kaltmiete den Indexmonat und den Indexwert ein, an der ersten den Ausgangsindex laut Vertrag. Beide Werte einer Anpassung stammen aus derselben, aktuellen Reihe des Statistischen Bundesamts (zurzeit Basis ${VPI.base} = 100, Tabelle ${VPI.table}); einen Wert aus einer älteren Reihe schlagen Sie dort neu nach.`,
  },
  staggeredRent: {
    topic: 'tenants',
    title: 'Staffelmiete',
    short: `Die Kaltmiete ist für bestimmte Zeiträume in unterschiedlicher Höhe schriftlich vereinbart, jede Stufe als Betrag in Euro. Jede Stufe muss mindestens ${STAGGERED.minMonths} Monate gelten. Die Stufen treten ohne Erklärung ein.`,
    more: [
      `Solange die Staffel läuft, sind Erhöhungen bis zur Vergleichsmiete und nach Modernisierung ausgeschlossen.`,
      `Gilt in der Gemeinde die Mietpreisbremse, muss jede Stufe sie dann einhalten, wenn sie fällig wird.`,
    ],
    example: `Vertrag ab 01.01.2025 mit 700 €, ab 01.01.2026 720 €, ab 01.01.2027 740 €: drei Stufen im Abstand von ${STAGGERED.minMonths} Monaten. Stünde die zweite schon ab 01.10.2025 im Vertrag, lägen nur 9 Monate dazwischen, und Mietfuchs weist darauf hin.`,
    norm: '§ 557a BGB',
    needed: 'Wenn Ihr Vertrag eine Staffelmiete vereinbart. Wählen Sie dann unter Stammdaten am Mietverhältnis bei „Art der Miete“ „Staffelmiete“ und tragen Sie alle vereinbarten Stufen in die Kaltmiete-Staffel ein, jede weitere mit der Art „Stufe der Staffelmiete“. Nach der letzten Stufe ist eine Erhöhung bis zur Vergleichsmiete wieder möglich.',
  },
  rentIncreaseRequest: {
    topic: 'tenants',
    title: 'Mieterhöhungsverlangen',
    short: `Ihre Bitte an den Mieter, einer höheren Kaltmiete bis zur Vergleichsmiete zuzustimmen. Es ergeht in Textform an alle Mieter des Vertrags, nennt die bisherige und die neue Miete als Betrag und wird begründet, etwa mit dem Mietspiegel, einem Gutachten oder drei vergleichbaren Wohnungen. Schweigt der Mieter, hat er nicht zugestimmt.`,
    more: [
      `Enthält ein qualifizierter Mietspiegel Angaben zur Wohnung, gehören sie immer hinein.`,
      { heading: 'Mehrere Wohnungen auf einmal', text: `„Mieterhöhungen im Überblick“ im Reiter „Mietverhältnisse“ nennt für alle laufenden Mietverhältnisse den frühesten Zugang, die Kappungsgrenze und den möglichen Mehrbetrag. Mit „Gruppe bilden“ erhöhen Sie dort mehrere Wohnungen mit denselben drei Vergleichswohnungen. Jedes Schreiben bleibt ein eigenes Verlangen an die Mieter seiner Wohnung, mit eigener Rechnung und eigenen Fristen; eine Wohnung der Gruppe dient den anderen als Vergleichswohnung, genannt mit ihrer laufenden Miete; das Schreiben für diese Wohnung selbst legen Sie einzeln mit anderen Vergleichswohnungen an. Zusammen bilden die Schreiben eine Runde; unter „Runden ansehen …“ sehen Sie später, wer zugestimmt hat.` },
      { heading: 'Eigene Texte im Schreiben', text: `Betreff, Anrede, einen Absatz am Anfang, einen am Ende und den Gruß können Sie selbst formulieren, als Vorlage für alle Objekte, für ein Objekt oder nur für ein Schreiben, getrennt für die Mieterhöhung bis zur Vergleichsmiete und die bei Indexmiete. Fest bleibt, was das Verlangen trägt: Beträge, Begründung, Fristen und Zustimmungserklärung. Beträge und Monate setzen Sie am besten nur über die Platzhalter ein, damit sie zum Verlangen passen. Ein freier Text darf kein Angebot enthalten, die Mietstruktur zu ändern: Ist das Verlangen untrennbar damit verbunden, fehlt ihm die ausreichende Begründung (BGH, Urteil vom 16.12.2020, VIII ZR 108/20, Rn. 18).` },
    ],
    example: `Zugang am ${germanDate(RECEIVED)}: Die neue Miete gilt mit Zustimmung ab ${germanDate(EFFECTIVE)}. An diesem Tag muss die bisherige Miete seit ${WAIT} Monaten unverändert sein, also spätestens seit ${germanDate(UNCHANGED_SINCE)}; und die letzte Erhöhung muss beim Zugang mindestens ${LOCK} Monate zurückliegen.`,
    norm: '§§ 558, 558a, 558b BGB; BGH, Urteil vom 16.12.2020, VIII ZR 108/20 (Betrag und Begründung)',
    needed: 'Wenn Sie die Kaltmiete eines Mietverhältnisses mit Miete „nach Vertrag“ erhöhen wollen. Erhöhungen nach Modernisierung zählen bei Wartefrist, Sperrfrist und Kappungsgrenze nicht; erfassen Sie deshalb je Stufe der Kaltmiete ihre Art. Eine Minderung ist keine Stufe: Sie ändert die vereinbarte Miete nicht.',
  },
  consentPeriod: {
    topic: 'tenants',
    title: 'Zustimmungsfrist',
    short: `Der Mieter hat bis zum Ablauf des ${ordinal(CONSENT.consentMonths)} Kalendermonats nach Zugang Ihres Verlangens Zeit zuzustimmen. Stimmt er zu, schuldet er die neue Miete ab Beginn des ${ordinal(CONSENT.effectiveMonth)} Kalendermonats nach Zugang; einen späteren Tag dürfen Sie selbst nennen. Stimmt er nicht oder nur teilweise zu, können Sie innerhalb von ${numberWord(CONSENT.suitMonths)} weiteren Monaten auf Zustimmung klagen.`,
    more: [
      { heading: 'Abgelehnt oder nur teilweise zugestimmt', text: 'Tragen Sie die Antwort ein, bleibt die Klagefrist im Cockpit und im Kalender stehen, bis sie abgelaufen ist, zur Information. Eine Klage, die Sie vor dem Ende der Zustimmungsfrist erheben, kann nach dem Bundesgerichtshof als derzeit unbegründet abgewiesen werden; den Fall einer endgültigen Ablehnung behandelt das Urteil nicht. Sicher ist, das Ende abzuwarten. Wollen Sie nicht klagen, ist nichts zu tun. Eine teilweise Zustimmung gilt unabhängig davon. Stimmt der Mieter später ganz zu, löschen Sie im Fenster „Mieterhöhung“ die eingetragene Antwort und tragen die Zustimmung neu ein.' },
    ],
    example: `Zugang am Freitag, ${germanDate(RECEIVED)}: Zustimmung bis ${germanDate(CONSENT_END)} (ein Sonntag), neue Miete ab ${germanDate(EFFECTIVE)}, Klage bis ${germanDate(SUIT_END)}.`,
    exampleMore: [
      `Ob sich das Ende am Sonntag auf den Montag verschiebt (§ 193 BGB), ist nicht geklärt; sicher ist, erst danach zu klagen und die Klagefrist vom ${germanDate(CONSENT_END)} an zu rechnen.`,
    ],
    norm: '§ 558b Abs. 1 und 2 BGB; BGH, Urteile vom 25.09.2013, VIII ZR 280/12 (späterer Wirksamkeitstag), und vom 29.04.2020, VIII ZR 355/18, Rn. 24 (zu frühe Klage)',
    needed: 'Nach jedem Mieterhöhungsverlangen. Alle Daten hängen am Zugang beim Mieter; sorgen Sie für einen Zugang, den Sie beweisen können, etwa durch Einwurf mit Zeugen.',
  },
  // #191, PR 3: Begriffe des Schreibens. Wortlaut der §§ 558a, 558c, 558d BGB laut Recherche vom 20.11.2026.
  rentJustification: {
    topic: 'tenants',
    title: 'Begründungsmittel',
    short: `Womit Sie im Mieterhöhungsverlangen belegen, dass die verlangte Miete die ortsübliche Vergleichsmiete nicht übersteigt: ein Mietspiegel, die Auskunft einer Mietdatenbank, das Gutachten eines öffentlich bestellten und vereidigten Sachverständigen oder drei vergleichbare Wohnungen.`,
    more: [
      `Der Mieter muss die Angaben nachprüfen können: beim Mietspiegel Name, Stand und Feld, bei Vergleichswohnungen Anschrift, Geschoss und Lage, Fläche und Miete je m².`,
      `Ein Gutachten liegt dem Schreiben bei, ein allgemein zugänglicher Mietspiegel muss es nicht.`,
      `Zur Begründung kann nach § 558a Abs. 2 Nr. 4 BGB Bezug genommen werden: „entsprechende Entgelte für einzelne vergleichbare Wohnungen; hierbei genügt die Benennung von drei Wohnungen“; Wohnungen aus Ihrem eigenen Bestand schließt der Wortlaut nicht aus. Maßstab ist Wohnraum vergleichbarer Art, Größe, Ausstattung, Beschaffenheit und Lage einschließlich der energetischen Ausstattung und Beschaffenheit in der Gemeinde oder einer vergleichbaren Gemeinde; ausgenommen ist Wohnraum, bei dem die Miethöhe durch Gesetz oder im Zusammenhang mit einer Förderzusage festgelegt worden ist (§ 558 Abs. 2 BGB). Mietfuchs bietet Ihre übrigen vermieteten Wohnungen mit der Kaltmiete des laufenden Monats zur Auswahl an; Gewerbe und preisgebundenen Wohnraum erkennt es nicht. Ob eine Wohnung vergleichbar ist, entscheiden Sie. Nennen Sie im Schreiben keine Namen von Mietern.`,
      { heading: 'Ausstattung der Vergleichswohnungen', text: `Die Ausstattung muss das Schreiben nicht nennen: Es genügt, die Wohnungen so zu bezeichnen, dass der Mieter sie ohne nennenswerte Schwierigkeiten auffinden kann (BGH, Urteil vom 18.12.2002, VIII ZR 72/02); ob sie vergleichbar sind, prüft er selbst nach (BGH, Urteil vom 18.12.2019, VIII ZR 236/18). Freiwillig eingetragen steht sie in einem Absatz nach der Tabelle. Aus Ihrem Bestand schlägt Mietfuchs sie aus „Ausstattung & Wartung“ vor, nur Ausstattung, die den Wohnwert bildet (Küche, Bad, Böden, Fenster, Türen, Heizung, Warmwasser), ohne Prüftechnik und ohne, was der Mieter auf eigene Kosten eingebaut hat.` },
      { heading: 'Eigene Wohnung als Vergleich', text: `Dient eine Ihrer Wohnungen in einem offenen Verlangen als Vergleichswohnung, sagt es das Fenster, wenn Sie diese Wohnung selbst erhöhen wollen. Verboten ist das nicht. Ist das andere Schreiben noch ein Entwurf, legen Sie es neu an, sobald die erhöhte Miete gilt, damit es sie nennt. Für ein versandtes Verlangen ist die Miete beim Zugang maßgeblich; eine spätere Erhöhung ändert daran nichts. Ändern Sie Anschrift oder Lage, verbindet das Fenster die Angabe nicht mehr mit Ihrer Wohnung aus dem Bestand.` },
    ],
    example: `Drei Vergleichswohnungen mit 10,20, 10,10 und 10,50 € je m²: Verlangen Sie für Ihre Wohnung höchstens 10,10 € je m², liegt die Miete bei keiner der drei darunter.`,
    exampleMore: [
      `Ausführlich: Drei Vergleichswohnungen: Ahornweg 3, 1. OG links, 58 m², 10,20 € je m²; Ahornweg 5, EG rechts, 62 m², 10,10 € je m²; Birkenstraße 8, 2. OG Mitte, 60 m², 10,50 € je m².`,
      `Verlangen Sie für Ihre Wohnung höchstens 10,10 € je m², liegt die Miete bei keiner der drei darunter.`,
    ],
    norm: '§ 558 Abs. 2, § 558a Abs. 1, 2 BGB; BGH, Urteil vom 12.12.2007, VIII ZR 11/07 (Feld des Mietspiegels, Beifügen)',
    needed: 'Bei jedem Mieterhöhungsverlangen bis zur Vergleichsmiete. Im Seitenfenster „Mieterhöhung“ wählen Sie das Begründungsmittel und geben seine Angaben ein; das Schreiben nennt sie.',
  },
  qualifiedRentSurvey: {
    topic: 'tenants',
    title: 'Qualifizierter Mietspiegel',
    short: `Ein Mietspiegel, der nach anerkannten wissenschaftlichen Grundsätzen erstellt und von der Gemeinde oder den Interessenvertretern von Vermietern und Mietern anerkannt ist. Er wird im Abstand von ${numberWord(valueAt(bgbRentSurveyUpdateYears, LAW_AS_OF))} Jahren der Marktentwicklung angepasst.`,
    more: [
      `Enthält er Angaben zu Ihrer Wohnung, müssen Sie diese in jedem Mieterhöhungsverlangen mitteilen, auch wenn Sie es mit Vergleichswohnungen oder einem Gutachten begründen.`,
      `Gemeinden mit mehr als 50 000 Einwohnern müssen einen Mietspiegel haben; ob er qualifiziert ist, sagt die Gemeinde.`,
    ],
    example: `Sie begründen mit einem Gutachten, die Stadt hat einen qualifizierten Mietspiegel 2025 mit Ihrer Wohnung im Feld 8,50 bis 11,00 € je m²: Das Schreiben nennt Gutachten und Mietspiegel samt Feld und Spanne.`,
    exampleMore: [
      `Ausführlich: Sie begründen mit einem Gutachten, und die Stadt hat einen qualifizierten Mietspiegel 2025, der Ihre Wohnung im Feld für Baujahre 1950 bis 1964, 60 bis 80 m² und mittlere Lage mit 8,50 bis 11,00 € je m² führt.`,
      `Das Schreiben nennt dann Gutachten und Mietspiegel samt Feld und Spanne.`,
    ],
    norm: '§ 558a Abs. 3, § 558c Abs. 4, § 558d Abs. 1 und 2 BGB',
    needed: 'Im Seitenfenster „Mieterhöhung“ beim Schreiben: Mietfuchs fragt immer danach. Bei „Weiß nicht“ legt es kein Schreiben an, bis Sie es geklärt haben.',
  },
  // #188: Kontoauszug einlesen (Entwurf 2026-11-12). Keine Rechtsaussage außer dem Satz zur Aufbewahrung; die Frage der
  // Aufzeichnungspflichten privater Vermieter ist im Entwurf als offen festgehalten.
  bankImport: {
    topic: 'operation',
    title: 'Kontoauszug einlesen',
    short: `Statt jede Mietzahlung von Hand zu erfassen, lesen Sie den Auszug Ihrer Bank als Datei ein (camt.052, camt.053, camt.054 oder MT940, auch mehrere in einem ZIP, sonst CSV). Mietfuchs erkennt den Mieter an seiner IBAN und schlägt vor, was aus jedem Eingang wird; gebucht wird erst, wenn Sie es bestätigen. Zweimal eingelesene Tage ändern nichts.`,
    more: [
      `Bewahren Sie die Kontoauszüge Ihrer Bank selbst auf. Mietfuchs ersetzt sie nicht.`,
    ],
    example: `An einem Tag im Juni gehen 850 € von der IBAN der Mieterin ein und 49,99 € an eine Buchhandlung ab: Auf einem Mischkonto speichert Mietfuchs nur den Eingang einzeln, vom Einkauf weiß es nur, dass der Tag zwei Umsätze hatte.`,
    exampleMore: [
      `Ausführlich: An einem Tag im Juni gehen 850 € von der IBAN der Mieterin ein und 49,99 € an eine Buchhandlung ab.`,
      `Auf einem Mischkonto speichert Mietfuchs nur den Eingang der Mieterin einzeln; vom Einkauf weiß es nur, dass der Tag zwei Umsätze mit 850 € Eingang und 49,99 € Ausgang hatte.`,
      `Ist 850 € das Soll des Monats im Mietkonto, steht der Eingang grün da, und „Buchen“ legt die Zahlung am Buchungstag im Mietkonto an.`,
    ],
    needed: 'Wenn Ihre Bank Kontoauszüge als Datei anbietet (meist beim Export der Umsätze oder beim Kontoauszug als camt, MT940 oder CSV) und Sie die Mieteingänge nicht abtippen wollen. Kontoauszüge lesen Sie nur im Mietkonto im Reiter „Kontoauszug“ ein; der Eingang weist sie ab, damit Bankdaten nie an eine KI gehen.',
  },
  mixedAccount: {
    topic: 'operation',
    title: 'Mischkonto',
    short: `Ein Konto, auf dem neben den Mieten auch Privates läuft. So behandelt Mietfuchs jedes Konto, bis Sie es ausdrücklich als Konto nur für die Vermietung bestätigen: Gespeichert werden nur Umsätze mit Ihren Mietern und gemerkten Zahlern und Eingänge, die Sie als Mieteingang oder Kaution einordnen.`,
    points: [
      `Alles andere geht nur in die Summe des Tages und steht nirgends einzeln.`,
    ],
    more: [
      `Alles andere geht nur in die Summe des Tages und steht nirgends einzeln, auch nicht im Verlauf oder in einer Sicherung.`,
    ],
    example: 'Ein Eingang über 500 € von einer IBAN, die Mietfuchs nicht kennt: Beim Einlesen fragt Mietfuchs, ob es ein Mieteingang, eine Kaution oder privat ist. Sagen Sie „privat“, bleibt davon nur die Tagessumme.',
    needed: 'Immer, wenn Sie nicht ein eigenes Konto nur für die Vermietung führen. Ein Kautionskonto lesen Sie nicht ein.',
  },
  // Nachtrag 13.11. zu #188: gemerkte Zahler und der Vorschlag nach Name und Betrag in der Rückfrage.
  bankPayer: {
    topic: 'operation',
    title: 'Gemerkter Zahler',
    short: `Ein Konto, von dem die Miete eines Mietverhältnisses kommt, obwohl es nicht die IBAN am Mietverhältnis ist, etwa das Konto des Partners, eines Angehörigen oder des Jobcenters. Beim Einlesen fragt Mietfuchs bei einem Eingang von unbekannter IBAN nach.`,
    more: [
      `Mit „Dieses Konto als Zahler merken“ ordnet es künftige Eingänge von dort ohne Rückfrage demselben Mietverhältnis zu, und sie werden auch auf einem Mischkonto einzeln gespeichert.`,
      `Passen Name und Betrag zu genau einem Mietverhältnis, ist die Rückfrage schon so vorbelegt; der Name allein genügt nicht, denn dieselbe Person kann auch privat überweisen. Ebenso, wenn der Verwendungszweck die Mieternummer genau eines Mietverhältnisses nennt; steht dieselbe Nummer an mehreren laufenden, entscheidet sie nichts.`,
    ],
    example: `Die Miete von Familie Yilmaz über 1.280 € kommt vom Konto der Tochter. Beim ersten Einlesen fragt Mietfuchs, Sie wählen „Mieteingang“ und das Mietverhältnis und lassen „Dieses Konto als Zahler merken“ angehakt. Im nächsten Monat schlägt Mietfuchs den Eingang ohne Rückfrage grün vor.`,
    exampleMore: [
      `Überweist die Tochter später einmal etwas Privates, entfernen Sie das Konto in der Karte „Gemerkte Zahler“ mit „Löschen …“; danach fragt das Einlesen wieder.`,
    ],
    needed: 'Wenn jemand anderes als der Mieter selbst die Miete überweist, oder wenn am Mietverhältnis keine IBAN steht. Ein versehentlich gemerktes Konto nehmen Sie im Mietkonto im Reiter „Kontoauszug“ wieder heraus; schon gespeicherte Umsätze und Zuordnungen bleiben dabei.',
  },
  bankFormats: {
    topic: 'operation',
    title: 'camt, MT940 und CSV',
    short: `Die Dateiformate, in denen Banken Kontoauszüge und Umsätze ausgeben und die Mietfuchs einliest. camt ist das neuere (XML; camt.053 ist der Tagesauszug, camt.052 die Umsätze im Laufe des Tages, camt.054 die Aufschlüsselung einer Sammelbuchung), MT940 das ältere (Text, meist mit der Endung .sta), beide auch als ZIP mit mehreren Auszügen. CSV ist eine einfache Liste der Umsätze.`,
    more: [
      `Haben Sie die Wahl, nehmen Sie camt: Die Datei nennt Ihr Konto, die IBAN der Gegenseite und die Salden, es bleibt fast nichts zu fragen. Eine CSV-Datei baut jede Bank anders. Mietfuchs schlägt vor, was in welcher Spalte steht, zeigt die ersten Umsätze und fragt, was die Datei nicht sagt, etwa Ihre IBAN oder ob der letzte Tag schon vollständig ist. Ihre Zuordnung gilt beim nächsten Mal wieder.`,
      `Laden Sie als CSV immer ganze Tage und alle Umsätze herunter, ohne Suche und Filter: Fehlt ein Umsatz in der Datei, kann Mietfuchs das nicht erkennen. Kein Umsatz kommt doppelt, auch wenn sich die Zeiträume überschneiden oder ein Teil schon aus camt stammt. Vorgemerkte Umsätze liest Mietfuchs nicht ein, sie kommen mit der nächsten Datei. Ein PDF liest es nicht.`,
    ],
    example: 'Im Online-Banking einer Sparkasse bietet der Export der Umsätze die Wahl zwischen CSV, camt und MT940. Sie wählen camt, den Monat Januar und erhalten eine ZIP-Datei mit einem Tagesauszug je Buchungstag. Diese ZIP-Datei lesen Sie in Mietfuchs ganz ein.',
    needed: 'Wenn Sie Umsätze Ihrer Bank einlesen. Eine eigene Liste, etwa aus einem Tabellenprogramm, ist kein Kontoauszug; die lesen Sie im Mietkonto im Reiter „Zahlungen“ mit „Zahlungen einlesen“ ein. Gibt es bei Ihrer Bank nur PDF, bleibt das Erfassen von Hand im Mietkonto.',
  },
  rentalAccount: {
    topic: 'operation',
    title: 'Konto nur für die Vermietung',
    short: `Ein Konto, auf dem nur Mieten, Kautionen und Kosten der Vermietung laufen, nichts Privates.`,
    more: [
      `Bestätigen Sie ein Konto so (beim ersten Einlesen mit „Ja, ein Konto nur für die Vermietung“ oder später mit „Nur für die Vermietung …“ in der Karte „Konten“), speichert Mietfuchs ab dann jeden Umsatz einzeln, auch einen Ausgang, und fragt beim Einlesen nicht mehr nach unbekannten Eingängen. Vorher gilt jedes Konto als Mischkonto.`,
    ],
    example: `Sie führen für Ihr Mehrfamilienhaus ein eigenes Girokonto. Nach der Bestätigung stehen auch die Abbuchung der Stadtwerke über 185 € und die der Versicherung über 412,30 € einzeln unter „Offene Umsätze“, und nach dem Buchen der Mieten legt „Alle Ausgänge ohne Vorschlag beiseitelegen“ sie in einem Schritt als „Sonstiges“ beiseite.`,
    exampleMore: [
      `Laufen doch einmal private Umsätze darüber, stellen Sie das Konto mit „Zurück zum Mischkonto …“ zurück; was schon einzeln gespeichert ist, bleibt.`,
    ],
    needed: 'Nur wenn wirklich nichts Privates über das Konto läuft. Im Zweifel lassen Sie es beim Mischkonto; dann bleibt Privates nur in der Summe des Tages.',
  },
  bankCoverage: {
    topic: 'operation',
    title: 'Lückenlos eingelesen',
    short: 'Der Satz am Konto sagt, für welchen Zeitraum Mietfuchs jeden Auszug kennt: Die Salden schließen aneinander an, kein Tag fehlt, und die Umsätze passen zu den Salden. Dafür braucht es Auszüge mit Anfangs- und Endsaldo; camt.052 ohne Salden zählt nicht mit. Über Ihre Einnahmen sagt er nichts: Eine Miete auf ein anderes Konto oder bar fehlt trotzdem.',
    more: ['Solange ein Hinweis zu fremder Währung offen ist, heißt das Konto nicht lückenlos. Dasselbe gilt, wenn Sie einen Import zurücknehmen und seine Umsätze seitdem fehlen: Die Karte nennt dann die Datei, die Sie noch einmal einlesen.', 'Einen Auszug, den Mietfuchs nicht übernommen hat, nennt die Karte eigens, bis andere Auszüge seine Tage enthalten.'],
    example: 'Sie lesen die Auszüge von Januar bis März ein, den Februar aber nicht. Die Karte sagt dann: „Zwischen 31.01.2026 und 01.03.2026 fehlt ein Auszug oder die Salden schließen nicht an.“ Lesen Sie den Februar nach, steht da „Konto lückenlos eingelesen vom 01.01.2026 bis 31.03.2026.“',
    needed: 'Wenn Sie sicher sein wollen, dass Ihnen kein Eingang auf diesem Konto entgangen ist, etwa vor der Steuererklärung.',
  },
  bankSuggestion: {
    topic: 'operation',
    title: 'Vorschlag und Ampel beim Kontoauszug',
    short: `Zu jedem offenen Umsatz schlägt Mietfuchs Mietverhältnis und Art vor und sagt mit einer Ampel, wie sicher der Vorschlag ist. Gebucht wird nichts ohne Ihr „Buchen“.`,
    points: [
      `Grün: Zahlung oder Kautionsbuchung schon erfasst, oder Betrag genau das Soll; bei IBAN mehrerer Mietverhältnisse strenger.`,
      `Gelb: bitte prüfen, etwa bei abweichendem Betrag, möglicher Kaution oder einer zurückgegangenen Miete.`,
      `Ohne Vorschlag: Die Zeile nennt den Grund.`,
    ],
    more: [
      { heading: `Wie Mietfuchs das Mietverhältnis findet`, text: `Mietfuchs findet das Mietverhältnis über die IBAN des Mieters oder eines gemerkten Zahlers, nie über Name oder Zweck allein.` },
      { heading: `Weitere Gründe für Gelb`, text: `Gelb ist auch, wenn am selben Tag schon eine Zahlung über denselben Betrag erfasst ist. Nennt der Verwendungszweck eine Forderung, wie Ihr Schreiben zur Forderung darum bittet, schlägt Mietfuchs gelb diese Forderung vor und keine Miete, aber nie mehr, als noch offen ist. Monatsmiete und Forderung in einer Überweisung teilt es auf, wenn der Betrag genau aufgeht; sonst wählen Sie selbst.` },
      { heading: `Nachzahlung und Guthaben aus der Abrechnung`, text: `Gelb schlägt Mietfuchs auch eine Nachzahlung oder ein Guthaben aus einer abgeschlossenen Abrechnung vor, wenn der Betrag genau dem noch offenen Rest entspricht, bei einer Nachzahlung nur, wenn das Mietkonto sonst ausgeglichen ist; kommen Monatsmiete und Nachzahlung in einer Überweisung, schlägt es die Aufteilung vor. Weil dafür das Mietkonto sonst ausgeglichen sein muss, erscheint dieser Vorschlag oft erst, wenn Sie die grünen Mieteingänge gebucht haben.` },
      { heading: `Monat laut Verwendungszweck`, text: `Gelb ist auch ein Mieteingang, dessen Verwendungszweck eindeutig einen Monat nennt und dessen Betrag das Soll dieses Monats ist, wenn daneben noch etwas anderes offen ist: Der Monat steht dann als Vorschlag im Feld „Für Monat (laut Verwendungszweck)“, und Sie bestätigen ihn mit „Buchen“ oder leeren das Feld. Mit Monat tilgt die Zahlung diesen Monat statt der ältesten offenen Forderung; das ändert auch, wie viel des Eingangs in der Steuerübersicht als Miete und wie viel als Umlagen zählt, und am Jahreswechsel, in welchem Jahr er zählt. Ist sonst nichts offen, ändert der Monat nichts, und die Zeile bleibt grün.` },
      { heading: `Stellplatz getrennt überwiesen`, text: `Hängt ein Stellplatz als eigener Posten am Mietverhältnis und überweist der Mieter ihn getrennt, ist auch ein Eingang grün, der genau die Stellplatzmiete oder genau das Soll ohne sie ist; der Grund nennt den Teil. Beide Eingänge buchen Sie als Miete, sie tilgen dasselbe Mietkonto. Andere Teilbeträge bleiben gelb.` },
      { heading: `Wann der Vorschlag fehlt`, text: `Ohne Vorschlag steht ein Umsatz, der keine IBAN nennt, dessen IBAN keinem Mietverhältnis gehört oder dessen IBAN bei mehreren Mietverhältnissen steht, wenn weder der Betrag noch eine frühere Zuordnung entscheidet; die Zeile nennt den Grund.` },
      { heading: `Dieselbe IBAN bei mehreren Mietverhältnissen`, text: `Steht dieselbe IBAN bei mehreren Mietverhältnissen, etwa Wohnung und Stellplatz desselben Mieters, entscheidet der Betrag. Grün ist ein Eingang nur, wenn er genau die Monatsmiete von einem ist (bei einem Stellplatz als eigenem Posten auch genau einer der beiden Teile) und zu keinem anderen mit dieser IBAN gehören kann, auch nicht als Miete eines anderen Monats, Kaution, Nachzahlung oder Rückstand und auch nicht zu einem, das erst beginnt oder eben endete; sonst ist er gelb. Gelb schlägt Mietfuchs auch die Aufteilung vor, wenn der Betrag genau die Summe ihrer Mieten ist, und das Mietverhältnis, dem Sie Eingänge über genau diesen Betrag bisher immer als Miete zugeordnet haben.` },
    ],
    example: `Frau Becker zahlt 930 €, das Soll des Monats ist 930 €: grün mit dem Grund „IBAN bekannt, Betrag wie Monatsmiete“. Im nächsten Monat zahlt sie 900 €: gelb mit dem Grund, dass der Betrag vom Soll (930,00 €) abweicht.`,
    exampleMore: [
      `„Alle grünen übernehmen“ bucht nur die grünen, die noch wie vorgeschlagen stehen.`,
    ],
    needed: 'Immer beim Zuordnen. Prüfen Sie jeden gelben Vorschlag, bevor Sie ihn buchen.',
  },
  bankSetAside: {
    topic: 'operation',
    title: 'Beiseitelegen, Aufteilen und Lösen',
    short: `Drei Wege für Umsätze, die nicht einfach eine Miete sind: Beiseitelegen nimmt einen Umsatz aus den offenen, ohne etwas zu buchen; Aufteilen ordnet einen Umsatz mehreren Mietverhältnissen oder Arten zu („+ weiterer Teil“); Lösen hebt eine Zuordnung wieder auf.`,
    more: [
      `Beiseitelegen nimmt einen Umsatz aus den offenen, ohne etwas zu buchen: als Umbuchung zwischen eigenen Konten, weil er nicht zur Vermietung gehört, oder aus einem anderen Grund; unter „Erledigte Umsätze zeigen“ holen Sie ihn zurück.`,
      `Aufteilen ordnet einen Umsatz mehreren Mietverhältnissen oder Arten zu („+ weiterer Teil“), etwa eine Überweisung für zwei Wohnungen.`,
      `Lösen hebt eine Zuordnung wieder auf; die Rückfrage bietet an, die Zahlung im Mietkonto zu behalten oder mit zu löschen.`,
    ],
    example: `Ein Mieter überweist 1.880 € für seine Wohnung (930 €) und die Wohnung seiner Mutter (950 €). Sie teilen den Umsatz in zwei Teile zu 930 € und 950 € auf je ein Mietverhältnis und buchen.`,
    exampleMore: [
      `Merken Sie später, dass die 950 € zur falschen Wohnung gingen, lösen Sie diesen Teil und ordnen ihn neu zu.`,
    ],
    needed: 'Wenn ein Umsatz nicht zu genau einem Mietverhältnis passt oder gar nicht zur Vermietung gehört.',
  },
  // #334: Fälligkeit am Mietverhältnis und Rückstand ab dem erwarteten Eingang (Entwurf 2026-11-07, E1 bis E8). Beispiel
  // nachgerechnet in server/test/rent-due.test.ts (Einzug Fr 09.10.2026, NW).
  rentDue: {
    topic: 'tenants',
    title: 'Fälligkeit der Miete',
    short: `Der Tag, bis zu dem die Miete eines Monats zu zahlen ist. Ohne andere Vereinbarung ist das der dritte Werktag des Monats, der Samstag zählt nicht.`,
    more: [
      `Rechtzeitig ist, wer bis dahin bei gedecktem Konto die Überweisung in Auftrag gibt; die Gutschrift kann ein paar Tage später kommen. Als Rückstand zählt Mietfuchs einen Monat deshalb erst ab dem Tag nach dem spätesten erwarteten Eingang: vier Bankgeschäftstage nach dem Fälligkeitstag.`,
    ],
    example: `Einzug am Freitag, 09.10.2026, in Nordrhein-Westfalen: Werktage sind der 09., der 12. und der 13.10., die Miete für Oktober ist also am Dienstag, 13.10.2026, fällig. Gebucht erwartet Mietfuchs die Überweisung spätestens am Montag, 19.10.2026 (14., 15., 16. und 19.10.).`,
    exampleMore: [
      `Als Rückstand zählt der Oktober ab dem 20.10.2026.`,
    ],
    norm: '§ 556b Abs. 1 BGB; BGH, Urteil vom 13.07.2010, VIII ZR 129/09 (Samstag kein Werktag); BGH, Urteil vom 05.10.2016, VIII ZR 222/15 (Überweisungsauftrag genügt); BGH, Urteil vom 13.07.2010, VIII ZR 291/09, Rn. 17 (Vorauszahlungsklausel im Altvertrag); BGH, Urteil vom 20.07.2010, XI ZR 236/07, Rn. 26 (Lastschrift; zur Miete nicht eigens entschieden); § 193 BGB; §§ 675n Abs. 1, 675s Abs. 1, 675t Abs. 1 BGB (Laufzeit der Überweisung); Art. 229 § 3 Abs. 1 Nr. 7 EGBGB (Mietverhältnisse, die am 01.09.2001 bestanden); § 286 Abs. 2 Nr. 1 BGB',
    needed: 'Nur, wenn Ihr Mietvertrag etwas anderes bestimmt als das Gesetz, etwa einen festen Tag im Monat, oder bei einem Mietverhältnis, das schon am 01.09.2001 bestand: Ohne andere Vereinbarung ist die Miete dort erst nach Ablauf des Monats fällig; hat der Vertrag eine Klausel, nach der im Voraus zu zahlen ist, wählen Sie am Mietverhältnis „Zu Beginn, spätestens am 3. Werktag“. ' +
      'Auslegungen von Mietfuchs, jeweils zum späteren Tag hin: Im Einzugsmonat zählen die drei Werktage ab dem Einzug; nach Ablauf des Monats heißt der Erste des Folgemonats, auf den nächsten Werktag verschoben; für die Laufzeit zählt Mietfuchs bis zu drei Geschäftstage bis zur Bank des Vermieters (Auftrag nach Annahmeschluss, Ausführung, Papierform) und einen für die Buchung, Bankgeschäftstag ist nur ein Tag ohne Feiertag in irgendeinem Land und nicht der 24. oder 31.12.; Feiertage einzelner Gemeinden zählen mit, und ohne Bundesland am Objekt gilt der späteste Tag aller Länder. Mietfuchs rechnet mit deutschen Bankgeschäftstagen; sitzt die Bank des Mieters im Ausland, kann es länger dauern. ' +
      'Bei einer Lastschrift holen Sie die Miete selbst ein; der Mieter hat rechtzeitig gezahlt, wenn sein Konto gedeckt ist (zur Miete nicht eigens entschieden). Mietfuchs zeigt einen Rückstand, keinen Verzug: Ob der Mieter ihn zu vertreten hat, weiß Mietfuchs nicht. Geht die Miete erst nach dem erwarteten Eingang ein, nennt das Mietkonto den Tag nur zur Prüfung; ob rechtzeitig überwiesen wurde, zeigt nur der Auftrag des Mieters.',
  },
  // #281: Mietkonto und Hinweis „Rückstand im Mietkonto“ verteilen Zahlungen nach § 366 BGB (server/src/rentAllocation.ts).
  // #312 PR 3 ergänzt den Eintrag um die Steuer (Anlage V).
  paymentOrder: {
    topic: 'tenants',
    title: 'Tilgungsreihenfolge',
    short: 'Zahlt ein Mieter nicht genau die Monatsmiete, bestimmt § 366 BGB, welche Schuld die Zahlung tilgt: der Monat, den der Mieter angibt, sonst zuerst die offenen Vorauszahlungen, dann Kaltmiete und Pauschale, jeweils die ältesten zuerst.',
    more: [
      `Schreibt der Mieter „Miete Februar“, tilgt die Zahlung zuerst die Vorauszahlung und dann die Kaltmiete des Februars.`,
    ],
    example: `Offen sind 600 € Kaltmiete und 200 € Vorauszahlung für Januar. Der Mieter überweist 300 € ohne Verwendungszweck: 200 € tilgen die Vorauszahlung, 100 € die Kaltmiete; offen bleiben 500 € Kaltmiete.`,
    exampleMore: [
      `Schreibt er „Miete Februar“, tilgt die Zahlung zuerst die Vorauszahlung und dann die Kaltmiete des Februars.`,
    ],
    norm: '§ 366 BGB; BGH, Urteil vom 21.03.2018, VIII ZR 84/17, Rn. 53 bis 57 (Vorauszahlung ist die unsicherere Forderung, Anrechnung auf die ältesten Rückstände). Dass die Pauschale wie die Kaltmiete zur sichereren Klasse zählt, ist eine Auslegung von Mietfuchs, denn über sie wird nie abgerechnet.',
    needed: 'Ja, sobald Sie Zahlungen im Mietkonto erfassen. Nennt der Mieter in der Überweisung einen Monat, tragen Sie ihn an der Zahlung bei „Für Monat (laut Verwendungszweck)“ ein; einen Dauerauftrag über genau die Monatsmiete wertet Mietfuchs nicht als solche Angabe. Ist die Abrechnung eines Zeitraums erteilt oder ihre Frist abgelaufen, lassen sich offene Vorauszahlungen daraus nicht mehr einzeln verlangen, nur noch der Saldo der Abrechnung; das Mietkonto zeigt sie dann gesondert. Haben Sie Zahlungen erst ab einem bestimmten Monat erfasst, beginnt das Mietkonto im Monat der ersten im Objekt erfassten Mietzahlung; frühere Monate gelten als nicht erfasst und nicht als offen, danach zählt jeder Monat. Nach derselben Reihenfolge teilt die Steuerübersicht das Zugeflossene auf die Zeilen der Anlage V auf: Mieten ohne Umlagen, Umlagen und Mieten für frühere Jahre.',
  },
  // #1119: Häkchen am Objekt, gerechnet in server/src/rentElsewhere.ts und rentAllocation.ts.
  rentElsewhere: {
    topic: 'tenants',
    title: 'Mieteinzug in einem anderen Programm',
    short: 'Ziehen Sie die Mieten in einem anderen Programm ein, haken Sie das am Objekt an. Mietfuchs meldet dann keinen Rückstand und keine Zahlungserinnerung mehr.',
    points: [
      'Es gilt ab dem Monat nach der letzten erfassten Miete; früher Offenes bleibt offen.',
      'Im Voraus Gezahltes bleibt in seinem Monat, der Rest ist nicht offen.',
      'Ohne erfasste Miete führt Mietfuchs für das Haus kein Mietkonto.',
      'In der Abrechnung gelten diese Vorauszahlungen laut Vertrag als gezahlt.',
    ],
    more: [
      { heading: 'Abrechnung', text: 'Hat ein Mieter Vorauszahlungen nicht oder nicht ganz gezahlt, tragen Sie in der Abrechnung bei „abzüglich geleisteter Vorauszahlungen“ mit „✎ anpassen“ den gezahlten Betrag ein. Mietfuchs sieht die Zahlungen im anderen Programm nicht.' },
      { heading: 'Steuer', text: 'Die Mieten dieser Monate fehlen in der Steuerübersicht, soweit Sie sie nicht hier erfasst haben, und sie sagt es. Rechnen Sie die eingegangenen Mieten aus dem anderen Programm dazu.' },
      { heading: 'Rückstand aus dem anderen Programm', text: 'Einen Mietrückstand von dort tragen Sie im Mietkonto unter „Sonstige Forderungen“ mit „+ Forderung anlegen“ ein. Was Mietfuchs vor dem Wechsel selbst geführt hat, steht schon im Mietkonto; als Forderung gehört nur dazu, was davor oder ab dem Wechsel offen blieb. Auf diese Forderung können Sie Zahlungen erfassen, sie in Raten vereinbaren und beim Verrechnen der Kaution mit „Mietrückstand“ bei „Für Forderung“ wählen. In der Steuer steht das Gezahlte in einer eigenen Zeile, und ein Hinweis nennt die Zeilen der Anlage V, in die es gehört; führt das andere Programm dieselbe Zahlung auch, zählen Sie sie nur einmal.' },
      { heading: 'Weitere Zahlung hier erfasst', text: 'Nennt sie einen Monat ab dem Wechsel, gilt sie nur für ihn. Sonst tilgt sie zuerst ältere Rückstände, dann den Monat ihres Datums. Was übrig bleibt, zählt hier nicht als Guthaben, denn was der Mieter dort schuldet, weiß Mietfuchs nicht.' },
      { heading: 'Wohnung verschieben', text: 'Eine Wohnung folgt der Angabe ihres Objekts. Führt dort Mietfuchs die Mieten und bisher ein anderes Programm oder umgekehrt, nennt Mietfuchs vorher, was danach offen steht.' },
      { heading: 'Wieder zurück', text: 'Nehmen Sie das Häkchen weg, führt Mietfuchs die Mieten wieder selbst, und Monate ohne erfasste Zahlung stehen offen, bis Sie sie erfassen. Haben Sie auf einen Rückstand aus dem anderen Programm Zahlungen, Raten oder eine Verrechnung gebucht, löschen Sie diese zuerst; Mietfuchs nennt sie. Erfassen Sie Zahlung und Verrechnung danach neu als Miete, sonst fehlen sie in der Steuer.' },
    ],
    example: 'Sie haben die Mieten bis Juni 2026 im Mietkonto erfasst und ziehen sie seither in einem anderen Programm ein. Mit dem Häkchen endet das Mietkonto mit dem Juni. Fehlen aus dem März noch 500 €, bleiben sie offen; ab Juli meldet Mietfuchs nichts mehr.',
    norm: 'Anzusetzen sind in der Abrechnung die tatsächlich geleisteten Vorauszahlungen (BGH, Urteil vom 18.05.2011, VIII ZR 240/10, Rn. 16).',
    needed: 'Nur wenn Sie Mieteingänge in einem anderen Programm verfolgen und Mietfuchs für Abrechnung und Unterlagen nutzen. Wer hier keine Zahlungen erfasst und auch nirgends sonst, braucht die Angabe nicht.',
  },
  // #763: Karte „Nachzahlungen und Guthaben aus Abrechnungen“ im Mietkonto, gerechnet in server/src/settlementClaims.ts.
  // #1035, #900: sonstige Forderungen gegen den Mieter im Mietkonto.
  tenantClaim: {
    topic: 'tenants',
    title: 'Sonstige Forderung',
    short: 'Was der Mieter außer Miete und Abrechnung schuldet, etwa für eine Kleinreparatur, einen Schaden oder einen Schlüssel. Das Mietkonto führt sie unter „Sonstige Forderungen“.',
    points: [
      'Schaden, Schlüssel oder Sonstiges legen Sie mit „+ Forderung anlegen“ an, mit Betrag und Grund.',
      'Zahlungen darauf erfassen Sie als Art „Forderung“ und wählen die Forderung.',
      'Behalten Sie die Kaution dafür ein, wählen Sie beim Verrechnen „Für Forderung (optional)“.',
    ],
    example: 'Der Mieter trägt vom Wasserhahn 80 €. Er überweist 80 € und nennt den Hahn im Verwendungszweck; im Kontoauszug ordnen Sie den Umsatz der Art „Forderung“ und dem Wasserhahn zu. Die Forderung steht dann auf „beglichen“, die Miete des Monats bleibt unberührt.',
    needed: 'Wenn Sie einem Mieter eine Kleinreparatur, einen Schaden oder einen verlorenen Schlüssel in Rechnung stellen. Die Forderung zur Kleinreparatur entsteht von selbst, sobald Sie die Reparatur auf der Seite Kosten dem Mieter zuordnen. Führen Sie die Miete in einem anderen Programm, tragen Sie einen Rückstand als „Mietrückstand aus einem anderen Programm“ ein; ist das am Objekt unter „Mieteinzug“ angegeben, nimmt er auch Zahlungen an. Ohne diese Angabe kommt er aus dem Mietkonto, sobald Sie hier Mieten erfassen, und die Forderung zählt nicht mehr.',
    more: [
      { heading: 'Steuer', text: 'Die Erstattung einer Kleinreparatur ist eine Einnahme im Jahr, in dem das Geld eingeht (§ 8 Abs. 1 Satz 2, § 11 Abs. 1 EStG); die Steuerübersicht zählt sie mit. Gibt es die Reparatur nicht mehr, bleibt die Zahlung gebucht und zählt weiter; die Karte im Mietkonto nennt sie. Ersetzt der Mieter einen Schaden oder ein Schloss, das Sie reparieren lassen und als Werbungskosten absetzen, ist seine Zahlung ebenso eine Einnahme; ersetzt er einen Wertverlust, den Sie nicht beseitigen, in der Regel nicht, außer der Schaden hat zu einer Absetzung für außergewöhnliche Abnutzung (AfaA) geführt. Das wählen Sie an der Forderung mit „Zahlungen darauf zählen in der Steuer als Einnahme“. Eine einbehaltene Kaution ist immer eine Einnahme, auch bei einer solchen Forderung (BFH, Urteil vom 11.07.2000, IX R 48/96).' },
      { heading: 'In den Unterlagen', text: 'Auf der Seite „Unterlagen“ steht jede Forderung im Ordner des Mieters unter „Forderungen“, mit Betrag, Grund und Stand (offen, beglichen, mit der Kaution verrechnet, abgelöst), auch nach dem Auszug. Schreiben und Fotos dazu legen Sie im Ordner des Mieters ab.' },
      { heading: 'Verjährung', text: 'Ersatzansprüche wegen Veränderung oder Verschlechterung der Mietsache verjähren in sechs Monaten, gerechnet ab Rückgabe der Wohnung (§ 548 Abs. 1 BGB), auch wenn die Wohnung vor dem Mietende zurückgegeben wird. Tragen Sie den Tag am Mietverhältnis bei „Wohnung zurückerhalten am“ ein; ohne ihn rechnet Mietfuchs ab dem Auszug. Das Ende steht an der Forderung, ab 90 Tagen vorher in „Demnächst fällig“ und im Kalender. Bei einer Kleinreparatur oder sonstigen Forderung nennt Mietfuchs beide Fristen: sechs Monate, wenn sie den Zustand der Wohnung betrifft, sonst drei Jahre ab Ende des Jahres, in dem sie entstand (§§ 195, 199 BGB); welche gilt, entscheidet der Einzelfall. Hemmung und Neubeginn (§§ 203, 204, 212 BGB) kennt Mietfuchs nicht.' },
      { heading: 'Aus Meldung, Schaden oder Arbeit', text: 'In den Fenstern der Seite „Ausstattung & Wartung“ steht „+ Forderung anlegen“ an einer Meldung mit Mietverhältnis und an einem Schaden mit der Ursache „durch den Mieter“, ebenso an der Arbeit dazu. Der Betrag ist ein Vorschlag: die Summe der Kostenpositionen aller Arbeiten dazu, Gutschriften der Versicherung abgezogen. Für Abnutzung durch vertragsgemäßen Gebrauch haftet der Mieter nicht (§ 538 BGB). Gibt es die Forderung schon, führt der Knopf zu ihr; bei einer Meldung erkennt Mietfuchs sie am gleichen Mieter und gleichen Grund. Deckt eine Kleinreparatur nur einen Teil der Kosten, steht beides da, und der Vorschlag nimmt sie aus.' },
      { heading: 'Schreiben an den Mieter', text: 'Mit „Schreiben drucken …“ an der Forderung drucken Sie ein Schreiben mit Betrag, Gezahltem und Offenem oder eine Zahlungserinnerung, mit Zahlungsziel, Bankverbindung und auf Wunsch QR-Code. Der Brief nennt keine Folgen; ob der Mieter in Verzug ist (§ 286 BGB), prüft Mietfuchs nicht. Ein Schreiben oder eine Zahlungserinnerung hemmt die Verjährung nicht; das tun etwa eine Klage oder ein Mahnbescheid (§ 204 BGB).' },
      { heading: 'Nummer', text: 'Buchen Sie die Forderung in einem anderen Programm ein, geben Sie ihr eine Nummer, im Druckfenster oder im Fenster der Forderung. „Nächste Nummer“ schlägt eine vor, „F-“ mit Datum und Uhrzeit; jede andere geht auch. Schreiben und Zahlungserinnerung nennen dieselbe Nummer, auch beim nächsten Druck. Eine Rechnung mit Umsatzsteuer ist das Schreiben damit nicht; deren Nummern vergibt Mietfuchs auf der Seite „Abrechnung“ in einem eigenen Kreis.' },
      { heading: 'Eigene Worte', text: 'Betreff, Anrede, einen Absatz am Anfang, Verwendungszweck, Schluss und Gruß können Sie selbst formulieren: als Vorlage für alle Objekte in den Einstellungen unter „Vorlagen für Schreiben“, für ein Objekt oder nur einen Druck im Druckfenster unter „Texte des Schreibens ändern“. Beträge, Zahlungsziel und Bankverbindung bleiben. Ob Ihre Worte eine Mahnung sind oder eine andere Rechtsfolge auslösen, prüft Mietfuchs nicht.' },
    ],
  },
  settlementClaim: {
    topic: 'tenants',
    title: 'Offener Posten aus der Abrechnung',
    short: 'Nach dem Abschluss steht das Ergebnis jeder Abrechnung im Mietkonto: eine Nachzahlung, die der Mieter zahlt, oder ein Guthaben, das Sie erstatten. Offen bleibt der Posten, bis Zahlungen der Art „Abrechnung“ ihn ausgleichen.',
    points: [
      'Ohne Angabe zählt eine Zahlung für die älteste Abrechnung, mit „Für Abrechnung“ für die gewählte.',
      'Eine Miete gleicht den Posten nie aus.',
      'Wieder geöffnet zählt der Posten nicht, bis Sie erneut abschließen.',
    ],
    example: 'Nachzahlung 300 € aus der Abrechnung 2025. Der Mieter überweist 100 €, erfasst als „Abrechnung“: offen bleiben 200 €. Nach weiteren 200 € steht der Posten auf „beglichen“.',
    more: [
      { heading: 'Ausgezogene Mieter', text: 'Der Posten steht im Mietkonto des abgerechneten Jahres, des Jahres, in dem Sie die Abrechnung versandt haben, und danach, solange er offen ist, auch wenn das Mietverhältnis in diesem Jahr nicht mehr besteht.' },
      { heading: 'Guthaben', text: 'Ein ausgezahltes Guthaben erfassen Sie mit Minus als „Abrechnung“. Ist es mit der Miete verrechnet, erfassen Sie die volle Miete als „Miete“ und das Guthaben mit Minus als „Abrechnung“.' },
      { heading: 'Welche Abrechnung', text: 'Nennt der Mieter in der Überweisung eine Abrechnung, wählen Sie sie an der Zahlung bei „Für Abrechnung“; dann gleicht die Zahlung diese aus. Ohne Angabe gleicht sie zuerst aus, was bei ihrem Eingang schon abgerechnet war, die zuerst abgerechnete zuerst; später Abgerechnetes kommt danach. Was über den Rest der genannten hinausgeht, rechnet Mietfuchs keiner anderen an.' },
      { heading: 'Zahlungserinnerung', text: 'Zu einer offenen Nachzahlung druckt Mietfuchs eine sachliche Erinnerung mit Nachzahlung, verbuchten Zahlungen und offenem Rest und Ihrer Bitte um Zahlung bis zu einem Tag Ihrer Wahl. Sie nennt keine Kosten, Zinsen oder Folgen. Rechtlich kann sie als Mahnung gelten: Leistet der Schuldner auf eine Mahnung nach dem Eintritt der Fälligkeit nicht, kommt er in Verzug (§ 286 Abs. 1 BGB). Ob die Nachzahlung schon fällig ist, prüft Mietfuchs nicht.' },
      { heading: 'Eigene Worte', text: 'Betreff, Anrede, einen Absatz am Anfang, Verwendungszweck, Schluss und Gruß können Sie selbst formulieren: als Vorlage für alle Objekte in den Einstellungen unter „Vorlagen für Schreiben“, für ein Objekt oder nur einen Druck im Druckfenster unter „Texte des Schreibens ändern“. Beträge, Zahlungsziel und Bankverbindung bleiben. Ob Ihre Worte eine Mahnung sind oder eine andere Rechtsfolge auslösen, prüft Mietfuchs nicht.' },
    ],
    norm: '§ 366 Abs. 1 BGB (die Zahlung gilt der Schuld, die der Schuldner bei der Leistung bestimmt); § 366 Abs. 2 BGB (ohne Bestimmung zuletzt die ältere Schuld). Dass Mietfuchs mehrere offene Abrechnungen eines Mieters ohne Bestimmung als gleichartig behandelt und die zuerst entstandene zuerst ausgleicht, ist eine Auslegung. Entstanden ist eine Nachzahlung mit dem Versand, ohne Versanddatum mit dem Abschluss (fällig mit Zugang der Abrechnung, BGH, Urteil vom 28.05.2008, VIII ZR 261/07). Zur Zahlungserinnerung § 286 Abs. 1 BGB (Wortlaut am 30.11.2026 gelesen).',
    needed: 'Ja, sobald Sie eine Abrechnung abschließen und Zahlungen im Mietkonto erfassen. Mietfuchs zeigt nur, was offen ist; ob und seit wann der Mieter in Verzug ist, sagt es nicht.',
  },
  // #988: Ratenvereinbarung über eine Nachzahlung oder einen Mietrückstand (Entwurf docs/superpowers/specs/2026-12-18-ratenzahlung-design.md).
  installmentPlan: {
    topic: 'tenants',
    title: 'Ratenvereinbarung',
    short: 'Eine Nachzahlung aus einer Abrechnung, offene Miete bestimmter Monate oder eine sonstige Forderung (Schaden, Schlüssel …) wird in Raten gezahlt. Bis zu ihrem Tag ist jede Rate gestundet: kein Rückstand, keine Erinnerung. Anlegen in den Stammdaten beim Mietverhältnis unter „Mehr“ bei „Ratenvereinbarung …“.',
    points: [
      'Erinnert wird nur an eine überfällige Rate.',
      'Zinsen rechnet Mietfuchs nicht und bietet keine an.',
    ],
    example: 'Nachzahlung 300 € aus der Abrechnung 2025, drei Raten zu 100 € am 1. Januar, 1. Februar und 1. März. Am 10. Februar ist die Januarrate gezahlt, die Februarrate nicht: überfällig sind 100 €, gestundet bleiben 100 €.',
    more: [
      { heading: 'Was Mietfuchs zeigt', text: 'Das Fenster nennt je Rate, ob sie bezahlt, teilweise bezahlt, offen oder überfällig ist. Im Mietkonto steht ein gestundeter Monat als „gestundet (Ratenvereinbarung)“ und zählt nicht als Rückstand; ein offener Posten aus einer Abrechnung und eine Forderung unter „Sonstige Forderungen“ nennen, was davon überfällig ist, und ein Schreiben dazu fordert nur das. Eine Zahlung ohne Angabe tilgt zuerst die fällige Miete, nicht den gestundeten Monat. Jede Rate mit offenem Betrag steht ab 90 Tagen vor ihrem Tag in „Demnächst fällig“ im Cockpit, eine überfällige so lange, bis sie bezahlt ist; in der Kalenderdatei und im Abo steht sie an ihrem Tag, ohne Betrag.' },
      { heading: 'Verfallklausel', text: 'Auf Wunsch steht im Ausdruck, dass der ganze offene Rest sofort fällig wird, wenn der Mieter mit einer Rate ganz oder teilweise in Verzug gerät (§ 286 BGB). Mietfuchs wählt sie nie vor und verlangt den Rest nicht von selbst; ist eine Rate überfällig, nennt es den Rest, den Sie nach der Klausel verlangen können. Wer verspätete Raten ohne Widerspruch annimmt, kann sich womöglich nicht mehr auf die Klausel berufen.' },
      { heading: 'Kündigung', text: 'Gestundete Beträge zählen nicht zum Zahlungsverzug, solange die Stundung läuft; eine überfällige Rate eines Mietrückstands ist wieder Miete im Verzug. Eine schon erklärte Kündigung heilt die Vereinbarung nicht von selbst. Ob sie auf ein schon entstandenes Kündigungsrecht verzichtet, hängt vom Einzelfall ab; Mietfuchs prüft das nicht.' },
      { heading: 'Verjährung', text: 'Die Vereinbarung ist in der Regel ein Anerkenntnis, ebenso jede gezahlte Rate; damit beginnt die Verjährung neu. Solange eine Rate gestundet ist, ist die Verjährung zudem gehemmt. Mietfuchs prüft das nicht: An einer Forderung nennt es weiter den frühesten Tag der Verjährung.' },
      { heading: 'Ausdruck', text: 'Der Ausdruck „Ratenzahlungsvereinbarung“ nennt Gegenstand, Betrag, die Raten mit Tag und Betrag, Ihr Konto und den Verwendungszweck und hat Platz für die Unterschriften beider Seiten. Löschen Sie die Vereinbarung, gilt der Betrag wieder als ganz fällig; gebuchte Zahlungen bleiben.' },
    ],
    norm: '§ 286 Abs. 1 und Abs. 2 Nr. 1 BGB (Verzug erst mit Fälligkeit, bei einem Kalendertag ohne Mahnung); § 366 Abs. 2 BGB (ohne Bestimmung zuerst die fällige Schuld); § 543 Abs. 2 Satz 1 Nr. 3 und Satz 2 BGB, § 569 Abs. 3 Nr. 2 BGB (Kündigung wegen Zahlungsverzugs); § 555 BGB (keine Vertragsstrafe); § 212 Abs. 1 Nr. 1 BGB (Neubeginn der Verjährung durch Anerkenntnis); § 205 BGB (Hemmung, solange der Schuldner auf Grund einer Vereinbarung vorübergehend die Leistung verweigern darf); § 506 Abs. 1 Satz 2 BGB (unentgeltliche Stundung). Dass eine Verfallklausel ohne Aufschlag keine Vertragsstrafe ist, ist eine Auslegung (Wortlaut am 18.12.2026 gelesen).',
    needed: 'Nur, wenn ein Mieter eine Nachzahlung, offene Miete oder eine sonstige Forderung nicht auf einmal zahlen kann und Sie Raten vereinbaren. Ohne Vereinbarung ändert sich nichts.',
  },
  // #311: Der Hinweis „Vorauszahlung im angebrochenen Monat“ verweist hierher. Die Monatsregel ist eine
  // Auslegung von Mietfuchs (Entscheidung R-1); die Alternative 1/30 steht ausdrücklich daneben.
  partialMonth: {
    topic: 'tenants',
    title: 'Angebrochener Monat',
    short: 'Beginnt oder endet das Mietverhältnis im Lauf eines Monats, setzt Mietfuchs Miete, Vorauszahlung und Pauschale dieses Monats nach Kalendertagen an.',
    example: 'Einzug am 15.03., 150 € Vorauszahlung im Monat: 17 von 31 Tagen sind 150 € × 17/31 = 82,26 €. Auszug am 15.06.: 15 von 30 Tagen sind 75,00 €.',
    norm: 'Weder ein Gesetz noch eine Entscheidung des BGH regelt die Methode. Anteilig nach Kalendertagen ist eine Auslegung von Mietfuchs, gewählt, weil Mietfuchs auch die Kosten nach Kalendertagen verteilt. Ebenso vertretbar ist ein Tagessatz von 1/30 der Monatsrate nach der Wertung des § 191 BGB; er ergibt im Beispiel 85,00 € statt 82,26 €, bei Einzug am 15.02.2025 70,00 € statt 75,00 €.',
    needed: 'Nur bei Ein- oder Auszug im Lauf eines Monats. Regelt Ihr Mietvertrag es anders, oder hat der Mieter anders gezahlt, tragen Sie die gezahlte Summe in der Abrechnung bei „abzüglich geleisteter Vorauszahlungen“ mit „✎ anpassen“ ein. Maßgeblich ist, was der Mieter tatsächlich gezahlt hat.',
  },
  flatRate: {
    topic: 'tenants',
    title: 'Betriebskostenpauschale',
    short: 'Ein fester monatlicher Betrag für die Betriebskosten, über den nicht abgerechnet wird; es gibt weder Nachzahlung noch Guthaben.',
    example: '120 € Pauschale im Monat sind 1.440 € im Jahr, gleich was die Kosten tatsächlich betragen.',
    norm: '§ 556 Abs. 2, § 560 Abs. 1 und 3 BGB',
    needed: 'Nur wenn der Mietvertrag eine Pauschale vereinbart. Erhöhen dürfen Sie sie nur, wenn der Vertrag das vorsieht und die Kosten tatsächlich gestiegen sind, mit einer begründeten Erklärung in Textform; sinken die Kosten, müssen Sie sie senken.',
  },
  inclusiveRent: {
    topic: 'tenants',
    title: 'Inklusivmiete',
    short: 'Die Betriebskosten stecken in der Miete und werden weder gesondert ausgewiesen noch abgerechnet; steckt auch die Heizung darin, spricht man von einer Bruttowarmmiete. Nicht zu verwechseln mit der „Warmmiete“ im Alltag, die meist Kaltmiete plus Vorauszahlungen mit Abrechnung meint.',
    example: '750 € Miete im Monat einschließlich aller Betriebskosten: Es gibt keine Abrechnung, die Kosten trägt der Vermieter aus den 9.000 € Jahresmiete.',
    needed: 'Nur bei solchen Verträgen, häufig bei möblierten Zimmern oder Einliegerwohnungen. Für die Heizung gilt die Heizkostenverordnung trotzdem; eine Warmmiete ist nur im Haus mit höchstens zwei Wohnungen wirksam, von denen Sie eine selbst bewohnen, oder in den Ausnahmen des § 11 (siehe dort).',
  },
  // #829. Wortlaut von § 4 Nr. 12 Satz 2 UStG auf gesetze-im-internet.de; BGH, Beschluss vom 22.10.2024, VIII ZR 249/23,
  // Rn. 24 bis 26 und 43 (ECLI:DE:BGH:2024:221024BVIIIZR249.23.0).
  parkingSpace: {
    topic: 'tenants',
    title: 'Stellplatz am Mietverhältnis',
    short: 'Eine Garage oder ein Stellplatz, den der Mieter der Wohnung mit ihr mietet. Im Mietverhältnis wählen Sie: mit der Wohnung vermietet (in der Kaltmiete enthalten) oder eigener Posten mit eigener Miete.',
    points: [
      'Der eigene Posten steht im Mietkonto im Soll und in der Steuer bei der Miete.',
      'In die Betriebskostenabrechnung geht die Stellplatzmiete nie ein.',
      'Eine Mieterhöhung der Wohnung lässt den eigenen Posten unverändert.',
    ],
    example: 'Kaltmiete 600 €, Stellplatz als eigener Posten 50 €, Vorauszahlung 200 €: Im Mietkonto stehen 850 € Soll je Monat, in der Steuer 7.800 € Miete im Jahr, davon 600 € Stellplatz.',
    more: [
      { heading: 'Als Einheit angelegter Stellplatz', text: 'Haben Sie den Stellplatz als eigene Einheit angelegt, wählen Sie ihn am Mietverhältnis bei „Angelegter Stellplatz“. Er gilt dann für diese Zeit als vermietet. Seinen Anteil an den Kosten tragen weiter Sie.' },
      { heading: 'Ein Vertrag, ein Mietverhältnis', text: 'Stehen Wohnung und Stellplatz in einem Vertrag, ist das ein Mietverhältnis über Wohnraum, auch wenn die Stellplatzmiete getrennt ausgewiesen ist; der getrennte Betrag legt nur die Kalkulation offen. Die Vorschriften über die Mieterhöhung gelten deshalb auch für den Stellplatz (BGH, Beschluss vom 22.10.2024, VIII ZR 249/23, Rn. 24 bis 26). Eine Garage mit eigenem Vertrag legen Sie dagegen als eigene Einheit mit eigenem Mietverhältnis an.' },
      { heading: 'Bei der Mieterhöhung', text: 'Mietfuchs rechnet die Erhöhung der Kaltmiete der Wohnung und lässt den eigenen Posten unverändert. Eine Änderung der Stellplatzmiete zählt bei der Wartefrist mit. Die Kappungsgrenze gilt für die Kaltmiete von Wohnung und Stellplatz zusammen (BGH, VIII ZR 249/23, Rn. 42, 44): Mietfuchs rechnet sie auf die Summe am Stichtag und zieht den Stellplatz ab, wie er bleibt. Beispiel: 500 € Kaltmiete und 50 € Stellplatz am Stichtag, 20 % ergeben 660 €; kostet der Stellplatz inzwischen 60 €, darf die Kaltmiete auf höchstens 600 € steigen. Ist der Stellplatz in der Kaltmiete enthalten, vergleichen Sie mit einer Wohnung mit Stellplatz. Offen gelassen hat der BGH nur, wie die Vergleichsmiete dann zu bestimmen ist (Rn. 43).' },
      { heading: 'Bei der Kaution', text: 'Für die Höchstgrenze der Kaution zählt der eigene Posten zur Monatsmiete (Ableitung von Mietfuchs, siehe Kaution).' },
      { heading: 'In der Steuer', text: 'Mietfuchs zählt den eigenen Posten zu den Mieteinnahmen ohne Umlagen (Zeile 15/18 der Anlage V) und nennt ihn dort als „davon“. Eine eigene Zeile für Garagen trennt Mietfuchs nicht ab. Bei der verbilligten Vermietung zählt er zum Entgelt; die ortsübliche Miete ist dann die einer Wohnung mit Stellplatz (Auslegung von Mietfuchs).' },
      { heading: 'Umsatzsteuer', text: 'Die Vermietung von Plätzen für das Abstellen von Fahrzeugen ist von der Steuerbefreiung der Vermietung ausgenommen (§ 4 Nr. 12 Satz 2 UStG). Für einen Stellplatz, den derselbe Vermieter demselben Mieter mit der Wohnung überlässt und der in räumlichem Zusammenhang mit ihr steht, etwa auf demselben Grundstück, ist er nach Auffassung der Finanzverwaltung eine steuerfreie Nebenleistung; ein eigener Vertrag über den Stellplatz schadet dabei nicht (Abschnitt 4.12.2 Abs. 3 UStAE). Für einen Stellplatz als Posten am Mietverhältnis rechnet Mietfuchs keine Umsatzsteuer; vermieten Sie einen Stellplatz mit Umsatzsteuer, legen Sie ihn als Einheit der Art „Stellplatz oder Garage“ mit eigenem Mietverhältnis an (siehe Umsatzsteuer bei Garage und Stellplatz). Fragen Sie im Zweifel Ihre Steuerberatung.' },
    ],
    norm: '§§ 535, 558 BGB; § 4 Nr. 12 UStG',
    needed: 'Nur wenn ein Mieter mit der Wohnung einen Stellplatz oder eine Garage von Ihnen mietet. Ohne Angabe rechnet Mietfuchs wie bisher.',
  },
  heatingCostOrdinance: {
    topic: 'heating',
    title: 'Heizkostenverordnung',
    short: `Heizkosten müssen zu ${SHARE.min} bis ${SHARE.max} Prozent nach Verbrauch verteilt werden, der Rest nach Fläche oder umbautem Raum; beim Warmwasser der Rest nur nach Fläche. Die Verordnung geht einer anderen Vereinbarung im Mietvertrag vor.`,
    points: [
      `Wird nicht nach Verbrauch abgerechnet, darf der Mieter seinen Anteil um ${CUT} % kürzen.`,
      `Zähler nicht fernablesbar, obwohl sie es sein müssten, oder fehlende Verbrauchsinformation: Kürzung um ${REMOTE_CUT} %.`,
    ],
    example: `3.000 € Heizkosten, 70 % nach Verbrauch: 2.100 € nach den Messwerten, 900 € nach Wohnfläche. Wird nicht nach Verbrauch abgerechnet, etwa nur nach Fläche, darf der Mieter seinen Anteil um ${CUT} % kürzen.`,
    exampleMore: [
      `Unabhängig davon darf er um ${REMOTE_CUT} % kürzen, wenn Zähler nicht fernablesbar sind, obwohl sie es sein müssten (neue Geräte seit Dezember 2021, alle übrigen ab 2027), oder wenn die vorgeschriebenen Verbrauchsinformationen fehlen.`,
    ],
    norm: '§§ 1, 2, 5, 6a, 7, 8, 10, 11, 12 HeizkostenV',
    needed: `Bei einer Zentralheizung, bei Fernwärme und bei zentraler Warmwasserbereitung, nicht bei Etagenheizungen oder Gasthermen in der Wohnung (§ 1 Abs. 1 HeizkostenV), gleich wer den Gasvertrag hat. Mehr als ${SHARE.max} % nach Verbrauch, auch die ganze Verteilung nach Zählern, bleiben nur bestehen, wenn das rechtsgeschäftlich bestimmt ist, etwa im Mietvertrag vereinbart (§ 10 HeizkostenV). Im Haus mit höchstens zwei Wohnungen, von denen Sie eine selbst bewohnen, dürfen Sie mit dem Mieter etwas anderes vereinbaren, etwa eine Warmmiete; ohne solche Vereinbarung gilt die Verordnung auch dort. Wenige weitere Ausnahmen nennt § 11, etwa wenn die Messung unverhältnismäßig teuer wäre. Wärmepumpen sind seit Oktober 2024 nicht mehr ausgenommen. Nicht fernablesbare Zähler und Heizkostenverteiler müssen bis zum 31.12.2026 nachgerüstet oder getauscht sein; klären Sie das bitte mit Ihrem Messdienst. Ab dem Abrechnungsjahr 2027 erinnert Mietfuchs in der Abrechnung daran.`,
  },
  // Heizung PR 15 (#212). Leitsatz und Rn. 13 bis 15 von BGH, Urteil vom 03.06.2016, V ZR 166/15, am
  // 05.10.2026 und 09.10.2026 gelesen; BGH, Versäumnisurteil vom 20.02.2008, VIII ZR 27/07, Leitsatz c
  // und Gründe II.4 am 09.10.2026 gelesen (Volltext ohne Randnummern, deshalb ohne Randnummer zitiert).
  // Die Spannen der Literatur sind keine Rechtswerte und stehen nur hier (Entwurf 4.3 letzter Absatz);
  // law-literals.test.ts nennt sie als erlaubte Stellen. „oder höchstens 5 %“ bewusst so (P-K7).
  // Wärmepumpe und Stromheizung (R2-W1, R-W2): Der Strom zur Wärmeerzeugung steht in § 7 Abs. 2
  // HeizkostenV neben den Brennstoffen; das Herausrechnen aus dem Allgemeinstrom ist Auslegung. Pumpen und
  // Regelung über den Hauszähler bleiben Betriebsstrom (V ZR 166/15 Rn. 13).
  // #266: die Angabe an der Anlage und der Zwischenzähler (Rechtsprüfung des Plans, M-1; VIII ZR 27/07); die
  // Beschriftungen kommen aus shared/operatingPower.ts, damit Lexikon und Karte wortgleich sind.
  operatingPower: {
    topic: 'heating',
    title: 'Betriebsstrom der Heizung',
    short: 'Der Strom für Brenner, Umwälzpumpe und Regelung einer Zentralheizung gehört zu den Heiz- und Warmwasserkosten und wird mit ihnen nach der Heizkostenverordnung verteilt, nicht als Allgemeinstrom. Hat er keinen eigenen Stromvertrag, steckt er in der Stromrechnung des Hauses; dann ist er dort herauszurechnen und abzuziehen.',
    example: `Brenner 120 W an 6 Stunden am Tag, Umwälzpumpe 45 W und Regelung 5 W rund um die Uhr, an 220 Heiztagen: 158,4 + 237,6 + 26,4 = 422,4 kWh; bei 3.000 kWh für 1.050,00 € Stromrechnung sind das 147,84 €.`,
    exampleMore: [
      `Ausführlich: Brenner 120 W an 6 Stunden am Tag, Umwälzpumpe 45 W und Regelung 5 W rund um die Uhr, an 220 Heiztagen: 158,4 + 237,6 + 26,4 = 422,4 kWh.`,
      `Die Stromrechnung des Hauses nennt 3.000 kWh für 1.050,00 €; auf die Heizung entfallen 422,4 von 3.000 kWh, also 147,84 € (Anteil am Rechnungsbetrag einschließlich Grundpreis; das ist eine Festlegung im Schätzermessen, keine Vorgabe des Gesetzes).`,
      `Diese 147,84 € stehen als Betriebsstrom bei den Heizkosten und als Abzug beim Allgemeinstrom, und die Mieter zahlen den Strom nur einmal.`,
      `Für Wohnungseigentümer lässt der Bundesgerichtshof auch einen Bruchteil der Brennstoffkosten als Schätzgrundlage zu und nennt dazu Werte aus der Literatur (3–6 % Jennißen, 4–10 % Schmidt-Futterer/Lammel, 8–10 % Wall oder höchstens 5 % Gies), legt aber selbst keinen Wert fest.`,
      `Gemeint ist ein Bruchteil der Brennstoffkosten, nicht des Allgemeinstroms.`,
    ],
    norm: '§ 7 Abs. 2, § 8 Abs. 2 HeizkostenV; § 2 Nr. 4 Buchst. a, Nr. 5 Buchst. a und Nr. 11 BetrKV; BGH, Urteil vom 03.06.2016, V ZR 166/15; BGH, Versäumnisurteil vom 20.02.2008, VIII ZR 27/07 (Leitsatz c)',
    needed: `Ja, wenn der Strom der Heizung über den Zähler des Hauses läuft: Dann gehört sein Anteil zu den Heizkosten, oder Sie tragen ihn selbst; im Allgemeinstrom darf er nicht stehen. Ohne Zwischenzähler ist der Anteil zu schätzen; das hat der Bundesgerichtshof auch für Mietverhältnisse entschieden. Für Wohnungseigentümer hat der Bundesgerichtshof entschieden, dass die Wahl des Verfahrens in ihrem Ermessen liegt, solange es nicht offenkundig ungeeignet ist. Er nennt eine Berechnung aus dem Stromverbrauchswert der angeschlossenen Geräte und den Heiztagen sowie einen Bruchteil der Brennstoffkosten (BGH, Urteil vom 03.06.2016, V ZR 166/15, Rn. 14). Dass Sie als Vermieter dieselbe Wahl haben, ist eine Auslegung von Mietfuchs; entschieden ist für Mietverhältnisse, dass Sie schätzen dürfen und die Grundlagen offenlegen müssen. Die Karte „Betriebsstrom“ rechnet nach Leistung und Heiztagen, nimmt den Zwischenzähler oder Ihren selbst geschätzten Betrag; einen Prozentsatz gibt Mietfuchs nicht vor. Bewahren Sie die Angaben auf: Bestreitet ein Mieter den Betrag, müssen Sie die Grundlagen Ihrer Schätzung darlegen (BGH, Versäumnisurteil vom 20.02.2008, VIII ZR 27/07, Leitsatz c). Mietfuchs speichert sie an beiden Positionen und an der Heizanlage: Öffnen Sie die Karte für eine gebuchte Heizperiode, stehen Ihre Angaben wieder darin, und ein erneutes Buchen ändert Betriebsstrom und Abzug, statt sie ein zweites Mal anzulegen. In der nächsten Heizperiode sind die Geräte schon eingetragen; neu kommen nur die Heiztage. Bei einer Wärmepumpe oder Stromheizung gehört der Strom, den Wärmepumpe oder Elektrokessel zur Wärmeerzeugung verbrauchen, zu den Heizkosten, aber nicht als Betriebsstrom (§ 7 Abs. 2 HeizkostenV: „Kosten des zur Wärmeerzeugung verbrauchten Stroms“); läuft er über den Zähler des Hauses, ist auch er beim Allgemeinstrom herauszurechnen (Auslegung von Mietfuchs; entschieden hat der Bundesgerichtshof es für den Betriebsstrom). Laufen dort Umwälzpumpen oder Regelung über den Stromzähler des Hauses, ist deren Strom Betriebsstrom und beim Allgemeinstrom abzuziehen (§ 7 Abs. 2, § 8 Abs. 2 HeizkostenV). Bei Fernwärme gilt dasselbe für Pumpen und Regelung der Hausanlage (§ 7 Abs. 4, § 8 Abs. 4 HeizkostenV). Ein Zwischenzähler hinter dem Stromzähler des Hauses ist kein eigener Stromvertrag: Sein Strom steckt in der Stromrechnung des Hauses und ist beim Allgemeinstrom abzuziehen; der Zwischenzähler erspart nur das Schätzen. Mietfuchs weist auf der Abrechnung darauf hin, wenn eine Zentralheizung mit Brenner keinen Betriebsstrom hat und beim Allgemeinstrom nichts abgezogen ist. Wie der Betriebsstrom erfasst ist, geben Sie auf der Seite Heizkosten an („${OPERATING_POWER_HANDLING_QUESTION}“). Ohne diese Angabe schweigt der Hinweis, sobald für die Anlage irgendeine Heizposition mit dem Teil „Betrieb“ erfasst ist, auch wenn es nur die Wartung ist. Mit „${OPERATING_POWER_HANDLING_LABELS.deducted}“ kommt er, wenn der Abzug fehlt, auch wenn die Wartung erfasst ist; mit „${OPERATING_POWER_HANDLING_LABELS.ownMeter}“ kommt er, wenn keine Heizposition „Betrieb“ erfasst ist; mit „${OPERATING_POWER_HANDLING_LABELS.landlordPays}“ schweigt er. Der Hinweis schweigt auch bei Fernwärme und bei Wärmelieferung durch einen Contractor sowie bei einer Heizung mit Messdienst, denn dort steckt der Betriebsstrom meist im Preis des Lieferanten oder in den Beträgen des Messdienstes. Laufen Pumpen oder Regelung der Hausanlage über den Stromzähler des Hauses, gehört ihr Strom zu den Kosten der Hausanlage (§ 7 Abs. 4, § 8 Abs. 4 HeizkostenV) und ist beim Allgemeinstrom abzuziehen. Bei einer Wärmepumpe oder einem Elektrokessel weist Mietfuchs darauf hin, wenn keine Rechnung über deren Strom erfasst ist und beim Allgemeinstrom nichts abgezogen ist. Tragen Sie den Betriebsstrom selbst, mindert der Abzug nur die Abrechnung an die Mieter: Bezahlt haben Sie die ganze Stromrechnung, und sie gehört zu Ihren Werbungskosten, soweit Sie das Haus vermieten (§ 9 Abs. 1 Satz 1 EStG). Die Steuerübersicht rechnet das von selbst, in der Zeile „Betriebsstrom der Heizung“. Der Abzug zählt dort im Jahr, in dem Sie die Stromrechnung bezahlt haben, denn er teilt nur die Rechnung auf; das gilt auch, wenn der Betriebsstrom bei den Heizkosten in einem anderen Jahr steht. Heizt eine Anlage mit Messdienst, geben Sie am Abzug an, ob der Betrag dem Messdienst als Betriebsstrom gemeldet ist (dann steckt er in dessen Beträgen) oder ob Sie ihn selbst tragen; nur im zweiten Fall rechnet die Steuerübersicht ihn hinzu.`,
  },
  heatingSystem: {
    topic: 'heating',
    title: 'Heizanlage',
    short: 'Die Anlage, die das Haus mit Wärme und meist auch mit Warmwasser versorgt, etwa ein Gaskessel im Keller, eine Wärmepumpe oder der Anschluss an die Fernwärme. An der Heizanlage sagen Sie Mietfuchs, womit geheizt wird, wer die Heizkostenabrechnung erstellt und welche Wohnungen angeschlossen sind.',
    example: 'Ein Haus mit drei Wohnungen und Gaszentralheizung, abgerechnet vom Messdienst: Sie legen eine Heizanlage „Gas“ an und übernehmen die 3.600 € der Messdienstabrechnung wie bisher als Einzelbeträge, etwa 1.400 €, 1.200 € und 1.000 €. An diesen Beträgen ändert die Heizanlage nichts.',
    norm: '§ 1 HeizkostenV',
    needed: 'Nicht nötig, solange Sie die Heizkosten wie bisher erfassen. Mit den Angaben an der Heizanlage kann Mietfuchs sagen, ob Mieter wegen nicht fernablesbarer Geräte kürzen dürfen, und später die CO₂-Kosten und eine eigene Heizkostenabrechnung rechnen. Hat jede Wohnung eine eigene Heizung mit eigenem Vertrag des Mieters, gibt es keine Heizanlage des Hauses.',
  },
  heatCostAllocator: {
    topic: 'heating',
    title: 'Heizkostenverteiler',
    short: `Ein kleines Gerät am Heizkörper, das anzeigt, wie viel dieser Heizkörper im Verhältnis zu den übrigen geheizt hat. Seine Werte sind keine Kilowattstunden, sondern Einheiten, die erst mit den Werten aller Geräte des Hauses etwas bedeuten.`,
    points: [
      `Nicht fernablesbar, obwohl es das sein müsste: Mieter darf seinen Heizkostenanteil um ${REMOTE_CUT} % kürzen.`,
    ],
    more: [
      { heading: `Einheitsskala und Produktskala`, text: `Bei der Einheitsskala wird der Ablesewert mit dem Bewertungsfaktor des Heizkörpers malgenommen; die Abrechnung nennt den Faktor, damit der Mieter sie nachprüfen kann, so machen es die Messdienste. Bei der Produktskala ist er schon eingerechnet.` },
      { heading: `Elektronische Geräte und Fernablesung`, text: `Elektronische Geräte setzen am Stichtag auf null und speichern den Wert des Stichtags. Geräte, die nach dem ${NEW_DEVICES_AFTER} eingebaut wurden, müssen aus der Ferne ablesbar sein, alle übrigen ab dem ${RETROFIT_FROM}.` },
    ],
    example: `Wohnzimmer: Einheitsskala ${hcaDe(HCA.livingRaw)} × Bewertungsfaktor ${hcaDe(HCA.livingFactor)} = ${hcaDe(HCA_LIVING)} Einheiten, Bad: ${hcaDe(HCA.bathRaw)} × ${hcaDe(HCA.bathFactor)} = ${hcaDe(HCA_BATH)}. Die Wohnung hat damit ${hcaDe(HCA_FLAT)} von ${hcaDe(HCA.houseUnits)} Einheiten des Hauses, also ein Zehntel der Kosten nach Verbrauch, bei ${hcaDe(HCA.consumptionEuro)} € also ${hcaDe((HCA.consumptionEuro * HCA_FLAT) / HCA.houseUnits)} €.`,
    exampleMore: [
      `Ausführlich: Im Wohnzimmer zeigt ein Verteiler mit Einheitsskala ${hcaDe(HCA.livingRaw)}, sein Bewertungsfaktor ist ${hcaDe(HCA.livingFactor)}: das sind ${hcaDe(HCA_LIVING)} Einheiten. Im Bad zeigt einer ${hcaDe(HCA.bathRaw)} bei Faktor ${hcaDe(HCA.bathFactor)}: ${hcaDe(HCA_BATH)} Einheiten.`,
      `Die Wohnung hat damit ${hcaDe(HCA_FLAT)} von ${hcaDe(HCA.houseUnits)} Einheiten des Hauses, also ein Zehntel der Kosten nach Verbrauch, bei ${hcaDe(HCA.consumptionEuro)} € also ${hcaDe((HCA.consumptionEuro * HCA_FLAT) / HCA.houseUnits)} €.`,
      `Ist das Gerät nicht fernablesbar, obwohl es das sein müsste, darf der Mieter seinen Anteil an den Heizkosten um ${REMOTE_CUT} % kürzen.`,
    ],
    norm: '§§ 5, 12 HeizkostenV',
    needed:
      'Wenn Ihr Haus Heizkostenverteiler hat. Rechnet ein Messdienst ab, übernehmen Sie seine Beträge als Einzelbeträge. ' +
      'Rechnen Sie selbst ab und lesen elektronische Geräte selbst ab, tragen Sie an jedem Gerät Skala und Bewertungsfaktor ein, und zum Stichtag den Stichtagswert laut Anzeige. Skala und Faktor finden Sie in der Geräteliste des Messdienstes oder in den Unterlagen des Herstellers. Ein Gerät mit anderem Faktor ist ein neues Gerät. ' +
      'Verwenden dürfen Sie nur Geräte, deren Eignung eine sachverständige Stelle bestätigt hat (§ 5 Abs. 1 Satz 2 HeizkostenV); der Faktor hängt am Heizkörper und ist fachgerecht zu ermitteln, etwa vom Messdienst. ' +
      'Verdunster wertet Mietfuchs nicht selbst aus; übernehmen Sie dafür die Werte des Ablesedienstes je Wohnung und Nutzungszeitraum. ' +
      'Wechseln Sie bei der eigenen Heizkostenabrechnung die Erfassung, etwa zu den Werten eines Ablesedienstes, klicken Sie in den Stammdaten in der Karte „Heizung“ auf „Erfassung ändern“; die neue Erfassung gilt ab dem Beginn der gewählten Heizperiode, der Anteil nach Verbrauch bleibt. ' +
      `Eine Zwischenablesung bei Verdunstern empfiehlt die Arbeitsgemeinschaft Heiz- und Wasserkostenverteilung in der Regel nur, wenn seit der Hauptablesung ${EVAPORATOR.min} bis ${EVAPORATOR.max} ‰ der Gradtagszahlen vergangen sind. Verdunster lassen sich nicht aus der Ferne ablesen; nicht fernablesbare Geräte müssen bis zum ${germanDate(dayBeforeIso(onlyVersion(hkvRemoteReadingRetrofit).validFrom ?? ''))} ersetzt oder nachgerüstet sein. ` +
      'Tragen Sie am Zähler ein, ob das Gerät fernablesbar ist und wann es eingebaut wurde; dann sagt die Abrechnung, ob Mieter kürzen dürfen.',
  },
  serviceReading: {
    topic: 'heating',
    title: 'Ablesedienst',
    short: 'Ein Unternehmen, das die Geräte in den Wohnungen abliest und Ihnen die Werte je Wohnung und Nutzungszeitraum nennt, ohne selbst die Heizkosten abzurechnen. Bei Heizkostenverteilern nennt es bewertete Einheiten, also die Summe nach den Bewertungsfaktoren der Heizkörper.',
    example: 'Der Dienst meldet für Wohnung A vom 01.01. bis 30.09. 340 Einheiten und für den Nachmieter vom 01.10. bis 31.12. 100 Einheiten. Sie tragen beide Zeilen ein; Mietfuchs verteilt die Kosten nach Verbrauch nach diesen Einheiten.',
    norm: '§§ 5, 6 HeizkostenV',
    needed: 'Wenn ein Dienst Ihre Geräte abliest, Sie die Heizkosten aber selbst abrechnen. Rechnet der Dienst auch ab, übernehmen Sie seine Beträge als Einzelbeträge.',
  },
  evaporator: {
    topic: 'heating',
    title: 'Verdunster',
    short: 'Ein älterer Heizkostenverteiler mit einer Flüssigkeit in einem Glasröhrchen, die je nach Wärme des Heizkörpers verdunstet. Der Ablesedienst tauscht das Röhrchen jährlich und wertet es aus; Mietfuchs übernimmt seine Werte. Verdunster lassen sich nicht aus der Ferne ablesen.',
    example: `Ein Verdunster zeigt am Stichtag 12 Striche; der Ablesedienst rechnet sie mit dem Bewertungsfaktor des Heizkörpers in Einheiten um und nennt Ihnen die Summe je Wohnung. Ist er nicht bis zum ${germanDate(dayBeforeIso(onlyVersion(hkvRemoteReadingRetrofit).validFrom ?? ''))} durch ein fernablesbares Gerät ersetzt, darf der Mieter um ${REMOTE_CUT} % kürzen.`,
    norm: '§ 5 Abs. 3, § 12 Abs. 1 Satz 2 HeizkostenV',
    needed: `Wenn Ihr Haus noch Verdunster hat. Eine Zwischenablesung empfiehlt die Arbeitsgemeinschaft Heiz- und Wasserkostenverteilung in der Regel nur, wenn seit der Hauptablesung ${EVAPORATOR.min} bis ${EVAPORATOR.max} ‰ der Gradtagszahlen vergangen sind; sonst wird nach Gradtagen geteilt.`,
  },
  co2Split: {
    topic: 'co2',
    title: 'CO₂-Kostenaufteilung',
    short: 'Seit 2023 tragen Vermieter einen Teil der CO₂-Kosten der Heizung, und zwar umso mehr, je mehr CO₂ das Gebäude je Quadratmeter Wohnfläche ausstößt. Die Heizkostenabrechnung muss den Anteil des Mieters, die Einstufung des Gebäudes und die Berechnungsgrundlagen ausweisen.',
    points: [
      `Fehlt die Aufteilung in der Heizkostenabrechnung, darf jeder Mieter seinen Heizkostenanteil um ${CO2_CUT} % kürzen.`,
    ],
    example: `600 € CO₂-Kosten in der Gasrechnung, 24.105,6 kg CO₂ bei 600 m² Wohnfläche: 40,2 kg je m², Stufe ${B1.range}. Der Vermieter trägt ${B1.percent} % der CO₂-Kosten, also ${(600 * B1.percent) / 100} €, die Mieter tragen ${600 - (600 * B1.percent) / 100} €.`,
    norm: '§§ 5, 7 CO2KostAufG',
    needed: `Ja, wenn Sie mit Gas, Heizöl, Flüssiggas oder Kohle heizen oder Ihr Wärmelieferant CO₂-Kosten ausweist, für jeden Abrechnungszeitraum, der am oder nach dem ${CO2_FROM} beginnt. Rechnet ein Messdienst oder die Gemeinschaft ab, übernehmen Sie deren Angaben auf der Seite Heizkosten. Hat der Messdienst Ihren Anteil vor der Verteilung abgezogen (Abzugszeile), können Sie statt der Angaben ${enclosedWay()} wählen: Mietfuchs prüft und bucht dann nichts, und die Abrechnung des Mieters verweist auf die beiliegende Heizkostenabrechnung des Messdienstes. Der Ausweis bleibt Ihre Pflicht (§ 7 Abs. 3 CO2KostAufG); ob der Verweis auf die beiliegende Abrechnung dafür genügt, ist nicht entschieden. Weist die Abrechnung Ihren Anteil nur aus, gibt es diese Wahl nicht, denn dann muss Mietfuchs ihn abziehen, sonst tragen die Mieter ihn mit. Für die Steuer kennt Mietfuchs Ihren Anteil bei beiliegender Abrechnung nicht als eigenen Posten: Wer ihn als Werbungskosten ansetzen will, nimmt als Betrag der Position die Summe aller Nutzer plus diesen Anteil. ${ENCLOSED_SELF_USED}`,
  },
  co2Stage: {
    topic: 'co2',
    title: 'Einstufung (CO₂-Stufe)',
    short: `Der CO₂-Ausstoß des Gebäudes in Kilogramm je Quadratmeter Wohnfläche und Jahr, auf ${CO2_DECIMALS === 1 ? 'eine Nachkommastelle' : `${CO2_DECIMALS} Nachkommastellen`} gerundet, ordnet das Gebäude einer von ${STAGES.length} Stufen zu. Die Stufe sagt, welchen Anteil der CO₂-Kosten der Vermieter trägt: von ${FIRST.landlordPercent} % unter ${SECOND.from} kg bis ${LAST.landlordPercent} % ab ${LAST.from} kg.`,
    example: `24.105,6 kg CO₂ bei 600 m² ergeben 40,176 kg je m², gerundet 40,2: Stufe ${B1.range}, der Vermieter trägt ${B1.percent} %. Ist ein Abrechnungszeitraum von unter einem Jahr vereinbart, werden die Grenzen der Tabelle anteilig gekürzt.`,
    norm: '§ 5 Abs. 1 und 2, Anlage CO2KostAufG',
    needed: 'Nur zum Prüfen: Die Stufe steht in der Abrechnung des Messdienstes. Mietfuchs ordnet den Wert nach und meldet, wenn der Anteil des Vermieters nicht zur Tabelle passt.',
  },
  co2Area: {
    topic: 'co2',
    title: 'Fläche der CO₂-Einstufung',
    short: 'Die Wohnfläche, durch die der CO₂-Ausstoß des Gebäudes geteilt wird. Das Gesetz sagt nicht, nach welcher Berechnung sie zu bestimmen ist; Mietfuchs nimmt im Zweifel die Fläche aus der Abrechnung des Messdienstes, damit beide Angaben übereinstimmen. Bei Etagenheizungen, deren Gasvertrag der Vermieter hat, zählt die Gesamtwohnfläche der vermieteten Wohnungen mit eigener Heizung (§ 5 Abs. 1 Satz 2 CO2KostAufG).',
    example: '5.421 kg CO₂ bei 200,6 m² laut Messdienst ergeben 27,02 kg je m², gerundet 27,0.',
    norm: '§ 5 Abs. 1 CO2KostAufG',
    needed: 'Nur, wenn Sie die Einstufung prüfen oder die Fläche des Messdienstes von Ihrer abweicht.',
  },
  serviceUnits: {
    topic: 'heating',
    title: 'Nutzeinheit',
    short: 'Jede Wohnung oder sonstige Einheit, die der Messdienst in seiner Heizkostenabrechnung einzeln abrechnet, auch eine leerstehende und Ihre eigene. Die Zahl steht in der Abrechnung, meist in der Kostenaufstellung oder auf dem Deckblatt.',
    example: `Ein Haus mit vier Wohnungen, eine davon steht leer: Der Messdienst rechnet vier Nutzeinheiten ab. In der Probe darf die Summe der eingetragenen Beträge wegen der Rundung je Nutzeinheit um bis zu 4 · 2 ct = 8 ct über der gedruckten Summe liegen.`,
    exampleMore: [
      `Ausführlich: Ein Haus mit vier Wohnungen, eine davon steht leer: Der Messdienst rechnet vier Nutzeinheiten ab.`,
      `Für die Probe in der Karte „CO₂-Kosten“ darf die Summe der eingetragenen Beträge wegen der Rundung je Nutzeinheit um bis zu 4 · 2 ct = 8 ct über der gedruckten Summe liegen.`,
    ],
    needed: 'Nur für die Probe der CO₂-Angaben auf der Seite Heizkosten.',
  },
  co2Deducted: {
    topic: 'co2',
    title: 'Abzugszeile (Vorwegabzug)',
    short: 'Manche Messdienste ziehen den CO₂-Anteil des Vermieters schon in der Kostenaufstellung ab, mit einer Zeile wie „Abzüglich CO₂-Kosten Vermieter“. Die Beträge der Mieter sind dann schon entlastet, und bezahlt haben Sie die Summe der Nutzerkosten plus diesen Anteil.',
    example: `Die Kostenaufstellung nennt „Anlieferung Brennstoff“ 3.540,00 €, darunter „Abzüglich CO₂-Kosten Vermieter“ 87,50 €, und verteilt 3.452,50 €; bezahlt haben Sie 3.845,51 € + 87,50 € = 3.933,01 €, und das ist der Betrag Ihrer Position.`,
    exampleMore: [
      `Ausführlich: Die Kostenaufstellung nennt „Anlieferung Brennstoff“ 3.540,00 €, darunter „Abzüglich CO₂-Kosten Vermieter“ 87,50 €, und verteilt 3.452,50 €.`,
      `Zusammen mit Strom, Wartung und Messdienstkosten ergeben die Kosten aller Nutzer 3.845,51 €; bezahlt haben Sie 3.845,51 € + 87,50 € = 3.933,01 €, und das ist der Betrag Ihrer Position.`,
    ],
    norm: '§ 7 Abs. 1 CO2KostAufG',
    needed: 'Ja, wenn Ihre Abrechnung eine solche Zeile hat: Dann beantworten Sie die Frage in der Karte „CO₂-Kosten“ auf der Seite Heizkosten mit „Ja“.',
  },
  // Heizung PR 18 (#215). Wortlaut §§ 5a–5d, 6 Abs. 1, 7 Abs. 5 CO2KostAufG und § 43 GModG am 11.10.2026 gelesen.
  // Die Ausnahme nach § 5d Abs. 3 im Wortlaut der Gegenprüfung (M9), das Gebiet statt der Gemeinde (S9), die
  // Mitteilung als Auslegung (S12), die Kündigungssperrfrist (K4) und die Höhe der Kürzung (K8).
  co2HalfSplit: {
    topic: 'co2',
    title: 'Hälftige Teilung ab 2028 (§ 5a CO2KostAufG)',
    short: `Bei einer Gas-, Öl- oder Flüssiggasheizung, die nach dem ${germanDate(HEATING43.installedAfter)} in ein bestehendes Haus eingebaut wurde, tragen Sie ab dem ${germanDate(halfSplitFirstDay())} die Hälfte der Gasnetzentgelte und der CO₂-Kosten statt eines Anteils nach Stufen.`,
    points: [
      `Ziehen Sie Ihren Anteil nicht ab, darf jeder Mieter seinen Heizkostenanteil um ${CO2_CUT} % kürzen.`,
    ],
    more: [
      `Ab dem ${germanDate(halfSplitBioFirstDay())} tragen Sie auch die Hälfte der Kosten des vorgeschriebenen Anteils an Biobrennstoff (höchstens für ${(HALF.bioCapPermille ?? 0) / 10} % des Brennstoffs).`,
      `Abziehen müssen Sie Ihren Anteil in der Heizkostenabrechnung; sonst darf jeder Mieter seinen Anteil an den Heizkosten um ${CO2_CUT} % kürzen (§ 7 Abs. 5 Satz 3, Abs. 4 CO2KostAufG).`,
    ],
    example: `Heizperiode 01.05.2027–30.04.2028, Stufe 40 %, CO₂-Kosten 600 €; nach der Gradtagstabelle fallen 530 ‰ ab dem 01.01.2028 an. Sie tragen 0,47 × 600 € × 40 % + 0,53 × 600 € × 50 % = 271,80 €.`,
    exampleMore: [
      `Netzentgelte 2028 von 300,00 €: davon tragen Sie 150,00 €.`,
    ],
    norm: '§§ 5a, 5b, 5d, § 6 Abs. 1 Satz 2, § 7 Abs. 5 CO2KostAufG; § 43 Abs. 1, 7 GModG',
    needed: `Nur bei einer Heizung nach § 43 Abs. 1 GModG und Abrechnungen mit Tagen ab ${halfSplitFirstDay().slice(0, 4)}. Tragen Sie dann den Tag des Einbaus an der Heizung ein und bei jeder Gasrechnung die Netzentgelte. ` +
      'Ausnahmen: Nach einem Notfalleinbau ruht die Teilung zeitweise (§ 5a Abs. 4). ' +
      `In einem Gebäude mit höchstens ${TWO.maxDwellings} Wohnungen, von denen Sie eine selbst bewohnen und die beide über eine gemeinsame Heizung versorgt werden (§ 5d Abs. 3 CO2KostAufG), gilt weiter das Stufenmodell, ` +
      'wenn Sie das dem Mieter in Textform mitgeteilt haben (bei Abschluss des Mietvertrags; bestand der Vertrag schon, bevor die Voraussetzungen eintraten, genügt nach der Begründung in der Regel die Mitteilung mit der Abrechnung; dass die Mitteilung auch für diese Ausnahme nötig ist, ist eine Auslegung, Mietfuchs verlangt sie, damit Sie sicher gehen) ' +
      'und das Gebäude in keinem Gebiet liegt, das eine Verordnung zur Mietpreisbremse (§ 556d BGB), zur Kappungsgrenze (§ 558 Abs. 3 BGB) oder zur Kündigungssperrfrist (§ 577a Abs. 2 BGB) bestimmt; manche Verordnungen nennen nur Teile einer Gemeinde. ' +
      'Einen Härtefall nach § 5d Abs. 1 rechnet Mietfuchs nicht. ' +
      `Biobrennstoff aus einem Vorrat (Heizöl, Flüssiggas im Tank) und die Grenze von ${(HALF.bioCapPermille ?? 0) / 10} % ab ${(bioCapFrom() ?? '').slice(0, 4)} rechnet Mietfuchs noch nicht (#227); die Abrechnung sagt dann, was Sie selbst ermitteln müssen.`,
  },
  // UI-Durchsicht M2: Die Frage am Objekt öffnete vorher die lange Erklärung zur hälftigen Teilung.
  tightMarket: {
    topic: 'tenants',
    title: 'Angespannter Wohnungsmarkt',
    short: 'Ein Gebiet, das eine Verordnung der Landesregierung bestimmt, etwa zur Mietpreisbremse (§ 556d BGB), zur Kappungsgrenze (§ 558 Abs. 3 BGB) oder zur Kündigungssperrfrist (§ 577a Abs. 2 BGB). Manche Verordnungen nennen nur Teile einer Gemeinde, und sie gelten befristet.',
    example: `Zweifamilienhaus, Gasheizung (§ 43 GModG), CO₂-Kosten 600 €, Stufe 40 %: Liegt es in keinem solchen Gebiet und ist das in Textform mitgeteilt, tragen Sie 600 € × 40 % = 240,00 €, in einem solchen Gebiet 600 € × ${(HALF.co2Permille ?? 0) / 10} % = ${deEuro(600 * (HALF.co2Permille ?? 0) / 10)} €.`,
    exampleMore: [
      `Ausführlich: Zweifamilienhaus, eine Wohnung bewohnen Sie selbst, beide hängen an derselben Gasheizung nach § 43 GModG; CO₂-Kosten eines Jahres ab ${halfSplitFirstDay().slice(0, 4)} von 600 €, Stufe 40 %.`,
      `Liegt das Haus in keinem solchen Gebiet und haben Sie das dem Mieter in Textform mitgeteilt, tragen Sie nach Stufen 600 € × 40 % = 240,00 €.`,
      `Liegt es in einem solchen Gebiet, gilt die hälftige Teilung: 600 € × ${(HALF.co2Permille ?? 0) / 10} % = ${deEuro(600 * (HALF.co2Permille ?? 0) / 10)} €.`,
    ],
    norm: '§ 556d Abs. 2, § 558 Abs. 3, § 577a Abs. 2 BGB; § 5d Abs. 3 CO2KostAufG; § 43 GModG',
    needed: `Nur bei einer Heizung nach § 43 GModG in einem Haus mit höchstens ${TWO.maxDwellings} Wohnungen, von denen Sie eine selbst bewohnen und die beide über eine gemeinsame Heizung versorgt werden (§ 5d Abs. 3 CO2KostAufG). Dort entscheidet die Antwort, ob für die CO₂-Kosten die hälftige Teilung gilt oder weiter das Stufenmodell. Sonst braucht Mietfuchs die Angabe nicht.`,
  },
  // Heizung PR 19 (#97). Wortlaut § 2 Abs. 7, § 5 Abs. 3, § 6 Abs. 2, 3, § 8 Abs. 2, § 9 CO2KostAufG am 12.10.2026
  // gelesen; Prüfung S2 und K3, Gegenprüfung M1 (auch die zentrale Heizung mit Brennstoffvertrag beim Mieter).
  co2Refund: {
    topic: 'co2',
    title: 'CO₂-Erstattung, wenn der Mieter selbst heizt',
    short: `Hat der Mieter einen eigenen Vertrag für Gas oder Öl, etwa für eine Gastherme in der Wohnung oder eine zentrale Heizung, deren Brennstoff er selbst bezieht, trägt er die CO₂-Kosten zunächst selbst.`,
    more: [
      `Den Anteil, den nach dem Stufenmodell der Vermieter trüge, kann er binnen ${SELF.claimMonths} Monaten nach der Abrechnung seines Lieferanten in Textform von Ihnen verlangen; bei einer Heizung nach § 43 GModG ab ${halfSplitFirstDay().slice(0, 4)} die Hälfte der CO₂-Kosten und der Gasnetzentgelte.`,
    ],
    example: `Gasrechnung 2025 des Mieters: 2.400 kg CO₂, Wohnung 80 m², also 30,0 kg je m² und Jahr; das ist die Stufe, in der der Vermieter 40 % trägt. CO₂-Kosten 600 €: Sie erstatten 240,00 €.`,
    exampleMore: [
      `Kocht der Mieter auch auf einem eigenen Gasherd, den er selbst angeschafft hat, sind es 228,00 €; ein mitvermieteter Herd kürzt nichts.`,
    ],
    norm: '§ 2 Abs. 7, § 5 Abs. 3, § 6 Abs. 2, § 6 Abs. 3, § 8 Abs. 2, § 9 CO2KostAufG',
    needed: `Nur wenn ein Mieter selbst heizt und den Anspruch anzeigt. Stellen Sie sein Mietverhältnis dann in den Stammdaten unter Heizung auf „Mieter heizt selbst“ und erfassen Sie die Anzeige auf der Seite Kosten unter „CO₂-Erstattung“. ` +
      `Ist mit ihm eine Vorauszahlung auf Betriebskosten vereinbart, können Sie den Betrag in der nächsten Abrechnung nach der Anzeige verrechnen; sonst zahlen Sie spätestens ${SELF.refundMonths} Monate nach der Anzeige aus und tragen den Tag der Auszahlung an der Erstattung ein; die Steuerübersicht führt sie dann im Jahr der Auszahlung als Werbungskosten. ` +
      `Nutzt der Mieter den Brennstoff auch gewerblich, besteht der Anspruch nur, wenn der Wärmeverbrauch getrennt gemessen und nachgewiesen ist; im Nichtwohngebäude sind es ${SELF.nonResidentialPermille / 10} % (§ 8 Abs. 2). ` +
      `Auf den Anspruch müssen Sie den Mieter bei Abschluss eines Mietvertrags ab dem ${germanDate(halfSplitEnactedOn())} und beim Einbau einer Heizung nach § 43 GModG in Textform hinweisen, ebenso auf die Pflicht nach § 43 Abs. 1 GModG (§ 6 Abs. 2 Satz 6). Im Nichtwohngebäude besteht der Anspruch auch, wenn der Mieter nur sein Warmwasser selbst bereitet (§ 8 Abs. 2: „mit Wärme oder Warmwasser“); das bildet Mietfuchs nicht ab. ` +
      'In Gebäuden, für die § 11 der Heizkostenverordnung gilt, ist das CO2KostAufG nicht anzuwenden, wenn keine Abrechnung der Heizkosten vereinbart ist (§ 2 Abs. 7); Mietfuchs rechnet damit nichts.',
  },
  hotWaterShare: {
    topic: 'heating',
    title: 'Warmwasseranteil',
    short: `Bereitet die Heizung auch das Warmwasser, wird ein Teil ihrer Kosten dem Warmwasser zugerechnet. Die Wärme dafür ist mit einem Wärmezähler zu messen.`,
    more: [
      `Die Formel nach dem Warmwasserverbrauch ist nur erlaubt, wenn das Messen nur mit unzumutbar hohem Aufwand möglich wäre; die Formel nach der Wohnfläche nur, wenn weder die Wärmemenge noch das Volumen des verbrauchten Warmwassers gemessen werden kann.`,
      `Wird Brennstoff in Litern, Kilogramm oder Kubikmetern abgerechnet, gilt der Heizwert laut Rechnung; die Werte der Heizkostenverordnung nur, wenn die Rechnung keinen nennt, und nur bei Heizkesseln.`,
    ],
    example: `Ein Haus mit ${dhwDe(DHW_EXAMPLE.areaM2)} m² heizt mit Erdgas, abgerechnet nach Brennwert: ${dhwDe(DHW_EXAMPLE.gasKwh)} kWh. Verbraucht wurden ${dhwDe(DHW_EXAMPLE.volumeM3)} m³ Warmwasser zu ${dhwDe(DHW_EXAMPLE.tempC)} °C. Aus dem Volumen: Q = ${dhwDe(DHW_VOLUME.effort, 1)} · ${dhwDe(DHW_EXAMPLE.volumeM3)} · (${dhwDe(DHW_EXAMPLE.tempC)} − ${dhwDe(DHW_VOLUME.coldWaterC)}) = ${dhwDe(DHW_Q_VOLUME)} kWh, wegen der Abrechnung nach Brennwert mal ${dhwDe(DHW_FACTORS.gasCalorific, 2)} = ${dhwDe(DHW_Q_VOLUME * DHW_FACTORS.gasCalorific)} kWh, Anteil ${dhwPct(DHW_Q_VOLUME * DHW_FACTORS.gasCalorific, DHW_EXAMPLE.gasKwh)}.`,
    exampleMore: [
      `Aus der Fläche: ${dhwDe(DHW_AREA.kwhPerM2)} · ${dhwDe(DHW_EXAMPLE.areaM2)} = ${dhwDe(DHW_Q_AREA)} kWh, mal ${dhwDe(DHW_FACTORS.gasCalorific, 2)} = ${dhwDe(DHW_Q_AREA * DHW_FACTORS.gasCalorific)} kWh, Anteil ${dhwPct(DHW_Q_AREA * DHW_FACTORS.gasCalorific, DHW_EXAMPLE.gasKwh)}.`,
      `Zeigt der Wärmezähler am Warmwasserspeicher ${dhwDe(DHW_EXAMPLE.measuredKwh)} kWh, gilt der Faktor nach dem Wortlaut nur für die Formeln: ${dhwDe(DHW_EXAMPLE.measuredKwh)} / ${dhwDe(DHW_EXAMPLE.gasKwh)} = ${dhwPct(DHW_EXAMPLE.measuredKwh, DHW_EXAMPLE.gasKwh)}.`,
      `Wer die gemessene Wärme wie einen Formelwert auf den Brennwert umrechnet, käme auf ${dhwDe(DHW_EXAMPLE.measuredKwh)} · ${dhwDe(DHW_FACTORS.gasCalorific, 2)} / ${dhwDe(DHW_EXAMPLE.gasKwh)} = ${dhwPct(DHW_EXAMPLE.measuredKwh * DHW_FACTORS.gasCalorific, DHW_EXAMPLE.gasKwh)}; welche Lesart die technische Regel meint, ist nicht geklärt (⟨Norm offen: VDI 2077⟩), Mietfuchs rechnet nach dem Wortlaut.`,
      `Wird ohne zulässigen Grund nach einer Formel abgerechnet, obwohl sich die Wärme ohne unzumutbaren Aufwand messen ließ, darf ein Mieter mit ${dhwDe(DHW_EXAMPLE.shareEuro)} € Heiz- und Warmwasserkosten seinen Anteil um ${CUT} % kürzen, also um ${dhwDe((DHW_EXAMPLE.shareEuro * CUT) / 100)} €.`,
    ],
    norm: '§ 9 Abs. 2 und 3, § 9b Abs. 2, § 12 Abs. 1 Satz 1 HeizkostenV; BGH, Urteil vom 12.01.2022, VIII ZR 151/20',
    needed:
      'Wenn Ihre Heizung auch das Warmwasser bereitet. Rechnet ein Messdienst ab und sagt seine Abrechnung, dass die Wärme für das Warmwasser nach einer Formel bestimmt wurde, tragen Sie das auf der Seite Heizkosten ein. ' +
      'Rechnen Sie selbst ab, misst ein Wärmezähler am Warmwasserspeicher die Wärme; ist keiner da, tragen Sie dort das Warmwasser in m³ und seine Temperatur ein, und nur wenn auch das nicht gemessen wird, rechnet Mietfuchs mit der Wohnfläche. ' +
      'Ist die Heizperiode kürzer als ein Jahr, kürzt Mietfuchs den Jahreswert der Flächenformel nach Tagen, so wie die Verordnung Warmwasserkosten beim Nutzerwechsel zeitanteilig teilt (§ 9b Abs. 2 HeizkostenV); eine ausdrückliche Regel dafür gibt es nicht.',
  },
  // Heizung PR 11 (Durchsicht von #240, Recht-I3): wonach die Gasrechnung die Kilowattstunden berechnet.
  gasCalorificBasis: {
    topic: 'heating',
    title: 'Brennwert und Heizwert (Gas)',
    short: `Gas wird in Kubikmetern gemessen und in Kilowattstunden abgerechnet. Für die Umrechnung nimmt der Versorger meist den Brennwert, der die Wärme im Wasserdampf der Abgase mitzählt, seltener den Heizwert, der sie nicht mitzählt. Welcher es ist, steht auf der Rechnung bei der Umrechnung von m³ in kWh.`,
    more: [
      `Für den Warmwasseranteil nach einer Formel zählt das: Bei Abrechnung nach Brennwert wird der Formelwert mit dem Faktor der Heizkostenverordnung multipliziert.`,
    ],
    example:
      `Ein Haus braucht nach der Formel 15.000 kWh Wärme für das Warmwasser. Rechnet der Versorger nach Brennwert ab, setzt Mietfuchs 15.000 · ${dhwDe(DHW_FACTORS.gasCalorific, 2)} = ${dhwDe(15000 * DHW_FACTORS.gasCalorific)} kWh gegen die Kilowattstunden der Rechnung, nach Heizwert 15.000 kWh.`,
    norm: '§ 9 Abs. 2 Satz 6 Nr. 1 HeizkostenV',
    needed: 'Wenn Sie die Heizkosten selbst abrechnen, mit Gas heizen und die Wärme für das Warmwasser nach einer Formel bestimmen. Wählen Sie an der Gasrechnung, wonach die Kilowattstunden berechnet sind; steht dort „Brennwert“, wählen Sie „nach Brennwert“.',
  },
  // Heizung PR 10 (#99, Entwurf 10.3): die eigene Heizkostenabrechnung. Zahlen aus Beispiel A (8.6).
  baseCosts: {
    topic: 'heating',
    title: 'Grundkosten',
    short: 'Der Teil der Heiz- oder Warmwasserkosten, der nicht nach Verbrauch, sondern nach Fläche oder umbautem Raum verteilt wird. Bei der Heizung lässt die Verordnung die Wohn- oder Nutzfläche oder den umbauten Raum zu, jeweils auch nur der beheizten Räume; beim Warmwasser nur die Fläche.',
    example: 'Topf Heizung 5.628,00 €, davon 30 % Grundkosten = 1.688,40 €. Eine Wohnung mit 60 von 200 m² trägt davon 506,52 €.',
    norm: '§ 7 Abs. 1 Satz 5, § 8 Abs. 1 HeizkostenV',
    needed: 'Ja, wenn Sie die Heizkosten selbst abrechnen. Mietfuchs rechnet sie aus dem Anteil, den Sie nach Verbrauch verteilen. Wer den umbauten Raum als Maßstab bestimmt oder vereinbart hat, wählt ihn bei der Einrichtung und trägt je Wohnung den Rauminhalt in m³ ein; die Grundkosten des Warmwassers gehen dann weiter nach der Wohnfläche.',
  },
  consumptionCosts: {
    topic: 'heating',
    title: 'Verbrauchskosten',
    short: 'Der Teil der Heiz- oder Warmwasserkosten, der nach dem gemessenen Verbrauch verteilt wird, bei der Heizung nach Kilowattstunden, beim Warmwasser nach Kubikmetern.',
    example: 'Topf Heizung 5.628,00 €, davon 70 % nach Verbrauch = 3.939,60 €. Eine Wohnung mit 12.000 von 40.000 kWh trägt davon 1.181,88 €.',
    norm: '§ 7 Abs. 1 Satz 1, § 8 Abs. 1 HeizkostenV',
    needed: 'Ja, wenn Sie die Heizkosten selbst abrechnen. Ohne Zähler darf jeder Mieter seinen Anteil kürzen. Bei einer Öl- oder Gasheizung in einem Haus mit Wärmeschutz unter dem Niveau von 1994 und überwiegend gedämmten Leitungen ist der Anteil vorgeschrieben (§ 7 Abs. 1 Satz 2 HeizkostenV). Dass eine Flüssiggasheizung dazu zählt, ist eine Auslegung von Mietfuchs: Der Wortlaut sagt „Gasheizung“ ohne Einschränkung, wo die Verordnung Erdgas meint, sagt sie es (§ 9 Abs. 2 Satz 6 und die Tabelle in § 9 Abs. 3), und die Begründung (BR-Drs. 570/08) nennt Öl- und Gasheizungen und grenzt nur gegen Fernwärme ab. Der vorgeschriebene Anteil ist unter beiden Lesarten zulässig.',
  },
  forcedConsumptionShare: {
    topic: 'heating',
    title: 'Pflichtanteil nach Verbrauch',
    short: 'In Gebäuden, die das Anforderungsniveau der Wärmeschutzverordnung vom 16. August 1994 nicht erfüllen, die mit einer Öl- oder Gasheizung versorgt werden und in denen die freiliegenden Leitungen der Wärmeverteilung überwiegend gedämmt sind, ist der Anteil der Heizkosten nach Verbrauch vorgeschrieben; eine Wahl zwischen den Grenzen gibt es dann nicht.',
    example: 'Topf Heizung 5.000,00 €. Gilt der Pflichtanteil, gehen 3.500,00 € nach Verbrauch und 1.500,00 € nach Fläche; mit 50 % wären es je 2.500,00 €.',
    norm: '§ 7 Abs. 1 Satz 2, § 10 HeizkostenV',
    needed: 'Nur bei einer Öl- oder Gasheizung (Flüssiggas zählt nach Auslegung von Mietfuchs dazu, siehe Verbrauchskosten). Wissen Sie nicht, ob die Voraussetzungen vorliegen, liegen Sie mit dem Pflichtanteil in jedem Fall richtig, denn er liegt auch innerhalb der freien Wahl. Mehr geht nur mit einer Vereinbarung (§ 10 HeizkostenV). Den Pflichtanteil nachzutragen ist keine Änderung nach § 6 Abs. 4 und geht auch in einer begonnenen Heizperiode.',
  },
  // #223: die Kosten der Zwischenablesung bei Wasser und anderen Zählern; bei der Heizung steht dasselbe unter
  // „Zwischenablesung“.
  changeFee: {
    topic: 'heating',
    title: 'Nutzerwechselgebühr',
    short:
      'Was der Messdienst berechnet, wenn er wegen eines Auszugs mitten im Abrechnungszeitraum die Zähler zwischendurch abliest und abrechnet. ' +
      'Diese Kosten sind keine Betriebskosten, sondern Verwaltungskosten, und trägt der Vermieter, soweit im Mietvertrag nichts anderes vereinbart ist.',
    example: 'Der Messdienst berechnet für die Zwischenablesung der Wasserzähler beim Auszug 30,00 €. Gehen sie nach Personen über drei Wohnungen, trüge jede rund 10,00 €; tatsächlich gehören die 30,00 € zu Ihrem Anteil.',
    norm: 'BGH, Urteil vom 14.11.2007, VIII ZR 19/07',
    needed:
      'Bei jedem Mieterwechsel mit Zählern. Stellt der Messdienst sie Ihnen eigens in Rechnung, erfassen Sie sie unter „Nicht umlagefähig“. Steckt sie stattdessen bei Einzelbeträgen eines Messdienstes im Betrag des ausziehenden Mieters, ziehen Sie sie dort ab; der Betrag der Position bleibt, und eine eigene Position legen Sie dann nicht an. Beim Auslesen der Messdienstabrechnung zeigt Mietfuchs sie gesondert und nimmt sie heraus. Haben Sie mit dem ausziehenden Mieter wirksam etwas anderes vereinbart, fordern Sie sie von ihm; ob eine Klausel im Formularmietvertrag genügt, hat der BGH nicht entschieden.',
  },
  // #218: nur Erklärung und Hinweis; die Verteilung über Nutzergruppen rechnet Mietfuchs nicht.
  preCapture: {
    topic: 'heating',
    title: 'Vorerfassung nach Nutzergruppen',
    short: `Die Kosten einer Heizanlage gehen zuerst auf Gruppen von Nutzern und erst danach innerhalb jeder Gruppe auf die einzelnen Nutzer. Den Anteil jeder Gruppe misst ein eigener Zähler. Vorgeschrieben ist das, wenn der Verbrauch der Nutzer einer Anlage nicht mit gleichen Ausstattungen erfasst wird, etwa Wärmezähler in einem Teil des Hauses und Heizkostenverteiler im anderen.`,
    more: [
      `Bei unterschiedlichen Nutzungs- oder Gebäudearten oder aus anderen sachgerechten Gründen darf der Gebäudeeigentümer sie auch sonst durchführen.`,
    ],
    example: `Ein Laden und vier Wohnungen hängen an einer Heizung; ein Wärmezähler misst für den Laden 6.000 kWh von 20.000 kWh des Hauses: 30 % der Heizkosten gehen an die Gruppe Laden, 70 % an die Gruppe Wohnungen.`,
    exampleMore: [
      `Ausführlich: An einer Heizung hängen ein Laden und vier Wohnungen.`,
      `Ein Wärmezähler misst für den Laden 6.000 kWh von 20.000 kWh des Hauses: 30 % der Heizkosten gehen an die Gruppe Laden, 70 % an die Gruppe Wohnungen, und innerhalb der Wohnungen wird nach deren Heizkostenverteilern verteilt.`,
    ],
    norm: '§ 5 Abs. 7 HeizkostenV',
    needed:
      'Pflicht nur bei verschiedenen Geräten an einer Anlage; Mietfuchs meldet das als Fehler und verteilt die Anlage dann nicht. In den übrigen Fällen entscheiden Sie. ' +
      'Die Vorerfassung rechnet Mietfuchs nicht; erstellt ein Messdienst die Abrechnung damit, übernehmen Sie seine Beträge als Einzelbeträge.',
  },
  // #219, Gesamtentwurf 14.1: nur der Lexikonhinweis; die Bestimmung des Verbrauchs rechnet Mietfuchs nicht.
  pipeHeat: {
    topic: 'heating',
    title: 'Rohrwärme',
    short:
      'Wärme, die die Rohre der Heizung an die Räume abgeben, ohne dass ein Heizkostenverteiler sie erfasst. In Gebäuden, in denen die freiliegenden Leitungen der Wärmeverteilung überwiegend ungedämmt sind und deswegen ein wesentlicher Anteil des Wärmeverbrauchs nicht erfasst wird, ' +
      'kann der Wärmeverbrauch der Nutzer nach anerkannten Regeln der Technik bestimmt werden; der so bestimmte Verbrauch gilt als erfasster Verbrauch.',
    example: `Die Heizung gibt 10.000 kWh an die Wohnungen ab, davon 3.000 kWh über ungedämmte Steigleitungen; die Heizkostenverteiler sehen nur 7.000 kWh. Eine Wohnung, deren Räume vor allem die Rohre wärmen, erscheint dann mit wenig Verbrauch, und die übrigen Wohnungen zahlen ihren Anteil mit.`,
    exampleMore: [
      `Ausführlich: Die Heizung gibt 10.000 kWh an die Wohnungen ab, davon 3.000 kWh über ungedämmte Steigleitungen an der Wand. Die Heizkostenverteiler sehen nur die 7.000 kWh der Heizkörper.`,
      `Eine Wohnung, deren Räume vor allem die Rohre wärmen, erscheint dann mit wenig Verbrauch, und die übrigen Wohnungen zahlen ihren Anteil mit.`,
    ],
    norm: '§ 7 Abs. 1 Satz 3 und 4 HeizkostenV; BGH, Urteil vom 15.03.2017, VIII ZR 5/16',
    needed:
      'Nur bei Heizkostenverteilern und nur, wenn die Rohre frei auf der Wand verlaufen. Für Leitungen unter Putz oder im Estrich gilt die Regel nicht, auch nicht entsprechend (BGH, Urteil vom 15.03.2017, VIII ZR 5/16). ' +
      'Die Verordnung erlaubt die Bestimmung, sie schreibt sie nicht vor. Ein Verfahren dazu beschreibt die Richtlinie VDI 2077 Blatt 3.5 (Ausgabe 2018-05; sie ersetzt das Beiblatt „Rohrwärme“, auf das die Begründung der Verordnung verweist). ' +
      'Diese Bestimmung rechnet Mietfuchs nicht; es verteilt nach den erfassten Einheiten. Lassen Sie den Verbrauch von einem Messdienst bestimmen, tragen Sie dessen Werte als „Werte eines Ablesedienstes“ ein.',
  },
  interimReading: {
    topic: 'heating',
    title: 'Zwischenablesung',
    short: 'Die Ablesung der Wärme- und Warmwasserzähler, wenn ein Mieter mitten im Abrechnungszeitraum aus- oder einzieht. Nach ihr werden die Verbrauchskosten aufgeteilt; die übrigen Heizkosten nach Gradtagszahlen oder zeitanteilig, die übrigen Warmwasserkosten zeitanteilig.',
    example: 'Wechsel zum 30.09.: Grundkosten Heizung der Wohnung 506,52 €. Nach Gradtagen (Januar bis September 640 Promille) trägt der Vormieter 324,17 € und der Nachmieter 182,35 €; zeitanteilig wären es 378,85 € und 127,67 €.',
    norm: '§ 9b HeizkostenV',
    needed: 'Ja, bei jedem Mieterwechsel. Ist sie nicht möglich, werden die gesamten Kosten der Wohnung nach Gradtagen bzw. Tagen geteilt. Die Kosten der Zwischenablesung trägt der Vermieter, soweit nichts anderes vereinbart ist (BGH, Urteil vom 14.11.2007, VIII ZR 19/07); ob eine Klausel im Formularmietvertrag genügt, hat der BGH nicht entschieden. Das AG Berlin-Hohenschönhausen (16 C 205/07) hält sie für unwirksam; das ist die Entscheidung eines Amtsgerichts.',
  },
  heatMeter: {
    topic: 'meters',
    title: 'Wärmezähler',
    short: 'Ein geeichtes Messgerät, das die Wärme in Kilowattstunden misst, etwa an der Leitung einer Wohnung oder am Warmwasserspeicher.',
    example: 'Der Wärmezähler der Wohnung zeigt am 31.12.2024 1.000 kWh und am 31.12.2025 13.000 kWh: verbraucht sind 12.000 kWh.',
    norm: '§ 5 Abs. 1 HeizkostenV',
    needed: 'Wenn Sie die Heizkosten selbst abrechnen. Ein Wärmezähler am Warmwasserspeicher misst den Anteil des Warmwassers; ohne ihn ist eine Formel nur bei unzumutbar hohem Aufwand erlaubt.',
  },
  // Heizung PR 13 (#99, Entwurf 10.3): Schätzung nach § 9a. Die Zahlen des Beispiels sind Beispielzahlen.
  heatingEstimate: {
    topic: 'heating',
    title: 'Schätzung bei Geräteausfall',
    short: `Fällt ein Zähler oder Heizkostenverteiler aus oder kann der Verbrauch aus einem anderen zwingenden Grund nicht ordnungsgemäß erfasst werden, wird der Verbrauch dieser Wohnung geschätzt: aus ihrem Verbrauch in einem vergleichbaren Zeitraum, aus dem Verbrauch einer vergleichbaren Wohnung oder aus dem Durchschnitt des Hauses.`,
    more: [
      `Der geschätzte Verbrauch tritt nur an die Stelle dessen, was nicht abgelesen werden konnte; hat ein Vormieter bis zur Zwischenablesung einen gültigen Wert, behält er ihn.`,
    ],
    example: `Der Wärmezähler einer Wohnung mit 60 m² fällt aus; geschätzt werden 60 × 200 = 12.000 kWh. Die Wohnung hat 60 von 200 m², also 30 % der Fläche, mehr als ${ESTIMATE_THRESHOLD} %: Die Heizkosten werden in diesem Jahr nur nach der Fläche verteilt.`,
    exampleMore: [
      `Ausführlich: Der Wärmezähler einer Wohnung mit 60 m² fällt aus. Die übrigen Wohnungen verbrauchen zusammen 28.000 kWh auf 140 m², das sind 200 kWh je m²: geschätzt werden 60 × 200 = 12.000 kWh. Die Wohnung hat 60 von 200 m², also 30 % der Fläche.`,
      `Das ist mehr als ${ESTIMATE_THRESHOLD} %, und die Heizkosten werden deshalb in diesem Jahr nur nach der Fläche verteilt.`,
    ],
    norm: '§ 9a HeizkostenV',
    needed:
      'Nur, wenn der Verbrauch nicht ordnungsgemäß erfasst werden kann: Das Gerät ist ausgefallen, zeigt falsch an, oder ein anderer zwingender Grund verhindert die Ablesung. Dann muss der Verbrauch so ermittelt werden; ohne Schätzung verteilt Mietfuchs die Anlage nicht. ' +
      'Ist ein Wert nur einige Tage neben dem Stichtag abgelesen, gilt er, wie er ist; das ist kein Grund zu schätzen. ' +
      `Maßgeblich für die Grenze von ${ESTIMATE_THRESHOLD} % ist die Fläche der geschätzten Wohnungen, nicht ihre Zahl: Bei vier gleich großen Wohnungen hat jede genau ${ESTIMATE_THRESHOLD} %, das ist keine Überschreitung. ` +
      `Sind die Wohnungen verschieden groß, zählt die Fläche: Eine Wohnung mit mehr als ${ESTIMATE_THRESHOLD} % der Fläche überschreitet die Grenze allein, und mehrere kleinere können es zusammen. Mietfuchs zählt die ganze Fläche der Wohnung, auch wenn nur ein Teil der Heizperiode geschätzt ist, und prüft Heizung und Warmwasser getrennt; die Verordnung sagt dazu nichts Ausdrückliches, das ist eine Auslegung von Mietfuchs. ` +
      'Haben Sie eine Ablesung auf der Seite Zähler als geschätzt gekennzeichnet, zählt die Fläche dieser Wohnung für die Grenze mit; darüber warnt Mietfuchs, rechnet aber weiter nach Verbrauch, bis Sie die Schätzung auf der Seite Heizkosten eintragen. ' +
      'Eine Wohnung, in der nie ein Gerät war, ist kein Geräteausfall; ob dort nach § 9a geschätzt werden darf, ist nicht entschieden. Mietfuchs setzt für sie den Durchschnitt je m² der abgelesenen Wohnungen an (eine Festlegung von Mietfuchs), zählt ihre Fläche für die Grenze mit und nennt je Topf, um wie viel die Mieter ihren Anteil kürzen dürfen (§ 12 Abs. 1 Satz 1 HeizkostenV); die Begründung steht in der Anleitung „Heizkosten selbst abrechnen“.',
  },
  // Heizung PR 14 (#99, Entwurf 10.3). Die Zahlen sind Beispielzahlen.
  billingInfo: {
    topic: 'heating',
    title: 'Angaben zur Heizkostenabrechnung',
    short: 'Zur Heizkostenabrechnung nach Verbrauch gehören Angaben über die Energieträger, die Steuern und Abgaben, die Kosten der Zähler und der Ablesung, Kontaktadressen zum Energiesparen, beim Verbrauchervertrag die Streitbeilegung, ein Vergleich mit einem Durchschnittsnutzer aus Vergleichsdaten und ein grafischer Vergleich mit dem vorhergehenden Abrechnungszeitraum, bereinigt um die Witterung.',
    example: `Fehlt eine dieser Angaben, darf der Mieter seinen Anteil an den Heizkosten um ${INFO_CUT} % kürzen: bei 1.200 € Heizkosten um ${(1200 * INFO_CUT) / 100} €.`,
    exampleMore: [
      `Das ist ein Kürzungsrecht, auch wenn mehrere Angaben fehlen und auch wenn die monatliche Verbrauchsinformation fehlt; es summieren sich nur Kürzungsrechte aus verschiedenen Sätzen des § 12 Abs. 1 HeizkostenV, etwa dieses und das wegen nicht fernablesbarer Geräte (BR-Drs. 643/21, S. 24 f.).`,
    ],
    norm: '§ 6a HeizkostenV; § 12 Abs. 1 Satz 3 HeizkostenV',
    needed:
      'Ja, wenn Sie die Heizkosten nach Verbrauch abrechnen. Mietfuchs rechnet die meisten Angaben aus Ihren Daten. Steuern und Abgaben, bei Fernwärme die Werte des Netzes, den Vergleichswert eines Durchschnittsnutzers mit seiner Quelle und die Klimafaktoren tragen Sie auf der Seite Heizkosten ein. ' +
      'Ein Durchschnitt Ihres eigenen Hauses ist kein solcher Vergleich: Gemeint sind nach der Begründung der Verordnung anonymisierte Verbraucher aus den Beständen der Ablesedienste. ' +
      'Rechnen Sie mit Wärmezählern ohne Ablesedienst selbst ab, haben Sie diese Daten nicht. Als Stellen für Vergleichsprofile nennt die Verordnung Verbraucherorganisationen, Energieagenturen oder ähnliche Einrichtungen, ihre Begründung die Energieberatung der Verbraucherzentralen (BR-Drs. 643/21, S. 20); dass ein Vergleichsprofil von dort für den Vergleich genügt, ist eine Auslegung von Mietfuchs. Er erfüllt nur den Vergleich mit einem Durchschnittsnutzer; den Vergleich mit dem Vorjahr kann Mietfuchs im ersten Jahr der eigenen Abrechnung meist nicht erstellen, weil ihm der Verbrauch des Vorjahres fehlt. ' +
      'Rechnen Sie mit Heizkostenverteilern oder freien Schlüsseln ab, legt meist der Ablesedienst den Vergleich bei; das bestätigen Sie mit seiner Quelle. Ist der Verbrauch eines Mieters geschätzt (§ 9a), gelten nach der Begründung der Verordnung nur die Mindestangaben, also die Kontaktinformationen und beim Verbrauchervertrag die Streitbeilegung; dass Mietfuchs das je Mieter anwendet, ist eine Auslegung.',
  },
  // Heizung PR 22: § 6a Abs. 1 Nr. 2, Abs. 2, § 12 Abs. 1 Satz 3 HeizkostenV und die Begründung (BR-Drs. 643/21,
  // S. 18 f.), gelesen am 05.10.2026, Gegenprüfung vom 12.10.2026. Die Zahlen sind Beispielzahlen.
  monthlyConsumptionInfo: {
    topic: 'heating',
    title: 'Monatliche Verbrauchsinformation',
    short: 'Sind Zähler oder Heizkostenverteiler fernablesbar, bekommt jeder Mieter jeden Monat seinen Verbrauch für Heizung und Warmwasser in Kilowattstunden, verglichen mit dem Vormonat, dem Vorjahresmonat und einem Durchschnittsnutzer.',
    example: `Im November verbraucht ein Haushalt mit ${MONTHLY.areaM2} m² ${MONTHLY.heatKwh} kWh für die Heizung (gemessen) und ${dhwDe(MONTHLY.dhwM3, 1)} m³ Warmwasser; bei ${MONTHLY.tempC} °C Warmwassertemperatur sind das umgerechnet etwa ${dhwDe(MONTHLY_DHW_KWH)} kWh, angelehnt an § 9 Abs. 2 Satz 2 HeizkostenV einschließlich der Verluste der Erzeugung.`,
    exampleMore: [
      `Beides steht getrennt da und wird nicht zusammengezählt.`,
      `Im Oktober waren es ${MONTHLY.prevHeatKwh} kWh Heizung und ${MONTHLY.prevM3} m³ Warmwasser, im November des Vorjahres ${MONTHLY.lastYearHeatKwh} kWh Heizung.`,
      `Ein Durchschnittsnutzer verbraucht laut Vergleichswert des Ablesedienstes ${MONTHLY.refPerM2} kWh je m² × ${MONTHLY.areaM2} m² = ${MONTHLY.refPerM2 * MONTHLY.areaM2} kWh.`,
    ],
    norm: '§ 6a Abs. 1 und 2, § 12 Abs. 1 Satz 3 HeizkostenV',
    needed:
      'Ja, wenn Zähler oder Heizkostenverteiler fernablesbar sind. Sind im Haus nur einige Geräte fernablesbar, ist nach der Begründung der Verordnung im Einzelfall zu prüfen, ob die monatliche Information möglich und zumutbar ist (BR-Drs. 643/21, S. 18). ' +
      'Auch bei Pauschale oder Warmmiete geht Mietfuchs davon aus, dass sie geschuldet ist, denn die Vorschrift knüpft an die Geräte an und nicht an eine Abrechnung; das ist eine Auslegung, eine Entscheidung dazu ist nicht bekannt. Ausgenommen ist das Haus mit höchstens zwei Wohnungen, von denen Sie eine selbst bewohnen, wenn dort eine Pauschale oder Warmmiete vereinbart ist (§ 2 HeizkostenV). ' +
      'Die Information muss den Mieter erreichen: als Brief oder E-Mail, oder in einem Portal oder einer App, wenn er jeden Monat eine Nachricht bekommt, dass sie dort steht. ' +
      'Der Vergleich mit einem Durchschnittsnutzer stammt nicht von den Nutzern desselben Hauses, sondern aus Vergleichsdaten, etwa des Ablesedienstes. ' +
      `Fehlt die Information oder ist sie unvollständig, darf ein Mieter, dessen Wohnung fernablesbar ausgestattet ist, seinen Anteil an den Heizkosten (ist nach § 11 HeizkostenV nur die Wärme ausgenommen, am Warmwasser) um ${INFO_CUT} % kürzen. Ob schon ein einzelner fehlender Monat die volle Kürzung erlaubt, ist nicht höchstrichterlich geklärt; Mietfuchs rechnet vorsorglich mit den vollen ${INFO_CUT} % (Auslegung). ` +
      'Mietfuchs verlangt die Information für jeden Monat, auch außerhalb der Heizperiode: Die Verordnung sagt nur „monatlich“, das Vorblatt der Begründung nennt „während der Heizperiode“ (BR-Drs. 643/21); das ist eine vorsichtige Auslegung. Einen Monat zählt Mietfuchs ab dem ersten Tag des Folgemonats als fällig; eine Frist nennt die Verordnung nicht, das ist eine Festlegung von Mietfuchs. ' +
      'Rechnen Sie die Heizkosten selbst ab, erstellt Mietfuchs die Information auf der Seite Heizkosten aus den Zählerständen am Monatsende; zukommen lassen müssen Sie sie den Mietern selbst.',
  },
  climateFactor: {
    topic: 'heating',
    title: 'Klimafaktor',
    short: 'Eine Zahl, mit der ein Heizwärmeverbrauch auf ein durchschnittliches Klima umgerechnet wird; so lassen sich ein milder und ein kalter Winter vergleichen. Der Deutsche Wetterdienst veröffentlicht Klimafaktoren je Postleitzahl für Zeiträume von zwölf Monaten.',
    example: 'Ein Mieter verbrauchte 12.000 kWh, der Klimafaktor für seinen Ort ist 1,08: witterungsbereinigt 12.960 kWh. Im Vorjahr waren es 11.500 kWh bei einem Faktor von 1,15, witterungsbereinigt 13.225 kWh. Bereinigt hat er also weniger geheizt.',
    norm: '§ 6a Abs. 3 Satz 1 Nr. 5, Satz 2 bis 4 HeizkostenV',
    needed:
      'Ja, für den Vergleich mit dem vorhergehenden Abrechnungszeitraum. Die Faktoren sucht Mietfuchs nicht selbst heraus; Sie tragen sie mit ihrer Quelle ein, etwa die Klimafaktoren des Deutschen Wetterdienstes zu Ihrer Postleitzahl für die zwölf Monate der Heizperiode. ' +
      'Als Verfahren nach anerkannten Regeln der Technik nennt die Begründung der Verordnung „insbesondere die technische Regel VDI 3807“; die Klimafaktoren des Deutschen Wetterdienstes sind auf die Vereinfachungen „zugeschnitten“, die die Ministerien dafür bekannt machen, und „kostenfrei im Internet“ (BR-Drs. 643/21, S. 21). Bereinigt wird nur die Wärme, das Warmwasser nicht.',
  },
  cableTv: {
    topic: 'costs',
    title: 'Kabelfernsehen',
    short: 'Die Gebühren für das TV-Signal eines Kabelanschlusses sind seit dem 01.07.2024 keine umlagefähigen Betriebskosten mehr, bei Anlagen ab dem 01.12.2021 waren sie es nie. Bei Anlagen, die vor dem 01.12.2021 errichtet wurden, bleibt der Betriebsstrom umlagefähig, bei einer Gemeinschaftsantenne des Hauses auch ihre Prüfung und Einstellung durch eine Fachkraft; bei neueren Anlagen auch das nicht.',
    example: 'Kabelgebühren 2024 von 240 € bei einer Anlage, die vor dem 01.12.2021 errichtet wurde: Umlegen dürfen Sie höchstens die 120 € für Januar bis Juni. Ab 2025 nichts mehr davon.',
    norm: '§ 2 Satz 1 Nr. 15 und Satz 2 BetrKV',
    needed: 'Nur wenn Ihr Haus einen Kabelanschluss über einen Sammelvertrag hat.',
  },
  consumptionKey: {
    topic: 'costs',
    title: 'Verbrauchsschlüssel',
    short: 'Die Kosten werden nach den Zählerständen verteilt, also danach, wie viel jede Wohnung tatsächlich verbraucht hat.',
    example: 'Wasser 1.000 €, gemessen 60 m³ in Wohnung A und 40 m³ in Wohnung B: A trägt 600 €, B 400 €.',
    norm: '§ 556a Abs. 1 Satz 2 BGB; BGH, Urteil vom 12.03.2008, VIII ZR 188/07',
    needed: 'Wenn alle vermieteten Wohnungen eigene Zähler haben; dann ist ohne andere Vereinbarung nach Verbrauch umzulegen. Fehlt einer Mietwohnung der Zähler, müssen Sie nicht nach Verbrauch abrechnen.',
  },
  mainMeter: {
    topic: 'meters',
    title: 'Hauptzähler und Zwischenzähler',
    short: `Der Hauptzähler misst das ganze Haus, ein Zwischenzähler eine einzelne Wohnung. Fehlt nur Ihrer eigenen Wohnung der Zwischenzähler, gilt für sie der Rest des Hauptzählers, samt Messdifferenz.`,
    more: [
      `Fehlt er einer vermieteten Wohnung, rechnen Sie besser nach Fläche ab; zur Abrechnung nach Verbrauch sind Sie dann nicht verpflichtet. Rechnen Sie trotzdem so, lässt Mietfuchs den Rest des Hauptzählers beim Vermieter, sofern der Hauptzähler das ganze Jahr abgelesen ist oder nur wenige Tage am Anfang oder Ende fehlen; sonst tragen die übrigen Wohnungen diesen Verbrauch mit, und Mietfuchs warnt.`,
      `Fehlen dem Zähler einer Wohnung nur Ablesungen, gilt dasselbe: Was der Hauptzähler mehr zeigt, tragen zunächst Sie, bis Sie den Stand nachtragen.`,
      `Wollen Sie den Rest selbst verteilen, statt ihn zu tragen, stellen Sie das an der Kostenposition ein (siehe Allgemeinverbrauch und Bezugszähler).`,
    ],
    example: 'Hauptzähler 200 m³, Zwischenzähler der Einliegerwohnung 40 m³, Ihre Wohnung ohne Zähler: Die übrigen 160 m³ gelten als Ihr Verbrauch. Bei 1.000 € Wasser trägt der Mieter der Einliegerwohnung 200 €, 800 € sind Ihr Eigenanteil.',
    needed: 'Wenn nicht jede Wohnung einen eigenen Zähler hat, etwa bei einer Einliegerwohnung. Lesen Sie den Hauptzähler dann zum 31.12. ab. Weicht die Summe der Wohnungszähler um mehr als etwa 20 % vom Hauptzähler ab, ist das Umlegen der Differenz nach der Rechtsprechung der Instanzgerichte angreifbar; klären Sie dann die Ursache.',
  },
  // Bezugszähler und verteilter Rest (#98): BGH VIII ZR 69/09 im Volltext gelesen am 05.11.2026 (Rn. 12-20:
  // Vorwegabzug des Gewerbes, Rest nach Wohnfläche, Messungenauigkeiten bis zur krassen Unbilligkeit hinzunehmen, keine
  // Zahl); Orientierungssatz von LG Braunschweig 6 S 163/98 bei Haufe gelesen am 05.11.2026; die Schwelle kommt aus dem
  // Register (`practice.meter-rest-high`).
  meterRest: {
    topic: 'meters',
    title: 'Allgemeinverbrauch',
    short: `Was ein Bezugszähler misst, aber keiner der Zähler dahinter: die Messdifferenz der Zähler, Treppenhaus, Außenhahn oder ein Leck, und der Verbrauch von Einheiten ohne eigenen Zähler.`,
    more: [
      `Bei einer Position nach Verbrauch können Sie ihn nach Fläche, Personen oder Einheiten verteilen, im Verhältnis der Zähler, oder wie bisher behandeln (haben alle bewohnten Einheiten einen Zähler, im Verhältnis der Zähler, sonst tragen Sie ihn selbst); Zwischenzähler ohne Wohnung, etwa für den Garten, ziehen Sie vorher ab.`,
      `Im Verhältnis der Zähler verteilt Mietfuchs nur unter den Einheiten der Abrechnung; Zähler von Einheiten außerhalb nehmen keinen Teil der Differenz mehr auf, auch nicht für die Zeit, in der eine Einheit nur vorübergehend außerhalb ist.`,
    ],
    example: `Der Hauptzähler zeigt 1.100 m³, die Wohnungszähler 400 und 600 m³: Der Allgemeinverbrauch sind 100 m³.`,
    exampleMore: [
      `Bei 1.100 € Wasser, Rest nach Fläche (40 und 60 m²), tragen die Mieter 400 € + 40 € = 440 € und 600 € + 60 € = 660 €.`,
    ],
    norm: '§ 556a Abs. 1 BGB; BGH, Urteil vom 25.11.2009, VIII ZR 69/09',
    needed:
      'Wenn nicht jede Einheit hinter einem Zähler einen eigenen Zähler hat, etwa eine Gewerbeeinheit mit Zähler und Wohnungen ohne; den Verbrauch der Wohnungen als Differenz zum Hauptzähler zu bilden ist zulässig (BGH VIII ZR 69/09). ' +
      'Oder wenn Sie die Messdifferenz bei ganz gemessenen Wohnungen nicht im Verhältnis der Zähler, sondern nach Fläche oder Personen verteilen wollen. ' +
      `Messen alle Einheiten, ist der Rest eine Messdifferenz. Eine gesetzliche Grenze gibt es nicht; über ${REST_HIGH} % ist ihre Umlage nach der Rechtsprechung der Instanzgerichte angreifbar (LG Braunschweig, 6 S 163/98), und Mietfuchs warnt mit dem Betrag je Mieter. Klären Sie dann die Ursache. ` +
      'Messen die Einheiten der Gruppe nicht, gibt es keine solche Schwelle. Gemessene und ungemessene Einheiten in einer Gruppe verteilt Mietfuchs nicht, denn sonst zahlten die gemessenen den Verbrauch der übrigen mit.',
  },
  referenceMeter: {
    topic: 'meters',
    title: 'Bezugszähler',
    short: `Der Zähler, von dem der Allgemeinverbrauch abgezogen wird: meist der Hauptzähler des Hauses, sonst ein Zähler für einen Teil des Hauses, etwa der Allgemeinstromzähler oder der Zähler einer Wohngemeinschaft. Hinter ihm hängen die Zähler, deren Verbrauch er mitmisst.`,
    more: [
      `Misst er nur einen Teil des Hauses, beteiligen Sie unter „nur bestimmte Wohnungen beteiligen“ nur die Wohnungen dahinter, sonst bekommen auch Wohnungen davor einen Anteil.`,
    ],
    example: 'Der Allgemeinstromzähler zeigt 2.000 kWh, der Zwischenzähler der Garage 200 kWh. Die Wohnungsstromzähler der Mieter hängen nicht dahinter. Bei 1.000 € trägt der Mieter der Garage 100 €, die übrigen 900 € (1.800 kWh) gehen nach Fläche an alle.',
    norm: '§ 556a Abs. 1 BGB',
    needed: `Nur wenn Sie den Allgemeinverbrauch verteilen. Lesen Sie den Bezugszähler zu Beginn und Ende des Zeitraums ab; deckt er ihn nicht, lässt sich der Rest nicht bilden. Für ihn gilt die Eichfrist wie für jeden Zähler (BGH VIII ZR 112/10). Messen alle Einheiten, verteilt Mietfuchs dann nach den Zählern; messen sie nicht, verteilt es die Position nicht.`,
  },
  meterReading: {
    topic: 'meters',
    title: 'Zählerstand und Zählerwechsel',
    short: 'Der Verbrauch ist der Unterschied zweier Ablesungen; wird ein Zähler getauscht, gehören der Endstand des alten und der Anfangsstand des neuen Geräts dazu.',
    example: 'Stand am 31.12.2024: 120 m³, am 31.12.2025: 165 m³, Verbrauch 45 m³. Beim Tausch im Juni: alter Zähler endet bei 140, neuer beginnt bei 0 und steht am Jahresende bei 25; zusammen ebenfalls 45 m³.',
    // #98: geschätzte Ablesung; Wortlaut § 9a HeizkostenV und BGH VIII ZR 112/14 (Leitsatz, Rn. 18) gelesen am 06.11.2026.
    needed: 'Wenn Sie nach Verbrauch abrechnen. Ablesen am besten immer zum 31.12.; die Stände aller Zähler tragen Sie dann auf der Seite Zähler mit „Stände zu einem Stichtag erfassen“ in einem Fenster ein. Konnten Sie einen Stand nicht ablesen und haben ihn geschätzt, haken Sie bei der Ablesung „Stand geschätzt (nicht abgelesen)“ an und tragen die Begründung ein; Mietfuchs rechnet mit dem Stand wie mit einem abgelesenen und nennt die Schätzung beim Verbrauch des Mieters. Ob die Kosten auf abgelesenen Werten oder einer Schätzung beruhen, ist für die formelle Ordnungsmäßigkeit der Abrechnung ohne Bedeutung; ob die Schätzung inhaltlich stimmt, ist eine andere Frage. Bei Wärme und Warmwasser darf nur bei Geräteausfall oder aus anderen zwingenden Gründen geschätzt werden.',
    norm: '§ 9a HeizkostenV; BGH, Urteil vom 12.11.2014, VIII ZR 112/14',
  },
  // #695: Zählerstände aus einer CSV-Datei. Keine Rechtsaussage; das Beispiel rechnet guides.test.ts mit dem Plan nach.
  readingImport: {
    topic: 'meters',
    title: 'Zählerstände einlesen',
    short: 'Statt jeden Stand einzeln einzutippen, lesen Sie eine Tabelle als CSV-Datei ein: je Zeile der Zähler (Zählernummer, sonst Name und Wohnung), das Datum und der Stand. Vor dem Speichern zeigt eine Vorschau je Zeile, was geschieht; schon erfasste Stände werden übersprungen, und das Einlesen lässt sich im Verlauf in einem Schritt zurücknehmen.',
    example: 'Eine Tabelle mit 4 Zeilen, der Zähler steht am 31.12.2024 bei 100 m³: 142,5 am 31.12.2025 wird eingelesen, dieselbe Zeile noch einmal übersprungen, 90 am 30.06.2025 ist eine Rückfrage (unter dem vorigen Stand), und ein unbekannter Zähler wartet auf Ihre Auswahl.',
    needed: 'Wenn Sie Stände mehrerer Jahre oder vieler Zähler nachtragen oder sie ohnehin in einer Tabelle führen. Für eine einzelne Ablesung ist das Fenster der Ablesung auf der Seite Zähler der kürzere Weg. Einen Zählerwechsel erfassen Sie immer dort, denn er braucht den Endstand des alten Zählers.',
    // #896: Ableseliste als PDF oder Foto per KI.
    more: [
      { heading: 'Ableseliste als PDF oder Foto', text: 'Mit einer eingerichteten KI liest Mietfuchs auch die Ableseliste des Messdienstes oder Ihre eigene als PDF oder Foto. Die KI schreibt nur ab: je Zeile Zählernummer, Datum, Stand und die Zeile, wie sie in der Liste steht. Steht der gelesene Stand oder die Nummer nicht genau so in dieser Zeile (bei einem PDF mit Text auch im Text der Seite), lässt Mietfuchs die Zeile weg und nennt sie; ebenso einen Stand mit Leerzeichen zwischen den Ziffern („12 345“), denn ob das eine Zahl ist oder zwei, lässt sich nicht sicher sagen. Nennt die Zeile mehrere Daten (etwa Vorjahr und Ablesung), muss der Stand beim gelesenen Datum stehen, sonst fällt die Zeile weg; nennt sie nur ein anderes Datum oder stehen beim Datum mehrere Zahlen, die der Stand sein können (etwa Vorjahresstand und Verbrauch daneben), wird die Zeile eine Rückfrage, die Sie an der Liste prüfen und mit „Trotzdem einlesen“ bestätigen. Danach zeigt dieselbe Vorschau jeden Stand neben dem Text der Datei, bei einem Foto neben der Zeile, wie die KI sie gelesen hat; gespeichert wird erst mit „Einlesen“.' },
    ],
  },
  // #1024: Kosten aus einer CSV-Datei. Keine Rechtsaussage; das Beispiel rechnet cost-import.test.ts mit dem Plan nach.
  costImport: {
    topic: 'costs',
    title: 'Kosten einlesen',
    short: 'Statt jede Rechnung einzeln einzutippen, lesen Sie eine Tabelle als CSV-Datei ein: je Zeile Betrag und Kostenart, dazu möglichst der Zeitraum, das Rechnungsdatum und der Rechnungssteller. Vor dem Speichern zeigt eine Vorschau je Zeile, was geschieht; was unklar ist, fragt Mietfuchs, und der Verlauf nimmt das Einlesen in einem Schritt zurück.',
    example: 'Eine Versicherung über 365,00 € für 01.07.2024 bis 30.06.2025 wird nach Tagen auf die Abrechnungen 2024 (184,00 €) und 2025 (181,00 €) geteilt. „Müllgebühr“ kennt Mietfuchs nicht als Kostenart: Es schlägt „Müllabfuhr“ vor und wartet auf Ihre Wahl.',
    needed: 'Wenn Ihre Rechnungen schon in einer Tabelle stehen oder Sie mehrere Jahre nachtragen. Für eine einzelne Rechnung ist „+ Kostenposition anlegen“ der kürzere Weg, für Rechnungen als Datei der Eingang.',
  },
  // #1019: Wohnungen aus einer CSV-Datei. Keine Rechtsaussage; das Beispiel rechnet unit-import.test.ts mit dem Plan nach.
  unitImport: {
    topic: 'tenants',
    title: 'Wohnungen einlesen',
    short: 'Statt jede Wohnung einzeln anzulegen, lesen Sie in den Stammdaten eine Tabelle als CSV-Datei ein: je Zeile Name und Fläche, dazu möglichst Etage, Art und Nutzung. Eine schon angelegte Wohnung ändert das Einlesen nicht; Leeres ergänzt es, wenn Sie es wählen. Der Verlauf nimmt alles in einem Schritt zurück.',
    example: 'Angelegt ist die Wohnung EG links mit 65,5 m². Die Tabelle nennt EG links mit 68 m² und OG mit 70 m²: Angelegt wird nur OG. Zu EG links zeigt die Vorschau beide Flächen, gespeichert bleiben 65,5 m².',
    needed: 'Wenn Sie viele Wohnungen, Läden oder Stellplätze übernehmen. Für eine einzelne ist „+ Wohnung anlegen“ der kürzere Weg.',
  },
  // #1024: Zahlungen aus einer CSV-Datei. Keine Rechtsaussage; das Beispiel rechnet payment-import.test.ts mit dem Plan nach.
  paymentImport: {
    topic: 'tenants',
    title: 'Zahlungen einlesen',
    short: 'Statt jede Miete einzeln zu erfassen, lesen Sie im Mietkonto eine Tabelle als CSV-Datei ein: je Zeile Datum, Mieter und Betrag, dazu möglichst Wohnung, Zahlungsart und Monat. Kautionen werden als Kaution gebucht, nicht als Miete. Vor dem Speichern zeigt eine Vorschau je Zeile, was geschieht; was unklar ist, fragt Mietfuchs, und der Verlauf nimmt das Einlesen in einem Schritt zurück.',
    example: 'In der Wohnung OG wohnte bis 30.06.2024 Hans Alt, seitdem Lena Neu. Steht in der Tabelle nur „OG“, fragt Mietfuchs, wer gezahlt hat, oder ordnet auf Ihre Wahl nach dem Datum zu: Die Zahlung vom 03.05.2024 gehört dann Hans Alt, die vom 03.08.2024 Lena Neu.',
    needed: 'Wenn Sie frühere Zahlungen aus einer Tabelle übernehmen. Laufende Zahlungen ordnet der Reiter „Kontoauszug“ über die IBAN zu, und „Monate als bezahlt erfassen …“ genügt, wenn alles pünktlich kam.',
  },
  // #695, zweite Stufe: Mietverhältnisse aus einer CSV-Datei. Keine Rechtsaussage; das Beispiel rechnet guides.test.ts
  // mit dem Plan nach.
  tenancyImport: {
    topic: 'tenants',
    title: 'Mietverhältnisse einlesen',
    short: 'Statt jedes Mietverhältnis einzeln anzulegen, lesen Sie eine Tabelle als CSV-Datei ein: je Zeile Wohnung, Mieter, Einzug, Personen, Kaltmiete und Vorauszahlung. Eine Änderung steht in einer weiteren Zeile mit dem Tag in Gilt ab. Vor dem Speichern zeigt eine Vorschau, was angelegt wird; im Verlauf nehmen Sie das Einlesen in einem Schritt zurück.',
    example: 'Zwei Zeilen für Familie Müller mit Einzug am 01.03.2024: 180,00 € Vorauszahlung, dann 200,00 € ab 01.01.2025. Daraus wird 1 Mietverhältnis mit einer Staffel der Vorauszahlung: 180,00 € ab 03.2024 und 200,00 € ab 01.2025.',
    needed: 'Wenn Sie viele Mieter oder frühere Jahre aus einer Tabelle übernehmen. Für einen einzelnen Mieter ist „+ Mietverhältnis anlegen“ der kürzere Weg, und ein erfasstes Mietverhältnis ändern Sie immer im Formular.',
  },
  // #342: Einheit des Zählers; die Faktoren stehen in shared/meterUnits.ts.
  meterUnit: {
    topic: 'meters',
    title: 'Einheit des Zählers',
    short: `Die Einheit, in der ein Zähler seinen Stand zeigt: bei Wärme kWh, MWh oder GJ, bei Wasser m³ oder Liter, bei Strom kWh oder MWh. Stehen Zähler, die gemeinsam verteilt werden, in verschiedenen dieser Einheiten, rechnet Mietfuchs sie ineinander um.`,
    more: [
      `Eine Einheit, die Mietfuchs für die Sparte nicht kennt (etwa m³ an einem Wärmezähler), rechnet es nicht um: Es rechnet, als zeigten alle Zähler dieselbe Einheit, und warnt.`,
      `Beim Gaszähler der Heizanlage steht m³ vor. Der Versorger rechnet m³ mit Zustandszahl und Brennwert in kWh um, rund 10 kWh je m³. Ergibt der Gaszähler über eine Rechnung etwa ein Zehntel ihrer kWh, steht aber in kWh, fragt ein Hinweis, ob er in m³ zählt.`,
    ],
    example: 'Drei Wärmezähler zeigen kWh, einer MWh: 12.000 kWh, 15.000 kWh, 9.000 kWh und 16 MWh. Mietfuchs rechnet mit 16.000 kWh und verteilt nach 52.000 kWh. Ohne Umrechnung trüge der vierte Mieter fast nichts.',
    needed: 'Wenn Sie nach Verbrauch abrechnen. Wählen Sie auf der Seite Zähler die Einheit, die auf dem Zähler steht. Gaszähler zeigen m³, die Gasrechnung nennt kWh; das sind verschiedene Größen, die Mietfuchs nicht ineinander umrechnet. Den Gaszähler legen Sie deshalb in der Sparte „Sonstiges“ an.',
  },
  // #1263: BDEW-Anwendungshilfe „Identifikatoren in der Marktkommunikation“ 1.2, Kapitel 3 und 8.1, gelesen am 24.12.2026;
  // § 40 Abs. 2 Nr. 5 EnWG nennt die Nummer nur „für die Belieferung maßgebliche Identifikationsnummer“.
  marketLocation: {
    topic: 'meters',
    title: 'Marktlokation (MaLo)',
    short: 'Die elfstellige Nummer der Stelle, an der Strom bezogen oder eingespeist wird. Unter ihr führt der Versorger die Belieferung.',
    more: [
      'Sie gehört zur Verbrauchsstelle und nicht zum Gerät: Wird der Zähler gewechselt, bleibt sie dieselbe, nur die Zählernummer ändert sich.',
      'Bezug und Einspeisung, etwa einer Solaranlage, haben je eine eigene Nummer. Zeigt ein Zähler Haupt- und Nebentarif, gilt für beide dieselbe.',
    ],
    example: '41373559241: Die ersten zehn Ziffern sind die Nummer, die letzte ist eine Prüfziffer. Mit ihr erkennt Mietfuchs viele Tippfehler und weist darauf hin; speichern können Sie trotzdem.',
    norm: '§ 40 Abs. 2 Nr. 5 EnWG',
    needed: 'Freiwillig. Sie brauchen sie, wenn Sie einen Stromzähler anmelden, ummelden oder seinen Stand melden, etwa für den Allgemeinstrom oder eine leere Wohnung. Sie steht auf der Stromrechnung. Verbrauch und Abrechnung nutzen sie nicht.',
  },
  // #1023: Wortlaut § 556a Abs. 1 Satz 2 BGB gelesen am 25.12.2026. Ein Urteil zu HT und NT fand sich nicht; dass die Summe
  // genügt, steht deshalb als Auslegung da.
  twoTariffs: {
    topic: 'meters',
    title: 'Zwei Tarife (HT und NT)',
    short: 'Ein Stromzähler mit zwei Tarifen zeigt zwei Stände: HT (Hochtarif, meist tagsüber) und NT (Niedertarif, meist nachts). Mietfuchs fragt beide ab, zeigt den Verbrauch je Tarif und verteilt die Kosten nach der Summe.',
    more: [
      'Kosten, die vom erfassten Verbrauch abhängen, sind nach einem Maßstab umzulegen, der dem unterschiedlichen Verbrauch Rechnung trägt (§ 556a Abs. 1 Satz 2 BGB). Dass dafür die Summe aus HT und NT genügt, ist eine Auslegung; ein Urteil dazu haben wir nicht gefunden.',
      'Getrennte Preise je Tarif rechnet Mietfuchs nicht. Ist der Strom nachts viel günstiger und verbrauchen die Wohnungen nachts sehr unterschiedlich viel, zahlt mit der Summe die eine etwas zu viel und die andere etwas zu wenig.',
      'Viele Zähler zeigen Kennzahlen statt HT und NT: 1.8.1 und 1.8.2 sind die beiden Tarife. Welcher davon HT ist, ist je nach Netzbetreiber verschieden. Vergleichen Sie die Stände mit Ihrer Stromrechnung oder fragen Sie den Messstellenbetreiber. 1.8.0 ist die Summe; sie gehört weder zu HT noch zu NT. Verteilt wird die Summe; wichtig ist, die Tarife immer gleich zuzuordnen.',
      'Haben Sie bisher nur HT abgelesen, wählen Sie das beim Umstellen im Formular des Zählers aus und tragen den Stand NT am Tag der letzten Ablesung nach. Bis dahin zählt HT, danach die Summe. Zählt deshalb in einem Abrechnungszeitraum nur HT, weist die Abrechnung darauf hin.',
      'Wird ein Zähler mit einem Tarif gegen einen mit zweien getauscht, erfassen Sie einen Zählerwechsel und haken „Der neue Zähler hat zwei Tarife“ an. Zwei getrennte Zähler für HT und NT, die Sie schon angelegt haben, können so bleiben; verteilt wird gleich.',
    ],
    example: 'Am 31.12.2024 zeigt der Zähler HT 4.000 und NT 2.000 kWh, am 31.12.2025 HT 5.200 und NT 2.800 kWh. Verbraucht sind 1.200 kWh in HT und 800 kWh in NT, verteilt wird nach 2.000 kWh.',
    norm: '§ 556a Abs. 1 BGB',
    needed: 'Nur, wenn der Zähler zwei Stände zeigt, etwa bei einer Wärmepumpe, einer Nachtspeicherheizung oder einem Vertrag mit Nachtstrom. Wählen Sie im Formular des Zählers bei „Tarife“ zwei Tarife.',
  },
  // Heizung PR 21 (#98): Eichfrist. Wortlaut § 34, Anlage 7 und 8 MessEV, §§ 33, 37 MessEG und der Leitsatz c
  // von BGH VIII ZR 112/10 gelesen am 12.10.2026.
  meterCalibration: {
    topic: 'meters',
    title: 'Eichfrist',
    short: `Die Eichfrist von Kalt- und Warmwasserzählern und Wärmezählern beträgt ${CALIBRATION} Jahre. Sie beginnt mit dem Inverkehrbringen, vermutet im Jahr der Kennzeichnung (etwa „M22“), oder mit der Eichung (Jahreszahl der Eichmarke), und endet mit dem Ende des Jahres, in dem sie abläuft. Heizkostenverteiler sind nicht eichpflichtig.`,
    example: `Ein Kaltwasserzähler mit der Kennzeichnung „M${String(CALIBRATION_EXAMPLE_YEAR).slice(2)}“ ist bis Ende ${CALIBRATION_EXAMPLE_YEAR + CALIBRATION} geeicht. Die Ablesung vom 31.12.${CALIBRATION_EXAMPLE_YEAR + CALIBRATION} zählt noch als geeicht, die vom 01.01.${CALIBRATION_EXAMPLE_YEAR + CALIBRATION + 1} nicht mehr.`,
    norm: '§ 33, § 37 Abs. 1 MessEG; § 34, § 35 und Anlage 7 MessEV',
    needed:
      'Ja, wenn Sie nach Zählern abrechnen. Nach Ablauf darf ein Zähler nicht ungeeicht verwendet werden, und seine Werte dürfen nicht in die Abrechnung (§ 33, § 37 MessEG). ' +
      'Bestreitet ein Mieter dann die Werte, gilt nach dem Bundesgerichtshof: „Den von einem nicht (mehr) geeichten Messgerät abgelesenen Verbrauchswerten kommt die Vermutung ihrer Richtigkeit nicht zu. In diesem Fall muss der Vermieter im Prozess die Richtigkeit der abgelesenen Werte zur Überzeugung des Tatrichters nachweisen.“ (Urteil vom 17.11.2010, VIII ZR 112/10, Leitsatz c). Im entschiedenen Fall gelang das mit der Prüfung durch eine staatlich anerkannte Prüfstelle. ' +
      'Hat der Messdienst oder Versorger die Eichfrist im Stichprobenverfahren verlängern lassen (§ 35 MessEV), gilt das verlängerte Jahr; am Zähler ist das nicht zu sehen.',
  },
  directAssignment: {
    topic: 'costs',
    title: 'Direktzuordnung',
    short: 'Eine Rechnung gehört vollständig zu einer einzigen Wohnung und wird nicht verteilt.',
    example: 'Der Schornsteinfeger prüft nur die Gastherme in Wohnung B für 85 €: Die 85 € trägt allein Wohnung B.',
    needed: 'Selten, nur für Rechnungen, die eindeutig eine Wohnung betreffen.',
  },
  agreedShares: {
    topic: 'costs',
    title: 'Vereinbarte Anteile',
    short: 'Im Mietvertrag steht für jede Wohnung eine feste Quote in Prozent; was unter 100 Prozent bleibt, trägt der Vermieter.',
    example: 'Aufzug 2.000 €, vereinbart 40 % für Wohnung A und 35 % für B: A trägt 800 €, B 700 €, der Vermieter 500 €.',
    more: ['In der Anlage V gehört der Rest unter 100 Prozent nach Wohnfläche und Tagen allen beteiligten Wohnungen: Der Teil Ihrer eigenen ist privat, der einer verbilligt vermieteten wird gekürzt.'],
    norm: '§ 556a Abs. 1 BGB',
    needed: 'Nur wenn Ihr Mietvertrag solche Quoten nennt.',
  },
  // #704, Rechtslage gelesen am 27.11.2026 (shared/includesWater.ts): nur, was die genannten Entscheidungen tragen.
  combinedLine: {
    topic: 'costs',
    title: 'Sammelzeile',
    short: `Eine Zeile der Abrechnung, die mehrere Kostenarten in einem Betrag nennt, hier Heizung, Warmwasser, Kaltwasser und Abwasser laut Abrechnung des Messdienstes. Mietfuchs lässt die Sammelzeile zu, warnt in der Abrechnung und nennt je Mieter den Betrag der Zeile.`,
    more: [
      { heading: `Wann Zusammenfassen erlaubt ist`, text: `Eine Betriebskostenabrechnung muss die Kosten nach Kostenarten trennen; zusammenfassen darf sie nur Kostenarten, die sachlich eng zusammenhängen, etwa Frisch- und Abwasser bei einheitlicher Umlage.` },
      { heading: `Folgen einer unzulässigen Zusammenfassung`, text: `Eine unzulässige Zusammenfassung ist ein formeller Mangel dieser Position, und nach Ablauf der Abrechnungsfrist lässt er sich nicht mehr heilen: Eine Nachforderung aus der Position ist dann verloren; für die Vorauszahlungen lässt sich eine Abrechnung mit getrennten Positionen nachreichen. ${COMBINED_LINE_RISK} Einzeln ausgewiesen dürfen Kaltwasser und Entwässerung in der Heizkostenabrechnung stehen.` },
    ],
    example: `Der Messdienst nennt für Wohnung A 1.823,40 € aus Heizung, Warmwasser, Kaltwasser und Abwasser, der Mieter hat 1.500 € vorausgezahlt. Hält ein Gericht die Zeile für einen Formfehler, sind die 323,40 € Nachforderung nach Ablauf der Abrechnungsfrist verloren.`,
    exampleMore: [
      `Ausführlich: Der Messdienst nennt für Wohnung A 1.823,40 € aus Heizung, Warmwasser, Kaltwasser und Abwasser, und der Mieter hat 1.500 € vorausgezahlt; sonst ist in diesem Beispiel nichts abgerechnet.`,
      `Hält ein Gericht die Zeile für einen Formfehler, sind die 323,40 € Nachforderung nach Ablauf der Abrechnungsfrist verloren.`,
      `Nennt die Einzelabrechnung 1.240 € für Heizung und Warmwasser und 583,40 € für Kaltwasser und Abwasser, erfassen Sie zwei Positionen mit diesen Beträgen.`,
    ],
    norm: COMBINED_LINE_NORM,
    needed: 'Nur, wenn Sie den Haken „Der Betrag enthält auch Kaltwasser und Abwasser“ setzen. Nennt die Einzelabrechnung des Messdienstes die Kosten getrennt, brauchen Sie ihn nicht.',
  },
  individualAmounts: {
    topic: 'costs',
    title: 'Einzelbeträge',
    short: `Die Beträge je Mieter stehen schon fest, etwa in der Abrechnung eines Messdienstes, und werden unverändert übernommen. Gemeint sind die Kosten des Mieters: Nennt die Abrechnung auch Vorauszahlungen und eine Nachzahlung oder ein Guthaben, zählt die Zeile mit den Kosten, denn die Vorauszahlungen rechnet Mietfuchs aus dem Mietverhältnis selbst an.`,
    more: [
      { heading: `Ohne Betrag für Ihre eigene Wohnung`, text: `Den Mietern berechnet Mietfuchs nur ihre Beträge. Für die Steuer geht, was sie vom Rechnungsbetrag offen lassen, nach Wohnfläche und Tagen an alle Wohnungen und Zeiten ohne Betrag; der Teil Ihrer eigenen Wohnung ist privat. Das ist eine Auslegung; genauer wird es, wenn Sie den Betrag für Ihre Wohnung eintragen.` },
      { heading: `Heizung und Wasser in einem Betrag`, text: `Rechnet der Messdienst Heizung, Warmwasser, Kaltwasser und Abwasser in einem Betrag je Nutzer ab, tragen Sie diesen Betrag an einer Position „Heizung und Warmwasser“ ein und setzen den Haken „${INCLUDES_WATER_LABEL}“: Die Abrechnung des Mieters nennt die Zeile dann mit dem Zusatz „${INCLUDES_WATER_SUFFIX}“, die Beträge bleiben. ${COMBINED_LINE_RISK} Die Einzelabrechnung des Messdienstes legen Sie bei, denn sie schlüsselt die Kostenarten auf. Eine eigene Position „Wasser/Abwasser“ für dieselben Kosten steht dann nicht daneben.` },
      { heading: `Messdienst weist CO₂-Anteil nur aus`, text: `Das passt nur, wenn der Messdienst den CO₂-Anteil des Vermieters vor der Verteilung abgezogen hat; weist er ihn nur aus, erfassen Sie Heizung und Warmwasser und das Wasser als getrennte Positionen.` },
    ],
    example: 'Die Heizkostenabrechnung des Messdienstes über 3.000 € nennt 1.240 € für Wohnung A und 1.160 € für B; 600 € entfallen auf Ihre eigene Wohnung.',
    needed: 'Wenn ein Dienstleister wie ein Messdienst bereits je Wohnung abgerechnet hat.',
  },
  participants: {
    topic: 'costs',
    title: 'Teilnehmende Wohnungen',
    short: 'Eine Rechnung betrifft nur einen Teil der Wohnungen und wird nur auf diese verteilt.',
    example: 'Der Aufzug 1.800 € im Jahr dient nur den drei Wohnungen im Hinterhaus: Nur ihre 210 m² bilden die Verteilbasis.',
    needed: 'Nur wenn nicht alle Wohnungen eine Einrichtung nutzen, etwa Aufzug, Waschküche oder ein zweites Haus.',
  },
  mea: {
    topic: 'condo',
    title: 'Miteigentumsanteile (MEA)',
    short: 'Der Anteil einer Eigentumswohnung am gemeinsamen Eigentum, meist in Tausendsteln; nach ihm verteilt die Gemeinschaft ihre Kosten.',
    example: 'Ihre Wohnung hat 85 von 1.000 MEA. Die Gebäudeversicherung der Anlage über 6.000 € kostet Sie 85/1.000 × 6.000 = 510 €.',
    norm: '§ 16 Abs. 1 und 2 WEG, § 556a Abs. 3 BGB',
    needed: 'Nur bei einer vermieteten Eigentumswohnung. Ohne andere Vereinbarung gilt der Maßstab der Gemeinschaft auch gegenüber dem Mieter, sofern er nicht unbillig ist. Haben Sie mehrere Wohnungen in derselben Anlage, verteilt Mietfuchs den Betrag „laut Gemeinschaftsabrechnung“ auf sie nach Miteigentumsanteilen oder Fläche, nicht nach ihrem Verbrauch; für Heizkosten übernehmen Sie dann besser die Beträge je Wohnung aus der Heizkostenabrechnung als Einzelbeträge.',
  },
  noConnection: {
    topic: 'meters',
    title: 'Einheit ohne Anschluss',
    short: 'Eine Einheit, die für eine Zählerart gar keinen Anschluss hat, etwa eine Garage ohne Wasser; ihr fehlt dann kein Zähler, und Verbrauchskosten dieser Art betreffen sie nicht.',
    example: 'Wasser 600 € nach Verbrauch, zwei Wohnungen mit 40 und 20 m³ gemessen, dazu eine vermietete Garage ohne Wasser: Die Wohnungen tragen 400 € und 200 €, die Garage nichts, und Mietfuchs warnt nicht vor einem fehlenden Zähler.',
    exampleMore: [
      'Eine Wohnung mit Boiler hat 100 m³ am Kaltwasserzähler und dahinter 30 m³ am Warmwasserzähler. Ohne das Häkchen „Warmwasser“ zählt sie mit 100 m³, mit dem Häkchen mit 130 m³, weil Mietfuchs dann von einer eigenen Leitung aus der zentralen Anlage ausgeht.',
    ],
    needed: 'Nur wenn eine Einheit eines Objekts mit Zählern keinen Anschluss dieser Art hat, beim Warmwasser auch, wenn ein Boiler oder Durchlauferhitzer das Wasser in der Wohnung erwärmt. Im Normalfall bleiben alle Häkchen gesetzt.',
  },
  homeownersStatement: {
    topic: 'condo',
    title: 'Hausgeldabrechnung',
    short: 'Die Jahresabrechnung der Eigentümergemeinschaft; aus ihr übernehmen Sie für die Betriebskostenabrechnung nur die umlagefähigen Kosten.',
    example: `Hausgeld 3.600 € im Jahr, davon 1.900 € umlagefähig (Versicherung, Müll, Allgemeinstrom, Hausmeister). Verwaltergebühr 360 € und Reparaturen 440 € tragen Sie selbst und setzen sie als Werbungskosten an.`,
    exampleMore: [
      `Die Zuführung zur Rücklage von 900 € tragen Sie ebenfalls selbst, abziehbar ist sie aber erst, wenn die Gemeinschaft sie ausgibt (siehe Erhaltungsrücklage).`,
      `Die Grundsteuer steht nicht darin, sie kommt mit eigenem Bescheid an Sie.`,
    ],
    norm: '§ 28 WEG, § 556a Abs. 3 BGB',
    needed: 'Nur bei einer vermieteten Eigentumswohnung. Weist sie Entnahmen aus der Erhaltungsrücklage aus, erfassen Sie Ihren Anteil daran als „Entnahme Erhaltungsrücklage“ (siehe Erhaltungsrücklage).',
  },
  homeownersFee: {
    topic: 'condo',
    title: 'Hausgeld (Vorschuss)',
    short: 'Der monatliche Vorschuss, den Sie als Eigentümer an die Gemeinschaft zahlen, festgelegt im Wirtschaftsplan; er ist eine Vorauszahlung und noch keine Abrechnung. Erst die Hausgeldabrechnung nach Ende des Jahres sagt, welche Kosten wirklich angefallen sind, und ein Teil des Vorschusses ist meist die Zuführung zur Erhaltungsrücklage.',
    example: `Hausgeld 300 € im Monat, also 3.600 € im Jahr, davon 900 € Zuführung zur Erhaltungsrücklage: Im Jahr der Zahlung sind 2.700 € als Werbungskosten abziehbar, die 900 € erst, wenn die Gemeinschaft sie für eine Erhaltungsmaßnahme ausgibt.`,
    exampleMore: [
      `Eine Nachzahlung aus der Hausgeldabrechnung zählt im Jahr, in dem Sie sie bezahlen.`,
    ],
    norm: '§ 28 WEG; § 11 Abs. 2 EStG',
    needed: 'Nur bei einer vermieteten Eigentumswohnung. Für die Betriebskostenabrechnung Ihres Mieters zählt nicht der Vorschuss, sondern die Hausgeldabrechnung: Aus ihr übernehmen Sie die umlagefähigen Kosten. Für die Steuer zählt dagegen, wann das Geld abfließt, also der gezahlte Vorschuss im Jahr der Zahlung, ohne den Anteil der Erhaltungsrücklage. Mietfuchs stellt eine Position in das Jahr ihrer Abrechnung; haben Sie in einem anderen Jahr gezahlt, etwa eine Nachzahlung im Folgejahr, tragen Sie an der Position das Zahlungsdatum ein (siehe Zahlungsdatum).',
  },
  reserveFund: {
    topic: 'condo',
    title: 'Erhaltungsrücklage',
    short: 'Ein Teil des Hausgelds einer Eigentumswohnung, den die Gemeinschaft für künftige Reparaturen ansammelt; als Werbungskosten abziehbar ist er erst, wenn und soweit die Gemeinschaft das Geld für Erhaltungsmaßnahmen ausgibt, nicht schon bei der Zahlung.',
    example: 'Hausgeld 3.600 € im Jahr, davon 900 € Zuführung zur Erhaltungsrücklage: Sofort abziehbar sind höchstens 3.600 − 900 = 2.700 €. Bezahlt die Gemeinschaft zwei Jahre später aus der Rücklage eine Dachreparatur, ist Ihr Anteil daran erst in diesem Jahr Werbungskosten.',
    norm: '§ 19 Abs. 2 Nr. 4 WEG; § 9 Abs. 1 EStG; BFH, Urteil vom 14.01.2025, IX R 19/24',
    needed: `Nur bei einer vermieteten Eigentumswohnung. Erfassen Sie die Zuführung als Kostenart „Zuführung Erhaltungsrücklage“; Mietfuchs legt sie nicht auf den Mieter um und weist sie in der Steuerübersicht getrennt von den Werbungskosten aus. Bezahlt die Gemeinschaft eine Erhaltungsmaßnahme aus der Rücklage, erfassen Sie Ihren Anteil laut Hausgeldabrechnung als „Entnahme Erhaltungsrücklage“, ohne Zahlungsdatum: Er zählt im Jahr, in dem die Gemeinschaft das Geld ausgibt, nicht wenn Sie Ihr Hausgeld zahlen, und gehört in der Anlage V zu den Erhaltungsaufwendungen (2024 und 2025 Zeile 55, für verhältnismäßig aufgeteilten Aufwand Zeile 56). Das gilt auch für eine Rücklage, die Sie beim Kauf miterworben haben. Geht die Maßnahme über die Erhaltung hinaus, etwa ein neuer Aufzug oder ein Anbau, sind es Herstellungskosten; sie wirken über die Abschreibung, die Mietfuchs nicht rechnet. Eine Sonderumlage zählt nach derselben Begründung erst, wenn die Gemeinschaft sie für die Maßnahme ausgibt. In den ${ACQ_YEARS} Jahren nach dem Kauf zählen Entnahmen bei der Grenze für anschaffungsnahe Herstellungskosten mit (siehe Anschaffungsnahe Herstellungskosten).`,
  },
  // #96 PR 2 (Entwurf A4.4, Durchsicht X6): der Begriff zum gemeinsamen Hinweis `acquisitionRelated` der Steuerübersicht.
  // Wortlaut von § 6 Abs. 1 Nr. 1a EStG gelesen am 31.10.2026 auf gesetze-im-internet.de, Grenze und Zeitraum aus dem
  // Register (`estg.acquisition-related`); dass Entnahmen aus der Rücklage mitzählen: BFH, Urteil vom 14.01.2025,
  // IX R 19/24, Rz. 24. Verwaltungsauffassung: BMF-Schreiben vom 26.01.2026, IV C 1 - S 2253/00082/001/064 (BStBl-Fundstelle
  // nicht gefunden, gelesen in einer Kopie), Rn. 54 (Grenze), 62 (taggenau ab dem Übergang), 63 (zum Fristende weder
  // abgeschlossen noch bezahlt). Bezugsgröße sind die Anschaffungskosten des Gebäudes samt anteiliger Nebenkosten
  // (Durchsicht K5); das Beispiel teilt Kaufpreis und Nebenkosten im selben Verhältnis auf Gebäude und Boden.
  acquisitionRelatedCosts: {
    topic: 'tax',
    title: 'Anschaffungsnahe Herstellungskosten',
    short: `Aufwendungen für Instandsetzung und Modernisierung, die innerhalb von ${ACQ_YEARS} Jahren nach der Anschaffung eines Gebäudes durchgeführt werden und ohne Umsatzsteuer zusammen mehr als ${ACQ.percent} % der Anschaffungskosten des Gebäudes ausmachen, einschließlich der anteiligen Nebenkosten des Kaufs; sie sind dann keine sofort abziehbaren Werbungskosten, sondern Herstellungskosten und wirken nur über die Abschreibung.`,
    example: `Kaufpreis 250.000 €, davon 200.000 € für das Gebäude; auf das Gebäude entfallen 80 % der Nebenkosten von 20.000 €, also 16.000 €. Anschaffungskosten des Gebäudes damit 216.000 €, die Grenze ${ACQ.percent} % davon ${acqDe(216000 * ACQ.percent / 100)} €.`,
    exampleMore: [
      `Ausführlich: Kaufpreis 250.000 €, davon 200.000 € für das Gebäude und 50.000 € für Grund und Boden. Grunderwerbsteuer, Notar und Grundbuch kosten zusammen 20.000 €; auf das Gebäude entfallen davon ebenso 80 %, also 16.000 €.`,
      `Die Anschaffungskosten des Gebäudes sind damit 216.000 €, die Grenze ${ACQ.percent} % davon ${acqDe(216000 * ACQ.percent / 100)} €.`,
      `Werden in den ${ACQ_YEARS} Jahren nach dem Übergang Bad und Fenster für zusammen 34.000 € ohne Umsatzsteuer erneuert, liegen die Aufwendungen über der Grenze: Alle 34.000 € gehören zu den Herstellungskosten, nicht nur die ${acqDe(34000 - 216000 * ACQ.percent / 100)} € darüber.`,
      `Wären es 32.000 €, blieben sie unter der Grenze und sofort abziehbar, obwohl sie mehr sind als ${ACQ.percent} % des Kaufpreises für das Gebäude allein (${acqDe(200000 * ACQ.percent / 100)} €).`,
    ],
    norm: '§ 6 Abs. 1 Nr. 1a EStG; § 9 Abs. 5 Satz 2 EStG; BMF-Schreiben vom 26.01.2026, IV C 1 - S 2253/00082/001/064, Rn. 54 und 60 bis 68; BFH, Urteil vom 14.01.2025, IX R 19/24',
    needed: `Nur wenn Sie das Gebäude oder die Wohnung in den letzten ${ACQ_YEARS} Jahren gekauft haben. Die Frist läuft taggenau ab dem Übergang von Besitz, Nutzen und Lasten laut Kaufvertrag, nicht ab dem Tag des Kaufvertrags; tragen Sie das Datum in den Stammdaten beim Objekt unter „Für die Steuer (Anlage V)“ als Eigentumsübergang ein. Zum Ende der Frist müssen die Arbeiten weder abgeschlossen noch bezahlt sein: Was bis dahin ausgeführt wurde, zählt mit, auch wenn die Rechnung später kommt. Tragen Sie dort auch die Anschaffungskosten des Gebäudes ein, rechnet die Steuerübersicht die Summe nach dem Tag der Leistung und warnt ab einem Anteil der Grenze (Vorgabe 80 %); ohne die Anschaffungskosten rechnet Mietfuchs die Grenze nicht und weist in diesen Jahren und im Jahr nach dem Ende der Frist nur darauf hin. Mit zählen auch Ihr Anteil an Entnahmen aus der Erhaltungsrücklage und auf mehrere Jahre verteilter Erhaltungsaufwand; nicht mit zählen Erweiterungen und Erhaltungsarbeiten, die jährlich üblicherweise anfallen. Prüfen Sie die Grenze bitte mit Ihrem Steuerberater.`,
  },
  // #262 PR 3 (Entwurf 2026-10-30-erhaltungsaufwand-verteilen-design.md, E-13; Durchsicht K8, K9): § 82b EStDV am Wortlaut gelesen
  // (gesetze-im-internet.de). Wahl im Jahr der Zahlung und kein Übertrag eines Anteils in ein anderes Jahr: H 21.1 EStH
  // und Fachliteratur (Entwurf, Tabelle „Was Rechtsprechung und Verwaltung ergänzen“). Eigentumswohnung als Gebäude im
  // Sinne der Vorschrift und eine Wahl je Rechnung sind Entscheidungen von Mietfuchs (E-10, U-2) und so benannt.
  // #262 PR 4: Abs. 2 (vorzeitiges Ende) am Wortlaut; Tod nach BFH IX R 31/19 (Rest beim Erblasser); R 21.1 Abs. 6 Sätze 2
  // und 3 EStR 2012 (Fortführung durch den Rechtsnachfolger) gelten danach als überholt (Fußnote der amtlichen Hinweise).
  // Schenkung als Auslegung gekennzeichnet; FG Münster 4 K 422/15 E lehnt die Übertragung auf einen Einzelrechtsnachfolger ab.
  spread82b: {
    topic: 'tax',
    title: 'Erhaltungsaufwand verteilen (§ 82b EStDV)',
    short: 'Größere Aufwendungen für die Erhaltung eines Gebäudes, das nicht zu einem Betriebsvermögen gehört und überwiegend Wohnzwecken dient, dürfen Sie statt ganz im Jahr der Zahlung gleichmäßig auf zwei bis fünf Jahre verteilen.',
    example: `Sie lassen 2026 das Dach für 10.000 € erneuern und verteilen auf 3 Jahre. Ohne privaten Teil ziehen Sie 2026 3.333,34 € ab, 2027 und 2028 je 3.333,33 € (der Rest-Cent im ersten Jahr).`,
    exampleMore: [
      `Bewohnen Sie 40 % der Fläche selbst, sind 4.000 € privat; verteilt werden die übrigen 6.000 €, je 2.000 €.`,
      `Der private Teil steht im Jahr der Zahlung fest: Vermieten Sie Ihre Wohnung 2027, bleiben es 2.000 € im Jahr.`,
      `Vermieten Sie eine Wohnung verbilligt, kürzt Mietfuchs den Anteil jedes Jahres mit der Quote dieses Jahres, wie jede andere Ausgabe des Jahres.`,
    ],
    norm: '§ 82b EStDV; § 11 Abs. 2 EStG; H 21.1 EStH; BFH, Urteil vom 10.11.2020, IX R 31/19, BStBl 2021 II S. 474; FG Münster, Urteil vom 15.04.2016, 4 K 422/15 E, und BFH, Urteil vom 13.03.2018, IX R 22/17 (beide zum Vorbehaltsnießbrauch)',
    needed: 'Nur wenn Sie eine größere Reparatur nicht in einem Jahr absetzen wollen, etwa weil Ihre Einkünfte in den Folgejahren höher sind. Voraussetzungen: Das Gebäude gehört zu Ihrem Privatvermögen und dient überwiegend Wohnzwecken, das heißt, die Wohnräume haben mehr als die Hälfte der gesamten Nutzfläche (Garagen, die zum Gebäude gehören, zählen ohne Rücksicht auf ihre tatsächliche Nutzung als Wohnräume, soweit in ihnen nicht mehr als ein Personenkraftwagen für jede Wohnung untergestellt werden kann); eine Ferienwohnung für wechselnde Gäste dient nicht Wohnzwecken (BFH, Urteil vom 04.09.2000, IX R 75/99). Bei einer Eigentumswohnung misst Mietfuchs das an der Wohnung (Auslegung). Wählen Sie die Verteilung an der Kostenposition unter „Weitere Angaben“; es geht nur bei „Nicht umlagefähig“ und „Entnahme Erhaltungsrücklage“. Verteilen Sie dort nur Erhaltungsaufwand: „Nicht umlagefähig“ umfasst auch Verwaltungskosten und Zinsen, die kein Erhaltungsaufwand sind. Die Wahl treffen Sie in der Erklärung des Jahres der Zahlung, und sie bindet die Folgejahre: Jeder Anteil gehört in die Erklärung seines Jahres und lässt sich nicht in ein anderes Jahr verschieben. Haben Sie den Aufwand im Jahr der Zahlung weder abgezogen noch verteilt, lässt sich der Rest noch auf die Folgejahre verteilen, ohne den Anteil des ersten Jahres (BFH, Urteil vom 27.10.1992, IX R 152/89); das rechnet Mietfuchs nicht. Mietfuchs führt eine Wahl je Rechnung, auch wenn Sie eine Rechnung in zwei Jahren bezahlt haben; rechtlich dürften Sie dann je Jahr verschieden wählen. Gehört das Gebäude mehreren Eigentümern, verteilen alle auf denselben Zeitraum. Verkaufen Sie das Gebäude während der Verteilung, bringen Sie es in ein Betriebsvermögen ein oder vermieten Sie es nicht mehr, ziehen Sie den noch nicht abgezogenen Rest in diesem Jahr ab (§ 82b Abs. 2 EStDV). Archivieren Sie das Objekt als „verkauft“, rechnet Mietfuchs das im Jahr des Übergangs von selbst; sonst, oder wenn Sie die Vermietung schon vor dem Verkauf aufgegeben haben, tragen Sie das Jahr in den Stammdaten beim Objekt ein; ein Jahr nach dem Verkauf wirkt nicht. Was Sie erst nach dem Jahr des Verkaufs oder der Übertragung bezahlen, verteilt Mietfuchs nicht. Im Erbfall zieht der Verstorbene den Rest im Todesjahr ab, die Erben führen die Verteilung nicht fort (BFH, Urteil vom 10.11.2020, IX R 31/19). Bei einer Schenkung behandelt Mietfuchs es ebenso; das ist eine Auslegung: Wer geschenkt bekommt, führt die Verteilung nicht fort (FG Münster, Urteil vom 15.04.2016, 4 K 422/15 E, und BFH, Urteil vom 13.03.2018, IX R 22/17, beide zu einem Vorbehaltsnießbrauch); zum Abzug beim Schenker sagen beide nichts. R 21.1 Abs. 6 Sätze 2 und 3 EStR 2012, nach denen er fortführen durfte, sind durch das Urteil von 2020 überholt. Fragen Sie im Zweifel Ihren Steuerberater. Ein Baudenkmal oder ein Gebäude im Sanierungsgebiet hat eigene Vorschriften mit Bescheinigung (§§ 11a, 11b EStG), die Mietfuchs nicht rechnet. In den ersten Jahren nach dem Kauf kann eine Reparatur zu den anschaffungsnahen Herstellungskosten gehören; dann wird sie nicht verteilt, sondern abgeschrieben.',
  },
  labor35a: {
    topic: 'tax',
    title: 'Lohnanteil nach § 35a EStG',
    short: `Der Teil einer Rechnung, der auf Arbeit entfällt, einschließlich Maschinen- und Fahrtkosten und Umsatzsteuer, ohne Material. Weist die Abrechnung den Anteil des Mieters daran aus oder bescheinigen Sie ihn, kann er 20 Prozent davon unmittelbar von seiner Einkommensteuer abziehen, je Haushalt und Jahr höchstens 4.000 € für haushaltsnahe Dienstleistungen und 1.200 € für Handwerkerleistungen, über alle Rechnungen zusammen.`,
    more: [
      `Voraussetzung ist, dass die Rechnung unbar an den Handwerker oder Dienstleister bezahlt wurde.`,
      `Weil je Art ein eigener Höchstbetrag gilt, nennt die Bescheinigung je Art eine Zwischensumme. Haushaltsnahe Dienstleistungen sind etwa Hausmeister, Treppenhausreinigung, Gartenpflege und Winterdienst auf dem Gehweg, Handwerkerleistungen etwa Schornsteinfeger, Wartung und Reparatur. Die Wartung des Aufzugs oder der Heizung zählt also als Handwerkerleistung. Nicht begünstigt sind etwa Müllabfuhr, Reinigung und Winterdienst der Fahrbahn, Miete und Ablesung von Zählern, die Heizkostenabrechnung und die Verwaltung; dort tragen Sie keinen Lohnanteil ein.`,
      `Beschäftigen Sie den Hausmeister als Minijob, zählt sein Lohn als haushaltsnahe Dienstleistung, denn Vermieter können nicht am Haushaltsscheckverfahren teilnehmen. Ist er sozialversicherungspflichtig angestellt, wählen Sie „Sozialversicherungspflichtige Beschäftigung“; die 4.000 € gelten für diese und Dienstleistungen zusammen.`,
      `Wählen Sie die Art an der Kostenposition neben dem Lohnanteil; Mietfuchs schlägt sie nach Kostenart und Beschreibung vor. Fallen in einer Rechnung beide Arten an, erfassen Sie sie als zwei Positionen. Ohne Angabe steht der Betrag als „Art nicht angegeben“ in der Bescheinigung. Über die Anerkennung entscheidet das Finanzamt.`,
    ],
    example: 'Gartenpflege 1.000 €, davon Lohn 800 €: Trägt der Mieter 250 € der Rechnung, entfallen davon 200 € auf Lohn, und er kann 20 % davon abziehen, also 40 €.',
    norm: '§ 35a Abs. 2, 3 und 5 EStG; BMF-Schreiben vom 09.11.2016 (BStBl I S. 1213), geändert am 01.09.2021 (BStBl I S. 1494), Rdnr. 7, 11, 26, 27 und 39, Anlagen 1 und 2',
    needed: 'Nicht Pflicht, aber für Ihre Mieter bares Geld. Den Lohnanteil finden Sie auf der Rechnung des Handwerkers oder Dienstleisters.',
  },
  settlementDeadline: {
    topic: 'period',
    title: 'Abrechnungsfrist',
    short: 'Die Abrechnung muss dem Mieter spätestens zwölf Monate nach Ende des Abrechnungszeitraums zugehen, sonst können Sie in der Regel keine Nachzahlung mehr verlangen; ausgenommen ist nur eine Verspätung, die Sie nicht zu vertreten haben.',
    example: 'Abrechnung für 2025: Sie muss bis zum 31.12.2026 beim Mieter sein. Kommt sie am 02.01.2027, entfällt eine Nachzahlung von 200 €; ein Guthaben des Mieters bleibt fällig.',
    norm: '§ 556 Abs. 3 BGB; BGH, Urteil vom 20.05.2026, VIII ZR 6/24; BGH, Urteil vom 12.12.2007, VIII ZR 190/06, Rn. 13; BGH, Urteil vom 17.11.2004, VIII ZR 115/04; BGH, Urteil vom 05.07.2006, VIII ZR 220/05, Rn. 19',
    needed: 'Ja, für jede Abrechnung. Es zählt der Zugang beim Mieter, nicht das Absenden. Bei einer Eigentumswohnung gilt die Frist auch, wenn die Hausgeldabrechnung noch fehlt. Liegt der Grundsteuerbescheid ohne Ihr Verschulden noch nicht vor, oder haben Sie gegen ihn, den Grundsteuerwert- oder den Messbescheid Einspruch eingelegt, dürfen Sie mit der Grundsteuer warten, bis der endgültige Bescheid da oder über den Einspruch entschieden ist. Rechnen Sie das Übrige trotzdem fristgerecht ab, behalten Sie sich die Grundsteuer ausdrücklich vor und fordern Sie sie im Regelfall innerhalb von drei Monaten danach. Den Vorbehalt setzen Sie in der Rückfrage beim Abschließen; danach legen Sie auf derselben Seite die Nachberechnung an. Mietfuchs zeigt die Frist auf der Seite Abrechnung; sind Kosten wegen fehlender oder widersprüchlicher Angaben noch nicht verteilt, nennt es sie dazu unter „Zu prüfen“ und in den Rückfragen vor Drucken und Abschließen, denn eine spätere Berichtigung darf das Ergebnis der rechtzeitig zugegangenen Abrechnung nicht übersteigen. Schließen Sie die Abrechnung vor dem Versand ab; ist sie an die Mieter gegangen, halten Sie den Tag mit „Als versendet markieren“ fest, und Mietfuchs vergleicht ihn mit der Frist. Die Frist läuft je Mieter: Hat einer seine Abrechnung noch nicht, etwa weil nach dem Auszug die Anschrift fehlt, wählen Sie bei ihm „Versand …“ und „Noch nicht versendet“; dann bleibt sie für ihn offen, und das Cockpit nennt ihn. Planen Sie den Weg bis zum Zugang ein. Öffnen Sie eine versendete Abrechnung wieder, sagt Mietfuchs vorher, bis wann eine berichtigte Fassung zugehen muss, wenn sie mehr nachfordern soll; was die Mieter bekommen haben, bleibt unter „Frühere Abschlüsse“ erhalten. Einen Fehler in der Berechnung dürfen Sie bis zum Ende der Frist auch zulasten des Mieters berichtigen, danach nur noch so, dass er weder bei einer einzelnen Position noch insgesamt mehr zahlt. Zu seinen Gunsten geht es auch danach; verlangen kann er es in der Regel nur, solange die Einwendungsfrist läuft oder wenn er darin widersprochen hat. Weicht die heutige Rechnung von einer abgeschlossenen Abrechnung ab, sagt Mietfuchs, ob sich Ihre Angaben geändert haben oder ob es selbst heute anders rechnet, soweit sich das noch feststellen lässt.',
  },
  // #1021: Abschließen mit Vorbehalt und Nachberechnung; Fundstellen wie bei der Abrechnungsfrist
  settlementSupplement: {
    topic: 'period',
    title: 'Vorbehalt und Nachberechnung',
    short: 'Fehlt noch eine Rechnung, etwa der Grundsteuerbescheid, rechnen Sie das Übrige fristgerecht ab und behalten sich diese Kostenart ausdrücklich vor. Kommt die Rechnung, fordern oder erstatten Sie mit einer Nachberechnung nur den Unterschied.',
    more: [
      { heading: 'So geht es in Mietfuchs', text: 'Wählen Sie beim Abschließen unter „Eine Rechnung steht noch aus?“ die Kostenart; das Anschreiben nennt den Vorbehalt. Kommt die Rechnung, erfassen Sie sie bei den Kosten dieses Zeitraums und legen auf der Seite Abrechnung in der Karte „Nachberechnung“ die Nachberechnung an. Sie hat je Mieter ein eigenes Schreiben, und das Ergebnis steht als eigener Posten im Mietkonto. Die versandte Abrechnung bleibt, wie sie ist.' },
      { heading: 'Nach Ablauf der Abrechnungsfrist', text: 'Ein Guthaben geben Sie auch dann weiter. Eine Nachzahlung können Sie nur noch fordern, wenn Sie die Verspätung nicht zu vertreten haben, im Regelfall innerhalb von drei Monaten, nachdem die Unterlagen bei Ihnen eingegangen sind. Lagen sie Ihnen schon vor Ablauf der Frist vor, gelten die drei Monate nicht. Mietfuchs gibt deshalb nach der Frist von sich aus nur Guthaben weiter.' },
      { heading: 'Wann es nicht geht', text: 'Für eine getrennte Heizkostenabrechnung und für Mieter mit Umsatzsteuer gibt es keine Nachberechnung. Dort öffnen Sie die Abrechnung wieder und versenden eine berichtigte.' },
    ],
    example: 'Die Grundsteuer steht mit 800 € wie im Vorjahr in der Abrechnung, vorbehalten. Der Bescheid lautet auf 1.000 €. Ein Mieter mit 30 % der Fläche trägt 300 € statt 240 €; die Nachberechnung fordert 60 €.',
    norm: '§ 556 Abs. 3 Satz 3 BGB; BGH, Urteil vom 05.07.2006, VIII ZR 220/05',
    needed: 'Nur wenn beim Abschließen noch eine Rechnung oder ein Bescheid fehlt.',
  },
  // #316 (E19): Abrechnungsfrist bei Gewerbe. § 578 BGB verweist nicht auf § 556 Abs. 3 BGB; der Bundesgerichtshof
  // wendet die Ausschlussregel nicht entsprechend an und verlangt eine angemessene Frist (Urteil vom 27.01.2010, XII ZR 22/07).
  commercialSettlementDeadline: {
    topic: 'period',
    title: 'Abrechnungsfrist bei Gewerbe',
    short: 'Für Gewerbe gilt die Frist für Wohnraum nicht. Abzurechnen ist in angemessener Frist, in der Regel bis zwölf Monate nach Ende des Zeitraums, sofern Ihr Vertrag nichts anderes sagt. Eine spätere Nachforderung bleibt möglich.',
    example: 'Laden, Abrechnung für 2025: Mietfuchs nennt den 31.12.2026 als Anhalt. Rechnen Sie erst im März 2027 ab, können Sie eine Nachzahlung trotzdem verlangen; bis dahin kann der Mieter laufende Vorauszahlungen zurückhalten.',
    norm: '§ 578 BGB; BGH, Urteil vom 27.01.2010, XII ZR 22/07',
    needed: 'Ja, wenn Ihr Vertrag Vorauszahlungen vorsieht. Mietfuchs zeigt das Datum unter „Demnächst fällig“ nur als Anhalt, nie als abgelaufen, wenn im Zeitraum nur Einheiten abgerechnet werden, die als Gewerbe, Stellplatz oder Lager gewählt sind. Was Ihr Vertrag zur Frist sagt, geht vor.',
  },
  // #190: Einwendungsfrist des Mieters. § 556 Abs. 3 Satz 5 und 6 BGB am 20.11.2026 auf gesetze-im-internet.de gelesen;
  // die Rechenweise bis zum Monatsende ist eine Auslegung (`practice.objection-end-of-month`), Beispiel nachgerechnet in
  // server/test/fristen-cockpit.test.ts.
  objectionDeadline: {
    topic: 'period',
    title: 'Einwendungsfrist',
    short: `Einwendungen gegen die Abrechnung muss der Mieter Ihnen spätestens bis zum Ablauf des ${valueAt(bgbObjectionMonths, LAW_AS_OF)}. Monats nach Zugang mitteilen. Danach kann er sie nicht mehr geltend machen, es sei denn, er hat die Verspätung nicht zu vertreten.`,
    example: `Sie haben die Abrechnung 2025 am 20.01.2026 versendet. Mietfuchs zeigt die Einwendungsfrist bis etwa 31.01.2027: gerechnet ab dem Versanddatum bis zum Ende des Monats, weil der Tag des Zugangs nicht erfasst ist. Ging die Abrechnung erst am 02.02.2026 zu, läuft die Frist länger.`,
    norm: '§ 556 Abs. 3 Satz 5 und 6 BGB',
    needed: 'Nur zur Information: Bis zum Ende der Frist sollten Sie mit Einwendungen rechnen und die Belege bereithalten. Mietfuchs zeigt die Frist im Cockpit unter „Demnächst fällig“, sobald Sie eine Abrechnung als versendet markiert haben; bekam ein Mieter sie an einem anderen Tag, mit seiner eigenen Frist. Geht eine Einwendung ein, tragen Sie sie auf der Seite Abrechnung ein; kam sie nach dem Ende der Frist, sagt Mietfuchs das dazu, ausgeschlossen ist sie damit nicht immer. Gerechnet ist bis zum Monatsende (so das Landgericht Frankfurt (Oder), Urteil vom 20.11.2012, 16 S 47/12); das ist strittig, nach anderer Ansicht endet die Frist schon am Tag gleicher Zahl, und Mietfuchs nimmt das spätere Ende. Fällt es auf ein Wochenende oder einen Feiertag, nennt Mietfuchs eine Einwendung erst nach dem nächsten Werktag vermutlich verspätet (§ 193 BGB, im Zweifel zugunsten des Mieters).',
  },
  // #208: Abrechnungszeitraum, Rumpf und Leistungsprinzip. § 556 Abs. 3 BGB und VIII ZR 316/10,
  // VIII ZR 49/07, VIII ZR 156/11 gelesen am 05.10.2026 (Entwurf 2).
  billingPeriod: {
    topic: 'period',
    title: 'Abrechnungszeitraum',
    short: 'Die Zeit, über die Sie die Betriebskosten abrechnen: höchstens zwölf Monate, meist das Kalenderjahr, auf Wunsch etwa Mai bis April wie Ihr Messdienst.',
    example: 'Ein Objekt rechnet von Mai bis April ab: Der Zeitraum 2025/2026 läuft vom 01.05.2025 bis 30.04.2026, und die Abrechnung muss den Mietern bis 30.04.2027 zugehen.',
    norm: '§ 556 Abs. 3 BGB',
    needed: 'Nur wenn Ihr Messdienst oder Ihr Mietvertrag einen anderen Zeitraum als das Kalenderjahr nennt. Mietkonto und Steuer bleiben beim Kalenderjahr.',
  },
  // Heizung PR 5 (#217): BGH, Urteil vom 30.04.2008, VIII ZR 240/07, Leitsätze nachgelesen (Entwurf 3.1).
  heatingPeriod: {
    topic: 'heating',
    title: 'Eigene Heizperiode',
    short: 'Die Heizkosten werden für einen anderen Zeitraum abgerechnet als die übrigen Betriebskosten, meist für den des Messdienstes, etwa Mai bis April.',
    example: `Die Betriebskostenabrechnung 2026 umfasst Januar bis Dezember 2026, darin die Heizkosten der Heizperiode 01.05.2025–30.04.2026.`,
    exampleMore: [
      `Ein Mieter, der am 31.10.2025 ausgezogen ist, bekommt für 2026 eine Abrechnung nur mit seinen Heizkosten vom 01.05. bis 31.10.2025: Rechnet der Messdienst für die Wohnung 1.000,00 € ab, davon 412,30 € bis zum Auszug und 587,70 € für den Nachmieter, sind das 412,30 €.`,
    ],
    norm: 'BGH, Urteil vom 30.04.2008, VIII ZR 240/07; § 556 Abs. 3 BGB',
    needed: 'Nur wenn Ihr Messdienst nicht im Zeitraum Ihrer Abrechnung abrechnet und Sie den Zeitraum nicht umstellen wollen. Zulässig ist das, wenn Heizkosten und übrige Kosten mit einer gemeinsamen Vorauszahlung abgerechnet werden. Werden die Heizkosten mit eigener Vorauszahlung getrennt abgerechnet, bekommt jede Heizperiode ihre eigene Heizkostenabrechnung mit eigener Frist; das ist eine Auslegung des Gesetzes. Legt Ihr Mietvertrag den Zeitraum fest, braucht eine Änderung die Zustimmung der Mieter.',
  },

  separateHeatingSettlement: {
    topic: 'heating',
    title: 'Getrennte Heizkostenabrechnung',
    short: 'Die Heizkosten werden mit einer eigenen Heizkostenvorauszahlung in einer eigenen Abrechnung je Heizperiode abgerechnet, getrennt von den übrigen Betriebskosten.',
    example: `Der Mieter zahlt 300,00 € im Monat, davon 123,00 € Heizkostenvorauszahlung und 177,00 € für die übrigen Betriebskosten. Die Heizkostenabrechnung 01.05.2025–30.04.2026 rechnet 12 × 123,00 € = 1.476,00 € gegen Heizkosten von 1.500,00 € an: Nachzahlung 24,00 €, zuzustellen bis 30.04.2027.`,
    exampleMore: [
      `Die Betriebskostenabrechnung rechnet nur die 177,00 € im Monat an.`,
    ],
    norm: '§ 556 Abs. 3 BGB; dass eine eigene Heizkostenvorauszahlung eine eigene Abrechnung mit eigener Frist erlaubt, ist eine Auslegung (BGH, Urteil vom 30.04.2008, VIII ZR 240/07, gilt für die gemeinsame Vorauszahlung). Ob Kaltwasser und Entwässerung mit den Heizkosten oder den übrigen Betriebskosten abgerechnet werden, ändert die Summe nicht; ob getrennt ausgewiesene Vorauszahlungen auf Abrechnungskreise festlegen, hat der BGH offengelassen (BGH, Urteil vom 26.10.2011, VIII ZR 268/10, Rn. 11). Eine Erhöhung wegen gestiegener Kosten einer Kostenart ist auf die Vorauszahlung für diese Kosten zu beschränken oder nur anteilig einzurechnen (BGH, Urteil vom 28.09.2011, VIII ZR 294/10, Rn. 26)',
    needed: 'Meist nein. Nur wenn Ihr Mietvertrag eine eigene Heizkostenvorauszahlung und eine eigene Heizkostenabrechnung vorsieht. Zahlen Ihre Mieter eine Vorauszahlung für alle Betriebskosten, rechnen Sie die Heizkosten in der Betriebskostenabrechnung mit ab. Sieht der Mietvertrag zwei Vorauszahlungen vor, aber eine gemeinsame Abrechnung im selben Zeitraum, teilen Sie in den Stammdaten in der Karte „Heizung“ nur die Vorauszahlung auf („Vorauszahlung aufteilen“): Es bleibt bei einer Abrechnung, die beide Vorauszahlungen getrennt ausweist. Deckt die zweite Vorauszahlung dabei neben Heizung und Warmwasser auch Kaltwasser und Abwasser, etwa weil Ihr Messdienst beides abrechnet, wählen Sie das dort unter „Was deckt die zweite Vorauszahlung?“. Das ändert keine Summe, nur die Bezeichnung der zweiten Vorauszahlung und den Anteil je Teil, wenn die Vorauszahlung angepasst wird; die Beträge der beiden Staffeln tragen Sie selbst passend ein. Eine eigene Heizkostenabrechnung je Heizperiode rechnet weiter nur Heizung und Warmwasser ab.',
  },

  shortPeriod: {
    topic: 'period',
    title: 'Rumpfzeitraum',
    short: 'Ein kürzerer Abrechnungszeitraum vor einem Wechsel, damit kein Zeitraum länger als zwölf Monate wird.',
    example: 'Umstellung vom Kalenderjahr auf Mai bis April ab Mai 2025: 01.01.–30.04.2025 ist ein Rumpfzeitraum mit 120 Tagen; seine Abrechnung muss bis 30.04.2026 zugehen.',
    norm: '§ 556 Abs. 3 BGB; BGH, Urteil vom 27.07.2011, VIII ZR 316/10',
    needed: 'Nur beim Wechsel des Zeitraums. Eine Verkürzung braucht einen sachlichen Grund, etwa die Angleichung an den Messdienst; legt der Mietvertrag den Zeitraum fest, braucht sie die Zustimmung der Mieter. Eine Verlängerung über zwölf Monate gibt es nicht.',
  },
  accrualPrinciple: {
    topic: 'period',
    title: 'Leistungsprinzip',
    short: 'Eine Rechnung gehört in den Abrechnungszeitraum, in dem die Leistung erbracht wurde; reicht sie über zwei Zeiträume, teilt Mietfuchs kalte Betriebskosten nach Tagen auf. Heizkosten richten sich nach dem Verbrauch im Zeitraum und werden nicht nach Tagen geteilt.',
    // #761 (Durchsicht von #781): Die Kachel „Gesamtkosten“ verlinkt „andere Zeiträume“ hierher; gemeint sind die Teile
    // einer Versorgerrechnung, die Mietfuchs über die Lieferungen der Heizanlage abgrenzt (`fuelCarry`, docs/heizung.md
    // „Lieferungen und Abgrenzung“). Quelle: § 7 Abs. 2 HeizkostenV (Kosten der verbrauchten Brennstoffe), VIII ZR 156/11.
    more: [
      {
        heading: 'Versorgerrechnungen über den Jahreswechsel',
        text: 'Ist eine Rechnung des Versorgers auf der Seite Heizkosten als Lieferung erfasst und reicht sie über das Ende des Zeitraums, etwa Gas von Oktober bis September, grenzt Mietfuchs sie ab: Umgelegt werden die Kosten des im Zeitraum verbrauchten Brennstoffs (§ 7 Abs. 2 HeizkostenV). Geteilt wird nach einem eingetragenen Anteil, nach Zählerständen genau an der Grenze, nach einer Zwischenrechnung oder Teilmengen der Rechnung, sonst nach Gradtagen; feste Preisbestandteile wie der Grundpreis nach Tagen. Unter „Gesamtkosten“ steht der Teil, der in einen anderen Zeitraum gehört, als „davon … für andere Zeiträume“, ein Teil aus einer Rechnung eines anderen Zeitraums als „dazu … aus Rechnungen anderer Zeiträume“.',
      },
      // #985, #1027: Buchen aus dem Eingang nach Leistungszeitraum oder Rechnungsdatum, Teilen nach Tagen wie beim Erfassen.
      {
        heading: 'Belege aus dem Eingang',
        text: 'Eine ausgewertete Rechnung bucht Mietfuchs in den Zeitraum ihres Leistungszeitraums, ohne ihn nach dem Beginn der Leistung, wenn nur dieser dasteht, sonst nach dem Rechnungsdatum; liegt das Datum außerhalb des gewählten Zeitraums, ist die Zeile gelb. Reicht der Leistungszeitraum über zwei Abrechnungszeiträume, teilt Mietfuchs kalte Betriebskosten nach Tagen wie beim Erfassen von Hand; Heizkosten und nicht umlagefähige Kosten nicht. Rechnen Sie nach dem Jahr der Zahlung ab (Abflussprinzip, BGH VIII ZR 49/07), wählen Sie am Beleg „nach Zahlung“; dann wird nicht geteilt.',
      },
    ],
    example: 'Grundsteuer 2025 über 480 € bei einer Abrechnung von Mai bis April: 120 von 365 Tagen gehören in 2024/2025 (157,81 €), 245 Tage in 2025/2026 (322,19 €).',
    norm: 'BGH, Urteil vom 20.02.2008, VIII ZR 49/07; BGH, Urteil vom 01.02.2012, VIII ZR 156/11',
    needed: 'Nur wenn eine Rechnung einen anderen Zeitraum hat als Ihre Abrechnung. Tragen Sie dann unter „Weitere Angaben“ den Leistungszeitraum ein.',
  },
  // #255 PR 3: das Zahlungsdatum einer Kostenposition für die Steuer (Abflussprinzip). Quellen aus der Rechtsprüfung
  // zu #255 (H 11 EStH 2024, BFH VIII B 58/15, IX R 13/93, X R 2/21, § 28 GrStG).
  paymentDate: {
    topic: 'tax',
    title: 'Zahlungsdatum (Abflussprinzip)',
    short: `Für die Steuer zählen Werbungskosten in dem Kalenderjahr, in dem Sie sie bezahlt haben, nicht im Jahr der Abrechnung und nicht am Rechnungsdatum. Bei einer Überweisung ist das der Tag, an dem Ihr Auftrag bei Ihrer Bank einging (Konto gedeckt), bei einer Lastschrift der Tag des Einzugs, bar der Tag der Übergabe.`,
    more: [
      `Eine Erstattung zählt im Jahr, in dem sie Ihnen zufließt; Mietfuchs mindert damit vereinfachend die Kosten derselben Art, am Überschuss ändert das nichts.`,
      `Ohne Datum gilt ein angegebenes Jahr der Zahlung, sonst stellt Mietfuchs eine Position in das Jahr ihrer Abrechnung.`,
    ],
    example: 'Grundsteuer 2025 über 600,00 €, bezahlt am 20.02.2026 nach einem späten Bescheid: Mit diesem Datum steht sie in der Steuerübersicht 2026 und fehlt in 2025. Die Abrechnung 2025 für die Mieter bleibt, wie sie ist.',
    norm: '§ 11 Abs. 2 Satz 1 EStG; H 11 EStH 2024 („Überweisung“); BFH, Beschluss vom 08.03.2016, VIII B 58/15 (Lastschrift); BFH, Urteil vom 22.09.1994, IX R 13/93 (Erstattung); Zehn-Tage-Regel: § 11 Abs. 2 Satz 2 EStG, BFH, Urteil vom 16.02.2022, X R 2/21',
    needed: 'Nur wenn Sie eine Rechnung in einem anderen Jahr bezahlt haben als im Jahr ihrer Abrechnung, etwa eine Nachzahlung im Folgejahr oder eine Versicherung, die Sie schon im Dezember für das nächste Jahr gezahlt haben. Tragen Sie es an der Kostenposition unter „Weitere Angaben“ ein. Bei Abschlägen lassen Sie es leer, das Datum steht immer für die ganze Position. Um den Jahreswechsel kann eine regelmäßig wiederkehrende Zahlung zum Vorjahr oder Folgejahr gehören (Zehn-Tage-Regel); bei Kostenpositionen weist Mietfuchs darauf hin, rechnet es aber nicht. Bei der Grundsteuer greift die Regel nicht, denn ihre Fälligkeiten (§ 28 GrStG) liegen nie in dieser Zeit.',
  },
  // #312 PR 3: die Zehn-Tage-Regel (Entwurf E8), die Zahl aus dem Register (`estg.short-period-days`, Nachdurchsicht K3),
  // der Stichtag der alten Fälligkeit aus `bgb.rent-due-at-start`. Beispiel: 28.12.2025 liegt in den letzten Tagen vor dem
  // 01.01.2026, die Januarmiete ist spätestens am dritten Werktag fällig.
  tenDayRule: {
    topic: 'tax',
    title: 'Zehn-Tage-Regel',
    short: `Regelmäßig wiederkehrende Einnahmen und Ausgaben, etwa die Miete, zählen in dem Jahr, zu dem sie gehören, wenn sie bis zu ${SHORT_DAYS} Tage vor oder nach dem Jahreswechsel gezahlt werden und in dieser Zeit auch fällig sind. Sonst zählt das Jahr der Zahlung.`,
    example: 'Ein Dauerauftrag bucht die Januarmiete 2026 über 800 € schon am 28.12.2025. Sie ist Anfang Januar fällig und zählt deshalb 2026, nicht 2025. Die Dezembermiete 2025, gezahlt am 05.01.2026, war Anfang Dezember fällig und bleibt 2026.',
    norm: `§ 11 Abs. 1 Satz 2 EStG, für Ausgaben § 11 Abs. 2 Satz 2 EStG; H 11 EStH („Kurze Zeit“); BFH, Urteil vom 24.07.1986, IV R 309/84; BFH, Urteil vom 16.02.2022, X R 2/21; Fälligkeit der Miete: § 556b Abs. 1 BGB, für Mietverhältnisse, die am ${OLD_LEASE_UNTIL} bestanden, § 551 BGB a. F. (Art. 229 § 3 Abs. 1 Nr. 7 EGBGB)`,
    needed: `Sie müssen nichts tun. Bei der Miete wendet Mietfuchs die Regel in der Steuerübersicht an: Ende Dezember für den Januar Gezahltes steht im Folgejahr, mit einem Hinweis in beiden Jahren. Das gilt für Mietverhältnisse, deren Miete zu Beginn des Monats fällig ist (§ 556b Abs. 1 BGB). Bei Mietverhältnissen, die schon am ${OLD_LEASE_UNTIL} bestanden, ist die Miete ohne andere Vereinbarung am Monatsende fällig; dort verschiebt Mietfuchs nichts und nennt nur den Betrag. Ist am Mietverhältnis eine andere Fälligkeit eingetragen, gilt sie: „zu Beginn des Monats“ wie § 556b, „nach Ablauf des Monats“ ohne Verschiebung, ein fester Tag bis zum 8. wie „zu Beginn“, am 9. und 10. nur, wenn er auch nach Wochenende und Feiertagen in die kurze Zeit fällt und Mietfuchs die Feiertage dafür kennt, später nie. Rückwärts, für die Dezembermiete Anfang Januar, nennt Mietfuchs bei eingetragener Fälligkeit keinen Betrag; prüfen Sie das dann selbst (bekannte Grenze). Beginnt ein Mietverhältnis erst im Januar, hängt die Fälligkeit der ersten Miete von Wochentag und Feiertagen ab; dann verschiebt Mietfuchs nichts und bleibt beim Jahr nach dem Datum der Zahlung (bekannte Grenze). Bei einer Kostenposition weist Mietfuchs am Zahlungsdatum auf die Regel hin, rechnet sie aber nicht. Das Mietkonto bleibt immer beim Datum der Zahlung.`,
  },
  // #312 PR 3: Zeile 25 der Anlage V (Vordruck 2024 und 2025); brutto ist eine Auslegung (Entwurf E4).
  formerYearsRent: {
    topic: 'tax',
    title: 'Mieten für frühere Jahre',
    short: 'Miete, die in diesem Jahr für einen Monat eines früheren Jahres eingeht, etwa ein Rückstand oder die Dezembermiete nach dem Auszug. Sie zählt im Jahr der Zahlung und steht in der Anlage V gesondert (Zeile 25 in den Vordrucken 2024 und 2025).',
    example: 'Die Dezembermiete 2025 über 800 € (600 € Kaltmiete, 200 € Vorauszahlung) geht am 15.01.2026 ein; die Januarmiete 2026 ist schon bezahlt. In der Steuerübersicht 2026 stehen 800 € bei den Mieten für frühere Jahre, davon 200 € Umlagen.',
    norm: '§ 11 Abs. 1 Satz 1 EStG; Anlage V 2024 und 2025, Zeile 25',
    needed: 'Mietfuchs ordnet das selbst zu. Zeile 25 nimmt den ganzen Betrag samt Umlagen auf; das ist eine Auslegung von Mietfuchs, denn der Vordruck sagt dort nicht „ohne Umlagen“. Eine Kaution, die Sie mit einem Rückstand aus einem früheren Jahr verrechnen, gehört ebenfalls dorthin. Ist der Betrag negativ, hat eine Rücklastschrift eine früher verbuchte Miete zurückgenommen; tragen Sie ihn mit Minus ein.',
  },
  // #208: Gradtage, für den Vorschlag nach § 560 BGB im Rumpf. Werte aus dem Register
  // (`hkv.degree-days`), Herkunft dort.
  degreeDays: {
    topic: 'heating',
    title: 'Gradtagszahlen',
    short: 'Eine Tabelle, die ein Jahr Heizwärme auf die Monate verteilt: Im Winter wird viel geheizt, im Sommer kaum. Ein Jahr hat 1.000 Promille.',
    example: `Januar bis April zusammen ${winterPermille} Promille. Eine Gasrechnung über 700 € für diese vier Monate entspricht 700 € / ${(winterPermille / 1000).toLocaleString('de-DE')} ≈ ${deEuro(Math.round(70000 / (winterPermille / 1000)))} € im Jahr, also rund ${deEuro(Math.round(70000 / (winterPermille / 1000) / 12))} € im Monat.`,
    norm: '§ 9b Abs. 2 HeizkostenV (Gradtagszahlen nach den anerkannten Regeln der Technik); § 9b Abs. 1 und 4 HeizkostenV (Nutzerwechsel, abweichende Vereinbarung)',
    needed: 'Im Rumpfzeitraum und bei einem Einzug im Jahr rechnet Mietfuchs damit die Heizkosten im Vorschlag für die neue Vorauszahlung auf ein Jahr hoch. Reicht eine Gas-, Fernwärme- oder Stromrechnung über das Ende der Heizperiode hinaus, teilt es damit den Verbrauch auf die Heizperioden auf, wenn weder ein Zählerstand zum Stichtag noch eine Zwischenrechnung des Versorgers vorliegt. Bei eigener Heizkostenabrechnung teilt es damit beim Mieterwechsel die Grundkosten der Heizung (§ 9b Abs. 2 HeizkostenV), auch wenn nach § 2 HeizkostenV eine Verteilung nach Wohnfläche vereinbart ist: Die Verteilungsregeln treten dann hinter die Vereinbarung zurück (§ 2 HeizkostenV), und Mietfuchs übernimmt die Regel zum Wechsel sinngemäß (Festlegung von Mietfuchs). Ebenso teilt es eine Wohnung, die einen Teil der Heizperiode leer steht: Für die leeren Räume ist der Vermieter Nutzer, und Mietfuchs behandelt den Leerstand wie einen Nutzerwechsel nach § 9b Abs. 1 HeizkostenV. Das ist eine Auslegung von Mietfuchs; eine Entscheidung, die das für den Leerstand bejaht oder verneint, ist nicht bekannt. Steht die Wohnung im Sommer leer, trägt der Vermieter nach Gradtagen weniger als zeitanteilig, die Mieter derselben Wohnung entsprechend mehr; den zeitanteiligen Vergleichswert nennen Rechenweg und Hinweis. Eine abweichende Vereinbarung im Mietvertrag geht vor (§ 9b Abs. 4 HeizkostenV). Wollen Sie beim Wechsel zeitanteilig teilen, stellen Sie das an der Heizanlage ein. Die Werte stammen aus der Praxis der Messdienste; die Norm DIN 94680, in der sie heute stehen, hat Mietfuchs nicht gelesen.',
  },

  fuelDelivery: {
    topic: 'heating',
    title: 'Lieferung (Rechnung des Versorgers)',
    short: `Eine Rechnung über Brennstoff oder Energie, auf der Seite Heizkosten eingetragen: bei Gas, Fernwärme und Strom mit ihrem Rechnungszeitraum, bei Heizöl, Flüssiggas, Pellets, Holz und Kohle mit Lieferdatum und Menge. Reicht eine Gasrechnung über die Heizperiode hinaus, teilt Mietfuchs sie auf die Heizperioden auf; bei Brennstoff mit Vorrat ergibt die Bestandsrechnung den Verbrauch.`,
    more: [
      `Bei freien Schlüsseln verknüpfen Sie die Kostenposition mit ihr.`,
      `Ergeben die Positionen einer Lieferung zusammen weniger als 0 €, ist sie eine Gutschrift ohne Rechnung: Sie belegt keinen Verbrauch, deckt also keine Tage ab und zählt keinen CO₂-Ausstoß; ihr Betrag mindert die Heizkosten der Heizperioden ihres Zeitraums.`,
    ],
    example: 'Gasrechnung 15.03.2025–14.03.2026 über 6.500,00 €, Heizperiode Mai bis April: Nach Gradtagen gehören 848,71 ‰ in 2025/2026 (5.516,61 €), der Rest von 983,39 € in 2024/2025.',
    norm: '§ 7 Abs. 2 HeizkostenV',
    needed: 'Wenn eine Rechnung über die Heizperiode hinausreicht oder Mietfuchs die CO₂-Kosten selbst aufteilen soll. Ohne Verknüpfung verteilt Mietfuchs die Position ganz in ihrem Zeitraum und grenzt nichts ab.',
  },
  fuelStock: {
    topic: 'heating',
    title: 'Brennstoffvorrat (Bestandsrechnung)',
    short: `Bei Heizöl, Flüssiggas, Pellets, Holz und Kohle liegt der Brennstoff im Tank oder Lager, und nicht jede Lieferung wird im selben Abrechnungszeitraum verbraucht. Umgelegt werden die Kosten der verbrauchten Brennstoffe und ihrer Lieferung, nicht der bezahlten Rechnungen: Anfangsbestand plus Lieferungen minus Endbestand.`,
    more: [
      `Wie der Endbestand zu bewerten ist, regelt die Heizkostenverordnung nicht; Mietfuchs rechnet wie die Kommentarliteratur und die Messdienste, dass das Älteste zuerst verbraucht wird, und bewertet den Endbestand zu den Preisen der jüngsten Lieferungen.`,
    ],
    example: `Anfangsbestand 2.000 l für 1.900 €, Lieferungen 3.000 l für 3.150 € und 2.500 l für 2.500 €, Endbestand 1.800 l zu 1.800 €: Verbraucht wurden 5.700 l für 5.750 €; bezahlt haben Sie 5.650 €.`,
    exampleMore: [
      `Ausführlich: Anfangsbestand 2.000 l für 1.900 €, Lieferungen 3.000 l für 3.150 € und 2.500 l für 2.500 €, Endbestand 1.800 l. Der Endbestand stammt aus der jüngsten Lieferung und ist 1.800 € wert.`,
      `Verbraucht wurden 5.700 l für 1.900 € + 3.150 € + 2.500 € − 1.800 € = 5.750 €; bezahlt haben Sie in diesem Zeitraum 5.650 €.`,
      `Die 100 € Unterschied stehen in der Abrechnung als „aus dem Vorrat“ und „im Vorrat“.`,
    ],
    norm: '§ 7 Abs. 2 HeizkostenV; BGH VIII ZR 156/11',
    needed: 'Ja, wenn Sie mit Heizöl, Flüssiggas, Pellets, Holz oder Kohle heizen und die Heizkosten selbst nach Schlüsseln verteilen, oder wenn der Messdienst die CO₂-Kosten nicht aufgeteilt hat. Dann tragen Sie auf der Seite Heizkosten in der Karte „Vorrat“ je Heizperiode den Endbestand ein und nur in der ersten auch den Anfangsbestand; danach übernimmt Mietfuchs den Endbestand der Vorperiode.',
  },
  perUnitHeating: {
    topic: 'heating',
    title: 'Etagenheizung',
    short: `Eine Heizung in der Wohnung, meist eine Gastherme, die nur diese Wohnung versorgt. Die Heizkostenverordnung gilt dafür nicht, denn sie regelt nur zentrale Anlagen und die Wärmelieferung (§ 1 Abs. 1 HeizkostenV).`,
    more: [
      `Hat der Vermieter den Gasvertrag, sind die CO₂-Kosten aufzuteilen; eingestuft wird über die Gesamtwohnfläche der vermieteten Wohnungen mit eigener Heizung (§ 5 Abs. 1 Satz 2 CO2KostAufG).`,
      `Ob der Vermieter die Gaskosten selbst als Betriebskosten umlegen darf, ist nicht geklärt: Die Betriebskostenverordnung nennt bei Etagenheizungen nur Reinigung und Wartung (§ 2 Nr. 4 Buchstabe d BetrKV), Buchstabe a bis c gelten für zentrale Anlagen und die Wärmelieferung.`,
    ],
    example: `EG 60 m², OG 40 m², je eigene Gastherme auf Ihren Vertrag, CO₂-Kosten 200 € und 120 €, 3.000 kg auf 100 m²: 30,0 kg je m², Stufe ${E1.range}: Sie tragen ${E1.percent} %, beim EG ${(200 * E1.percent) / 100} €, beim OG ${(120 * E1.percent) / 100} €.`,
    exampleMore: [
      `Ausführlich: EG mit 60 m² und OG mit 40 m², je mit eigener Gastherme auf Ihren Vertrag; die Rechnungen nennen 1.800 kg und 1.200 kg CO₂ und CO₂-Kosten von 200 € und 120 €.`,
      `3.000 kg auf 100 m² ergeben 30,0 kg je m², Stufe ${E1.range}; Sie tragen ${E1.percent} %, beim EG ${(200 * E1.percent) / 100} €, beim OG ${(120 * E1.percent) / 100} €.`,
    ],
    norm: '§ 1 Abs. 1 HeizkostenV; § 2 Nr. 4 BetrKV; § 5 Abs. 1 Satz 2 CO2KostAufG',
    needed: 'Wenn in Wohnungen Thermen über Ihren Gasvertrag laufen. Jede Wohnung braucht dafür einen eigenen Gaszähler, denn die Rechnung gehört zu ihr. Umgelegt werden dürfen Betriebskosten nur, wenn der Mietvertrag es vereinbart (§ 556 Abs. 1 Satz 1 BGB); für die Gaskosten einer Etagenheizung prüfen Sie das bitte mit Ihrem Mietvertrag, im Zweifel mit Ihrem Haus- und Grundbesitzerverein. Hat der Mieter den Vertrag, gibt es keine Heizanlage des Hauses.',
  },
  boilerSwap: {
    topic: 'heating',
    title: 'Heizung erneuert (Kesseltausch) und Restbestand',
    short: `Wird die Heizung erneuert, endet die bisherige Heizanlage am Tag vor dem Tausch, und eine neue beginnt mit denselben Wohnungen. Bleibt Heizöl, Flüssiggas oder Pellets im Tank, ist das der Restbestand.`,
    more: [
      `Heizt die neue Anlage mit demselben Brennstoff aus demselben Tank weiter, wird er ihr Anfangsbestand; Mietfuchs fragt das beim Tausch. Sonst tragen ihn die Mieter nicht, denn umgelegt werden nur die Kosten der verbrauchten Brennstoffe (§ 7 Abs. 2 HeizkostenV). Er bleibt dann mit seinem Wert bei Ihnen.`,
    ],
    example: `Ölheizung bis 30.06., danach Gas. 500 l Restöl zu 1,05 € tragen die Mieter nicht, 525 € bleiben bei Ihnen.`,
    exampleMore: [
      `Eingestuft wird das Gebäude über das ganze Jahr: 12.043,35 kg aus dem Öl und 3.000 kg aus dem Gas auf 300 m² ergeben 50,1 kg je m² und ${K1.percent} %; das Öl allein ergäbe 40,1 kg je m² und ${K0.percent} %.`,
    ],
    norm: '§ 7 Abs. 2 HeizkostenV; § 5 Abs. 1 Satz 1 CO2KostAufG',
    needed: 'Wenn die Heizung im Lauf eines Abrechnungszeitraums ersetzt wird. Bleibt der Energieträger gleich und läuft er über denselben Zähler, etwa Gas über denselben Gaszähler, brauchen Sie keinen Tausch.',
  },
  fixedPriceComponent: {
    topic: 'heating',
    title: 'Fester Preisbestandteil',
    short: 'Grund-, Leistungs-, Mess- und Verrechnungspreis einer Versorgerrechnung. Er hängt an der Zeit, nicht an der Menge, und wird deshalb nach Tagen auf die Heizperioden geteilt.',
    example: 'Grund- und Leistungspreis 2.000,00 € für 15.03.2025–14.03.2026; auf 2025 entfallen 292 von 365 Tagen, also 1.600,00 €. Nach Gradtagen wären es 1.242,58 €.',
    needed: 'Nur wenn eine Rechnung über die Heizperiode hinausreicht. Ohne Angabe teilt Mietfuchs die ganze Rechnung nach dem Verbrauch.',
  },
  fuelEstimate: {
    topic: 'heating',
    title: 'Schätzung mit Vorbehalt',
    short: 'Fehlt beim Abschließen die Rechnung für einen Teil der Heizperiode, kann Mietfuchs diesen Teil aus der letzten Rechnung schätzen und mit Vorbehalt ausweisen. Ob ein Vermieter eine noch fehlende Versorgerrechnung so schätzen darf, ist höchstrichterlich nicht entschieden; sicher ist, abzuwarten, solange die Frist läuft.',
    example: 'Letzte Rechnung 6.000,00 €, die Lücke hat 151,29 ‰ ihrer Gradtage: geschätzt 6.000,00 € × 151,29 ‰ = 907,74 €. Kommt die Rechnung mit 983,39 € für diese Tage, stehen 75,65 € bei Ihnen.',
    norm: '§ 556 Abs. 3 Satz 2 und 3 BGB',
    needed: 'Nur wenn Sie abschließen wollen, bevor die Rechnung da ist.',
  },
  nonResidential: {
    topic: 'co2',
    title: 'Nichtwohngebäude (CO₂)',
    short: `Ein Gebäude, das nach seiner Zweckbestimmung nicht überwiegend dem Wohnen dient. Dort gilt keine Stufentabelle: Vereinbarungen, nach denen der Mieter mehr als die Hälfte der CO₂-Kosten trägt, sind unwirksam; Mietfuchs rechnet mit ${NON_RES_PERCENT} % beim Vermieter.`,
    example: `CO₂-Kosten 800,00 €: Der Vermieter trägt ${deCents(80000 * NON_RES_PERCENT)} €.`,
    norm: '§ 8 Abs. 1 CO2KostAufG',
    needed: 'Nur wenn das Gebäude überwiegend gewerblich oder anders als zum Wohnen genutzt wird.',
  },
  co2Restriction: {
    topic: 'co2',
    title: 'Beschränkungen (CO₂)',
    short: 'Stehen öffentlich-rechtliche Vorgaben, etwa Denkmalschutz, ein Anschluss- und Benutzungszwang oder eine Erhaltungssatzung, einer wesentlichen energetischen Verbesserung des Gebäudes oder seiner Wärmeversorgung entgegen, wird der Anteil des Vermieters gekürzt; stehen sie beidem entgegen, werden die CO₂-Kosten nicht aufgeteilt. Berufen darf sich der Vermieter darauf nur mit Nachweis gegenüber dem Mieter.',
    example: `Anteil des Vermieters laut Stufe 60 %; bei Denkmalschutz ${(60 * RESTRICTION.factor).toLocaleString('de-DE')} %. Bei beiden Vorgaben trägt der Vermieter nichts.`,
    norm: '§ 9 CO2KostAufG',
    needed: 'Nur wenn solche Vorgaben für Ihr Gebäude bestehen und Sie sie nachweisen können.',
  },
  districtEts: {
    topic: 'co2',
    title: 'Fernwärme aus dem Emissionshandel',
    short: `Das CO2KostAufG gilt auch für Wärme aus Anlagen im Europäischen Emissionshandel, aber nicht für Gebäude, die erstmals nach dem ${ETS_AFTER} einen Wärmeanschluss erhalten haben. Dann werden die CO₂-Kosten nicht aufgeteilt.`,
    example: 'Anschluss an das Wärmenetz im März 2023: keine Aufteilung. Anschluss 2015: Aufteilung nach der Stufentabelle wie bei Gas.',
    norm: '§ 2 Abs. 4 CO2KostAufG',
    needed: 'Nur bei Fernwärme, deren Wärme aus einer Anlage im Emissionshandel stammt.',
  },
  largestRemainder: {
    topic: 'costs',
    title: 'Restcent-Verfahren',
    short: 'Beim Runden auf Cent fehlen oder bleiben oft einzelne Cent übrig; Mietfuchs gibt sie an die Anteile mit dem größten Rest hinter dem Komma, damit die Summe genau dem Rechnungsbetrag entspricht. Ihr eigener Anteil (Eigennutzung, Leerstand) zählt dabei mit; bei gleichem Rest bekommen Sie den Cent vor einem Mieter.',
    example: '100,00 € auf drei gleich große Wohnungen sind je 33,3333 €. Gerundet wären das zusammen 99,99 €; den fehlenden Cent bekommt eine der drei, die dann 33,34 € trägt.',
    needed: 'Nein, Mietfuchs erledigt das selbst. Es erklärt nur, warum ein Anteil einen Cent vom rechnerischen Wert abweicht.',
  },
  ebev: {
    topic: 'co2',
    title: 'Emissionsberichterstattungsverordnung (EBeV 2030)',
    short: 'Die Verordnung nennt für jeden Brennstoff Standardwerte: wie viel CO₂ eine Menge Gas, Heizöl oder Flüssiggas beim Verbrennen ausstößt. Lieferanten rechnen damit die kg CO₂ auf ihrer Rechnung aus; Mietfuchs vergleicht die kg Ihrer Rechnung mit diesen Werten und meldet eine größere Abweichung als Hinweis.',
    example: `Erdgas nach Brennwert: ${ebevDe(EBEV.gas.tPerGj, 4)} t CO₂ je GJ und ${ebevDe(EBEV.gas.hsGjPerMwh, 4)} GJ je MWh. 100.000 kWh sind 100 MWh, also 100 × ${ebevDe(EBEV.gas.hsGjPerMwh, 4)} × ${ebevDe(EBEV.gas.tPerGj, 4)} = ${ebevDe(100 * EBEV.gas.hsGjPerMwh * EBEV.gas.tPerGj, 3)} t, rund ${ebevDe(Math.round(100000 * EBEV.gas.hsGjPerMwh * EBEV.gas.tPerGj), 0)} kg CO₂. Steht auf der Rechnung deutlich mehr, ist womöglich nach Heizwert statt nach Brennwert gerechnet.`,
    norm: '§ 3 Abs. 2 CO2KostAufG; Anlage 2 Teil 4 EBeV 2030',
    needed: 'Sie müssen nichts tun. Die kg CO₂ stehen auf der Rechnung Ihres Lieferanten; Mietfuchs nutzt die Werte nur zur Prüfung. Weniger kg als nach den Standardwerten können richtig sein, wenn ein anerkannter Biomasseanteil (Bio-Erdgas, Bioheizöl) abgezogen ist.',
  },
  // Heizung PR 16 (#213). Wortlaut § 556c BGB, WärmeLV §§ 1, 5, 8 bis 11, 13, HeizkostenV §§ 1, 7, 9, BetrKV
  // § 2 Nr. 4, CO2KostAufG §§ 2, 3 am 11.10.2026 gelesen; BGH, Urteil vom 20.05.2026, VIII ZR 46/25, Rn. 27,
  // 28, 30, 44 bis 47. Rn. 46 ist eine Feststellung im Einzelfall (Prüfung R-S4).
  heatDelivery: {
    topic: 'heating',
    title: 'Wärmelieferung (Contracting, Fernwärme)',
    short: `Liefert ein Dritter die Wärme, aus einem Wärmenetz (Fernwärme) oder aus einer Anlage im Haus, die er betreibt (Contracting), sind die Heizkosten das Entgelt für die Wärmelieferung und die Kosten des Betriebs der Hausanlagen.`,
    more: [
      `Verteilt werden sie nach der Heizkostenverordnung zu ${SHARE.min} bis ${SHARE.max} Prozent nach Verbrauch; nicht der Pflichtanteil von ${FORCED} % für ältere, nicht nach der Wärmeschutzverordnung 1994 gedämmte Gebäude mit Öl- oder Gasheizung und überwiegend gedämmten Leitungen, denn der gilt nur für die eigene Heizung (§ 7 Abs. 3 HeizkostenV verweist nicht auf Abs. 1 Satz 2).`,
    ],
    example: `Ein Contractor betreibt den Gaskessel im Keller und stellt 6.000 € Arbeitspreis und 1.200 € Grundpreis in Rechnung; dazu kommen 150 € Strom für die Pumpen der Hausanlage. Die Heizkosten sind 7.350 €.`,
    exampleMore: [
      `Wird der Warmwasseranteil mit einer Formel bestimmt, ist ihr Wert durch ${dhwDe(DHW_FACTORS.heatSupplyDivisor, 2)} zu teilen (÷ ${dhwDe(DHW_FACTORS.heatSupplyDivisor, 2)}), nicht wie bei eigenem Erdgas nach Brennwert mit ${dhwDe(DHW_FACTORS.gasCalorific, 2)} zu malnehmen.`,
      `Die CO₂-Kosten teilt Mietfuchs wie bei Fernwärme auf: heizt er mit Gas, Öl oder Kohle, muss der Lieferant die CO₂-Angaben ausweisen.`,
    ],
    norm: '§ 556c BGB; §§ 1, 5, 8 bis 11 WärmeLV; § 1 Abs. 1 Nr. 2 und Abs. 3, § 7 Abs. 3 und 4, § 9 Abs. 2 Satz 6 Nr. 2, § 11 Abs. 1 Nr. 4 HeizkostenV; § 2 Nr. 4 Buchst. c BetrKV; § 2 Abs. 1 Satz 2, § 3 Abs. 4 CO2KostAufG',
    needed: `Wenn Ihr Haus mit Fernwärme oder von einem Contractor versorgt wird. Umlegen dürfen Sie die Kosten der Wärmelieferung, wenn der Mietvertrag es vorsieht (§ 2 Nr. 4 Buchst. c BetrKV). Haben Sie während laufender Mietverhältnisse von der eigenen Heizung umgestellt, gelten für diese Mieter die Voraussetzungen des § 556c BGB: bessere Effizienz und keine höheren Kosten als vorher. Außerdem ist die Umstellung spätestens ${SWITCH.noticeMonths} Monate vorher in Textform anzukündigen; fehlt die Ankündigung, beginnt die Frist für Einwendungen gegen die Abrechnung erst später (§ 11 Abs. 3 WärmeLV). Auch wer eine Betriebskostenpauschale zahlt, trägt die Heizkosten als Betriebskosten, denn § 556 Abs. 2 BGB lässt sie „als Pauschale oder als Vorauszahlung“ ausweisen (Auslegung von Mietfuchs); bei einer Inklusivmiete fehlt die Umlagevereinbarung, und § 556c gilt nicht. Hat der Mieter vorher selbst geheizt, etwa mit Einzelöfen, gilt § 556c nicht; ob und wie weit er die Kosten trägt, hängt dann von einer Vereinbarung ab, die auch stillschweigend entstehen kann. Der Bundesgerichtshof hat eine solche Vereinbarung im entschiedenen Fall jedenfalls über die Kosten angenommen, die bei eigener zentraler Versorgung nach § 7 Abs. 2 und § 8 Abs. 2 HeizkostenV angefallen wären (BGH, Urteil vom 20.05.2026, VIII ZR 46/25). Mietfuchs nennt das in der Abrechnung, wenn Sie an der Heizanlage den Tag der Umstellung eintragen. Betreibt ein Contractor den Kessel im Haus, wählen Sie bei der Heizanlage den Brennstoff des Kessels und setzen das Häkchen „Contracting“. Rechnet der Lieferant unmittelbar mit den Mietern ab und legt dabei die Anteile der Mieter am Gesamtverbrauch zugrunde, gelten die Pflichten des Gebäudeeigentümers aus der Heizkostenverordnung für ihn (§ 1 Abs. 3 HeizkostenV); misst er den Verbrauch jeder Wohnung selbst, gilt die Verordnung für diese Verteilung nicht. Wählen Sie dann bei „Wer erstellt Ihre Heizkostenabrechnung?“ die Antwort „Der Wärmelieferant rechnet unmittelbar mit den Mietern ab“; Mietfuchs legt in beiden Fällen keine Heizanlage an. Im ersten Fall sind die Kosten der Hausanlagen, die nicht in den Kosten der Wärmelieferung enthalten sind und die Sie gesondert abrechnen, von der Verteilung nach Verbrauch ausgenommen (§ 11 Abs. 1 Nr. 4 HeizkostenV).`,
  },
  legalBasis: {
    topic: 'period',
    title: 'Rechtsstand',
    short: 'Das Datum, auf dem die Regeln in Mietfuchs stehen, und die Regeln, die im Abrechnungsjahr gelten; beim Abschließen wird er mit der Abrechnung eingefroren.',
    example: 'Eine Abrechnung für 2023 mit Rechtsstand 30.09.2026 nennt die Regel zum Kabelfernsehen, denn 2023 war es bei Anlagen von vor dem 01.12.2021 noch umlagefähig; eine für 2025 nennt sie nicht mehr.',
    needed: 'Sie müssen nichts tun. Er zeigt, nach welchen Regeln eine Abrechnung erstellt wurde. Werte, die eine Behörde erst später veröffentlicht, etwa den CO₂-Preis des neuen Jahres, können Sie in den Einstellungen im Reiter „Daten & Sicherung“ mit Quelle selbst eintragen; Mietfuchs braucht sie nur für die Prüfung Ihrer Rechnungen. Bringt ein Update den amtlichen Wert, gilt dieser.',
  },
  // #528, Schritt 1: Anmeldung, wenn Mietfuchs von anderen Geräten erreichbar ist
  signIn: {
    topic: 'operation',
    title: 'Anmeldung',
    short: 'Ist Mietfuchs von anderen Geräten im Netz erreichbar, etwa in Docker auf einem NAS oder mit Zugriff aus dem Heimnetz, fragt es nach einem Passwort; nur wer es kennt, sieht und ändert Ihre Daten.',
    example: 'Ein Passwort braucht mindestens 15 Zeichen, etwa vier Wörter wie tisch-garten-wolke-ofen (23 Zeichen). Eine Anmeldung gilt in der Voreinstellung, bis Sie 30 Minuten weder tippen, klicken noch blättern, und höchstens 8 Stunden; danach fragt Mietfuchs erneut.',
    more: ['Die Zeit lässt sich in den Einstellungen unter „Automatisch abmelden nach“ ändern.'],
    needed: 'Nur wenn andere Geräte Mietfuchs erreichen; auf dem eigenen Rechner allein fragt es nicht. Das Passwort legen Sie beim ersten Öffnen mit dem Einrichtungscode fest, ändern lässt es sich in den Einstellungen unter „Anmeldung“. Vergessen? Legen Sie im Datenordner eine leere Datei mit dem Namen passwort-zuruecksetzen an und laden Sie die Seite neu; dann legen Sie mit einem neuen Einrichtungscode ein neues Passwort fest.',
  },
  setupCode: {
    topic: 'operation',
    title: 'Einrichtungscode',
    short: 'Ein Code, mit dem Sie das erste Passwort festlegen. Er steht nur auf dem Rechner, auf dem Mietfuchs läuft, damit niemand sonst in Ihrem Netz das Passwort setzt.',
    example: 'Der Code hat 12 Zeichen in drei Gruppen, etwa K7QM-4XPA-9TRW. Er steht im Konsolenfenster von Mietfuchs, bei Docker in der Ausgabe von docker compose logs mietfuchs, und in der Datei einrichtungscode.txt im Datenordner.',
    needed: 'Einmal beim Festlegen des Passworts, wieder nach dem Zurücksetzen, und wenn Sie die Anmeldung nach dem Ausschalten wieder einschalten. Danach gilt er nicht mehr.',
  },
  // #528, Schritt 2: das Programmfenster mit einem Mietfuchs im Heimnetz koppeln
  pairingCode: {
    topic: 'operation',
    title: 'Programmfenster koppeln',
    short: 'Ein Programmfenster auf Ihrem PC oder Mac arbeitet mit einem Mietfuchs im Heimnetz, etwa auf einem NAS. Gekoppelt wird einmal mit einem Code aus den Einstellungen des Geräts; danach verbindet sich das Fenster verschlüsselt und ohne Passwort.',
    example: 'Der Code gilt 10 Minuten und nur einmal. Als Adresse tragen Sie ein, was im Browser steht, etwa nas:3001 oder https://nas.fritz.box.',
    needed: 'Nur wenn Mietfuchs auf einem anderen Gerät läuft und Sie dort im Programmfenster statt im Browser arbeiten möchten. Auf dem Gerät muss ein Passwort festgelegt sein.',
  },
  // #189: E-Rechnung, Quellen im Entwurf docs/superpowers/specs/2026-11-09-e-rechnung-design.md
  eInvoice: {
    topic: 'costs',
    title: 'E-Rechnung',
    short: 'Eine Rechnung, deren Angaben in einer XML-Datei nach der europäischen Norm EN 16931 stehen: als reine XML-Datei (XRechnung) oder eingebettet in ein PDF (ZUGFeRD ab 2.0.1 oder Factur-X, nicht in den Profilen MINIMUM und BASIC WL). Mietfuchs liest Betrag, Datum, Rechnungssteller und Positionen daraus ohne KI.',
    example: `Eine XRechnung des Heizungsbauers über 119,00 € (Dichtungssatz 50,00 € und Arbeitszeit 50,00 €, je netto zu 19 %) legen Sie im „Eingang“ ab: Mietfuchs schlägt für die Arbeitszeit 50,00 € + 9,50 € = 59,50 € als Lohnanteil nach § 35a vor.`,
    exampleMore: [
      `Ausführlich: Eine XRechnung des Heizungsbauers mit den Positionen „Dichtungssatz“ 50,00 € und „Arbeitszeit, 1 Std.“ 50,00 €, je netto zu 19 %, zusammen 119,00 €, legen Sie im „Eingang“ ab.`,
      `Mietfuchs übernimmt 119,00 € als Vorschlag unter „Zu prüfen“ und schlägt für die Arbeitszeit 50,00 € + 9,50 € = 59,50 € als Lohnanteil nach § 35a vor; Sie bestätigen ihn.`,
    ],
    norm: '§ 27 Abs. 38 UStG; § 14b UStG; BMF-Schreiben vom 15.10.2025 (BStBl I S. 1806) Rn. 17; UStAE 14.1 Abs. 14, 14.4 Abs. 3, 14b.1 Abs. 1 und 5',
    needed: 'Wenn ein Handwerker oder Versorger Ihnen eine schickt. Auch wer nur Wohnungen vermietet, muss seit 01.01.2025 E-Rechnungen empfangen können; ein eigenes Postfach braucht es dafür nicht. Bis Ende 2026 (bei kleinen Ausstellern bis Ende 2027) dürfen weiter Papier- und PDF-Rechnungen kommen. Bei einem PDF mit eingebetteter E-Rechnung gelten die Angaben der XML-Datei. Heben Sie die Datei so auf, wie sie kam; Mietfuchs legt sie unverändert ab und zeigt sie lesbar an. Abschlags- und Teilrechnungen übernimmt Mietfuchs nicht als Kosten, sonst zählte die Schlussrechnung doppelt. Den Lohnanteil schlägt Mietfuchs nur für Positionen vor, die erkennbar Arbeit sind; geschätzt wird er nie.',
  },
  // #624: der QR-Code zum Bezahlen bei einer Nachzahlung
  paymentQr: {
    topic: 'tenants',
    title: 'QR-Code zum Bezahlen',
    short: 'Bei einer Nachzahlung druckt Mietfuchs auf Wunsch einen QR-Code neben den Satz zur Zahlung. Der Mieter scannt ihn mit seiner Banking-App und hat Empfänger, IBAN, Betrag und Verwendungszweck ausgefüllt.',
    example: 'Nachzahlung 120,00 €: Der Code enthält Max Vermieter, DE02 1203 0000 0000 2020 51, 120,00 € und den Verwendungszweck „Erika Mustermann, EG links, Betriebskostenabrechnung 2025“. Ein Verwendungszweck über 140 Zeichen wird im Code gekürzt.',
    norm: 'Format nach der Richtlinie EPC069-12 des European Payments Council (SEPA-Überweisung)',
    needed: 'Nein, er ist eine Erleichterung für den Mieter. Sie schalten ihn beim Drucken ein („QR-Code zum Bezahlen bei Nachzahlung“). Er erscheint nur bei einer Nachzahlung und nur mit Vermieter und einer IBAN aus dem Europäischen Wirtschaftsraum; hat das Objekt eine eigene IBAN, steht diese im Code. Den Verwendungszweck ändern Sie in der Vorlage des Anschreibens, für alle Objekte, ein Objekt oder einen Mieter. Der Code entsteht auf Ihrem Rechner, nichts geht ins Netz. Abrechnungen, die vor dieser Funktion abgeschlossen wurden, bekommen keinen Code.',
  },
  // #691: der Baustein des Anschreibens für ein Guthaben nach dem Auszug
  creditMovedOut: {
    topic: 'tenants',
    title: 'Guthaben nach dem Auszug',
    short: 'Ein eigener Baustein des Anschreibens für ein Guthaben, wenn das Mietverhältnis beendet ist. Statt „mit der nächsten Mietzahlung verrechnet“ sagt er, dass der Betrag überwiesen wird, und nennt die Endung der hinterlegten IBAN des Mieters oder bittet um die Bankverbindung.',
    example: `Erika Mustermann ist zum 30.06.2025 ausgezogen, ihre Abrechnung 2025 ergibt ein Guthaben von 40,00 €. Im Anschreiben steht: „Es ergibt sich ein Guthaben von 40,00 €. Da Ihr Mietverhältnis beendet ist, wird es Ihnen überwiesen; bitte teilen Sie dafür Ihre Bankverbindung mit.“`,
    exampleMore: [
      `Ist bei ihrem Mietverhältnis die IBAN DE02 1203 0000 0000 2020 51 hinterlegt, steht statt der Bitte: „als Ihre Bankverbindung ist das Konto mit der IBAN-Endung 2051 hinterlegt. Bitte teilen Sie mit, falls der Betrag auf ein anderes Konto gehen soll.“`,
      `Liegt laut den Buchungen unter „Mehr“ bei „Kaution führen“ noch eine Kaution in Geld bei Ihnen, folgt der Satz „Über Ihre Kaution wird gesondert abgerechnet.“, ebenso bei einer Nachzahlung oder einem ausgeglichenen Ergebnis. Ohne Buchungen zählt der Kautionsstatus am Mietverhältnis, „erhalten“ oder „teilweise erhalten“. Der Satz entfällt, sobald Sie die Rückzahlung buchen oder, ohne Buchungen, den Kautionsstatus „zurückgezahlt“ wählen.`,
      `Bei einem Mieter, der weiter wohnt, bleibt der Satz zur Verrechnung mit der nächsten Mietzahlung.`,
    ],
    needed: 'Mietfuchs wählt ihn von selbst, wenn das Mietverhältnis im abgerechneten Zeitraum oder vor dem Tag des Briefs endet. Zieht der Mieter nur innerhalb desselben Objekts in eine andere Wohnung um (ein neues Mietverhältnis mit demselben Namen, das am Tag des Briefs läuft), gilt er als nicht ausgezogen. Den Text ändern Sie in der Vorlage des Anschreibens, für alle Objekte, ein Objekt oder einen Mieter; die Platzhalter {BankverbindungMieter} und {Kaution} setzen die beiden Sätze ein. Haben Sie beim Mieter selbst einen eigenen Text zum Guthaben geschrieben, gilt dieser auch nach dem Auszug, solange es für ihn keinen eigenen zum Guthaben nach dem Auszug gibt. Ein eigener Text zum Guthaben in der Vorlage oder am Objekt gilt dagegen nicht für Ausgezogene; das Fenster „Anschreiben bearbeiten“ und die Hinweise der Seite Abrechnung sagen es. Abrechnungen, die vorher abgeschlossen wurden, behalten ihren Satz.',
  },
  // #1013: der Baustein des Anschreibens, der ein Guthaben gegen offene Grundmiete aufrechnet
  creditOffset: {
    topic: 'tenants',
    title: 'Guthaben mit Aufrechnung',
    short: 'Statt ein Guthaben auszuzahlen, rechnen Sie es im Anschreiben gegen offene Grundmiete fälliger Monate auf. Gewählt wird das beim Mieter unter „Anschreiben bearbeiten“, nie von selbst; der Brief nennt Monate und Beträge, die älteste zuerst. Mit dem Versanddatum bucht Mietfuchs beides im Mietkonto.',
    points: [
      'Nur gegen Grundmiete, nie gegen Vorauszahlungen auf Betriebskosten.',
      'Nicht bei Bürgergeld oder Sozialhilfe für die Unterkunft (§ 394 BGB); Sie bestätigen das vorher.',
    ],
    example: 'Guthaben 700,00 €, offen ist die Grundmiete Februar 2026 mit 500,00 €. Im Brief steht: „… rechne ich hiermit mit der offenen Grundmiete für Februar 2026 in Höhe von 500,00 € auf. Den verbleibenden Betrag von 200,00 € erstatte ich Ihnen.“',
    exampleMore: [
      'Im Mietkonto stehen danach am Versanddatum zwei Buchungen: 500,00 € Miete für Februar 2026 und −500,00 € aus der Abrechnung. Zusammen ergeben sie 0,00 €; der Rückstand sinkt um 500,00 €, das offene Guthaben ebenso.',
    ],
    more: [
      { heading: 'Wann sie wirkt', text: 'Die Aufrechnung ist eine Erklärung im Brief (§ 388 BGB) und wirkt mit seinem Zugang beim Mieter (§ 130 BGB). Mietfuchs nimmt dafür das Versanddatum. Ist ein Monat bis dahin bezahlt worden, geht die Aufrechnung insoweit ins Leere; beim Speichern des Versanddatums fragt Mietfuchs dann nach und bucht nur, was noch offen ist. Entfernen Sie das Versanddatum oder öffnen Sie die Abrechnung wieder, entfallen beide Buchungen.' },
      { heading: 'Was nicht geht', text: 'Vorauszahlungen eines abgerechneten Zeitraums kann der Vermieter nach Eintritt der Abrechnungsreife nicht mehr verlangen (BGH, VIII ZR 258/09, Rn. 22); Mietfuchs rechnet deshalb nur gegen Grundmiete auf. Hat der Mieter offene Vorauszahlungen dieses Zeitraums, bietet das Fenster die Aufrechnung nicht an, denn erst die Frage beim Abschluss entscheidet, ob ein Guthaben bleibt. In der getrennten Heizkostenabrechnung gibt es sie nicht.' },
      { heading: 'Einwände des Mieters', text: 'Aufgerechnet werden kann nur mit einer Forderung, der keine Einrede entgegensteht (§ 390 BGB). Hält der Mieter Miete wegen eines Mangels zurück, rechnen Sie insoweit nicht auf; ist die Miete gemindert, besteht sie in dieser Höhe gar nicht (§ 536 BGB). Mietfuchs kennt solche Einwände nicht und rechnet gegen die offene Grundmiete laut Mietkonto auf; prüfen Sie das vor der Wahl.' },
      { heading: 'Bürgergeld und Sozialhilfe', text: 'Bezieht der Mieter Bürgergeld und mindert das Guthaben seine Leistungen für die Unterkunft im Folgemonat, ist der Anspruch darauf nicht pfändbar (BGH, IX ZR 310/12); dagegen kann der Vermieter nicht aufrechnen (§ 394 Satz 1 BGB). Für die Sozialhilfe liegt dasselbe nahe. Mietfuchs weiß nicht, woher die Miete kommt. Deshalb lässt sich die Aufrechnung erst wählen, wenn Sie bestätigen, dass der Mieter weder Bürgergeld noch Sozialhilfe für die Unterkunft bezieht und die Miete nicht vom Jobcenter oder Sozialamt kommt.' },
      { heading: 'Steuer', text: 'Für die Steuer fließt die aufgerechnete Miete mit der Aufrechnung zu, nicht im Monat, für den sie geschuldet war; das Guthaben gilt im selben Zeitpunkt als erstattet (§ 11 EStG). Geht der Brief im Januar hinaus und rechnet er gegen Dezember auf, zählt beides im neuen Jahr. Tragen Sie ein Versanddatum zwischen dem 20. und 31. Dezember ein, erinnert Mietfuchs daran: Kommt der Brief erst im Januar an, ist der Tag des Zugangs das richtige Datum.' },
    ],
    norm: '§§ 387 bis 390, 394, 396 Abs. 1 BGB; § 130 Abs. 1 BGB; § 536 BGB; § 11 EStG; BGH, VIII ZR 258/09; BGH, IX ZR 310/12',
    needed: 'Nur wenn ein Mieter mit Guthaben zugleich Grundmiete schuldet und Sie das verrechnen wollen, statt auszuzahlen und die Miete anzumahnen. Kommt die Miete vom Jobcenter oder Sozialamt, rechnen Sie nicht auf. Die Aufrechnung mindert den Rückstand; bedenken Sie das vor einer Kündigung wegen Zahlungsverzugs. Den Text ändern Sie in der Vorlage des Anschreibens; die Platzhalter {Aufrechnung} und {AufrechnungRest} setzen Monate, Beträge und den Satz zum Rest ein.',
  },
  // #945: Zahlungsweg Lastschrift und der Baustein des Anschreibens für eine Nachzahlung, die eingezogen wird
  directDebit: {
    topic: 'tenants',
    title: 'Nachzahlung bei Lastschrift',
    short: 'Zahlt ein Mieter per SEPA-Lastschrift, wählen Sie beim Mietverhältnis den Zahlungsweg „Lastschrift (SEPA-Mandat)“. Bei einer Nachzahlung kündigt das Anschreiben der Abrechnung dann den Einzug mit Betrag und Tag an, statt um Überweisung zu bitten; einen QR-Code zum Bezahlen gibt es dafür nicht. Das Guthaben bleibt beim bisherigen Satz.',
    example: `Erika Mustermann zahlt per Lastschrift. Brief vom 15.03.2026, Zahlungsfrist 30 Tage. Im Anschreiben steht: „Es ergibt sich eine Nachzahlung von 40,00 €. Sie wird am 14.04.2026 per Lastschrift von Ihrem Konto mit der IBAN-Endung 3000 eingezogen.“`,
    exampleMore: [
      `Der Tag ist das Datum des Briefs plus die Zahlungsfrist, mindestens 14 Tage: Bei einer Frist von 7 Tagen steht der 29.03.2026.`,
      `Ist keine gültige IBAN beim Mietverhältnis hinterlegt, heißt es nur „von Ihrem Konto“. In jedem Fall bittet der Satz um Nachricht, falls sich die Bankverbindung geändert hat.`,
    ],
    norm: 'SEPA Core Direct Debit Scheme Rulebook des European Payments Council (EPC016-06), Abschnitt 4.3 und PT-04.02 (Vorabankündigung spätestens 14 Kalendertage vor Fälligkeit, sofern nicht anders vereinbart; auch als Teil einer Rechnung); BGH, Urteil vom 28.05.2008, VIII ZR 261/07 (Nachzahlung fällig mit Zugang einer formell ordnungsgemäßen Abrechnung)',
    needed: 'Nur, wenn das Lastschriftmandat des Mieters auch Nachzahlungen aus der Betriebskostenabrechnung umfasst; deckt es nur die laufende Miete, bitten Sie bei Überweisung wie bisher um Zahlung. Die Abrechnung ist dann die Vorabankündigung (Pre-Notification) des Einzugs: Sie nennt Betrag und Tag und geht spätestens 14 Kalendertage vorher hinaus, wenn Sie mit dem Mieter nichts anderes vereinbart haben. Ziehen Sie erst an dem Tag im Brief ein. Der Tag des Einzugs rechnet ab dem Datum des Briefs. Verschicken Sie den Brief an diesem Tag, oder tragen Sie das Versanddatum ein. Fällt er auf ein Wochenende oder einen Feiertag, bucht die Bank am nächsten Bankarbeitstag. Den Satz zur Nachzahlung bei Lastschrift ändern Sie in der Vorlage des Anschreibens, für alle Objekte, ein Objekt oder einen Mieter; die Platzhalter {Einzugstag} und {Einzugskonto} setzen Tag und Konto ein. Ein eigener Text zur Nachzahlung gilt bei Lastschrift nicht; das sagt die Seite Abrechnung unter „Zu prüfen“. Abrechnungen, die vorher abgeschlossen wurden, behalten ihren Satz.',
  },
  // #1038: Termine der Vorlage des Anschreibens (shared/letterDates.ts); Rechtslage im Entwurf
  // docs/superpowers/specs/2026-12-19-vorlage-daten-design.md (§ 271, § 286 BGB, BGH VIII ZR 261/07, III ZR 91/07)
  letterDates: {
    topic: 'tenants',
    title: 'Termine im Anschreiben',
    short: 'In der Vorlage des Anschreibens legen Sie fest, wie viele Tage nach dem Brief ein Guthaben erstattet und eine Nachzahlung per Lastschrift eingezogen wird und ab welchem Monat die neue Vorauszahlung gilt. Die Platzhalter {Zahlungstag} und {Erstattungstag} setzen den Tag als Datum ein. Ohne Angabe gilt wie bisher die Zahlungsfrist.',
    example: 'Brief vom 15.03.2026, Zahlungsfrist 30 Tage, Erstattung nach 10 Tagen: {Zahlungstag} ergibt 14.04.2026, {Erstattungstag} 25.03.2026. Die neue Vorauszahlung gilt ohne Angabe ab Mai 2026, mit „Nächster Monat nach dem Monat des Briefs“ ab April 2026.',
    exampleMore: [
      'Mit „Einzug per Lastschrift nach Tagen“ 21 steht im Brief vom 15.03.2026 als {Einzugstag} der 05.04.2026; weniger als 14 Tage nimmt Mietfuchs nicht an.',
    ],
    more: [
      { heading: 'Was ein Datum im Brief bewirkt', text: 'Nachzahlung und Guthaben werden mit dem Zugang einer formell ordnungsgemäßen Abrechnung fällig. Ein Tag im Brief ist deshalb ein Zahlungsziel zugunsten des Mieters, beim Guthaben die Ankündigung, wann Sie erstatten. Ein Datum, das Sie allein im Brief bestimmen, setzt einen Wohnungsmieter nicht ohne Mahnung in Verzug; es wirkt also wie die Frist in Tagen. Ein gewerblicher Mieter kommt nach § 286 Abs. 3 BGB ohnehin spätestens 30 Tage nach Fälligkeit und Zugang der Abrechnung in Verzug, auch ohne Mahnung. Den Zugang kennen Sie beim Schreiben nicht, deshalb rechnet Mietfuchs ab dem Datum des Briefs: So liegt jeder Tag nach dem Brief.' },
      { heading: 'Wie lang die Fristen sein sollten', text: 'Mietfuchs rechnet ab dem Datum des Briefs, der Mieter erhält ihn aber erst einige Tage später. Bemessen Sie die Zahlungsfrist großzügig, wenn der Text {Zahlungstag} nennt, etwa 30 Tage, und verschicken Sie den Brief an seinem Datum; bei einer kurzen Frist kann der Tag kurz nach dem Zugang oder sogar davor liegen, das Fenster sagt es dann. Die Erstattung eines Guthabens dürfen Sie kurz bemessen: Je früher Sie erstatten, desto besser für den Mieter.' },
      { heading: 'Nächster Monat', text: 'Gilt die neue Vorauszahlung schon ab dem nächsten Monat, muss der Brief dem Mieter vor der nächsten fälligen Miete zugehen. Sonst wirkt die Anpassung zurück, und das ist nicht wirksam. Wählen Sie im Zweifel den übernächsten Monat, die Vorgabe von Mietfuchs.' },
      { heading: 'Monat nach dem folgenden Zeitraum', text: 'Liegt der Monat der neuen Vorauszahlung hinter dem Ende des folgenden Abrechnungszeitraums, etwa Dezember 2027 im Brief zu 2025, kann die Abrechnung zu 2026 schon vorher eine eigene Anpassung ab einem früheren Monat ankündigen. Übernehmen Sie beide, stünde ab dem späteren Monat wieder der ältere Betrag in der Staffel. Das Gesetz nennt keinen spätesten Monat, Mietfuchs weist deshalb nur darauf hin, im Fenster „Anschreiben bearbeiten“ und beim Übernehmen in die Staffel, und zwar ab dem dritten Monat nach dem Ende des folgenden Zeitraums: Früher kann die nächste Abrechnung keinen früheren Monat ankündigen.' },
      { heading: 'Rechnung mit Umsatzsteuer', text: 'Stellt Mietfuchs zur Abrechnung eine Rechnung oder E-Rechnung aus und nennt der Text der Nachzahlung {Zahlungstag}, nennt auch die Rechnung dieses Zahlungsziel: zahlbar bis zu dem Tag, den das Anschreiben nennt, so viele Tage nach seinem Datum. Ein Datum steht in der Rechnung nicht, denn sie entsteht beim Abschluss, der Brief kann ein späteres Datum tragen.' },
      { heading: 'Ebenen', text: 'Die Angabe für alle Objekte gilt, solange ein Objekt nichts anderes festlegt. Den Monat der neuen Vorauszahlung können Sie beim einzelnen Mieter im Fenster „Anschreiben bearbeiten“ wählen; diese Wahl geht vor. Mit dem Abschluss frieren die Tage mit dem Anschreiben ein.' },
    ],
    norm: '§ 271 Abs. 1 und 2 BGB; § 286 Abs. 1, 2 Nr. 1 und Abs. 3 BGB; § 560 Abs. 4 BGB; BGH, Urteil vom 28.05.2008, VIII ZR 261/07; BGH, Urteil vom 25.10.2007, III ZR 91/07; SEPA Core Direct Debit Scheme Rulebook (EPC016-06), PT-04.02; EN 16931 (BT-20 Zahlungsbedingungen)',
    needed: 'Nein. Ohne Angabe bleibt alles wie bisher: Erstattung und Einzug nach der Zahlungsfrist, die neue Vorauszahlung ab dem übernächsten Monat nach dem Brief. Sie stellen die Termine in der Vorlage des Anschreibens ein, für alle Objekte oder ein Objekt, unter „Termine im Anschreiben“. Nennen Sie im Text ein Datum, schreiben Sie {Zahlungstag} oder {Erstattungstag} statt der Frist in Tagen. Legen Sie Tage fest, die kein Text nennt, sagt das Fenster es.',
  },
  // #964: Anschrift des Eingangs an der Einheit (shared/landlord.ts, `unitAddress`)
  unitAddress: {
    topic: 'tenants',
    title: 'Anschrift des Eingangs',
    short: 'Hat ein Objekt mehrere Hausnummern, tragen Sie an jeder Wohnung die Hausnummer ihres Eingangs ein, etwa „Lindenweg 12a“. Leer gilt die Anschrift des Objekts, wie bisher.',
    points: [
      'Briefe an einen Mieter ohne eigene Anschrift für den Schriftverkehr gehen an diese Anschrift.',
      'Die Müllmeldung zählt die Personen je Eingang.',
      'Postleitzahl und Ort ergänzt Mietfuchs aus dem Objekt, wenn die Angabe keine Postleitzahl trägt.',
    ],
    example: 'Objekt „Lindenweg 12, 12345 Musterstadt“, Wohnung EG mit Eingang „Lindenweg 12a“: Das Anschreiben an Frau Becker trägt im Anschriftfeld „Lindenweg 12a“ und „12345 Musterstadt“.',
    needed: 'Nur, wenn ein Objekt mehrere Hausnummern hat, etwa ein Doppelhaus oder zwei Gebäude, die gemeinsam abrechnen. Ein Zimmer einer Wohnung übernimmt die Anschrift seiner Wohnung. Abrechnungen, die schon abgeschlossen sind, behalten die eingefrorene Anschrift; ist sie noch nicht versandt, sagt die Seite Abrechnung, dass die Anschrift heute anders lautet.',
  },
  // #1154: der Vorgang, zu dem Schreiben gehören (server/src/db/rentIncreaseRounds.ts)
  rentIncreaseRound: {
    topic: 'tenants',
    title: 'Runde der Mieterhöhung',
    short: 'Die Schreiben, mit denen Sie mehrere Mieten zusammen erhöhen. Mietfuchs merkt sie sich mit Tag und Namen und zeigt später, wer zugestimmt hat.',
    points: [
      'Sie entsteht von selbst mit einer Gruppe oder aus älteren Schreiben.',
      'Stand und Beträge kommen aus dem einzelnen Schreiben.',
      'Eine Runde aufzulösen löscht keine Schreiben.',
    ],
    more: [
      { heading: 'Wo sie steht', text: '„Mieterhöhungen im Überblick“ im Reiter „Mietverhältnisse“ hat den Knopf „Runden ansehen …“, sobald es eine Runde gibt. Gibt es noch keine, aber mindestens zwei Schreiben, bilden Sie die erste dort mit „Schreiben zu einer Runde zusammenfassen …“. Ab zehn Mietverhältnissen filtern und gruppieren Sie den Überblick auch nach ihr.' },
      { heading: 'Vereinbarter Mehrbetrag', text: 'Er zählt nur, wo der Mieter zugestimmt hat, bei teilweiser Zustimmung mit dem zugestimmten Betrag. Wer nicht antwortet, hat nicht zugestimmt. Eine Anpassung der Indexmiete wirkt ohne Zustimmung und steht für sich.' },
      { heading: 'Schreiben zuordnen', text: 'Auch einzelne und ältere Schreiben lassen sich zuordnen oder herausnehmen. Ein Schreiben gehört zu höchstens einer Runde, ein Mieter kann mit verschiedenen Schreiben in mehreren stehen. Ausgezogene Mieter und archivierte Objekte bleiben in der Runde.' },
    ],
    example: 'Im Dezember 2026 verlangen Sie von vier Mietern je 40 € mehr. Zwei stimmen zu, einer nur zu 25 €, einer schweigt: 3 zugestimmt, 1 offen, vereinbarter Mehrbetrag 105 € im Monat.',
    needed: 'Nein. Wer eine einzelne Miete erhöht, braucht keine Runde.',
  },
  // #1156: freie Begriffe an der Einheit (shared/unitFeatures.ts), nicht die Zu- und Abschläge der Mieterhöhung
  unitFeatures: {
    topic: 'tenants',
    title: 'Merkmale zum Suchen und Filtern',
    short: 'Kurze Begriffe an einer Wohnung, etwa Balkon oder Einbauküche. Damit finden Sie in der Liste „Wohnungen“ alle, die etwas Bestimmtes haben.',
    points: [
      'Vorschlag anklicken oder einen neuen Begriff mit Enter oder Komma anlegen.',
      'Unter „Filter“ (ab zwei Einheiten) müssen mehrere gewählte Merkmale alle zutreffen.',
      'Begriffe gelten über alle Objekte.',
    ],
    more: [
      { heading: 'Schreibweise', text: 'Vorgeschlagen werden zuerst die Begriffe, die Sie schon benutzen. Groß- und Kleinschreibung und überzählige Leerzeichen machen keinen zweiten Begriff; es gilt die Schreibweise, die Sie zuerst benutzt haben.' },
      { heading: 'Merkmale verwalten', text: '„Merkmale verwalten …“ in der Karte „Wohnungen“ zeigt, wie oft jeder Begriff vorkommt, benennt ihn um, führt zwei zusammen oder löscht ihn, an allen Einheiten zugleich, auch in archivierten Objekten.' },
      { heading: 'Zimmer', text: 'Ein Zimmer hat eigene Merkmale und übernimmt nicht die seiner Wohnung.' },
    ],
    example: 'Eine Interessentin sucht zwei Zimmer mit Balkon und Dusche: „Alle Objekte“, dann unter „Filter“ „Frei“, „2 Zimmer“, „Balkon“ und „Dusche“.',
    needed: 'Nein, das Feld ist freiwillig. Merkmale ändern weder Abrechnung noch Mieterhöhung; Zu- und Abschläge zur Vergleichsmiete tragen Sie in der Mieterhöhung ein. Geräte mit Baujahr und Wartung gehören unter „Ausstattung & Wartung“, Angaben mit Nummer wie „Bodenkammer 4“ in die Notiz.',
  },
  // #964: Müllmeldung je Objekt und Jahr (server/src/wasteReport.ts)
  wasteReport: {
    topic: 'operation',
    title: 'Müllmeldung',
    short: 'Eine Liste, wie viele Personen in jedem Monat eines Jahres in jeder Wohnung gewohnt haben, mit Summe je Eingang und für das ganze Objekt. Viele Gemeinden verlangen sie für die Abfallgebühr. Mietfuchs nimmt die Personen aus den Mietverhältnissen, nicht aus dem Melderegister.',
    points: [
      'Gezählt wird an einem Tag je Monat, Vorgabe der Monatserste.',
      'Eine freie Wohnung steht mit 0 und „frei“ da.',
      'Selbst genutzte Wohnungen zählen mit, abschaltbar.',
    ],
    example: 'Familie Becker, zwei Personen, bekommt am 10.03. ein Kind. Gezählt am Monatsersten stehen Januar bis März 2, ab April 3. Gezählt am 15. steht schon im März 3.',
    more: [
      'Vor dem Melden prüfen: Überschneiden sich zwei Mietverhältnisse einer Wohnung (Auszug am 30.09., Nachmieter ab 01.09.), zählen beide, und die Zelle trägt „überschneidend“. Fehlt an einem Mietverhältnis die Personenzahl, steht „Personenzahl fehlt“ statt einer 0. Ein Mietverhältnis ohne Einzugsdatum zählt in jedem Monat. Alle drei nennt der Bericht über der Tabelle und die CSV-Datei im Vermerk.',
      'Je Eingang vermerkt die Liste die Monate ohne Bewohner. Einheiten, die das ganze Jahr Gewerbe, Stellplatz oder Lager sind, stehen nicht in der Liste; der Eingang kann dann „keine Bewohner“ tragen, obwohl dort vermietet ist. Haben Sie keine Art gewählt, fehlt auch eine Einheit mit 0 m², für die nie Bewohner eingetragen waren; der Bericht nennt sie unter der Tabelle. Ein Zimmer einer Wohnung steht mit seinem Namen und dem der Wohnung unter deren Eingang.',
      'Monate vor dem Eigentumsübergang und nach dem Archivieren zählen nicht und stehen mit einem Strich da.',
      'Will Ihre Gemeinde nur die Änderungen wissen, setzen Sie den Haken „Nur Monate mit Änderung zeigen“: Je Eingang bleiben der erste und der letzte Monat und jeder, in dem sich an einer Einheit etwas geändert hat.',
      'Braucht der Entsorger nur die Gesamtzahlen, setzen Sie den Haken „Nur Summen zeigen“: Bericht, Blatt und CSV-Datei nennen dann nur die Summe je Eingang und für das Objekt, keine einzelne Wohnung. Was vor dem Melden zu prüfen ist, etwa eine fehlende Personenzahl, steht auf Blatt und Datei nur je Eingang; welche Wohnung es ist, sehen Sie am Bildschirm.',
    ],
    norm: 'Abfallgebührensatzung Ihrer Gemeinde (nach dem Kommunalabgabengesetz und dem Abfallgesetz Ihres Landes)',
    needed: 'Wenn Ihre Gemeinde oder der Entsorger die Abfallgebühr nach Personen berechnet und vom Eigentümer eine Meldung verlangt. Stichtag, Form und Frist stehen in der Satzung; wählen Sie den Zähltag danach. Ob eine freie Wohnung mit einer Mindestzahl zählt, regelt ebenfalls die Satzung, Mietfuchs rechnet sie nicht ein. Die Liste öffnen Sie auf der Seite „Berichte“ unter „Wie ist belegt?“ (oder im Reiter „Wohnungen“ der Stammdaten mit „Müllmeldung ansehen“); sie lässt sich drucken und als CSV-Datei speichern.',
  },
  // Datensicherung: das Backup als ZIP-Datei, im Unterschied zu den automatischen Sicherungen im Verlauf
  backup: {
    topic: 'operation',
    title: 'Backup',
    short: 'Eine ZIP-Datei mit Ihrem ganzen Bestand: der Datenbank, allen hochgeladenen Belegen sowie Logo und Briefpapier. Sie laden sie in den Einstellungen unter „Daten & Sicherung“ herunter und spielen sie dort wieder ein, auch auf einem anderen Rechner.',
    points: [
      `Nicht enthalten: API-Schlüssel externer KI-Dienste und das Passwort der Anmeldung.`,
      `Ebenfalls nicht enthalten: das Zertifikat der verschlüsselten Verbindung und die automatischen Sicherungen aus dem Verlauf.`,
    ],
    example: `Die Datei heißt etwa mietfuchs-backup-2026-11-20.zip. Das Cockpit erinnert, wenn das letzte Backup älter als 30 Tage ist oder seither eine Abrechnung abgeschlossen wurde.`,
    needed: 'Ja. Ihre Daten liegen nur auf Ihrem Rechner; ohne ein Backup auf einem anderen Datenträger, etwa einem USB-Stick, sind sie bei einem Defekt oder Diebstahl verloren. Die automatischen Sicherungen im Verlauf liegen auf demselben Rechner und helfen nur gegen einen Bedienfehler.',
  },
  // Die Dokumentenablage (#802, Entwurf 3.5 und 11.6): was sie ist, wie lange aufbewahrt wird (nur der vorsichtige Satz zu
  // § 14b UStG; § 147 Abs. 3 Satz 5 AO nur bedingt, für wen er gilt, am 05.12.2026 gelesen) und dass Mietfuchs nichts
  // selbst löscht.
  documentArchive: {
    topic: 'operation',
    title: 'Dokumente und Aufbewahrung',
    short: 'Auf der Seite „Unterlagen“ und in den Akten von Mieter, Wohnung und Objekt legen Sie Verträge, Protokolle, Schreiben und Notizen ab, geordnet nach Objekt, Wohnung und Mietverhältnis. Sie kommen ins Backup und sind nie Belege der Kosten. Mietfuchs löscht nichts von selbst.',
    points: [
      'Dokumente enthalten Angaben über Mieter; löschen Sie, was Sie nicht mehr aufbewahren müssen.',
      'Backups, Sicherungen und der Papierkorb (zwölf Monate) enthalten Gelöschtes weiter.',
    ],
    more: [
      { heading: 'Wie lange aufbewahren', text: 'Wer Unternehmer im Sinne des Umsatzsteuergesetzes ist, bewahrt erhaltene und ausgestellte Rechnungen acht Jahre nach Ende des Rechnungsjahres auf (§ 14b Abs. 1 UStG); wer es nicht ist, bewahrt Rechnungen über steuerpflichtige Arbeiten am Grundstück zwei Jahre auf (Satz 5). Ob das für Sie gilt und ob Unterlagen länger gebraucht werden, solange ein Steuerbescheid noch geändert werden kann, klären Sie mit Ihrer Steuerberatung. Mietfuchs löscht nichts von selbst.' },
      { heading: 'Schloss an einem Dokument', text: `Ein Dokument mit Schloss ist „mindestens bis“ zum genannten Tag aufzubewahren. Es lässt sich bis dahin weder löschen noch ändern, auch ein Rücksprung im Verlauf oder ein eingespieltes Backup nimmt es nicht weg; nur sein Bezug lässt sich ändern. Der Tag ist eine Mindestfrist: Wer nach § 147 AO aufbewahren muss, für den läuft die Frist nicht ab, solange die Unterlagen für Steuern von Bedeutung sind, deren Festsetzungsfrist noch nicht abgelaufen ist (§ 147 Abs. 3 Satz 5 AO); dann bewahren Sie länger auf. Ein Schloss setzt Mietfuchs selbst an jede ausgestellte Rechnung mit Umsatzsteuer, bis zum 31.12. des ${RETENTION_ORDINAL} Jahres nach dem Ausstellen (siehe „Aufbewahrung ausgestellter Rechnungen“).` },
      { heading: 'Steuer-ZIP', text: '„Belege für die Steuer“ nimmt mit dem Haken „Verträge und Dokumente mitnehmen“ im Ordner „00 Dauerunterlagen“ alles mit, was im Jahr gilt (die Verträge der Mietverhältnisse des Jahres, Kaufvertrag, Darlehen, Versicherung), dazu die übrigen Dokumente des Jahres, die Sie dafür vorgesehen haben, nach Art und eine Liste „Dokumente.csv“.' },
      { heading: 'Briefe an Mieter', text: '„Brief schreiben …“ am Mietverhältnis unter „Mehr“ und in der Akte druckt einen freien Brief mit Ihrem Briefkopf und legt ihn auf Wunsch hier ab; „Brief öffnen“ zeigt ihn so, wie er gedruckt wurde. „Brief an mehrere Mieter …“ (Stammdaten, Reiter „Mietverhältnisse“) druckt je Mieter einen eigenen Brief. Texte, die Sie öfter brauchen, speichern Sie als Vorlage; alle Vorlagen stehen in den Einstellungen, Reiter „Vermieter & Briefe“, unter „Vorlagen für Schreiben“. Den Inhalt prüft Mietfuchs nicht. Eine Kündigung des Mietverhältnisses braucht die schriftliche Form (§ 568 Abs. 1 BGB), in der Regel also Papier mit Ihrer eigenhändigen Unterschrift; eine PDF per E-Mail genügt nicht.' },
      { heading: 'Eigene Ordner und ZIP', text: 'Unter jedem Platz des Baums legen Sie eigene Ordner an. Jeder Ordner, die Sicht „Nach Jahr“ und die Sicht „Nach Art“ lassen sich „Als ZIP“ herunterladen; ein Dokument mit „Gilt dauerhaft“ steht in jedem Jahr, in dem es gilt, bei den Dauerunterlagen.' },
    ],
    example: 'Sie legen den Mietvertrag von Frau Berger vom 15.02.2021 in ihrer Akte ab. Er steht danach in jedem Steuer-ZIP der Jahre, in denen das Mietverhältnis besteht, im Ordner „00 Dauerunterlagen“.',
    needed: 'Nein, die Abrechnung geht auch ohne. Hilfreich ist die Ablage, wenn Sie Verträge, Übergabeprotokolle oder Absprachen an einer Stelle und mit im Backup haben wollen.',
  },
  // Objekte archivieren (#802, Entwurf 2026-12-05 Abschnitt 15; Rechtsgrundlagen docs/superpowers/specs/2026-12-05-
  // archivieren-rechtsgrundlagen.md, nur die dort belegten Sätze).
  archiving: {
    topic: 'operation',
    title: 'Archivieren',
    short: 'Ein verkauftes, übertragenes oder selbst bezogenes Objekt verschwindet aus den Auswahllisten und aus Erinnerungen nach dem Übergang. Steuer, Abrechnung und Mietkonto zeigen es weiter. Nach Verkauf oder Übertragung endet das Mietkonto mit dem Übergang, sonst ändert sich keine Zahl.',
    points: [
      'Was vor dem Übergang fällig war und offen ist, bleibt im Cockpit.',
      '„Archivierte anzeigen“ unter der Objektauswahl zeigt es; „Wiederherstellen“ stellt den alten Stand her.',
    ],
    more: [
      { heading: 'Mietkonto nach dem Verkauf', text: 'Beim Grund „verkauft“ oder „übertragen“ stehen Mieten nach dem Übergang nicht mehr offen, auch wenn der Mieter bleibt. Einen Auszug tragen Sie dafür nicht ein. Das Mietkonto rechnet in ganzen Monaten: Ein Monat gehört noch Ihnen, wenn seine Miete am Tag des Übergangs gesetzlich schon fällig war (dritter Werktag). Eine Teilung des Monats nach Tagen regeln Sie mit dem Erwerber. Mietrückstände von davor bleiben offen. Zahlt der Mieter danach noch an Sie, erfassen Sie die Zahlung wie bisher; sie tilgt zuerst den Rückstand, außer Sie tragen unter „Für Monat“ einen Monat nach dem Übergang ein. In der Steuer zählt sie als Einnahme. Geben Sie sie an den Erwerber weiter, klären Sie mit Ihrem Steuerberater, bei wem sie zählt.' },
      { heading: 'Bis zur Eintragung im Grundbuch', text: 'Bis der Erwerber im Grundbuch steht, bleiben Sie Vermieter. Zahlt ein Mieter in dieser Zeit nicht, zeigt Mietfuchs das nicht mehr. Klären Sie mit dem Erwerber, wer die Miete einfordert.' },
      { heading: 'Nießbrauch vorbehalten', text: 'Haben Sie das Objekt übertragen und sich den Nießbrauch vorbehalten, gebühren die Mieten weiter Ihnen. Archivieren Sie es dann nicht.' },
      { heading: 'Abrechnung nach dem Verkauf', text: 'Zeiträume, die beim Wechsel abgelaufen sind, rechnen Sie selbst ab, fordern Nachzahlungen und zahlen Guthaben aus, auch wenn die Abrechnung erst danach fällig wird. Den laufenden Zeitraum bei bleibenden Mietern regeln Sie im Kaufvertrag. Rechnen Sie ihn selbst ab, zählen auch die Vorauszahlungen, die nach dem Übergang an den Erwerber gehen.' },
      { heading: 'Kaution', text: 'Übergeben Sie die Kaution dem Erwerber und belegen Sie die Übergabe; erhält der Mieter sie von ihm nicht, haften Sie weiter (§ 566a BGB). Mit „Übergabe erfassen“ am Mietverhältnis unter „Mehr“, „Kaution führen“ halten Sie sie fest; danach trägt die Kaution die Marke „noch dem Erwerber zu übergeben“ nicht mehr.' },
    ],
    example: 'Übergang am 30.06.2026: Die Wartung der Heizung im September erscheint nicht mehr; die Abrechnung 2025 mit Frist bis 31.12.2026 bleibt im Cockpit, und eine Erstattung, die 2027 eingeht, steht in der Steuer 2027. Die Miete für Juni 2026 ist die letzte in Ihrem Mietkonto.',
    norm: '§ 446 Satz 2, § 566 Abs. 1, § 566a, § 1030 Abs. 1 BGB; BGH, Urteil vom 03.12.2003, VIII ZR 168/03; BGH, Urteil vom 04.04.2007, VIII ZR 219/06, Rn. 13',
    needed: 'Nur wenn ein Objekt aus dem Alltag verschwinden soll. Löschen ginge nur bei einem leeren Objekt und nähme Steuer und Unterlagen mit.',
  },
  transferOfBenefits: {
    topic: 'operation',
    title: 'Übergang von Nutzen und Lasten',
    short: 'Der Tag, ab dem laut Kaufvertrag Erträge und Kosten des Objekts auf den Erwerber übergehen. Mietfuchs nimmt ihn als Tag des Archivierens. Er ist nicht der Wechsel des Vermieters: Der Erwerber tritt erst mit dem Eigentum in die Mietverhältnisse ein, also mit der Eintragung im Grundbuch.',
    example: 'Übergang am 30.06.2026, Eintragung im Grundbuch am 15.09.2026: Bis zur Eintragung bleiben Sie gegenüber den Mietern Vermieter.',
    norm: '§ 566 Abs. 1, § 873 Abs. 1 BGB; BGH, Urteil vom 03.12.2003, VIII ZR 168/03; BGH, Urteil vom 04.04.2007, VIII ZR 219/06, Rn. 13',
    needed: 'Beim Archivieren eines verkauften Objekts.',
  },
  // #1060 (Entwurf 2026-12-19-globale-suche-design.md): die Suche über alle Objekte, oben in der Seitenleiste.
  globalSearch: {
    topic: 'operation',
    title: 'Suche über alle Objekte',
    short: 'Findet Mieter, Wohnungen, Objekte, Kostenpositionen, Zahlungen, Zähler, Belege, Meldungen über Schäden, Ausstattung und Dokumente in allen Objekten, dazu Seiten und Begriffe. Sie öffnen sie mit „Suchen …“ oben in der Seitenleiste, mit Strg+K (am Mac ⌘K) oder mit der Taste „/“.',
    points: [
      'Umlaute dürfen fehlen: „mueller“ findet „Müller“.',
      'Beträge und Daten zählen mit, etwa „412“, „800 €“ oder „03.2025“.',
      'Enter öffnet den Treffer an seiner Stelle, auch in einem anderen Objekt.',
    ],
    example: 'Sie tippen „412“: Unter „Kostenpositionen“ steht die Grundsteuer über 412,00 € aus Lindenweg 12. Enter wechselt in dieses Objekt und in den Zeitraum 2026 und zeigt die Position auf der Seite Kosten.',
    needed: 'Wenn Sie etwas suchen, ohne zu wissen, auf welcher Seite oder in welchem Objekt es steht. Mit „Nur …“ suchen Sie nur im gewählten Objekt.',
  },
  // #1148: Begriffe des Berichts „Rendite und Geldfluss“. Eine gesetzliche Definition der Mietrendite gibt es nicht; die Formeln sind
  // die üblichen (vor Kosten ohne, nach Kosten mit Kaufnebenkosten).
  grossRentalYield: {
    topic: 'operation',
    title: 'Mietrendite vor Kosten',
    short: 'Die vereinbarte Kaltmiete eines Kalenderjahres geteilt durch den Kaufpreis, in Prozent; auch Bruttomietrendite genannt. Kosten, Zinsen und Steuern sind nicht abgezogen, Kaufnebenkosten zählen nicht mit.',
    example: 'Ihr Haus hat 400.000 € gekostet, die Kaltmieten betragen zusammen 2.200 € im Monat, also 26.400 € im Jahr: 26.400 ÷ 400.000 ergibt 6,60 %.',
    needed: 'Im Bericht „Rendite und Geldfluss“, sobald beim Objekt unter „Kauf“ ein Kaufpreis steht.',
    more: [
      { heading: 'Bezug', text: 'Gerechnet wird mit dem Preis, den Sie gezahlt haben, nicht mit dem heutigen Wert. Bei einem lange zurückliegenden Kauf ist die Zahl deshalb hoch, ohne dass sich das Haus heute zu diesem Preis kaufen ließe.' },
      { heading: 'Leerstand', text: 'Leere Zeiten senken die Zahl. Steht beim Objekt unter „Für die Steuer (Anlage V)“, wann es auf Sie überging, zählt auch ein Jahr vor der ersten Vermietung mit 0 €, sobald darin nach dem Übergang eine Zahlung oder Kostenposition erfasst ist. Ist nichts erfasst, steht ein Strich: Vielleicht war das Haus leer, vielleicht fehlen nur die früheren Mieter.' },
      { heading: 'Eigennutzung', text: 'Bewohnen Sie einen Teil selbst, bezieht Mietfuchs die Miete auf den Kaufpreis des vermieteten Teils. Fehlt er, steht ein Strich.' },
      { heading: 'Kauf oder Verkauf im Jahr', text: 'Es zählen nur die Monate, in denen Ihnen die Miete zusteht. Mietfuchs rechnet sie nicht auf ein Jahr hoch, die Zahl ist dann entsprechend kleiner und so gekennzeichnet.' },
      { heading: 'Mehrere Objekte', text: 'Mieten und Kaufpreise werden erst zusammengezählt und dann geteilt. Ein Objekt ohne Kaufpreis zählt mit keinem von beiden und wird genannt.' },
    ],
  },
  netRentalYield: {
    topic: 'operation',
    title: 'Mietrendite nach Kosten',
    short: 'Die Kaltmiete eines Jahres abzüglich der Kosten, die Sie nicht auf die Mieter umlegen, geteilt durch Kaufpreis und Kaufnebenkosten zusammen, in Prozent; auch Nettomietrendite genannt.',
    example: 'Kaltmiete 26.400 €, nicht umlegbare Kosten 3.600 €, Kaufpreis 400.000 € und Kaufnebenkosten 40.000 €: 22.800 ÷ 440.000 ergibt 5,18 %.',
    needed: 'Im Bericht „Rendite und Geldfluss“, sobald beim Objekt unter „Kauf“ Kaufpreis und Kaufnebenkosten stehen. Gab es keine Kaufnebenkosten, tragen Sie 0 ein.',
    more: [
      { heading: 'Welche Kosten zählen', text: 'Ihre Positionen der Kostenart „Nicht umlagefähig“ und die Zuführung zur Erhaltungsrücklage, bei Eigennutzung nur für den vermieteten Teil. Die Zuführung teilt Mietfuchs dabei nach der Fläche auf, auch wenn sie allein die vermietete Wohnung betrifft. Eine Reparatur, die die Gemeinschaft aus der Rücklage bezahlt, zählt nicht noch einmal. Zinsen und Tilgung gehören nicht hinein; Mietfuchs lässt weg, was Sie der Finanzierung zuordnen oder was der Beschreibung nach dazugehört. Vermieten Sie mit Umsatzsteuer, ist die Vorsteuer, die Sie abziehen können, nicht mitgezählt. Steht eine Einheit das ganze Jahr leer, gilt dafür die letzte Vermietung weiter: Die Vorsteuer bleibt nur abziehbar, wenn Sie wieder mit Umsatzsteuer vermieten wollen und das belegen können.' },
      { heading: 'Wann ein Strich steht', text: 'Im laufenden Jahr, weil die Kosten noch nicht vollständig sind, in Jahren ohne eine einzige erfasste Zahlung oder Kostenposition und bei Mieten, die Betriebskosten enthalten: Diese wären sonst nirgends abgezogen. Decken Pauschalen die Betriebskosten nicht, ist der Fehlbetrag nicht abgezogen, der Bericht weist darauf hin.' },
      { heading: 'Vergleichen', text: 'Fragen Sie bei Angeboten und Rechnern, welche Kosten abgezogen und ob die Kaufnebenkosten mitgezählt sind, denn das ist nicht einheitlich.' },
    ],
  },
  cashFlow: {
    topic: 'operation',
    title: 'Geldfluss',
    short: 'Was in einem Kalenderjahr mit einem Objekt an Geld eingegangen ist, abzüglich dessen, was Sie dafür bezahlt haben. Mietfuchs zeigt ihn vor Finanzierung und, mit eingetragenem Darlehen, nach Raten, beide vor Einkommensteuer. Auch Cashflow genannt.',
    example: 'Im Jahr gehen 26.400 € Miete ein, für Reparaturen zahlen Sie 3.600 €: Der Geldfluss vor Finanzierung beträgt 22.800 €. Zahlen Sie der Bank 15.000 € Zinsen und Tilgung, bleiben davon 7.800 € vor Einkommensteuer.',
    needed: 'Im Bericht „Rendite und Geldfluss“. Er nimmt die Zahlungen aus dem Mietkonto und die Kosten der Steuerübersicht; jede Abweichung steht dort als eigene Zeile.',
    more: [
      { heading: 'Unterschied zum steuerlichen Überschuss', text: 'Die Steuer verteilt größeren Erhaltungsaufwand auf Wunsch auf mehrere Jahre, zählt Zahlungen um den Jahreswechsel zum Teil im anderen Jahr (Zehn-Tage-Regel), zieht Abschreibung und Schuldzinsen ab und die Zuführung zur Erhaltungsrücklage nicht. Der Geldfluss zählt alles im Jahr der Zahlung, ohne Abschreibung, und die Zuführung sofort. Beide Zahlen können deshalb weit auseinanderliegen.' },
      { heading: 'Vermutlich Finanzierung', text: 'Haben Sie Zinsen oder Raten als Kostenposition erfasst, nimmt der Bericht sie heraus und nennt jede mit ihrem Betrag. Solange Sie nichts zuordnen, erkennt er sie nur an der Beschreibung. Mit „Zuordnen“ sagen Sie, ob die Position die Zinsen eines Darlehens enthält, andere Finanzierungskosten sind oder keine Finanzierung.' },
      { heading: 'Was nicht zählt', text: 'Kaufpreis und Kaufnebenkosten. Kautionen, denn sie gehören dem Mieter, und Miete, die wegen Leerstand gar nicht einging. Behalten Sie einen Teil der Kaution ein und verrechnen ihn mit einer Forderung, zählt er in diesem Jahr als Einnahme.' },
      { heading: 'Eigennutzung, Kauf und Verkauf', text: 'Bewohnen Sie einen Teil selbst, steht Ihr privater Anteil an den Kosten in einer eigenen Zeile und zählt nicht mit. Was vor dem Übergang beim Kauf floss oder nach dem Verkauf als Miete des Erwerbers bei Ihnen einging, ebenso. Positionen, die vor dem Übergang bezahlt sind, nennt der Bericht einzeln: Haben Sie selbst gezahlt, etwa eine Renovierung vor dem Einzug, geht der Betrag zusätzlich ab.' },
    ],
  },
  cashFlowAfterRates: {
    topic: 'operation',
    title: 'Geldfluss nach Raten',
    short: 'Was vom Geldfluss eines Jahres bleibt, nachdem die Bank Zinsen und Tilgung bekommen hat, vor Einkommensteuer.',
    example: 'Geldfluss vor Finanzierung 22.800,00 €. Zwei Darlehen kosten zusammen 13.071,16 € Zinsen und 8.795,30 € Tilgung, also 21.866,46 €: Es bleiben 933,54 €, die Raten sind zu 104 % gedeckt.',
    needed: 'Im Bericht „Rendite und Geldfluss“, sobald in den Stammdaten ein Darlehen mit seinen Jahreswerten steht. Fehlt ein Jahreswert, steht dort ein Strich und der Name des Darlehens, auf Wunsch eine Schätzung aus den Konditionen.',
    more: [
      { heading: 'Zinsen zählen einmal', text: 'Für die Steuer stehen die Zinsen als Kostenposition da, beim Darlehen als Jahreswert der Bank. Ordnen Sie die Position dem Darlehen zu, zählt im Bericht nur der Wert der Bank. Weichen beide voneinander ab, nennt der Bericht beide Beträge. Entfällt in dem Jahr gar kein Teil des Darlehens auf das Objekt, etwa weil es schon zu Ende ist, zählt die Position als andere Finanzierungskosten, und der Bericht sagt, was Sie prüfen sollten.' },
      { heading: 'Sondertilgung, Zuschuss, Ablösung', text: 'Eine Sondertilgung ist Ihr Geld und geht ab. Ein Tilgungszuschuss mindert nur die Schuld, und eine Ablösung bezahlt das neue Darlehen; beide nennt der Bericht, ohne sie abzuziehen. Eine Vorfälligkeitsentschädigung zählt zu den anderen Finanzierungskosten.' },
      { heading: 'Deckung der Raten', text: 'Der Geldfluss vor Finanzierung geteilt durch Zinsen und Tilgung. Unter 100 % reicht er für die Raten nicht. Sondertilgungen und andere Finanzierungskosten zählen dabei nicht mit.' },
      { heading: 'Mehrere Häuser oder ein privater Teil', text: 'Bezahlt ein Darlehen mehrere Häuser, zählt bei jedem sein Anteil. Was privat oder nicht zugeordnet ist, steht in einer eigenen Zeile und zählt nicht mit. Bewohnen Sie einen Teil des Hauses selbst, gehört er in die Aufteilung des Darlehens, denn Mietfuchs kürzt Zinsen und Tilgung nicht von sich aus. Andere Finanzierungskosten aus Kostenpositionen zählen dagegen wie die übrigen Kosten ohne Ihren privaten Teil.' },
    ],
  },
  purchaseCosts: {
    topic: 'operation',
    title: 'Kaufnebenkosten',
    short: 'Was beim Kauf zum Kaufpreis dazukommt, vor allem Grunderwerbsteuer, Notar, Grundbuch und Makler.',
    example: 'Kaufpreis 400.000 €, Grunderwerbsteuer, Notar, Grundbuch und Makler zusammen 40.000 €: Tragen Sie beim Objekt unter „Kauf“ 400.000 € als Kaufpreis und 40.000 € als Kaufnebenkosten ein.',
    norm: '§ 255 Abs. 1 HGB',
    needed: 'Freiwillig in den Stammdaten beim Objekt unter „Kauf“. Sie zählen in der Mietrendite nach Kosten mit, in der vor Kosten nicht. Kosten für das Darlehen, etwa die Eintragung einer Grundschuld, gehören nicht dazu.',
  },
  // #1148, Schritt 3: Begriffe am Darlehen (Karte „Darlehen“ in den Stammdaten).
  remainingDebt: {
    topic: 'operation',
    title: 'Restschuld',
    short: 'Was von einem Darlehen noch nicht zurückgezahlt ist. Im Jahresauszug der Bank steht sie zum 31. Dezember.',
    example: 'Darlehen 200.000 €, im ersten Jahr 5.000 € getilgt: Die Restschuld am 31. Dezember beträgt 195.000 €.',
    needed: 'Freiwillig in den Stammdaten im Reiter „Objekt“, Karte „Darlehen“. Fehlt ein Jahr und kennt Mietfuchs Sollzins und Rate, schätzt es die Restschuld und schreibt „Schätzung“ dazu.',
    more: [
      { heading: 'Mehrere Häuser oder Wohnungen', text: 'Bezahlt ein Darlehen mehrere Häuser oder Wohnungen, steht bei jedem Objekt sein Anteil an der Restschuld. Jede Tilgung mindert dabei alle Teile im selben Verhältnis.' },
      { heading: 'Höher als der Darlehensbetrag', text: 'Das kommt vor, etwa wenn die Bank Zinsen gestundet hat. Mietfuchs weist darauf hin, speichert den Wert aber.' },
    ],
  },
  loanRepayment: {
    topic: 'operation',
    title: 'Tilgung',
    short: 'Der Teil Ihrer Zahlungen an die Bank, der das Darlehen zurückführt. Der andere Teil sind die Zinsen.',
    example: 'Sie zahlen im Jahr 9.000 € an die Bank, davon 4.000 € Zinsen: Die Tilgung beträgt 5.000 €, und um diesen Betrag sinkt die Restschuld.',
    norm: '§ 9 Abs. 1 Satz 3 Nr. 1 EStG',
    needed: 'Bei den Jahreswerten eines Darlehens. In der Steuer zählen nur die Zinsen, die Tilgung nicht. Die Zinsen übernimmt die Steuerübersicht aus Ihren Kostenpositionen, nicht aus dem Darlehen.',
    more: [
      { heading: 'Sondertilgung', text: 'Eine Zahlung zusätzlich zur vereinbarten Rate. Tragen Sie sie einzeln mit Datum ein und nicht noch einmal bei der Tilgung des Jahres.' },
      { heading: 'Tilgungszuschuss', text: 'Ein Betrag, um den ein Förderdarlehen sinkt, ohne dass Sie zahlen. Er steht deshalb getrennt von der Sondertilgung. Wie er in der Steuer zählt, klären Sie mit Ihrer Steuerberatung.' },
    ],
  },
  fixedInterest: {
    topic: 'operation',
    title: 'Zinsbindung',
    short: 'Der Zeitraum, für den der Zinssatz Ihres Darlehens fest vereinbart ist. Danach brauchen Sie für die Restschuld eine neue Vereinbarung oder zahlen sie zurück.',
    example: 'Zinsbindung bis 30.06.2030: Bis dahin bleibt Ihr Zinssatz gleich. Ist das Darlehen dann noch nicht getilgt, gilt für die Restschuld ein neuer Zinssatz.',
    needed: 'Freiwillig beim Darlehen unter „Zinsbindung bis“. Mietfuchs erinnert zwölf Monate vorher unter „Demnächst fällig“. Das Ende der Zinsbindung ist meist nicht das Ende des Darlehens.',
  },
  borrowingRate: {
    topic: 'operation',
    title: 'Sollzins',
    short: 'Der Zinssatz im Jahr, nach dem die Bank die Zinsen auf die Restschuld berechnet. Er steht im Darlehensvertrag. Der Effektivzins ist meist höher, weil er weitere Kosten enthält; für die Schätzung ist er der falsche.',
    example: 'Restschuld 300.000 €, Sollzins 3,8 %: Für einen Monat sind das 300.000 € × 3,8 % ÷ 12 = 950 € Zinsen.',
    norm: '§ 489 Abs. 5 BGB',
    needed: 'Freiwillig beim Darlehen unter „Konditionen“, nur für die Schätzung von Jahren ohne Wert der Bank.',
    more: [
      { heading: 'Neuer Zins nach der Zinsbindung', text: 'Legen Sie für den Anschlusszins weitere Konditionen mit dem ersten Tag an. Ohne sie hört die Schätzung am Ende der Zinsbindung auf, denn Mietfuchs rät keinen Zins.' },
    ],
  },
  annuity: {
    topic: 'operation',
    title: 'Annuität',
    short: 'Eine gleichbleibende Rate aus Zinsen und Tilgung. Weil die Restschuld sinkt, werden die Zinsen darin von Monat zu Monat kleiner und die Tilgung größer.',
    example: 'Darlehen 300.000 €, Sollzins 3,8 %, Rate 1.450 €: Im ersten Monat sind 950 € Zinsen und 500 € Tilgung, im zweiten 948,42 € Zinsen und 501,58 € Tilgung.',
    needed: 'Beim Darlehen unter „Konditionen“ heißt sie „gleichbleibende Rate“. Kennen Sie die Rate nicht, rechnet Mietfuchs sie aus der anfänglichen Tilgung: 300.000 € × (3,8 % + 2 %) ÷ 12 = 1.450 €.',
    more: [
      { heading: 'Feste Tilgung', text: 'Hier bleibt die Tilgung gleich und die Zinsen kommen dazu; die ganze Zahlung wird mit der Zeit kleiner.' },
      { heading: 'Endfällig', text: 'Hier zahlen Sie bis zum Ende nur Zinsen und dann das ganze Darlehen auf einmal zurück.' },
    ],
  },
  // #1099 (Entwurf 2026-12-21-auswertungen-design.md): die Seite „Berichte“ (bis #1128 „Auswertungen“). Bewusst ohne
  // Namen einzelner Berichte, damit eine neue Kachel den Begriff nicht ändern muss.
  reports: {
    topic: 'operation',
    title: 'Berichte',
    short: 'Die Seite „Berichte“ (Seitenleiste, unter „Haus & Verträge“) ordnet die Berichte von Mietfuchs nach Fragen, etwa „Was kostet mein Haus?“ oder „Wie ist belegt?“. Jede Kachel sagt in einem Satz, was der Bericht zeigt, und öffnet ihn. Fehlt dafür noch etwas, nennt sie, was anzulegen ist.',
    example: 'Sie fragen sich, welche Wohnung 2026 wie viel gekostet hat: Unter „Was kostet mein Haus?“ zeigt „Kosten je Wohnung“ Betriebskosten und Erhaltung je Wohnung, zum Drucken und als CSV-Datei.',
    needed: 'Wenn Sie eine Übersicht suchen, ohne zu wissen, auf welcher Seite sie steht. Die Seite selbst ändert keine Daten.',
    more: [
      { heading: 'Mehrere Objekte und Filter', text: 'Oben in jedem Bericht wählen Sie bei mehreren Objekten eines, mehrere oder alle, dazu je nach Bericht Jahr, Filter und Gruppen. „Drucken“ und „Als CSV“ nehmen genau das mit. Die Wahl gilt für alle Berichte, bis Sie die App schließen oder sie abwählen; nur eine gespeicherte Ansicht hat ihre eigene. Objekt und Zeitraum der Seitenleiste ändert sie nicht. Ein Filter, den ein Bericht nicht kennt, steht grau da und wirkt dort nicht.' },
      { heading: 'Ansicht speichern', text: 'Eine Auswahl, die Sie öfter brauchen, merken Sie sich im Bericht mit „Ansicht speichern“ unter einem eigenen Namen. Sie steht dann oben auf der Seite „Berichte“ und im Backup. Gemerkt wird nur die Auswahl: Beim Öffnen rechnet der Bericht mit den Daten, die dann erfasst sind, wahlweise für das Jahr der Seitenleiste oder immer für dasselbe. Ihre eigene Auswahl in den Berichten bleibt davon unberührt: Verlassen Sie die Ansicht mit „← Alle Berichte“, gilt sie wieder wie vorher.' },
      { heading: 'Verbrauch je Wohnung', text: 'Zeigt Wasser, Wärme und Strom aus Ihren Ablesungen neben dem Zeitraum davor, mit denselben Zahlen wie die Seite „Zähler“ und die Abrechnung. Fehlen Ablesungen, steht dort, welche; hochgerechnet wird nichts, und ohne zwei ganz gemessene Zeiträume gibt es keine Veränderung.' },
      { heading: 'Zähler', text: 'Listet alle Zähler eines oder mehrerer Objekte, je Zählerart eine Tabelle, mit Nummer, Zuordnung und letztem Stand. „Hauptzähler“ und „Zähler leerer Wohnungen“ unter „Filter“ zeigen zusammen, was meist Sie selbst dem Versorger melden; ist der Allgemeinstrom als „Teil des Hauses“ eingetragen, wählen Sie „Zähler für einen Teil des Hauses“ dazu. Zum Ablesen drucken Sie auf Wunsch leere Spalten für Datum und Stand mit.' },
      { heading: 'Offene Posten, Mieteinnahmen und Überschuss', text: '„Offene Posten“ zeigt, was Mieter heute schulden, gleich woraus. „Mieteinnahmen“ zeigt je Monat oder Jahr, was laut Mietkonto vereinbart und gezahlt ist. Für die Steuer gilt „Überschuss je Objekt über die Jahre“, denn dort zählen auch andere Einnahmen und in der Regel der Tag, an dem das Geld einging.' },
      { heading: 'Rendite und Geldfluss', text: 'Zeigt je Kalenderjahr die vereinbarte Kaltmiete und, wenn beim Objekt unter „Kauf“ ein Kaufpreis steht, die Mietrendite vor und nach Kosten. Ohne Kaufpreis steht dort ein Strich. Darunter stehen Einnahmen, Kosten und der Geldfluss vor Finanzierung, mehrere Jahre nebeneinander, mit eingetragenem Darlehen auch der Geldfluss nach Raten.' },
    ],
  },
} satisfies Record<string, Term>

export type TermId = keyof typeof GLOSSARY

// Die ganze Erklärung als Text, für Suche und Wächter: `short`, Punkte, Überschriften und Absätze von `more`, dazu `exampleMore`.
export function explainedText(t: Pick<Term, 'short' | 'points' | 'more' | 'exampleMore'>): string[] {
  return [t.short, ...(t.points ?? []), ...(t.more ?? []).flatMap((m) => (typeof m === 'string' ? [m] : [m.heading, m.text])), ...(t.exampleMore ?? [])]
}
