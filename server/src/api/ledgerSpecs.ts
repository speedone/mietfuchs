// Schnittstelle, Thema Mietkonto und Kautionen (#1244): Beschreibungen; die Rümpfe stehen in ledger.ts.
//
// Vorzeichen und Benennung wie überall, siehe specs.ts. **0 heißt nichts offen, `null` nicht bekannt.** Forderungen und Mieten sind brutto.
import * as z from 'zod'
import type {
  DepositEntry, DepositEntryKind, DepositForm, DepositPurpose, DepositStatus, InstallmentRateState, InstallmentSubject, Payment, PaymentKind, RentMonthStatus, RentStatementOpenMonth, TenantClaimKind,
} from '../../../shared/types.ts'
import { describeAction, inputOf, only, text, type Assert, type Flat, type Same } from './define.ts'
import { asOf, calendarYear, cents, day, ID, id, propertyId } from './specs.ts'

const month = z.string().describe('Monat als JJJJ-MM')
const tenant = {
  tenancyId: id('des Mietverhältnisses'),
  tenantName: z.string().describe('wie in list_tenancies'),
  unitId: id('der Einheit'),
  unitName: z.string().describe('wie in list_units'),
}
// Wo ein Mietverhältnis stehen kann, das inzwischen zu einem anderen Objekt gehört
const claimant = {
  ...tenant,
  unitId: id('der Einheit').nullable().describe('Kennung der Einheit; null, wenn movedAway true ist'),
  unitName: z.string().nullable().describe('wie in list_units; null, wenn movedAway true ist'),
  movedAway: z.boolean().describe('true: Das Mietverhältnis gehört inzwischen zu einem anderen Objekt. Hier steht nur, was aus Abrechnungen dieses Objekts offen ist; Miete, Kaution und alles Weitere stehen dort'),
}
const planId = z.string().nullable().describe('Kennung der Ratenvereinbarung aus list_installment_plans; null ohne')

// ---------- Was für das ganze Objekt gilt ----------
const recording = {
  rentPaymentsRecorded: z.boolean().describe('false: Für dieses Objekt ist keine Mietzahlung erfasst. Ein genannter Rückstand sagt dann nichts über die Mieter, denn das ganze laufende Jahr steht als offen da. Ist der Rückstand null, gibt es dazu keine Aussage, etwa weil ein anderes Programm die Mieten führt'),
  rentPaymentsMissing: z.boolean().describe('true: Im laufenden Jahr ist Miete im Rückstand, für das ganze Objekt aber seit dem 1. Januar keine Mietzahlung erfasst. Der Rückstand kann dann allein daran liegen, dass niemand die Zahlungen eingetragen hat. false: Dieser Verdacht besteht nicht'),
  rentElsewhereFrom: z.string().nullable().describe('ab diesem Monat (JJJJ-MM) führt ein anderes Programm die Mieten; von dort kennt Mietfuchs keinen Rückstand. null: Mietfuchs führt sie selbst'),
}

// ---------- Abrechnungssalden und sonstige Forderungen ----------
export const PaymentPartSchema = z.object({
  paymentId: z.string().describe('Kennung der Zahlung'),
  date: day.describe('Tag der Zahlung'), receivedCents: cents('vom Mieter gezahlt; negativ an ihn ausgezahlt oder zurückgebucht,'),
}).meta({ id: 'PaymentPart' })
export const TenantClaimKindSchema = z.enum(['smallRepair', 'damage', 'key', 'arrears', 'other'])
export const ClaimKindSchema = z.enum(['settlement', 'supplement', 'heatingSettlement', ...TenantClaimKindSchema.options])
export const ClaimSchema = z.object({
  kind: ClaimKindSchema.describe('settlement Ergebnis der Betriebskostenabrechnung, supplement Nachberechnung dazu (zusätzlich zum Ergebnis der Abrechnung), heatingSettlement Ergebnis einer getrennten Heizkostenabrechnung, smallRepair Kleinreparatur, damage Schaden, key Schlüssel, arrears Mietrückstand aus einem anderen Programm (nicht im Mietkonto enthalten), other Sonstiges'),
  periodKey: z.string().nullable().describe('bei einer Abrechnung der Beginn des Abrechnungszeitraums des Objekts als JJJJ-MM, die Angabe period: bei settlement und supplement für get_settlement, bei heatingSettlement für get_heating_settlements (der Zeitraum, in dem die Heizperiode endet)'),
  heatingPeriodKey: z.string().nullable().describe('bei heatingSettlement der Beginn der Heizperiode als JJJJ-MM; er ist keine Angabe period'),
  heatingPlantId: z.string().nullable().describe('bei heatingSettlement die Heizanlage'),
  claimId: z.string().nullable().describe('Kennung einer eingetragenen Forderung'),
  costItemId: z.string().nullable().describe('bei einer Kleinreparatur die Kostenposition'),
  date: day.nullable().describe('Tag, an dem die Forderung entstand; bei einer Abrechnung das Ende des Zeitraums; null, wenn der gespeicherte Tag nicht im Kalender steht'),
  sentOn: day.nullable().describe('nur bei Abrechnungen: Tag des Versands an den Mieter; null, wenn keiner eingetragen ist'),
  tenantOwesCents: cents('ursprünglicher Betrag, brutto, vor allen Zahlungen; positiv schuldet der Mieter, negativ ist es sein Guthaben. Bei Abrechnungen derselbe Wert wie dort,'),
  laterPrepaymentCents: cents('nur bei Abrechnungen: Vorauszahlungen, die erst nach dem Abschluss eingingen und den offenen Betrag mindern,'),
  tenantStillOwesCents: cents('davon noch offen; positiv schuldet der Mieter, negativ ist es sein noch nicht ausgezahltes Guthaben, 0 beglichen,'),
  dueCents: cents('davon heute fällig, nie negativ. Nicht dabei sind noch nicht versandte Abrechnungen, laufende Zahlungsfristen und gestundete Raten;'),
  dueOn: day.nullable().describe('Fälligkeit des offenen Betrags: Ende der Zahlungsfrist, Tag der Forderung oder Tag der ältesten offenen Rate; null, wenn nichts offen oder kein Versand eingetragen ist'),
  installmentPlanId: planId,
  arrearsOffsetCents: cents('nur bei einem Guthaben aus einer Abrechnung: der Teil, der sich mit dem Mietrückstand ausgleicht und nicht auszuzahlen ist; null: nicht bekannt, weil das Mietkonto bei einem anderen Objekt steht,').nullable(),
  payments: z.array(PaymentPartSchema).describe('Zahlungen auf diese Forderung'),
  label: z.string().optional().describe('Bezeichnung mit dem eingetragenen Grund'),
}).meta({ id: 'Claim' })

// ---------- Offene Posten ----------
export const OpenMonthSchema = z.object({
  month, dueOn: day.nullable().describe('Tag, an dem die Miete dieses Monats fällig war; null, wenn er nicht bekannt ist'),
  arrearsCents: cents('Rückstand dieses Monats'),
}).meta({ id: 'RentArrearsMonth' })
const rentArrears = {
  arrearsCents: cents('Mietrückstand über alle Jahre, wie im Mietkonto. Kann mehr offen sein, steht es in possiblyMoreDueCents. Nicht dabei sind Monate, deren Eingang noch nicht zu erwarten war, gestundete Beträge und Vorauszahlungen, die nur noch über die Abrechnung laufen. null: nicht bekannt, weil die Mieten hier nicht erfasst sind; 0: kein Rückstand,').nullable(),
  arrearsSince: day.nullable().describe('Fälligkeitstag des ältesten Rückstands: eines Monats oder, wo eine Ratenvereinbarung gilt, der ältesten überfälligen Rate; null ohne Rückstand oder wenn er nicht bekannt ist'),
  arrearsMonths: z.array(OpenMonthSchema).describe('der Rückstand je Monat, ältester zuerst, auch der Teil aus überfälligen Raten; dueOn ist der ursprüngliche Tag des Monats'),
  arrearsOffsetCents: cents('Teil des Rückstands, der sich mit einem Guthaben aus einer Abrechnung ausgleicht; eine Zahlungserinnerung fordert nur den Rest,'),
  deferredCents: cents('Mietrückstand, den eine Ratenvereinbarung stundet; nicht in arrearsCents,'),
  possiblyMoreDueCents: cents('Warnung, keine Forderung: Geschätzt, wie viel Miete neben arrearsCents noch offen sein kann, weil für einen Teil der Mietzeit keine Kaltmiete eingetragen ist und Geld aus dieser Zeit spätere Monate deckt. Weder in arrearsCents noch in dueCents oder einer Summe enthalten; nicht mit dueCents addieren. Weder Ober- noch Untergrenze: Der Mieter kann alles gezahlt haben, es kann aber auch mehr offen sein. Genau lässt es sich erst sagen, wenn der Vermieter die Kaltmiete nachgetragen hat. 0: kein Anhaltspunkt dafür, nicht dass sicher nichts fehlt; null: nicht bekannt, weil die Mieten hier nicht erfasst sind,').nullable(),
}
export const OpenAccountSchema = z.object({
  ...claimant,
  end: day.nullable().describe('letzter Tag des Mietverhältnisses; null, solange es läuft oder wenn movedAway true ist'),
  dueCents: cents('heute fällig: Mietrückstand, soweit bekannt, und der fällige Teil der Forderungen zusammen, positiv schuldet der Mieter; null: nicht bekannt, weil die Mieten hier nicht erfasst sind,').nullable(),
  dueSince: day.nullable().describe('ältester Fälligkeitstag darunter'),
  notDueCents: cents('offen, aber noch nicht fällig: gestundete Raten, laufende Zahlungsfristen, nicht versandte Abrechnungen;'),
  creditCents: cents('Guthaben des Mieters, als positiver Betrag; mit nichts verrechnet,'),
  rent: z.object({
    ...rentArrears,
    overpaidCents: cents('nach dem Auszug: mehr Miete gezahlt als bis zum Mietende vereinbart und noch nicht zurückgezahlt, gleich in welchem Jahr der Mieter auszog; in creditCents enthalten. null, solange das Mietverhältnis läuft (vorausbezahlte Miete nennt get_rent_account) oder wenn unbekannt ist, ob zu viel gezahlt wurde, etwa weil für einen Teil der Mietzeit keine Kaltmiete (auch nicht 0 €) eingetragen ist,').nullable(),
  }).describe('Mietkonto'),
  claims: z.array(ClaimSchema).describe('offene Ergebnisse von Abrechnungen und sonstige Forderungen; beglichene fehlen'),
}).meta({ id: 'OpenAccount' })

export const listOpenItems = describeAction({
  name: 'list_open_items',
  title: 'Rückstände und offene Posten',
  description: 'Wer heute im Rückstand ist, seit wann und mit wie viel: je Mietverhältnis eines Objekts der Mietrückstand nach Monaten, offene Nachzahlungen aus Abrechnungen und sonstige Forderungen, dazu Guthaben der Mieter und, wo die Kaltmiete für einen Teil der Zeit fehlt, was möglicherweise mehr offen ist (possiblyMoreDueCents). Auch ausgezogene Mieter. Das Ergebnis einer Abrechnung zählt erst, wenn sie abgeschlossen ist. Wer nicht in der Liste steht, hat in diesem Objekt nichts Offenes, soweit Mietfuchs die Mieten kennt (siehe rentPaymentsRecorded und rentElsewhereFrom). Das Ergebnis einer Abrechnung steht beim Objekt dieser Abrechnung, auch wenn das Mietverhältnis inzwischen zu einem anderen gehört (movedAway). Kautionen liefert list_deposits.',
  path: '/properties/{propertyId}/open-items',
  permission: 'read',
  input: inputOf({ propertyId }),
  output: z.object({
    asOf, ...recording,
    dueCents: cents('Summe des heute Fälligen im Objekt; null: nicht bekannt, weil die Mieten hier nicht erfasst sind,').nullable(),
    accounts: z.array(OpenAccountSchema).describe('höchster fälliger Betrag zuerst'),
  }),
})

// ---------- Mietkonto eines Mietverhältnisses ----------
export const MonthStatusSchema = z.enum(['paid', 'partial', 'open', 'notDue', 'notRecorded'])
export const RentMonthSchema = z.object({
  month,
  expectedCents: cents('vereinbarte Miete dieses Monats, Summe der folgenden fünf Bestandteile, brutto; auch bei notRecorded genannt, dort aber nicht offen,'),
  baseRentCents: cents('davon Kaltmiete, brutto,'),
  prepaymentCents: cents('davon Vorauszahlung auf die Betriebskosten, brutto,'),
  heatingPrepaymentCents: cents('davon eigene Vorauszahlung auf die Heizkosten, brutto,'),
  flatRateCents: cents('davon Pauschale für Betriebskosten, über die nicht abgerechnet wird, brutto,'),
  parkingRentCents: cents('davon Stellplatz als eigener Posten, brutto,'),
  expectedVatCents: cents('in expectedCents enthaltene Umsatzsteuer; 0 ohne Umsatzsteuer,'),
  paidCents: cents('davon durch Zahlungen bis zum 31.12. des Jahres gedeckt,'),
  paidLaterCents: cents('davon erst durch Zahlungen nach dem 31.12. des Jahres gedeckt,'),
  status: MonthStatusSchema.describe('im laufenden Jahr der Stand von heute, in einem früheren der am 31.12.: paid bezahlt, partial zum Teil bezahlt, open offen, notDue zählt noch nicht als Rückstand (nicht fällig, Eingang noch nicht zu erwarten oder gestundet), notRecorded nicht erfasst, weder bezahlt noch offen'),
  dueOn: day.nullable().describe('Tag, an dem die Miete fällig ist'),
  arrearsCents: cents('davon heute im Rückstand'),
  deferredCents: cents('durch eine Ratenvereinbarung gestundet, kein Rückstand,'),
  onlyInSettlementCents: cents('offene Vorauszahlung, die nur noch über die Abrechnung läuft, kein Rückstand,'),
  payments: z.array(PaymentPartSchema.omit({ receivedCents: true }).extend({
    coveredCents: cents('Teil der Zahlung, der diesen Monat deckt,'),
    source: z.enum(['payment', 'deposit', 'caretaker', 'settlementCredit']).describe('payment Zahlung, deposit aus der Kaution verrechnet, caretaker verrechnete Vergütung für Hauswarttätigkeiten (keine Zahlung), settlementCredit verrechnetes Guthaben aus einer Abrechnung'),
  })).describe('welche Zahlungen diesen Monat decken, mit ihrem Teil'),
}).meta({ id: 'RentMonth' })
export const PaymentKindSchema = z.enum(['rent', 'settlement', 'tenantClaim'])
export const PaymentSchema = z.object({
  id: id('der Zahlung'),
  date: day.describe('Tag der Zahlung'),
  receivedCents: cents('vom Mieter gezahlt; negativ an ihn ausgezahlt oder zurückgebucht,'),
  kind: PaymentKindSchema.describe('rent Miete, settlement Nachzahlung oder ausgezahltes Guthaben aus einer Abrechnung, tenantClaim Zahlung auf eine sonstige Forderung'),
  designatedMonth: z.string().nullable().describe('Monat (JJJJ-MM), für den der Mieter die Miete bestimmt hat; null ohne Angabe'),
  fromDeposit: z.boolean().describe('true: aus der Kaution verrechnet, kein Geldeingang'),
}).meta({ id: 'Payment' })

// Wann ein Saldo unbekannt ist (#1295), wie `RentLedgerRow.rentUnknown`
const RENT_UNKNOWN = 'null auch, wenn für einen Teil der geführten Zeit keine Kaltmiete (auch nicht 0 €) eingetragen ist und zum 1. Januar oder 31. Dezember dieses Jahres rechnerisch mehr gezahlt war als eingetragen: Dann ist der Saldo unbekannt, weder 0 noch ein Guthaben. Fehlt die Kaltmiete und ist nicht mehr gezahlt, zählt nur das Eingetragene'

export const getRentAccount = describeAction({
  name: 'get_rent_account',
  title: 'Mietkonto eines Mietverhältnisses',
  description: 'Das Mietkonto eines Mietverhältnisses für ein Kalenderjahr: Miete, Zahlungen und Stand je Monat, alle Zahlungen des Jahres, dazu der Rückstand von heute und alle Forderungen aus abgeschlossenen Abrechnungen dieses Objekts und anderem, gleich aus welchem Jahr. Gehörte das Mietverhältnis früher zu einem anderen Objekt, stehen dessen Abrechnungen dort in list_open_items.',
  path: '/properties/{propertyId}/tenancies/{tenancyId}/rent-account/{year}',
  permission: 'read',
  input: inputOf({
    propertyId,
    tenancyId: text(ID, 'Die Kennung des Mietverhältnisses ist ungültig.').describe('Kennung des Mietverhältnisses aus list_tenancies'),
    year: calendarYear.describe('Kalenderjahr als JJJJ, höchstens das nächste'),
  }),
  output: z.object({
    ...tenant, ...recording,
    year: z.int().describe('Kalenderjahr, für das months, payments und die Beträge zum Jahr gelten'),
    running: z.boolean().describe('true: Das Jahr ist noch nicht zu Ende; Monate mit status notDue sind kein Rückstand'),
    asOf,
    recordedFrom: z.string().nullable().describe('erster Monat (JJJJ-MM), den das Mietkonto führt, wenn er nach dem Mietbeginn liegt; frühere sind nicht erfasst'),
    ...rentArrears,
    onlyInSettlementCents: cents('offene Vorauszahlungen, die nur noch über die Abrechnung laufen; kein Rückstand,').nullable(),
    tenantOwesAtYearStartCents: cents(`Saldo am 1. Januar: vereinbarte Miete aller Monate davor minus Mietzahlungen; positiv schuldete der Mieter, negativ hatte er vorausbezahlt. Gestundetes ist mitgezählt. null für ein künftiges Jahr. ${RENT_UNKNOWN},`).nullable(),
    tenantOwesAtYearEndCents: cents(`Saldo am 31. Dezember, ebenso gerechnet. null, solange running true ist: Den Stand von heute nennt arrearsCents. ${RENT_UNKNOWN},`).nullable(),
    rentReceivedCents: cents('im Jahr eingegangene Miete samt verrechneter Vergütung für Hauswarttätigkeiten; null: Mietfuchs führt in diesem Jahr keinen Monat, weil er nicht erfasst ist oder in einem anderen Programm läuft,').nullable(),
    months: z.array(RentMonthSchema).describe('die Monate des Jahres mit vereinbarter Miete oder Zahlung; leer, wenn das Mietverhältnis in diesem Jahr nicht bestand'),
    payments: z.array(PaymentSchema).describe('alle Zahlungen mit Datum in diesem Jahr'),
    claims: z.array(ClaimSchema).describe('alle Ergebnisse abgeschlossener Abrechnungen dieses Objekts und sonstigen Forderungen dieses Mietverhältnisses, auch beglichene, gleich aus welchem Jahr'),
    unassignedPayments: z.array(PaymentPartSchema).describe('Zahlungen zu Abrechnungen oder Forderungen, die keiner zugeordnet sind und in keinem offenen Betrag zählen, gleich aus welchem Jahr'),
  }),
})

// ---------- Ratenvereinbarungen ----------
export const RateStateSchema = z.enum(['paid', 'partial', 'open', 'overdue', 'untracked', 'undetermined', 'superseded'])
const rateFields = {
  dueOn: day.nullable().describe('Tag, an dem die Rate fällig ist; null, wenn der gespeicherte Tag nicht im Kalender steht (die Rate ist dann nie überfällig)'),
  amountCents: cents('Höhe der Rate'),
  settledCents: cents('davon erledigt, durch Zahlung oder anders (vereinbart minus offen); was gezahlt ist, sagt bei einer Ratenvereinbarung deren paidCents,'),
  openCents: cents('davon offen'),
  state: RateStateSchema.describe('paid ganz erledigt, partial zum Teil erledigt und nicht überfällig, open offen und nicht überfällig, overdue überfällig, untracked für Monate, die Mietfuchs nicht mehr führt, undetermined nicht bestimmbar, weil das gespeicherte Datum des Mietrückstands nicht im Kalender steht, superseded abgelöst, weil den Mietrückstand jetzt das Mietkonto führt (bei undetermined und superseded sind settledCents und openCents 0)'),
}
export const RateSchema = z.object(rateFields).meta({ id: 'InstallmentRate' })
export const InstallmentSubjectSchema = z.enum(['settlement', 'arrears', 'claim'])
export const InstallmentPlanSchema = z.object({
  id: id('der Vereinbarung'),
  ...claimant,
  subject: InstallmentSubjectSchema.describe('worüber: settlement Nachzahlung aus einer Abrechnung, arrears Mietrückstand, claim sonstige Forderung'),
  months: z.array(z.object({ month, amountCents: cents('vereinbarter Betrag') })).describe('bei einem Mietrückstand die Monate; sonst leer'),
  agreedOn: day.nullable().describe('Tag der Vereinbarung; null, wenn der gespeicherte Tag nicht im Kalender steht'),
  totalCents: cents('vereinbarter Betrag'),
  settledCents: cents('davon erledigt, durch Zahlung oder anders (vereinbart minus offen und ohne untrackedCents),'),
  paidCents: cents('davon durch Zahlungen seit der Vereinbarung belegt, auch aus der Kaution oder verrechnet. Weniger als settledCents (dann ist needsReview true): Der Rest hat sich anders erledigt, etwa weil er in eine Abrechnung überging oder eine ältere Zahlung nachgetragen wurde,'),
  openCents: cents('davon offen, fällig oder nicht,'),
  dueCents: cents('davon fällig und nicht gezahlt (Raten mit state overdue); nur das zählt als Rückstand,'),
  untrackedCents: cents('davon für Monate, die Mietfuchs nicht mehr führt; weder gezahlt noch offen,'),
  accelerationSince: day.nullable().describe('nur mit Verfallklausel: Tag der ersten überfälligen Rate; Mietfuchs stellt den Rest nicht von selbst fällig'),
  needsReview: z.boolean().describe('true: Es ist weniger offen, als die Raten verlangen und Zahlungen erklären (paidCents unter settledCents), die Vereinbarung ist zu prüfen'),
  rates: z.array(RateSchema),
  label: z.string().optional().describe('Bezeichnung dessen, worüber die Raten vereinbart sind'),
}).meta({ id: 'InstallmentPlan' })

export const listInstallmentPlans = describeAction({
  name: 'list_installment_plans',
  title: 'Ratenvereinbarungen',
  description: 'Alle Ratenvereinbarungen eines Objekts mit jeder Rate: was vereinbart, erledigt, gezahlt, offen und überfällig ist. Auch erledigte. Die Raten der Kaution liefert list_deposits.',
  path: '/properties/{propertyId}/installment-plans',
  permission: 'read',
  input: inputOf({ propertyId }),
  output: z.object({ asOf, plans: z.array(InstallmentPlanSchema) }),
})

// ---------- Kautionen ----------
export const DepositFormSchema = z.enum(['account', 'pledged', 'guarantee', 'other'])
export const DepositStatusSchema = z.enum(['offen', 'erhalten', 'teilweise', 'zurückgezahlt'])
export const DepositEntryKindSchema = z.enum(['received', 'interest', 'applied', 'refunded', 'handedOver'])
export const DepositPurposeSchema = z.enum(['rent', 'settlement', 'damage', 'other'])
export const DepositEntrySchema = z.object({
  id: id('der Buchung'),
  date: day.describe('Tag der Buchung'),
  kind: DepositEntryKindSchema.describe('received Eingang, interest Zinsen, applied mit einer Forderung verrechnet, refunded an den Mieter ausgezahlt, handedOver dem Käufer des Objekts übergeben'),
  amountCents: cents('Betrag, immer positiv: received und interest erhöhen den Bestand, die übrigen mindern ihn;'),
  purpose: DepositPurposeSchema.nullable().describe('nur bei applied, womit verrechnet: rent Mietrückstand, settlement Nachzahlung, damage Schaden, other Sonstiges'),
}).meta({ id: 'DepositEntry' })
const booked = (what: string) => cents(`${what}; null, wenn keine Buchung erfasst ist,`).nullable()
export const DepositSchema = z.object({
  ...tenant,
  end: day.nullable().describe('letzter Tag des Mietverhältnisses; null, solange es läuft'),
  agreedCents: cents('vereinbarte Kaution; null ohne Angabe,').nullable(),
  form: DepositFormSchema.nullable().describe('account Konto des Vermieters, pledged verpfändetes Sparbuch, guarantee Bürgschaft oder Versicherung, other andere; null ohne Angabe. Bei pledged und guarantee fließt kein Geld an den Vermieter'),
  status: DepositStatusSchema.describe('offen noch nichts eingegangen, teilweise zum Teil eingegangen, erhalten ganz eingegangen, zurückgezahlt nichts mehr beim Vermieter, auch wenn sie verrechnet oder übergeben wurde'),
  fromEntries: z.boolean().describe('true: Stand und Beträge folgen aus den Buchungen; false: keine Buchung erfasst, status ist die Angabe des Vermieters'),
  receivedCents: booked('eingegangen'),
  interestCents: booked('Zinsen'),
  appliedCents: booked('mit Forderungen verrechnet'),
  refundedCents: booked('an den Mieter ausgezahlt'),
  handedOverCents: booked('dem Käufer des Objekts übergeben'),
  heldCents: booked('heute beim Vermieter'),
  missingCents: cents('von der vereinbarten Kaution noch nicht eingegangen; 0, wenn nichts mehr aussteht, null, wenn keine Buchung erfasst ist: Dann ist nicht bekannt, ob etwas eingegangen ist, und rates und dueCents gelten nur, falls nichts einging,').nullable(),
  unsettledAfterMoveOut: z.boolean().describe('true: Das Mietverhältnis ist beendet, und laut den Buchungen liegt noch Geld beim Vermieter; die Kaution ist noch nicht abgerechnet'),
  rates: z.array(RateSchema).describe('die drei gesetzlichen Monatsraten (§ 551 Abs. 2 BGB), solange noch etwas fehlt; leer, wenn keine mehr aussteht, das Mietverhältnis beendet ist oder Mietfuchs den Eingang nicht kennt'),
  dueCents: cents('davon fällig und nicht gezahlt (Raten mit state overdue); null, wenn rates leer ist,').nullable(),
  entries: z.array(DepositEntrySchema).describe('Buchungen, älteste zuerst'),
}).meta({ id: 'Deposit' })

export const listDeposits = describeAction({
  name: 'list_deposits',
  title: 'Kautionen',
  description: 'Die Kaution je Mietverhältnis eines Objekts: vereinbart, eingegangen, noch offen, verrechnet, zurückgezahlt, mit allen Buchungen. Auch beendete Mietverhältnisse; solche ohne Angabe zur Kaution fehlen. Die Kaution ist keine Miete und steht in keinem Rückstand.',
  path: '/properties/{propertyId}/deposits',
  permission: 'read',
  input: inputOf({ propertyId }),
  output: z.object({ asOf, deposits: z.array(DepositSchema) }),
})

// ---------- Übereinstimmung mit shared/types.ts, zur Übersetzungszeit ----------
type Fields<S extends z.ZodObject, K extends keyof z.output<S>> = Flat<Pick<z.output<S>, K>>
export type LedgerChecks = [
  Assert<Same<z.output<typeof TenantClaimKindSchema>, TenantClaimKind>>,
  Assert<Same<z.output<typeof MonthStatusSchema>, RentMonthStatus>>,
  Assert<Same<z.output<typeof PaymentKindSchema>, PaymentKind>>,
  Assert<Same<z.output<typeof RateStateSchema>, InstallmentRateState>>,
  Assert<Same<z.output<typeof InstallmentSubjectSchema>, InstallmentSubject>>,
  Assert<Same<z.output<typeof DepositFormSchema>, DepositForm>>,
  Assert<Same<z.output<typeof DepositStatusSchema>, DepositStatus>>,
  Assert<Same<z.output<typeof DepositEntryKindSchema>, DepositEntryKind>>,
  Assert<Same<z.output<typeof DepositPurposeSchema>, DepositPurpose>>,
  Assert<Same<Fields<typeof OpenMonthSchema, 'month'>, Flat<Pick<RentStatementOpenMonth, 'month'>>>>,
  Assert<Same<Fields<typeof PaymentSchema, 'id' | 'date' | 'kind'>, Flat<Pick<Payment, 'id' | 'date' | 'kind'>>>>,
  Assert<Same<Fields<typeof DepositEntrySchema, 'id' | 'date' | 'kind' | 'amountCents'>, Flat<Pick<DepositEntry, 'id' | 'date' | 'kind' | 'amountCents'>>>>,
]
