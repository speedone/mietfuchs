// Die Kodierung einer Textdatei der Bank, auch für Tabellen (tableImport/csv.ts).

// MT940 kommt ohne Angabe der Kodierung. Ist die Datei gültiges UTF-8, gilt das; sonst ist sie
// fast immer ISO-8859-1 bzw. Windows-1252, wie es deutsche Banken lange geschrieben haben.
export function decodeText(data: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    return new TextDecoder('windows-1252').decode(data)
  }
}
