// Die Frage „Wie zahlt der Mieter die Nebenkosten?“ im Formular des Mietverhältnisses (#765). Sie steht vor den
// Beträgen, und welche Staffeln darunter stehen, richtet sich nach der Antwort: bei Abrechnung die Vorauszahlung, bei
// einer Pauschale die Pauschale, bei „in der Miete enthalten“ keine. Rein, ohne React; die Darstellung steht in
// Stammdaten.tsx, die Regeln der Berechnung in calc.ts.
import type { CostModel, HeatingModel } from './types'
import { showsFlatRates } from './tenancyModel'
import { fmtEuro, parseEuro } from './api'
import { andList } from '../../shared/wording.ts'
import { monthLabel, parseMonthText } from './monthText'

export const COST_MODEL_QUESTION = 'Wie zahlt der Mieter die Betriebskosten?'

type Row = { from: string; amount: string }
type ModelForm = { costModel: CostModel; heatingModel: HeatingModel; prepayments: readonly Row[]; flatRates: readonly Row[]; heatingPrepayments?: readonly Row[] }

const hasContent = (rows: readonly Row[]): boolean => rows.some((r) => r.from.trim() !== '' || r.amount.trim() !== '')

// Wird noch etwas mit Vorauszahlung abgerechnet? Heizt der Mieter selbst, rechnet Mietfuchs Wartung und Betriebsstrom
// weiter ab (SELF_SUPPLY_TENANCY_HINT); deshalb zählt das mit.
const settlesSomething = (f: Pick<ModelForm, 'costModel' | 'heatingModel'>): boolean =>
  f.costModel === 'settlement' || f.heatingModel === 'settlement' || f.heatingModel === 'selfSupply'

// Welche Staffeln unter der Frage stehen. Eine eingetragene Vorauszahlung bleibt sichtbar, auch wenn nichts mehr
// abgerechnet wird: Gespeichert wird sie trotzdem (das Mietkonto führt sie im Soll), sie verschwände sonst still. Die
// Pauschale steht nur bei einer Pauschale, wie vorher; gespeichert wird sie auch nur dann.
export function amountGroups(f: ModelForm): { prepayment: boolean; flatRate: boolean } {
  return {
    prepayment: settlesSomething(f) || hasContent(f.prepayments),
    flatRate: showsFlatRates(f.costModel, f.heatingModel),
  }
}

// Bietet das Formular an, die Vorauszahlung als Pauschale zu übernehmen? Nur wenn nichts mehr abgerechnet wird, eine
// Pauschale gewählt ist, eine Vorauszahlung dasteht und die Pauschale noch leer ist. Wird ein Teil weiter abgerechnet,
// deckt die Vorauszahlung ihn noch; welcher Teil pauschal wird, weiß nur der Vertrag, also kein Angebot.
export function offersFlatRateTakeover(f: ModelForm): boolean {
  return showsFlatRates(f.costModel, f.heatingModel) && !settlesSomething(f) && hasContent(f.prepayments) && !hasContent(f.flatRates)
}

export const FLAT_RATE_TAKEOVER_LABEL = 'Vorauszahlung als Pauschale übernehmen'
export const FLAT_RATE_TAKEOVER_TEXT = 'Bei einer Pauschale wird nichts abgerechnet. Die eingetragene Vorauszahlung können Sie mit ihren Monaten als Pauschale übernehmen; eine eigene Heizvorauszahlung bleibt, wie sie ist.'

// Die Übernahme: Die Zeilen der Vorauszahlung mit Inhalt werden die Pauschale, die Vorauszahlung ist danach leer.
export function takeOverAsFlatRate<F extends ModelForm>(f: F): F {
  return { ...f, flatRates: f.prepayments.filter((r) => r.from.trim() !== '' || r.amount.trim() !== '').map((r) => ({ ...r })), prepayments: [{ from: '', amount: '' }] }
}

// ---------- Nacharbeit A1: kein Betrag geht still verloren ----------
// Grundsatz: Ein Wechsel des Modells löscht nie still einen eingetragenen Betrag. Die Übernahme als Pauschale ist
// umkehrbar, und was das Speichern verwerfen oder ohne Abrechnung stehen lassen würde, fragt das Formular vorher.

// Der Rückweg: wieder abgerechnet, keine Pauschale mehr gewählt, eine Pauschale eingetragen und keine Vorauszahlung.
export function offersPrepaymentTakeback(f: ModelForm): boolean {
  return !showsFlatRates(f.costModel, f.heatingModel) && settlesSomething(f) && hasContent(f.flatRates) && !hasContent(f.prepayments)
}
export const PREPAYMENT_TAKEBACK_LABEL = 'Pauschale als Vorauszahlung übernehmen'
export const prepaymentTakebackText = (f: ModelForm): string =>
  `Eingetragen ist noch eine Pauschale (${stagesText(f.flatRates)}). Ohne Pauschale wird sie nicht gespeichert; gilt sie als Vorauszahlung, übernehmen Sie sie mit ihren Monaten.`

export function takeBackAsPrepayment<F extends ModelForm>(f: F): F {
  return { ...f, prepayments: f.flatRates.filter((r) => r.from.trim() !== '' || r.amount.trim() !== '').map((r) => ({ ...r })), flatRates: [] }
}

// Die Stufen in Worten: „240,00 € ab Einzug und 280,00 € ab 01.2025“.
function stagesText(rows: readonly Row[]): string {
  const parts = rows.filter((r) => r.from.trim() !== '' || r.amount.trim() !== '').map((r, i) => {
    const cents = parseEuro(r.amount)
    const amount = cents === null ? r.amount.trim() : fmtEuro(cents)
    // Der Monat wie im Monatsfeld („April 2019“), nicht wie gespeichert.
    const month = parseMonthText(r.from)
    return `${amount} ab ${month.kind === 'month' ? monthLabel(month.key) : r.from.trim() || (i === 0 ? 'Einzug' : '?')}`
  })
  return andList(parts)
}

type SaveQuestion = { title: string; message: string; confirmLabel: string; cancelLabel: string; danger: boolean }

// Die Rückfragen vor dem Speichern, in dieser Reihenfolge; das Formular stellt sie nacheinander. `stored`: das
// gespeicherte Modell, `null` beim Anlegen.
// - Eine eingetragene Pauschale ohne Pauschal-Modell würde verworfen (gespeichert wird die Pauschale nur dann, sonst
//   verlangte das Mietkonto sie neben der Vorauszahlung, monthSoll zählt beide): nur „verwerfen und speichern“ oder zurück.
// - Eine Vorauszahlung bliebe bei einem Modell ohne Abrechnung stehen (das Mietkonto verlangt sie weiter): gefragt nur
//   nach einem Wechsel des Modells oder beim Anlegen, nicht bei jedem Speichern eines schon so gespeicherten.
// - Ebenso eine eigene Heizvorauszahlung, wenn Heizung und Warmwasser in der Miete enthalten oder pauschal sind.
export function costModelSaveQuestions(f: ModelForm, stored: Pick<ModelForm, 'costModel' | 'heatingModel'> | null): SaveQuestion[] {
  const out: SaveQuestion[] = []
  if (!showsFlatRates(f.costModel, f.heatingModel) && hasContent(f.flatRates)) {
    const back = offersPrepaymentTakeback(f) ? ` Soll sie als Vorauszahlung gelten, wählen Sie „Zurück zum Formular“ und dort „${PREPAYMENT_TAKEBACK_LABEL}“.` : ''
    out.push({
      title: 'Pauschale wird nicht gespeichert',
      message: `Die Betriebskosten sind nicht mehr als Pauschale gewählt. Die eingetragene Pauschale (${stagesText(f.flatRates)}) wird deshalb nicht gespeichert und ist danach weg.${back}`,
      confirmLabel: 'Pauschale verwerfen und speichern',
      cancelLabel: 'Zurück zum Formular',
      danger: true,
    })
  }
  const changed = stored === null || stored.costModel !== f.costModel || stored.heatingModel !== f.heatingModel
  if (changed && !settlesSomething(f) && hasContent(f.prepayments)) {
    const flat = offersFlatRateTakeover(f) ? ` Gilt sie als Pauschale, wählen Sie „Zurück zum Formular“ und „${FLAT_RATE_TAKEOVER_LABEL}“.` : ''
    out.push({
      title: 'Vorauszahlung ohne Abrechnung',
      message: `Es wird nichts mehr mit Vorauszahlung abgerechnet, die Vorauszahlung (${stagesText(f.prepayments)}) bleibt aber eingetragen: Das Mietkonto verlangt sie weiter jeden Monat neben der Miete.${flat} Ist sie in der Miete enthalten, leeren Sie die Staffel.`,
      confirmLabel: 'Trotzdem speichern',
      cancelLabel: 'Zurück zum Formular',
      danger: false,
    })
  }
  // #761: Eine Pauschale gewählt, aber keine eingetragen: Das Mietkonto verlangt keine, und der Teil wird nicht abgerechnet.
  // Vorher ohne Rückfrage; bei weiter abgerechnetem Teil rechnete die Abrechnung die alte Vorauszahlung still ganz gegen
  // diesen Teil an. Nicht, wo die Frage „Vorauszahlung ohne Abrechnung“ schon kommt (sie bietet die Übernahme an).
  const noPrepaymentQuestion = !(changed && !settlesSomething(f) && hasContent(f.prepayments))
  if (changed && showsFlatRates(f.costModel, f.heatingModel) && !hasContent(f.flatRates) && noPrepaymentQuestion) {
    const settled = f.costModel === 'settlement' ? 'die übrigen Betriebskosten' : 'Heizung und Warmwasser'
    const keep = settlesSomething(f) && hasContent(f.prepayments)
      ? ` Die eingetragene Vorauszahlung (${stagesText(f.prepayments)}) bleibt und wird in der Abrechnung ganz auf ${settled} angerechnet. Gehört ein Teil davon jetzt zur Pauschale, tragen Sie ihn als Pauschale ein und senken Sie die Vorauszahlung.`
      : ''
    out.push({
      title: 'Pauschale nicht eingetragen',
      message: `Gewählt ist eine Pauschale, eingetragen ist aber keine: Das Mietkonto verlangt dann keine Pauschale neben der Miete, und abgerechnet wird dieser Teil nicht.${keep}`,
      confirmLabel: 'Ohne Pauschale speichern',
      cancelLabel: 'Zurück zum Formular',
      danger: false,
    })
  }
  const heatingChanged = stored === null || stored.heatingModel !== f.heatingModel
  if (heatingChanged && (f.heatingModel === 'inclusive' || f.heatingModel === 'flatRate') && hasContent(f.heatingPrepayments ?? [])) {
    out.push({
      title: 'Heizvorauszahlung ohne Abrechnung',
      message: `Heizung und Warmwasser werden nicht mehr abgerechnet, die eigene Heizvorauszahlung (${stagesText(f.heatingPrepayments ?? [])}) bleibt aber eingetragen: Das Mietkonto verlangt sie weiter jeden Monat neben der Miete. Ist sie in der Miete enthalten oder in der Pauschale, leeren Sie ihre Staffel.`,
      confirmLabel: 'Trotzdem speichern',
      cancelLabel: 'Zurück zum Formular',
      danger: false,
    })
  }
  return out
}

export const costModelSaveQuestion = (f: ModelForm, stored: Pick<ModelForm, 'costModel' | 'heatingModel'> | null): SaveQuestion | null =>
  costModelSaveQuestions(f, stored)[0] ?? null

// Nacharbeit B3: Wird ein Teil weiter abgerechnet, bietet das Formular keine Übernahme an, denn die Vorauszahlung deckt
// diesen Teil noch; welcher Betrag pauschal wird, weiß nur der Vertrag. Ein Satz sagt es, solange eine Vorauszahlung steht.
export function partialFlatRateNote(f: ModelForm): string | null {
  if (!showsFlatRates(f.costModel, f.heatingModel) || !settlesSomething(f) || !hasContent(f.prepayments)) return null
  const rest = f.costModel === 'flatRate' ? 'Heizung und Warmwasser' : 'die übrigen Betriebskosten'
  return `Die Vorauszahlung gilt weiter für ${rest}, die abgerechnet werden; den pauschalen Teil tragen Sie unten als Pauschale ein. Mietfuchs übernimmt dafür nichts von selbst, denn wie sich der Betrag aufteilt, steht nur im Vertrag.`
}
