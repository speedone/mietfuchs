// Die Dateien eines Ordners für Backup und Umzug (#1294): Belege, Dokumente, Logo und Briefpapier.
//
// Ein Verweis (Symlink, unter Windows auch ein Platzhalter von OneDrive) zählt mit seinem Ziel, mitgenommen wird der
// Inhalt: Die Oberfläche zeigt ihn wie jede Datei. Führt er nirgendwohin (Ziel gelöscht, Datenträger nicht da, Kreis) oder
// lässt sich das Ziel nicht lesen, steht er in `broken`, eine gewöhnliche Datei ohne Leserecht in `unreadable`; beide werden
// dem Nutzer genannt. Ordner und Gerätedateien, auch über einen Verweis, sind keine Belege. **Fehlt der Ordner, ist er
// leer; lässt er sich nicht lesen, ist das ein Fehler**: Sonst entstünde still ein Backup ohne ihn. Mietfuchs legt selbst nie einen Verweis an, auch nicht aus einem Archiv.
import fs from 'node:fs'
import path from 'node:path'
import { andList } from '../../shared/wording.ts'

export type FolderFiles = { names: string[], broken: string[], unreadable: string[] }

export class FolderUnreadable extends Error {
  constructor(dir: string, cause: unknown) {
    // Die Ablage `uploads/.paperless-ablage` kennt niemand; ihr Ordner ist der, um den es geht
    const named = path.basename(dir).startsWith('.') ? path.dirname(dir) : dir
    super(`Der Ordner „${path.basename(named)}“ im Datenordner lässt sich nicht lesen.`, { cause })
  }
}

export function folderFiles(dir: string, accept: (name: string) => boolean = () => true): FolderFiles {
  const found: FolderFiles = { names: [], broken: [], unreadable: [] }
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
    // Ohne Ausführungsrecht am Ordner stehen die Namen da, aber keine Datei lässt sich öffnen
    fs.accessSync(dir, fs.constants.X_OK)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return found
    throw new FolderUnreadable(dir, err)
  }
  for (const e of entries) {
    if (!(e.isFile() || e.isSymbolicLink()) || !accept(e.name)) continue
    const file = path.join(dir, e.name)
    try {
      if (e.isSymbolicLink() && !fs.statSync(file).isFile()) continue
      fs.accessSync(file, fs.constants.R_OK)
    } catch {
      ;(e.isFile() ? found.unreadable : found.broken).push(e.name)
      continue
    }
    found.names.push(e.name)
  }
  found.broken.sort()
  return found
}

// Fehlt die Datei wirklich? Fehlende Rechte oder ein Laufwerk, das gerade nicht antwortet, heißen nicht, dass sie weg ist.
export function isLost(file: string): boolean {
  try {
    fs.statSync(file)
    return false
  } catch (err) {
    return ['ENOENT', 'ENOTDIR', 'ELOOP'].includes((err as NodeJS.ErrnoException).code ?? '')
  }
}

export const NAMED_FILES = 5
// `count`: wie viele es im Ganzen sind, wenn `names` nur die ersten trägt
export const namedFiles = (names: readonly string[], count = names.length): string =>
  andList(names.slice(0, NAMED_FILES).map((n) => `„${n}“`).concat(count > Math.min(names.length, NAMED_FILES) ? [`${count - Math.min(names.length, NAMED_FILES)} weitere`] : []))
