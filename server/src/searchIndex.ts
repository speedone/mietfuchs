// Der Index der globalen Suche, so gemerkt, dass er nie veraltet (#1060, angepasst an #1062).
//
// Drei Teile, je nachdem, woher ihre Quellen kommen:
// - `stock`: Objekte, Wohnungen, Mietverhältnisse, Kosten, Zahlungen, Zähler und Ausstattung stehen im Bestand. Gemerkt
//   mit `onStock` am Bestand selbst: Der bleibt derselbe Gegenstand, bis sich eine seiner Tabellen ändert (db/read.ts).
//   `buildSearchIndex` liest dabei nichts außerhalb des Bestands (Regel in stockMemo.ts) und hängt nicht am Tag.
// - `records`: Dokumente, Schäden und Darlehen stehen nicht im Bestand. Ihr Teil hängt am Bestand (Name und Archiv des Objekts
//   stehen in jedem Treffer) und an den Zählern ihrer Tabellen (db/stockCache.ts). Ohne Stand (während eines Schreibens)
//   oder ohne Zählung wird er jedes Mal neu gebaut.
// - `uploads`: Belege liegen auch auf der Platte; was dort liegt, kennt keine Zählung. Deshalb je Anfrage neu, das ist
//   eine Tabelle und ein Blick in den Ordner.
import type { Database } from './db/client.ts'
import { readStock, type Stock } from './db/read.ts'
import { stockCountsOf, stockStateOf } from './db/stockCache.ts'
import { allDocuments } from './db/documents.ts'
import { listContractors } from './db/contractors.ts'
import { listDamagesOfAll } from './db/damages.ts'
import { allLoans, loanFileProperties } from './db/loans.ts'
import { loanPropertyIds } from '../../shared/loans.ts'
import { uploadRows } from './db/uploads.ts'
import { describeFolder } from './uploads.ts'
import { everyClaim } from '../../shared/claims.ts'
import { tenantClaimsView } from './tenantClaims.ts'
import { onStock } from './stockMemo.ts'
import { buildSearchIndex, type SearchIndex, type SearchSource } from './search.ts'

export type SearchIndexParts = { stock: SearchIndex; records: SearchIndex; uploads: SearchIndex }

// Die Tabellen, die `allDocuments`, `listDamagesOfAll`, `listContractors` und (für Bezeichnung, Bank und Objekte) `allLoans` lesen. Wer dort eine weitere Tabelle dazunimmt, nennt sie hier.
const RECORD_TABLES = ['documents', 'damages', 'contractors', 'loans', 'loan_splits', 'loan_parts'] as const

const keptRecords = new WeakMap<Stock, { key: string; index: SearchIndex }>()

const NONE: Pick<SearchSource, 'units' | 'tenancies' | 'costItems' | 'payments' | 'meters' | 'uploads' | 'documents' | 'equipment' | 'damages'> = {
  units: [], tenancies: [], costItems: [], payments: [], meters: [], uploads: [], documents: [], equipment: [], damages: [],
}

// Der Schlüssel des Teils `records` außer dem Bestand, oder `null`, wenn er nicht zu merken ist.
function recordsKey(db: Database): string | null {
  const state = stockStateOf(db)
  const counts = stockCountsOf(db)
  if (state === null || counts === null) return null
  const parts: string[] = [state.foreign]
  for (const table of RECORD_TABLES) {
    const n = counts.get(table)
    if (n === undefined || n === null) return null
    parts.push(`${table}=${n}`)
  }
  return parts.join('|')
}

export async function readSearchIndex(db: Database, uploadDir: string): Promise<SearchIndexParts> {
  const stock = await readStock(db)
  const properties = stock.properties
  const stockPart = onStock(stock, 'search-index', () => buildSearchIndex({
    ...NONE, properties, units: stock.units, tenancies: stock.tenancies, costItems: stock.costItems,
    // #1035: Zahlungen auf Forderungen stehen im Bestand getrennt (`claimPayments`); gefunden werden sie wie jede Zahlung.
    payments: [...stock.payments, ...stock.claimPayments],
    claims: properties.flatMap((p) => everyClaim(tenantClaimsView(stock, p.id)).map((c) => ({ ...c, propertyId: p.id }))),
    meters: stock.meters, equipment: stock.equipment ?? [],
  }))

  const key = recordsKey(db)
  const kept = keptRecords.get(stock)
  let records: SearchIndex
  if (key !== null && kept?.key === key) records = kept.index
  else {
    // Die Wohnungen aus dem Bestand nennen beim Schaden die Wohnung; der Eintrag hängt ohnehin am Bestandsobjekt. Objekte und
    // Wohnungen selbst stehen nur im Teil `stock` (#1120).
    records = buildSearchIndex({ ...NONE, lookupOnly: true, properties, units: stock.units, documents: await allDocuments(db), damages: await listDamagesOfAll(db), contractors: await listContractors(db),
      loans: (await allLoans(db)).map((l) => ({ id: l.id, label: l.label, lender: l.lender, propertyIds: loanPropertyIds(l) })) })
    // Erst nach dem Lesen nachsehen: Hat sich inzwischen etwas geändert (ein Schreiben im selben Vorgang), wird nicht gemerkt.
    if (key !== null && recordsKey(db) === key) keptRecords.set(stock, { key, index: records })
  }

  // Ein Beleg an einer Position gehört zu deren Objekt: dafür die Kosten aus dem Bestand, nur zum Nachschlagen.
  const uploads = buildSearchIndex({ ...NONE, lookupOnly: true, properties, invoiceItems: stock.costItems, uploads: describeFolder(uploadDir, await uploadRows(db)), loanFiles: await loanFileProperties(db) })
  return { stock: stockPart, records, uploads }
}
