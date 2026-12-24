// Schreiben an den Mieter zu einer Forderung und Zahlungserinnerung dazu (#1071), ohne DOM (claimLetter.test.ts).
// Gezeichnet in components/RentLetter.tsx (Art `claims`), mit Briefkopf, Briefpapier und Druckweg der Zahlungserinnerung
// zur Miete (rentLetter.ts, #696), deren Rahmen (`frameOf`), Ort (`whereOf`) und QR-Code (`reminderQr`) dieser Brief nimmt.
//
// **Keine Rechnung.** Betrag, Gezahltes und Offenes je Forderung kommen vom Server (server/src/tenantClaims.ts,
// `TenantClaimView`); hier wird nur zusammengezählt, was gedruckt wird.
//
// **Keine Rechtsfolgen.** Wie die Erinnerung zur Miete nennt der Brief, was offen ist, und bittet um Zahlung bis zu einem
// Tag, den der Vermieter wählt: keine Norm, kein Verzug (§ 286 BGB prüft Mietfuchs nicht), keine Zinsen, keine Kündigung,
// keine Mahnstufe, kein Gericht; kein „ich“ oder „wir“. Ob die Forderung besteht und in welcher Höhe, entscheidet der
// Vermieter; Mietfuchs schreibt nur auf, was eingetragen ist. Der Zusatz gilt nur für den Druck; gespeichert wird allein
// die freiwillige Nummer der Forderung (#1250, shared/claimNumber.ts), ohne sie steht im Brief nichts davon.
// Raten (#1036): Ist eine Forderung in Raten vereinbart, ist nur die überfällige Rate einzufordern, der Rest gestundet
// (`installmentOverdueCents` vom Server, wie bei der Nachzahlung in settlementReminder.ts); ohne überfällige Rate steht sie
// nicht zur Wahl.
import type { DemandLetterTexts } from '../../shared/demandLetterTexts.ts'
import { purposeNumber } from '../../shared/claimNumber.ts'
import { epcText } from '../../shared/epcQr.ts'
import { formatIban, normalizeIban } from '../../shared/iban.ts'
import { fmtDate, fmtEuro } from './api'
import { afterIntro, demandParts, demandPurpose, type DemandValues } from './demandLetter'
import { demandValues, frameOf, purposeFits, reminderQr, whereOf, type Frame, type LetterInput } from './rentLetter'
import type { PaymentQrData } from './paymentQr'
import type { TenantClaimView } from './types'

const LETTER_NO_SUSPENSION = 'Ein Schreiben oder eine Zahlungserinnerung hemmt die Verjährung nicht (§ 204 BGB).'

// Bei einer Vereinbarung ist der genannte Tag nur der früheste (S7); §§ 205, 212 BGB rechnet Mietfuchs nicht.
export const LIMITATION_IN_RATES = 'Das ist der früheste Tag: Die Ratenvereinbarung hemmt die Verjährung oder lässt sie in der Regel neu beginnen (§§ 205, 212 BGB).'

export type ClaimLetterMode = 'statement' | 'reminder'
export type ClaimLetter = Frame & {
  subject: string
  intro: string
  rows: { key: string; label: string; number: string | null; amount: string; paid: string | null; open: string }[]
  total: string
  // Eine Forderung ist in Raten gestundet: Spalte, Summe und Bitte heißen „fällig“ statt „offen“, sonst geht Betrag minus
  // Gezahltes für den Mieter nicht auf (Bedienprüfung #1036, S6).
  dueOnly: boolean
  payment: string
  qr: PaymentQrData | null
  extra: string[]
  // #1225, wie in rentLetter.ts
  lead: string | null
  closing: string | null
  purposeProblem: string | null
  // #1225: was für die Platzhalter eingesetzt wird, für die Vorschau an den Feldern
  values: DemandValues
  // Ebenso am Feld „Verwendungszweck“, wo `{Nummer}` leer sein kann (#1250)
  purposeValues: DemandValues
}
type ClaimLetterInput = Pick<LetterInput, 'tenancy' | 'property' | 'unit' | 'units' | 'landlord' | 'today'> & {
  mode: ClaimLetterMode
  claims: readonly TenantClaimView[]
  payBy: string
  extra: string
  qr: boolean
  // #1225: eigene Texte aus Vorlagen und diesem Schreiben
  texts?: DemandLetterTexts
}

// Was ein Brief fordern kann: offen über 0 und nicht durch eine Abrechnung abgelöst, nur dieses Mietverhältnis; die
// Forderung, an deren Zeile der Knopf stand, zuerst.
export const demandCents = (c: Pick<TenantClaimView, 'openCents' | 'installmentPlanId' | 'installmentOverdueCents'>): number =>
  c.installmentPlanId === undefined ? c.openCents : Math.min(c.openCents, Math.max(0, c.installmentOverdueCents ?? 0))
export function claimLetterChoices(claims: readonly TenantClaimView[], tenancyId: string, first: string): TenantClaimView[] {
  const open = claims.filter((c) => c.tenancyId === tenancyId && demandCents(c) > 0 && !c.superseded)
  return [...open.filter((c) => c.designation === first), ...open.filter((c) => c.designation !== first)]
}

// Die Nummer für den Verwendungszweck (#1250), auch für `{Nummer}` im eigenen: nur wenn genau eine der Forderungen eine hat und
// sie dorthin darf (`purposeNumber`). Den Grund nennt claimNumberForm.ts.
function numberForPurpose(claims: readonly TenantClaimView[]): string | null {
  const numbers = claims.flatMap((c) => (c.number !== undefined ? [c.number] : []))
  return numbers.length === 1 ? purposeNumber(numbers[0]) : null
}

// Der Verwendungszweck (#1220): die Forderung mit Tag und die Wohnung, bei mehreren die Arten mit Tag. Satz und QR-Code nennen
// denselben, deshalb nur Zeichen des QR-Codes und höchstens, was er fasst (140 Zeichen, mit vielen Umlauten weniger). Gekürzt
// wird der Grund, nie Art, Tag oder Wohnung. An dieser Form erkennt der Kontoauszug die Forderung (server/src/bank/purposeClaims.ts).
// `wrap` setzt ihn in den eigenen Zweck ein (#1225); passen muss das Ganze.
function purposeOf(i: ClaimLetterInput, unitName: string, cents: number, wrap: (purpose: string) => string): string {
  const unit = unitName.trim() !== '' && unitName !== '-' ? `, ${unitName.trim()}` : ''
  // Vor den Zweck, außer der eigene setzt sie selbst ein.
  const number = (i.texts?.purpose ?? '').includes('{Nummer}') ? null : numberForPurpose(i.claims)
  const numbered = (text: string): string => (number === null ? text : `Nr. ${number}, ${text}`)
  const inTransfer = purposeFits(i.landlord, cents)
  const fitsAlone = (text: string): boolean => inTransfer(numbered(text))
  const fits = (text: string): boolean => inTransfer(wrap(numbered(text)))
  // Kurz „Mietrückstand“ statt „Mietrückstand aus einem anderen Programm“: Dem Mieter sagt der Zusatz nichts.
  const kindOf = (c: TenantClaimView): string => (c.kind === 'arrears' ? 'Mietrückstand' : c.label.split(':')[0] ?? '')
  const [only, second] = i.claims
  let purpose = ''
  if (only && !second) {
    const day = ` vom ${fmtDate(only.date)}`
    const head = only.label.endsWith(day) ? only.label.slice(0, -day.length) : only.label
    // Ohne Zeichen, die der QR-Code kennt, bleibt vom Grund nichts; dann auch kein Doppelpunkt.
    const reason = head.includes(':') ? epcText(head.slice(head.indexOf(':') + 1)) : ''
    const kind = kindOf(only)
    const letters = /[\p{L}\p{N}]/u.test(reason) ? [...reason] : []
    purpose = epcText(`${kind}${letters.length > 0 ? `: ${reason}` : ''}${day}${unit}`)
    for (let n = letters.length - 1; n > 0 && !fits(purpose); n--) {
      purpose = epcText(`${kind}: ${letters.slice(0, n).join('').replace(/[\s.,;:-]+$/, '')}...${day}${unit}`)
    }
  } else {
    purpose = epcText(`${i.claims.map((c) => `${kindOf(c)} vom ${fmtDate(c.date)}`).join(', ')}${unit}`)
    if (!fits(purpose)) purpose = epcText(`Forderungen laut Schreiben vom ${fmtDate(i.today)}${unit}`)
  }
  // Nur bei einem überlangen Namen der Wohnung
  while (!fitsAlone(purpose)) purpose = [...purpose].slice(0, -1).join('').trimEnd()
  return numbered(purpose)
}

export function claimLetter(i: ClaimLetterInput): ClaimLetter {
  const unitName = i.claims[0]?.unitName ?? ''
  const where = whereOf(unitName, i.property, i.unit, i.units)
  const one = i.claims.length === 1
  const totalCents = i.claims.reduce((s, c) => s + demandCents(c), 0)
  const total = fmtEuro(totalCents)
  const dueOnly = i.claims.some((c) => demandCents(c) < c.openCents)
  const open = dueOnly ? 'fälligen' : 'offenen'
  const name = i.landlord.landlordName.trim()
  const iban = normalizeIban(i.landlord.iban)
  const what = one ? (i.claims[0]?.label ?? 'Forderung') : 'Forderungen aus dem Mietverhältnis'
  const forWhere = where ? ` für ${where}` : ''
  const stand = `mit Stand vom ${fmtDate(i.today)}`
  const kind = i.mode === 'reminder' ? 'claimReminder' : 'claimStatement'
  const frame = frameOf(i)
  const number = one ? i.claims[0]?.number : undefined
  const subject = `${i.mode === 'reminder' ? 'Zahlungserinnerung' : 'Forderung'}: ${what}${where ? `\n${where}` : ''}${number !== undefined ? `\nNummer: ${number}` : ''}`
  const values = demandValues(i, { subject, salutation: frame.salutation, unitName, claim: what, amount: total, payBy: i.payBy, purpose: '', number: i.claims.flatMap((c) => c.number ?? []).join(', ') })
  const own = demandParts(kind, i.texts, values)
  const inPurpose = { ...values, Nummer: numberForPurpose(i.claims) ?? '' }
  const { purpose, problem } = demandPurpose(kind, i.texts, inPurpose, (wrap) => purposeOf(i, unitName, totalCents, wrap), purposeFits(i.landlord, totalCents))
  const mietfuchsPurpose = purposeOf(i, unitName, totalCents, (x) => x)
  return {
    ...frame,
    subject: own.subject,
    salutation: own.salutation,
    greeting: own.greeting,
    lead: own.intro,
    intro: afterIntro(own, i.mode === 'reminder'
      ? `aus dem Mietverhältnis${forWhere} ${one ? `ist ${stand} die folgende Forderung noch offen:` : `sind ${stand} die folgenden Forderungen noch offen:`}`
      : `aus dem Mietverhältnis${forWhere} ${one ? `ist ${stand} die folgende Forderung offen:` : `sind ${stand} die folgenden Forderungen offen:`}`),
    rows: i.claims.map((c) => ({
      key: c.designation,
      label: c.installmentPlanId !== undefined ? `${c.label} (in Raten vereinbart${demandCents(c) < c.openCents ? `; weitere ${fmtEuro(c.openCents - demandCents(c))} sind gestundet und noch nicht fällig` : ''})` : c.label,
      number: c.number ?? null,
      amount: fmtEuro(c.amountCents),
      paid: c.payments.length === 0 ? null : c.payments.map((p) => `${fmtEuro(p.cents)} am ${fmtDate(p.date)}${p.fromDeposit ? ' (mit der Kaution verrechnet)' : ''}`).join(', '),
      open: fmtEuro(demandCents(c)),
    })),
    total,
    dueOnly,
    payment: iban !== ''
      ? `Bitte überweisen Sie den ${open} Betrag von ${total} bis zum ${fmtDate(i.payBy)} auf das Konto mit der IBAN ${formatIban(iban)}${name ? ` (${name})` : ''}. Geben Sie als Verwendungszweck bitte „${purpose}“ an.`
      : `Bitte zahlen Sie den ${open} Betrag von ${total} bis zum ${fmtDate(i.payBy)}. Geben Sie dabei bitte „${purpose}“ an.`,
    qr: i.qr ? reminderQr(i.landlord, totalCents, purpose) : null,
    extra: i.extra.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p !== ''),
    closing: own.closing,
    purposeProblem: problem,
    values: { ...values, Zweck: mietfuchsPurpose },
    purposeValues: { ...inPurpose, Zweck: mietfuchsPurpose },
  }
}

// Hinweis im Druckfenster, nicht im Brief: das früheste Ende nach § 548 BGB unter den gewählten Forderungen.
export function claimLimitationNotice(claims: readonly TenantClaimView[]): string | null {
  const dated = claims.flatMap((c) => (c.limitation && c.limitation.rule !== 'regular' && c.limitation.returnUntil ? [{ c, until: c.limitation.returnUntil, either: c.limitation.rule === 'either' }] : []))
    .sort((a, b) => (a.until < b.until ? -1 : a.until > b.until ? 1 : 0))
  if (dated.length === 0) return null
  // Jede gewählte Forderung, gleiche Tage in einer Gruppe (Bedienprüfung: vorher nur die erste genannt).
  const groups: { until: string, either: boolean, labels: string[] }[] = []
  for (const d of dated) {
    const group = groups.find((g) => g.until === d.until && g.either === d.either)
    if (group) group.labels.push(d.c.label)
    else groups.push({ until: d.until, either: d.either, labels: [d.c.label] })
  }
  const named = (labels: readonly string[]) => {
    const quoted = labels.map((l) => `„${l}“`)
    return quoted.length === 1 ? quoted[0] : `${quoted.slice(0, -1).join(', ')} und ${quoted[quoted.length - 1]}`
  }
  const parts = groups.map((g) => `für ${named(g.labels)} mit Ablauf des ${fmtDate(g.until)}${g.either ? ', wenn die Forderung den Zustand der Wohnung betrifft' : ''}`)
  const rates = dated.some((d) => d.c.installmentPlanId !== undefined) ? ` ${LIMITATION_IN_RATES}` : ''
  return `Die Verjährung nach § 548 Abs. 1 BGB endet ${parts.join(', ')}.${rates} ${LETTER_NO_SUSPENSION}`
}
