// Der Rückfall auf die index.html (#1134): für Seiten der Oberfläche ja, für fehlende Programmteile nein. Sonst bekam ein Tab
// von vor einem Update für ein altes /assets/… die index.html mit 200, und Safari meldete einen falschen Inhaltstyp.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import express from 'express'
import { spaFallback, SPA_PATHS } from '../src/spaFallback.ts'

test('fehlende Dateien unter /assets/ antworten mit 404, alles andere mit der Oberfläche', async (t) => {
  const app = express()
  app.get('/assets/da.js', (_req, res) => { res.type('js').send('1') })
  app.get(SPA_PATHS, spaFallback((res) => { res.type('html').send('OBERFLÄCHE') }))
  const server = app.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await new Promise((resolve) => server.once('listening', resolve))
  const get = async (p: string) => { const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${p}`); return { status: r.status, text: await r.text(), cache: r.headers.get('cache-control') } }
  assert.equal((await get('/assets/da.js')).text, '1')
  for (const p of ['/assets/alt-abc.js', '/assets/alt.css?x=1', '/Assets/alt.js', '/assets/a/b.mjs', '/%61ssets/alt.js']) {
    const r = await get(p)
    assert.equal(r.status, 404, p)
    assert.doesNotMatch(r.text, /OBERFLÄCHE/, p)
    assert.equal(r.cache, 'no-store', p)
  }
  for (const p of ['/', '/abrechnung/2025', '/assetsliste', '/kosten?x=/assets/']) assert.equal((await get(p)).text, 'OBERFLÄCHE', p)
  assert.equal((await get('/api/x')).status, 404)
})
