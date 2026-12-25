// Abgeschlossene Jahre gegen die heutige Berechnung (#56, Teil 1). Der eingefrorene Stand ist das,
// was der Mieter bekommen hat, und bleibt unberührt. Diese Datei sagt nur, ob die heutige
// Rechnung je Mieter einen anderen Saldo ergäbe, und in welche Richtung. Warum, sagt sie nicht:
// Eine Abweichung entsteht aus einer Korrektur an Mietfuchs ebenso wie aus einer Eingabe, die nach
// dem Abschluss geändert wurde, und beides sieht an den Zahlen gleich aus.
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
type Current = { statements: readonly CurrentSaldo[], legalBasis?: { values?: readonly AppliedValue[] } }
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
export function compareWithFrozen(frozen: unknown, currentOrCompute: Current | (() => Current), deadline: string, today: string, invoiceNumbers?: ReadonlyMap<string, string>, supplements?: ReadonlyMap<string, number>): SettlementComparison {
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
    })
  }
  return { comparable: true, deviations, valueChanges: valueChanges(readValues(frozen), current.legalBasis?.values ?? []), deadline, deadlinePassed }
}
