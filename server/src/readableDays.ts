// Gespeicherte Tage für jede Auswertung lesbar machen (#1363, #1374). **Die eine Stelle zwischen Datenbank und Berechnung**:
// `readStock` gibt den bereinigten Bestand heraus, der Schnappschuss prüft Bestände aus anderer Quelle noch einmal. Was
// danach rechnet, bekommt nur Tage der Form JJJJ-MM-TT; shared/time wirft sonst. Krumme Werte stammen aus einem
// bearbeiteten oder alten Bestand, Eingaben lehnen sie ab (dayGuard.ts). Listen und Formulare zeigen den gespeicherten
// Wert (`readStoredStock`), damit man ihn berichtigen kann.
//
// - Eindeutig Lesbares (2020-1-5, 05.01.2020, ein Datum mit Uhrzeit) zählt als dieses Datum, ein Tag, den es nicht gibt,
//   als der, auf den er überläuft (30.02. = 02.03., wie shared/time): Hinweis `stock.day-read`.
// - Unlesbares wird nicht geraten, sondern weggelassen: Hinweis `stock.day-dropped`, ein Fehler; wo kein Betrag der
//   Abrechnung daran hängt, `stock.day-ignored`, eine Warnung. Einzige Ausnahme ist der Einzug: Ohne ihn stimmt keine
//   Verteilung und keine Einnahme, das sagt `requireTenancyStarts` mit einem Satz.
// - Leer heißt bei einer freiwilligen Angabe keine Angabe, ohne Hinweis (ein leerer Auszug: offen).
//
// **Ein Bestand ohne krumme Tage kommt als derselbe Gegenstand zurück**, damit alles daran Gemerkte gilt.
import { isCalendarDay } from '../../shared/calendarDay.ts'
import type { NoticeSubject } from '../../shared/types.ts'
import type { Stock } from './db/read.ts'
import { markFrozenThrough } from './db/stockCache.ts'

// `read`: womit gerechnet wird; `null` heißt weggelassen, `consequence` sagt dann, was fehlt
export type DayNote = { stored: string; read: string | null; what: string; field: string; page: string; consequence: string; harmless?: true; owner: string; subject?: NoticeSubject }

export function readDay(stored: unknown): string | null {
  if (typeof stored !== 'string') return null
  if (isCalendarDay(stored)) return stored
  const text: string = String(stored).trim()
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ]\d.*)?$/.exec(text)
  if (iso) {
    const at = new Date(0)
    at.setUTCFullYear(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
    const day = at.toISOString().slice(0, 10)
    return isCalendarDay(day) ? day : null
  }
  const german = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text)
  const day = german ? `${german[3]}-${(german[2] ?? '').padStart(2, '0')}-${(german[1] ?? '').padStart(2, '0')}` : null
  return isCalendarDay(day) ? day : null
}

// ---------- Welche Felder einen Tag tragen ----------
//
// **Der Übersetzer erzwingt die Vollständigkeit** (#1374): `Rules` verlangt für jedes Feld des Bestands, das nach seinem
// Namen einen Tag trägt, eine Regel, auch in Listen und Angaben darin. Ein neues Feld ohne Regel ist ein Typfehler.
type DayName = 'date' | 'on' | 'from' | 'to' | 'until' | 'since' | 'start' | 'end' | 'day' | `${string}${'Date' | 'On' | 'From' | 'To' | 'Until' | 'Since' | 'Start' | 'End' | 'At' | 'Day' | 'Override' | 'Use' | 'For'}`
type Plain<T> = T extends object ? (T extends readonly unknown[] ? never : T) : never
type Inner<V> = NonNullable<V> extends readonly (infer E)[] ? Plain<E> : string extends keyof NonNullable<V> ? never : Plain<NonNullable<V>>
type IsText<V> = [Extract<NonNullable<V>, string>] extends [never] ? false : true
type HasDays<T, Depth extends 1[] = []> = Depth['length'] extends 3 ? false
  : true extends { [K in keyof T & string]-?: K extends DayName ? IsText<T[K]> : [Inner<T[K]>] extends [never] ? false : HasDays<Inner<T[K]>, [...Depth, 1]> }[keyof T & string] ? true : false

// `without`: was aus einem unlesbaren Tag wird. `null`/`unset`: keine Angabe, `entry`: der ganze Eintrag fällt weg,
// `keep`: er bleibt stehen (nur der Einzug). `coarse`: Ein Jahr oder Monat genügt und bleibt so stehen.
// `field` darf in geschweiften Klammern ein anderes Feld des Eintrags nennen („Personenzahl {persons} gültig ab“)
type DayRule = { field: string; without: 'null' | 'unset' | 'entry' | 'keep'; then: string; harmless?: true; coarse?: true }
// `month`: ein Monat; `made`: bildet der Server selbst, niemand gibt es ein
type Rule = DayRule | 'month' | 'made'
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
const NO_CLAIM = 'Es zählt als nicht angegeben.'
const quiet = { harmless: true } as const
const tenancySubject = (id: string): NoticeSubject => ({ kind: 'tenancy', id })
const dispatches = { each: { sentAt: optional('Versanddatum', 'Die Abrechnung gilt für diesen Mieter als nicht versandt.') } }
const euro = (cents: number): string => `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })} €`
const payment = {
  page: RENTS, what: tenancyOf, owner: (p: { tenancyId: string }) => p.tenancyId, subject: (p: { tenancyId: string }) => tenancySubject(p.tenancyId),
  days: { date: step('Zahlung', 'Diese Zahlung zählt nicht.') },
}
const closing = { closedAt: 'made', sentAt: optional('Versanddatum', 'Die Abrechnung gilt als nicht versandt.'), dispatches } as const

const RULES: { [C in WithDays]: Collection<Entry<C>> } = {
  properties: {
    page: MASTER, what: (p) => named('Objekt', p.name), owner: (p) => p.id,
    days: {
      archivedOn: optional('Archiviert zum', 'Das Objekt zählt als nicht archiviert.'), saleContractOn: optional('Kaufvertrag des Verkaufs', NO_CLAIM, quiet),
      purchaseContractOn: extra('Kaufvertrag', NO_CLAIM, quiet), ownershipTransferOn: extra('Übergang von Nutzen und Lasten', NO_CLAIM),
      buildingApplicationOn: extra('Bauantrag', NO_CLAIM, quiet), completedOn: extra('Fertigstellung', NO_CLAIM),
      tightMarketFrom: optional('Beginn der Verordnung', NO_CLAIM, quiet), tightMarketTo: optional('Ende der Verordnung', NO_CLAIM, quiet),
      rentElsewhereFrom: 'month', vatStatus: { each: { from: step('Umsatzsteuer gültig ab', 'Diese Angabe zählt nicht.') } },
    },
  },
  units: {
    page: MASTER, what: (u) => named('Wohnung', u.name), owner: (u) => u.id, subject: (u) => ({ kind: 'unit', id: u.id }),
    days: {
      usageChanges: { each: { from: step('Nutzung gültig ab', 'Dieser Wechsel zählt nicht.') } }, kindChanges: { each: { from: step('Art der Einheit gültig ab', 'Dieser Wechsel zählt nicht.') } },
      localRents: { each: { from: 'month', sourceDate: step('Stand der ortsüblichen Miete', 'Diese Miete zählt nicht.') } }, vacancyRents: { each: { from: 'month' } },
    },
  },
  tenancies: {
    page: MASTER, what: (t) => named('Mietverhältnis', t.tenantName), owner: (t) => t.id, subject: (t) => tenancySubject(t.id),
    days: {
      start: { field: 'Einzug', without: 'keep', then: '' }, end: optional('Auszug', 'Das Mietverhältnis zählt als laufend.'),
      personHistory: { first: 'start', each: { from: step('Personenzahl {persons} gültig ab', 'Diese Personenzahl zählt nicht.') } },
      returnedOn: extra('Rückgabe der Wohnung', NO_CLAIM, quiet), contractDate: extra('Vertragsdatum', NO_CLAIM), halfSplitNoticeOn: extra('Mitteilung nach § 5d Abs. 4 CO2KostAufG', NO_CLAIM),
      vat: { each: { from: 'month', consentOn: optional('Zustimmung zur Umsatzsteuer', NO_CLAIM) } },
      vatConfirmations: { each: { confirmedOn: step('Bestätigung der Nutzung', 'Diese Bestätigung zählt nicht.') } },
      prepayments: { each: { from: 'month' } }, heatingPrepayments: { each: { from: 'month' } }, baseRents: { each: { from: 'month' } }, flatRates: { each: { from: 'month' } },
      parkingRents: { each: { from: 'month' } }, directCharges: { each: { from: 'month' } }, prepaymentInvoiced: { each: { from: 'month' } },
      caretakerFees: { each: { from: 'month' } }, caretakerTasks: { each: { from: 'month', until: 'month' } },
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
  monthlyInfoRows: { page: HEATING, what: plantOf, owner: (r) => r.plantId, days: { sentOn: optional('Verbrauchsinformation gesendet', 'Sie gilt als nicht mitgeteilt.') } },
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
    days: { agreedOn: step('Ratenvereinbarung', 'Diese Vereinbarung zählt nicht.'), createdOn: 'made', rates: { each: { dueOn: step('Rate fällig', 'Diese Rate zählt nicht.') } } },
  },
  tenantClaims: { page: RENTS, what: tenancyOf, owner: (c) => c.tenancyId, subject: (c) => tenancySubject(c.tenancyId), days: { date: step('Forderung', 'Diese Forderung zählt nicht.') } },
}
const COARSE = /^\d{4}(-(0[1-9]|1[0-2]))?$/

// ---------- Lesen ----------

type Loose = Record<string, unknown>
interface LooseRules { readonly [key: string]: Rule | Nested<LooseRules> }
type At = Pick<DayNote, 'what' | 'page' | 'owner' | 'subject'>
const isNested = (rule: Rule | Nested<LooseRules>): rule is Nested<LooseRules> => typeof rule === 'object' && 'each' in rule
const labelOf = (rule: DayRule, e: Loose): string => rule.field.replace(/\{(\w+)\}/, (_, key: string) => String(e[key] ?? ''))
const blank = (v: unknown): boolean => v === null || v === undefined || (typeof v === 'string' && v.trim() === '')
const fineDay = (v: unknown, rule: DayRule): boolean =>
  isCalendarDay(v) || (rule.without === 'null' && v === null) || (rule.without === 'unset' && (v === null || v === undefined)) || (rule.without === 'null' && v === undefined) ||
  (rule.coarse === true && typeof v === 'string' && COARSE.test(v))

function fine(e: Loose, days: LooseRules): boolean {
  for (const key in days) {
    const rule = days[key]
    if (rule === undefined || rule === 'month' || rule === 'made') continue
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
    if (rule === undefined || rule === 'month' || rule === 'made' || isNested(rule)) continue
    const stored = e[key]
    if (fineDay(stored, rule)) continue
    if (blank(stored) && (rule.without === 'null' || rule.without === 'unset')) { put(next, key, rule.without === 'null' ? null : undefined); continue }
    const read = readDay(stored)
    if (read === null && rule.without === 'keep') continue
    found.push({ stored: String(stored ?? ''), read, consequence: read === null ? rule.then : '', ...at, field: `${labelOf(rule, e)}${detail}`, ...(read === null && rule.harmless ? { harmless: true as const } : {}) })
    if (read !== null) put(next, key, read)
    else if (rule.without === 'entry') { notes.push(...found); return null }
    else put(next, key, rule.without === 'null' ? null : undefined)
  }
  notes.push(...found)
  for (const key of Object.keys(days)) {
    const rule = days[key]
    const value = e[key]
    if (rule === undefined || rule === 'month' || rule === 'made' || !isNested(rule)) continue
    if (Array.isArray(value)) {
      const list: unknown[] = value
      const entries = list.flatMap((inner, i) => {
        if (typeof inner !== 'object' || inner === null) return [inner]
        const entry = inner as Loose
        const from = rule.first === undefined ? undefined : next[rule.first]
        // Ohne Tag steht die Stufe vorn, und die erste gilt ab Einzug; ebenso die einzige
        if (isCalendarDay(from) && readDay(entry.from) === null && (list.length === 1 || (i === 0 && blank(entry.from)))) {
          const label = rule.each.from
          notes.push({ stored: String(entry.from ?? ''), read: from, consequence: '', ...at, field: typeof label === 'object' && 'field' in label ? labelOf(label, entry) : key })
          return [{ ...entry, from }]
        }
        return cleaned(entry, rule.each, at, notes) ?? []
      })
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
      const next = cleaned(e, days, at, notes, details[key]?.(e))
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
