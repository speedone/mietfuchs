// Zugänge für andere Programme (#1244): Sätze und Entscheidungen der Karte, ohne Seite prüfbar (accessKeysView.test.ts);
// AccessKeysCard.tsx rendert nur. Geprüft wird im Server (server/src/api/keys.ts).
import { ACCESS_KEY_NAME_MAX, type AccessKeyInfo, type AccessKeyInput, type AccessKeyKind } from '../../shared/accessKeys.ts'
import type { Reach } from './calendarView'
import type { Problem } from './formProblems'

export const KIND_LABELS: Record<AccessKeyKind, string> = { program: 'Ein anderes Programm', ai: 'Eine KI' }

export const INTRO_TEXT = 'Hier geben Sie einem anderen Programm oder einer KI Lesezugriff auf Ihre Daten in Mietfuchs. Ändern kann es nichts. Für die Arbeit mit Mietfuchs brauchen Sie das nicht.'
export const PREVIEW_TEXT = 'Vorschau: Wie andere Programme die Daten abrufen, kann sich mit jeder Version ändern.'
export const EMPTY_TEXT = 'Kein Zugang angelegt: Kein anderes Programm kann hier Daten lesen.'
export const READ_TEXT = 'Jeder Zugang liest Mietverhältnisse, Abrechnungen, Kosten, Zählerstände, Mietkonten, Kautionen, Fristen und Berichte mit allen Beträgen, auch Rückstände Ihrer Mieter. Namen fehlen dabei: Statt des Mieters steht dort „Mieter A“, statt der Wohnung „Einheit 1“. Anonym sind die Daten damit nicht: Miete, Fläche und Einzugsdatum passen oft nur auf einen Mieter.'
export const NAMES_TEXT = 'Namen, Anschriften, E-Mail und Telefon, dazu Zählernummern, Rechnungssteller und Ihre eigenen Bezeichnungen und Beschreibungen, etwa der Grund einer Forderung. Notizen und Dateien gibt Mietfuchs nie heraus.'
export const BANK_TEXT = 'Ihre IBAN und die IBAN Ihrer Mieter.'
export const AI_TITLE = 'Die KI gibt die Daten weiter'
export const AI_TEXT = 'Alles, was dieser Zugang liest, geht an das Modell, das Sie in dem KI-Programm gewählt haben. Läuft es bei einem Anbieter im Internet, verlassen die Daten Ihren Rechner, auch Mieten, Rückstände und Abrechnungen Ihrer Mieter. Verantwortlich dafür sind Sie als Vermieter; mit einem Anbieter im Internet brauchen Sie in der Regel einen Vertrag zur Auftragsverarbeitung. Geben Sie nur frei, was die KI wirklich braucht.'
export const ALL_PROPERTIES_TEXT = 'Auch Objekte, die Sie später anlegen.'
export const ONCE_TEXT = 'Kopieren Sie den Schlüssel jetzt in das andere Programm. Mietfuchs zeigt ihn nur dieses eine Mal. Behandeln Sie ihn wie ein Passwort: Wer ihn hat, kann diese Daten lesen.'
export const AI_PACKAGE_TEXT = 'Für ein KI-Programm auf Ihrem Rechner, das MCP unterstützt, gibt es ein Installationspaket. Es fragt nach diesem Schlüssel und nach der Adresse der Schnittstelle, die unter dem Schlüssel steht.'
export const LOST_TEXT = 'Schlüssel verloren? Widerrufen Sie den Zugang und legen Sie einen neuen an.'
export const REVOKE_TEXT = 'Das Programm kann danach sofort nichts mehr lesen. Was es schon gelesen hat, bleibt dort. Rückgängig machen lässt sich das nicht; bei Bedarf legen Sie einen neuen Zugang an.'

// Statt „Ungespeicherte Änderungen verwerfen?“, solange der neue Schlüssel dasteht: Verloren geht nur er, nicht der Zugang
export const LEAVE_KEY = {
  title: 'Schlüssel schon kopiert?',
  message: 'Mietfuchs zeigt ihn danach nicht mehr. Der Zugang bleibt bestehen.',
  confirmLabel: 'Trotzdem weiter',
  cancelLabel: 'Abbrechen',
}

// Von wo die Adresse der Schnittstelle gilt, wie `feedReachText` fürs Kalender-Abo
export function apiReachText({ reachable, window, loopback, secure }: Reach): string {
  const restart = window ? ' Nach einem Neustart von Mietfuchs kann sie sich ändern; dann steht hier die neue.' : ''
  if (reachable === 'local') return `Die Adresse gilt nur für Programme auf diesem Rechner und nur, solange Mietfuchs läuft.${restart}`
  const where = loopback
    ? 'Diese Adresse nennt diesen Rechner selbst. Für ein Programm auf einem anderen Gerät im Heimnetz ersetzen Sie ihren Anfang durch die Adresse, unter der Sie Mietfuchs dort öffnen.'
    : 'Die Adresse gilt für Programme in Ihrem Heimnetz.'
  const line = secure ? 'Mit einem eigenen Zertifikat muss vermutlich auch das andere Programm diesem Zertifikat vertrauen.' : 'Im Heimnetz geht der Schlüssel ohne HTTPS lesbar durchs Netz.'
  return `${where} Sie gilt nur, solange Mietfuchs läuft.${restart} ${line}`
}

// `kind` beginnt leer: Wer eine KI anbindet, soll den Hinweis auf die Weitergabe nicht übergehen
export type KeyForm = { name: string; kind: AccessKeyKind | ''; names: boolean; bank: boolean; scope: 'all' | 'some'; properties: string[]; expiresOn: string }
export const EMPTY_KEY_FORM: KeyForm = { name: '', kind: '', names: false, bank: false, scope: 'all', properties: [], expiresOn: '' }
export type KeyField = 'name' | 'kind' | 'properties' | 'expiresOn'

export function keyProblems(f: KeyForm, today: string, taken: readonly string[] = []): Problem<KeyField>[] {
  const out: Problem<KeyField>[] = []
  if (f.name.trim() === '') out.push({ field: 'name', text: 'Bitte geben Sie dem Zugang einen Namen.', short: 'Name fehlt' })
  else if ([...f.name.trim()].length > ACCESS_KEY_NAME_MAX) out.push({ field: 'name', text: `Der Name darf höchstens ${ACCESS_KEY_NAME_MAX} Zeichen haben.`, short: 'Name zu lang' })
  else if (taken.some((n) => n.toLowerCase() === f.name.trim().toLowerCase())) out.push({ field: 'name', text: 'Einen Zugang mit diesem Namen gibt es schon. Bitte wählen Sie einen anderen.', short: 'Name schon vergeben' })
  if (f.kind === '') out.push({ field: 'kind', text: 'Bitte wählen Sie, wer den Zugang benutzt.', short: 'Auswahl fehlt' })
  if (f.scope === 'some' && f.properties.length === 0) out.push({ field: 'properties', text: 'Bitte wählen Sie mindestens ein Objekt.', short: 'Objekt fehlt' })
  if (f.expiresOn !== '' && f.expiresOn < today) out.push({ field: 'expiresOn', text: 'Das Ablaufdatum liegt in der Vergangenheit.', short: 'Datum liegt in der Vergangenheit' })
  return out
}
export const keyInput = (f: KeyForm & { kind: AccessKeyKind }): AccessKeyInput => ({
  name: f.name.trim(),
  kind: f.kind,
  permissions: ['read', ...(f.names ? ['names' as const] : []), ...(f.bank ? ['bank' as const] : [])],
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
  const rights = [...(k.permissions.includes('names') ? ['mit Namen und Kontaktdaten'] : ['ohne Namen']), ...(k.permissions.includes('bank') ? ['mit Bankdaten'] : [])]
  const chosen = k.properties
  const names = chosen === 'all' ? [] : properties.filter((p) => chosen.includes(p.id)).map((p) => p.name || 'Ohne Namen')
  const where = chosen === 'all' ? 'alle Objekte' : names.length === 0 ? 'kein Objekt mehr' : names.length > 3 ? `${names.length} Objekte` : names.join(', ')
  return `${k.kind === 'ai' ? 'KI' : 'Programm'}, ${rights.join(', ')} · ${where}`
}
export function usageLine(k: Pick<AccessKeyInfo, 'createdAt' | 'lastUsedAt' | 'expiresOn' | 'expired'>): string {
  const until = k.expiresOn === null ? '' : k.expired ? ` · galt bis ${germanDay(k.expiresOn)}` : ` · gilt bis ${germanDay(k.expiresOn)}`
  return `angelegt am ${localDay(k.createdAt)}, ${k.lastUsedAt ? `zuletzt benutzt am ${localDay(k.lastUsedAt)}` : 'noch nicht benutzt'}${until}`
}
