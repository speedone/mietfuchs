// Das Schreiben zur Nachberechnung (#1021): feste Sätze, keine Bausteine mit eigenem Text. Anrede, Belegeinsicht, Schluss,
// Gruß und Unterschrift kommen aus dem Anschreiben des Mieters (samt eigener Texte). Mit der Nachberechnung eingefroren;
// `{Einzugstag}` setzt wie dort erst der Druck ein.
import { DEFAULT_LETTER_TEXTS, letterPrintDays } from './letter.ts'
import { LABOR_35A_GROUPS, LABOR_35A_HEADINGS } from './labor35a.ts'
import { euro } from './costItem.ts'
import { eventPeriodEnd, valueAt } from './law/register.ts'
import { bgbSupplementMonths } from './law/bgb-betrkv.ts'
import { isNonResidential, unitNounOf } from './unitKind.ts'
import { andList } from './wording.ts'
import type { StatementLetter, SupplementLetter, SupplementStatement } from './types.ts'

const day = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
export const quotedCategories = (categories: readonly string[]): string => andList(categories.map((c) => `„${c}“`))
const kindsOf = (categories: readonly string[]): string => `${categories.length === 1 ? 'der Kostenart' : 'der Kostenarten'} ${quotedCategories(categories)}`

export const REOPEN_WITH_SUPPLEMENT = 'Zu dieser Abrechnung gibt es eine Nachberechnung, die sich auf den abgeschlossenen Stand bezieht. Wieder öffnen lässt sie sich deshalb nicht. Ist die Nachberechnung noch nicht versendet, können Sie sie auf der Seite Abrechnung löschen.'

// Bis wann eine Nachzahlung zugehen muss: die Abrechnungsfrist. Kamen die Unterlagen erst danach, im Regelfall drei Monate ab
// Eingang (BGH VIII ZR 220/05, Rn. 15 bis 20). Kamen sie noch in der Frist, gibt es keine Verlängerung: Die drei Monate
// setzen voraus, dass der Vermieter die Frist unverschuldet versäumt hat.
export function supplementLimit(deadline: string, receivedOn: string | null): string {
  return receivedOn === null || receivedOn <= deadline ? deadline : eventPeriodEnd(receivedOn, valueAt(bgbSupplementMonths, receivedOn))
}

export function supplementLetterOf(letter: StatementLetter, st: SupplementStatement, ctx: {
  title: string
  period: string
  categories: readonly string[]
  settledOn: string | null
  receivedOn: string | null
  // Die Abrechnungsfrist; ist sie vorbei und kamen die Unterlagen erst danach, sagt das Schreiben, warum es erst jetzt kommt
  deadline: string
  today: string
  // Wie viele Nachberechnungen dieser Mieter schon bekommen hat; ihr Lohnanteil gehört zum Bezug des Satzes zu § 35a
  earlier?: number
}): SupplementLetter {
  const v = letter.values
  const cents = st.balanceCents
  const noun = unitNounOf(st.unitKind)
  const received = ctx.receivedOn === null ? 'Rechnung bzw. Bescheid liegen jetzt vor.' : `Rechnung bzw. Bescheid sind am ${day(ctx.receivedOn)} eingegangen.`
  const why = ctx.today > ctx.deadline && cents < 0 && ctx.receivedOn !== null && ctx.receivedOn > ctx.deadline && !isNonResidential(st.unitKind ?? null)
    ? ' Die Unterlagen lagen vorher nicht vor; die Nachforderung wird deshalb erst nach Ablauf der Abrechnungsfrist geltend gemacht (§ 556 Abs. 3 Satz 3 BGB).' : ''
  // Eine neue Position ohne Vorgängerin trägt keinen früheren Schlüssel; die entfallene (0 €) wird nicht mehr umgelegt
  const sameKey = st.rows.every((r) => r.nowCents === 0 || r.beforeKeyLabel === undefined)
  const rest = 'lle übrigen Kosten und Ihre Vorauszahlungen bleiben, wie abgerechnet.'
  const scope = st.rows.length === 0 ? `A${rest}` : `Die folgende Aufstellung rechnet diese Kosten ${sameKey ? 'nach demselben Umlageschlüssel' : 'neu'} ab; a${rest}`
  const result = cents === 0
    ? 'Damit ergibt sich weder eine Nachzahlung noch ein Guthaben; es bleibt beim Ergebnis der Abrechnung.'
    : cents > 0
      ? `Damit ergibt sich ein Guthaben von ${euro(cents)}. ${letter.ended ? `Da Ihr Mietverhältnis beendet ist, wird es Ihnen überwiesen; ${v.BankverbindungMieter ?? 'bitte teilen Sie mir dafür Ihre Bankverbindung mit.'}` : 'Der Betrag wird Ihnen erstattet bzw. mit der nächsten Mietzahlung verrechnet.'}`
      : letter.debit
        ? `Damit ergibt sich eine Nachzahlung von ${euro(-cents)}. Sie wird am {Einzugstag} per Lastschrift ${v.Einzugskonto ? `${v.Einzugskonto} ` : ''}eingezogen. Bitte melden Sie vorher eine geänderte Bankverbindung.`
        : `Damit ergibt sich eine Nachzahlung von ${euro(-cents)}. Bitte überweisen Sie den Betrag innerhalb von ${v.Zahlungsfrist} Tagen nach Zugang dieses Schreibens${v.Konto === '' ? '' : ` ${v.Konto}`}.`
  const after: string[] = []
  // Steht von derselben Kostenart noch eine Position in der Aufstellung, betrifft der Verzicht nur die gestiegenen
  const partly = st.withheld?.categories.some((c) => st.rows.some((r) => r.category === c))
  if (st.withheld) after.push(`Für ${st.withheld.categories.length === 1 ? 'die Kostenart' : 'die Kostenarten'} ${quotedCategories(st.withheld.categories)} wird ${partly ? 'darüber hinaus ' : ''}nichts nachgefordert.`)
  if (!isNonResidential(st.unitKind ?? null)) {
    const labor = LABOR_35A_GROUPS.flatMap((g) => {
      const sum = st.rows.filter((r) => (r.labor35aKind ?? 'ohneAngabe') === g).reduce((a, r) => a + (r.laborDifferenceCents ?? 0), 0)
      return sum === 0 ? [] : [`${LABOR_35A_HEADINGS[g]}: ${sum < 0 ? '−' : ''}${euro(Math.abs(sum))}`]
    })
    if (labor.length > 0) after.push(`Die Arbeitskosten nach § 35a EStG in Ihrem Anteil ändern sich gegenüber der Bescheinigung zur Abrechnung${ctx.earlier === undefined || ctx.earlier === 0 ? '' : ctx.earlier === 1 ? ' und der früheren Nachberechnung' : ' und den früheren Nachberechnungen'} um: ${labor.join('; ')}.`)
  }
  // Ein Absatz, damit das Schreiben im Regelfall auf ein Blatt passt
  after.push([letter.texts.receipts || DEFAULT_LETTER_TEXTS.receipts, letter.texts.closing].filter((t) => t !== '').join(' '))
  return {
    subject: `Nachberechnung zur ${ctx.title}, ${noun} ${v.Wohnung}`,
    salutation: letter.texts.salutation,
    intro: `in der ${ctx.title}${ctx.settledOn === null ? '' : `, versandt am ${day(ctx.settledOn)},`} blieb die Abrechnung ${kindsOf(ctx.categories)} vorbehalten. ${received} ` +
      `${scope}${why}`,
    result,
    after,
    greeting: letter.texts.greeting,
    signature: letter.texts.signature,
    purpose: `${v.Name}, ${v.Wohnung}, Nachberechnung ${ctx.period}`,
    ...(letter.debit ? { debit: true as const } : {}),
    printDays: letterPrintDays(letter),
    values: { IBAN: v.IBAN, Vermieter: v.Vermieter },
    ...(letter.sender ? { sender: letter.sender } : {}),
    ...(letter.recipient ? { recipient: letter.recipient } : {}),
  }
}
