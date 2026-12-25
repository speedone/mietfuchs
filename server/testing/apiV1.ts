// Helfer für die Prüfungen der Schnittstelle (#1244): Zugang anlegen, abrufen, alles einmal ablaufen.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import AdmZip from 'adm-zip'
import type { AccessKeyCreated, AccessKeyInput } from '../../shared/accessKeys.ts'
import { jsonOf, startServerIn, type Server } from './api.ts'
import { costsCheck } from './apiThemes/costs.ts'
import { findCheck } from './apiThemes/find.ts'
import { ledgerCheck } from './apiThemes/ledger.ts'
import { metersCheck } from './apiThemes/meters.ts'
import { reportsCheck } from './apiThemes/reports.ts'
import type { ThemeCheck } from './apiThemes/theme.ts'
import { RELEASES_DIR } from './frozenFixtures.ts'

export const THEMES: readonly ThemeCheck[] = [metersCheck, costsCheck, ledgerCheck, reportsCheck, findCheck]

// Am Ende des Laufs wieder weg, auch wenn ein Test scheitert
const dirs: string[] = []
process.on('exit', () => { for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) })
export function newDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-schnittstelle-'))
  dirs.push(dir)
  return dir
}

// Der Bestand einer veröffentlichten Version, mit abgeschlossenen und offenen Abrechnungen
export async function startFixture(fixture: string, env: NodeJS.ProcessEnv = {}): Promise<Server> {
  const dir = newDir()
  new AdmZip(path.join(RELEASES_DIR, fixture, 'backup.zip')).extractAllTo(dir)
  return startServerIn(dir, env)
}

export const keyBody = (over: Partial<AccessKeyInput> = {}): AccessKeyInput => ({ name: 'Prüfprogramm', kind: 'program', permissions: ['read'], properties: 'all', expiresOn: null, ...over })
export async function createKey(s: { base: string }, over: Partial<AccessKeyInput> = {}, headers: Record<string, string> = {}): Promise<AccessKeyCreated> {
  const res = await fetch(`${s.base}/api/access-keys`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(keyBody(over)) })
  if (res.status !== 201) assert.fail(`Zugang nicht angelegt: ${res.status} ${await res.text()}`)
  return jsonOf<AccessKeyCreated>(res)
}
export const bearer = (key: string): Record<string, string> => ({ authorization: `Bearer ${key}` })

export type Answer = { template: string, path: string, status: number, text: string, body: any }
export async function call(s: { base: string }, key: string, apiPath: string, template = apiPath): Promise<Answer> {
  const res = await fetch(`${s.base}/api/v1${apiPath}`, { headers: bearer(key) })
  const text = await res.text()
  return { template, path: apiPath, status: res.status, text, body: JSON.parse(text) }
}

// Jede Aktion für jedes Objekt, jeden Zeitraum und jeden Mieter
export async function crawl(s: { base: string }, key: string, years: readonly number[]): Promise<Answer[]> {
  const out = [await call(s, key, '/properties')]
  for (const p of out[0]?.body.properties ?? []) {
    out.push(await call(s, key, `/properties/${p.id}/units`, '/properties/{propertyId}/units'))
    out.push(await call(s, key, `/properties/${p.id}/tenancies`, '/properties/{propertyId}/tenancies'))
    for (const year of years) {
      const settlement = await call(s, key, `/properties/${p.id}/settlements/${year}-01`, '/properties/{propertyId}/settlements/{period}')
      out.push(settlement)
      for (const st of settlement.body.statements ?? []) {
        out.push(await call(s, key, `/properties/${p.id}/settlements/${year}-01/statements/${st.tenancyId}`, '/properties/{propertyId}/settlements/{period}/statements/{tenancyId}'))
      }
    }
    for (const theme of THEMES) out.push(...await theme.crawl((apiPath, template) => call(s, key, apiPath, template), p.id, years))
  }
  return out
}
