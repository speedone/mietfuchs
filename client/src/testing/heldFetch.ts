// Ein `fetch` für Tests, das gewählte Abrufe festhält, bis der Test sie beantwortet (Wettlauf zweier Antworten, #758). Ein
// Abruf mit Signal, der abgebrochen wird, endet wie im Browser mit einem AbortError; einer ohne Signal läuft weiter.
export type Held = { url: string, release: (body: unknown, status?: number) => void, signal: AbortSignal | null }

export function holdingFetch(
  inner: (url: string, init?: RequestInit) => Promise<Response> | Response,
  shouldHold: (path: string) => boolean,
  held: Held[],
): (url: string, init?: RequestInit) => Promise<Response> {
  return async (url, init) => {
    const path = url.split('?')[0] ?? url
    if (!shouldHold(path)) return inner(url, init)
    return new Promise<Response>((resolve, reject) => {
      const signal = init?.signal ?? null
      held.push({
        url,
        signal,
        release: (body, status = 200) => resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })),
      })
      signal?.addEventListener('abort', () => reject(new DOMException('Abgebrochen', 'AbortError')))
    })
  }
}
