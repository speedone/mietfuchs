// Abgeschlossene Jahre gegen die heutige Berechnung (#56, Teil 1). Der eingefrorene Stand ist das,
// was der Mieter bekommen hat, und bleibt unberührt. Diese Datei sagt nur, ob die heutige
// Rechnung je Mieter einen anderen Saldo ergäbe, und in welche Richtung. Warum, sagt sie nicht:
// Eine Abweichung entsteht aus einer Korrektur an Mietfuchs ebenso wie aus einer Eingabe, die nach
// dem Abschluss geändert wurde, und beides sieht an den Zahlen gleich aus. Den Grund ergänzt
// `withCause` (deviationCause.ts, #1373) aus dem Verlauf; hier steht nur, was allein gerundet ist.
//
// Der eingefrorene Stand ist `unknown`: Er stammt womöglich aus einer früheren Version. Lässt er
// sich nicht lesen, ist das Ergebnis „nicht vergleichbar“ und nicht „keine Abweichung“, denn das
// zweite wäre eine Auskunft, die niemand geprüft hat.

import type { AppliedValue, LawValueChange, SettlementComparison, SettlementDeviation } from '../../shared/types.ts'
import { LAW_PARAMS } from '../../shared/law/params.ts'
import { frozenCheckOnly } from '../../shared/law/register.ts'
import { openFrozen } from './frozenStand.ts'

// `vat`: netto und Steuer im Saldo, nur mit Umsatzsteuer (`charge.balance`); `invoiceNumber` die Nummer der Rechnung.
type Saldo = { tenancyId: string, tenantName: string, unitName: string, balanceCents: number, vat?: { netCents: number, vatCents: number }, invoiceNumber?: string }
type CurrentSaldo = { tenancyId: string, tenantName: string, unitName: string, balanceCents: number, charge?: { balance: { netCents: number, vatCents: number } } }
type RoundingRow = { costItemId: string, totalCents: number, shareCents: number, labor35aCents?: number }
type LandlordSide = { rows: readonly { costItemId: string, landlordParts?: readonly { reason: string }[] }[] }
type Current = { statements: readonly (CurrentSaldo & { prepaymentCents?: number, rows?: readonly RoundingRow[] })[], landlord?: LandlordSide, legalBasis?: { values?: readonly AppliedValue[] } }
type FrozenValue = { id: string, title: string, text: string, value: unknown, validFrom: string | undefined, checkOnly: boolean | undefined }

// Die eingefrorenen Rechtswerte (Heizung PR 1). Fehlt das Feld, wurde vor 0.11.0 abgeschlossen;
// dann gibt es nichts zu vergleichen. Ein Eintrag, der sich nicht lesen lässt, fällt weg, statt
// eine Änderung zu behaupten.
function readValues(raw: unknown): FrozenValue[] {
  const value = openFrozen(raw)
  if (value === null) return []
  const basis = Reflect.get(value, 'legalBasis')
  if (basis === null || typeof basis !== 'object') return []
  const values = Reflect.get(basis, 'values')
  if (!Array.isArray(values)) return []
  return values.flatMap((v): FrozenValue[] => {
    if (v === null || typeof v !== 'object') return []
    const id = Reflect.get(v, 'id')
    const title = Reflect.get(v, 'title')
    const text = Reflect.get(v, 'text')
    const validFrom = Reflect.get(v, 'validFrom')
    const checkOnly = Reflect.get(v, 'checkOnly')
    return typeof id === 'string' && typeof title === 'string' && typeof text === 'string'
      ? [{ id, title, text, value: Reflect.get(v, 'value'), validFrom: typeof validFrom === 'string' ? validFrom : undefined, checkOnly: typeof checkOnly === 'boolean' ? checkOnly : undefined }]
      : []
  })
}

// Nur Werte, die auf beiden Seiten stehen und verschieden sind. Ein Wert, den nur eine Seite
// benutzt, ist eine Folge geänderter Daten und keine Änderung des Rechts. Zugeordnet wird je
// Fassung, also nach Kennung und Beginn: Ein Zeitraum über eine Grenze benutzt zwei Fassungen
// desselben Werts, und die zweite eingefrorene ist nicht mit der ersten heutigen zu vergleichen
// (Durchsicht von #221, M1).
function valueChanges(frozen: FrozenValue[], current: readonly AppliedValue[]): LawValueChange[] {
  return frozen.flatMap((f) => {
    const now = current.find((c) => c.id === f.id && c.validFrom === f.validFrom)
    if (!now || JSON.stringify(now.value) === JSON.stringify(f.value)) return []
    // Am eingefrorenen Eintrag, sonst nach der Art des Parameters (ein alter Stand des Regelsatzes: Prüfwert).
    const checkOnly = frozenCheckOnly(f, LAW_PARAMS.find((p) => p.id === f.id))
    return [{ id: f.id, title: f.title, frozenText: f.text, currentText: now.text, ...(checkOnly ? { checkOnly: true as const } : {}) }]
  })
}

// Eine Position eines Mieters, soweit sie für „nur gerundet“ zählt (#1373)
export type RoundedPart = { totalCents: number, shareCents: number, laborCents: number, laborKind?: string }
// Nur gerundet: dieselben Kosten hinter jeder Position, und weder an einer Position noch insgesamt mehr als ein Cent Unterschied,
// beim Anteil wie beim Lohnanteil nach § 35a EStG. Verschiebt sich zwischen zwei Positionen mehr, ist es kein Runden, auch wenn
// der Saldo gleich bleibt. `agreed` (`agreedItems`): An diesen Positionen zählt der eine Cent nicht zur Summe, denn seit #1547 ist er an jeder für sich
// möglich. Für alle übrigen bleibt es bei einem Cent zusammen.
export function onlyRounded(was: ReadonlyMap<string, RoundedPart>, is: ReadonlyMap<string, RoundedPart>, agreed: ReadonlySet<string> = new Set()): boolean {
  let total = 0
  for (const id of new Set([...was.keys(), ...is.keys()])) {
    const a = was.get(id)
    const b = is.get(id)
    const share = (b?.shareCents ?? 0) - (a?.shareCents ?? 0)
    const labor = (b?.laborCents ?? 0) - (a?.laborCents ?? 0)
    if (![a?.shareCents, b?.shareCents, a?.laborCents, b?.laborCents].some(Boolean)) continue
    if ((a?.totalCents ?? 0) !== (b?.totalCents ?? 0) || Math.abs(share) > 1 || Math.abs(labor) > 1) return false
    if ((a?.laborCents || b?.laborCents) && a?.laborKind !== b?.laborKind) return false
    if (!agreed.has(id)) total += share
  }
  return Math.abs(total) <= 1
}

// Positionen, die heute bei einem Mieter nicht vereinbart sind: Seit #1547 sind die Anteile der übrigen dort gerundet wie ohne den Eintrag.
export const agreedItems = (landlord: LandlordSide | undefined): ReadonlySet<string> =>
  new Set((landlord?.rows ?? []).filter((r) => (r.landlordParts ?? []).some((p) => p.reason === 'notAgreed')).map((r) => r.costItemId))

// Was hinter dem Saldo eines Mieters steht: Vorauszahlung und Positionen. Null, wenn der Stand es nicht nennt.
type Basis = { prepaymentCents: number, parts: Map<string, RoundedPart> }
const basisOf = (st: unknown, billed?: ReadonlyMap<string, RoundedPart>): Basis | null => {
  const rows: unknown = st !== null && typeof st === 'object' ? Reflect.get(st, 'rows') : null
  const prepayment: unknown = st !== null && typeof st === 'object' ? Reflect.get(st, 'prepaymentCents') : null
  if (!Array.isArray(rows) || typeof prepayment !== 'number') return null
  const parts = new Map<string, RoundedPart>()
  for (const r of rows as unknown[]) {
    if (r === null || typeof r !== 'object') return null
    const [id, totalCents, shareCents]: unknown[] = ['costItemId', 'totalCents', 'shareCents'].map((k): unknown => Reflect.get(r, k))
    const [labor, kind]: unknown[] = ['labor35aCents', 'labor35aKind'].map((k): unknown => Reflect.get(r, k))
    if (typeof id !== 'string' || typeof totalCents !== 'number' || typeof shareCents !== 'number') return null
    parts.set(id, { totalCents, shareCents, laborCents: typeof labor === 'number' ? labor : 0, ...(typeof kind === 'string' ? { laborKind: kind } : {}) })
  }
  for (const [id, part] of billed ?? []) parts.set(id, part)
  return { prepaymentCents: prepayment, parts }
}
export const frozenBases = (raw: unknown, billed?: BilledParts): Map<string, Basis | null> => {
  const list: unknown = Reflect.get(openFrozen(raw) ?? {}, 'statements')
  return new Map(Array.isArray(list) ? list.map((st: unknown) => { const id = String(st !== null && typeof st === 'object' ? Reflect.get(st, 'tenancyId') : ''); return [id, basisOf(st, billed?.get(id))] }) : [])
}
// Je Mietverhältnis die Positionen, wie eine Nachberechnung sie zuletzt berechnet hat (Anteil 0: entfallen)
export type BilledParts = ReadonlyMap<string, ReadonlyMap<string, RoundedPart>>

function readStatements(raw: unknown): Saldo[] | null {
  const value = openFrozen(raw)
  if (value === null) return null
  const statements = Reflect.get(value, 'statements')
  if (!Array.isArray(statements)) return null
  const out: Saldo[] = []
  for (const st of statements) {
    if (st === null || typeof st !== 'object') return null
    const tenancyId = Reflect.get(st, 'tenancyId')
    const balanceCents = Reflect.get(st, 'balanceCents')
    if (typeof tenancyId !== 'string' || typeof balanceCents !== 'number' || !Number.isFinite(balanceCents)) return null
    const tenantName = Reflect.get(st, 'tenantName')
    const unitName = Reflect.get(st, 'unitName')
    // Format 2 (#316): Steuer im Saldo und Rechnungsnummer, nur wenn lesbar; sonst wie ein Stand ohne Umsatzsteuer.
    const charge: unknown = Reflect.get(st, 'charge')
    const balance: unknown = charge !== null && typeof charge === 'object' ? Reflect.get(charge, 'balance') : null
    const net: unknown = balance !== null && typeof balance === 'object' ? Reflect.get(balance, 'netCents') : null
    const vat: unknown = balance !== null && typeof balance === 'object' ? Reflect.get(balance, 'vatCents') : null
    const invoice: unknown = Reflect.get(st, 'invoice')
    const number: unknown = invoice !== null && typeof invoice === 'object' ? Reflect.get(invoice, 'number') : null
    out.push({
      tenancyId, balanceCents, tenantName: typeof tenantName === 'string' ? tenantName : '', unitName: typeof unitName === 'string' ? unitName : '',
      ...(typeof net === 'number' && typeof vat === 'number' && Number.isSafeInteger(net) && Number.isSafeInteger(vat) ? { vat: { netCents: net, vatCents: vat } } : {}),
      ...(typeof number === 'string' && number !== '' ? { invoiceNumber: number } : {}),
    })
  }
  return out
}

// `deadline` ist das Ende der Frist nach § 556 Abs. 3 BGB für den Zeitraum der Abrechnung
// (`settlementDeadline`, #208), `today` der heutige Tag als JJJJ-MM-TT; beide hineingereicht, damit
// der Test nicht vom Kalender abhängt.
// `current` darf auch eine Funktion sein, die rechnet: Scheitert die heutige Berechnung, bleibt der
// eingefrorene Stand trotzdem lesbar, und das Ergebnis heißt „nicht vergleichbar“.
// `invoiceNumbers` (D3): je Mieter die geltende Rechnung aus dem Archiv; sie geht der Nummer im Stand vor (eine nach dem
// Abschluss ausgestellte steht nicht darin).
export function compareWithFrozen(frozen: unknown, currentOrCompute: Current | (() => Current), deadline: string, today: string, invoiceNumbers?: ReadonlyMap<string, string>, supplements?: ReadonlyMap<string, number>, billedParts?: BilledParts): SettlementComparison {
  const deadlinePassed = today > deadline
  // #1021: Eine Nachberechnung hat den Saldo schon fortgeschrieben; verglichen wird mit beidem zusammen.
  const before = readStatements(frozen)?.map((s) => ({ ...s, balanceCents: s.balanceCents + (supplements?.get(s.tenancyId) ?? 0) }))
  if (!before) return { comparable: false, deviations: [], valueChanges: [], deadline, deadlinePassed }
  let current: Current
  try {
    current = typeof currentOrCompute === 'function' ? currentOrCompute() : currentOrCompute
  } catch {
    return { comparable: false, deviations: [], valueChanges: [], deadline, deadlinePassed }
  }
  const now = new Map(current.statements.map((s): [string, Saldo] => [s.tenancyId, {
    tenancyId: s.tenancyId, tenantName: s.tenantName, unitName: s.unitName, balanceCents: s.balanceCents,
    ...(s.charge ? { vat: { netCents: s.charge.balance.netCents, vatCents: s.charge.balance.vatCents } } : {}),
  }]))
  const then = new Map(before.map((s) => [s.tenancyId, s]))
  const bases = frozenBases(frozen, billedParts)
  const currentBases = new Map(current.statements.map((s) => [s.tenancyId, basisOf(s)]))
  const agreed = agreedItems(current.landlord)
  const ids = [...new Set([...then.keys(), ...now.keys()])]
  const deviations: SettlementDeviation[] = []
  for (const id of ids) {
    const a = then.get(id)
    const b = now.get(id)
    const difference = (b?.balanceCents ?? 0) - (a?.balanceCents ?? 0)
    // Umsatzsteuer (#316): Ohne Steuer auf einer Seite gilt der Saldo als netto (wie `chargeOf`).
    const vat = a && b && (a.vat || b.vat)
      ? { frozenNetCents: a.vat?.netCents ?? a.balanceCents, frozenVatCents: a.vat?.vatCents ?? 0, currentNetCents: b.vat?.netCents ?? b.balanceCents, currentVatCents: b.vat?.vatCents ?? 0 }
      : null
    if (a && b && difference === 0 && (vat === null || vat.frozenVatCents === vat.currentVatCents)) continue
    if (!a && !b) continue
    const who = b ?? a
    if (!who) continue
    const basis = bases.get(id) ?? null
    const nowBasis = currentBases.get(id) ?? null
    // Ein Cent insgesamt, dazu je einer an den Positionen, die ein anderer nicht vereinbart hat (#1547).
    const cents = 1 + [...nowBasis?.parts ?? []].filter(([key, p]) => agreed.has(key) && p.shareCents !== basis?.parts.get(key)?.shareCents).length
    const rounding = a !== undefined && b !== undefined && Math.abs(difference) <= cents && (vat === null || Math.abs(vat.frozenVatCents - vat.currentVatCents) <= 1) &&
      basis !== null && nowBasis !== null && basis.prepaymentCents === nowBasis.prepaymentCents && onlyRounded(basis.parts, nowBasis.parts, agreed)
    deviations.push({
      tenancyId: id,
      tenantName: who.tenantName,
      unitName: who.unitName,
      frozenBalanceCents: a ? a.balanceCents : null,
      currentBalanceCents: b ? b.balanceCents : null,
      differenceCents: difference,
      direction: !a ? 'added' : !b ? 'removed' : difference > 0 ? 'tenant' : 'landlord',
      ...(vat ? { vat } : {}),
      ...(a && (invoiceNumbers?.get(id) ?? a.invoiceNumber) ? { invoiceNumber: invoiceNumbers?.get(id) ?? a.invoiceNumber } : {}),
      ...(rounding ? { rounding: true as const } : {}),
    })
  }
  return { comparable: true, deviations, valueChanges: valueChanges(readValues(frozen), current.legalBasis?.values ?? []), deadline, deadlinePassed }
}
