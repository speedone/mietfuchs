// „Demnächst fällig“ im Cockpit (#190, Entwurf docs/superpowers/specs/2026-11-12-fristen-design.md): Fristen und
// Erinnerungen eines Objekts, nur aus vorhandenen Daten gerechnet. Rein, ohne Uhr und Datenzugriff; die Route
// GET /api/upcoming stellt den Eingang zusammen und reicht `today()` herein.
//
// Was in der Liste steht, und warum (Zeitfenster):
// - **Abrechnungsfrist** (§ 556 Abs. 3 Satz 2 BGB, `settlementDeadline` wie in der Abrechnung) je Zeitraum, der zu Ende
//   ist, in dem jemand abgerechnet wird und dessen Abrechnung nicht (abgeschlossen **und** an jeden Mieter versendet) ist.
//   Kommend: Fristende in den nächsten `UPCOMING_HORIZON_DAYS` Tagen. Abgelaufen: nur, wenn für den Zeitraum etwas
//   erfasst ist (Kosten, ein Abschluss oder Brennstoff, den die Berechnung hineinbucht, #1255) und er vor höchstens
//   drei Jahren endete; ältere Zeiträume ohne Daten stammen meist aus der Zeit vor Mietfuchs und wären Lärm. Ohne
//   Verschiebung nach § 193 BGB (früher ist sicher).
//   Ebenso je getrennt abgerechneter Heizperiode (`unsentHeatingSettlements`, #1233).
// - **Einwendungsfrist** des Mieters (§ 556 Abs. 3 Satz 5 BGB, `objectionDeadline`) je versendeter Abrechnung,
//   auch der getrennten Heizkostenabrechnung (#1234), nur solange sie läuft und wenn sie im Fenster endet; eine
//   Information, keine Aufgabe.
// - **Kaution nach Auszug** (`depositsAfterMoveOut`, #228) ohne Fenster, solange laut den Buchungen Geld beim Vermieter
//   liegt. Eine feste Frist gibt es nicht (§ 551 BGB); `date` ist das Mietende. Bei einem Ende am oder nach dem Übergang
//   eines verkauften oder übertragenen Objekts mit Kennzeichen `acquirer` (`depositMayPassToAcquirer`, #802): abrechnen,
//   wenn der Mieter vor der Eintragung des Erwerbers auszog, sonst übergeben (§ 566a BGB; BGH VIII ZR 219/06, Leitsatz a).
//   Unterdrückt wird er nie, denn den Tag der Eintragung kennt Mietfuchs nicht.
// - **Eichfrist** (§ 34 Abs. 2 MessEV) je Zähler mit Eichjahr: Ende am 31.12. dieses Jahres. Kommend schon
//   `CALIBRATION_LEAD_MONTHS` Monate vorher, denn ein Zählertausch braucht Vorlauf (Messdienst, Termin mit den Mietern),
//   und mit 90 Tagen erschiene jede Frist erst im Oktober. Abgelaufen im ersten Jahr danach oder solange der Zähler
//   nach dem Ende weiter abgelesen wird; einen ausgebauten Zähler erkennt Mietfuchs sonst nicht.
//
// - **Mieterhöhung** (#191, PR 4; Entwurf docs/superpowers/specs/2026-11-20-mieterhoehung-design.md, „Umsetzung PR 4“),
//   je Mietverhältnis über `nextRentEvents` (rentIncrease.ts), nach dem Auszug nur noch die Klagefrist (`rentConsent`):
//   - `rentStep`: Stufe einer Staffelmiete (Art der Miete `staggered`), die im Fenster beginnt; keine Modernisierung und
//     nicht die erste Stufe (die Anfangsmiete). Ohne Art der Miete nichts, wie bei `rentIncrease`. Bei der
//     letzten Stufe der früheste Zugang eines Verlangens nach § 558 BGB, nur wenn eines möglich ist (Vertrag schließt
//     Erhöhungen ausdrücklich nicht aus, Wohnfläche vorhanden, Mietverhältnis läuft bis zum Wirksamwerden).
//   - `rentIncrease`: frühester Zugang eines Verlangens bzw. einer Indexerklärung im Fenster oder schon erreicht. Nicht bei
//     Sperren, die keine Eingabe löst (Ausschluss, keine Wohnfläche, Auszug vor dem Wirksamwerden, Indexmiete nach einer
//     Modernisierungsstufe), und **nicht ohne Art der Miete**: Die Angabe ist freiwillig und neu; wer sie nicht macht,
//     erhöht nicht über Mietfuchs und soll im Cockpit keine Erinnerung an jedes Mietverhältnis bekommen. Eine offene
//     Frage zum Ausschluss sperrt nicht, sie lässt sich nachtragen. Das Wirksamwerden liegt wie in der Rechnung nach jeder
//     schon eingetragenen Stufe, auch einer Modernisierung (`laterStep`). Unterdrückt, solange ein Verlangen offen ist
//     (Entwurf, versandtes nach § 558) oder eine Erhöhung erst nach heute wirkt.
//   - `rentConsent`: versandtes Verlangen nach § 558 ohne Antwort, ohne Fenster: Zustimmungsfrist läuft (bis zum nach
//     § 193 BGB verschobenen Werktag, der auch `date` ist), Klagefrist läuft, oder beide sind verstrichen. Gerechnet aus dem tatsächlichen
//     Zugang (`receivedOn`), nicht aus dem Plan des Schreibens. Schweigen ist keine Zustimmung (S8); nichts erledigt sich
//     von selbst, der Eintrag geht erst mit der eingetragenen Antwort oder der Rücknahme.
//     Abgelehnt oder nur teilweise zugestimmt (#1178): dieselbe Kennung bis zum Ende der Klagefrist, mit dem Stand in
//     `answer`; danach nichts mehr, denn mit der Antwort gibt es nichts mehr einzutragen (§ 558b Abs. 2 BGB: „soweit“).
//     Auch nach dem Auszug, wenn die Erhöhung vorher gewirkt hätte, sonst gar nicht; nicht nach dem Übergang an einen Erwerber.
//
// Das Fenster von 90 Tagen: ein Quartal, lang genug, um eine Abrechnung fertigzustellen und zuzustellen, kurz genug,
// dass die Liste nicht jede laufende Frist eines Jahres zeigt. Die Checkliste nennt die Frist des gewählten Zeitraums
// ohnehin mit ihren Tagen.
import { readDay } from '../../shared/readDay.ts'
import { depositMayPassToAcquirer, endsWithTransfer, passesToAcquirer } from '../../shared/archive.ts'
import { createHash } from 'node:crypto'
import { depositsAfterMoveOut } from '../../shared/deposit.ts'
import { depositRates } from '../../shared/depositRates.ts'
import { rateOpenCents } from '../../shared/installments.ts'
import { consentMissing, consentStage } from '../../shared/rentConsent.ts'
import { lastPaymentDay } from '../../shared/rentDue.ts'
import { dutyBundleKey } from '../../shared/dutyBundle.ts'
import { plantRules, settledSeparately } from '../../shared/heatingPeriod.ts'
import { valueAt } from '../../shared/law/register.ts'
import { dayAfter, dayBefore } from '../../shared/time/day.ts'
import { shiftMonths } from '../../shared/time/month.ts'
import { ustgInvoiceDueMonths } from '../../shared/law/ustg.ts'
import { objectionDeadline, periodContaining, periodLabel, periodOfKey, periodsBetween, settlementDeadline } from '../../shared/period.ts'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import { isDamageClosed, isRequest } from '../../shared/damages.ts'
import { openFixedRateEnd, unreadableFixedRateEnd } from '../../shared/loanLife.ts'
import { splitAt } from '../../shared/loanShares.ts'
import { limitationReminderDay } from '../../shared/claimLimitation.ts'
import type { ArchiveReason, Loan, InstallmentPlanView, RentEvents, BillingPeriod, CostItem, CustomReminder, Damage, DepositEntry, FederalState, HeatingPlant, Meter, PeriodKey, PeriodRules, Reading, RentIncrease, SettlementDispatch, SupplementStand, Tenancy, TenantClaimView, Unit, UnitKind, UpcomingDeadline, UpcomingDeadlines } from '../../shared/types.ts'
import { compareText } from './apportion.ts'
import { nextRentEvents } from './rentIncrease.ts'
import { isNonResidential, kindAt, type KindUnit } from '../../shared/unitKind.ts'
import { dispatchOf, frozenTenantsOf } from './settlementDispatch.ts'
import { getsObjectSettlement, getsPlantSettlement, isHeatingRecorded, isHeatingRecordedInObject, plantServes, type BooksFuel, type RecipientItem, type RecipientStock } from './settlementRecipients.ts'
import { isOpen } from './rentIncreaseSave.ts'
import { openReservations, reservationsIn } from './supplement.ts'

export const UPCOMING_HORIZON_DAYS = 90
export const CALIBRATION_LEAD_MONTHS = 12
// Wie weit eine abgelaufene Abrechnungsfrist zurückreicht (Ende des Zeitraums), und wie lange eine abgelaufene Eichfrist
// ohne Ablesung danach stehen bleibt.
const SETTLEMENT_LOOKBACK_MONTHS = 36
const CALIBRATION_GRACE_MONTHS = 12

export type UpcomingTenancy = Pick<Tenancy, 'id' | 'unitId' | 'tenantName' | 'start' | 'end' | 'costModel' | 'heatingModel' | 'depositCents' | 'depositStatus' | 'depositForm' | 'contractDate' | 'rentDue' | 'rentDueDay' | 'firstRentAtStart' | 'baseRents' | 'rentKind' | 'rentIncreaseExcluded' | 'prepayments' | 'heatingPrepayments' | 'prepaymentOverrides' | 'parking' | 'parkingRents' | 'vat'>
// `noConnection`/`parentUnitId` nur für die Frage, ob eine Anlage die Wohnung versorgt (`servesUnit`, R4).
export type UpcomingUnit = Pick<Unit, 'id' | 'name' | 'areaM2'> & KindUnit & Partial<Pick<Unit, 'noConnection' | 'parentUnitId'>>
export type UpcomingRentIncrease = Pick<RentIncrease, 'id' | 'tenancyId' | 'kind' | 'status' | 'receivedOn' | 'effectiveFrom' | 'toCents' | 'agreedCents'>
export type UpcomingMeter = Pick<Meter, 'id' | 'name' | 'type' | 'calibratedUntil'>

export type UpcomingInput = {
  rules: PeriodRules
  // die Mietverhältnisse des Objekts
  tenancies: readonly UpcomingTenancy[]
  // Zeiträume, für die Kosten erfasst sind
  costPeriods: ReadonlySet<PeriodKey>
  // Die Kostenpositionen des Objekts; gebraucht wird nur, wen im Zeitraum eine Heizposition trifft (`getsObjectSettlement`, #756, #1239)
  costItems: readonly RecipientItem[]
  // Brennstoff, den die Berechnung ohne eigene Position bucht (#1255); nur bei abgelaufenen Fristen gefragt
  booksFuel: BooksFuel
  // Mit dem eingefrorenen Stand (`settlement`), wenn es Angaben je Mieter gibt (#699): Aus ihm kommen die Mieter.
  closed: readonly { period: PeriodKey; sentAt: string | null; dispatches?: SettlementDispatch[]; settlement?: unknown }[]
  meters: readonly UpcomingMeter[]
  readings: readonly Pick<Reading, 'meterId' | 'date'>[]
  deposits: readonly DepositEntry[]
  // Wohnungen des Objekts (Name für den Titel, Fläche), Land für die Feiertage, Verlangen der Mietverhältnisse
  units: readonly UpcomingUnit[]
  state: FederalState | null
  rentIncreases: readonly UpcomingRentIncrease[]
  // Prüfungen der Ausstattung des Objekts (#801, PR 4, `propertyDuties` in duties.ts) und eigene Termine des Objekts
  // samt denen für alle Objekte; ohne Angabe keine.
  duties?: readonly DutyListItem[]
  reminders?: readonly CustomReminder[]
  // Darlehen (#1148), für das Ende der Zinsbindung; es zählen die, an denen `propertyId` an dem Tag beteiligt ist. Ohne Angabe keine.
  loans?: readonly Loan[]
  propertyId?: string
  // Schäden und Meldungen des Objekts (#893, E9); gezählt werden nur offene Meldungen. Ohne Angabe keine.
  damages?: readonly Pick<Damage, 'kind' | 'status' | 'noticedOn'>[]
  // Archiviert (#802, Entwurf 15): Übergang von Nutzen und Lasten. Erinnerungen und Pflichten, die danach fällig sind,
  // entfallen (`endsWithTransfer`); Fristen der Abrechnung, Einwendung, Kaution und Mieterhöhung richten sich nach den Daten.
  archivedOn?: string | null
  // Grund des Archivierens: Bei verkauft oder übertragen trägt die Kaution nach einem Mietende am oder nach dem Übergang
  // das Kennzeichen `acquirer` (`depositMayPassToAcquirer`, § 566a BGB). Nur hier gelesen, nie in einer Rechnung.
  archiveReason?: ArchiveReason | null
  // #316 (S1-7.1): Rechnungen im Archiv (Mietverhältnis und Zeitraum, Art B, H oder K; `plantId` bei H und ihren
  // Berichtigungen, sonst fehlt es oder ist `null`); ohne Angabe keine.
  issuedInvoices?: readonly { tenancyId: string; period: PeriodKey; plantId?: string | null }[]
  // Heizanlagen des Objekts (R4: Frist der Rechnung H je getrennt abgerechneter Heizperiode); ohne Angabe keine.
  heatingPlants?: readonly UpcomingPlant[]
  // Abgeschlossene getrennte Heizkostenabrechnungen (#1233), auch anderer Objekte; ohne Angabe keine.
  closedHeating?: readonly (UpcomingInput['closed'][number] & { plantId: string })[]
  // Forderungen gegen die Mieter des Objekts (#1071, `tenantClaimsView`) mit ihrer Verjährung; ohne Angabe keine.
  claims?: readonly TenantClaimView[]
  // Nachberechnungen zu Abrechnungen des Objekts (#1021), die älteste zuerst; ohne Angabe keine.
  supplements?: readonly { period: PeriodKey; sentAt: string | null; stand: SupplementStand }[]
  // Offene Einwendungen gegen Abrechnungen des Objekts (#1016), fertig gerechnet; ohne Angabe keine.
  openObjections?: readonly Omit<Extract<UpcomingDeadline, { kind: 'openObjection' }>, 'kind'>[]
  // Ratenvereinbarungen der Mietverhältnisse des Objekts mit ihrem Stand heute (#1036, `planViews`); ohne Angabe keine.
  installments?: readonly InstallmentPlanView[]
}
export type UpcomingPlant = Pick<HeatingPlant, 'id' | 'name' | 'periodStartMonth' | 'periodChanges' | 'separateSpans' | 'units'> & Partial<Pick<HeatingPlant, 'method'>>

// Ab so vielen Tagen vor dem Ende der Frist für die Rechnung steht der Eintrag als Warnung da (Praxis: ein Monat Vorlauf).
export const INVOICE_WARNING_DAYS = 30

// Hat das Mietverhältnis im Zeitraum eine Stufe der Steuerstaffel außer „steuerfrei“ (wie `hasVatTenancyIn` in
// shared/vat.ts)? Die Rückfälle der Auflösung (Status, Art der Einheit) kennt die Frist nicht; ein solcher Mieter steht
// dann vorsichtshalber mit Frist da, bis die Abrechnung zeigt, dass keine Rechnung nötig ist.
function vatInPeriod(t: UpcomingTenancy, from: string, to: string): boolean {
  const steps = [...(t.vat ?? [])].sort((a, b) => compareText(a.from, b.from))
  return steps.some((st, i) => {
    if (st.treatment === 'exempt') return false
    const start = `${st.from}-01`
    const next = steps[i + 1]
    const end = next === undefined ? null : `${next.from}-00`
    const spanFrom = compareText(start, t.start) > 0 ? start : t.start
    const spanTo = t.end !== null && (end === null || compareText(t.end, end) < 0) ? t.end : end
    return compareText(spanFrom, to) <= 0 && (spanTo === null || compareText(spanTo, from) >= 0)
  })
}

// Was mit dem Übergang endet: Prüfungen, eigene Termine, Eichfrist, Stufen und Zugang einer Mieterhöhung
const ENDS_WITH_TRANSFER: ReadonlySet<UpcomingDeadline['kind']> = new Set(['duty', 'dutiesMissingDate', 'requestsOpen', 'custom', 'calibration', 'rentStep', 'rentIncrease'])


const addDays = (date: string, days: number): string => {
  let d = date
  for (let i = 0; i < days; i++) d = dayAfter(d)
  return d
}

// `horizonDays`: Länge des Fensters, im Cockpit 90 Tage, für die Kalenderdatei länger (Entwurf 9.1: eine Funktion).
export function upcomingDeadlines(input: UpcomingInput, today: string, horizonDays: number = UPCOMING_HORIZON_DAYS): UpcomingDeadlines {
  const until = addDays(today, horizonDays)
  // Die Kalenderdatei (längeres Fenster als das Cockpit) nimmt auch, was das Cockpit erst später oder nur überfällig
  // nennt (Durchsicht M2, S1): die Frist des laufenden Zeitraums, die Eichfrist im ganzen Fenster, die Gemeinschaft.
  const calendar = horizonDays > UPCOMING_HORIZON_DAYS
  const items: UpcomingDeadline[] = []

  // Abrechnungsfrist
  const first = input.tenancies.map((t) => t.start).reduce<string | null>((a, b) => (a === null || compareText(b, a) < 0 ? b : a), null)
  const lookback = shiftMonths(today, -SETTLEMENT_LOOKBACK_MONTHS)
  const stock: RecipientStock = { rules: input.rules, units: input.units, plants: input.heatingPlants ?? [], costItems: input.costItems }
  if (first !== null && compareText(first, today) < 0) {
    for (const p of periodsBetween(input.rules, first, today)) {
      // Der laufende Zeitraum nur im Kalender (Entwurf 9.3); im Cockpit läge seine Frist ohnehin hinter dem Fenster.
      if (compareText(p.to, today) >= 0 && !calendar) continue
      // Archiviert: Ein Zeitraum, der erst nach dem Übergang beginnt, ist nicht mehr Sache dieses Vermieters
      if (endsWithTransfer(p.from, input.archivedOn)) continue
      const deadline = settlementDeadline(p)
      if (compareText(deadline, until) > 0) continue
      // E19 (#316): Rechnet der Zeitraum nur Einheiten ab, die als Gewerbe, Stellplatz oder Lager gewählt sind, gilt § 556
      // Abs. 3 BGB nicht; der Eintrag nennt dann die angemessene Frist der Rechtsprechung (upcomingView.ts).
      const closed = input.closed.find((c) => c.period === p.key)
      // #699: Die Frist läuft je Mieter („dem Mieter“, § 556 Abs. 3 Satz 2 BGB); erledigt ist sie erst, wenn jeder ein Datum hat.
      const sent = closed === undefined ? null : dispatchOf(closed)
      if (sent?.complete) continue
      // Fehlt sie nur einzelnen, zählen allein sie; ein gelöschtes Mietverhältnis gilt als Wohnraum.
      const missing = recipientsOf(input, closed, sent, () => input.tenancies.filter((t) => getsObjectSettlement(t, p, stock)))
      if (missing.length === 0) continue
      const nonResidential = missing.every((t) => t !== undefined && allNonResidential(input.units, [t], p.to))
      const recorded = () => closed !== undefined || input.costPeriods.has(p.key) || isHeatingRecordedInObject(p, stock, input.booksFuel)
      if (compareText(deadline, today) < 0 && !(compareText(p.to, lookback) >= 0 && recorded())) continue
      items.push({ kind: 'settlement', id: `settlement:${p.key}`, date: deadline, period: p.key, label: periodLabel(p), closed: closed !== undefined, ...(nonResidential ? { nonResidential: true } : {}), ...(sent?.partly ? { missing: sent.missing.map((t) => t.tenantName) } : {}) })
    }
  }

  // Ebenso je getrennt abgerechneter Heizperiode, die vom Zeitraum des Objekts abweichen kann (#1233)
  items.push(...unsentHeatingSettlements(input, today, { until, running: calendar }).map((h) => h.item))

  // Frist der Rechnung an einen Mieter mit Umsatzsteuer (#316, S1-7.1): sechs Monate nach Ausführung der Leistung
  // (§ 14 Abs. 2 Satz 2 UStG), bei der Abrechnung über einen Zeitraum nach dessen Ende; versäumt ist eine
  // Ordnungswidrigkeit (§ 26a Abs. 2 Nr. 1 UStG). Solange keine Rechnung im Archiv steht; versäumte bleiben stehen.
  // Ebenso je Anlage die Rechnung H über jede getrennt abgerechnete Heizperiode (Weg d, Durchsicht Recht S1-7, R4), für
  // die Mieter der versorgten Wohnungen mit Umsatzsteuer in der Heizperiode, solange keine H (oder ihre K) im Archiv steht.
  if (first !== null) {
    const issued = new Set((input.issuedInvoices ?? []).map((i) => `${i.plantId ?? ''}|${i.period}|${i.tenancyId}`))
    const scopes: { plant: UpcomingPlant | null; periods: BillingPeriod[] }[] = [
      { plant: null, periods: periodsBetween(input.rules, first, today) },
      ...(input.heatingPlants ?? []).map((plant) => ({
        plant, periods: periodsBetween(plantRules(plant, input.rules), first, today).filter((h) => settledSeparately(plant, input.rules, h)),
      })),
    ]
    for (const { plant, periods } of scopes) {
      for (const p of periods) {
        if (compareText(p.to, today) >= 0 || compareText(p.to, lookback) < 0) continue
        const due = dayBefore(shiftMonths(dayAfter(p.to), valueAt(ustgInvoiceDueMonths, p.to)))
        if (compareText(due, until) > 0) continue
        for (const t of input.tenancies) {
          if (issued.has(`${plant?.id ?? ''}|${p.key}|${t.id}`) || !vatInPeriod(t, p.from, p.to)) continue
          if (plant !== null) {
            const unit = input.units.find((u) => u.id === t.unitId)
            if (unit === undefined || !plantServes(plant, unit)) continue
          }
          const warning = compareText(addDays(today, INVOICE_WARNING_DAYS), due) >= 0
          const id = plant === null ? `vat.invoice-due:${p.key}:${t.id}` : `vat.invoice-due:heating:${plant.id}:${p.key}:${t.id}`
          items.push({ kind: 'invoiceDue', id, date: due, period: p.key, label: periodLabel(p), tenancyId: t.id, tenantName: t.tenantName, warning, ...(plant === null ? {} : { plantId: plant.id, plantName: plant.name }) })
        }
      }
    }
  }

  // Einwendungsfrist, je Versanddatum (#699): Sie läuft für jeden Mieter ab seinem Zugang. Ebenso für jede getrennte
  // Heizkostenabrechnung (#1234); `closedHeating` enthält auch die anderer Objekte.
  const plants = input.heatingPlants ?? []
  const settled = [
    ...input.closed.map((c) => ({ c, rules: input.rules, id: `objection:${c.period}`, plant: null })),
    ...(input.closedHeating ?? []).flatMap((c) => plants.filter((x) => x.id === c.plantId)
      .map((plant) => ({ c, rules: plantRules(plant, input.rules), id: `objection:heating:${plant.id}:${c.period}`, plant }))),
  ]
  for (const { c, rules, id, plant } of settled) {
    const p = periodOfKey(rules, c.period)
    if (!p) continue
    const { groups, partly } = dispatchOf(c)
    for (const g of groups) {
      // Ein Versanddatum, das sich nicht lesen lässt, hat keine Frist und steht deshalb nicht in der Liste; die Karte
      // „Einwendungen“ der Abrechnung sagt es (#1374).
      if (compareText(g.sentAt, today) > 0 || readDay(g.sentAt) === null) continue
      const end = objectionDeadline(g.sentAt)
      if (compareText(end, today) < 0 || compareText(end, until) > 0) continue
      // Ging sie an alle am selben Tag hinaus, bleibt der Eintrag, wie er war; sonst nennt jeder seine Mieter.
      const apart = groups.length > 1 || partly
      // Es zählen die Mieter des eingefrorenen Stands; ein seither gelöschtes Mietverhältnis gilt wie in `recipientsOf` als
      // Wohnraum. Nennt der Stand keine, zählt, wer im Zeitraum wohnte.
      const named = apart ? g.tenants : frozenTenantsOf(c)
      const recipients = named.length > 0 ? named.map((m) => input.tenancies.find((t) => t.id === m.tenancyId))
        : input.tenancies.filter((t) => compareText(t.start, p.to) <= 0 && (t.end === null || compareText(t.end, p.from) >= 0))
      const nonResidential = recipients.length > 0 && recipients.every((t) => t !== undefined && allNonResidential(input.units, [t], p.to))
      items.push({
        kind: 'objection', id: g.sentAt === c.sentAt || !apart ? id : `${id}:${g.sentAt}`, date: end, sentAt: g.sentAt,
        ...(plant ? { period: periodContaining(input.rules, p.to).key, label: heatingLabel(plants, plant, p), heating: `${plant.id}|${c.period}` } : { period: c.period, label: periodLabel(p) }),
        ...(nonResidential ? { nonResidential: true } : {}), ...(apart ? { tenants: g.tenants.map((t) => t.tenantName) } : {}),
      })
    }
  }

  // Abrechnung unter Vorbehalt (#1021): was noch offen ist, bis zur Abrechnungsfrist und danach wie eine versäumte
  // Abrechnung; eine angelegte, aber nicht versandte Nachberechnung ohne Fenster, denn sie ist fertig. Nur wo § 556 Abs. 3 BGB
  // gilt, also nicht, wenn alle Beteiligten Gewerbe, Stellplatz oder Lager sind.
  for (const c of input.closed) {
    const reservations = c.settlement === undefined ? [] : reservationsIn(c.settlement)
    const p = reservations.length === 0 ? null : periodOfKey(input.rules, c.period)
    if (!p) continue
    const recipients = frozenTenantsOf(c).map((m) => input.tenancies.find((t) => t.id === m.tenancyId))
    if (recipients.length > 0 && recipients.every((t) => t !== undefined && allNonResidential(input.units, [t], p.to))) continue
    const own = (input.supplements ?? []).filter((s) => s.period === c.period)
    const open = openReservations(reservations, own.map((s) => s.stand))
    const deadline = settlementDeadline(p)
    const base = { period: c.period, label: periodLabel(p) }
    if (open.length > 0 && compareText(deadline, until) <= 0 && compareText(p.to, lookback) >= 0) items.push({ kind: 'reservation', id: `reservation:${c.period}`, date: deadline, ...base, categories: open })
    for (const [i, s] of own.entries()) {
      if (s.sentAt === null) {
        items.push({ kind: 'reservation', id: `reservation:${c.period}:${i + 1}`, date: s.stand.limit, ...base, categories: s.stand.categories, unsent: true })
        continue
      }
      if (readDay(s.sentAt) === null) continue
      const end = objectionDeadline(s.sentAt)
      if (compareText(s.sentAt, today) <= 0 && compareText(end, today) >= 0 && compareText(end, until) <= 0) items.push({ kind: 'objection', id: `objection:${c.period}:supplement-${i + 1}`, date: end, sentAt: s.sentAt, ...base, supplement: true })
    }
  }

  // Kaution nach Auszug
  for (const d of depositsAfterMoveOut(input.tenancies, input.deposits, today)) {
    const acquirer = depositMayPassToAcquirer(d.end, { archivedOn: input.archivedOn ?? null, archiveReason: input.archiveReason ?? null })
    items.push({ kind: 'deposit', id: `deposit:${d.tenancyId}`, date: d.end, tenancyId: d.tenancyId, tenantName: d.tenantName, balanceCents: d.balanceCents, ...(acquirer ? { acquirer: true as const } : {}) })
  }

  // Eichfrist
  const lead = shiftMonths(today, CALIBRATION_LEAD_MONTHS)
  const calibrationUntil = calendar && compareText(until, lead) > 0 ? until : lead
  const graceFrom = shiftMonths(today, -CALIBRATION_GRACE_MONTHS)
  for (const m of input.meters) {
    if (m.calibratedUntil === null || m.calibratedUntil === undefined) continue
    const end = `${m.calibratedUntil}-12-31`
    if (compareText(end, calibrationUntil) > 0) continue
    if (compareText(end, today) < 0) {
      const readAfter = input.readings.some((r) => r.meterId === m.id && compareText(r.date, end) > 0)
      if (!readAfter && compareText(end, graceFrom) < 0) continue
    }
    items.push({ kind: 'calibration', id: `calibration:${m.id}`, date: end, meterId: m.id, meterName: m.name })
  }

  // Ende der Zinsbindung (#1148): zwölf Monate vorher wie die Eichfrist, denn ein Anschluss braucht Vorlauf. Verstrichen
  // steht nichts mehr da: Versäumt ist damit nichts.
  for (const loan of input.loans ?? []) {
    const propertiesOn = (day: string): string[] => [...new Set((splitAt(loan.splits, day)?.parts ?? []).map((p) => p.propertyId))]
    const stored = calendar ? null : unreadableFixedRateEnd(loan, today)
    if (stored !== null && input.propertyId !== undefined && propertiesOn(today).includes(input.propertyId)) {
      items.push({ kind: 'unreadableDay', about: 'loan', id: `unreadableDay:loan:${loan.id}`, date: today, stored, loanId: loan.id, label: loan.label, propertyIds: propertiesOn(today) })
    }
    const end = openFixedRateEnd(loan)
    if (end === null || compareText(end, today) < 0 || compareText(end, calibrationUntil) > 0) continue
    const propertyIds = propertiesOn(end)
    if (input.propertyId === undefined || !propertyIds.includes(input.propertyId)) continue
    items.push({ kind: 'loanFixedRate', id: `loanFixedRate:${loan.id}`, date: end, loanId: loan.id, label: loan.label, propertyIds })
  }

  rentItems(input, today, until, items)
  dutyItems(input.duties ?? [], today, until, calendar, items)
  reminderItems(input, today, until, calendar, items)
  claimLimitationItems(input.claims ?? [], today, until, items)
  installmentItems(input.installments ?? [], today, until, calendar, items)
  if (!calendar) unreadableClaimItems(input.claims ?? [], today, items)
  depositRateItems(input, today, until, items)
  if (!calendar) requestItems(input, today, items)

  // Offene Einwendungen (#1016) sind kein Termin: nur im Cockpit, solange sie offen sind.
  if (!calendar) for (const o of input.openObjections ?? []) items.push({ kind: 'openObjection', ...o })

  items.sort((a, b) => compareText(a.date, b.date) || compareText(a.kind, b.kind) || compareText(a.id, b.id))
  const kept = input.archivedOn ? items.filter((i) => !(ENDS_WITH_TRANSFER.has(i.kind) && endsWithTransfer(i.date, input.archivedOn))) : items
  return { today, until, items: kept }
}

const monthOf = (day: string): string => day.slice(0, 7)
// Je Mietverhältnis die Art an seinem letzten Tag im Zeitraum (Durchsicht M2): Ein Mieter der Wohnung behält die Frist.
export function allNonResidential(units: readonly UpcomingUnit[], tenancies: readonly Pick<Tenancy, 'unitId' | 'end'>[], to: string): boolean {
  return tenancies.every((t) => isNonResidential(kindOfUnit(units, t.unitId, t.end !== null && compareText(t.end, to) < 0 ? t.end : to)))
}
// Die Art einer Einheit am Tag, ein Zimmer nach seiner Wohnung (shared/unitKind.ts); ohne Einheit nicht gewählt.
function kindOfUnit(units: readonly UpcomingUnit[], unitId: string, day: string): UnitKind | null {
  const u = units.find((x) => x.id === unitId)
  if (!u) return null
  return kindAt(u, day, u.parentUnitId ? units.find((x) => x.id === u.parentUnitId) : undefined)
}

// Mieterhöhung (siehe Kopf).
function rentItems(input: UpcomingInput, today: string, until: string, items: UpcomingDeadline[]): void {
  for (const t of input.tenancies) {
    const unit = input.units.find((u) => u.id === t.unitId)
    if (!unit) continue
    const increases = input.rentIncreases.filter((x) => x.tenancyId === t.id)
    const events = nextRentEvents({ today, tenancy: t, state: input.state, increases })
    consentItems(input, t, increases, events.open, unit.name, today, items)
    if (t.end !== null && compareText(t.end, today) < 0) continue
    const who = { tenancyId: t.id, unitName: unit.name, tenantName: t.tenantName }
    // Möglich ist eine Erhöhung nur mit Wohnfläche und solange das Mietverhältnis bis zum Wirksamwerden läuft.
    // E26 (#316): Für Gewerbe, Stellplatz und Lager gibt es kein Verlangen nach § 558 BGB, ohne gewählte Art wie bisher.
    const runsUntil = (month: string): boolean => unit.areaM2 > 0 && !isNonResidential(kindOfUnit(input.units, unit.id, `${month}-01`)) && (t.end === null || compareText(t.end, `${month}-01`) >= 0)

    const step = events.nextStep
    // Nur eine Stufe der Staffel (keine Modernisierung, die liefert `nextRentEvents` nicht), und nicht ihr Beginn:
    // Die erste Stufe ist die Anfangsmiete, keine Erhöhung (Durchsicht S2).
    if (step && step.previousCents !== null && t.rentKind === 'staggered') {
      const date = `${step.from}-01`
      const after = events.earliest
      const comparisonFrom = step.last && t.rentIncreaseExcluded === false && after?.kind === 'comparison' && runsUntil(after.effectiveFrom) ? after.receivedOn : null
      if (compareText(date, until) <= 0 && (t.end === null || compareText(t.end, date) >= 0)) {
        items.push({ kind: 'rentStep', id: `rentStep:${t.id}:${step.from}`, date, ...who, fromCents: step.previousCents, cents: step.cents, last: step.last, comparisonFrom })
      }
    }

    const e = events.earliest
    const pending = increases.some((x) => isOpen(x) || (x.status !== 'draft' && x.status !== 'refused' && x.status !== 'withdrawn' && compareText(x.effectiveFrom, monthOf(today)) > 0))
    const afterModernization = e?.kind === 'index' && [...t.baseRents].sort((a, b) => compareText(a.from, b.from)).at(-1)?.reason === 'modernization'
    if (e && !pending && !afterModernization && compareText(e.receivedOn, until) <= 0 && runsUntil(e.effectiveFrom)) {
      items.push({ kind: 'rentIncrease', id: `rentIncrease:${t.id}`, date: e.receivedOn, ...who, increaseKind: e.kind, effectiveFrom: e.effectiveFrom, exclusionOpen: t.rentIncreaseExcluded == null, staggered: t.rentKind === 'staggered' })
    }
  }
}

// Fristen der Verlangen, denen die Zustimmung fehlt (siehe Kopf). Nach dem Auszug nur mit eingetragener Antwort (#1178): Die
// Mehrmiete vom Wirksamwerden bis zum Auszug steht dann noch aus.
function consentItems(input: UpcomingInput, t: UpcomingTenancy, increases: readonly UpcomingRentIncrease[], open: RentEvents['open'], unitName: string, today: string, items: UpcomingDeadline[]): void {
  const ended = t.end !== null && compareText(t.end, today) < 0
  const who = { tenancyId: t.id, unitName, tenantName: t.tenantName }
  for (const o of open) {
    const x = increases.find((i) => i.id === o.id)
    if (!x?.receivedOn) continue
    const stage = consentStage(o, today)
    const missing = consentMissing(x)
    const answer = missing === 'refused' || missing === 'partial' ? { status: missing, agreedCents: x.agreedCents, toCents: x.toCents, suitFrom: o.suitFrom } : null
    // Zieht der Mieter vor der neuen Miete aus, gibt es nichts zu verlangen; nach dem Übergang an einen Erwerber
    // (`passesToAcquirer`) erinnert Mietfuchs den bisherigen Vermieter nicht mehr.
    const moot = (t.end !== null && compareText(t.end, `${x.effectiveFrom}-01`) < 0) || (passesToAcquirer(input.archiveReason) && endsWithTransfer(today, input.archivedOn))
    if (answer ? stage === 'lapsed' || moot : ended) continue
    items.push({
      kind: 'rentConsent', id: `rentConsent:${o.id}`, date: stage === 'running' && !answer ? o.consentEndOnWorkday : o.suitEnd, ...who, increaseId: o.id, stage,
      receivedOn: x.receivedOn, consentEnd: o.consentEnd, consentEndOnWorkday: o.consentEndOnWorkday, suitEnd: o.suitEnd,
      ...(answer ? { answer } : {}),
    })
  }
}

// Kennung eines Eintrags in der Kalenderdatei (#801, Entwurf E13): Objekt, Art, Bezug und Tag. Mit dem Tag, damit ein
// weitergerückter Termin ein neues Ereignis ist und das erledigte im Kalender stehen bleibt; ohne ihn überschriebe
// der Kalender das alte. Die Kennung `id` des Eintrags ist schon `art:bezug`. Mit dem Objekt (Entwurf 9.3, Durchsicht
// Muss 14), denn `settlement:<Zeitraum>` und `objection:<Zeitraum>` tragen keines und kämen in jedem Objekt gleich vor;
// ein eigener Termin für alle Objekte steht einmal da (`all:`). Eine Prüfung steht für ihre Gruppe gleicher Prüfungen
// (`dutyBundleKey`, wie die Zeile in „Demnächst fällig“; Praxisrunde A): Statt des Geräts trägt die UID einen Hash der
// Gruppe, so ist sie für jedes Gerät der Gruppe dieselbe und bleibt, wenn ein Gerät hinzukommt oder wegfällt.
export function calendarUid(item: UpcomingDeadline, propertyId: string): string {
  // Ein Darlehen gehört keinem Objekt (#1148): dieselbe Kennung, gleich aus welcher Liste, und ob für alle Objekte oder eines
  const scope = item.kind === 'loanFixedRate' ? 'loan' : item.kind === 'custom' && item.allProperties ? 'all' : propertyId
  const ref = item.kind === 'duty' ? `duty:${createHash('sha256').update(dutyBundleKey(item)).digest('hex').slice(0, 16)}` : item.id
  return `${scope}:${ref}:${item.date}@mietfuchs`
}

// Bei Pflichten der Gemeinschaft (vermietete Eigentumswohnung) erinnert Mietfuchs erst, wenn so lange nach dem Termin
// kein Nachweis vorliegt (Entwurf 5.4); eine Vorgabe der Praxis, kein Rechtswert. Vorher steht nichts da, auch nicht im
// Fenster der 90 Tage (Durchsicht S5): Beauftragt wird sie von der Gemeinschaft, nicht vom Vermieter.
export const COMMUNITY_PROOF_MONTHS = 3

// Prüfungen (#801, PR 4, Entwurf 9.1): nur, was zutrifft (nie „Trifft das zu?“), einen Termin hat und nicht beim Mieter
// liegt; keine bloße Information (Feuerstättenschau, Landesrecht der Rauchwarnmelder). Die Eichfrist eines Zählers steht
// schon als `calibration` da (Entwurf E14) und kommt hier nicht noch einmal. Überfälliges ohne Fenster nach hinten:
// Eine Pflicht erledigt sich nicht von selbst.
// Im Kalender steht die Pflicht der Gemeinschaft schon vorher an ihrem Tag (Termin + 3 Monate), sofern er im Fenster liegt
// (Durchsicht S1): Ein Kalender zeigt Künftiges, das Cockpit nur, was jetzt zu tun ist.
function dutyItems(duties: readonly DutyListItem[], today: string, until: string, calendar: boolean, items: UpcomingDeadline[]): void {
  let missing = 0
  for (const d of duties) {
    if (d.equipmentId === null || d.applies !== 'yes' || d.nextDue === null || d.rank === 'info' || d.responsible === 'tenant') continue
    const byCommunity = d.responsible === 'community'
    const date = byCommunity ? shiftMonths(d.nextDue, COMMUNITY_PROOF_MONTHS) : d.nextDue
    // Kein Datum der letzten Prüfung und der Tag des Eintrags vorbei (bei der Gemeinschaft Termin + 3 Monate, damit
    // Kalender und Cockpit denselben Tag vergleichen): keine Mahnung je Gerät, die Liste fragt nach dem Datum.
    // Gesetzliche Pflichten (nicht die der Gemeinschaft) zählt eine Sammelzeile (Durchsicht S1), Empfehlungen nicht.
    if (d.lastDoneMissing && compareText(date, today) < 0) {
      if (d.rank === 'due' && !byCommunity) missing++
      continue
    }
    if (byCommunity && !calendar ? compareText(date, today) >= 0 : compareText(date, until) > 0) continue
    items.push({
      kind: 'duty', id: `duty:${d.id}`, date, dutyId: d.id, equipmentId: d.equipmentId, equipmentLabel: d.equipmentLabel, unitName: d.unitName,
      title: d.title, rank: d.rank, latest: d.latestDue, byCommunity, norm: d.norm,
    })
  }
  // Die Sammelzeile hat keinen Termin (`date` ist heute) und ist deshalb kein Ereignis der Kalenderdatei.
  if (missing > 0 && !calendar) items.push({ kind: 'dutiesMissingDate', id: 'dutiesMissingDate', date: today, count: missing })
}

// Offene Meldungen (#893, E9): eine Sammelzeile mit Zahl und ältestem Tag. Das Gesetz nennt keine Frist zur Beseitigung
// (§ 535 Abs. 1 Satz 2 BGB), aber Verzug kostet (§ 536a BGB); deshalb erinnert das Cockpit, ohne einen Termin zu
// behaupten. Nie in der Kalenderdatei (die Route ruft sie dort nicht).
function requestItems(input: UpcomingInput, today: string, items: UpcomingDeadline[]): void {
  const open = (input.damages ?? []).filter((d) => isRequest(d) && !isDamageClosed(d.status))
  if (open.length === 0) return
  const oldest = open.map((d) => d.noticedOn).reduce((a, b) => (compareText(b, a) < 0 ? b : a))
  items.push({ kind: 'requestsOpen', id: 'requestsOpen', date: today, count: open.length, oldest })
}

// Verjährung von Forderungen gegen den Mieter (#1071): je offener Forderung, die § 548 Abs. 1 BGB betreffen kann, das Ende
// der sechs Monate ab Rückgabe (shared/claimLimitation.ts), im Fenster oder seit höchstens `CLAIM_LIMITATION_LOOKBACK_DAYS`
// abgelaufen. Danach bleibt der Satz an der Forderung; eine Zeile im Cockpit wäre Lärm, ändern lässt sich nichts mehr.
// Nicht unterdrückt nach dem Übergang eines archivierten Objekts: Die Forderung bleibt die des Veräußerers.
export const CLAIM_LIMITATION_LOOKBACK_DAYS = 90
function claimLimitationItems(claims: readonly TenantClaimView[], today: string, until: string, items: UpcomingDeadline[]): void {
  let from = today
  for (let i = 0; i < CLAIM_LIMITATION_LOOKBACK_DAYS; i++) from = dayBefore(from)
  for (const c of claims) {
    const l = c.limitation
    if (!l || l.rule === 'regular' || l.returnBasis === null || c.openCents <= 0 || c.superseded) continue
    const date = limitationReminderDay(l)
    if (date === null || compareText(date, until) > 0 || compareText(date, from) < 0) continue
    items.push({
      kind: 'claimLimitation', id: `claimLimitation:${c.tenancyId}|${c.designation}`, date, tenancyId: c.tenancyId, unitName: c.unitName,
      tenantName: c.tenantName, label: c.label, designation: c.designation, openCents: c.openCents, rule: l.rule, returnBasis: l.returnBasis,
    })
  }
}

// Offene Forderungen, deren gespeicherter Tag keiner ist (#1395): Verjährung und Alter lassen sich nicht nennen.
function unreadableClaimItems(claims: readonly TenantClaimView[], today: string, items: UpcomingDeadline[]): void {
  for (const c of claims) {
    // Was noch nicht zählt (`uncounted`), trägt hier trotzdem seinen Rest: Der Hinweis nennt den Betrag, um den es geht
    const openCents = c.uncounted ? c.amountCents - c.paidCents : c.openCents
    if (!c.dateUnreadable || openCents <= 0 || c.superseded) continue
    items.push({ kind: 'unreadableDay', about: 'claim', id: `unreadableDay:claim:${c.tenancyId}|${c.designation}`, date: today, stored: c.date, tenancyId: c.tenancyId, unitName: c.unitName, tenantName: c.tenantName, label: c.label, openCents, ...(c.uncounted ? { uncounted: true as const } : {}) })
  }
}

// Raten einer Ratenvereinbarung (#1036, Entwurf docs/superpowers/specs/2026-12-18-ratenzahlung-design.md, Schritt 2): je
// Rate, die nicht ganz bezahlt ist, überfällig ohne Fenster nach hinten (eine Schuld erledigt sich nicht von selbst) oder
// fällig bis `until`. Offen ist der Rest dieser Rate laut Stand (`planStatus`, das Gezahlte der Reihe nach auf die Raten).
// Nicht unterdrückt nach dem Übergang eines archivierten Objekts: Die Forderung bleibt die des Veräußerers.
// Eine Rate ohne lesbaren Tag (#1395) hat keinen Termin: nur im Cockpit, mit dem gespeicherten Wert.
function installmentItems(plans: readonly InstallmentPlanView[], today: string, until: string, calendar: boolean, items: UpcomingDeadline[]): void {
  for (const p of plans) {
    // Auf den Rückstand selbst weist schon `unreadableClaimItems` hin; einen abgelösten führt das Mietkonto (#1400)
    if (p.undetermined || p.superseded) continue
    p.rates.forEach((r, k) => {
      const openCents = rateOpenCents(r)
      if (r.dueOnUnreadable) {
        if (openCents > 0 && !calendar) items.push({
          kind: 'unreadableDay', about: 'installment', id: `unreadableDay:installment:${p.id}:${k}`, date: today, stored: r.dueOn, tenancyId: p.tenancyId, unitName: p.unitName,
          tenantName: p.tenantName, planId: p.id, label: p.label, rate: k, count: p.rates.length, openCents,
        })
        return
      }
      if (openCents <= 0 || compareText(r.dueOn, until) > 0) return
      items.push({
        kind: 'installment', id: `installment:${p.id}:${k}`, date: r.dueOn, tenancyId: p.tenancyId, unitName: p.unitName, tenantName: p.tenantName,
        planId: p.id, label: p.label, rate: k, count: p.rates.length, openCents,
        ...(lastPaymentDay(r.dueOn) !== r.dueOn ? { lastDay: lastPaymentDay(r.dueOn) } : {}),
        // Durchsicht S1, S3: Verfallklausel ausgelöst bzw. Vereinbarung zu prüfen, wie im Fenster „Ratenvereinbarung“.
        ...(p.lapsedOn !== undefined ? { lapsedOn: p.lapsedOn } : {}), ...(p.capped ? { capped: true as const } : {}),
      })
    })
  }
}

// Raten der Kaution (#1036, § 551 Abs. 2 BGB): je Rate mit offenem Betrag, überfällig oder fällig bis `until`. Nach dem
// Übergang eines archivierten Objekts keine: Den Anspruch auf die Kaution hat dann der Erwerber, auch auf schon fällige
// Raten (§ 566 Abs. 1 BGB; BGH, Urteil vom 25.07.2012, XII ZR 22/11, dort zu Gewerberaum).
function depositRateItems(input: UpcomingInput, today: string, until: string, items: UpcomingDeadline[]): void {
  const entriesOf = new Map<string, DepositEntry[]>()
  for (const e of input.deposits) entriesOf.set(e.tenancyId, [...(entriesOf.get(e.tenancyId) ?? []), e])
  for (const t of input.tenancies) {
    if (!t.depositCents) continue
    const unit = input.units.find((u) => u.id === t.unitId)
    const parent = unit?.parentUnitId ? input.units.find((u) => u.id === unit.parentUnitId) : undefined
    const view = depositRates(t, entriesOf.get(t.id) ?? [], unit ? kindAt(unit, t.start, parent) : null, input.state, today, input.archivedOn)
    view?.rates.forEach((r, k) => {
      if (r.state === 'paid' || compareText(r.dueOn, until) > 0 || endsWithTransfer(r.dueOn, input.archivedOn)) return
      items.push({
        kind: 'depositRate', id: `depositRate:${t.id}:${k}`, date: r.dueOn, tenancyId: t.id, unitName: unit?.name ?? '-', tenantName: t.tenantName,
        rate: k, count: view.rates.length, openCents: r.cents - r.paidCents, expectedBy: r.expectedBy, ...(view.termination ? { termination: true as const } : {}),
      })
    })
  }
}

// Eigene Termine (Entwurf 9.2): solange nicht erledigt, überfällig oder im Fenster.
// Die Termine kommen wie gespeichert: Ein überlaufender Tag („30.02.“) zählt als der, auf den er fällt, wie überall (#1374).
// Einer, den es gar nicht gibt, ist kein Termin; das Cockpit bittet, ihn neu einzutragen (#1395).
function reminderItems(input: UpcomingInput, today: string, until: string, calendar: boolean, items: UpcomingDeadline[]): void {
  for (const r of input.reminders ?? []) {
    const date = readDay(r.dueOn)
    if (r.doneOn !== null || (date !== null && compareText(date, until) > 0)) continue
    const unitName = r.unitId === null ? null : input.units.find((u) => u.id === r.unitId)?.name ?? null
    if (date === null) {
      if (!calendar && !endsWithTransfer(today, input.archivedOn)) items.push({ kind: 'unreadableDay', about: 'custom', id: `unreadableDay:custom:${r.id}`, date: today, stored: r.dueOn, reminderId: r.id, title: r.title, unitName, allProperties: r.propertyId === null })
      continue
    }
    items.push({ kind: 'custom', id: `custom:${r.id}`, date, reminderId: r.id, title: r.title, unitName, repeatMonths: r.repeatMonths, allProperties: r.propertyId === null, note: r.note })
  }
}

// Wem die Abrechnung noch fehlt; `undefined` ist ein gelöschtes Mietverhältnis und gilt als Wohnraum. Nach dem Abschluss
// zählen die Mieter des eingefrorenen Stands: Wechselt danach das Mietmodell, läuft die Frist der abgeschlossenen
// Abrechnung weiter (#1239). Vorher, und wo der Stand keine nennt, zählt der Bestand von heute (`live`).
function recipientsOf(input: Pick<UpcomingInput, 'tenancies'>, closed: UpcomingInput['closed'][number] | undefined, sent: ReturnType<typeof dispatchOf> | null, live: () => readonly UpcomingTenancy[]): readonly (UpcomingTenancy | undefined)[] {
  const frozen = closed === undefined ? [] : sent?.partly ? sent.missing : frozenTenantsOf(closed)
  return frozen.length > 0 ? frozen.map((m) => input.tenancies.find((t) => t.id === m.tenancyId)) : live()
}

// Eine Heizperiode, bei mehreren Anlagen mit dem Namen der ihren
const heatingLabel = (plants: readonly UpcomingPlant[], plant: UpcomingPlant, h: BillingPeriod): string =>
  plants.length > 1 ? `${periodLabel(h)} (${plant.name.trim() || `Heizanlage ${plants.indexOf(plant) + 1}`})` : periodLabel(h)

// Frist der getrennten Heizkostenabrechnungen, die noch nicht an alle Mieter versandt sind (#1233), je Anlage und Heizperiode
// ein Eintrag, nach denselben Regeln wie die Abrechnung des Objekts oben. „Was offen bleibt“ beim Archivieren fragt ohne
// Fenster (#1230); `to` ist das Ende der Heizperiode. `options.running`: auch die laufende (Kalender).
export type HeatingSettlementsInput = Pick<UpcomingInput, 'rules' | 'tenancies' | 'units' | 'costItems' | 'booksFuel' | 'heatingPlants' | 'closedHeating' | 'archivedOn'>
export function unsentHeatingSettlements(input: HeatingSettlementsInput, today: string, options: { until?: string; running?: boolean } = {}): { item: Extract<UpcomingDeadline, { kind: 'settlement' }>; to: string }[] {
  const plants = input.heatingPlants ?? []
  const first = input.tenancies.map((t) => t.start).sort(compareText)[0]
  if (first === undefined || compareText(first, today) >= 0) return []
  const lookback = shiftMonths(today, -SETTLEMENT_LOOKBACK_MONTHS)
  return plants.flatMap((plant) => {
    return periodsBetween(plantRules(plant, input.rules), first, today).flatMap((h) => {
      if ((compareText(h.to, today) >= 0 && !options.running) || !settledSeparately(plant, input.rules, h) || endsWithTransfer(h.from, input.archivedOn)) return []
      const closed = (input.closedHeating ?? []).find((c) => c.plantId === plant.id && c.period === h.key)
      const sent = closed === undefined ? null : dispatchOf(closed)
      if (sent?.complete) return []
      const deadline = settlementDeadline(h)
      if (options.until !== undefined && compareText(deadline, options.until) > 0) return []
      const recorded = () => closed !== undefined || isHeatingRecorded(plant, h, input.costItems, input.booksFuel)
      if (compareText(deadline, today) < 0 && !(compareText(h.to, lookback) >= 0 && recorded())) return []
      const missing = recipientsOf(input, closed, sent, () => input.tenancies.filter((t) => getsPlantSettlement(t, plant, h, input)))
      if (missing.length === 0) return []
      const nonResidential = missing.every((t) => t !== undefined && allNonResidential(input.units, [t], h.to))
      return [{
        to: h.to,
        item: {
          kind: 'settlement' as const, id: `settlement:heating:${plant.id}:${h.key}`, date: deadline, period: periodContaining(input.rules, h.to).key,
          label: heatingLabel(plants, plant, h), closed: closed !== undefined, heating: `${plant.id}|${h.key}`,
          ...(nonResidential ? { nonResidential: true as const } : {}), ...(sent?.partly ? { missing: sent.missing.map((t) => t.tenantName) } : {}),
        },
      }]
    })
  })
}
