// Die gewollten Abweichungen zwischen einem festgehaltenen Stand des Rechenkerns und dem Kern von heute (#1339).
//
// **Für `kernBasis` steht hier nichts.** Der Umbau ändert keine Zahl. Ändert ein Schritt eine bewusst, weil die alte
// Rechnung nachweislich falsch war, kommt ein Eintrag mit seinem Issue dazu.
//
// **Für `kern029` stehen hier die Geldänderungen seit 0.29.0** (CHANGELOG, „Unveröffentlicht“). Der Prüfbericht des
// Updates zeigt dem Vermieter zu jeder solchen Stelle den alten und den neuen Betrag und den Satz von hier.
//
// Ein Eintrag deckt eine Abweichung nur, wenn alle drei zutreffen: die Ausgabe (`kinds`), der Pfad (`path`) und die
// Bedingung (`when`). **Die Bedingung bindet an Jahr und Betrag**: Sie verlangt die Lage im Bestand (welches Objekt,
// welches Jahr, welches Mietverhältnis) und prüft den neuen Wert gegen etwas, das nicht aus derselben Rechnung kommt,
// nämlich eine Zahl, die der alte Kern schon ausgab, eine Summe, die gleich bleiben muss, oder die Formel, nach der der
// Wert definiert ist. Wo das nicht geht, steht es beim Eintrag unter „Offen“; dort bindet nur eine Schranke.
// kernel-compare.test.ts verlangt, dass jeder Eintrag an seinem Bestand greift, hält fest, wie viele Abweichungen er über
// die Startwerte der CI deckt, und baut zu jedem Eintrag falsche Werte ein, die er nicht decken darf.
import type { AllowedDifference, Difference, DifferenceContext } from './kernelCompare.ts'
import { baseCompareStock, withCheapRent, withLateClosing, withPurchase, withRentGap, type CompareStock } from './kernelStocks.ts'

type Loose = Record<string, unknown>
const listOf = (stock: CompareStock, key: string): Loose[] => ((stock as Loose)[key] as Loose[] | undefined) ?? []
const isRecord = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const records = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter(isRecord) : [])
const num = (root: unknown, key: string): number => (isRecord(root) && typeof root[key] === 'number' ? root[key] : 0)
const sum = (list: readonly number[]): number => list.reduce((a, x) => a + x, 0)

// Der Wert unter einem Pfad wie `.expenses.items[3]`; `undefined`, wo es ihn nicht gibt.
function at(root: unknown, inner: string): unknown {
  let current: unknown = root
  for (const m of inner.matchAll(/\.([^.[\]]+)|\[(\d+)\]/g)) {
    if (current === null || typeof current !== 'object') return undefined
    current = m[1] !== undefined ? (current as Loose)[m[1]] : (current as unknown[])[Number(m[2])]
  }
  return current
}
const parentOf = (inner: string): string => inner.slice(0, Math.max(inner.lastIndexOf('.'), 0))
// `steuer/objekt-1/2026`, `mietkonto/objekt-1/2026` und `auszug/objekt-1/2026/<Mietverhältnis>` nennen Objekt und Jahr.
const propertyOf = (c: DifferenceContext): string => c.at.split('/')[1] ?? ''
const yearOf = (c: DifferenceContext): string => c.at.split('/')[2] ?? ''
const wasMissing = (d: Difference): boolean => d.old === undefined && d.now !== undefined
const tenancyOf = (stock: CompareStock, id: unknown): Loose | undefined => listOf(stock, 'tenancies').find((t) => t.id === id)
const firstRentMonth = (t: Loose): string => records(t.baseRents).map((b) => String(b.from)).sort()[0] ?? '9999-12'
const monthBefore = (month: string): string => {
  const k = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 2
  return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`
}

// ---------- Anlage V im Jahr von Kauf oder Verkauf ----------

// Kauf oder Verkauf des Objekts im Jahr der Ausgabe. Nach einem Verkauf auch jedes spätere Jahr: Dort nennt die Anlage V
// die Quoten des letzten Jahres im Besitz (#1161), also die des Verkaufsjahres.
function ownedPartOfYear(stock: CompareStock, c: DifferenceContext): boolean {
  const p = listOf(stock, 'properties').find((x) => x.id === propertyOf(c))
  if (p === undefined) return false
  const year = yearOf(c)
  const bought = typeof p.ownershipTransferOn === 'string' && p.ownershipTransferOn.slice(0, 4) === year
  const sold = p.archiveReason === 'verkauft' && typeof p.archivedOn === 'string' && p.archivedOn.slice(0, 4) <= year
  return bought || sold
}

// Um wie viel sich die Umlagen der Quote höchstens ändern dürfen: 6 % des Betrags, mindestens 2 Cent. Gemessen über
// 700 Startwerte (200 Bestände mit Kauf oder Verkauf, 1.351 Steuerjahre mit Quote) lag die größte Änderung bei 3,0 %.
// Für die Kürzung einer einzelnen Position gibt es keine solche Schranke: Sie änderte sich dort um bis zu 42 % des
// Betrags der Position (Kosten nach Verbrauch oder Personen, deren Anteil im Besitzzeitraum ein anderer ist).
const SHIFT_LIMIT = 0.06
const within = (before: number, after: number, basis: number): boolean => Math.abs(after - before) <= Math.max(2, Math.abs(basis) * SHIFT_LIMIT)
// Eine Kürzung liegt zwischen 0 und dem Betrag, den sie kürzt, mit dessen Vorzeichen.
const cutInRange = (x: unknown): boolean => {
  const [cut, rest] = [num(x, 'gratuitousCents'), num(x, 'deductibleCents')]
  return cut * rest >= 0 && Math.abs(cut) <= Math.abs(cut + rest)
}

// Die Quote eines Mietverhältnisses nach ihrer Definition (cheapRent.ts): Entgelt = Kaltmiete + Stellplatz + Umlagen +
// Einzelkosten, Quote = Entgelt durch ortsübliche Miete, auf zwei Stellen abgeschnitten, Einordnung nach den Grenzen des
// § 21 Abs. 2 EStG, die das Blatt selbst nennt.
function quoteHolds(t: Loose, law: unknown): boolean {
  const entgelt = num(t, 'baseRentCents') + num(t, 'parkingRentCents') + num(t, 'chargesCents') + num(t, 'directChargesCents')
  if (num(t, 'entgeltCents') !== entgelt) return false
  const comparison = num(t, 'comparisonCents')
  if (comparison <= 0) return true
  const percent = (entgelt / comparison) * 100
  if (Math.abs(num(t, 'quotePercent') - percent) > 0.0100001) return false
  const [split, paid] = [num(law, 'split'), num(law, 'paid')]
  const verdict = percent < split ? 'split' : percent >= paid ? 'paid' : null
  return verdict === null || t.verdict === verdict || (verdict === 'paid' && t.verdict !== 'split')
}

// Die Summenproben der Kürzung im Blatt von heute: Abziehbares und Gekürztes ergeben auf jeder Ebene denselben Betrag wie
// in 0.29.0 (die Kürzung verschiebt nur zwischen beiden), die Ebenen gehen ineinander auf, und die Kürzung aller
// Positionen ist die Kürzung aller Wohnungen.
function taxSumsHold(old: unknown, now: unknown): boolean {
  const [eo, en] = [at(old, '.expenses'), at(now, '.expenses')]
  const both = (x: unknown): number => num(x, 'deductibleCents') + num(x, 'gratuitousCents')
  const [io, inow] = [records(at(eo, '.items')), records(at(en, '.items'))]
  const [go, gn] = [records(at(eo, '.groups')), records(at(en, '.groups'))]
  if (both(eo) !== both(en) || io.length !== inow.length || go.length !== gn.length) return false
  if (!inow.every((x, i) => both(x) === both(io[i]) && cutInRange(x) && ['costItemId', 'amountCents', 'privateCents'].every((f) => Object.is(x[f], io[i]?.[f])))) return false
  for (const [i, g] of gn.entries()) {
    const [co, cn] = [records(go[i]?.categories), records(g.categories)]
    if (both(g) !== both(go[i]) || co.length !== cn.length || !cn.every((x, k) => both(x) === both(co[k]))) return false
    if (sum(cn.map((x) => num(x, 'gratuitousCents'))) !== num(g, 'gratuitousCents') || sum(cn.map((x) => num(x, 'deductibleCents'))) !== num(g, 'deductibleCents')) return false
  }
  const cut = num(en, 'gratuitousCents')
  if (sum(inow.map((x) => num(x, 'gratuitousCents'))) !== cut || sum(gn.map((x) => num(x, 'gratuitousCents'))) !== cut) return false
  if (sum(inow.map((x) => num(x, 'deductibleCents'))) !== num(en, 'deductibleCents')) return false
  return sum(records(at(now, '.cheapRent.units')).map((u) => num(u, 'gratuitousCents'))) === cut
}

function cheapRentHolds(old: unknown, now: unknown): boolean {
  const [uo, un] = [records(at(old, '.cheapRent.units')), records(at(now, '.cheapRent.units'))]
  if (uo.length !== un.length) return false
  const law = at(now, '.cheapRent.law')
  return un.every((u, i) => {
    const [to, tn] = [records(uo[i]?.tenancies), records(u.tenancies)]
    if (to.length !== tn.length || !tn.every((t) => quoteHolds(t, law))) return false
    // Miete und ortsübliche Miete sind dieselben; nur die Umlagen zählen nach anderem Zeitmaß, und das nur begrenzt.
    if (!tn.every((t, k) => ['tenancyId', 'days', 'baseRentCents', 'parkingRentCents', 'directChargesCents', 'comparisonCents', 'chargesSource'].every((f) => Object.is(t[f], to[k]?.[f])) && within(num(to[k], 'chargesCents'), num(t, 'chargesCents'), num(t, 'chargesCents')))) return false
    // Der entgeltliche Anteil der Wohnung: 1 abzüglich des unentgeltlichen Teils jedes aufgeteilten Mietverhältnisses,
    // gewichtet mit seinen Tagen an den Tagen der Wohnung. Die Tage der Wohnung nennt das Blatt nicht; sie sind auf
    // beiden Seiten dieselben und fallen heraus, wenn man den unentgeltlichen Teil von heute durch den von 0.29.0 teilt.
    const lost = (list: Loose[]): number => sum(list.filter((t) => t.verdict === 'split' && num(t, 'comparisonCents') > 0).map((t) => num(t, 'days') * (1 - num(t, 'entgeltCents') / num(t, 'comparisonCents'))))
    const [before, after] = [lost(to), lost(tn)]
    const factor = num(u, 'paidFactor')
    if (factor < 0 || factor > 1) return false
    if (before <= 0 || after <= 0) return Object.is(u.paidFactor, uo[i]?.paidFactor) || (before <= 0) === (after <= 0)
    return Math.abs((1 - factor) * before - (1 - num(uo[i], 'paidFactor')) * after) <= 1e-9 * Math.max(before, after)
  })
}

// ---------- Offene Posten aus Abrechnungen ----------

// Eine frühere Abrechnung des Objekts wurde nach einer späteren abgeschlossen.
function closedOutOfOrder(stock: CompareStock, propertyId: string): boolean {
  const closed = listOf(stock, 'closedSettlements').filter((c) => c.propertyId === propertyId)
  return closed.some((a) => closed.some((b) => String(a.period) < String(b.period) && String(a.closedAt) > String(b.closedAt)))
}

// Was an den offenen Posten gleich bleiben muss, wenn nur die Reihenfolge der Tilgung anders ist, und was die Ansicht von
// heute für sich erfüllen muss:
//   - dieselben Posten mit derselben Forderung;
//   - je Posten ist offen, was gefordert ist, abzüglich der nachgezahlten Vorauszahlungen und der angerechneten Teile;
//   - jede Zahlung ist auf beiden Seiten mit demselben Betrag verteilt (auf Posten oder als nicht zugeordnet), keine
//     Zahlung zählt mehr, als im Bestand steht, und eine Zahlung mit Zuordnung liegt genau wie in 0.29.0;
//   - je Mietverhältnis ist zusammen genauso viel offen;
//   - die Regel selbst: Geht ein Teil einer Zahlung ohne Zuordnung an einen Posten, den es bei ihrem Eingang noch nicht
//     gab, ist an keinem Posten desselben Mietverhältnisses, den es schon gab, in derselben Richtung noch etwas offen.
function claimsHold(stock: CompareStock, old: unknown, now: unknown): boolean {
  const [co, cn] = [records(at(old, '.claims')), records(at(now, '.claims'))]
  const facts = (list: Loose[]): string => JSON.stringify(list.map((c) => [c.key, c.dueCents, c.laterPrepaymentCents ?? 0, c.closedOn]).sort())
  if (facts(co) !== facts(cn)) return false
  const parts = (c: Loose): Loose[] => records(c.payments)
  if (!cn.every((c) => num(c, 'openCents') === num(c, 'dueCents') - num(c, 'laterPrepaymentCents') - sum(parts(c).map((p) => num(p, 'cents'))))) return false
  const spread = (view: unknown, claims: Loose[]): Map<string, number> => {
    const by = new Map<string, number>()
    for (const p of [...claims.flatMap(parts), ...records(at(view, '.unassigned'))]) by.set(String(p.paymentId), (by.get(String(p.paymentId)) ?? 0) + num(p, 'cents'))
    return by
  }
  const [so, sn] = [spread(old, co), spread(now, cn)]
  if (JSON.stringify([...so].sort()) !== JSON.stringify([...sn].sort())) return false
  const payments = new Map(listOf(stock, 'payments').map((p) => [String(p.id), p]))
  for (const [id, cents] of sn) {
    const p = payments.get(id)
    if (p === undefined || Math.abs(cents) > Math.abs(num(p, 'amountCents')) || cents * num(p, 'amountCents') < 0) return false
  }
  const placed = (claims: Loose[], id: string): string => JSON.stringify(claims.flatMap((c) => parts(c).filter((p) => p.paymentId === id).map((p) => [c.key, p.cents])).sort())
  for (const [id, p] of payments) if (typeof p.designatedMonth === 'string' && p.designatedMonth.includes('|') && placed(co, id) !== placed(cn, id)) return false
  const open = (claims: Loose[]): string => {
    const by = new Map<string, number>()
    for (const c of claims) by.set(String(c.tenancyId), (by.get(String(c.tenancyId)) ?? 0) + num(c, 'openCents'))
    return JSON.stringify([...by].sort())
  }
  if (open(co) !== open(cn)) return false
  for (const c of cn) {
    for (const part of parts(c)) {
      const p = payments.get(String(part.paymentId))
      if (p === undefined || (typeof p.designatedMonth === 'string' && p.designatedMonth.includes('|')) || String(c.closedOn) <= String(part.date)) continue
      const direction = Math.sign(num(part, 'cents'))
      const left = cn.some((e) => e !== c && e.tenancyId === c.tenancyId && String(e.closedOn) <= String(part.date) && Math.sign(num(e, 'openCents')) === direction && Math.sign(num(e, 'dueCents')) === direction)
      if (left) return false
    }
  }
  return true
}

// ---------- Mietkonto ----------

// Die Zeile des Mietkontos oder der Auszug, an dem ein Kennzeichen steht: Mietverhältnis und die Salden, wie der **alte**
// Kern sie ausgab (er kannte das Kennzeichen nicht, die Salden schon).
function ledgerPlace(c: DifferenceContext): { tenancyId: unknown; row: unknown; account: unknown } {
  if (c.at.startsWith('auszug/')) return { tenancyId: c.at.split('/')[3], row: at(c.old, '.row'), account: at(c.old, '.account') }
  const row = at(c.old, parentOf(c.inner))
  return { tenancyId: isRecord(row) ? row.tenancyId : undefined, row, account: at(c.all.old[`auszug/${propertyOf(c)}/${yearOf(c)}/${String(isRecord(row) ? row.tenancyId : '')}`], '.account') }
}

export const ALLOWED_DIFFERENCES: readonly AllowedDifference[] = [
  {
    id: 'anlage-v-besitzzeit',
    issue: 1317,
    kernel: 'kern029',
    kinds: ['steuer'],
    // Die Kürzung bei verbilligter Vermietung und alles, was aus ihr folgt: je Position, Kostenart und Gruppe der
    // abziehbare und der gekürzte Teil, die Summe der Werbungskosten, der Überschuss.
    path: /^steuer\/[^/]+\/\d{4}\.(cheapRent\.units\[\d+\]\.(gratuitousCents|paidFactor|tenancies\[\d+\]\.(chargesCents|entgeltCents|quotePercent|verdict))|expenses\.((items|groups)\[\d+\]\.(categories\[\d+\]\.)?)?(deductibleCents|gratuitousCents)|surplus(Paid|Received|Soll)Cents)$/,
    // Nur im Jahr eines Kaufs oder Verkaufs (nach dem Verkauf auch später, siehe `ownedPartOfYear`) und nur mit
    // verbilligter Vermietung. In der Sache, am ganzen Blatt des Jahres: die Summenproben der Kürzung (`taxSumsHold`), die
    // Quote nach ihrer Definition (`cheapRentHolds`), und der Überschuss ändert sich genau um das, was an Werbungskosten
    // anders abziehbar ist.
    // Offen: Wie viel die Umlagen der Quote und die Kürzung einer Position im Besitzzeitraum richtig betragen, rechnet
    // hier nichts nach. Die Umlagen bindet `SHIFT_LIMIT`, die Kürzung je Position nur ihr Bereich und die Summenproben:
    // Eine Verschiebung zwischen zwei Positionen, die jede Summe einhält (auch die je Wohnung), deckt der Eintrag. Die
    // Nachrechnung je Tag gehört zum unabhängigen Rechner (#1338).
    when: (d, stock, c) => {
      if (!ownedPartOfYear(stock, c) || !isRecord(c.now) || !isRecord(c.now.cheapRent) || !taxSumsHold(c.old, c.now) || !cheapRentHolds(c.old, c.now)) return false
      if (!/\.surplus\w+Cents$/.test(c.inner)) return true
      return typeof d.old === 'number' && typeof d.now === 'number' && d.now - d.old === num(at(c.old, '.expenses'), 'deductibleCents') - num(at(c.now, '.expenses'), 'deductibleCents')
    },
    sentence: 'Anlage V im Jahr des Kaufs oder Verkaufs bei verbilligter Vermietung: Der abziehbare Betrag war in Version 0.29.0 zu hoch oder zu niedrig. Jetzt zählt jeder Tag Ihres Besitzes so, wie ihn die Abrechnung verteilt, und Miete und Umlagen zählen für die Quote nach demselben Zeitmaß (#1317, #1319, #1323, #1326, #1327, #1330, #1331). Bitte sehen Sie die Anlage V dieses Jahres neu an.',
    example: () => withPurchase(withCheapRent(baseCompareStock(7)), 7),
  },
  {
    id: 'abrechnung-bleibt-bezahlt',
    issue: 1336,
    kernel: 'kern029',
    kinds: ['offene-posten'],
    path: /^offene-posten\/[^/]+\.claims\[\d+\]\.(openCents|payments(\.length|\[\d+\]\.(cents|date|paymentId|vatCents))?)$/,
    // Nur wo eine frühere Abrechnung nach einer späteren abgeschlossen wurde, und nur wenn die Ansicht von heute alles
    // einhält, was die neue Reihenfolge der Tilgung nicht ändern darf (`claimsHold`).
    // Offen: Unter mehreren Posten, die es beim Eingang der Zahlung schon gab, prüft die Bedingung nicht, dass der zuerst
    // entstandene zuerst getilgt wird.
    when: (_d, stock, c) => closedOutOfOrder(stock, c.at.split('/')[1] ?? '') && claimsHold(stock, c.old, c.now),
    sentence: 'Nachzahlungen und Guthaben aus Abrechnungen: Eine Zahlung ohne Zuordnung gleicht jetzt zuerst aus, was es bei ihrem Eingang schon gab. Weil Sie eine ältere Abrechnung nach einer jüngeren abgeschlossen haben, verteilt sich auf beide anders, was offen ist; insgesamt bleibt es gleich (#1336).',
    example: () => withLateClosing(baseCompareStock(8)),
  },
  {
    id: 'guthaben-nach-auszug',
    issue: 1288,
    kernel: 'kern029',
    kinds: ['mietkonto'],
    path: /^mietkonto\/[^/]+\/\d{4}\.creditOnly$/,
    // Das Feld gab es in 0.29.0 nicht. Jeder Eintrag nennt ein Mietverhältnis, das vor dem Jahr geendet hat, mit seinem
    // Ende, und als Guthaben genau den Endsaldo, den der **Auszug von 0.29.0** für dieses Mietverhältnis und Jahr ausgab;
    // die Jahre der Herkunft liegen zwischen Beginn der Mietzeit und dem Jahr der Ausgabe.
    when: (d, stock, c) => wasMissing(d) && Array.isArray(d.now) && d.now.length > 0 && records(d.now).length === d.now.length && records(d.now).every((entry) => {
      const t = tenancyOf(stock, entry.tenancyId)
      const account = at(c.all.old[`auszug/${propertyOf(c)}/${yearOf(c)}/${String(entry.tenancyId)}`], '.account')
      const years = Array.isArray(entry.years) ? entry.years : []
      return t !== undefined && typeof t.end === 'string' && t.end < `${yearOf(c)}-01-01` && entry.end === t.end
        && num(entry, 'creditCents') > 0 && isRecord(account) && entry.creditCents === account.closingBalanceCents
        && years.length > 0 && years.every((y) => typeof y === 'number' && y >= Number(String(t.start).slice(0, 4)) - 1 && y <= Number(yearOf(c)))
    }),
    sentence: 'Mietkonto: Ein Guthaben aus zu viel gezahlter Miete nach dem Auszug steht jetzt auch in späteren Jahren da, mit dem Jahr, aus dem es stammt. Version 0.29.0 zeigte es nur in der Akte des Mieters (#1288).',
    example: () => baseCompareStock(5),
  },
  {
    id: 'kaltmiete-fehlt',
    issue: 1295,
    kernel: 'kern029',
    kinds: ['mietkonto', 'auszug'],
    path: /^(mietkonto\/[^/]+\/\d{4}\.rows\[\d+\]|auszug\/[^/]+\/\d{4}\/[^/.]+\.(row|account))\.(rentUnknown|zeroRent)$/,
    // Zwei neue Kennzeichen, vorher nicht vorhanden, je nach ihrer Definition (calc.ts, `rentUnknownOf`) am
    // Mietverhältnis der Zeile und an den Salden, die 0.29.0 für sie ausgab:
    //   - „Kaltmiete fehlt“: Die Mietzeit beginnt vor der ersten hinterlegten Kaltmiete und spätestens im Jahr, und das
    //     Konto steht am Anfang oder Ende des Jahres im Guthaben.
    //   - „keine Miete vereinbart“: Das Soll des Jahres ist 0, und bis zum Jahr ist eine Kaltmiete hinterlegt.
    when: (d, stock, c) => {
      if (!wasMissing(d) || d.now !== true) return false
      const place = ledgerPlace(c)
      const t = tenancyOf(stock, place.tenancyId)
      if (t === undefined) return false
      if (c.inner.endsWith('.zeroRent')) return isRecord(place.row) && place.row.sollYearCents === 0 && firstRentMonth(t) <= `${yearOf(c)}-12`
      const credit = num(place.row, 'openingBalanceCents') > 0 || num(place.row, 'closingBalanceCents') > 0 || num(place.account, 'closingBalanceCents') > 0
      return credit && String(t.start).slice(0, 7) < firstRentMonth(t) && String(t.start).slice(0, 4) <= yearOf(c)
    },
    sentence: 'Mietkonto: Wo für einen Teil der Mietzeit keine Kaltmiete hinterlegt ist, steht jetzt, dass sie fehlt, statt „vorausbezahlt“. Rückstand und Summen sind dieselben (#1295).',
    example: () => withRentGap(baseCompareStock(1)),
  },
  {
    id: 'rueckstand-evtl-mehr',
    issue: 1297,
    kernel: 'kern029',
    kinds: ['mietkonto', 'auszug'],
    path: /^(mietkonto\/[^/]+\/\d{4}\.rentGaps|auszug\/[^/]+\/\d{4}\/[^/.]+\.rentGap)$/,
    // Ein neues Feld, vorher nicht vorhanden. Am Auszug: Der Zeitraum endet im Monat vor der ersten hinterlegten
    // Kaltmiete (höchstens am Tag der Rechnung, am Jahresende oder mit dem Auszug) und beginnt nicht vor der Mietzeit. In der Liste des
    // Mietkontos: jeder Eintrag ist der Auszug desselben Mietverhältnisses und Jahres, und nur mit einem Betrag über 0.
    // Offen: „etwa mehr offen“ ist der Unterschied zu einer zweiten Tilgung ab der ersten bekannten Kaltmiete; die rechnet
    // hier nichts nach. Gebunden ist der Betrag nur nach oben, durch die Mietzahlungen des Mietverhältnisses bis zum Tag.
    when: (d, stock, c) => {
      if (!wasMissing(d)) return false
      const gapHolds = (gap: unknown, tenancyId: unknown): boolean => {
        const t = tenancyOf(stock, tenancyId)
        if (t === undefined || !isRecord(gap) || typeof gap.from !== 'string' || typeof gap.to !== 'string') return false
        const first = firstRentMonth(t)
        const until = [monthBefore(first), c.asOf.slice(0, 7), `${yearOf(c)}-12`, ...(typeof t.end === 'string' ? [t.end.slice(0, 7)] : [])].sort()[0]
        const paid = sum(listOf(stock, 'payments').filter((p) => p.tenancyId === t.id && (p.kind ?? 'rent') === 'rent' && String(p.date) <= c.asOf).map((p) => Math.max(0, num(p, 'amountCents'))))
        return String(t.start).slice(0, 7) < first && gap.from <= gap.to && gap.to === until && gap.from >= String(t.start).slice(0, 7)
          && Number.isInteger(gap.possiblyMoreCents) && num(gap, 'possiblyMoreCents') >= 0 && num(gap, 'possiblyMoreCents') <= paid
      }
      if (c.at.startsWith('auszug/')) return gapHolds(d.now, c.at.split('/')[3])
      return Array.isArray(d.now) && d.now.length > 0 && records(d.now).length === d.now.length && records(d.now).every((entry) => {
        const own = at(c.all.now[`auszug/${propertyOf(c)}/${yearOf(c)}/${String(entry.tenancyId)}`], '.rentGap')
        return num(entry, 'possiblyMoreCents') > 0 && gapHolds(entry, entry.tenancyId) && isRecord(own) && own.from === entry.from && own.to === entry.to && own.possiblyMoreCents === entry.possiblyMoreCents
      })
    },
    sentence: 'Mietkonto: Ist für den Anfang der Mietzeit keine Kaltmiete eingetragen, nennt Mietfuchs jetzt, wie viel etwa mehr offen sein kann. Rückstand, Summen und Steuer ändern sich dadurch nicht (#1297).',
    example: () => withRentGap(baseCompareStock(1)),
  },
]
