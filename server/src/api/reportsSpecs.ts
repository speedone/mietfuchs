// Schnittstelle, Thema Fristen, Hinweise und Berichte (#1244): die Beschreibungen; die Rümpfe stehen in reports.ts.
import * as z from 'zod'
import { COST_LINES, INCOME_LINES } from '../../../shared/cashFlow.ts'
import type { DayState } from '../../../shared/occupancy.ts'
import type { NoticeSubject, UpcomingDeadline, UpcomingDeadlineKind } from '../../../shared/types.ts'
import type { VacancySpan } from '../../../shared/vacancy.ts'
import { describeAction, inputOf, only, text, type Assert, type Flat, type Same } from './define.ts'
import { AmountBasisSchema, asOf, calendarYear, cents, day, noticeCode, NoticeLevelSchema, period, propertyId, SpanSchema, stand } from './specs.ts'


// ---------- Fristen ----------
export const DeadlineKindSchema = z.enum([
  'settlement', 'objection', 'reservation', 'openObjection', 'deposit', 'calibration', 'loanFixedRate', 'rentStep', 'rentIncrease', 'rentConsent',
  'duty', 'dutiesMissingDate', 'requestsOpen', 'custom', 'invoiceDue', 'claimLimitation', 'installment', 'depositRate', 'unreadableDay',
])
export const DutyRankSchema = z.enum(['due', 'dutyNoInterval', 'recommended'])
export const DeadlineStageSchema = z.enum([
  'notClosed', 'notSent', 'partlySent', 'received', 'receivedLate', 'settle', 'settleOrHandOver', 'exclusionOpen',
  'consentRunning', 'suitRunning', 'lapsed', 'refused', 'partial', 'planLapsed', 'planToCheck', 'arrearsThreshold',
])
export const DeadlineSchema = z.object({
  id: z.string().describe('Kennung des Eintrags, gleichbleibend, solange er besteht'),
  kind: DeadlineKindSchema.describe('settlement Abrechnung versenden, objection Einwendungsfrist des Mieters, reservation Nachberechnung zu einer Abrechnung unter Vorbehalt, openObjection offene Einwendung, deposit Kaution nach Auszug, calibration Eichfrist, '
    + 'loanFixedRate Ende der Zinsbindung, rentStep neue Stufe der Staffelmiete, rentIncrease Mieterhöhung möglich, rentConsent Zustimmung zur Mieterhöhung, duty Prüfung oder Wartung, '
    + 'dutiesMissingDate Prüfungen ohne Datum der letzten Prüfung, requestsOpen offene Meldungen von Mietern, custom eigener Termin, invoiceDue Rechnung mit Umsatzsteuer, '
    + 'claimLimitation Verjährung einer Forderung, installment Rate einer Ratenvereinbarung, depositRate Rate der Kaution, unreadableDay Forderung, Rate, eigener Termin oder Zinsbindung mit einem gespeicherten Datum, das es nicht gibt (date ist null)'),
  title: z.string().describe('worum es geht, ein fester Text von Mietfuchs'),
  date: day.nullable().describe('der Tag, dessen Bedeutung dateMeaning nennt; liegt er vor asOf, ist er vorbei. null: ohne Termin'),
  dateMeaning: z.enum(['due', 'ends', 'from', 'since']).nullable().describe('due: bis dahin zu tun; ends: an diesem Tag endet eine Frist oder Bindung; from: ab diesem Tag gilt es oder ist es möglich; since: offen seit'),
  latestDate: day.nullable().describe('spätester Tag, wo es neben date einen gibt: Ende des Spielraums einer empfohlenen Prüfung, letzter Tag einer pünktlichen Zahlung'),
  guidelineOnly: z.boolean().describe('true: Es geht nur um Gewerbe, Stellplatz oder Lager; das Datum ist ein Anhalt und keine gesetzliche Frist'),
  stage: DeadlineStageSchema.nullable().describe('Stand: Abrechnung und Nachberechnung notClosed nicht abgeschlossen bzw. angelegt, notSent nicht versandt, partlySent nicht an alle versandt; Einwendung received eingegangen, receivedLate vermutlich verspätet eingegangen; '
    + 'Kaution settle abrechnen, settleOrHandOver abrechnen oder dem Erwerber übergeben; Mieterhöhung exclusionOpen: ob der Vertrag sie ausschließt, ist nicht eingetragen; '
    + 'Zustimmung consentRunning Frist des Mieters läuft, suitRunning Klagefrist läuft, lapsed beide vorbei, refused abgelehnt, partial teilweise zugestimmt; '
    + 'Raten planLapsed Verfallklausel ausgelöst, planToCheck Vereinbarung prüfen; Kaution arrearsThreshold: Rückstand nach § 569 Abs. 2a BGB erreicht'),
  tenancyId: z.string().nullable(),
  tenantName: z.string().nullable().describe('wie in list_tenancies'),
  unitId: z.string().nullable(),
  unitName: z.string().nullable().describe('wie in list_units'),
  periodKey: z.string().nullable().describe('Beginn des Abrechnungszeitraums des Objekts als JJJJ-MM, die Angabe period für get_settlement, mit heatingPeriodKey die für get_heating_settlements; null, wo es keinen gibt'),
  heatingPeriodKey: z.string().nullable().describe('Beginn der Heizperiode als JJJJ-MM, wenn es um eine getrennte Heizkostenabrechnung geht; keine Angabe period'),
  heatingPlantId: z.string().nullable().describe('deren Heizanlage'),
  meterId: z.string().nullable().describe('Zähler, bei calibration'),
  dutyRank: DutyRankSchema.nullable().describe('bei duty: due gesetzlich mit Abstand, dutyNoInterval gesetzlich ohne festen Abstand (der Termin folgt einer Empfehlung), recommended nur empfohlen'),
  norm: z.string().nullable().describe('bei duty die Fundstelle'),
  effectiveFrom: z.string().nullable().describe('bei rentIncrease der früheste Monat der neuen Miete (JJJJ-MM)'),
  newRentCents: z.int().nullable().describe('bei rentStep die neue Kaltmiete je Monat in Cent'),
  newRentBasis: AmountBasisSchema.describe('ob newRentCents net (zuzüglich Umsatzsteuer) oder gross (Endbetrag) ist; null: ohne Umsatzsteuer oder keine neue Miete'),
  openCents: z.int().nullable().describe('was der Mieter noch schuldet, in Cent, bei claimLimitation, installment und depositRate, bei unreadableDay für Forderung und Rate; null, wenn ein Mietrückstand ohne gültiges Datum vielleicht schon im Mietkonto steht und deshalb nicht mitzählt'),
  heldCents: z.int().nullable().describe('bei deposit die Kaution, die noch beim Vermieter liegt, in Cent; er schuldet dem Mieter die Abrechnung darüber'),
  count: z.int().nullable().describe('Anzahl bei dutiesMissingDate und requestsOpen'),
  subject: z.string().optional().describe('Bezeichnung des Zählers, Geräts, Darlehens, eigenen Termins oder der Forderung; nennt der Eintrag weitere Objekte, nur bei einem Zugang für alle Objekte'),
  tenantNames: z.array(z.string()).optional().describe('betroffene Mieter, wenn eine Abrechnung nicht an alle oder an verschiedenen Tagen versandt wurde'),
}).meta({ id: 'Deadline' })

export const listDeadlines = describeAction({
  name: 'list_deadlines',
  title: 'Fristen und Erinnerungen',
  description: 'Was bei einem Objekt ansteht oder überfällig ist: Abrechnungs- und Einwendungsfristen, Eichfristen, Prüfungen und Wartung, Mieterhöhungen, Kautionen, Raten und eigene Termine, nach Datum sortiert. '
    + 'Es sind dieselben Einträge wie unter „Demnächst fällig“. Erledigtes fehlt.',
  path: '/properties/{propertyId}/deadlines',
  permission: 'read',
  input: inputOf({
    propertyId,
    days: text(/^(?:90|730)$/, 'Die Angabe days ist ungültig: Möglich sind 90 und 730.').optional().describe('wie weit voraus, in Tagen: 90 (Voreinstellung) oder 730'),
  }),
  output: z.object({
    asOf,
    until: day.describe('letzter Tag des Fensters; Eichfristen und Zinsbindungen stehen immer mindestens zwölf Monate vorher da'),
    deadlines: z.array(DeadlineSchema),
  }),
})

// ---------- Hinweise ----------
export const NoticeSubjectKindSchema = z.enum(['costItem', 'unit', 'tenancy', 'meter', 'rentLedger', 'heatingPlant', 'heatingCosts', 'heatingDevices', 'heatingSettlement'])
export const PeriodNoticeSchema = z.object({
  code: noticeCode,
  level: NoticeLevelSchema,
  title: z.string().nullable().describe('fester Titel; null bei einer Art, die diese Version nicht mehr kennt'),
  informational: z.boolean().describe('true: reine Auskunft, nichts zu tun'),
  subjectKind: NoticeSubjectKindSchema.nullable().describe('worauf er sich bezieht: costItem Kostenposition, unit Einheit, tenancy Mietverhältnis, rentLedger Mietkonto eines Mietverhältnisses, meter Zähler, heatingPlant Heizanlage, heatingCosts deren Heizkosten, heatingDevices deren Geräte und Ablesungen, heatingSettlement deren getrennte Abrechnung'),
  subjectId: z.string().nullable().describe('dessen Kennung (bei den vier Werten mit heating die der Heizanlage); null ohne Angabe oder wenn es das nicht mehr gibt'),
  finding: z.string().optional().describe('Befund'),
  todo: z.string().optional().describe('was zu tun ist; fehlt, wenn nichts'),
  reason: z.string().optional().describe('Begründung mit Fundstellen'),
}).meta({ id: 'PeriodNotice' })

export const listNotices = describeAction({
  name: 'list_notices',
  title: 'Hinweise zu einer Abrechnung',
  description: 'Was Mietfuchs zur Betriebskostenabrechnung eines Zeitraums anmerkt: Fehler, Warnungen und Auskünfte, je mit der Stelle, auf die sie sich beziehen. '
    + 'Hinweise zu getrennt abgerechneten Heizkosten (heatingSeparate) stehen in get_heating_settlements.',
  path: '/properties/{propertyId}/settlements/{period}/notices',
  permission: 'read',
  input: inputOf({ propertyId, period }),
  output: z.object({
    ...stand,
    closed: z.boolean().describe('true: abgeschlossen, die Hinweise sind die vom Tag des Abschlusses'),
    draftReasons: stand.draftReasons.describe('wie in get_settlement. Bei noCosts heißt eine kurze oder leere Liste nicht, dass alles stimmt'),
    blocking: z.int().describe('Anzahl der Fehler, ohne deren Behebung Mietfuchs vor dem Abschließen nachfragt oder es sperrt; 0 bei einer abgeschlossenen Abrechnung'),
    notices: z.array(PeriodNoticeSchema),
  }),
})

// ---------- Leerstand ----------
export const DayStateSchema = z.enum(['rented', 'self', 'free', 'rooms', 'withFlat'])
export const VacancyUnitSchema = z.object({
  unitId: z.string(),
  unitName: z.string().describe('wie in list_units'),
  parentUnitId: z.string().nullable().describe('bei einem Zimmer die Wohnung; Zimmer und Wohnung stehen beide da, ihre Tage nicht zusammenzählen'),
  stateToday: DayStateSchema.describe('heute, gleich welches Jahr gefragt ist: rented vermietet, self selbst genutzt, free frei, rooms über die Zimmer belegt, withFlat Zimmer der als Ganze vermieteten Wohnung'),
  nextTenancyStart: day.nullable().describe('Beginn des nächsten schon erfassten Mietverhältnisses nach heute'),
  rentedDays: z.int().describe('vermietete Tage im gezählten Zeitraum'),
  selfUsedDays: z.int().describe('selbst genutzte Tage, kein Leerstand'),
  vacantDays: z.int().describe('leer stehende Tage'),
  vacantSpans: z.array(SpanSchema).describe('leer stehende Zeiträume, erster und letzter Tag eingeschlossen'),
  lostRentCents: cents('entgangene Miete, geschätzt, ohne gesondert vereinbarte Umsatzsteuer; null: nicht bekannt, weil es für keinen der leeren Tage eine Miete zum Schätzen gibt,').nullable(),
  estimateInclusive: z.boolean().describe('true: geschätzt mit einer Inklusivmiete, die Betriebskosten enthält, statt mit einer Kaltmiete'),
  daysWithoutEstimate: z.int().describe('leer stehende Tage, für die es keine Miete zum Schätzen gibt; sie fehlen in lostRentCents, der Betrag ist dann zu niedrig'),
  daysCountedWithFlat: z.int().describe('bei einem Zimmer: leer stehende Tage, deren entgangene Miete schon bei der Wohnung steht'),
}).meta({ id: 'VacancyUnit' })

export const getVacancy = describeAction({
  name: 'get_vacancy',
  title: 'Belegung und Leerstand eines Jahres',
  description: 'Je Wohnung und Einheit, ob sie heute vermietet ist, dazu vermietete, selbst genutzte und leer stehende Tage eines Kalenderjahres und die entgangene Kaltmiete. '
    + 'Die entgangene Miete ist eine Schätzung mit der Leerstandsmiete der Einheit oder der zuletzt vereinbarten Kaltmiete.',
  path: '/properties/{propertyId}/vacancy/{year}',
  permission: 'read',
  input: inputOf({ propertyId, year: calendarYear.describe('Kalenderjahr als JJJJ, höchstens das laufende') }),
  output: z.object({
    year: z.int(),
    asOf,
    running: z.boolean().describe('true: laufendes Jahr, gezählt nur bis heute'),
    counted: SpanSchema.nullable().describe('der gezählte Zeitraum: das Kalenderjahr, im laufenden bis heute, ab dem Kauf und bis zum Verkauf; null, wenn kein Tag zählt'),
    units: z.array(VacancyUnitSchema),
    lostRentCents: cents('Summe der geschätzten entgangenen Miete, ohne die Tage aus daysWithoutEstimate; null, wenn sich nichts davon schätzen ließ,').nullable(),
  }),
})

// ---------- Einnahmen und Ausgaben ----------
export const IncomeLineSchema = z.enum(INCOME_LINES)
  .describe('rent Mieten und Vorauszahlungen, backPayments Nachzahlungen aus Abrechnungen, refunds ausgezahlte Guthaben aus Abrechnungen, offsetBefore mit Hauswartvergütung verrechnet und nicht im Mietkonto, '
    + 'claims Zahlungen auf sonstige Forderungen, beforePurchase vor dem Übergang beim Kauf eingegangen und nicht gezählt, acquirer nach dem Verkauf eingegangene Miete des Erwerbers')
export const ExpenseLineSchema = z.enum(COST_LINES)
  .describe('taxCosts Kosten laut Steuerübersicht vor Kürzungen, withdrawal aus der Erhaltungsrücklage bezahlt, costsBeforePurchase vor dem Übergang beim Kauf bezahlt und nicht gezählt, '
    + 'financing vermutlich Finanzierung (Zinsen, Raten), loanInterest als Zinsen eines Darlehens zugeordnet, loanOther als andere Finanzierungskosten zugeordnet (beide zählen stattdessen im Feld financing des Jahres), '
    + 'reserve Zuführung zur Erhaltungsrücklage, private privater Teil bei Eigennutzung')
const line = <T extends z.ZodType>(key: T, sign: string) => z.object({ key, label: z.string().describe('Bezeichnung der Zeile'), amountCents: cents(sign) })
export const CashFlowYearSchema = z.object({
  year: z.int(),
  available: z.boolean().describe('false: Dieses Jahr lässt sich nicht rechnen; Mietfuchs nennt den Grund im Bericht „Rendite und Geldfluss“'),
  running: z.boolean().describe('true: laufendes Jahr, nur soweit bisher erfasst'),
  incomeCents: z.int().nullable().describe('gezahlte Einnahmen in Cent, auch Vorauszahlungen und Pauschalen für Betriebskosten; null, wenn sie unbekannt sind, etwa weil Miete vereinbart, aber keine Zahlung erfasst ist'),
  expensesCents: z.int().nullable().describe('Ausgaben ohne Finanzierung in Cent, positiv; 0 mit leerem expenses heißt, dass keine erfasst sind'),
  resultCents: z.int().nullable().describe('Einnahmen minus Ausgaben in Cent, negativ, wenn mehr ausgegeben als eingenommen wurde; vor Zinsen, Tilgung und Einkommensteuer; vorläufig, solange running true ist oder Kosten fehlen'),
  income: z.array(line(IncomeLineSchema, 'Betrag; negativ mindert die Einnahmen,').meta({ id: 'IncomeLine' })).describe('woraus sich incomeCents ergibt, ohne Zeilen mit 0; auch da, wenn incomeCents null ist'),
  expenses: z.array(line(ExpenseLineSchema, 'Betrag; negativ mindert die Ausgaben,').meta({ id: 'ExpenseLine' })).describe('woraus sich expensesCents ergibt, ohne Zeilen mit 0'),
  financing: z.object({
    interestCents: z.int().nullable().describe('Zinsen in Cent; null, wenn der Wert der Bank bei einem Darlehen fehlt'),
    principalCents: z.int().nullable().describe('Tilgung in Cent; null, wenn der Wert der Bank bei einem Darlehen fehlt'),
    extraCents: cents('Sondertilgung'),
    otherCents: cents('andere Finanzierungskosten'),
    leftCents: z.int().nullable().describe('was nach allen Raten bleibt, in Cent, negativ, wenn es nicht reicht; vor Einkommensteuer; null, wenn ein Wert fehlt'),
  }).meta({ id: 'Financing' }).nullable().describe('Darlehen, bei einem geteilten der Anteil dieses Objekts; null ohne Darlehen und Finanzierungskosten'),
  tenanciesWithoutPayment: z.int().describe('Mietverhältnisse ohne jede erfasste Zahlung im Jahr neben solchen mit; die Einnahmen sind dann vermutlich zu niedrig'),
  rentElsewhere: z.boolean().describe('true: Mieten führt ein anderes Programm, sie fehlen hier'),
  includesVat: z.boolean().describe('true: In diesem Jahr gibt es Umsatzsteuer. Alle Beträge sind brutto; was an das Finanzamt ging, fehlt'),
  hints: z.array(z.string()).optional().describe('Hinweise in Worten; nur bei einem Zugang für alle Objekte, denn sie können Darlehen anderer Objekte nennen'),
}).meta({ id: 'CashFlowYear' })

export const getCashFlow = describeAction({
  name: 'get_cash_flow',
  title: 'Einnahmen und Ausgaben je Jahr',
  description: 'Was ein Objekt je Kalenderjahr eingebracht und gekostet hat, nach dem Tag der Zahlung, dazu Zinsen und Tilgung laut Bank. '
    + 'Dieselben Zahlen wie der Bericht „Rendite und Geldfluss“ ohne Schätzung. Kein steuerlicher Überschuss: Für die Anlage V gelten andere Regeln. Alle Beträge sind brutto. Kautionen und Kaufpreis zählen nicht.',
  path: '/properties/{propertyId}/cash-flow',
  permission: 'read',
  input: inputOf({ propertyId }),
  output: z.object({ years: z.array(CashFlowYearSchema).describe('jedes Jahr ab der ersten Zahlung oder Kostenposition, das älteste zuerst') }),
})

// ---------- Übereinstimmung mit shared/, zur Übersetzungszeit ----------
export type Checks = [
  Assert<Same<z.output<typeof DeadlineKindSchema>, UpcomingDeadlineKind>>,
  Assert<Same<z.output<typeof DutyRankSchema>, Extract<UpcomingDeadline, { kind: 'duty' }>['rank']>>,
  Assert<Same<z.output<typeof NoticeSubjectKindSchema>, NoticeSubject['kind']>>,
  Assert<Same<z.output<typeof DayStateSchema>, DayState>>,
  Assert<Same<Flat<z.output<typeof SpanSchema>>, Flat<VacancySpan>>>,
]
