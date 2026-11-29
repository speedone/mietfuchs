// Die Frage „Wie zahlt der Mieter die Nebenkosten?“ im Formular des Mietverhältnisses (#765). Sie steht vor den
// Beträgen, und welche Staffeln darunter stehen, richtet sich nach der Antwort: bei Abrechnung die Vorauszahlung, bei
// einer Pauschale die Pauschale, bei „in der Miete enthalten“ keine. Rein, ohne React; die Darstellung steht in
// Stammdaten.tsx, die Regeln der Berechnung in calc.ts.
import type { CostModel, HeatingModel } from './types'
import { showsFlatRates } from './tenancyModel'

export const COST_MODEL_QUESTION = 'Wie zahlt der Mieter die Nebenkosten?'

type Row = { from: string; amount: string }
type ModelForm = { costModel: CostModel; heatingModel: HeatingModel; prepayments: readonly Row[]; flatRates: readonly Row[] }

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
export const FLAT_RATE_TAKEOVER_TEXT = 'Bei einer Pauschale wird nichts abgerechnet. Die eingetragene Vorauszahlung können Sie mit ihren Monaten als Pauschale übernehmen.'

// Die Übernahme: Die Zeilen der Vorauszahlung mit Inhalt werden die Pauschale, die Vorauszahlung ist danach leer.
export function takeOverAsFlatRate<F extends ModelForm>(f: F): F {
  return { ...f, flatRates: f.prepayments.filter((r) => r.from.trim() !== '' || r.amount.trim() !== '').map((r) => ({ ...r })), prepayments: [{ from: '', amount: '' }] }
}
