// Typen für den Import aus den Tests (#1246); der Server übersetzt ohne allowJs. Die Datei selbst prüft
// `npm run typecheck` mit checkJs (scripts/tsconfig.json).
import type http from 'node:http'
export type FakeDocument = {
  id: number, title: string, tags: number[], added: string, mime_type: string, original_file_name: string | null
  archived_file_name: string | null, user_can_change: boolean, hidden?: boolean, content: Buffer, archive?: Buffer
}
export type FakeRequest = { method: string, url: string, headers: http.IncomingHttpHeaders, body: string }
type Answer = ((req: http.IncomingMessage, res: http.ServerResponse) => boolean) | null
export type FakePaperless = {
  state: { token: string, versions: number[], documents: FakeDocument[], tags: { id: number, name: string, hidden?: boolean }[], missing: string[], answer: Answer, requests: FakeRequest[] }
  url: string
  port: number
  stop: () => void
}
export const FAKE_TOKEN: string
export function fakePdf(text: string): Buffer
export function fakeDocument(id: number, title: string, extra?: Partial<FakeDocument>): FakeDocument
export function startFakePaperless(options?: {
  port?: number, host?: string, versions?: number[], documents?: FakeDocument[], answer?: Answer, server?: (handler: http.RequestListener) => http.Server
}): Promise<FakePaperless>
