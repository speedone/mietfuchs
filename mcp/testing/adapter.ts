// Helfer der Tests: das gebaute Paket außerhalb des Repos auspacken und mit dem Client des SDK starten, wie ein KI-Programm es
// tut. MIETFUCHS_MCPB nennt ein fertiges Paket (release.yml prüft damit genau die Datei, die ans Release geht).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import type * as z from 'zod'
import type { ActionSpec } from '../../server/src/api/define.ts'
import { ACTIONS } from '../../server/src/api/actions.ts'
import { WRITES } from '../../server/src/api/writes.ts'
import { openApi } from '../../server/src/api/openapi.ts'
import { packageMcp } from '../../scripts/package-mcp.mjs'

const AdmZip = createRequire(new URL('../../server/package.json', import.meta.url))('adm-zip') as new (file: string) => { extractAllTo: (dir: string) => void }

export const tempDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-mcp-'))

export async function unpackedPackage(): Promise<string> {
  const dir = tempDir()
  const file = process.env.MIETFUCHS_MCPB || path.join(dir, 'mietfuchs-ki.mcpb')
  if (!process.env.MIETFUCHS_MCPB) await packageMcp({ out: file })
  new AdmZip(path.resolve(file)).extractAllTo(path.join(dir, 'paket'))
  return path.join(dir, 'paket')
}

export const ERAS = ['2026-07-28', '2025-11-25'] as const
export type Era = (typeof ERAS)[number]
export type Answer = { failed: boolean, texts: string[], data: any }
export type Adapter = Awaited<ReturnType<typeof startAdapter>>

export async function startAdapter(dir: string, { url, key, era = ERAS[0], env = {}, onListChanged }: { url: string, key: string, era?: Era, env?: Record<string, string>, onListChanged?: () => void }) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  const { args, env: names } = manifest.server.mcp_config as { args: string[], env: Record<string, string> }
  const fill = (text: string) => text.replace('${__dirname}', dir).replace('${user_config.url}', url).replace('${user_config.key}', key)
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: args.map(fill),
    env: { ...Object.fromEntries(Object.entries(names).map(([name, value]) => [name, fill(value)])), ...env },
    cwd: dir,
    stderr: 'pipe',
  })
  let log = ''
  transport.stderr?.on('data', (chunk: Buffer) => { log += chunk.toString() })
  const client = new Client({ name: 'Prüfprogramm', version: '1' }, {
    versionNegotiation: { mode: era === '2026-07-28' ? { pin: era } : 'legacy' },
    ...(onListChanged ? { listChanged: { tools: { onChanged: onListChanged } } } : {}),
  })
  await client.connect(transport)
  assert.equal(client.getNegotiatedProtocolVersion(), era)
  return {
    client,
    log: () => log,
    tools: async () => (await client.listTools()).tools,
    async call(name: string, args: Record<string, unknown> = {}): Promise<Answer> {
      const { content, isError } = await client.callTool({ name, arguments: args })
      const texts = content.map((c) => (c.type === 'text' ? c.text : assert.fail(`kein Text: ${c.type}`)))
      return { failed: isError === true, texts, data: isError ? null : JSON.parse(texts[1] ?? '') }
    },
    stop: () => client.close(),
  }
}

// ---------- Nachgebautes Mietfuchs ----------
// Mit der echten Beschreibung des Servers; `extra` steht für Aktionen, die es beim Bau des Adapters noch nicht gab

export type Seen = { method: string, path: string, key: string | undefined, connection: number | undefined }
// `hang`: nimmt die Anfrage an und antwortet nie
type Reply = { status?: number, headers?: Record<string, string>, body: unknown, hang?: true }
export const HEALTH: Reply = { body: { app: 'mietfuchs', status: 'ok' } }
// Wie der Server sie ausliefert, also samt den schreibenden Aktionen (#1247)
export const describe = (extra: readonly ActionSpec<z.ZodObject, z.ZodObject>[] = []): Record<string, unknown> => openApi([...ACTIONS.map((a) => a.spec), ...WRITES, ...extra], '9.9.9')

// Was der Server zum Lesen anbietet; daraus und nur daraus werden Werkzeuge
export const readActions = (): { name: string, title: string, description: string }[] =>
  Object.values(describe().paths as Record<string, { get?: { operationId: string, summary: string, description: string } }>)
    .flatMap(({ get }) => (get ? [{ name: get.operationId, title: get.summary, description: get.description }] : []))

export async function serve(replies: Record<string, Reply>, { port = 0, create = (handler: http.RequestListener): http.Server => http.createServer(handler) } = {}) {
  const seen: Seen[] = []
  const server = create((req, res) => {
    seen.push({ method: req.method ?? '', path: req.url ?? '', key: req.headers.authorization, connection: req.socket.remotePort })
    const { status = 200, headers = {}, body, hang } = replies[req.url ?? ''] ?? { status: 404, body: { error: 'Diese Adresse gibt es in der Schnittstelle nicht.' } }
    if (hang) return
    const text = typeof body === 'string' ? body : JSON.stringify(body)
    res.writeHead(status, { 'content-type': typeof body === 'string' ? 'text/html' : 'application/json', ...headers }).end(text)
  })
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
  const used = (server.address() as AddressInfo).port
  return {
    port: used,
    url: `http://127.0.0.1:${used}`,
    seen,
    stop: () => new Promise<void>((resolve) => {
      server.close(() => resolve())
      server.closeAllConnections()
    }),
  }
}
