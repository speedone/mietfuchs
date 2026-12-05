// Die Dateien der Dokumentenablage (#802, Entwurf 11.2): eigener Ordner `dokumente/` im Datenordner, nie `uploads/`.
// Der Belegordner beschreibt jede Datei in `uploads/` auch ohne Zeile (#170); ein Vertrag dort stünde als Beleg im
// Eingang. Hier stehen Name, Ort und Typprüfung; Zeilen und Regeln in db/documents.ts.
import fs from 'node:fs'
import path from 'node:path'
import { carriesScript, servedTypeOf } from './uploads.ts'

// Name des Ordners; trash.ts führt ihn als Text in FILE_STORES (trash.test.ts vergleicht beide).
export const DOCUMENTS_DIR_NAME = 'dokumente'
export const documentsDir = (dataDir: string): string => path.join(dataDir, DOCUMENTS_DIR_NAME)

// Größe wie bei Belegen (UPLOAD_MAX_BYTES in index.ts).
export const DOCUMENT_MAX_BYTES = 25 * 1024 * 1024

// `<id>-<bereinigter Originalname>`; die Kennung sind 16 Hex-Zeichen (`newId`). Der Name bleibt lesbar, wenn jemand den
// Ordner öffnet, und ist eindeutig über die Kennung. Höchstens 120 Zeichen aus dem Originalnamen, Endung bleibt.
export const DOCUMENT_FILE_NAME = /^[0-9a-f]{16}-[\wäöüÄÖÜß.-]{1,120}$/
export function documentFileName(id: string, originalName: string): string {
  const clean = originalName.normalize('NFC').replace(/[^\w.\-äöüÄÖÜß]/g, '_').replace(/^\.+/, '_')
  const ext = path.extname(clean).slice(0, 10)
  const stem = clean.slice(0, clean.length - ext.length).slice(0, 120 - ext.length) || 'dokument'
  return `${id}-${stem}${ext}`
}
export const isDocumentFileName = (name: string): boolean => DOCUMENT_FILE_NAME.test(name) && path.basename(name) === name

export const DOCUMENT_SCRIPT_REFUSAL = 'Dokumente nimmt Mietfuchs als PDF, Bild oder Office-Datei an. SVG-, HTML- und XML-Dateien können Programmcode enthalten und werden deshalb nicht gespeichert.'

// Wie bei Belegen (#517): nichts, was Skript tragen kann; XML auch nicht als E-Rechnung, die gehört in den Belegeingang.
export const refusesDocumentType = (originalName: string, declaredType: string): boolean => carriesScript(originalName, declaredType)

// Der Pfad einer Datei der Ablage, nur für einen gültigen Namen; sonst `null`.
export function documentPath(dataDir: string, name: string): string | null {
  return isDocumentFileName(name) ? path.join(documentsDir(dataDir), name) : null
}

// Ausgeliefert wird nur PDF und Bild unter ihrem Typ und im Browser; alles andere (Office, Text) als Download.
export function documentResponseType(name: string): { type: string, inline: boolean } {
  const served = servedTypeOf(name)
  return served ? { type: served, inline: true } : { type: 'application/octet-stream', inline: false }
}

// `Content-Disposition` mit dem Originalnamen nach RFC 6266/5987 (UTF-8) und einem ASCII-Rückfall.
export function contentDisposition(inline: boolean, originalName: string): string {
  const ascii = originalName.normalize('NFC').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  return `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(originalName.normalize('NFC'))}`
}

// Die Dateien im Ordner, die wie Dokumente heißen.
export function documentFilesOnDisk(dataDir: string): string[] {
  const dir = documentsDir(dataDir)
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir).filter(isDocumentFileName)
}
