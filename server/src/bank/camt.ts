// Kontoauszüge im Format camt.05x lesen (#188).
//
// Eine reine Funktion: Datei hinein, Umsätze heraus, ohne Datenbank und ohne Zuordnung. Gelesen
// werden camt.053 (Tagesauszug), camt.052 (Umsätze im Laufe des Tages) und camt.054
// (Einzelnachricht), in allen Fassungen von 001.02 bis 001.08; die Umsätze stehen in allen drei
// in derselben Gestalt (`Ntry`). Hochgeladene Dateien und ZIP-Archive nimmt read.ts entgegen.
//
// Grundsätze:
// - **Ein Umsatz ist keine Zahlung.** Hier entsteht nur, was auf dem Konto steht; ob und wem es
//   als Mietzahlung zugeordnet wird, entscheidet später der Vermieter.
// - **Nur Gebuchtes.** Vorgemerkte Umsätze (`PDNG`) können sich noch ändern oder verschwinden
//   und werden nur gezählt.
// - **Nichts wird geraten.** Ein Betrag, der sich nicht centgenau lesen lässt, eine fremde
//   Währung ohne Eurobetrag der Bank (#1387) oder ein fehlendes Buchungsdatum ergibt einen Befund, und der Umsatz fehlt. Ein
//   Umsatz, der still falsch übernommen wird, landet im Mietkonto und in der Steuer.
// - **Geld in Cent, ohne Gleitkomma.** Der Betrag wird als Zeichenkette gelesen und zerlegt.
// - **Ob ein Umsatz schon bekannt ist, entscheidet der Parser nicht.** Er liefert dafür nur
//   Fakten, die von der Datei unabhängig sind: den Fingerabdruck aus den Angaben der Buchung, die
//   Referenz der Bank und bei einer zerlegten Sammelbuchung deren Referenz und Summe. Jede Regel,
//   die allein aus einer Datei einen Schlüssel macht, scheitert an echten Auszügen in eine der
//   beiden Richtungen: Banken zählen ihre Referenz je Tag neu (verschiedene Buchungen, gleiche
//   Referenz), camt.052 trägt sie oft nicht, wo camt.053 sie trägt (gleiche Buchung, verschiedene
//   Angaben), und ein Bericht über die neuen Umsätze seit dem letzten Abruf kann eine zweite
//   gleiche Zahlung enthalten, die kein Doppel ist. Entscheiden kann das nur der Import gegen den
//   Bestand, und wo es offen bleibt, der Vermieter: Ein Umsatz wird nie still als Doppel verworfen.

import { isCalendarDay } from '../../../shared/calendarDay.ts'
import { isReturnBookingText, isReturnProprietary, isReturnSubFamily } from './returns.ts'
import { all, at, decodeXml, isNode, list, makeParser, refuseUnsafe, text } from '../xml.ts'
import {
  addBookings, checkBalance, clip, clipEntry, clipOrNull, decimalToCents, fingerprintOf, foreignAccountText, ibanOrNull, normalizeIban, problemOnly, squash, TEXT_LIMITS,
  type BankBatch, type BankEntry, type BankProblem, type BankReadResult, type BankStatement, type ForeignBooking, type ReadBooking,
} from './statement.ts'

// Diese Angaben sagen „keine Referenz“, obwohl ein Wert dasteht.
const NO_REFERENCE = new Set(['NONREF', 'NOTPROVIDED', 'NOT PROVIDED', 'NONE', ''])

const DOCUMENT_KINDS = [
  { root: 'BkToCstmrStmt', item: 'Stmt', kind: 'camt.053' },
  { root: 'BkToCstmrAcctRpt', item: 'Rpt', kind: 'camt.052' },
  { root: 'BkToCstmrDbtCdtNtfctn', item: 'Ntfctn', kind: 'camt.054' },
] as const

// Der Parser und die kleinen Leser stehen in ../xml.ts (gemeinsam mit der E-Rechnung, #189).
const parser = makeParser({ keepPrefixes: false })

function iban(v: unknown): string | null {
  const s = text(v)
  return s ? normalizeIban(s) : null
}

function reference(v: unknown): string | null {
  const s = text(v)
  return s && !NO_REFERENCE.has(s.toUpperCase()) ? s : null
}

const berlinDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })

// Kalendertag aus `Dt` ('2025-03-03') oder `DtTm`. Ein Zeitpunkt mit Zeitzone ('…Z', '…+01:00')
// wird in den Tag in Deutschland umgerechnet, denn um 23:30 Uhr UTC ist dort schon der nächste
// Tag, und am 31.12. hinge daran das Jahr. Ohne Zeitzone gilt die Ortszeit der Bank, wie sie
// dasteht.
function civilDate(v: unknown): string | null {
  const date = text(at(v, 'Dt'))
  if (date) return isCalendarDay(date) ? date : null
  const stamp = text(at(v, 'DtTm'))
  if (!stamp) return null
  if (/(Z|[+-]\d{2}:\d{2})$/.test(stamp)) {
    const t = new Date(stamp)
    return Number.isNaN(t.getTime()) ? null : berlinDay.format(t)
  }
  const day = stamp.slice(0, 10)
  return isCalendarDay(day) ? day : null
}

const berlinTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })

// Beginnt ein Zeitpunkt `DtTm` um Mitternacht in Deutschland? Ohne Zeitpunkt oder ohne Uhrzeit gilt ja.
function startsAtMidnight(v: unknown): boolean {
  const stamp = text(at(v, 'DtTm'))
  if (!stamp || stamp.length <= 10) return true
  if (/(Z|[+-]\d{2}:\d{2})$/.test(stamp)) {
    const t = new Date(stamp)
    return Number.isNaN(t.getTime()) || berlinTime.format(t) === '00:00:00'
  }
  return /^\d{4}-\d{2}-\d{2}T00:00(:00(\.0+)?)?$/.test(stamp)
}

// '850.00' → 85000, '850' → 85000, '850.5' → 85050. Mehr als zwei Nachkommastellen nur, wenn
// sie Null sind: camt erlaubt fünf, ein Euro hat zwei, und gerundet wird hier nicht.
export const amountToCents = (raw: string): number | null => decimalToCents(raw, '.')

// ---------- ein Umsatz ----------

type EntryContext = { where: string, problems: BankProblem[], accountIban: string | null }

function signOf(indicator: unknown): 1 | -1 | null {
  const s = text(indicator)
  return s === 'CRDT' ? 1 : s === 'DBIT' ? -1 : null
}

// Der Zweck: die Zeilen von `Ustrd`, je Element ein Leerzeichen dazwischen, dahinter aus jedem `Strd` die Referenz
// des Empfängers und der Zusatztext (`AddtlRmtInf`, bis zu drei je Strd, #644). Der unstrukturierte Teil steht vorn,
// damit der Anfang, aus dem der Fingerabdruck entsteht, bei einem Zweck ohne Strd derselbe bleibt.
function purposeOf(tx: unknown, ntry: unknown): string {
  const lines = [
    ...all(tx, 'RmtInf', 'Ustrd'),
  ].map(text).filter((s): s is string => s !== null)
  if (lines.length) return squash(lines.join(' '))
  // Nur ohne Ustrd der strukturierte Zweck (#644): Hinter Ustrd angehängt änderte er den Fingerabdruck, und dieselbe
  // Buchung aus MT940 (nur SVWZ) wäre eine andere (Durchsicht).
  const structured = all(tx, 'RmtInf', 'Strd').flatMap((strd) => [...all(strd, 'CdtrRefInf', 'Ref'), ...all(strd, 'AddtlRmtInf')])
    .map(text).filter((s): s is string => s !== null)
  if (structured.length) return squash(structured.join(' '))
  const additional = text(at(tx, 'AddtlTxInf')) ?? text(at(ntry, 'AddtlNtryInf'))
  return additional ? squash(additional) : ''
}

// Den Namen führt camt.053.001.02 unmittelbar (`Dbtr/Nm`), ab .08 eine Ebene tiefer (`Dbtr/Pty/Nm`).
function partyName(parties: unknown, role: string): string | null {
  const name = text(at(parties, role, 'Nm')) ?? text(at(parties, role, 'Pty', 'Nm'))
  return name ? squash(name) : null
}

// Ist der Umsatz eine Rückgabe (#1512)? `RvslInd` setzt nicht jede Bank; der Geschäftsvorfall steht am Umsatz und am Posten, der
// des Postens geht vor (ein Sammler trägt mitunter seinen eigenen). Quelle der Kennungen: returns.ts.
const hasReversalFlag = (ntry: unknown): boolean => ['true', '1'].includes(text(at(ntry, 'RvslInd')) ?? '')
function isReturn(tx: unknown, ntry: unknown): boolean {
  if (hasReversalFlag(ntry) || at(tx, 'RtrInf') !== undefined) return true
  const code = at(tx, 'BkTxCd') ?? at(ntry, 'BkTxCd')
  const domain = at(code, 'Domn')
  return isReturnProprietary(text(at(code, 'Prtry', 'Cd')) ?? '')
    || isReturnSubFamily(text(at(domain, 'Cd')) ?? '', text(at(domain, 'Fmly', 'SubFmlyCd')) ?? '')
    || isReturnBookingText(text(at(ntry, 'AddtlNtryInf')) ?? '')
}

type Party = { name: string | null; iban: string | null; ultimate: string | null }
// Die Gegenseite ist bei einem Eingang der Zahler (Dbtr), bei einem Ausgang der Empfänger (Cdtr).
// Ein Storno und eine Rücklastschrift behalten die Rollen der ursprünglichen Zahlung: Bei einer
// zurückgegebenen Lastschrift bleibt der Mieter Dbtr, obwohl das Geld jetzt abfließt. Steht auf
// der gewählten Seite trotzdem das eigene Konto, ist es die andere.
// `otherSide`: ohne IBAN auf der gewählten Seite die andere nehmen
function counterpartyOf(tx: unknown, sign: 1 | -1, reversal: boolean, accountIban: string | null, otherSide = reversal): Party {
  const parties = at(tx, 'RltdPties')
  const read = (role: 'Dbtr' | 'Cdtr') => ({
    name: partyName(parties, role),
    iban: iban(at(parties, `${role}Acct`, 'Id', 'IBAN')),
    ultimate: partyName(parties, role === 'Dbtr' ? 'UltmtDbtr' : 'UltmtCdtr'),
  })
  const primary: 'Dbtr' | 'Cdtr' = (sign > 0) !== reversal ? 'Dbtr' : 'Cdtr'
  const chosen = read(primary)
  // Manche Bank nennt bei einer Rückgabe nur die IBAN der anderen Seite, das eigene Konto ohne (#1512)
  if (otherSide && chosen.iban === null) {
    const other = read(primary === 'Dbtr' ? 'Cdtr' : 'Dbtr')
    if (other.iban !== null && accountIban !== null && other.iban !== accountIban) return other
  }
  if (accountIban && chosen.iban === accountIban) {
    const other = read(primary === 'Dbtr' ? 'Cdtr' : 'Dbtr')
    if (other.iban && other.iban !== accountIban) return other
    // Nennen beide Seiten nur das eigene Konto (oder die andere gar keins), gibt es keine
    // erkennbare Gegenseite. Das eigene Konto als Gegenseite ließe den Vermieter als seinen
    // eigenen Zahler dastehen.
    return { name: null, iban: null, ultimate: chosen.ultimate }
  }
  return chosen
}

// Betrag eines Postens in einer Sammelbuchung: `Amt` ab .08, `AmtDtls/TxAmt/Amt` davor.
function txAmountOf(tx: unknown): { raw: string, currency: string | null } | null {
  const amt = at(tx, 'Amt') ?? at(tx, 'AmtDtls', 'TxAmt', 'Amt')
  const raw = text(amt)
  if (!raw) return null
  return { raw, currency: isNode(amt) ? text(amt['@Ccy']) : null }
}

// Spesen, die die Bank vom Posten abgezogen (Eingang) oder aufgeschlagen (Ausgang) hat, in Cent:
// die Summe (TtlChrgsAndTaxAmt), sonst die einzelnen Posten (Rcrd/Amt, in .02 Chrgs/Amt). Nur Euro
// zählt; ohne lesbare Spesen 0.
function chargesCentsOf(...nodes: unknown[]): number {
  for (const node of nodes) {
    for (const chrgs of all(node, 'Chrgs')) {
      const total = at(chrgs, 'TtlChrgsAndTaxAmt')
      const amounts = total !== undefined ? [total] : [...all(chrgs, 'Rcrd').map((r) => at(r, 'Amt')), at(chrgs, 'Amt')]
      let sum = 0
      for (const a of amounts) {
        const raw = text(a)
        const c = raw && isNode(a) && text(a['@Ccy']) === 'EUR' ? amountToCents(raw) : null
        if (c !== null) sum += c
      }
      if (sum > 0) return sum
    }
  }
  return 0
}

// Der Eurobetrag, den die Bank zu einer Buchung in fremder Währung selbst nennt (#1387): am Umsatz oder an jedem seiner Posten.
// Der Auftragsbetrag (`InstdAmt`) zählt nicht, er steht vor Umrechnung und Entgelt. Auch dieser Betrag gilt erst, wenn die Salden
// ihn bestätigen (`addBookings`): Manche Bank nennt ihn vor dem Entgelt.
function namedEuroCents(ntry: unknown): number | null {
  const euroOf = (...amounts: unknown[]): number | null => {
    const amt = amounts.find((a) => isNode(a) && text(a['@Ccy']) === 'EUR')
    const raw = text(amt)
    return raw ? amountToCents(raw) : null
  }
  const detailsOf = (node: unknown): unknown[] => [at(node, 'AmtDtls', 'TxAmt', 'Amt'), at(node, 'AmtDtls', 'CntrValAmt', 'Amt')]
  const own = euroOf(...detailsOf(ntry))
  if (own !== null) return own
  const sign = signOf(at(ntry, 'CdtDbtInd'))
  const parts = all(ntry, 'NtryDtls', 'TxDtls').map((tx) => ((signOf(at(tx, 'CdtDbtInd')) ?? sign) === sign ? euroOf(at(tx, 'Amt'), ...detailsOf(tx)) : null))
  return parts.length === 0 || parts.includes(null) ? null : parts.reduce<number>((sum, c) => sum + (c ?? 0), 0)
}

function readEntry(ntry: unknown, ctx: EntryContext): ReadBooking | null {
  const amt = at(ntry, 'Amt')
  const currency = isNode(amt) ? text(amt['@Ccy']) : null
  const raw = text(amt)
  const sign = signOf(at(ntry, 'CdtDbtInd'))
  const bookingDate = civilDate(at(ntry, 'BookgDt'))
  if (!raw || sign === null) {
    ctx.problems.push({ where: ctx.where, message: 'Betrag oder Richtung (Eingang/Ausgang) fehlt.' })
    return null
  }
  if (currency === null) {
    ctx.problems.push({ where: ctx.where, message: 'Der Umsatz ist in unbekannter Währung; Mietfuchs führt nur Euro.' })
    return null
  }
  const foreign: ForeignBooking | null = currency === 'EUR' || !bookingDate ? null : { date: bookingDate, outgoing: sign < 0, amount: raw, currency: clip(currency, 10) }
  const cents = foreign ? namedEuroCents(ntry) : amountToCents(raw)
  if (cents === null) {
    if (foreign) return { entries: [], foreign }
    ctx.problems.push({ where: ctx.where, message: `Der Betrag „${clip(raw, 40)}“ lässt sich nicht centgenau lesen.` })
    return null
  }
  if (!bookingDate) {
    ctx.problems.push({ where: ctx.where, message: 'Das Buchungsdatum fehlt oder ist unlesbar.' })
    return null
  }
  const valueDate = civilDate(at(ntry, 'ValDt'))
  const entryRef = reference(at(ntry, 'AcctSvcrRef'))
  const txs = all(ntry, 'NtryDtls', 'TxDtls')

  const one = (tx: unknown, amountCents: number, txSign: 1 | -1, bankReference: string | null, batch: BankBatch | null): BankEntry => {
    const reversal = isReturn(tx, ntry)
    const party = counterpartyOf(tx, txSign, reversal, ctx.accountIban)
    // Bis 0.29.0 zählte nur `RvslInd` als Rückgabe
    const former = reversal ? counterpartyOf(tx, txSign, hasReversalFlag(ntry), ctx.accountIban, false) : party
    const base = {
      bookingDate,
      amountCents,
      counterpartyIban: party.iban,
      purpose: purposeOf(tx, ntry),
    }
    return clipEntry({
      ...base,
      valueDate,
      counterpartyName: party.name,
      ultimatePartyName: party.ultimate,
      bankReference,
      endToEndId: reference(at(tx, 'Refs', 'EndToEndId')),
      reversal,
      bookingDateEstimated: false,
      batch,
      ...(former.iban !== party.iban || former.name !== party.name ? { formerParty: { name: former.name, iban: former.iban } } : {}),
      fingerprint: fingerprintOf(base),
    })
  }

  const booking = (entries: BankEntry[]): ReadBooking => (foreign ? { entries, foreign } : { entries })

  // Eine Sammelbuchung (mehrere Posten unter einem Umsatz) wird zerlegt, aber nur, wenn jeder
  // Posten einen lesbaren Euro-Betrag trägt und die Summe genau den Umsatz ergibt. Jeder Posten
  // trägt dann Referenz und Summe der Sammelbuchung, denn dieselbe Bank meldet sie in camt.052
  // mitunter als Summe und in camt.053 zerlegt; der Import erkennt sie so als dieselbe.
  if (txs.length > 1) {
    const parts: { tx: unknown, cents: number, sign: 1 | -1 }[] = []
    for (const tx of txs) {
      const a = txAmountOf(tx)
      const c = a && a.currency === 'EUR' ? amountToCents(a.raw) : null
      if (c === null) break
      const s = signOf(at(tx, 'CdtDbtInd')) ?? sign
      parts.push({ tx, cents: c * s, sign: s })
    }
    if (parts.length === txs.length && parts.reduce((a, p) => a + p.cents, 0) === cents * sign) {
      return booking(parts.map((p, i) => one(p.tx, p.cents, p.sign,
        reference(at(p.tx, 'Refs', 'AcctSvcrRef')),
        { reference: entryRef, totalCents: cents * sign, part: i + 1, parts: parts.length })))
    }
    ctx.problems.push({
      where: ctx.where,
      message: `Sammelbuchung mit ${txs.length} Posten, die sich nicht zum Umsatz addieren; sie wird als ein Umsatz übernommen.`,
    })
  }
  // Ein einzelner Posten ist nur dann der ganze Umsatz, wenn die Bank keine größere Sammelbuchung
  // ankündigt (`Btch/NbOfTxs`) und sein Betrag, falls er einen nennt, dem Umsatz entspricht. Sonst
  // ist es ein Ausschnitt einer Sammelbuchung: 2.400 € mit einem Posten über 800 € von einem Mieter
  // wären ein Umsatz über 2.400 € von ihm, und die Zuordnung schlüge ihm eine dreifache Miete vor.
  if (txs.length === 1) {
    const announced = Number(text(at(ntry, 'NtryDtls', 'Btch', 'NbOfTxs')) ?? '1')
    const a = txAmountOf(txs[0])
    const partCents = a && a.currency === 'EUR' ? amountToCents(a.raw) : null
    const partSign = signOf(at(txs[0], 'CdtDbtInd')) ?? sign
    // Bei einer Auslandsgutschrift nennt der Posten den Betrag vor Spesen, gebucht wird netto. Geht
    // der Unterschied genau in den Spesen auf, ist der Posten der ganze Umsatz.
    const charges = chargesCentsOf(txs[0], ntry)
    const afterCharges = partCents === null ? null : partCents - sign * charges
    const sameAmount = partCents !== null && partSign === sign && (partCents === cents || (charges > 0 && afterCharges === cents))
    // Bei fremder Währung kann der Posten sie statt des Eurobetrags nennen
    const mismatch = (a !== null && !sameAmount && !foreign) || (Number.isFinite(announced) && announced > 1)
    if (mismatch) {
      ctx.problems.push({
        where: ctx.where,
        message: 'Sammelbuchung, von der die Datei nur einen Teil der Posten nennt; sie wird als ein Umsatz ohne einzelne Gegenseite übernommen.',
      })
      return booking([one(undefined, cents * sign, sign, entryRef, null)])
    }
  }
  // Eine nicht zerlegte Sammelbuchung ist ein Umsatz ohne einzelne Gegenseite: Name, IBAN und Zweck
  // des ersten Postens zu nehmen, ließe den Fingerabdruck an der Reihenfolge der Posten hängen.
  return booking([one(txs.length > 1 ? undefined : txs[0], cents * sign, sign, entryRef ?? reference(at(txs[0], 'Refs', 'AcctSvcrRef')), null)])
}

// Saldo eines Auszugs nach Art: OPBD (Anfangssaldo), PRCD (Endsaldo des Vortags, gilt als
// Anfang), CLBD (Endsaldo). Einen Saldo, der sich nicht centgenau lesen lässt, gibt es nicht.
function balanceOf(item: unknown, codes: string[]): number | null {
  for (const bal of all(item, 'Bal')) {
    const code = text(at(bal, 'Tp', 'CdOrPrtry', 'Cd')) ?? text(at(bal, 'Tp', 'CdOrPrtry', 'Prtry'))
    if (!code || !codes.includes(code)) continue
    const raw = text(at(bal, 'Amt'))
    const sign = signOf(at(bal, 'CdtDbtInd'))
    const cents = raw ? amountToCents(raw) : null
    return cents === null || sign === null ? null : cents * sign
  }
  return null
}

// Steht ein Saldo der gesuchten Art im Auszug, lässt sich aber nicht lesen? Dann entfiele die
// Saldenprobe still; MT940 meldet denselben Fall.
function unreadableBalance(item: unknown, codes: string[]): boolean {
  const present = all(item, 'Bal').some((b) => codes.includes(text(at(b, 'Tp', 'CdOrPrtry', 'Cd')) ?? text(at(b, 'Tp', 'CdOrPrtry', 'Prtry')) ?? ''))
  return present && balanceOf(item, codes) === null
}

// Die Währung des Kontos (#1387): aus den Salden, sonst aus der Angabe am Konto
function accountCurrency(item: unknown): string | null {
  const ofBalances = all(item, 'Bal').map((b) => at(b, 'Amt')).flatMap((amt) => (isNode(amt) ? text(amt['@Ccy']) ?? [] : []))
  return ofBalances.find((c) => c !== 'EUR') ?? ofBalances[0] ?? text(at(item, 'Acct', 'Ccy'))
}

function balanceDate(item: unknown, codes: string[]): string | null {
  const bal = all(item, 'Bal').find((b) => codes.includes(text(at(b, 'Tp', 'CdOrPrtry', 'Cd')) ?? text(at(b, 'Tp', 'CdOrPrtry', 'Prtry')) ?? ''))
  return bal ? civilDate(at(bal, 'Dt')) : null
}

// Eine Seite mitten im Auszug nennt statt Anfangs- oder Endsaldo Zwischensalden (ITBD), erst den der vorigen, dann den dieser
// Seite. Welcher welcher ist, steht nicht dabei; sie gelten nur, wenn sie mit den Umsätzen aufgehen (#1324).
function pageOf(item: unknown, s: BankStatement): BankStatement['partial'] {
  const interim = all(item, 'Bal').filter((b) => (text(at(b, 'Tp', 'CdOrPrtry', 'Cd')) ?? text(at(b, 'Tp', 'CdOrPrtry', 'Prtry'))) === 'ITBD')
    .flatMap((b) => balanceOf({ Bal: b }, ['ITBD']) ?? [])
  const { openingBalanceCents: opening, closingBalanceCents: closing } = s
  if ((opening !== null && closing !== null) || (opening === null && closing === null && interim.length === 0)) return undefined
  const open = { opening, closing }
  const net = s.entries.reduce((sum, e) => sum + e.amountCents, 0)
  const from = opening !== null ? [opening] : interim
  const found = from.find((start) => (closing !== null ? [closing] : interim).includes(start + net))
  // Ein einzelner Saldo ist nicht zugleich Anfang und Ende, auch wenn sich die Umsätze aufheben
  if (found === undefined || (opening === null && closing === null && interim.length < 2)) return open
  return { opening: found, closing: found + net }
}

// ---------- ein Dokument ----------

export function readCamt(xml: string, name = 'Datei'): BankReadResult {
  const result: BankReadResult = { statements: [], problems: [], pendingSkipped: 0 }
  // camt kennt keine Dokumenttyp-Erklärung. Eine Datei mit DOCTYPE oder eigenen Entitäten ist
  // kein Kontoauszug und könnte beim Auflösen beliebig wachsen.
  const unsafe = refuseUnsafe(xml)
  if (unsafe === 'doctype') {
    result.problems.push({ where: name, message: 'Die Datei enthält eine Dokumenttyp-Erklärung und ist kein Kontoauszug im Format camt.' })
    return result
  }
  // Erst prüfen, ob das XML vollständig ist: Der Parser liest auch eine abgeschnittene Datei
  // nachsichtig ein, und aus einem halben Auszug würde still ein leerer.
  if (unsafe === 'incomplete') {
    result.problems.push({ where: name, message: 'Die Datei ist kein vollständiges XML; vielleicht wurde sie beim Herunterladen abgeschnitten.' })
    return result
  }
  let doc: unknown
  try {
    doc = at(parser.parse(xml), 'Document')
  } catch {
    result.problems.push({ where: name, message: 'Die Datei ist kein lesbares XML.' })
    return result
  }
  const found = DOCUMENT_KINDS.find((k) => at(doc, k.root) !== undefined)
  if (!found) {
    result.problems.push({ where: name, message: 'Die Datei ist kein Kontoauszug im Format camt.052, camt.053 oder camt.054.' })
    return result
  }
  const items = all(at(doc, found.root), found.item)
  if (items.length === 0) {
    result.problems.push({ where: name, message: 'Die Datei enthält keinen Auszug.' })
  }
  // Die Seite steht am Auszug oder, bei nur einem Auszug, an der Nachricht
  const pageNumberOf = (item: unknown): number | null => {
    const page = Number(text(at(item, 'StmtPgntn', 'PgNb')) ?? text(at(item, 'RptPgntn', 'PgNb')) ?? (items.length === 1 ? text(at(doc, found.root, 'GrpHdr', 'MsgPgntn', 'PgNb')) : null))
    // „Seite 1 und zugleich die letzte“ ist ein ganzer Auszug, keine Seite
    const last = text(at(item, 'StmtPgntn', 'LastPgInd')) ?? text(at(item, 'RptPgntn', 'LastPgInd')) ?? (items.length === 1 ? text(at(doc, found.root, 'GrpHdr', 'MsgPgntn', 'LastPgInd')) : null)
    return Number.isInteger(page) && page > 0 && !(page === 1 && (last === 'true' || last === '1')) ? page : null
  }
  items.forEach((item, si) => {
    const statementId = clipOrNull(text(at(item, 'Id')), TEXT_LIMITS.reference)
    const label = `${name}, Auszug ${statementId ?? si + 1}`
    const page = pageNumberOf(item)
    const statement: BankStatement = {
      format: found.kind,
      statementId,
      ...(page !== null ? { page } : {}),
      accountIban: ibanOrNull(iban(at(item, 'Acct', 'Id', 'IBAN'))),
      accountOtherId: clipOrNull(text(at(item, 'Acct', 'Id', 'Othr', 'Id')), TEXT_LIMITS.reference),
      createdAt: clipOrNull(text(at(item, 'CreDtTm')), TEXT_LIMITS.reference),
      fromDate: civilDate({ DtTm: at(item, 'FrToDt', 'FrDtTm') }) ?? balanceDate(item, ['OPBD', 'PRCD']),
      toDate: civilDate({ DtTm: at(item, 'FrToDt', 'ToDtTm') }) ?? balanceDate(item, ['CLBD']),
      fromWholeDay: startsAtMidnight({ DtTm: at(item, 'FrToDt', 'FrDtTm') }),
      openingBalanceCents: balanceOf(item, ['OPBD', 'PRCD']),
      closingBalanceCents: balanceOf(item, ['CLBD']),
      entries: [],
    }
    const currency = accountCurrency(item)
    if (currency !== null && currency !== 'EUR') {
      result.problems.push({ where: label, message: foreignAccountText(clip(currency, 10)) })
      return
    }
    if (unreadableBalance(item, ['OPBD', 'PRCD'])) result.problems.push({ where: label, message: 'Der Anfangssaldo lässt sich nicht lesen.' })
    if (unreadableBalance(item, ['CLBD'])) result.problems.push({ where: label, message: 'Der Endsaldo lässt sich nicht lesen.' })
    if (!statement.accountIban) {
      result.problems.push({
        where: label,
        message: statement.accountOtherId
          ? `Der Auszug nennt das Konto nur als „${statement.accountOtherId}“, ohne IBAN.`
          : 'Der Auszug nennt das Konto nicht.',
      })
    }
    const bookings: ReadBooking[] = []
    let dropped = false
    all(item, 'Ntry').forEach((ntry, ni) => {
      const where = `${label}, Umsatz ${ni + 1}`
      // Der Status ist Pflicht: Text bis .02, `Cd` oder `Prtry` ab .08. Fehlt er, ist offen, ob
      // die Buchung steht, und geraten wird nicht.
      const status = text(at(ntry, 'Sts')) ?? text(at(ntry, 'Sts', 'Cd')) ?? text(at(ntry, 'Sts', 'Prtry'))
      if (!status) {
        result.problems.push({ where, message: 'Der Umsatz hat keinen Status; ob er gebucht ist, ist offen.' })
        dropped = true
        return
      }
      if (status !== 'BOOK') {
        result.pendingSkipped++
        return
      }
      const read = readEntry(ntry, { where, problems: result.problems, accountIban: statement.accountIban })
      if (read) bookings.push(read)
      else dropped = true
    })
    // Nennt der Auszug die Währung des Kontos nicht und bucht nur in einer fremden, ist es ein Konto in dieser Währung
    const [first] = bookings
    if (currency === null && first?.foreign && bookings.every((b) => b.foreign?.currency === first.foreign?.currency)) {
      result.problems.push({ where: label, message: foreignAccountText(first.foreign.currency) })
      return
    }
    addBookings(statement, bookings, { dropped, balanced: found.kind === 'camt.053' }, label, result.problems)
    // camt.052 kann vorgemerkte Umsätze im Saldo führen, die hier nicht gelesen werden; geprüft
    // wird deshalb nur der Tagesauszug.
    if (found.kind === 'camt.053') {
      checkBalance(statement, label, result.problems)
      const partial = statement.heldBalances ? undefined : pageOf(item, statement)
      if (partial) statement.partial = partial
    }
    result.statements.push(statement)
  })
  return result
}

// ---------- eine hochgeladene Datei ----------

// Eine camt-Datei als Bytes: Kodierung aus der XML-Erklärung, dann lesen.
export function readCamtFile(data: Buffer, where: string): BankReadResult {
  const decoded = decodeXml(data)
  return 'problem' in decoded ? problemOnly(where, decoded.problem) : readCamt(decoded.xml, where)
}
