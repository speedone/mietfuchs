// Eigene Vorlagen für Briefe laden, speichern und löschen, gemeinsam für „Brief schreiben“ (#1226) und die Einstellungen (#1309)
import { useEffect, useState } from 'react'
import type { FreeLetterAudience, FreeLetterTemplate, FreeLetterTexts } from '../../shared/types.ts'
import { api } from './api'

const URL = '/api/letter-templates'
const urlOf = (id: string): string => `${URL}/${encodeURIComponent(id)}`

export const loadTemplates = async (signal?: AbortSignal): Promise<FreeLetterTemplate[]> => {
  const list = await api<unknown>(URL, signal ? { signal } : undefined)
  return Array.isArray(list) ? (list as FreeLetterTemplate[]) : []
}
// Ohne `id` eine neue; der Server prüft wie `templateProblems` und dazu, ob es den Namen schon gibt.
export const saveTemplate = (id: string | null, audience: FreeLetterAudience, name: string, texts: FreeLetterTexts): Promise<FreeLetterTemplate> =>
  api<FreeLetterTemplate>(id === null ? URL : urlOf(id), { method: id === null ? 'POST' : 'PUT', body: JSON.stringify({ audience, name, ...texts }) })
export const deleteTemplate = (id: string): Promise<unknown> => api(urlOf(id), { method: 'DELETE' })

// Die Namen aller Mieter; scheitert das Laden, fehlt nur der Hinweis auf fremde Namen
export function useTenantNames(): string[] {
  const [names, setNames] = useState<string[]>([])
  useEffect(() => {
    let alive = true
    api<unknown>('/api/letters/tenant-names').then((n) => { if (alive && Array.isArray(n)) setNames(n as string[]) }).catch(() => {})
    return () => { alive = false }
  }, [])
  return names
}
