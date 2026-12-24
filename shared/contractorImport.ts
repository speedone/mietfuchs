// Dienstleister aus einer CSV-Datei einlesen (#1277): was Server (tableImport/contractorImport.ts) und Fenster
// (ContractorImportDrawer.tsx) teilen. `mobile`, Vor- und Nachname, Straße, PLZ und Ort gibt es nur in der Tabelle; daraus
// werden Telefon oder Notiz, Name oder Ansprechpartner und die Anschrift.
import type { ContractorBatch } from './contractors.ts'

export const CONTRACTOR_IMPORT_COLUMNS = [
  { id: 'name', label: 'Name oder Firma' }, { id: 'firstName', label: 'Vorname' }, { id: 'lastName', label: 'Nachname' },
  { id: 'trade', label: 'Gewerk' }, { id: 'contactPerson', label: 'Ansprechpartner' },
  { id: 'phone', label: 'Telefon' }, { id: 'mobile', label: 'Mobil' }, { id: 'emergencyPhone', label: 'Notdienst' }, { id: 'email', label: 'E-Mail' },
  { id: 'address', label: 'Anschrift' }, { id: 'street', label: 'Straße' }, { id: 'houseNumber', label: 'Hausnummer' }, { id: 'postcode', label: 'PLZ' }, { id: 'city', label: 'Ort' }, { id: 'country', label: 'Land' },
  { id: 'customerNumber', label: 'Ihre Kundennummer' }, { id: 'note', label: 'Notiz' },
] as const
export type ContractorImportColumn = (typeof CONTRACTOR_IMPORT_COLUMNS)[number]['id']

// Die Antwort je Zeile: anlegen, auslassen, das Leere ergänzen (`fill`, beim Doppeleintrag und bei `differs` mit der Kennung `fill:<id>`)
export type ContractorImportAnswer = 'create' | 'skip' | 'fill' | `fill:${string}`
export type ContractorImportDecisions = {
  // Ob die Datei eine Zeile mit Spaltennamen hat; ohne Angabe entscheidet es der Server
  header?: boolean
  // Je Spalte das Ziel, `null`: nicht einlesen; ohne Angabe der Vorschlag
  columns?: (ContractorImportColumn | null)[]
  answers: Record<string, ContractorImportAnswer>
}
// new: neu · similar: möglicher Doppeleintrag · fill: steht im Verzeichnis, dort fehlen Angaben · known: nichts zu ergänzen ·
// repeated: derselbe Name steht schon weiter oben in der Datei · heading: nur Spaltennamen · rejected: nicht lesbar
export type ContractorImportKind = 'new' | 'similar' | 'fill' | 'known' | 'repeated' | 'heading' | 'rejected'
export type ContractorImportRow = {
  line: number
  name: string
  kind: ContractorImportKind
  // Was „Einlesen“ mit der Zeile täte; `null`: nichts
  action: 'create' | 'fill' | null
  details: { label: string; value: string }[]
  // Wo ergänzt werden kann, mit den Feldern, die dort leer sind
  targets: { id: string; name: string; fields: string[] }[]
  // Bei `repeated`, `fill` und `known`: der Name, unter dem „anlegen“ die Zeile anlegt. Namen sind eindeutig, deshalb trägt ein
  // Zweiter gleichen Namens seinen Ort dahinter
  createAs?: string
  // Eine vorhandene Angabe weicht ab, es kann jemand anderes sein: Ergänzt wird nur mit `fill:<id>`, nie über die Sammelwahl
  differs?: true
  // Bei `new`: heißt wie eine Spalte und steht, wo die Überschrift stünde; angelegt wird nur nach Antwort
  asks?: true
  notes: string[]
}
export type ContractorImportPreview = {
  header: boolean
  // Wo die Spaltennamen stehen, wenn nicht in der ersten Zeile (eine Titelzeile darüber)
  headerLine: number | null
  // Was an der ganzen Tabelle auffällt
  notices: { level: 'hint' | 'warning'; text: string }[]
  // `sample`: der erste gefüllte Wert; `null` bei einer ganz leeren Spalte
  columns: { name: string; sample: string | null; target: ContractorImportColumn | null }[]
  // Was an den Spalten fehlt, bevor es eine Vorschau gibt
  problem: string | null
  rows: ContractorImportRow[]
  summary: { total: number; create: number; fill: number; undecided: number; rejected: number }
  ready: boolean
  token: string
}
export type ContractorImportPlan = Omit<ContractorImportPreview, 'token'> & { batch: ContractorBatch }
