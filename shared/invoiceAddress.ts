// Anschrift aus einem Freitext für die Rechnung (#316, BR-08 bis BR-11) und was an ihr fehlt. Hier und nicht im Server,
// weil der Hinweis „Rechnung noch nicht ausgestellt“ (server/src/invoice.ts) und das Feld „Anschrift des Vermieters“
// (Einstellungen, Objekt) dieselbe Regel brauchen, und weil der Knopf am Hinweis an den Sätzen erkennt, wohin er führt.
import type { EInvoiceAddress } from './types.ts'

// Zeilen getrennt an Komma oder Zeilenumbruch; die Zeile mit fünf Ziffern am Anfang ist Postleitzahl und Ort, die übrigen
// sind Straße und Zusatz (höchstens drei Zeilen in CII). Praxistest 0.22: Fehlt das Trennzeichen („Lindenweg 2 12345
// Musterstadt“, etwa nach einem Einfügen, bei dem das einzeilige Feld den Umbruch verlor), gilt eine Zeile, die auf
// Leerzeichen, fünf Ziffern und einen Ort endet, als Straße mit Postleitzahl und Ort. Das Land ist Deutschland.
export function splitAddress(text: string): EInvoiceAddress {
  let parts = text.split(/[\n,]/).map((s) => s.trim()).filter((s) => s !== '' && !/^deutschland$/i.test(s))
  if (!parts.some((s) => /^\d{5}\s+\S/.test(s))) {
    parts = parts.flatMap((s) => {
      // Durchsicht K2: nur, wenn hinter der Postleitzahl ein Ort ohne Ziffern folgt („Gewerbepark 12345 Halle 3“ bleibt).
      const m = /^(.*\S)\s+(\d{5}\s+[^\d\s][^\d]*)$/.exec(s)
      return m ? [m[1] ?? '', m[2] ?? ''] : [s]
    })
  }
  const at = parts.findIndex((s) => /^\d{5}\s+\S/.test(s))
  if (at < 0) return { lines: parts.slice(0, 3), postcode: '', city: '', country: 'DE' }
  const m = /^(\d{5})\s+(.+)$/.exec(parts[at] ?? '') ?? ['', '', '']
  return { lines: parts.filter((_, i) => i !== at).slice(0, 3), postcode: m[1] ?? '', city: (m[2] ?? '').trim(), country: 'DE' }
}

// Was an einer eingetragenen Anschrift für eine Rechnung fehlt; `null`, wenn sie vollständig ist oder leer (leer meldet
// der Aufrufer selbst).
export function addressGap(text: string): string | null {
  if (text.trim() === '') return null
  const a = splitAddress(text)
  if (a.postcode === '') return 'Postleitzahl und Ort fehlen oder sind nicht erkannt (fünfstellige Postleitzahl, dann der Ort, mit Komma oder neuer Zeile nach der Straße)'
  if (a.lines.length === 0) return 'Straße und Hausnummer fehlen'
  return null
}

// Der Hinweis am Feld „Anschrift des Vermieters“, nur wo Rechnungen mit Umsatzsteuer entstehen können (wer keine
// Umsatzsteuer hat, merkt nichts).
export const addressFieldGap = (text: string, vatRelevant: boolean): string | undefined => {
  const gap = vatRelevant ? addressGap(text) : null
  return gap === null ? undefined : `Für eine Rechnung unvollständig: ${gap}.`
}

// Die Sätze des Hinweises `vat.invoice-data-missing`, an denen der Knopf „Hier beheben“ sein Ziel erkennt.
export const MISSING_LANDLORD_NAME = 'Ihr Name als Vermieter'
export const MISSING_LANDLORD_ADDRESS = 'Ihre Anschrift als Vermieter'
export const MISSING_TAX_ID = 'Ihre Steuernummer oder USt-IdNr. (Einstellungen oder Objekt)'
export const missingLandlordAddress = (text: string): string | null => {
  if (text.trim() === '') return `${MISSING_LANDLORD_ADDRESS} (Straße, Postleitzahl und Ort)`
  const gap = addressGap(text)
  return gap === null ? null : `${MISSING_LANDLORD_ADDRESS}: ${gap}`
}

// Ein Zeilenumbruch beim Einfügen in ein einzeiliges Feld ginge verloren („Lindenweg 212345 Musterstadt“); er wird ein
// Komma.
// Durchsicht K1: Ein Komma am Zeilenende fällt weg, sonst stünde es doppelt.
export const pastedAsLine = (text: string): string => text.split(/\s*\r?\n\s*/).map((s) => s.replace(/\s*,$/, '')).filter((s) => s !== '').join(', ')
