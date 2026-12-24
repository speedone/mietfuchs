// Vermieter, Bankverbindung und Zahlungsfrist, wie sie auf Abrechnung, Anschreiben und Steuerübersicht
// stehen (#92). Am Objekt dürfen sie abweichen, etwa beim Haus der Eltern oder einer
// Erbengemeinschaft; `null` heißt dort „die Vorgabe aus den Einstellungen gilt“. Eine leere
// Angabe ist dagegen eine Angabe und bleibt stehen. Hier, weil auch der Server das Anschreiben
// mit diesen Angaben füllt (#415).
import type { Property, Settings } from './types.ts'
import { formatIban } from './iban.ts'
import { splitAddress } from './invoiceAddress.ts'
import { andList } from './wording.ts'

export type EffectiveLandlord = { landlordName: string, iban: string, paymentDeadlineDays: number, landlordAddress: string, landlordContact: string }

export function effectiveLandlord(
  property: Pick<Property, 'landlordName' | 'iban' | 'paymentDeadlineDays' | 'landlordAddress' | 'landlordContact'> | null,
  settings: Pick<Settings, 'landlordName' | 'iban' | 'paymentDeadlineDays' | 'landlordAddress' | 'landlordContact'>,
): EffectiveLandlord {
  return {
    landlordName: property?.landlordName ?? settings.landlordName,
    iban: property?.iban ?? settings.iban,
    paymentDeadlineDays: property?.paymentDeadlineDays ?? settings.paymentDeadlineDays,
    // Teil 2 von #415: Anschrift und Kontakt des Vermieters, am Objekt wie die übrigen abweichend.
    landlordAddress: (property?.landlordAddress ?? settings.landlordAddress ?? '').trim(),
    landlordContact: (property?.landlordContact ?? settings.landlordContact ?? '').trim(),
  }
}

// Führt das Objekt einen anderen Vermieter als die Einstellungen (#761)? Verglichen ohne Groß- und Kleinschreibung und mit
// zusammengezogenem Leerraum: eine andere Schreibweise desselben Namens ist derselbe Vermieter.
const sameName = (a: string): string => a.trim().replace(/\s+/g, ' ').toLocaleLowerCase('de-DE')
export function otherLandlord(
  property: Pick<Property, 'landlordName'> | null,
  settings: Pick<Settings, 'landlordName'>,
): boolean {
  const own = property?.landlordName ?? null
  return own !== null && own.trim() !== '' && sameName(own) !== sameName(settings.landlordName)
}

// Die Anschrift neben dem Namen auf Berichten, Listen und Steuerübersicht (#1223). Anders als im Brief, der sie erbt und danach
// fragt (#761), gilt die aus den Einstellungen hier nicht für einen anderen Vermieter: Ohne eigene steht nur sein Name da.
export function sheetAddress(
  property: Parameters<typeof effectiveLandlord>[0],
  settings: Parameters<typeof effectiveLandlord>[1],
): string {
  return (property?.landlordAddress ?? null) === null && otherLandlord(property, settings) ? '' : effectiveLandlord(property, settings).landlordAddress
}

// Der Vermieter im Kopf gedruckter Berichte und Listen (#1223), `null` ohne den Schalter oder ohne Namen. `properties`: die
// Objekte, von denen das Blatt handelt. Mehrere Vermieter stehen alle mit Namen da, die Anschrift nur, wenn sie für jedes
// Objekt dieselbe ist. Ein Objekt ohne Namen wird genannt, sonst gälte der eines anderen auch dafür.
type SheetProperty = Pick<Property, 'name' | 'landlordName' | 'iban' | 'paymentDeadlineDays' | 'landlordAddress' | 'landlordContact'>
export type SheetLandlordSettings = Pick<Settings, 'landlordName' | 'iban' | 'paymentDeadlineDays' | 'landlordAddress' | 'landlordContact' | 'printLandlord'>
export function sheetLandlord(properties: readonly SheetProperty[], settings: SheetLandlordSettings | null | undefined): string | null {
  if (settings?.printLandlord !== true) return null
  const all = properties.map((p) => ({ property: p.name.trim(), landlordName: effectiveLandlord(p, settings).landlordName, landlordAddress: sheetAddress(p, settings) }))
  const names = all.map((l) => l.landlordName.trim()).filter((n, i, list) => n !== '' && list.findIndex((x) => sameName(x) === sameName(n)) === i)
  if (names.length === 0) return null
  const unnamed = all.filter((l) => l.landlordName.trim() === '').map((l) => l.property)
  const first = all[0]?.landlordAddress ?? ''
  const address = unnamed.length === 0 && first !== '' && all.every((l) => sameName(l.landlordAddress) === sameName(first)) ? first : ''
  const shown = [andList(names), address].filter((x) => x !== '').join(' · ')
  return unnamed.length > 0 ? `${shown} (nicht eingetragen für ${andList(unnamed)})` : shown
}

// Was ein Objekt aus den Einstellungen erbt (#761): Anschrift, Kontakt und IBAN, die am Objekt leer (`null`) sind und in den
// Einstellungen einen Wert haben, im Wortlaut. Geerbt wird wie bisher (`effectiveLandlord`); die Oberfläche zeigt es nur an
// und fragt bei einem anderen Vermieter nach.
export type InheritedField = 'landlordAddress' | 'landlordContact' | 'iban'
export type Inherited = { field: InheritedField; label: string; value: string }
export const INHERITED_LABELS: Record<InheritedField, string> = { landlordAddress: 'Anschrift', landlordContact: 'Kontakt', iban: 'IBAN' }
export function inheritedFromSettings(
  property: Pick<Property, 'iban' | 'landlordAddress' | 'landlordContact'>,
  settings: Pick<Settings, 'iban' | 'landlordAddress' | 'landlordContact'>,
): Inherited[] {
  const pick = (field: InheritedField, own: string | null | undefined, from: string | null | undefined, show: (v: string) => string = (v) => v): Inherited[] =>
    (own ?? null) === null && (from ?? '').trim() !== '' ? [{ field, label: INHERITED_LABELS[field], value: show((from ?? '').trim()) }] : []
  return [
    ...pick('landlordAddress', property.landlordAddress, settings.landlordAddress),
    ...pick('landlordContact', property.landlordContact, settings.landlordContact),
    ...pick('iban', property.iban, settings.iban, formatIban),
  ]
}
// Bei einem anderen Vermieter am Objekt: was er aus den Einstellungen erbt (sonst nichts).
export const inheritedForOther = (
  property: Pick<Property, 'landlordName' | 'iban' | 'landlordAddress' | 'landlordContact'> | null,
  settings: Pick<Settings, 'landlordName' | 'iban' | 'landlordAddress' | 'landlordContact'>,
): Inherited[] => (property && otherLandlord(property, settings) ? inheritedFromSettings(property, settings) : [])
export const inheritedText = (list: readonly Inherited[]): string => list.map((x) => `${x.label} „${x.value}“`).join(', ')

// Die Rücksendeangabe über der Anschrift (#415): mit eigener Anschrift des Vermieters „Name · Anschrift“,
// sonst wie bisher die Kopfzeile mit Objekt und dessen Adresse.
export function returnLine(landlord: Pick<EffectiveLandlord, 'landlordName' | 'landlordAddress'>, property: Pick<Property, 'name' | 'address'> | null | undefined): string {
  if (landlord.landlordAddress === '') return letterhead(landlord.landlordName, property)
  return [landlord.landlordName.trim(), landlord.landlordAddress].filter((x) => x !== '').join(' · ')
}

// Die Fußzeile des Briefs mit Kontakt und Bank (#415, Teil 2): nur, was es gibt, getrennt mit „·“.
export function footerLine(landlord: Pick<EffectiveLandlord, 'landlordName' | 'landlordAddress' | 'landlordContact' | 'iban'>): string {
  const iban = landlord.iban.trim() === '' ? '' : `IBAN ${formatIban(landlord.iban)}`
  return [landlord.landlordName.trim(), landlord.landlordAddress, landlord.landlordContact, iban].filter((x) => x !== '').join(' · ')
}

// Die Kopfzeile über Abrechnung und Steuerübersicht: Vermieter, Objekt und Adresse, getrennt mit
// „·“. Der Trenner steht nur zwischen Angaben, die es gibt (#142); ohne Adresse endete die Zeile
// sonst mit „Haus Birke ·“.
// Die Anschrift des Mieters auf der gedruckten Abrechnung (N5): eine abweichende Anschrift für den
// Schriftverkehr geht vor (etwa nach dem Auszug), sonst die Adresse des Objekts. Ohne Adresse steht nur, was es gibt.
// Die eigene Anschrift ist eine Zeile „Straße, PLZ Ort“ (#229); jedes Komma und jeder Umbruch beginnt eine Zeile im
// Anschriftfeld, damit auch „c/o …“ oder ein Zusatz wie „Hinterhaus“ auf eigener Zeile steht (DIN 5008). Die Adresse
// des Objekts trennt weiter nur vor der Postleitzahl.
//
// Die Lage der Wohnung („EG links“) steht nicht in der Anschrift (Druck, #415): Sie gehört in Betreff und Kopf der
// Abrechnung; die Post stellt nach Name, Straße und Ort zu. Bis dahin stand sie als zweite Zeile da, und so ist sie in
// abgeschlossenen Abrechnungen eingefroren (`formerRecipientLines`).
// Die Einheit, deren Anschrift gilt (#964, Durchsicht M1): die eigene Angabe, ohne sie bei einem Zimmer (#573) die seiner
// Wohnung, denn das Zimmer liegt in deren Eingang. Die einzige Stelle, an der das aufgelöst wird; wer eine Einheit für Brief,
// Rechnung oder Müllmeldung hat, reicht sie mit der Liste der Einheiten hier durch und gibt das Ergebnis an `unitAddress`.
// Ohne die Wohnung in der Liste bleibt es beim Zimmer (dann gilt die Anschrift des Objekts).
export type EntranceUnit = { id?: string; address?: string | null; parentUnitId?: string | null }
export function entranceOf(unit: EntranceUnit | null | undefined, units: readonly EntranceUnit[]): Pick<EntranceUnit, 'address'> | null {
  if (!unit) return null
  if ((unit.address ?? '').trim() !== '' || !unit.parentUnitId) return unit
  return units.find((u) => u.id === unit.parentUnitId) ?? unit
}

// Hat eine eingetragene Anschrift schon einen Ort? Nur, wenn eine Postleitzahl dasteht (auch „D-12345“). Ein letzter Teil
// ohne Ziffer ist oft ein Zusatz („Lindenweg 12a, Hinterhaus“, „Aufgang B“) und kein Ort (Nachprüfung #964); dann kommen
// Postleitzahl und Ort des Objekts dazu, ein doppelt genannter Ort schadet nicht.
const hasPlace = (text: string): boolean => /(?:^|[\s,])(?:D-)?\d{5}\b/.test(text)

// Die Anschrift einer Wohnung (#964): eingetragen an der Einheit (Hausnummer ihres Eingangs), sonst die des Objekts. Hat
// die Angabe keine Postleitzahl („Lindenweg 12a“), kommen Postleitzahl und Ort des Objekts dazu (gelesen mit `splitAddress`, wie die
// Anschrift einer Rechnung, „D-12345“ ohne Länderkennung), denn eingetragen wird meist nur die Hausnummer des Eingangs. Für
// die Briefanschrift (`recipientLines` mit `premisesOf`), die Mietsache im Kopf der Schreiben und die Eingänge der
// Müllmeldung. Ein Zimmer erst über `entranceOf`.
export function unitAddress(
  unit: { address?: string | null } | null | undefined,
  property: Pick<Property, 'address'> | null | undefined,
): string {
  const base = (property?.address ?? '').trim()
  const own = (unit?.address ?? '').trim()
  if (own === '') return base
  if (hasPlace(own)) return own
  const place = splitAddress(base.replace(/(^|[\s,])D-(?=\d{5}\b)/g, '$1'))
  return place.postcode === '' ? own : `${own}, ${place.postcode} ${place.city}`
}
// Wie `unitAddress`, in der Gestalt, die `recipientLines` und `formerRecipientLines` für das Objekt nehmen.
export const premisesOf = (
  unit: { address?: string | null } | null | undefined,
  property: Pick<Property, 'address'> | null | undefined,
): Pick<Property, 'address'> => ({ address: unitAddress(unit, property) })
function ownAddressLines(tenancy: { correspondenceAddress?: string } | null | undefined): string[] | null {
  const own = (tenancy?.correspondenceAddress ?? '').trim()
  return own ? own.split(/\s*[\n,]\s*/).filter((l) => l !== '') : null
}
export function recipientLines(
  tenantName: string,
  tenancy: { correspondenceAddress?: string } | null | undefined,
  property: Pick<Property, 'address'> | null | undefined,
): string[] {
  const own = ownAddressLines(tenancy)
  if (own) return [tenantName, ...own]
  const address = (property?.address ?? '').trim()
  return [tenantName, ...address.split(/,\s*(?=\d{5}\b)/).filter((l) => l !== '')]
}
// Die Anschrift, wie Mietfuchs sie vor dieser Änderung druckte: mit der Wohnung als zweiter Zeile. Für den Druck einer vor
// #415 abgeschlossenen Abrechnung (ohne eingefrorene Anschrift) und für den Vergleich mit einer so eingefrorenen.
export function formerRecipientLines(
  tenantName: string,
  unitName: string,
  tenancy: { correspondenceAddress?: string } | null | undefined,
  property: Pick<Property, 'address'> | null | undefined,
): string[] {
  const lines = recipientLines(tenantName, tenancy, property)
  return ownAddressLines(tenancy) ? lines : [tenantName, unitName, ...lines.slice(1)]
}

// Heißt das Objekt wie der Anfang seiner Adresse („Lindenweg 12“ in „Lindenweg 12, 12345 Musterstadt“),
// steht der Name nicht noch einmal davor (UI-Durchsicht N5, #341): Die Zeile lautete sonst
// „Lindenweg 12 · Lindenweg 12, 12345 Musterstadt“.
export function letterhead(landlordName: string | null | undefined, property: Pick<Property, 'name' | 'address'> | null | undefined): string {
  const name = (property?.name ?? '').trim()
  const address = (property?.address ?? '').trim()
  const repeats = name !== '' && address.toLocaleLowerCase('de-DE').startsWith(name.toLocaleLowerCase('de-DE'))
  return [landlordName ?? '', repeats ? '' : name, address]
    .map((x) => x.trim())
    .filter((x) => x !== '')
    .join(' · ')
}
