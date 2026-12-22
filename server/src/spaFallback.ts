// Der Rückfall auf die index.html: Jede Adresse außer /api und /uploads zeigt die Oberfläche. Ausgenommen sind fehlende Dateien
// unter /assets/ (#1134): Nach einem Update heißen die Programmteile anders, und ein Tab von vorher fragt nach den alten Namen.
// Er bekam die index.html mit 200, und Safari meldete dafür einen falschen Inhaltstyp statt einer fehlenden Datei.
// Eigene Datei, damit npm-Betrieb, Programmdatei und Programmfenster dieselbe Regel haben (index.ts).
import type { Request, Response } from 'express'

export const SPA_PATHS = /^(?!\/api|\/uploads).*/

export const isAssetPath = (urlPath: string): boolean => {
  let p = urlPath
  try { p = decodeURIComponent(urlPath) } catch { /* bleibt, wie sie kam */ }
  return /^\/assets\//i.test(p)
}

export const spaFallback = (sendIndex: (res: Response) => void) => (req: Request, res: Response): void => {
  if (isAssetPath(req.path)) {
    res.status(404).set('Cache-Control', 'no-store').type('text').send('Nicht gefunden')
    return
  }
  sendIndex(res)
}
