// Prüfungen der Schnittstelle, Thema Nachschlagen, Suche und Posteingang (#1304); benutzt von `crawl` und der Textprüfung
import fs from 'node:fs'
import path from 'node:path'
import type { ThemeCheck } from './theme.ts'

// Zwei, denn an den ersten Beleg hängt die Textprüfung ein Darlehen
const FILES = ['1700000000000_seed-darlehen.pdf', '1700000000001_seed-eingang.pdf']
// Das Merkwort der Textprüfung, ein Jahr, Arten und der Anfang einer IBAN
const QUERIES = ['merkwort', '2025', 'Mieter', 'Zahlung', 'Grundsteuer', 'DE']

export const findCheck: ThemeCheck = {
  crawl: async (get, propertyId) => {
    const out = [
      await get('/inbox', '/inbox'), await get(`/inbox?propertyId=${propertyId}`, '/inbox'),
      await get('/law-rules', '/law-rules'), await get('/law-rules?query=Kaution', '/law-rules'),
      await get('/law-rules/tv-signal', '/law-rules/{ruleId}'), await get('/law-rules/co2.price', '/law-rules/{ruleId}'),
      await get('/glossary', '/glossary'), await get('/glossary/annuity', '/glossary/{termId}'),
    ]
    for (const q of QUERIES) {
      let offset: number | null = 0
      while (offset !== null) {
        const page = await get(`/search?query=${encodeURIComponent(q)}&offset=${offset}`, '/search')
        out.push(page)
        offset = page.body.nextOffset ?? null
      }
    }
    out.push(await get(`/search?query=Einheit&propertyId=${propertyId}&kind=unit`, '/search'))
    return out
  },
  // Ein ausgelesener Beleg im Eingang; die Datei muss es geben, sonst zählt er nicht
  seed: (c, dataDir) => {
    fs.mkdirSync(path.join(dataDir, 'uploads'), { recursive: true })
    for (const [i, file] of FILES.entries()) {
      fs.writeFileSync(path.join(dataDir, 'uploads', file), `%PDF-1.4 seed ${i}`)
      c.exec(`INSERT INTO uploads (file, original_name, mime_type, size_bytes, uploaded_at, sha256) VALUES ('${file}', 'Rechnung.pdf', 'application/pdf', 15, '2025-03-01T10:00:00.000Z', '${String(i).repeat(64)}')`)
      c.exec(`INSERT INTO assessments (id, file, year, vendor, invoice_date, total_gross_cents, created_at) VALUES ('seed-eingang-${i}', '${file}', 2025, 'Firma', '2025-02-20', 12345, '2025-03-01T10:00:00.000Z')`)
    }
  },
  marked: ['uploads.original_name', 'assessments.vendor'],
  texts: ['uploads.original_name', 'assessments.vendor'],
}
