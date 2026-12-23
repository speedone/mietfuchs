// „In die Staffel übernehmen“ (#317), ohne DOM prüfbar: was die Karte je Mieter zeigt und was vor dem Übernehmen zu
// fragen ist. Den Plan rechnet der Server (server/src/prepaymentSteps.ts); hier werden nur Sätze daraus.
import { tenantSentAt, type SentSource } from '../../shared/sentAt.ts'
import { adjustRuleText, DEFAULT_ADJUST_FROM_MONTHS } from '../../shared/letterDates.ts'
import type { PrepaymentStepItem, PrepaymentStepPlan, Statement, StatementLetter, TakenConflict } from './types'
import { fmtEuro } from './api'
import { monthLabel } from './monthText'
import { secondPrepaymentLabel } from '../../shared/heatingModel.ts'
import { NO_MARKS, type TextMarks } from '../../shared/noticeText.ts'

export const scheduleLabel = (it: Pick<PrepaymentStepItem, 'schedule'>): string =>
  it.schedule === 'heatingPrepayments' ? 'Heizvorauszahlung' : 'Vorauszahlung'

// #704: Die Zeilen eines Eintrags, je Staffel eine. Mit zwei Staffeln ist `cents` der Teil der übrigen Betriebskosten.
// #712: Die zweite Staffel heißt, wie das abgeschlossene Schreiben sie führt (`heating.coversWater`, `secondPrepaymentLabel`).
export type StepRow = { label: string; cents: number; currentCents: number; existing: PrepaymentStepItem['existing']; earlier: PrepaymentStepItem['earlier'] }
const REST_LABEL = 'Übrige Vorauszahlung'
export function stepRows(it: PrepaymentStepItem): StepRow[] {
  if (!it.heating) return [{ label: scheduleLabel(it), cents: it.cents, currentCents: it.currentCents, existing: it.existing, earlier: it.earlier }]
  return [
    { label: REST_LABEL, cents: it.cents, currentCents: it.currentCents, existing: it.existing, earlier: it.earlier },
    { label: secondPrepaymentLabel(it.heating.coversWater, 'prepayment'), cents: it.heating.cents, currentCents: it.heating.currentCents, existing: it.heating.existing, earlier: it.heating.earlier },
  ]
}
// Der angekündigte Betrag eines Eintrags: mit zwei Staffeln die Summe beider Teile.
export const stepTotal = (it: PrepaymentStepItem): number => it.cents + (it.heating?.cents ?? 0)

// Der Stand je Mieter in einem Satz.
export function stepStatus(it: PrepaymentStepItem): string {
  if (it.state === 'blocked') return it.blocked ?? 'Lässt sich nicht übernehmen.'
  if (it.heating) {
    const what = `Vorauszahlung ${fmtEuro(stepTotal(it))} ab ${monthLabel(it.from)} (übrige Betriebskosten ${fmtEuro(it.cents)}, ${secondPrepaymentLabel(it.heating.coversWater, 'short')} ${fmtEuro(it.heating.cents)})`
    if (it.state === 'taken') return `${what}: steht in beiden Staffeln.`
    return `${what}: noch nicht in der Staffel (dort ${fmtEuro(it.currentCents)} und ${fmtEuro(it.heating.currentCents)}).`
  }
  const what = `${scheduleLabel(it)} ${fmtEuro(it.cents)} ab ${monthLabel(it.from)}`
  if (it.state === 'taken') return `${what}: steht in der Staffel.`
  return `${what}: noch nicht in der Staffel (dort ${fmtEuro(it.currentCents)}).`
}

export const pendingItems = (plan: PrepaymentStepPlan | null): PrepaymentStepItem[] => (plan?.items ?? []).filter((it) => it.state === 'pending')
export const overdueItems = (plan: PrepaymentStepPlan | null): PrepaymentStepItem[] => pendingItems(plan).filter((it) => it.overdue)

// Der Hinweis, wenn eine angekündigte Anpassung im Monat, ab dem sie gilt, noch nicht in der Staffel steht: Das Schreiben
// ist schon die Erklärung; das Mietkonto fordert sonst den bisherigen Betrag.
export function overdueText(items: readonly PrepaymentStepItem[]): string | null {
  if (items.length === 0) return null
  const names = items.map((it) => `${it.tenantName} (${fmtEuro(stepTotal(it))} ab ${monthLabel(it.from)})`).join(', ')
  return `Angekündigt, aber noch nicht in der Staffel: ${names}. Das Mietkonto führt bis dahin die bisherige Vorauszahlung im Soll.`
}

// Was vor dem Übernehmen zu fragen ist: Fehler der Abrechnung, eine Stufe ab dem Monat, Sätze zu Versand und Zugang.
// `null`, wenn nichts zu fragen ist.
export function stepQuestion(plan: PrepaymentStepPlan, chosen: readonly string[]): string[] | null {
  const items = plan.items.filter((it) => chosen.includes(it.tenancyId) && it.state === 'pending')
  const lines: string[] = []
  if (plan.errors.length > 0) {
    lines.push(`Die Abrechnung hat Fehler (${plan.errors.join('; ')}). Eine Anpassung der Vorauszahlungen setzt eine formell und inhaltlich korrekte Abrechnung voraus (BGH, VIII ZR 246/11, Leitsatz).`)
  }
  for (const it of items) {
    // Je Staffel, die geschrieben wird (#704: bei zwei Staffeln jede beim Namen, und nichts zu einer, die schon stimmt).
    const rows = it.heating ? stepRows(it).filter((r) => r.cents !== r.currentCents) : stepRows(it)
    for (const r of rows) {
      if (r.existing.length === 0) continue
      const steps = r.existing.map((e) => `${fmtEuro(e.monthlyCents)} ab ${monthLabel(e.from)}`).join(', ')
      const same = r.existing.some((e) => e.from === it.from)
      const where = it.heating ? `in der Staffel der ${r.label === REST_LABEL ? 'übrigen Vorauszahlung' : r.label}` : 'in der Staffel'
      lines.push(`${it.tenantName}: Ab ${monthLabel(it.from)} steht ${where} schon ${steps}.${same ? ` Die Stufe ab ${monthLabel(it.from)} wird ersetzt` : ' Die neue Stufe kommt davor'}${r.existing.some((e) => e.from > it.from) ? ', spätere bleiben' : ''}. Stammt sie schon aus dieser Abrechnung, wäre eine zweite Anpassung nicht wirksam: Nach AG Köln, Urteil vom 11.12.2023, 203 C 73/23, Rn. 27, kann die Vorauszahlung aufgrund derselben Abrechnung nur einmal angepasst werden.`)
    }
    // S2 der Durchsicht: auch eine Stufe zwischen dem Ende des abgerechneten Zeitraums und dem Monat.
    const earlier = rows.flatMap((r) => r.earlier.map((e) => `${fmtEuro(e.monthlyCents)} ab ${monthLabel(e.from)}${it.heating ? ` (${r.label === REST_LABEL ? 'übrige Vorauszahlung' : r.label})` : ''}`))
    if (earlier.length > 0) {
      const steps = earlier.length > 1 && it.heating ? `${earlier.slice(0, -1).join(', ')} und ${earlier[earlier.length - 1]}` : earlier.join(', ')
      lines.push(`${it.tenantName}: Nach dem abgerechneten Zeitraum steht schon ${steps}. Stammt das schon aus dieser Abrechnung, wäre eine zweite Anpassung nicht wirksam: Nach AG Köln, Urteil vom 11.12.2023, 203 C 73/23, Rn. 27, kann die Vorauszahlung aufgrund derselben Abrechnung nur einmal angepasst werden.`)
    }
    for (const note of it.notes) lines.push(`${it.tenantName}: ${note}`)
  }
  return lines.length > 0 ? lines : null
}

const addMonths = (month: string, n: number): string => {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

// S1 der Durchsicht: Der Monat im eingefrorenen Anschreiben entstand mit dem Abschluss; geht der Brief später hinaus, passt
// er womöglich nicht mehr. Dieselbe Regel wie im Plan (server/src/prepaymentSteps.ts): nicht nach dem Versandmonat, oder
// früher als der übernächste Monat nach dem Versand. Gefragt wird beim Versanddatum und vor dem Druck.
// #762, Durchsicht M3: Wiederholt das Schreiben genau die Anpassung (Monat, Betrag, Teil für Heizung), die ein früher
// versendeter Abschluss dieses Zeitraums angekündigt hat (`announcedBefore`), ist sie zugestellt und nicht rückwirkend: keine Frage.
export function sentMonthLines(letters: Readonly<Record<string, StatementLetter>>, statements: readonly Pick<Statement, 'tenancyId' | 'tenantName'>[], sentAt: string | ((tenancyId: string) => string | null), earlier: Readonly<Record<string, readonly Announced[]>> = {}): string[] {
  const way = 'Soll der Brief einen späteren Monat nennen: „Wieder öffnen …“, im Anschreiben des Mieters „Ab Monat“ ändern und neu abschließen.'
  return statements.flatMap((st) => {
    // #699: der Tag je Mieter; `null` fragt für diesen Mieter nicht.
    const sent = (typeof sentAt === 'string' ? sentAt : sentAt(st.tenancyId))?.slice(0, 7)
    const a = letters[st.tenancyId]?.adjustment
    const from = a?.from
    if (sent === undefined) return []
    if (!a || a.newCents === null || !from) return []
    // Nur eine rechtzeitige frühere Ankündigung zählt (Nachprüfung K2: Monat nach dem Versandmonat), wie im Plan des Servers.
    if ((earlier[st.tenancyId] ?? []).some((e) => e.from === from && e.cents === a.newCents && e.heatingCents === (a.heatingCents ?? null) && e.sentAt.slice(0, 7) < from)) return []
    if (from <= sent) return [`${st.tenantName}: Das Schreiben nennt ${monthLabel(from)}, der Monat hat am Tag des Versands schon begonnen. Eine Anpassung der Vorauszahlungen ist nur für die Zukunft möglich (BGH, VIII ZR 271/10, Leitsatz 2). ${way}`]
    // #1038: gegen die Vorgabe, mit der der Brief entstand (eingefroren), ohne Angabe der übernächste Monat
    const months = letters[st.tenancyId]?.dates?.adjustFromMonths ?? DEFAULT_ADJUST_FROM_MONTHS
    if (from < addMonths(sent, months)) return [`${st.tenantName}: Das Schreiben nennt ${monthLabel(from)}; der Versand liegt später als ${adjustRuleText(months, monthLabel(addMonths(sent, months)))}. ${way}`]
    return []
  })
}

// #762, Durchsicht M1: Das Anschreiben kündigt heute etwas anderes an als die schon übernommene Stufe dieser Abrechnung (oder sie
// steht nicht mehr in der Staffel). Dann nennt der Brief nicht den Monat der Übernahme, sondern einen neuen; ein Satz für
// „Zu prüfen“ mit beiden Beträgen und dem Weg.
// `m`: Marken der Gliederung für den Hinweis der Seite Abrechnung (#1014, pageNotices.ts).
export function takenConflictNotice(c: TakenConflict, m: TextMarks = NO_MARKS): { title: string; text: string } {
  const taken = `${fmtEuro(c.takenCents)} ab ${monthLabel(c.takenFrom)}`
  const head = c.stageGone
    ? `Für ${c.tenantName} wurde die angekündigte Vorauszahlung (${taken}) in die Staffel übernommen, steht dort aber nicht mehr so.`
    : `Für ${c.tenantName} ergibt die Abrechnung jetzt ${fmtEuro(c.newCents)}, in die Staffel übernommen sind ${taken}.`
  return {
    title: `Vorauszahlung weicht von der übernommenen ab (${c.tenantName}, ${c.unitName})`,
    text: `${head} ${c.newFrom === c.takenFrom
      ? `Der Brief kündigt deshalb ${fmtEuro(c.newCents)} ab ${monthLabel(c.newFrom)} an; in der Staffel stehen ab diesem Monat ${fmtEuro(c.takenCents)}.`
      : `Der Brief kündigt deshalb ${fmtEuro(c.newCents)} ab ${monthLabel(c.newFrom)} an, nicht rückwirkend ab ${monthLabel(c.takenFrom)}.`} ${m.todo}Passen Sie die Stufe in den Stammdaten beim Mietverhältnis an, oder wählen Sie über „Anschreiben bearbeiten“ Betrag und Monat.`,
  }
}

// #762, M3: was frühere, VERSENDETE Abschlüsse dieses Zeitraums je Mieter angekündigt haben, aus „Frühere Abschlüsse“
// (`HistoryEntry`, der Stand dort ist schon über `openFrozen` gelesen). Ein nicht versendeter hat nichts angekündigt.
export type Announced = { from: string; cents: number; heatingCents: number | null; sentAt: string }
export function announcedBefore(history: readonly (SentSource & { settlement: unknown })[]): Record<string, Announced[]> {
  const out: Record<string, Announced[]> = {}
  for (const h of history) {
    if (h.settlement === null || typeof h.settlement !== 'object') continue
    const letters: unknown = Reflect.get(h.settlement, 'letters')
    if (letters === null || typeof letters !== 'object') continue
    for (const [id, l] of Object.entries(letters)) {
      const a: unknown = l !== null && typeof l === 'object' ? Reflect.get(l, 'adjustment') : null
      if (a === null || typeof a !== 'object') continue
      const from: unknown = Reflect.get(a, 'from')
      const cents: unknown = Reflect.get(a, 'newCents')
      const heating: unknown = Reflect.get(a, 'heatingCents')
      const sentAt = tenantSentAt(h, id)
      if (sentAt === null || typeof from !== 'string' || typeof cents !== 'number') continue
      ;(out[id] ??= []).push({ from, cents, heatingCents: typeof heating === 'number' ? heating : null, sentAt })
    }
  }
  return out
}
