// Gespeicherte Tage für jede Auswertung lesbar machen (#1363, #1374). **Die eine Stelle zwischen Datenbank und Berechnung**:
// `readStock` gibt den bereinigten Bestand heraus, der Schnappschuss prüft Bestände aus anderer Quelle noch einmal. Was
// danach rechnet, bekommt nur Tage der Form JJJJ-MM-TT; shared/time wirft sonst. Krumme Werte stammen aus einem
// bearbeiteten oder alten Bestand, Eingaben lehnen sie ab (dayGuard.ts). Listen und Formulare zeigen den gespeicherten
// Wert (`readStoredStock`), damit man ihn berichtigen kann.
//
// - Eindeutig Lesbares (2020-1-5, 05.01.2020, ein Datum mit Uhrzeit) zählt als dieses Datum, ein Tag, den es nicht gibt,
//   als der, auf den er überläuft (30.02. = 02.03., wie shared/time), in ISO- wie in deutscher Schreibweise: Hinweis
//   `stock.day-read`. Das gilt nur, wo Tag (1 bis 31) und Monat (1 bis 12) für sich möglich sind; ein Monat 13 oder ein
//   Tag 99 ist unlesbar.
// - Unlesbares wird nicht geraten, sondern weggelassen: Hinweis `stock.day-dropped`, ein Fehler; wo kein Betrag der
//   Abrechnung daran hängt, `stock.day-ignored`, eine Warnung. Einzige Ausnahme ist der Einzug: Ohne ihn stimmt keine
//   Verteilung und keine Einnahme, das sagt `requireTenancyStarts` mit einem Satz.
// - **Ein Monat wird gelesen wie ein Tag** (2025-7, 07.2025, 2025-07-01 zählen als Juli 2025; `readMonth`): Vorher ging eine
//   Vorauszahlung ab „2025-7“ still verloren. Danach steht jede Staffel wieder in der Reihenfolge ihrer Monate.
// - Leer heißt bei einer freiwilligen Angabe keine Angabe, ohne Hinweis (ein leerer Auszug: offen).
//
// **Ein Bestand ohne krumme Tage kommt als derselbe Gegenstand zurück**, damit alles daran Gemerkte gilt.
import { isDeepStrictEqual } from 'node:util'
import { compareText } from '../../shared/apportion.ts'
import { isCalendarDay, isCalendarMonth } from '../../shared/calendarDay.ts'
import { readDay, readMonth } from '../../shared/readDay.ts'
import type { NoticeSubject } from '../../shared/types.ts'
import type { Stock } from './db/read.ts'
import { markFrozenThrough } from './db/stockCache.ts'

export { readDay, readMonth }

// `read`: womit gerechnet wird; `null` heißt weggelassen, `consequence` sagt dann, was fehlt
export type DayNote = { stored: string; read: string | null; what: string; field: string; page: string; consequence: string; harmless?: true; month?: true; owner: string; subject?: NoticeSubject }


// ---------- Welche Felder einen Tag tragen ----------
//
// **Der Übersetzer erzwingt die Vollständigkeit** (#1374): `Rules` verlangt für jedes Feld des Bestands, das nach seinem
// Namen einen Tag trägt, eine Regel, auch in Listen und Angaben darin. Ein neues Feld ohne Regel ist ein Typfehler.
type DayName = 'date' | 'on' | 'from' | 'to' | 'until' | 'since' | 'start' | 'end' | 'day' | 'month' | `${string}${'Date' | 'On' | 'From' | 'To' | 'Until' | 'Since' | 'Start' | 'End' | 'At' | 'Day' | 'Month' | 'Override' | 'Use' | 'For'}`
type Plain<T> = T extends object ? (T extends readonly unknown[] ? never : T) : never
type Inner<V> = NonNullable<V> extends readonly (infer E)[] ? Plain<E> : string extends keyof NonNullable<V> ? never : Plain<NonNullable<V>>
type IsText<V> = [Extract<NonNullable<V>, string>] extends [never] ? false : true
type HasDays<T, Depth extends 1[] = []> = Depth['length'] extends 3 ? false
  : true extends { [K in keyof T & string]-?: K extends DayName ? IsText<T[K]> : [Inner<T[K]>] extends [never] ? false : HasDays<Inner<T[K]>, [...Depth, 1]> }[keyof T & string] ? true : false

// `without`: was aus einem unlesbaren Tag wird. `null`/`unset`: keine Angabe, `entry`: der ganze Eintrag fällt weg,
// `keep`: er bleibt stehen (nur der Einzug). `coarse`: Ein Jahr oder Monat genügt und bleibt so stehen.
// `field` darf in geschweiften Klammern ein anderes Feld des Eintrags nennen („Personenzahl {persons} gültig ab“)
type DayRule = { field: string; without: 'null' | 'unset' | 'entry' | 'keep'; then: string; harmless?: true; coarse?: true; month?: true }
// `month`: Das Feld trägt einen Monat, keinen Tag; `made`: bildet der Server selbst, niemand gibt es ein
type Rule = DayRule | 'made'
// `first`: Ein Eintrag ohne lesbaren Tag am Anfang, oder der einzige, gilt ab diesem Feld des Elternteils
type Nested<R> = { each: R; first?: 'start' }
type Rules<T> = {
  [K in keyof T & string as K extends DayName ? (IsText<T[K]> extends true ? K : never) : [Inner<T[K]>] extends [never] ? never : HasDays<Inner<T[K]>> extends true ? K : never]-?:
    K extends DayName ? Rule : Nested<Rules<Inner<T[K]>>>
}
type Names = (names: { tenancies: Map<string, string>; units: Map<string, string>; meters: Map<string, string>; plants: Map<string, string> }) => string
type Collection<T> = {
  page: string
  what: (e: T) => string | Names
  // Mietverhältnis, Wohnung, Zähler, Position, Anlage oder Objekt, zu dem der Hinweis gehört; leer: jede Abrechnung
  owner: (e: T) => string
  subject?: (e: T) => NoticeSubject
  days: Rules<T>
  // Was das Weglassen des Eintrags bedeutet, wo es am Bestand hängt und nicht nur am Feld
  dropped?: (e: T, source: object) => Pick<DayNote, 'consequence' | 'harmless'>
}
// Was der Server einfriert (`settlement`, `stand`), trägt nur Tage, die er selbst gebildet hat
type Frozen = 'settlement' | 'stand' | 'selfUseByItem' | 'itemTotals'
type Entry<C extends keyof Stock> = NonNullable<Stock[C]> extends readonly (infer E)[] ? Omit<E, Frozen> : never
type WithDays = { [C in Exclude<keyof Stock, 'settings' | 'dayNotes'>]-?: HasDays<Entry<C>> extends true ? C : never }[Exclude<keyof Stock, 'settings' | 'dayNotes'>]

const [MASTER, METERS, COSTS, RENTS, HEATING, SETTLEMENT, UPKEEP, SETTINGS] = ['Stammdaten', 'Zähler', 'Kosten', 'Mietkonto', 'Heizkosten', 'Abrechnung', 'Ausstattung & Wartung', 'Einstellungen'] as const
const named = (word: string, name: string | null | undefined): string => (name ? `${word} „${name}“` : word)
const tenancyOf = (e: { tenancyId: string }): Names => (n) => named('Mietverhältnis', n.tenancies.get(e.tenancyId))
const plantOf = (e: { plantId: string }): Names => (n) => named('Heizanlage', n.plants.get(e.plantId))
const unitOf = (e: { unitId: string }): Names => (n) => named('Wohnung', n.units.get(e.unitId))
const optional = (field: string, then: string, more: Partial<DayRule> = {}): DayRule => ({ field, without: 'null', then, ...more })
const extra = (field: string, then: string, more: Partial<DayRule> = {}): DayRule => ({ field, without: 'unset', then, ...more })
const step = (field: string, then: string): DayRule => ({ field, without: 'entry', then })
// Eine Stufe je Monat; ohne lesbaren Monat zählt sie nicht
const monthly = (what: string, then = 'Diese Stufe zählt nicht.') => ({ first: 'start' as const, each: { from: { ...step(`${what} gültig ab`, then), month: true as const } } })
const NO_CLAIM = 'Es zählt als nicht angegeben.'
const quiet = { harmless: true } as const
const tenancySubject = (id: string): NoticeSubject => ({ kind: 'tenancy', id })
const dispatches = { each: { sentAt: optional('Versanddatum', 'Die Abrechnung gilt für diesen Mieter als nicht versandt.') } }
const euro = (cents: number): string => `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })} €`
const payment = {
  page: RENTS, what: tenancyOf, owner: (p: { tenancyId: string }) => p.tenancyId, subject: (p: { tenancyId: string }) => tenancySubject(p.tenancyId),
  days: { date: step('Zahlung', 'Diese Zahlung zählt nicht.'), designatedMonth: extra('Zahlung für den Monat', 'Sie zählt ohne Monat.', { month: true }) },
}
const closing = { closedAt: 'made', sentAt: optional('Versanddatum', 'Die Abrechnung gilt als nicht versandt.'), dispatches } as const

const NOT_COUNTED_ARREARS = 'Dieser Mietrückstand aus einem anderen Programm zählt deshalb in keiner Summe mit: Vielleicht enthält ihn das Mietkonto schon.'
// Führt für das Objekt dieses Mietverhältnisses ab einem Monat ein anderes Programm die Mieten (#1119)?
function rentElsewhereAt(tenancyId: string, source: object): boolean {
  const { tenancies = [], units = [], properties = [] } = source as { tenancies?: readonly { id: string; unitId: string }[]; units?: readonly { id: string; propertyId?: string }[]; properties?: Stock['properties'] }
  const unitId = tenancies.find((t) => t.id === tenancyId)?.unitId
  const propertyId = units.find((u) => u.id === unitId)?.propertyId
  return properties.some((p) => p.id === propertyId && p.rentElsewhereFrom !== undefined)
}

const RULES: { [C in WithDays]: Collection<Entry<C>> } = {
  properties: {
    page: MASTER, what: (p) => named('Objekt', p.name), owner: (p) => p.id,
    days: {
      archivedOn: optional('Archiviert zum', 'Das Objekt zählt als nicht archiviert.'), saleContractOn: optional('Kaufvertrag des Verkaufs', NO_CLAIM, quiet),
      purchaseContractOn: extra('Kaufvertrag', NO_CLAIM, quiet), ownershipTransferOn: extra('Übergang von Nutzen und Lasten', NO_CLAIM),
      buildingApplicationOn: extra('Bauantrag', NO_CLAIM, quiet), completedOn: extra('Fertigstellung', NO_CLAIM),
      tightMarketFrom: optional('Beginn der Verordnung', NO_CLAIM, quiet), tightMarketTo: optional('Ende der Verordnung', NO_CLAIM, quiet),
      rentElsewhereFrom: extra('Mieteinzug in einem anderen Programm ab', NO_CLAIM, { month: true }), vatStatus: { each: { from: step('Umsatzsteuer gültig ab', 'Diese Angabe zählt nicht.') } },
    },
  },
  units: {
    page: MASTER, what: (u) => named('Wohnung', u.name), owner: (u) => u.id, subject: (u) => ({ kind: 'unit', id: u.id }),
    days: {
      usageChanges: { each: { from: step('Nutzung gültig ab', 'Dieser Wechsel zählt nicht.') } }, kindChanges: { each: { from: step('Art der Einheit gültig ab', 'Dieser Wechsel zählt nicht.') } },
      localRents: { each: { from: { ...step('Ortsübliche Miete gültig ab', 'Diese Miete zählt nicht.'), month: true }, sourceDate: step('Stand der ortsüblichen Miete', 'Diese Miete zählt nicht.') } }, vacancyRents: { each: { from: { ...step('Miete bei Leerstand gültig ab', 'Diese Miete zählt nicht.'), month: true } } },
    },
  },
  tenancies: {
    page: MASTER, what: (t) => named('Mietverhältnis', t.tenantName), owner: (t) => t.id, subject: (t) => tenancySubject(t.id),
    days: {
      start: { field: 'Einzug', without: 'keep', then: '' }, end: optional('Auszug', 'Das Mietverhältnis zählt als laufend.'),
      personHistory: { first: 'start', each: { from: step('Personenzahl {persons} gültig ab', 'Diese Personenzahl zählt nicht.') } },
      returnedOn: extra('Rückgabe der Wohnung', NO_CLAIM, quiet), contractDate: extra('Vertragsdatum', NO_CLAIM), halfSplitNoticeOn: extra('Mitteilung nach § 5d Abs. 4 CO2KostAufG', NO_CLAIM),
      vat: { each: { from: { ...step('Umsatzsteuer gültig ab', 'Diese Angabe zählt nicht.'), month: true }, consentOn: optional('Zustimmung zur Umsatzsteuer', NO_CLAIM) } },
      vatConfirmations: { each: { confirmedOn: step('Bestätigung der Nutzung', 'Diese Bestätigung zählt nicht.') } },
      prepayments: monthly('Vorauszahlung {monthlyCents}'), heatingPrepaymentOverrides: { each: { fromMonth: optional('Vorauszahlung der Heizkosten vorläufig ab', NO_CLAIM, { month: true }), toMonth: optional('Vorauszahlung der Heizkosten vorläufig bis', NO_CLAIM, { month: true }) } },
      heatingPrepayments: monthly('Heizkostenvorauszahlung {monthlyCents}'), baseRents: { first: 'start', each: { ...monthly('Kaltmiete {monthlyCents}').each, index: { each: { month: { ...step('Monat des Indexwerts', 'Dieser Indexwert zählt nicht.'), harmless: true, month: true } } } } }, flatRates: monthly('Pauschale {monthlyCents}'),
      parkingRents: monthly('Stellplatzmiete {monthlyCents}'), directCharges: monthly('Direkt gezahlte Kosten {monthlyCents}'), prepaymentInvoiced: monthly('Rechnung über die Vorauszahlung', 'Diese Angabe zählt nicht.'),
      caretakerFees: monthly('Vergütung für Hauswarttätigkeiten {monthlyCents}'),
      caretakerTasks: { each: { from: { ...step('Hauswarttätigkeit ab', 'Diese Tätigkeit zählt nicht.'), month: true }, until: extra('Hauswarttätigkeit bis', 'Sie zählt als weiter vereinbart.', { month: true }) } },
    },
  },
  costItems: {
    page: COSTS, what: (c) => named('Kostenposition', c.description || c.category), owner: (c) => c.id, subject: (c) => ({ kind: 'costItem', id: c.id }),
    days: {
      serviceFrom: extra('Beginn der Leistung', 'Die Position zählt ohne Leistungszeitraum.'), serviceTo: extra('Ende der Leistung', 'Die Position zählt ohne Leistungszeitraum.'),
      paidOn: extra('Zahlung', 'Für die Steuer zählt das Jahr der Abrechnung.', quiet), invoiceDate: extra('Rechnungsdatum', NO_CLAIM, quiet),
      smallRepair: { each: { repairedOn: { field: 'Tag der Reparatur', without: 'keep', then: '' } } },
    },
  },
  meters: {
    page: METERS, what: (m) => named('Zähler', m.name), owner: (m) => m.id, subject: (m) => ({ kind: 'meter', id: m.id }),
    days: { installedOn: extra('Einbau', NO_CLAIM, { coarse: true }) },
  },
  readings: {
    page: METERS, what: (r) => (n) => named('Zähler', n.meters.get(r.meterId)), owner: (r) => r.meterId, subject: (r) => ({ kind: 'meter', id: r.meterId }),
    days: { date: step('Ablesung', 'Diese Ablesung zählt nicht.'), interimFor: extra('Ablesung zum Mieterwechsel', 'Sie zählt als gewöhnliche Ablesung.') },
  },
  payments: payment,
  claimPayments: payment,
  heatingPlants: {
    page: HEATING, what: (p) => named('Heizanlage', p.name), owner: (p) => p.id, subject: (p) => ({ kind: 'heatingPlant', id: p.id }),
    days: {
      endsOn: optional('Letzter Betriebstag', NO_CLAIM), captureInstalledOn: optional('Erfassung der Wärmepumpe seit', NO_CLAIM), heatPumpInstalledOn: optional('Einbau der Wärmepumpe', NO_CLAIM),
      gmodg43InstalledOn: optional('Einbau nach § 43 GModG', NO_CLAIM), newBuildingFirstUse: optional('Erste Nutzung', NO_CLAIM), heatDeliverySince: optional('Umstellung auf Wärmelieferung', NO_CLAIM),
      switchAnnouncedOn: optional('Ankündigung der Umstellung', NO_CLAIM),
      // Zeiträume der Abrechnung, vom Server gebildet
      separateSpans: { each: { from: 'made', until: 'made' } }, selfSpans: { each: { from: 'made', until: 'made' } }, openHeatingSplit: { each: { from: 'made' } },
    },
  },
  heatingPeriodRows: { page: HEATING, what: plantOf, owner: (r) => r.plantId, days: { closingMeasuredOn: optional('Endbestand gemessen', NO_CLAIM) } },
  interimGaps: { page: HEATING, what: unitOf, owner: (g) => g.unitId, days: { date: step('Fehlende Zwischenablesung', 'Diese Antwort zählt nicht.') } },
  heatingServiceValues: { page: HEATING, what: unitOf, owner: (v) => v.unitId, days: { from: step('Werte des Messdienstes ab', 'Diese Werte zählen nicht.'), to: step('Werte des Messdienstes bis', 'Diese Werte zählen nicht.') } },
  monthlyInfoRows: { page: HEATING, what: plantOf, owner: (r) => r.plantId, days: { month: { ...step('Verbrauchsinformation für den Monat', 'Diese Angabe zählt nicht.'), month: true }, sentOn: optional('Verbrauchsinformation gesendet', 'Sie gilt als nicht mitgeteilt.') } },
  degreeDayValues: { page: HEATING, what: () => 'Eigene Gradtagszahl', owner: (v) => v.propertyId, days: { month: { ...step('Monat', 'Diese Zahl zählt nicht.'), month: true } } },
  fuelDeliveries: {
    page: HEATING, what: plantOf, owner: (d) => d.plantId,
    days: {
      invoiceDate: optional('Rechnungsdatum', NO_CLAIM), deliveredAt: optional('Lieferung', NO_CLAIM), invoiceFrom: optional('Beginn der Rechnung', NO_CLAIM), invoiceTo: optional('Ende der Rechnung', NO_CLAIM),
      parts: { each: { from: step('Beginn der Teilmenge', 'Diese Teilmenge zählt nicht.'), to: step('Ende der Teilmenge', 'Diese Teilmenge zählt nicht.') } },
    },
  },
  co2Refunds: {
    page: HEATING, what: tenancyOf, owner: (r) => r.tenancyId, subject: (r) => tenancySubject(r.tenancyId),
    days: {
      supplierBilledAt: step('Abrechnung des Lieferanten', 'Diese CO₂-Erstattung zählt nicht.'), claimedAt: step('Anzeige der CO₂-Erstattung', 'Diese CO₂-Erstattung zählt nicht.'),
      paidOutOn: optional('Auszahlung der CO₂-Erstattung', 'Sie zählt als nicht ausgezahlt.'), billedFrom: optional('Beginn der CO₂-Erstattung', NO_CLAIM), billedTo: optional('Ende der CO₂-Erstattung', NO_CLAIM),
      halfSplitFrom: optional('Hälftige Teilung ab', NO_CLAIM),
    },
  },
  lawOverrides: { page: SETTINGS, what: () => 'Eigener Rechtswert', owner: () => '', days: { validFrom: step('gültig ab', 'Dieser Wert zählt nicht.'), enteredAt: 'made' } },
  landlordVatStatus: { page: SETTINGS, what: () => 'Umsatzsteuer des Vermieters', owner: () => '', days: { from: step('gültig ab', 'Diese Angabe zählt nicht.') } },
  closedSettlements: { page: SETTLEMENT, what: () => 'Abgeschlossene Abrechnung', owner: (c) => c.propertyId, days: closing },
  closedHeatingSettlements: { page: HEATING, what: () => 'Abgeschlossene Heizkostenabrechnung', owner: (c) => c.plantId, days: closing },
  supplements: { page: SETTLEMENT, what: () => 'Nachberechnung', owner: (s) => s.propertyId, days: { createdAt: 'made', sentAt: closing.sentAt } },
  // Frühere Abschlüsse: Den Tag nennt schon die Liste in den Einstellungen; die Abrechnung liest nur ihre Reihenfolge
  earlierClosings: { page: SETTLEMENT, what: () => 'Früherer Abschluss', owner: () => 'none', days: closing },
  issuedInvoices: { page: SETTLEMENT, what: () => 'Rechnung', owner: (i) => i.propertyId, days: { issuedAt: 'made', lockedUntil: 'made' } },
  equipment: {
    page: UPKEEP, what: (e) => named('Gerät', e.label), owner: (e) => e.propertyId,
    days: { installedOn: optional('Einbau', 'Das Gerät zählt, als wäre es seit jeher eingebaut.', { coarse: true }), removedOn: optional('Ausbau', 'Das Gerät zählt als weiter eingebaut.', { coarse: true }) },
  },
  installmentPlans: {
    page: RENTS, what: tenancyOf, owner: (p) => p.tenancyId, subject: (p) => tenancySubject(p.tenancyId),
    days: { agreedOn: step('Ratenvereinbarung', 'Diese Vereinbarung zählt nicht.'), createdOn: 'made', months: { each: { month: { ...step('Monat der Ratenvereinbarung', 'Dieser Monat zählt nicht.'), month: true } } }, rates: { each: { dueOn: step('Rate fällig', 'Diese Rate zählt nicht.') } } },
  },
  tenantClaims: { page: RENTS, what: tenancyOf, owner: (c) => c.tenancyId, subject: (c) => tenancySubject(c.tenancyId), days: { date: step('Forderung', NOT_COUNTED_ARREARS) },
    // #1399: Weg ist sie nur für den Rechenkern. Mietkonto und Steuer führen sie weiter (unreadableEntries.ts, tenantClaims.ts), außer
    // einem Mietrückstand, solange ein anderes Programm die Mieten führt (`uncounted`). Kein Betrag der Abrechnung hängt daran; bei
    // diesem Rückstand fehlt ihr aber der Hinweis auf offene Vorauszahlungen, deshalb bleibt es dort ein Fehler.
    dropped: (c, source) => c.kind !== 'arrears'
      ? { consequence: 'Die Forderung zählt im Mietkonto trotzdem mit, und auch für die Steuer ändert sich nichts. Mietfuchs kann nur nicht sagen, wann sie verjährt.', harmless: true }
      : rentElsewhereAt(c.tenancyId, source) ? { consequence: NOT_COUNTED_ARREARS }
        : { consequence: 'Am Stand des Mietrückstands im Mietkonto und in der Steuer ändert das nichts. Mietfuchs kann nur nicht sagen, wann er verjährt.', harmless: true },
  },
}
const COARSE = /^\d{4}(-(0[1-9]|1[0-2]))?$/

// ---------- Lesen ----------

type Loose = Record<string, unknown>
interface LooseRules { readonly [key: string]: Rule | Nested<LooseRules> }
type At = Pick<DayNote, 'what' | 'page' | 'owner' | 'subject'>
const isNested = (rule: Rule | Nested<LooseRules>): rule is Nested<LooseRules> => typeof rule === 'object' && 'each' in rule
const labelOf = (rule: DayRule, e: Loose): string => rule.field.replace(/\{(\w+)\}/, (_, key: string) => (key === 'monthlyCents' ? euro(Number(e[key])) : String(e[key] ?? '')))
const blank = (v: unknown): boolean => v === null || v === undefined || (typeof v === 'string' && v.trim() === '')
const readAs = (rule: DayRule, v: unknown): string | null => (rule.month === true ? readMonth(v) : readDay(v))
const fineDay = (v: unknown, rule: DayRule): boolean =>
  (rule.month === true ? isCalendarMonth(v) : isCalendarDay(v)) || (rule.without === 'null' && v === null) || (rule.without === 'unset' && (v === null || v === undefined)) || (rule.without === 'null' && v === undefined) ||
  (rule.coarse === true && typeof v === 'string' && COARSE.test(v))

function fine(e: Loose, days: LooseRules): boolean {
  for (const key in days) {
    const rule = days[key]
    if (rule === undefined || rule === 'made') continue
    const value = e[key]
    if (!isNested(rule)) {
      if (!fineDay(value, rule)) return false
    } else if (Array.isArray(value)) {
      for (const inner of value) if (typeof inner === 'object' && inner !== null && !fine(inner as Loose, rule.each)) return false
    } else if (typeof value === 'object' && value !== null && !fine(value as Loose, rule.each)) return false
  }
  return true
}

const put = (e: Loose, key: string, value: unknown): void => {
  if (value === undefined) delete e[key]
  else e[key] = value
}
// Eine beschreibbare Kopie, die Getter Getter sein lässt: Ein Abschluss entpackt seinen Stand erst, wenn ihn jemand liest
// (db/read.ts). Ein `{ ...e }` entpackte ihn hier.
function copyOf(e: Loose): Loose {
  const copy: Loose = {}
  for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(e))) Object.defineProperty(copy, key, { ...d, configurable: true, ...('value' in d ? { writable: true } : {}) })
  return copy
}

function cleaned(e: Loose, days: LooseRules, at: At, notes: DayNote[], detail = ''): Loose | null {
  if (fine(e, days)) return e
  const next = copyOf(e)
  const found: DayNote[] = []
  for (const key of Object.keys(days)) {
    const rule = days[key]
    if (rule === undefined || rule === 'made' || isNested(rule)) continue
    const stored = e[key]
    if (fineDay(stored, rule)) continue
    if (blank(stored) && (rule.without === 'null' || rule.without === 'unset')) { put(next, key, rule.without === 'null' ? null : undefined); continue }
    const read = readAs(rule, stored)
    if (read === null && rule.without === 'keep') continue
    found.push({ stored: String(stored ?? ''), read, consequence: read === null ? rule.then : '', ...at, field: `${labelOf(rule, e)}${detail}`, ...(read === null && rule.harmless ? { harmless: true as const } : {}), ...(rule.month ? { month: true as const } : {}) })
    if (read !== null) put(next, key, read)
    else if (rule.without === 'entry') { notes.push(...found); return null }
    else put(next, key, rule.without === 'null' ? null : undefined)
  }
  notes.push(...found)
  for (const key of Object.keys(days)) {
    const rule = days[key]
    const value = e[key]
    if (rule === undefined || rule === 'made' || !isNested(rule)) continue
    if (Array.isArray(value)) {
      const list: unknown[] = value
      const each = rule.each.from
      const label = typeof each === 'object' && !isNested(each) ? each : undefined
      const entries = list.flatMap((inner, i) => {
        if (typeof inner !== 'object' || inner === null) return [inner]
        const entry = inner as Loose
        const start = rule.first === undefined ? undefined : next[rule.first]
        // Ohne Tag steht die Stufe vorn, und die erste gilt ab Einzug; ebenso die einzige Personenzahl. Ein unlesbarer Monat
        // zu einem Betrag wird nie geraten
        if (label && isCalendarDay(start) && readAs(label, entry.from) === null && (blank(entry.from) ? i === 0 : list.length === 1 && !label.month)) {
          const from = label.month ? start.slice(0, 7) : start
          notes.push({ stored: String(entry.from ?? ''), read: from, consequence: '', ...at, field: labelOf(label, entry), ...(label.month ? { month: true as const } : {}) })
          const known = { ...entry, from }
          ORIGIN.set(known, entry)
          return [known]
        }
        const readEntry = cleaned(entry, rule.each, at, notes)
        if (readEntry !== null && readEntry !== entry) ORIGIN.set(readEntry, entry)
        return readEntry ?? []
      })
      // „2025-7“ steht in der Datenbank hinter „2025-10“; gerechnet wird in der Reihenfolge der Monate
      if (label?.month) entries.sort((a, b) => compareText(String(Reflect.get(Object(a), 'from')), String(Reflect.get(Object(b), 'from'))))
      put(next, key, Object.isFrozen(list) ? Object.freeze(entries) : entries)
    } else if (typeof value === 'object' && value !== null) put(next, key, cleaned(value as Loose, rule.each, at, notes) ?? undefined)
  }
  // War der Eintrag tief eingefroren, ist es auch die Kopie; `deepFreeze` läse sonst die Getter
  return Object.isFrozen(e) ? markFrozenThrough(next) : next
}

// Was am Eintrag zu nennen ist, damit man ihn wiederfindet, und was zusammengehört
const details: Partial<Record<keyof typeof RULES, (e: Loose) => string>> = {
  readings: (r) => ` mit Stand ${Number(r.value).toLocaleString('de-DE')}`,
  payments: (p) => ` über ${euro(Number(p.amountCents))}`,
  claimPayments: (p) => ` über ${euro(Number(p.amountCents))}`,
}
// Ein halber Leistungszeitraum ist keiner
const PAIRS: Partial<Record<keyof typeof RULES, readonly [string, string]>> = { costItems: ['serviceFrom', 'serviceTo'], fuelDeliveries: ['invoiceFrom', 'invoiceTo'], co2Refunds: ['billedFrom', 'billedTo'] }

const COLLECTIONS = Object.entries(RULES) as unknown as [keyof typeof RULES, Collection<Loose>][]
// Eingefrorene Listen ohne krummen Tag: Ein Bestand behält sie über viele Schreibvorgänge und wird sonst jedes Mal geprüft
const checked = new WeakSet<object>()
const known = new WeakMap<object, { source: unknown; notes: DayNote[] }>()

export function withReadableDays<S extends object>(source: S): { source: S; notes: DayNote[] } {
  const remembered = known.get(source)
  if (remembered) return remembered as { source: S; notes: DayNote[] }
  const result = read(source)
  // Gemerkt nur an einem eingefrorenen Bestand; ein anderer kann sich unter der Hand ändern
  if (Object.isFrozen(source)) known.set(source, result)
  return result
}

function read<S extends object>(source: S): { source: S; notes: DayNote[] } {
  // Ein schon bereinigter Bestand (und jeder Ausschnitt davon) trägt seine Hinweise mit
  const carried: unknown = Reflect.get(source, 'dayNotes')
  const before: DayNote[] = Array.isArray(carried) ? carried : []
  const notes: DayNote[] = []
  const changes: Loose = {}
  const listOf = (key: string): Loose[] => { const list: unknown = Reflect.get(source, key); return Array.isArray(list) ? list : [] }
  const nameMap = (key: string, name: string) => new Map(listOf(key).map((e) => [String(e.id), String(e[name] ?? '')]))
  let names: Parameters<Names>[0] | undefined
  for (const [key, spec] of COLLECTIONS) {
    const list = listOf(key)
    if (list.length === 0 || checked.has(list)) continue
    const days = spec.days as unknown as LooseRules
    if (list.every((e) => fine(e, days))) {
      if (Object.isFrozen(list)) checked.add(list)
      continue
    }
    const out = list.flatMap((e) => {
      if (fine(e, days)) return [e]
      const what = spec.what(e)
      names ??= { tenancies: nameMap('tenancies', 'tenantName'), units: nameMap('units', 'name'), meters: nameMap('meters', 'name'), plants: nameMap('heatingPlants', 'name') }
      const at: At = { what: typeof what === 'string' ? what : what(names), page: spec.page, owner: spec.owner(e), ...(spec.subject ? { subject: spec.subject(e) } : {}) }
      const first = notes.length
      const next = cleaned(e, days, at, notes, details[key]?.(e))
      if (next === null && spec.dropped) for (const n of notes.slice(first)) if (n.read === null) Object.assign(n, spec.dropped(e, { ...source, ...changes }))
      const pair = PAIRS[key]
      if (next !== null && next !== e && pair && pair.some((k) => blank(next[k])) && !pair.every((k) => blank(next[k])) && !pair.some((k) => blank(e[k]))) {
        const half = { ...next }
        for (const k of pair) if (key === 'costItems') delete half[k]; else half[k] = null
        return [half]
      }
      return next ?? []
    })
    changes[key] = Object.isFrozen(list) ? Object.freeze(out) : out
  }
  if (Object.keys(changes).length === 0) return { source, notes: before }
  const all = [...before, ...notes]
  const changed = { ...source, ...changes, ...(all.length > 0 ? { dayNotes: Object.freeze(all) } : {}) }
  return { source: Object.isFrozen(source) ? Object.freeze(changed) : changed, notes: all }
}

// ---------- Zurückschreiben ----------
//
// Wer mit dem bereinigten Stand gerechnet hat und einen ganzen Eintrag schreibt, ändert nur, was der Vorgang ändert (#1374):
// Wo `next` noch den gelesenen Wert trägt, bleibt der gespeicherte stehen, auch ein unlesbarer, mit dem niemand gerechnet
// hat. So zeigen das Formular und die Liste in den Einstellungen weiter, was zu berichtigen ist.
export function asStored<T extends object>(collection: keyof typeof RULES, stored: T | undefined, next: T): T {
  if (stored === undefined) return next
  const list: unknown = Reflect.get(withReadableDays({ [collection]: [stored] }).source, collection)
  const clean: unknown = Array.isArray(list) ? list[0] : undefined
  if (clean === stored || typeof clean !== 'object' || clean === null) return next
  const out = { ...next }
  for (const [key, rule] of Object.entries(RULES[collection].days as unknown as LooseRules)) {
    const [was, read, now] = [stored, clean, next].map((e): unknown => Reflect.get(e, key))
    if (isDeepStrictEqual(was, read)) continue
    if (isNested(rule) && Array.isArray(was)) {
      const before: unknown[] = was
      Reflect.set(out, key, storedEntries(before, Array.isArray(read) ? read : [], Array.isArray(now) ? now : []))
    } else if (isDeepStrictEqual(now, read)) put(out as Loose, key, was)
  }
  return out
}

// Der gespeicherte Eintrag zu einem gelesenen
const ORIGIN = new WeakMap<object, unknown>()
function storedEntries(was: readonly unknown[], read: readonly unknown[], now: readonly unknown[]): unknown[] {
  const origin = (e: unknown): unknown => (typeof e === 'object' && e !== null && ORIGIN.has(e) ? ORIGIN.get(e) : e)
  const open = [...read]
  const kept = now.map((e) => {
    const i = open.findIndex((r) => isDeepStrictEqual(r, e))
    return i < 0 ? e : origin(open.splice(i, 1)[0])
  })
  const used = new Set(read.map(origin))
  return [...was.filter((e) => !used.has(e) && !kept.some((k) => isDeepStrictEqual(k, e))), ...kept]
}
