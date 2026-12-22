// Eine Datei vom Server speichern: holt sie über `appFetch` (mit Anmeldung) und lässt den Browser sie ablegen. Den Namen
// bestimmt der Server (`Content-Disposition`), `fallback` gilt nur ohne ihn.
import { appFetch } from './access'

export async function saveDownload(path: string, fallback: string): Promise<void> {
  const res = await appFetch(path)
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `Der Export ist fehlgeschlagen (${res.status}).`)
  const name = /filename\*=UTF-8''([^;]+)/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? /filename="?([^";]+)"?/.exec(res.headers.get('content-disposition') ?? '')?.[1]
  saveBlob(await res.blob(), name ? decodeURIComponent(name) : fallback)
}

// Eine Datei, die im Browser entstanden ist (Listen als CSV, #1139), auf demselben Weg ablegen: Er geht auch im Programmfenster.
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
