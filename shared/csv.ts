// Zellen einer CSV-Datei, wie jede Datei von Mietfuchs sie schreibt (docs/daten-backup.md, „Exporte und ihre Form“):
// Semikolon, deutsche Beträge ohne Tausenderpunkt, Textfelder gegen Formeln entschärft. In shared/, seit auch die
// Oberfläche eine Liste als Datei speichert (#1139, client/src/listExport.ts); vorher in server/src/taxReceipts.ts.
export const euro = (cents: number): string => (cents / 100).toFixed(2).replace('.', ',')

export const csvField = (value: string): string => (/[;"\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)

// Ein Textfeld, das mit = + - @ (oder Tab, Wagenrücklauf) beginnt, liest eine Tabellenkalkulation
// als Formel. Rechnungssteller und Beschreibung können aus der KI-Auswertung eines fremden Belegs
// stammen, deshalb wird entschärft: ein Apostroph davor, wie es die OWASP-Empfehlung zur
// CSV-Einschleusung vorsieht. Beträge sind keine Textfelder; eine Gutschrift bleibt „-5,00“.
export const textField = (value: string): string => csvField(/^[=+\-@]/.test(value.replace(/^[\s\u00a0\ufeff]+/, '')) || /^[\t\r]/.test(value) ? `'${value}` : value)
