// Die globale Suche über alle Objekte (#1060, Entwurf docs/superpowers/specs/2026-12-19-globale-suche-design.md).
//
// `buildSearchIndex` macht aus dem Bestand einmal einen Index (je Eintrag Titel und Text schon in der Schreibweise der
// Suche), `runSearch` geht ihn je Anfrage einmal durch, auch in mehreren Teilen. Gemerkt wird er in Teilen je nach
// Quelle (searchIndex.ts): Gebaut wird ein Teil beim ersten Suchen nach einem Schreiben an seinen Quellen. Rein, ohne
// Datenbank, damit der Test der Leistung (500 Wohnungen in 50 Objekten) ohne Server läuft. Welche Felder je Art
// durchsucht werden, steht im Entwurf, Abschnitt 1; Seiten, Einstellungen und Lexikon sucht der Client selbst.
import { readDay } from '../../shared/readDay.ts'
import { normalizeMarketLocation } from '../../shared/marketLocation.ts'
import { compareText } from '../../shared/apportion.ts'
import type { Contractor, CostItem, Damage, Equipment, Meter, Payment, Property, StoredDocument, Tenancy, TenantClaimView, UploadInfo, Unit } from '../../shared/types.ts'
import { centsSearchText, dateSearchText, foldSearch, matchTier, SEARCH_DATA_KINDS, SEARCH_LIMIT, SEARCH_MIN_LENGTH, searchWords, type SearchDataKind, type SearchGroup, type SearchHit, type SearchResponse } from '../../shared/search.ts'
import { meterTypeLabel } from '../../shared/wording.ts'
import { DOCUMENT_KIND_LABELS } from '../../shared/documents.ts'
import { kindSpec } from '../../shared/maintenance/catalog.ts'
import { periodContaining, periodLabel, periodOfKey, rulesOf } from '../../shared/period.ts'

export type SearchSource = {
  properties: Pick<Property, 'id' | 'name' | 'address' | 'archivedOn' | 'periodRules'>[]
  units: Pick<Unit, 'id' | 'propertyId' | 'name' | 'areaM2' | 'address' | 'features' | 'lockKeys'>[]
  tenancies: Pick<Tenancy, 'id' | 'unitId' | 'tenantName' | 'start' | 'end' | 'tenantNumber'>[]
  costItems: Pick<CostItem, 'id' | 'propertyId' | 'period' | 'category' | 'description' | 'vendor' | 'amountCents' | 'paidOn' | 'invoiceFile'>[]
  payments: Pick<Payment, 'id' | 'tenancyId' | 'date' | 'amountCents' | 'kind' | 'note'>[]
  // #1250: sonstige Forderungen, gerechnet in tenantClaims.ts
  claims?: (Pick<TenantClaimView, 'tenancyId' | 'designation' | 'tenantName' | 'unitName' | 'label' | 'date' | 'amountCents' | 'number' | 'note'> & { propertyId: string })[]
  meters: Pick<Meter, 'id' | 'propertyId' | 'unitId' | 'type' | 'meterNumber' | 'name' | 'marketLocation'>[]
  // Belege an Darlehen (#1148) mit den beteiligten Objekten
  loanFiles?: ReadonlyMap<string, ReadonlySet<string>>
  // Darlehen (#1148) mit ihren beteiligten Objekten; gesucht wird in Bezeichnung und Bank, nicht in der IBAN
  loans?: { id: string; label: string; lender: string | null; propertyIds: readonly string[] }[]
  uploads: Pick<UploadInfo, 'file' | 'originalName' | 'propertyId' | 'year' | 'invoiceDate' | 'kind' | 'serial'>[]
  documents: Pick<StoredDocument, 'id' | 'propertyId' | 'unitId' | 'tenancyId' | 'subjectLabel' | 'kind' | 'date' | 'title' | 'text'>[]
  // #901: für den ganzen Bestand, ohne Objekt
  contractors?: Contractor[]
  equipment: Pick<Equipment, 'id' | 'propertyId' | 'unitId' | 'kind' | 'label'>[]
  damages: Pick<Damage, 'id' | 'propertyId' | 'unitId' | 'title' | 'description' | 'noticedOn' | 'contractor'>[]
  // Die Positionen, an denen Belege hängen, wenn sie nicht selbst in diesem Index stehen (Teil `uploads`, searchIndex.ts)
  invoiceItems?: Pick<CostItem, 'propertyId' | 'category' | 'invoiceFile'>[]
  // #1120: Objekte und Wohnungen nur zum Nachschlagen (Name des Objekts, Wohnung am Schaden), ohne eigene Treffer. Die
  // Teile `records` und `uploads` (searchIndex.ts) setzen es; sonst stünde jedes Objekt dreifach, jede Wohnung doppelt da.
  lookupOnly?: true
}

type Place = Pick<SearchHit, 'propertyId' | 'propertyName' | 'archived'>
// `places`: ein Darlehen gehört zu mehreren Objekten; der Treffer nennt das gewählte, wenn es dabei ist, sonst das erste
type Entry = { hit: Omit<SearchHit, 'tier'>; title: string; text: string; places?: Place[] }
export type SearchIndex = { entries: Entry[] }

const PAYMENT_KIND_LABELS: Record<Payment['kind'], string> = { rent: 'Miete', settlement: 'Abrechnung', tenantClaim: 'Forderung' }
const join = (...parts: (string | null | undefined)[]): string => parts.filter((p): p is string => typeof p === 'string' && p.trim() !== '').join(' · ')
const monthText = (iso: string): string => `${iso.slice(5, 7)}/${iso.slice(0, 4)}`

export function buildSearchIndex(src: SearchSource): SearchIndex {
  const properties = new Map(src.properties.map((p) => [p.id, p]))
  const units = new Map(src.units.map((u) => [u.id, u]))
  const tenancies = new Map(src.tenancies.map((t) => [t.id, t]))
  const entries: Entry[] = []
  // `extra`: was außer Titel und Kontext gefunden werden soll (Beträge und Daten in allen Schreibweisen, Notizen)
  const add = (kind: SearchDataKind, id: string, propertyId: string | null, title: string, detail: string, extra: string, more: Partial<SearchHit> = {}) => {
    const p = propertyId ? properties.get(propertyId) : undefined
    const amount = more.amountCents !== undefined ? centsSearchText(more.amountCents) : ''
    entries.push({
      hit: { kind, id, propertyId, propertyName: p?.name ?? null, ...(p?.archivedOn ? { archived: true as const } : {}), title, detail, ...more },
      title: foldSearch(title),
      text: foldSearch([title, detail, p?.name ?? '', extra, amount, dateSearchText(more.date)].join(' ')),
    })
  }
  const unitName = (id: string | null | undefined): string => (id ? units.get(id)?.name ?? '' : '')

  for (const p of src.lookupOnly ? [] : src.properties) add('property', p.id, p.id, p.name, p.address ?? '', p.archivedOn ? 'archiviert' : '')
  for (const u of src.lookupOnly ? [] : src.units) add('unit', u.id, u.propertyId, u.name, `${String(u.areaM2).replace('.', ',')} m²`, [u.address, ...(u.features ?? []), ...(u.lockKeys ?? []).map((k) => k.kind)].filter(Boolean).join(' '))
  for (const t of src.tenancies) {
    const u = units.get(t.unitId)
    const span = t.end ? `${monthText(t.start)} bis ${monthText(t.end)}` : `seit ${monthText(t.start)}`
    add('tenancy', t.id, u?.propertyId ?? null, t.tenantName, join(u?.name, span), [t.tenantNumber, dateSearchText(t.start), dateSearchText(t.end)].join(' '))
  }
  for (const c of src.costItems) {
    const p = properties.get(c.propertyId)
    const period = periodOfKey(rulesOf(p), c.period)
    const title = c.description.trim() ? `${c.category} (${c.description.trim()})` : c.category
    add('costItem', c.id, c.propertyId, title, join(c.vendor, period ? periodLabel(period) : c.period), '', {
      amountCents: c.amountCents, ...(c.paidOn ? { date: c.paidOn } : {}), period: c.period,
    })
  }
  for (const pay of src.payments) {
    const t = tenancies.get(pay.tenancyId)
    const u = t ? units.get(t.unitId) : undefined
    const p = u ? properties.get(u.propertyId) : undefined
    let period: string | undefined
    try { period = periodContaining(rulesOf(p), pay.date).key } catch { period = undefined }
    add('payment', pay.id, u?.propertyId ?? null, t?.tenantName ?? '', join(PAYMENT_KIND_LABELS[pay.kind], u?.name, pay.note), '', {
      amountCents: pay.amountCents, date: pay.date, ...(period ? { period } : {}), calendarYear: Number(pay.date.slice(0, 4)),
    })
  }
  for (const c of src.claims ?? []) {
    add('claim', `${c.tenancyId}|${c.designation}`, c.propertyId, c.label, join(c.unitName, c.tenantName, c.number ? `Nummer ${c.number}` : null), c.note ?? '', {
      amountCents: c.amountCents, ...(readDay(c.date) === null ? {} : { date: c.date, calendarYear: Number(c.date.slice(0, 4)) }),
    })
  }
  for (const m of src.meters) {
    const type = meterTypeLabel(m.type)
    add('meter', m.id, m.propertyId, m.meterNumber?.trim() || m.name || type, join(type, m.unitId ? unitName(m.unitId) : 'Haus'), [m.name, m.marketLocation].filter(Boolean).join(' '))
  }
  // Ein Beleg an einer Position gehört zu deren Objekt; im Eingang zu dem, dem er zugedacht ist.
  const itemOfFile = new Map((src.invoiceItems ?? src.costItems).flatMap((c) => (c.invoiceFile ? [[c.invoiceFile, c] as const] : [])))
  for (const r of src.uploads) {
    if (r.kind === 'meterPhoto') continue
    const item = itemOfFile.get(r.file)
    const atLoan = src.loanFiles?.get(r.file)
    add('receipt', r.file, item?.propertyId ?? r.propertyId ?? [...(atLoan ?? [])][0] ?? null, r.originalName || r.file, join(r.serial !== null ? `Nr. ${r.serial}` : null, item ? item.category : atLoan ? 'beim Darlehen' : 'im Eingang'), '', {
      ...(r.invoiceDate ? { date: r.invoiceDate } : {}), ...(item ? {} : atLoan ? { atLoan: true as const } : { inInbox: true as const }),
    })
  }
  for (const d of src.documents) {
    add('document', d.id, d.propertyId, d.title, join(DOCUMENT_KIND_LABELS[d.kind] ?? d.kind, d.subjectLabel), d.text ?? '', { date: d.date })
  }
  for (const e of src.equipment) add('equipment', e.id, e.propertyId, e.label, join(kindSpec(e.kind).label, e.unitId ? unitName(e.unitId) : 'Haus'), '')
  for (const c of src.contractors ?? []) {
    add('contractor', c.id, null, c.name, join(c.trade, c.contactPerson, c.phone), [c.address, c.email, c.emergencyPhone, c.customerNumber, c.note].filter(Boolean).join(' '))
  }
  for (const d of src.damages) add('damage', d.id, d.propertyId, d.title, join('Schaden', d.unitId ? unitName(d.unitId) : 'Haus'), [d.description, d.contractor].filter(Boolean).join(' '), { date: d.noticedOn })
  for (const l of src.loans ?? []) {
    const places = l.propertyIds.map((id): Place => ({ propertyId: id, propertyName: properties.get(id)?.name ?? null, ...(properties.get(id)?.archivedOn ? { archived: true as const } : {}) }))
    add('loan', l.id, l.propertyIds[0] ?? null, l.label, join('Darlehen', l.lender), places.map((p: Place) => p.propertyName ?? '').join(' '))
    const entry = entries.at(-1)
    if (entry) entry.places = places
  }
  return { entries }
}

const TITLE_ORDER = new Intl.Collator('de-DE', { numeric: true })

// `scope.only`: nur dieses Objekt („Nur …“ im Fenster). `scope.prefer`: das gewählte Objekt; in derselben Stufe steht es
// zuerst, und zwar vor dem Schnitt bei SEARCH_LIMIT (Durchsicht des Entwurfs, S3).
export function runSearch(index: SearchIndex | readonly SearchIndex[], query: string, scope: { only?: string; prefer?: string } = {}): SearchResponse {
  const propertyId = scope.only
  const words = searchWords(query)
  if (query.trim().length < SEARCH_MIN_LENGTH || words.length === 0) return { query, groups: [] }
  // Auf der Rechnung steht die Marktlokation in Gruppen (#1263): bei Zählern zählt sie auch zusammengeschrieben
  const market = /^\d{11}$/.test(normalizeMarketLocation(query)) ? [normalizeMarketLocation(query)] : null
  const found = new Map<SearchDataKind, SearchHit[]>()
  for (const e of (Array.isArray(index) ? index : [index]).flatMap((part) => part.entries)) {
    const chosen = scope.only ?? scope.prefer
    const place = chosen === undefined ? undefined : e.places?.find((p: Place) => p.propertyId === chosen)
    if (propertyId !== undefined && e.hit.propertyId !== propertyId && !place) continue
    const tier = matchTier(words, e.title, e.text) ?? (market !== null && e.hit.kind === 'meter' ? matchTier(market, e.title, e.text) : null)
    if (tier === null) continue
    const list = found.get(e.hit.kind)
    const { archived: _archived, ...bare } = e.hit
    const hit: SearchHit = place ? { ...bare, ...place, tier } : { ...e.hit, tier }
    if (list) list.push(hit)
    else found.set(e.hit.kind, [hit])
  }
  const groups: SearchGroup[] = []
  for (const kind of SEARCH_DATA_KINDS) {
    const list = found.get(kind)
    if (!list) continue
    const own = (h: SearchHit): number => (scope.prefer !== undefined && h.propertyId === scope.prefer ? 0 : 1)
    list.sort((a, b) => a.tier - b.tier || own(a) - own(b) || compareText(b.date ?? '', a.date ?? '') || TITLE_ORDER.compare(a.title, b.title))
    groups.push({ kind, total: list.length, hits: list.slice(0, SEARCH_LIMIT) })
  }
  return { query, groups }
}
