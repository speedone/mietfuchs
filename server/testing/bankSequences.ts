// Auszüge aus denselben Umsätzen in allen Formaten, als Dateitext durch die echten Leser, und ein Bestand, der mehrere davon
// nacheinander einliest (#1512). Für invariant-kontoauszug-folgen.test.ts.
import assert from 'node:assert/strict'
import { readCamt } from '../src/bank/camt.ts'
import { readMt940 } from '../src/bank/mt940.ts'
import { readBankTable } from '../src/bank/table.ts'
import { planBankImport, type ImportDecision, type ImportPlan } from '../src/bank/importPlan.ts'
import { fingerprintOf, type BankEntry, type BankReadResult } from '../src/bank/statement.ts'
import type { BankStock } from '../src/bank/model.ts'

export const OWN = 'DE89370400440532013000'
const PEOPLE = { 1: ['Erika Beispiel', 'DE02120300000000202051'], 2: ['Max Muster', 'DE44500105175407324931'] } as const
type Who = 1 | 2
type Part = { cents: number; who: Who; purpose: string }
// `payout`: Auszahlung an den Mieter; `card`: Laden ohne IBAN; `bare`: Abhebung ohne Namen und IBAN; `batch`: Rückgaben in einer Summe
export type Booking = { id: number; day: string; ref: string | null } & (
  | { kind: 'rent' | 'return' | 'payout' | 'shop' | 'card' | 'bare'; cents: number; who: Who; purpose: string }
  | { kind: 'batch'; parts: readonly Part[] })
export type Source = 'camt.052' | 'camt.053' | 'MT940' | 'CSV'
// Was die Bank vom eigenen Konto nennt: Namen und IBAN, nur den Namen, nichts
export type OwnSide = 'full' | 'name' | 'none'
export type StatementFile = { source: Source; from: string; to: string; opening: number; items: readonly Booking[]; sumOnly: boolean; sha: string }

export const centsOf = (x: Booking): number => (x.kind === 'batch' ? -x.parts.reduce((sum, p) => sum + p.cents, 0) : x.kind === 'rent' ? x.cents : -x.cents)
const partyOf = (x: Booking): readonly [string | null, string | null] => {
  if (x.kind === 'batch' || x.kind === 'bare') return [null, null]
  return x.kind === 'shop' ? ['Laden', 'DE75512108001245126199'] : x.kind === 'card' ? ['Laden', null] : PEOPLE[x.who]
}
const isBack = (x: Booking): boolean => x.kind === 'return' || x.kind === 'batch'
const purposeOf = (x: Booking): string => (x.kind === 'batch' ? '' : x.purpose)
const RETURN_CODE = '<BkTxCd><Prtry><Cd>NRTI+109++901</Cd></Prtry></BkTxCd>'

function camtOf(own: OwnSide, sumOnly: boolean): (x: Booking) => string {
  const side = (role: 'Dbtr' | 'Cdtr', [name, iban]: readonly [string | null, string | null]) =>
    (name || iban ? `<${role}>${name ? `<Nm>${name}</Nm>` : ''}</${role}>` : '') + (iban ? `<${role}Acct><Id><IBAN>${iban}</IBAN></Id></${role}Acct>` : '')
  const me = [own === 'none' ? null : 'Vermieter', own === 'full' ? OWN : null] as const
  // Bei einer Rückgabe bleiben die Rollen der ursprünglichen Zahlung: Der Mieter ist der Zahler
  const details = (tenantPays: boolean, party: readonly [string | null, string | null], purpose: string, amount: string) =>
    `<TxDtls>${amount}<RltdPties>${tenantPays ? side('Dbtr', party) + side('Cdtr', me) : side('Dbtr', me) + side('Cdtr', party)}</RltdPties><RmtInf><Ustrd>${purpose}</Ustrd></RmtInf></TxDtls>`
  return (x) => {
    const inside = x.kind !== 'batch' ? details(x.kind === 'rent' || x.kind === 'return', partyOf(x), x.purpose, '')
      : `<Btch><NbOfTxs>${x.parts.length}</NbOfTxs></Btch>${sumOnly ? '' : x.parts.map((p) => details(true, PEOPLE[p.who], p.purpose, `<AmtDtls><TxAmt><Amt Ccy="EUR">${(p.cents / 100).toFixed(2)}</Amt></TxAmt></AmtDtls>${RETURN_CODE}`)).join('')}`
    return `<Ntry><Amt Ccy="EUR">${(Math.abs(centsOf(x)) / 100).toFixed(2)}</Amt><CdtDbtInd>${centsOf(x) > 0 ? 'CRDT' : 'DBIT'}</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>${x.day}</Dt></BookgDt>${x.ref ? `<AcctSvcrRef>${x.ref}</AcctSvcrRef>` : ''}${isBack(x) ? RETURN_CODE : ''}<NtryDtls>${inside}</NtryDtls></Ntry>`
  }
}

export function readFile(f: StatementFile, own: OwnSide): BankReadResult {
  const closing = f.opening + f.items.reduce((sum, x) => sum + centsOf(x), 0)
  if (f.source === 'camt.052' || f.source === 'camt.053') {
    const [root, item] = f.source === 'camt.053' ? ['BkToCstmrStmt', 'Stmt'] : ['BkToCstmrAcctRpt', 'Rpt']
    const bal = (code: string, cents: number) => `<Bal><Tp><CdOrPrtry><Cd>${code}</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">${(cents / 100).toFixed(2)}</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>${f.to}</Dt></Dt></Bal>`
    return readCamt(`<Document xmlns="urn:iso:std:iso:20022:tech:xsd:${f.source}.001.02"><${root}><${item}><Id>${f.sha}</Id><CreDtTm>2025-06-30T23:00:00</CreDtTm><FrToDt><FrDtTm>${f.from}T00:00:00</FrDtTm><ToDtTm>${f.to}T00:00:00</ToDtTm></FrToDt><Acct><Id><IBAN>${OWN}</IBAN></Id></Acct>${f.source === 'camt.053' ? bal('OPBD', f.opening) + bal('CLBD', closing) : ''}${f.items.map(camtOf(own, f.sumOnly)).join('')}</${item}></${root}></Document>`)
  }
  const comma = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')
  if (f.source === 'MT940') {
    const short = (day: string) => day.slice(2).replaceAll('-', '')
    return readMt940([':20:X', `:25:${OWN}`, ':28C:1/1', `:60F:C${short(f.from)}EUR${comma(f.opening)}`, ...f.items.flatMap((x) => {
      const [name, iban] = partyOf(x)
      const [key, text] = isBack(x) ? ['NRTI', '109?00RUECKLASTSCHRIFT'] : x.kind === 'rent' ? ['NTRF', '166?00GUTSCHRIFT'] : ['NTRF', '116?00UEBERWEISUNG']
      return [`:61:${short(x.day)}${short(x.day).slice(2)}${centsOf(x) > 0 ? 'C' : 'D'}${comma(Math.abs(centsOf(x)))}${key}NONREF${x.ref ? `//${x.ref}` : ''}`, `:86:${text}?20SVWZ+${purposeOf(x)}${iban ? `?31${iban}` : ''}${name ? `?32${name}` : ''}`]
    }), `:62F:C${short(f.to)}EUR${comma(closing)}`].join('\n'))
  }
  const german = (day: string) => day.split('-').reverse().join('.')
  let balance = f.opening
  const rows = f.items.map((x) => {
    balance += centsOf(x)
    return [german(x.day), german(x.day), isBack(x) ? 'RÜCKLASTSCHRIFT' : x.kind === 'rent' ? 'GUTSCHRIFT' : 'UEBERWEISUNG', purposeOf(x), ...partyOf(x).map((v) => v ?? ''), comma(centsOf(x)), 'EUR', OWN, ...(f.sumOnly ? [] : [comma(balance)])].join(';')
  })
  const table = readBankTable(Buffer.from(`Buchungstag;Valuta;Buchungstext;Verwendungszweck;Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;Betrag;Währung;Auftragskonto${f.sumOnly ? '' : ';Saldo nach Buchung'}\n${rows.join('\n')}\n`),
    { values: { allCredits: 'yes', ...Object.fromEntries(f.items.map((x) => [`complete:${x.day}`, 'yes'])) } }, { accounts: [], today: '2025-07-01' })
  assert.ok('read' in table && table.read)
  return table.read
}

const mapEntries = (r: BankReadResult, change: (e: BankEntry) => BankEntry): BankReadResult => ({ ...r, statements: r.statements.map((s) => ({ ...s, entries: s.entries.map(change) })) })
// So gelesen wie in 0.29.0: Gegenseite, Kennzeichen und Fingerabdruck von damals
export const readBy029 = (r: BankReadResult): BankReadResult => mapEntries(r, ({ formerParty, ...e }) => {
  const old = { ...e, reversal: false, ...(formerParty ? { counterpartyName: formerParty.name, counterpartyIban: formerParty.iban } : {}) }
  return { ...old, fingerprint: fingerprintOf(old) }
})
// Ohne alles, woran der Import eine Rückgabe erkennt; die Gegenseite bleibt die heutige
export const withoutReturns = (r: BankReadResult): BankReadResult => mapEntries(r, ({ formerParty: _, ...e }) => ({ ...e, reversal: false }))

export const emptyStock = (kind: 'mixed' | 'rental'): BankStock => ({
  accounts: [{ id: 'konto', iban: OWN, otherId: null, label: 'Girokonto', kind, rentalConfirmedAt: kind === 'rental' ? '2025-01-01T00:00:00Z' : null }],
  imports: [], days: [], transactions: [], links: [], openLines: [], payers: [], ownIbans: [],
  tenancyIbans: [{ tenancyId: 't1', iban: PEOPLE[1][1] }, { tenancyId: 't2', iban: PEOPLE[2][1] }],
})
export function planFile(r: BankReadResult, s: BankStock, decisions: readonly ImportDecision[], sha: string, step: number): ImportPlan {
  let n = 0
  return planBankImport(r, s, decisions, { sha256: sha, name: sha }, () => `${step}-${++n}`, '2025-07-01T08:00:00Z')
}
// Wie db/bank.ts den Plan schreibt; `version`: mit welcher Fassung der Import gespeichert ist
export function applyPlan(s: BankStock, { writes: w }: ImportPlan, version?: number): BankStock {
  const days = s.days.map((d) => ({ ...d }))
  for (const d of w.days) {
    const has = days.find((x) => x.date === d.date && x.importId === d.importId)
    if (!has) days.push({ ...d })
    else Object.assign(has, { entryCount: has.entryCount + d.entryCount, creditCents: has.creditCents + d.creditCents, debitCents: has.debitCents + d.debitCents })
  }
  return {
    ...s, days, imports: [...s.imports, ...w.imports.map((i) => ({ ...i, fingerprintVersion: version ?? i.fingerprintVersion }))], transactions: [...s.transactions, ...w.transactions],
    openLines: [...(s.openLines ?? []).filter((o) => !w.openLines.removeIds.includes(o.id)), ...w.openLines.add],
  }
}
export const undoImport = (s: BankStock, id: string): BankStock => ({
  ...s, imports: s.imports.filter((i) => i.id !== id), days: s.days.filter((d) => d.importId !== id), transactions: s.transactions.filter((t) => t.importId !== id),
  openLines: (s.openLines ?? []).filter((o) => o.importId !== id).map((o) => (o.sameAsImportId === id ? { ...o, sameAsImportId: null } : o)),
})

// Je Zahlung ein Schlüssel; ein Sammler zählt einmal, ob als Summe oder in Posten
export const lookOf = (x: Booking): string => `${x.day}|${centsOf(x)}|${purposeOf(x)}`
export function countOf(looks: readonly string[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const l of looks) out.set(l, (out.get(l) ?? 0) + 1)
  return out
}
export function paymentsIn(s: BankStock): Map<string, number> {
  const out = new Map<string, number>()
  for (const t of s.transactions) {
    const look = t.batchTotalCents === null ? `${t.bookingDate}|${t.amountCents}|${t.purpose}` : `${t.bookingDate}|${t.batchTotalCents}|`
    out.set(look, (out.get(look) ?? 0) + 1 / (t.batchParts ?? 1))
  }
  return new Map([...out].map(([k, n]) => [k, Math.round(n)]))
}
