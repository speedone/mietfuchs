// Eine Liste als Blatt zum Drucken (components/ListPrint.tsx): Titel, Angaben im Kopf, Spalten und Zeilen als Text. Was
// darin steht, entscheidet die Seite (etwa maintenanceList.ts, #1125) oder die Beschreibung der Liste (`listPlan` in
// listExport.ts, #1140). Ein Zeilenumbruch in einer Zelle beginnt eine neue Zeile.
// `wraps`: eine Zahlenspalte, deren Zelle auch Worte trägt (Müllmeldung: „0 selbst, nicht gezählt“) und deshalb umbricht
// `fill`: leere Spalte zum Eintragen von Hand, breit und hoch genug dafür (#1262)
export type PrintColumn = { label: string; num?: true; wraps?: true; fill?: true }
export type PrintRows = readonly (readonly string[])[]
// Ein Teil mit eigener Überschrift, darin Gruppen mit Kopfzeile (`head`, null: ohne). Berichte (#1144): `columns` eigene
// Spalten dieses Teils statt der des Blatts, `foot` eine Summenzeile unter der Gruppe, je Spalte eine Zelle, `strong` die Nummern
// der Zeilen, die eine Zwischensumme sind; `notes` Sätze
// unter der Tabelle; `headed`: Der Titel steht im Tabellenkopf, der sich je Seite wiederholt, statt darüber (Tabellen, die über eine
// Seite reichen können); `ownPage`: beginnt dazu auf einer neuen Seite;
// `keepGroups`: Eine Gruppe wird nicht über zwei Seiten gerissen (nur, wo jede kürzer als eine Seite ist).
export type PrintSection = { title: string | null; ownPage?: true; headed?: true; keepGroups?: true; notes?: readonly string[]; columns?: readonly PrintColumn[]; groups: readonly { head: string | null; rows: PrintRows; foot?: readonly string[]; strong?: readonly number[] }[] }
export type PrintList = {
  title: string
  facts: readonly { label: string; value: string }[]
  // Kennungen der Objekte, die wirklich auf dem Blatt stehen, wo das weniger sind als gewählt (Vermieter im Kopf, #1223)
  about?: readonly (string | null)[]
  // Sätze über der Tabelle, wo sie sonst allein auf einer Seite stünden
  intro?: readonly string[]
  columns: readonly PrintColumn[]
  // Entweder alle Zeilen in einer Tabelle oder `sections`
  rows: PrintRows
  sections?: readonly PrintSection[]
  // Unter der Tabelle: „Gesamt: …“
  total?: string | null
  // Sätze unter allem: was gezählt ist und was fehlt; an einem Teil (`PrintSection.notes`) unter diesem
  notes?: readonly string[]
}

export const printSections = (list: PrintList): readonly PrintSection[] => list.sections ?? [{ title: null, groups: [{ head: null, rows: list.rows }] }]
export const isHeaded = (s: PrintSection): boolean => s.title !== null && (s.ownPage === true || s.headed === true)
export const isPrintListEmpty = (list: PrintList): boolean => printSections(list).every((s) => s.groups.every((g) => g.rows.length === 0))
// Ab so vielen Spalten die kleinere Schrift, sonst schiebt sich A4 quer zu
const DENSE_FROM = 9
export const isDense = (list: PrintList): boolean => Math.max(list.columns.length, ...(list.sections ?? []).map((s) => s.columns?.length ?? 0)) >= DENSE_FROM
