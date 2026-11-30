// @vitest-environment jsdom
// #758: Antwortet etwas ohne JSON-Rumpf mit einem Fehler (ein vorgeschalteter Proxy mit 502 oder 500), stand
// „500 Internal Server Error“ in der Oberfläche. Jetzt steht ein Satz in Laienworten, der Statuscode nur als Zusatz.
// Ein deutscher Satz des Servers bleibt, und ein technischer Text des Servers steht nie allein.
import { afterEach, expect, test, vi } from 'vitest'
import { api, ApiError, errorText, loadErrorText } from './api'

afterEach(() => vi.unstubAllGlobals())

const answer = (status: number, statusText: string, body: string, type = 'text/html') => async () =>
  new Response(body, { status, statusText, headers: { 'content-type': type } })

const failure = async (status: number, statusText: string, body: string, type?: string): Promise<ApiError> => {
  vi.stubGlobal('fetch', answer(status, statusText, body, type))
  const err = await api('/api/units').catch((e: unknown) => e)
  expect(err).toBeInstanceOf(ApiError)
  return err as ApiError
}

test('502 und 500 ohne JSON: ein deutscher Satz mit dem Weg weiter, der Code nur in Klammern am Ende', async () => {
  for (const [status, text] of [[502, 'Bad Gateway'], [500, 'Internal Server Error'], [503, 'Service Unavailable'], [504, 'Gateway Timeout']] as const) {
    const err = await failure(status, text, '<html><body>nginx</body></html>')
    expect(err.status).toBe(status)
    expect(err.message).not.toContain(text)
    expect(err.message).not.toMatch(/^\d{3}\b/)
    expect(err.message).toMatch(/noch einmal/)
    expect(err.message).toMatch(new RegExp(`\\(Fehler ${status}\\)$`))
    expect(errorText(err)).toBe(err.message)
    expect(loadErrorText(err)).toBe(err.message)
  }
})

test('404 und 413 ohne JSON haben ihren eigenen Satz', async () => {
  expect((await failure(404, 'Not Found', 'nope')).message).toMatch(/^Mietfuchs kennt diese Adresse nicht.*\(Fehler 404\)$/)
  expect((await failure(413, 'Payload Too Large', '')).message).toMatch(/zu groß.*\(Fehler 413\)$/)
  expect((await failure(418, '', '')).message).toMatch(/\(Fehler 418\)$/)
})

test('ein deutscher Satz des Servers bleibt dieser Satz', async () => {
  const err = await failure(409, 'Conflict', JSON.stringify({ error: 'Für dieses Jahr ist bereits eine Abrechnung abgeschlossen.' }), 'application/json')
  expect(err.message).toBe('Für dieses Jahr ist bereits eine Abrechnung abgeschlossen.')
})

test('ein technischer Text des Servers steht nie roh da, sondern als Zusatz hinter einem Satz', async () => {
  for (const technical of ['SQLITE_BUSY: database is locked', 'database is locked', 'ECONNREFUSED 127.0.0.1:11434', 'Unexpected token < in JSON at position 0', 'Failed query: select 1', 'Failed query: select * from tenancies where tenant_name = "Müller" und']) {
    const err = await failure(500, 'Internal Server Error', JSON.stringify({ error: technical }), 'application/json')
    expect(err.message).toMatch(/noch einmal/)
    expect(err.message.endsWith(`(${technical})`)).toBe(true)
    expect(err.message.startsWith(technical)).toBe(false)
  }
})

test('der Satz des Servers mit dem Befund dahinter (Technischer Befund) bleibt unverändert', async () => {
  const text = 'Mietfuchs ist gerade mit den Daten beschäftigt.\n\nTechnischer Befund: SQLITE_BUSY: database is locked'
  expect((await failure(503, 'Service Unavailable', JSON.stringify({ error: text }), 'application/json')).message).toBe(text)
})

// K5: Ein deutscher Satz des Servers bleibt der Satz, auch wenn er ein Fachkürzel oder einen Namen trägt, der technisch aussieht;
// der allgemeine Satz zum Status steht nur, wenn der Server keinen deutschen Satz geliefert hat. Echte Sätze aus server/src/index.ts.
test('fachliche Sätze des Servers (404, 409) bleiben unverändert, auch mit technisch aussehenden Namen', async () => {
  const echt = [
    [404, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.'],
    [404, 'Den Beleg „ECONNREFUSED.pdf“ gibt es unter „Belege“ nicht (mehr). Bitte wählen Sie ihn neu oder laden Sie ihn hoch.'],
    [409, 'Die Abrechnung 2025 muss dem Mieter nach § 556 Abs. 3 BGB zugehen; undefined ist keine Frist. Bitte prüfen Sie das Datum.'],
    [400, 'Welches Objekt ist gemeint? Seit es mehrere Objekte gibt, braucht diese Anfrage die Angabe property.'],
  ] as const
  for (const [status, text] of echt) {
    const err = await failure(status, 'x', JSON.stringify({ error: text }), 'application/json')
    expect(err.message, `${status}: ${text}`).toBe(text)
  }
})
