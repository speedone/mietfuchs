// Zahl und Einheit zusammenhalten (#894). Der Text der Grundlage („60 von 560 m²“, calc.ts `basisText`) trennt sie mit
// einem normalen Leerzeichen; in der schmalen Spalte des Schlüssels stand „m²“ dann allein in der nächsten Zeile, am
// Bildschirm wie im Druck. Behoben wird erst beim Anzeigen: Der gespeicherte Text, die Exporte und die eingefrorenen
// Stände bleiben, wie sie sind. Die Einheit der Zähler ist freier Text, deshalb gilt jedes Wort nach einer Zahl als
// Einheit (außer „bis“ und „von“, die Bereiche und Verhältnisse führen). Um „von“ bleibt die Zeile umbrechbar: Mit
// gebundenem „von“ war „1.234,5 kWh von 9.876,5 kWh“ ein Stück, und die Kostentabelle wurde im Druck breiter als die
// Seite (CI, Druckbreite).
const NBSP = ' '

// Zahl in deutscher Schreibweise (1.095 / 12,5; endet auf eine Ziffer, Durchsicht: „5. Mai“ bleibt), danach ein
// Leerzeichen und ein Wort oder Zeichen wie %, ‰ und ²
const NUMBER_UNIT = /(\d+(?:[.,]\d+)*) (?=(?!bis\b|von\b)[\p{L}%°‰])/gu

export function keepUnitsTogether(text: string): string {
  return text.replace(NUMBER_UNIT, `$1${NBSP}`)
}
