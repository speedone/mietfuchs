// Zugänge für andere Programme (#1244): Sätze und Entscheidungen der Karte, ohne Seite prüfbar (accessKeysView.test.ts);
// AccessKeysCard.tsx rendert nur. Geprüft wird im Server (server/src/api/keys.ts).
import type { Meter } from '../../shared/types.ts'
import { meterTypeLabel } from '../../shared/wording.ts'
import { ACCESS_KEY_NAME_MAX, KEY_PERMISSIONS, type AccessKeyInfo, type AccessKeyInput, type AccessKeyKind, type KeyPermission } from '../../shared/accessKeys.ts'
import type { Reach } from './calendarView'
import { HOUSE_MAIN, HOUSE_PART } from './metersReportView'
import type { Problem } from './formProblems'

export const KIND_LABELS: Record<AccessKeyKind, string> = { program: 'Ein anderes Programm', ai: 'Eine KI' }

export const INTRO_TEXT = 'Hier geben Sie einem anderen Programm oder einer KI Zugriff auf Mietfuchs. Was es lesen und eintragen darf, wählen Sie; Vorhandenes ändern oder löschen kann es nie. Für die Arbeit mit Mietfuchs brauchen Sie das nicht.'
export const PREVIEW_TEXT = 'Vorschau: Wie andere Programme die Daten abrufen, kann sich mit jeder Version ändern.'
export const EMPTY_TEXT = 'Kein Zugang angelegt: Kein anderes Programm kann hier etwas lesen oder eintragen.'
export const READ_TEXT = 'Mietverhältnisse, Abrechnungen, Kosten, Zählerstände, Mietkonten, Kautionen, Fristen und Berichte mit allen Beträgen, auch Rückstände Ihrer Mieter, dazu, welche Belege im „Eingang“ noch keiner Position zugeordnet sind. Dabei stehen die Namen Ihrer Mieter und Ihre eigenen Bezeichnungen und Beschreibungen. Notizen und Dateien gibt Mietfuchs nie heraus.'
export const BANK_TEXT = 'Telefon, E-Mail, abweichende Anschrift und IBAN Ihrer Mieter, Ihre eigene IBAN und die Marktlokation der Zähler. Haben Sie so etwas in einen freien Text geschrieben, etwa in eine Beschreibung, liest das Programm es auch ohne dieses Häkchen.'
export const WRITE_READINGS_TEXT = 'Neue Zählerstände, etwa jeden Tag aus Ihrer Hausautomation. Mietfuchs prüft sie wie Ihre eigenen und lehnt ab, was nicht passt, zum Beispiel einen Stand unter dem letzten oder einen zweiten am selben Tag.'
export const ADD_RECEIPTS_TEXT = 'Neue Belege, etwa von Ihrem Scanner. Sie liegen dann im „Eingang“; ausgelesen oder verbucht werden sie nicht von selbst.'
export const WRITE_NOTE = 'Was das Programm einträgt, steht mit dem Namen des Zugangs im Verlauf und lässt sich dort rückgängig machen. Von einem anderen Gerät nimmt Mietfuchs es nur über HTTPS an.'
export const WRITE_ONLY_TEXT = 'Rechtsregeln und Lexikon von Mietfuchs sind auch ohne „Daten lesen“ offen; darin steht nichts von Ihnen.'
export const METER_IDS_TITLE = 'Kennungen der Zähler'
export const METER_IDS_TEXT = 'Mit der Kennung sagt das andere Programm, zu welchem Zähler ein Stand gehört. Tragen Sie sie dort ein.'
export const NO_METERS_TEXT = 'Noch kein Zähler angelegt. Sobald es einen gibt, steht seine Kennung hier.'
export const reloadFailedText = (reason: string): string => `Die Liste ließ sich nicht neu laden: ${reason}`
export const AI_TITLE = 'Die KI gibt die Daten weiter'
export const AI_TEXT = 'Alles, was dieser Zugang liest, geht an das Modell, das Sie in dem KI-Programm gewählt haben. Läuft es bei einem Anbieter im Internet, verlassen die Daten Ihren Rechner, auch die Namen Ihrer Mieter, ihre Mieten, Rückstände und Abrechnungen. Verantwortlich dafür sind Sie als Vermieter; mit einem Anbieter im Internet brauchen Sie in der Regel einen Vertrag zur Auftragsverarbeitung. Geben Sie nur frei, was die KI wirklich braucht.'
export const ALL_PROPERTIES_TEXT = 'Auch Objekte, die Sie später anlegen.'
export const ONCE_TEXT = 'Kopieren Sie den Schlüssel jetzt in das andere Programm. Mietfuchs zeigt ihn nur dieses eine Mal. Behandeln Sie ihn wie ein Passwort: Wer ihn hat, kann alles, was Sie diesem Zugang erlauben.'
export const AI_PACKAGE_TEXT = 'Für ein KI-Programm auf Ihrem Rechner, das MCP unterstützt, gibt es ein Installationspaket. Es fragt nach diesem Schlüssel und nach der Adresse der Schnittstelle, die unter dem Schlüssel steht.'
export const LOST_TEXT = 'Schlüssel verloren? Widerrufen Sie den Zugang und legen Sie einen neuen an.'
export const REVOKE_TEXT = 'Das Programm kann danach sofort nichts mehr lesen oder eintragen. Was es schon gelesen hat, bleibt dort, und was es eingetragen hat, bleibt in Mietfuchs. Rückgängig machen lässt sich das nicht; bei Bedarf legen Sie einen neuen Zugang an.'

// Statt „Ungespeicherte Änderungen verwerfen?“, solange der neue Schlüssel dasteht: Verloren geht nur er, nicht der Zugang
export const LEAVE_KEY = {
  title: 'Schlüssel schon kopiert?',
  message: 'Mietfuchs zeigt ihn danach nicht mehr. Der Zugang bleibt bestehen.',
  confirmLabel: 'Trotzdem weiter',
  cancelLabel: 'Abbrechen',
}

// Von wo die Adresse der Schnittstelle gilt, wie `feedReachText` fürs Kalender-Abo
export function apiReachText({ reachable, window, loopback, secure }: Reach, writes = false): string {
  const restart = window ? ' Nach einem Neustart von Mietfuchs kann sie sich ändern; dann steht hier die neue.' : ''
  if (reachable === 'local') return `Die Adresse gilt nur für Programme auf diesem Rechner und nur, solange Mietfuchs läuft.${restart}`
  const where = loopback
    ? 'Diese Adresse nennt diesen Rechner selbst. Für ein Programm auf einem anderen Gerät im Heimnetz ersetzen Sie ihren Anfang durch die Adresse, unter der Sie Mietfuchs dort öffnen.'
    : 'Die Adresse gilt für Programme in Ihrem Heimnetz.'
  const line = secure ? 'Mit einem eigenen Zertifikat muss vermutlich auch das andere Programm diesem Zertifikat vertrauen.' : `Im Heimnetz geht der Schlüssel ohne HTTPS lesbar durchs Netz.${writes ? ' Eintragen kann ein Programm auf einem anderen Gerät deshalb nur über HTTPS.' : ''}`
  return `${where} Sie gilt nur, solange Mietfuchs läuft.${restart} ${line}`
}

// `kind` beginnt leer: Wer eine KI anbindet, soll den Hinweis auf die Weitergabe nicht übergehen
export type KeyForm = { name: string; kind: AccessKeyKind | ''; read: boolean; bank: boolean; writeReadings: boolean; addReceipts: boolean; scope: 'all' | 'some'; properties: string[]; expiresOn: string }
export const EMPTY_KEY_FORM: KeyForm = { name: '', kind: '', read: true, bank: false, writeReadings: false, addReceipts: false, scope: 'all', properties: [], expiresOn: '' }
export type KeyField = 'name' | 'kind' | 'rights' | 'properties' | 'expiresOn'

export function keyProblems(f: KeyForm, today: string, taken: readonly string[] = []): Problem<KeyField>[] {
  const out: Problem<KeyField>[] = []
  if (f.name.trim() === '') out.push({ field: 'name', text: 'Bitte geben Sie dem Zugang einen Namen.', short: 'Name fehlt' })
  else if ([...f.name.trim()].length > ACCESS_KEY_NAME_MAX) out.push({ field: 'name', text: `Der Name darf höchstens ${ACCESS_KEY_NAME_MAX} Zeichen haben.`, short: 'Name zu lang' })
  else if (taken.some((n) => n.toLowerCase() === f.name.trim().toLowerCase())) out.push({ field: 'name', text: 'Einen Zugang mit diesem Namen gibt es schon. Bitte wählen Sie einen anderen.', short: 'Name schon vergeben' })
  if (f.kind === '') out.push({ field: 'kind', text: 'Bitte wählen Sie, wer den Zugang benutzt.', short: 'Auswahl fehlt' })
  if (!f.read && !f.writeReadings && !f.addReceipts) out.push({ field: 'rights', text: 'Bitte wählen Sie, was der Zugang darf.', short: 'Recht fehlt' })
  if (f.scope === 'some' && f.properties.length === 0) out.push({ field: 'properties', text: 'Bitte wählen Sie mindestens ein Objekt.', short: 'Objekt fehlt' })
  if (f.expiresOn !== '' && f.expiresOn < today) out.push({ field: 'expiresOn', text: 'Das Ablaufdatum liegt in der Vergangenheit.', short: 'Datum liegt in der Vergangenheit' })
  return out
}
export const keyInput = (f: KeyForm & { kind: AccessKeyKind }): AccessKeyInput => ({
  name: f.name.trim(),
  kind: f.kind,
  permissions: KEY_PERMISSIONS.filter((p) => (p === 'bank' ? f.read && f.bank : f[p])),
  properties: f.scope === 'all' ? 'all' : f.properties,
  expiresOn: f.expiresOn || null,
})

const two = (n: number): string => String(n).padStart(2, '0')
const localDay = (iso: string): string => {
  const d = new Date(iso)
  return `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()}`
}
const germanDay = (day: string): string => day.split('-').reverse().join('.')

// Was er darf und wo, in einer Zeile; ein gelöschtes Objekt zählt nicht mehr mit
export function scopeLine(k: Pick<AccessKeyInfo, 'kind' | 'permissions' | 'properties'>, properties: readonly { id: string; name: string }[]): string {
  const has = (p: KeyPermission) => k.permissions.includes(p)
  const read = has('read') ? [has('bank') ? 'liest Daten samt Kontakt- und Bankdaten' : 'liest Daten'] : ['liest keine Daten']
  const rights = [...read, ...(has('writeReadings') ? ['schreibt Ablesungen'] : []), ...(has('addReceipts') ? ['legt Belege ab'] : [])]
  const chosen = k.properties
  const names = chosen === 'all' ? [] : properties.filter((p) => chosen.includes(p.id)).map((p) => p.name || 'Ohne Namen')
  const where = chosen === 'all' ? 'alle Objekte' : names.length === 0 ? 'kein Objekt mehr' : names.length > 3 ? `${names.length} Objekte` : names.join(', ')
  return `${k.kind === 'ai' ? 'KI' : 'Programm'}, ${rights.join(', ')} · ${where}`
}
export function usageLine(k: Pick<AccessKeyInfo, 'createdAt' | 'lastUsedAt' | 'expiresOn' | 'expired'>): string {
  const until = k.expiresOn === null ? '' : k.expired ? ` · galt bis ${germanDay(k.expiresOn)}` : ` · gilt bis ${germanDay(k.expiresOn)}`
  return `angelegt am ${localDay(k.createdAt)}, ${k.lastUsedAt ? `zuletzt benutzt am ${localDay(k.lastUsedAt)}` : 'noch nicht benutzt'}${until}`
}

// Die Zähler, die ein schreibender Zugang ansprechen kann, je Objekt. Der Vermieter braucht ihre Kennung genau hier, beim
// Einrichten; auf der Seite „Zähler“ stünde sie allen im Weg.
export type MeterProperty = { id: string; name: string }
export const meterIdProperties = (keys: readonly Pick<AccessKeyInfo, 'permissions' | 'properties'>[], properties: readonly MeterProperty[]): MeterProperty[] => {
  const writing = keys.filter((k) => k.permissions.includes('writeReadings'))
  return properties.filter((p) => writing.some((k) => k.properties === 'all' || k.properties.includes(p.id)))
}
export type MeterIdGroup = { id: string; name: string; meters: { id: string; label: string }[] }
// Mit Wohnung oder „Haus“ und bei mehreren Objekten mit dem Objekt: Zwei Zähler „Wohnzimmer“ sähen sonst gleich aus, und der
// Stand landete beim falschen Mieter
export function meterIdGroups(properties: readonly MeterProperty[], units: readonly { id: string; name: string }[], meters: readonly Meter[], query = ''): MeterIdGroup[] {
  const names = new Map(units.map((u) => [u.id, u.name || 'Ohne Namen']))
  const place = (m: Meter): string =>
    m.heatingPlantId ? 'Heizanlage' : m.unitId !== null ? names.get(m.unitId) ?? 'Unbekannte Wohnung' : m.scope === 'common' ? HOUSE_PART : HOUSE_MAIN
  const wanted = query.trim().toLowerCase()
  return properties.map((p) => {
    const name = p.name || 'Ohne Namen'
    return {
      id: p.id,
      name,
      meters: meters.filter((m) => m.propertyId === p.id).map((m) => ({
        id: m.id,
        label: [m.name || 'Ohne Namen', place(m), ...(properties.length > 1 ? [p.name || 'Objekt ohne Namen'] : []), `${meterTypeLabel(m.type)} in ${m.unit}`, ...(m.meterNumber ? [`Nr. ${m.meterNumber}`] : [])].join(', '),
      })).filter((m) => m.label.toLowerCase().includes(wanted)),
    }
  }).filter((p) => p.meters.length > 0)
}
