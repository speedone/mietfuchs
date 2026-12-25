// Alle Dateien unter einem Ordner (ohne node_modules und dist), für die Wächter der Vergleichsstände (#1339).
import fs from 'node:fs'
import path from 'node:path'

export function walkFiles(dir: string, keep: (file: string) => boolean): string[] {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const file = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.') ? [] : walkFiles(file, keep)
    return keep(file) ? [file] : []
  })
}
