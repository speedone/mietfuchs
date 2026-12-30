// Die angekündigte Anpassung der Vorauszahlung in die Staffel übernehmen (#317). Das Anschreiben einer abgeschlossenen
// Abrechnung ist schon die Erklärung nach § 560 Abs. 4 BGB („wird … ab Januar 2027 auf … angepasst“); der Knopf erfasst
// nur, was dort steht, als neue Stufe der Staffel. Gerechnet wird hier nichts Neues: Betrag und Monat kommen aus dem
// eingefrorenen Anschreiben, der Monat lässt sich bei der Übernahme ändern.
//
// Rein und ohne Datenbank: Der Plan sagt je Mieter, in welche Staffel die Stufe gehört, ob sie dort schon steht und was
// vorher zu fragen ist; die Route (index.ts) liest den eingefrorenen Stand und schreibt mit der Marke des Plans.
import { createHash } from 'node:crypto'
import type { PeriodRules, PrepaymentEntry, PrepaymentStepItem, PrepaymentStepPlan, PrepaymentStepSchedule, MonthVat, Tenancy, Unit } from '../../shared/types.ts'
import { separateOwner, servesUnit, type PlantWay } from '../../shared/heatingPeriod.ts'
import { rateAtMonth } from '../../shared/monthRate.ts'
import { addMonths, monthName } from '../../shared/monthlyInfo.ts'
import { adjustFromFor, afterNextPeriodHint, endsBefore, isMonthKey } from '../../shared/letter.ts'
import { adjustRuleText, ADJUST_FROM_MONTHS_MAX, DEFAULT_ADJUST_FROM_MONTHS } from '../../shared/letterDates.ts'
import { secondPrepaymentLabel } from '../../shared/heatingModel.ts'
import { chargedBasis, exemptOnlyByStatus } from '../../shared/vat.ts'
import { amountsBasisAt } from '../../shared/vatConvert.ts'
import { compareText } from './apportion.ts'
import { openFrozen } from './frozenStand.ts'

// `heatingCents` (#704): der Teil für Heizung und Warmwasser, wenn das Schreiben die Anpassung je Teil nennt.
// `coversWater` (#712): Die zweite Vorauszahlung gilt laut dem abgeschlossenen Stand auch Wasser/Abwasser.
// `basis` (#316, Stelle 13): netto oder brutto wie die Staffel bei der Abrechnung; fehlt es, ist der Betrag brutto.
// `adjustFromMonths` (#1038): die Vorgabe der Vorlage, mit der das Schreiben entstand (eingefroren in `letters.*.dates`), ohne
// Angabe der übernächste Monat.
export type StepLetter = { tenancyId: string, tenantName: string, unitName: string, cents: number, from: string | null, heatingCents?: number | null, coversWater?: boolean, basis?: 'net' | 'gross', adjustFromMonths?: number }
export type StepInput = {
  // `heating`: die Heizkostenabrechnung nach Weg d; ihre Anpassung gilt der Heizstaffel.
  scope: 'all' | 'heating'
  // Betriebskostenabrechnung, deren Vorschlag ohne Heizung gilt (die Heizung wird getrennt abgerechnet).
  separate: boolean
  periodTo: string
  // #1050: das Ende des folgenden Zeitraums; liegt der Monat dahinter, ein Hinweis (`afterNextPeriodHint`). Ohne Angabe keiner.
  nextPeriodTo?: string
  closedAt: string
  sentAt: string | null
  // Versand je Mieter (#699): das Datum eines Mietverhältnisses, wo es abweichen kann; ohne gilt `sentAt`.
  sentAtOf?: (tenancyId: string) => string | null
  today: string
  errors: string[]
  letters: readonly StepLetter[]
  tenancies: readonly (Pick<Tenancy, 'id' | 'end' | 'prepayments' | 'heatingPrepayments'> & Partial<Pick<Tenancy, 'vat'>>)[]
  // Ein bei der Übernahme geänderter Monat je Mietverhältnis.
  months: Readonly<Record<string, string>>
  // #316 (Geldprüfung S1-6a, K1): die Behandlung der Umsatzsteuer eines Monats je Mietverhältnis, aufgelöst wie im
  // Schnappschuss (Art der Einheit, Status des Vermieters, Antwort des Jahres; `vatTreatmentAt`). `null`: keine Staffel.
  vatAt: (tenancyId: string, month: string) => MonthVat | null
  // Wird die Heizung im Monat noch getrennt abgerechnet (Weg d)? Ohne Angabe gilt `separate`. Mit `tenancyId` für die
  // Anlage, die die Wohnung dieses Mietverhältnisses versorgt: Ein Objekt kann zwei Anlagen haben, von denen nur eine
  // getrennt abrechnet (Integrationsdurchsicht Geld zu #704, M1).
  heatingSeparateAt?: (month: string, tenancyId?: string) => boolean
  // #762, Durchsicht M3: was frühere, VERSENDETE Abschlüsse dieses Zeitraums je Mieter angekündigt haben (Monat, Betrag, Teil
  // für Heizung, Versanddatum), aus der Historie der Abschlüsse. Wiederholt das Schreiben genau das und ging das frühere vor dem
  // Monat hinaus (Nachprüfung K2: sonst war schon die erste Ankündigung zu spät), warnt der Plan nicht.
  announced?: Readonly<Record<string, readonly AnnouncedBefore[]>>
}
export type AnnouncedBefore = { from: string; cents: number; heatingCents: number | null; sentAt: string }

const de = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
const euro = (cents: number): string => `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`

// Ein Monat für die neue Stufe: JJJJ-MM und nach dem abgerechneten Zeitraum. Eine Stufe darin änderte die Vorauszahlungen,
// die die abgeschlossene Abrechnung angerechnet hat.
export function stepMonthProblem(month: unknown, periodTo: string): string | null {
  if (!isMonthKey(month)) return 'Der Monat, ab dem die neue Vorauszahlung gilt, ist ungültig (erwartet etwa „Januar 2027“).'
  if (month <= periodTo.slice(0, 7)) return `Der Monat ${monthName(month)} liegt im abgerechneten Zeitraum. Eine Anpassung nach dieser Abrechnung gilt erst danach.`
  return null
}

// Sätze zum Monat: ohne Versanddatum, Versand nach Beginn des Monats, Versand später als zwei Monate davor. Maßgeblich ist
// der Zugang beim Mieter (§ 130 Abs. 1 BGB); Mietfuchs kennt nur das Versanddatum, deshalb „prüfen Sie“.
// Hat der Monat schon begonnen (Integrationsdurchsicht 0.13.0, #435 K1), fordert das Mietkonto nach dem Übernehmen die neue
// Vorauszahlung ab dort als Soll, auch für Monate, die schon bezahlt sind; das gilt mit und ohne Versanddatum.
function monthNotes(from: string, announced: string | null, sentAt: string | null, today: string, repeated?: AnnouncedBefore, months: number = DEFAULT_ADJUST_FROM_MONTHS): string[] {
  const out: string[] = []
  // #762, M3: Den Monat hat schon ein früher versendetes Schreiben angekündigt; zugestellt und damit nicht rückwirkend.
  if (repeated && announced === from) {
    return [`Das Schreiben wiederholt die schon mit dem Schreiben vom ${de(repeated.sentAt)} angekündigte Anpassung ab ${monthName(from)}.`]
  }
  if (announced === null) out.push(`Das Schreiben nennt keinen Monat, sondern „ab dem übernächsten Monat“; vorgeschlagen ist ${monthName(from)}, ${months === DEFAULT_ADJUST_FROM_MONTHS ? 'der übernächste Monat' : `der ${months}. Monat`} nach ${sentAt ? 'dem Versand' : 'dem Abschluss'}.`)
  else if (announced !== from) out.push(`Das Schreiben nennt ${monthName(announced)}, übernommen wird ab ${monthName(from)}.`)
  if (from <= today.slice(0, 7)) {
    out.push(`${monthName(from)} hat schon begonnen. Übernehmen Sie die Anpassung ab diesem Monat, fordert das Mietkonto die neue Vorauszahlung rückwirkend ab ${monthName(from)} als Soll, auch für Monate, die der Mieter schon mit dem bisherigen Betrag bezahlt hat; prüfen Sie den Monat.`)
  }
  if (sentAt === null) {
    out.push('Ein Versanddatum ist nicht eingetragen. Übernehmen Sie die Anpassung, wenn das Schreiben versandt ist, und prüfen Sie dann den Monat.')
    return out
  }
  const sentMonth = sentAt.slice(0, 7)
  if (from <= sentMonth) {
    out.push(`Das Schreiben ging am ${de(sentAt)} hinaus, als ${monthName(from)} schon begonnen hatte. Eine Anpassung der Vorauszahlungen ist nur für die Zukunft möglich (BGH, VIII ZR 271/10, Leitsatz 2); prüfen Sie den Monat.`)
  } else if (from < addMonths(sentMonth, months)) {
    out.push(`Das Schreiben ging am ${de(sentAt)} hinaus, später als ${adjustRuleText(months, monthName(addMonths(sentMonth, months)))}. Maßgeblich ist, wann es beim Mieter ankam; prüfen Sie den Monat.`)
  }
  return out
}

// Integrationsdurchsicht Geld zu #704, M1: Der Vorschlag einer Gesamtabrechnung gilt nur deshalb als „ohne Heizung“,
// weil eine andere Anlage des Objekts getrennt abrechnet; die Anlage dieses Mietverhältnisses rechnet am Ende des Zeitraums,
// im Monat danach und im Monat der Stufe nicht getrennt ab. Der Betrag enthält dann seine Heizung. Eine Regel für die
// Übernahme in die Staffel und das Schreiben zur Mieterhöhung (`announcedPrepayment`, Durchsicht 3 zu #1041).
export function otherPlantOnly(separateAt: NonNullable<StepInput['heatingSeparateAt']>, periodTo: string, from: string, tenancyId: string): boolean {
  const around = [periodTo.slice(0, 7), addMonths(periodTo.slice(0, 7), 1)]
  return around.some((m) => separateAt(m)) && !around.some((m) => separateAt(m, tenancyId)) && !separateAt(from, tenancyId)
}

// Ob im Monat eine Heizanlage des Objekts getrennt abrechnet; mit Mietverhältnis nur die Anlagen, die seine Wohnung
// versorgen (zwei Anlagen, von denen eine getrennt abrechnet). Für die Übernahme in die Staffel und das Schreiben zur
// Mieterhöhung (Durchsicht 3 zu #1041). `plants`: die Anlagen dieses Objekts.
// #1538: Nach einem Kesseltausch heizt die Nachfolgerin. Die beendete Anlage zählt nach dem Monat ihres letzten Betriebstags
// nicht mehr, auch wenn ihre Angabe „getrennt abgerechnet“ kein Ende trägt; sonst gälte ein Betrag „ohne Heizung“ als ganze
// Vorauszahlung. Dieselbe Grenze wie beim Vorschlag der Abrechnung (`endedBefore` in calc.ts): Ohne Nachfolgerin heizt danach
// niemand, und der Betrag ohne Heizung stimmt.
export function heatingSeparateAtFor(i: {
  rules: PeriodRules
  plants: readonly (PlantWay & { id: string; units: readonly { unitId: string }[] | null; endsOn?: string | null; replacesPlantId?: string | null })[]
  units: readonly (Pick<Unit, 'id' | 'noConnection'> & { parentUnitId?: string | null })[]
  tenancies: readonly Pick<Tenancy, 'id' | 'unitId'>[]
}): NonNullable<StepInput['heatingSeparateAt']> {
  const replaced = new Set(i.plants.flatMap((p) => p.replacesPlantId != null ? [p.replacesPlantId] : []))
  const endedBefore = (p: { id: string; endsOn?: string | null }, month: string): boolean => p.endsOn != null && compareText(p.endsOn, `${month}-01`) < 0 && replaced.has(p.id)
  return (month, tenancyId) => {
    const unit = tenancyId === undefined ? undefined : i.units.find((u) => u.id === i.tenancies.find((t) => t.id === tenancyId)?.unitId)
    return i.plants.some((p) => (unit === undefined || servesUnit(p, unit)) && !endedBefore(p, month) && separateOwner(p, i.rules, month) !== null)
  }
}

export function planPrepaymentSteps(i: StepInput): Omit<PrepaymentStepPlan, 'token'> {
  const schedule: PrepaymentStepSchedule = i.scope === 'heating' ? 'heatingPrepayments' : 'prepayments'
  const separateAt: NonNullable<StepInput['heatingSeparateAt']> = i.heatingSeparateAt ?? (() => i.separate)
  const items = i.letters.map((l): PrepaymentStepItem => {
    // Vor #317 nannte das Schreiben keinen Monat; vorgeschlagen ist dann der übernächste nach Versand bzw. Abschluss.
    const sentAt = i.sentAtOf ? i.sentAtOf(l.tenancyId) : i.sentAt
    const proposed = l.from ?? adjustFromFor(sentAt ?? i.closedAt, i.periodTo, l.adjustFromMonths)
    const from = i.months[l.tenancyId] ?? proposed
    const t = i.tenancies.find((x) => x.id === l.tenancyId)
    const list: readonly PrepaymentEntry[] = (t ? (schedule === 'heatingPrepayments' ? t.heatingPrepayments : t.prepayments) : undefined) ?? []
    const currentCents = rateAtMonth(list, from)
    const base = {
      tenancyId: l.tenancyId, tenantName: l.tenantName, unitName: l.unitName, schedule, cents: l.cents, from, announcedFrom: l.from,
      currentCents, existing: list.filter((e) => e.from >= from).map((e) => ({ ...e })),
      earlier: list.filter((e) => e.from > i.periodTo.slice(0, 7) && e.from < from).map((e) => ({ ...e })),
      notes: [
        ...monthNotes(from, l.from, sentAt, i.today, (i.announced?.[l.tenancyId] ?? []).find((a) => a.from === from && a.cents === l.cents && a.heatingCents === (l.heatingCents ?? null) && a.sentAt.slice(0, 7) < from), l.adjustFromMonths),
        ...[afterNextPeriodHint(from, i.nextPeriodTo)].filter((n): n is string => n !== null),
        // K1: Die Heizung wird getrennt abgerechnet, ab dem Monat steht aber keine Heizstaffel; der Betrag gilt dann nur den übrigen.
        ...(schedule === 'prepayments' && i.separate && separateAt(from) && t && rateAtMonth(t.heatingPrepayments ?? [], from) === 0
          ? [`Die Heizkosten werden getrennt abgerechnet, ab ${monthName(from)} steht aber keine Heizvorauszahlung in der Staffel; der angekündigte Betrag gilt nur den übrigen Betriebskosten. Prüfen Sie die Heizvorauszahlung in den Stammdaten.`]
          : []),
      ],
    }
    const blocked = (text: string): PrepaymentStepItem => ({ ...base, state: 'blocked', blocked: text, overdue: false })
    if (!t) return blocked('Dieses Mietverhältnis gibt es nicht mehr.')
    // M1: Eine Stufe im abgerechneten Zeitraum änderte rückwirkend, was die abgeschlossene Abrechnung angerechnet hat.
    if (from <= i.periodTo.slice(0, 7)) return { ...blocked(`${monthName(from)} liegt im abgerechneten Zeitraum. Wählen Sie unter „Ab Monat“ einen Monat danach.`), fixMonth: true }
    // #762: dieselbe Regel wie das Anschreiben, das dann nichts ankündigt (eingefrorene ältere können es noch)
    if (t.end !== null && endsBefore(t.end, from)) return blocked(`Das Mietverhältnis endet am ${de(t.end)}, vor ${monthName(from)}.`)
    // #316, Durchsicht Geld S1-5 (M1): Der Betrag steht in der Art, in der die Staffel bei der Abrechnung geführt war
    // (`adjustment.basis`, ohne Angabe brutto). Führt sie die Beträge ab dem Monat in der anderen Art, käme die Steuer ein
    // zweites Mal hinzu (brutto in eine netto geführte Staffel) oder fiele weg; umgerechnet wird hier nicht. Am Ende der
    // Option und bei jedem Rückfall (Status fehlt, Kleinunternehmer, keine Gewerbeeinheit, Antwort „Nein“) kommt keine
    // Steuer hinzu, die Staffel gilt dort als brutto: dieselbe Regel wie der Vorschlag der Abrechnung (`chargedBasis`).
    // Geldprüfung S1-6a, S4: Ist der Monat nur durch einen Rückfall steuerfrei und führt die Staffel die Beträge netto,
    // sperrt die Übernahme in jeder Art. Brutto übernommen käme die Steuer nach dem Beheben des Rückfalls ein zweites Mal
    // hinzu (209,00 + 19 % = 248,71), netto fehlte sie bis dahin. Der Vorschlag der Abrechnung darf dort brutto sein. Das
    // Ende der Option (Stufe steuerfrei, die netto geerbt hat) ist kein Rückfall und folgt der Regel darunter.
    // Kann-Befund S1-6a: ebenso ein Stellplatz beim Kleinunternehmer (zulässig, kein Rückfall, steuerfrei nur durch den
    // Status; `exemptOnlyByStatus`).
    if ((t.vat?.length ?? 0) > 0) {
      const month = i.vatAt(t.id, from)
      if (month !== null && exemptOnlyByStatus(month) && amountsBasisAt(t.vat, from) === 'net') {
        return blocked(`Für ${monthName(from)} fällt laut Ihren Angaben keine Umsatzsteuer an, die Staffel führt die Beträge aber netto. Klären Sie zuerst die Angaben zur Umsatzsteuer oder tragen Sie die Stufe bitte selbst in den Stammdaten ein.`)
      }
      const letterBasis = l.basis ?? 'gross'
      const scheduleBasis = chargedBasis(month)
      if (letterBasis !== scheduleBasis) {
        return blocked(letterBasis === 'gross'
          ? `Das Schreiben nennt den Betrag einschließlich Umsatzsteuer, die Staffel führt die Beträge ab ${monthName(from)} netto; übernommen, käme die Umsatzsteuer ein zweites Mal hinzu. Tragen Sie die Stufe bitte selbst in den Stammdaten ein.`
          : `Das Schreiben nennt den Betrag ohne Umsatzsteuer, die Staffel führt die Beträge ab ${monthName(from)} brutto; übernommen, fehlte die Umsatzsteuer im Betrag. Tragen Sie die Stufe bitte selbst in den Stammdaten ein.`)
      }
    }
    // Der Vorschlag einer Gesamtabrechnung gilt der ganzen Vorauszahlung. Führt das Mietverhältnis die Heizung in einer
    // eigenen Staffel, ließe sich der neue Betrag nur geraten auf beide verteilen.
    if (schedule === 'prepayments' && !i.separate && rateAtMonth(t.heatingPrepayments ?? [], from) > 0) {
      // #704: Nennt das Schreiben die Teile, gehört jeder in seine Staffel; geraten wird weiter nichts.
      const part = l.heatingCents ?? null
      if (part !== null && part >= 0 && part <= l.cents) {
        const heat = t.heatingPrepayments ?? []
        const heating = {
          cents: part, currentCents: rateAtMonth(heat, from), existing: heat.filter((e) => e.from >= from).map((e) => ({ ...e })),
          earlier: heat.filter((e) => e.from > i.periodTo.slice(0, 7) && e.from < from).map((e) => ({ ...e })),
          ...(l.coversWater === true ? { coversWater: true } : {}),
        }
        const rest = l.cents - part
        const done = currentCents === rest && heating.currentCents === part
        return { ...base, cents: rest, heating, state: done ? 'taken' : 'pending', overdue: !done && i.today.slice(0, 7) >= from }
      }
      return blocked(`Die Vorauszahlung steht in zwei Staffeln (übrige Betriebskosten und ${secondPrepaymentLabel(l.coversWater, 'short')}, zusammen ${euro(currentCents + rateAtMonth(t.heatingPrepayments ?? [], from))}); der angekündigte Betrag gilt beiden zusammen, und das Schreiben nennt die Teile nicht. Tragen Sie die neuen Stufen bitte in den Stammdaten ein.`)
    }
    // Integrationsdurchsicht 0.13.0 (#435): Der Vorschlag ist ohne Heizung, Weg d endet aber vor dem Monat, und eine eigene
    // Heizstaffel gibt es dann nicht. Die Staffel der übrigen Betriebskosten trägt ab dort auch die Heizung (P rechnet sie an);
    // der Betrag ohne Heizung ersetzte sie ganz, und die Heizkosten blieben ohne Vorauszahlung. Wie viel davon auf die Heizung
    // entfällt, sagt die Heizkostenabrechnung, nicht dieses Schreiben; geraten wird nicht.
    if (schedule === 'prepayments' && i.separate && !separateAt(from) && rateAtMonth(t.heatingPrepayments ?? [], from) === 0) {
      return blocked(`Der angekündigte Betrag gilt nur den übrigen Betriebskosten (ohne Heizung). Ab ${monthName(from)} werden die Heizkosten nicht mehr getrennt abgerechnet, und eine eigene Heizvorauszahlung steht dann nicht in der Staffel; die Vorauszahlung dort deckt also auch die Heizung. Übernommen, entfiele die Vorauszahlung für die Heizung. Tragen Sie die neue Vorauszahlung bitte in den Stammdaten ein: diesen Betrag zuzüglich der Vorauszahlung für die Heizung, etwa nach der Heizkostenabrechnung.`)
    }
    // Integrationsdurchsicht Geld zu #704, M1: Der Vorschlag gilt als „ohne Heizung“, weil eine andere Anlage des Objekts
    // getrennt abrechnet. Die Heizkosten dieser Wohnung stehen aber in dieser Abrechnung (ihre Anlage rechnet im Monat nicht
    // getrennt ab), der Betrag enthält sie also, und das Mietverhältnis führt daneben eine Heizvorauszahlung. Der ganze
    // Betrag in der Staffel der übrigen Betriebskosten setzte die Heizung doppelt an; wie er sich teilt, sagt das Schreiben nicht.
    // Erkannt daran, dass am Ende des Zeitraums (und im Monat danach) zwar eine Anlage des Objekts getrennt abrechnet, die
    // dieser Wohnung aber nicht. Endete Weg d der eigenen Anlage erst danach, galt der Vorschlag wirklich ohne ihre Heizung;
    // das bleibt wie bisher (#435).
    const ownHeating = rateAtMonth(t.heatingPrepayments ?? [], from)
    if (schedule === 'prepayments' && i.separate && ownHeating > 0 && otherPlantOnly(separateAt, i.periodTo, from, t.id)) {
      return blocked(`Das Schreiben nennt einen Betrag für die übrigen Betriebskosten, weil eine andere Heizanlage des Objekts getrennt abrechnet. Die Heizkosten dieser Wohnung werden aber nicht getrennt abgerechnet und stecken in dem Betrag, und das Mietverhältnis führt daneben eine Heizvorauszahlung von ${euro(ownHeating)}. Übernommen, zahlte der Mieter die Heizung doppelt. Tragen Sie die neuen Stufen bitte in den Stammdaten ein.`)
    }
    const taken = currentCents === l.cents
    return { ...base, state: taken ? 'taken' : 'pending', overdue: !taken && i.today.slice(0, 7) >= from }
  })
  return { items, errors: [...i.errors], sentAt: i.sentAt }
}

export function stepToken(plan: Omit<PrepaymentStepPlan, 'token'>): string {
  return createHash('sha256').update(JSON.stringify(plan)).digest('hex').slice(0, 32)
}

// Die neue Staffel je gewähltem Mieter: die Stufe im Monat ersetzt eine vorhandene desselben Monats, spätere bleiben (die
// Rückfrage hat sie genannt). Was schon übernommen oder gesperrt ist, schreibt nichts.
export function stepWrites(
  plan: Omit<PrepaymentStepPlan, 'token'>,
  tenancies: readonly Pick<Tenancy, 'id' | 'prepayments' | 'heatingPrepayments'>[],
  chosen: readonly string[],
): { tenancyId: string, schedule: PrepaymentStepSchedule, entries: PrepaymentEntry[] }[] {
  return plan.items
    .filter((it) => chosen.includes(it.tenancyId) && it.state === 'pending')
    .flatMap((it) => {
      const t = tenancies.find((x) => x.id === it.tenancyId)
      if (!t) return []
      const step = (list: readonly PrepaymentEntry[], cents: number): PrepaymentEntry[] =>
        [...list.filter((e) => e.from !== it.from), { from: it.from, monthlyCents: cents }].sort((a, b) => compareText(a.from, b.from))
      const list = (it.schedule === 'heatingPrepayments' ? t.heatingPrepayments : t.prepayments) ?? []
      // #704: mit Teilen je Staffel eine Stufe, und nur dort, wo der Betrag noch nicht steht.
      if (it.heating) {
        const heat = t.heatingPrepayments ?? []
        return [
          ...(rateAtMonth(list, it.from) === it.cents ? [] : [{ tenancyId: it.tenancyId, schedule: it.schedule, entries: step(list, it.cents) }]),
          ...(rateAtMonth(heat, it.from) === it.heating.cents ? [] : [{ tenancyId: it.tenancyId, schedule: 'heatingPrepayments' as const, entries: step(heat, it.heating.cents) }]),
        ]
      }
      return [{ tenancyId: it.tenancyId, schedule: it.schedule, entries: step(list, it.cents) }]
    })
}

// Was das eingefrorene Anschreiben ankündigt, je Mieter: Betrag und Monat (vor #317 ohne Monat). Eine vor #415
// abgeschlossene Abrechnung hat kein Anschreiben und damit nichts zu übernehmen.
// Gelesen über `openFrozen` (frozenStand.ts, #759); stand bis #759 in index.ts.
// Durchsicht 2 zu #1041: ob der Vorschlag eines Abschlusses ohne Heizung war, dieselbe Regel wie `separate` in
// `stepInputOf` (index.ts): `suggestionWithoutHeating` oder eine getrennte Heizung, außer der Stand sagt, dass der Vorschlag die
// Heizung trotzdem enthält (`suggestionIncludesHeating`, #1506). `suggestionWithoutHeating: false` allein genügt nicht (#435).
export function frozenWithoutHeating(raw: unknown): boolean {
  const stand = openFrozen(raw) ?? {}
  const without: unknown = Reflect.get(stand, 'suggestionWithoutHeating')
  const separate: unknown = Reflect.get(stand, 'separateHeating')
  return without === true || (Array.isArray(separate) && separate.length > 0 && Reflect.get(stand, 'suggestionIncludesHeating') !== true)
}

export function frozenStepLetters(raw: unknown): StepLetter[] {
  const stand = openFrozen(raw) ?? {}
  const letters: unknown = Reflect.get(stand, 'letters')
  const statements: unknown = Reflect.get(stand, 'statements')
  if (letters === null || typeof letters !== 'object' || !Array.isArray(statements)) return []
  return statements.flatMap((st: unknown): StepLetter[] => {
    if (st === null || typeof st !== 'object') return []
    const tenancyId: unknown = Reflect.get(st, 'tenancyId')
    const letter: unknown = typeof tenancyId === 'string' ? Reflect.get(letters, tenancyId) : undefined
    const adjustment: unknown = letter !== null && typeof letter === 'object' ? Reflect.get(letter, 'adjustment') : undefined
    const cents: unknown = adjustment !== null && typeof adjustment === 'object' ? Reflect.get(adjustment, 'newCents') : undefined
    if (typeof tenancyId !== 'string' || typeof cents !== 'number' || adjustment === null || typeof adjustment !== 'object') return []
    const from: unknown = Reflect.get(adjustment, 'from')
    const text = (key: string): string => { const v: unknown = Reflect.get(st, key); return typeof v === 'string' ? v : '' }
    // #704: der Teil für Heizung und Warmwasser, wenn das Schreiben ihn nennt
    const heating: unknown = Reflect.get(adjustment, 'heatingCents')
    // #712: wofür die zweite Vorauszahlung laut dem eingefrorenen Stand gilt (am Schreiben neben dem Teil, sonst an der Aufstellung)
    const coversWater = Reflect.get(adjustment, 'coversWater') === true || Reflect.get(st, 'secondPrepaymentCoversWater') === true
    // #316 (Stelle 13): netto oder brutto wie die Staffel; ein Anschreiben ohne Angabe nennt den Betrag brutto
    const basis: unknown = Reflect.get(adjustment, 'basis')
    // #1038: die Vorgabe der Vorlage für den Monat, wenn sie abwich
    const dates: unknown = letter !== null && typeof letter === 'object' ? Reflect.get(letter, 'dates') : undefined
    const months: unknown = dates !== null && typeof dates === 'object' ? Reflect.get(dates, 'adjustFromMonths') : undefined
    return [{
      tenancyId, tenantName: text('tenantName'), unitName: text('unitName'), cents, from: isMonthKey(from) ? from : null,
      heatingCents: typeof heating === 'number' && Number.isInteger(heating) ? heating : null, ...(coversWater ? { coversWater: true } : {}),
      ...(basis === 'net' || basis === 'gross' ? { basis } : {}),
      ...(typeof months === 'number' && Number.isInteger(months) && months >= 1 && months <= ADJUST_FROM_MONTHS_MAX ? { adjustFromMonths: months } : {}),
    }]
  })
}
