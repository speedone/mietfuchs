// Zugänge für andere Programme (#1244): Sätze und Entscheidungen der Karte, ohne Seite prüfbar (accessKeysView.test.ts);
// AccessKeysCard.tsx rendert nur. Geprüft wird im Server (server/src/api/keys.ts).
import { ACCESS_KEY_NAME_MAX, type AccessKeyInfo, type AccessKeyInput, type AccessKeyKind } from '../../shared/accessKeys.ts'
import type { Problem } from './formProblems'

export const KIND_LABELS: Record<AccessKeyKind, string> = { program: 'Ein anderes Programm', ai: 'Eine KI' }

export const INTRO_TEXT = 'Mit einem Zugang liest ein anderes Programm oder eine KI Daten aus Mietfuchs. Ändern kann es nichts.'
export const READ_TEXT = 'Jeder Zugang liest Objekte, Wohnungen, Mietverhältnisse und Abrechnungen mit allen Beträgen. Namen fehlen dabei: Statt des Mieters steht dort „Mieter A“, statt der Wohnung „Einheit 1“.'
export const NAMES_TEXT = 'Namen von Mietern, Vermieter, Objekten und Wohnungen, Anschriften, E-Mail, Telefon, Mieternummer und die Beschreibungen Ihrer Kosten.'
export const BANK_TEXT = 'Ihre IBAN und die IBAN Ihrer Mieter.'
export const AI_TITLE = 'Die KI gibt die Daten weiter'
export const AI_TEXT = 'Alles, was dieser Zugang liest, geht an das Modell, das Sie in dem KI-Programm gewählt haben. Läuft es bei einem Anbieter im Internet, verlassen die Daten Ihren Rechner, auch Mieten und Abrechnungen Ihrer Mieter. Geben Sie nur frei, was die KI wirklich braucht.'
export const ALL_PROPERTIES_TEXT = 'Auch Objekte, die Sie später anlegen.'
export const ONCE_TEXT = 'Kopieren Sie den Schlüssel jetzt in das andere Programm. Mietfuchs zeigt ihn nur dieses eine Mal. Wer ihn hat, liest diese Daten: Geben Sie ihn weiter wie ein Passwort.'
export const REVOKE_TEXT = 'Das Programm kann danach sofort nichts mehr lesen. Rückgängig machen lässt sich das nicht; bei Bedarf legen Sie einen neuen Zugang an.'

export type KeyForm = { name: string; kind: AccessKeyKind; names: boolean; bank: boolean; scope: 'all' | 'some'; properties: string[]; expiresOn: string }
export const EMPTY_KEY_FORM: KeyForm = { name: '', kind: 'program', names: false, bank: false, scope: 'all', properties: [], expiresOn: '' }
export type KeyField = 'name' | 'properties' | 'expiresOn'

export function keyProblems(f: KeyForm, today: string): Problem<KeyField>[] {
  const out: Problem<KeyField>[] = []
  if (f.name.trim() === '') out.push({ field: 'name', text: 'Bitte geben Sie dem Zugang einen Namen.', short: 'Name fehlt' })
  else if ([...f.name.trim()].length > ACCESS_KEY_NAME_MAX) out.push({ field: 'name', text: `Der Name darf höchstens ${ACCESS_KEY_NAME_MAX} Zeichen haben.`, short: 'Name zu lang' })
  if (f.scope === 'some' && f.properties.length === 0) out.push({ field: 'properties', text: 'Bitte wählen Sie mindestens ein Objekt.', short: 'Objekt fehlt' })
  if (f.expiresOn !== '' && f.expiresOn < today) out.push({ field: 'expiresOn', text: 'Das Ablaufdatum liegt in der Vergangenheit.', short: 'Datum liegt in der Vergangenheit' })
  return out
}
export const keyInput = (f: KeyForm): AccessKeyInput => ({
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
  const until = k.expiresOn === null ? '' : k.expired ? ` · abgelaufen am ${germanDay(k.expiresOn)}` : ` · gilt bis ${germanDay(k.expiresOn)}`
  return `angelegt am ${localDay(k.createdAt)}, ${k.lastUsedAt ? `zuletzt benutzt am ${localDay(k.lastUsedAt)}` : 'noch nicht benutzt'}${until}`
}
