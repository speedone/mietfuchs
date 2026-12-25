// Zugänge für andere Programme (#1244): was die Einstellungen anzeigen und schicken. Der Schlüssel selbst kommt nur in der
// Antwort auf das Anlegen vor; gespeichert ist ein Prüfwert (server/src/api/keys.ts).

// Rechte dieser Fassung, jedes einzeln zu vergeben. `bank` (Kontakt- und Bankdaten) erweitert das Lesen und bringt es mit. Die beiden
// letzten schreiben (#1247), sind anfangs aus und setzen kein Lesen voraus.
export const KEY_PERMISSIONS = ['read', 'bank', 'writeReadings', 'addReceipts'] as const
export type KeyPermission = (typeof KEY_PERMISSIONS)[number]
export const isKeyPermission = (value: unknown): value is KeyPermission => typeof value === 'string' && (KEY_PERMISSIONS as readonly string[]).includes(value)

// Wer den Zugang benutzt: ein gewöhnliches Programm oder eine KI, die das Gelesene an ihr Modell gibt
export const ACCESS_KEY_KINDS = ['program', 'ai'] as const
export type AccessKeyKind = (typeof ACCESS_KEY_KINDS)[number]

export const ACCESS_KEY_NAME_MAX = 60

export type AccessKeyInfo = {
  id: string
  name: string
  kind: AccessKeyKind
  permissions: KeyPermission[]
  // `all` schließt Objekte ein, die später dazukommen
  properties: 'all' | string[]
  // Letzter Tag, an dem er gilt ('JJJJ-MM-TT'); `null` ohne Ablauf
  expiresOn: string | null
  expired: boolean
  createdAt: string
  lastUsedAt: string | null
}
export type AccessKeyInput = Pick<AccessKeyInfo, 'name' | 'kind' | 'permissions' | 'properties' | 'expiresOn'>
export type AccessKeyList = {
  keys: AccessKeyInfo[]
  // Die gespeicherten Zugänge lassen sich nicht lesen: Dann gilt keiner, und der Satz sagt es
  problem: string | null
  // Warum sich hier gerade keiner anlegen lässt, sonst `null`
  createRefusal: string | null
}
export type AccessKeyCreated = { key: string; entry: AccessKeyInfo }
