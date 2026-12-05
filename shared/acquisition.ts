// Frist der anschaffungsnahen Herstellungskosten (§ 6 Abs. 1 Nr. 1a EStG, #261, #96 PR 2), für Server (Summe,
// server/src/taxAcquisition.ts) und Oberfläche (Hinweis, client/src/taxView.ts). Eine Stelle für den Zeitraum.
//
// § 6 Abs. 1 Nr. 1a Satz 1 EStG: Maßnahmen, „die innerhalb von drei Jahren nach der Anschaffung des Gebäudes durchgeführt
// werden“. Der Dreijahreszeitraum läuft taggenau ab dem Übergang von Besitz, Gefahr, Nutzungen und Lasten (BMF-Schreiben
// vom 26.01.2026, IV C 1 - S 2253/00082/001/064, Rn. 62). Gerechnet nach §§ 187 Abs. 1, 188 Abs. 2 BGB (über § 108 AO):
// Der Tag des Übergangs zählt nicht mit, die Frist endet mit dem Tag, der durch seine Zahl dem Übergang entspricht
// (01.07.2023 bis 01.07.2026); fehlt dieser Tag im letzten Monat, mit dessen letztem Tag (§ 188 Abs. 3 BGB, ein 29.02. am
// 28.02.). Wo die Auslegung einen Tag früher enden ließe, nimmt der Hinweis das spätere Ende: Er soll nicht zu früh schweigen.
// Ist nur der Kaufvertrag eingetragen, liegt der Übergang danach; dann ein Jahr länger (großzügig).
import { estgAcquisitionRelated } from './law/estg.ts'
import { LAW_AS_OF, valueAt } from './law/register.ts'
import type { Property } from './types.ts'

// Ab welchem Anteil der Grenze gewarnt wird, wenn am Objekt nichts eingetragen ist (Entwurf 8.3, Voreinstellung 80).
export const ACQUISITION_WARN_PERCENT_DEFAULT = 80

export type AcquisitionDates = Partial<Pick<Property, 'ownershipTransferOn' | 'purchaseContractOn'>>
export type AcquisitionWindow = { from: string; until: string; basis: 'transfer' | 'contract' }

export function sameDayYearsLater(from: string, years: number): string {
  const [y = 0, m = 1, d = 1] = from.split('-').map(Number)
  const day = new Date(Date.UTC(y + years, m - 1, d))
  // Ein 29.02.: Date.UTC rollt auf den 01.03.; dann der letzte Tag des Februars.
  const end = day.getUTCMonth() !== m - 1 ? new Date(Date.UTC(y + years, m, 0)) : day
  return end.toISOString().slice(0, 10)
}

// Der Zeitraum nach dem Eigentumsübergang, sonst nach dem Kaufvertrag (ein Jahr länger); ohne beides `null`. Die Jahre
// aus dem Register mit dem Rechtsstand von heute (`LAW_AS_OF`), wie die Texte: Das Register kennt die Norm erst ab
// 01.01.2004 (`timing: 'eventDate'` meint den Beginn der Baumaßnahme), ein früherer Übergang darf den Hinweis nicht
// abbrechen (Durchsicht M1).
export function acquisitionWindow(dates: AcquisitionDates | null): AcquisitionWindow | null {
  const transfer = dates?.ownershipTransferOn ?? null
  const contract = dates?.purchaseContractOn ?? null
  const from = transfer ?? contract
  if (from === null) return null
  const years = valueAt(estgAcquisitionRelated, LAW_AS_OF).years
  return { from, until: sameDayYearsLater(from, transfer !== null ? years : years + 1), basis: transfer !== null ? 'transfer' : 'contract' }
}

// Berührt das Steuerjahr den Zeitraum oder das Kalenderjahr danach (bis zum Fristende Ausgeführtes kann später bezahlt
// sein, Rn. 63)?
export const yearTouchesWindow = (year: number, w: AcquisitionWindow): boolean =>
  year >= Number(w.from.slice(0, 4)) && year <= Number(w.until.slice(0, 4)) + 1
