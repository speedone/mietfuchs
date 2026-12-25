// Suche und Posteingang (#1304); beschrieben in findSpecs.ts.
//
// **Gesucht wird nur in dem, was der Treffer selbst zeigt.** Jeder mögliche Treffer wird gebaut wie eine Antwort, `restrict`
// nimmt weg, wofür das Recht fehlt, und erst aus dem Rest entsteht der Suchtext (`textOf`). Sonst wäre die Suche ein Orakel:
// Eine Telefonnummer fände ihren Mieter, obwohl der Zugang keine lesen darf. Der Index der Oberfläche (search.ts) taugt
// deshalb nicht, er kennt auch Notizen. Objekte, die der Zugang nicht umfasst, werden gar nicht erst gebaut; Zahl und Teile zählen danach.
import type * as z from 'zod'
import { compareName } from '../../../shared/compareName.ts'
import { settlementKeyOf } from '../../../shared/heatingPeriod.ts'
import { effectiveLandlord } from '../../../shared/landlord.ts'
import { rulesOf } from '../../../shared/period.ts'
import { centsSearchText, dateSearchText, foldSearch, matchTier, searchWords, type SearchTier } from '../../../shared/search.ts'
import type { TenantClaimView } from '../../../shared/types.ts'
import { meterTypeLabel } from '../../../shared/wording.ts'
import { action, allowed, byText, propertyFor, tenanciesOf, unitsOf, type Action, type ApiStock, type Caller, type Source } from './action.ts'
import { restrict } from './define.ts'
import { HITS_PER_ANSWER, HitKindSchema, HitSchema, listInbox, RECEIPTS_PER_ANSWER, search } from './findSpecs.ts'
import { isDay } from './keys.ts'

// Ein Beleg ohne Kostenposition und Darlehen. `readPropertyId`: das Objekt seiner Auswertung, es kann von der Ablage abweichen
export type InboxFile = {
  sha256: string, propertyId: string | null, readPropertyId: string | null, year: number | null, receivedAt: string
  status: 'notEvaluated' | 'toReview' | 'dismissed', invoiceDate: string | null, readTotalCents: number | null, fileName: string, issuer: string | null
}
// Was dieses Thema außer dem Bestand braucht, gefüllt in index.ts (`source.find`)
export type FindSource = { inbox: () => Promise<InboxFile[]>, claims: (propertyId: string) => Promise<readonly TenantClaimView[]> }

type Hit = z.input<typeof HitSchema>
const present = (list: readonly (string | null | undefined)[]): string[] => list.filter((x): x is string => typeof x === 'string' && x.trim() !== '')
const dayOf = (v: string | null | undefined): string | null => (isDay(v) ? v : null)

const propertiesFor = (stock: ApiStock, caller: Caller) => {
  const list = stock.properties.filter((p) => allowed(caller, p))
  const names = new Map(list.map((p) => [p.id, p.name]))
  return { list, nameOf: (id: string | null) => (id === null ? null : names.get(id) ?? '') }
}

// Belege, die der Zugang sehen darf. Ohne Objekt nur für alle; nennt die Auswertung ein anderes Objekt, muss auch das frei sein
function visibleInbox(files: readonly InboxFile[], caller: Caller, only: string | undefined): InboxFile[] {
  const free = (id: string | null) => caller.properties === 'all' || (id !== null && caller.properties.includes(id))
  return files.filter((f) => free(f.propertyId) && (f.readPropertyId === null || free(f.readPropertyId)) && (only === undefined || f.propertyId === only))
    .sort((a, b) => byText(b.receivedAt, a.receivedAt) || byText(a.sha256, b.sha256))
}

// ---------- Suche ----------
const KIND_WORDS: Record<Hit['kind'], string> = { property: 'Objekt', unit: 'Einheit', tenancy: 'Mietverhältnis', meter: 'Zähler', cost: 'Kosten', payment: 'Zahlung', claim: 'Forderung', receipt: 'Beleg' }
const EMPTY = { unitId: null, unitName: null, tenancyId: null, tenantName: null, category: null, meterType: null, amountCents: null, date: null, periodKey: null, texts: [] }

async function candidates(stock: ApiStock, caller: Caller, source: Source, only: string | undefined, kind: Hit['kind'] | undefined): Promise<Hit[]> {
  const { list, nameOf } = propertiesFor(stock, caller)
  const wants = (k: Hit['kind']): boolean => kind === undefined || kind === k
  const out: Hit[] = []
  for (const p of list) {
    if (only !== undefined && p.id !== only) continue
    const at = { ...EMPTY, propertyId: p.id, propertyName: nameOf(p.id) }
    const landlord = effectiveLandlord(p, stock.settings)
    if (wants('property')) out.push({ ...at, kind: 'property', id: p.id, texts: present([p.address, landlord.landlordName]), iban: landlord.iban })
    const units = unitsOf(stock, p.id)
    const unitNames = new Map(units.map((u) => [u.id, u.name]))
    const unitAt = (id: string | null | undefined) => {
      const name = id ? unitNames.get(id) : undefined
      return id && name !== undefined ? { unitId: id, unitName: name } : { unitId: null, unitName: null }
    }
    if (wants('unit')) for (const u of units) out.push({ ...at, ...unitAt(u.id), kind: 'unit', id: u.id, texts: present([u.address, u.floor]) })
    const tenancies = tenanciesOf(stock, p.id)
    const tenants = new Map(tenancies.map((t) => [t.id, { ...unitAt(t.unitId), tenancyId: t.id, tenantName: t.tenantName }]))
    if (wants('tenancy')) {
      for (const t of tenancies) out.push({ ...at, ...tenants.get(t.id), kind: 'tenancy', id: t.id, date: dayOf(t.start), texts: present([t.tenantNumber]), contact: present([t.email, t.phone, t.correspondenceAddress]), iban: t.iban })
    }
    if (wants('meter')) {
      for (const m of stock.meters) if (m.propertyId === p.id) out.push({ ...at, ...unitAt(m.unitId), kind: 'meter', id: m.id, meterType: m.type, texts: present([m.name, m.meterNumber]), contact: present([m.marketLocation]) })
    }
    if (wants('cost')) {
      const rules = rulesOf(p)
      const plants = stock.heatingPlants.filter((h) => h.propertyId === p.id)
      for (const c of stock.costItems) {
        if (c.propertyId !== p.id) continue
        out.push({
          ...at, kind: 'cost', id: c.id, category: c.category, amountCents: c.amountCents,
          periodKey: settlementKeyOf(c, rules, plants).key, texts: present([c.description, c.vendor]),
        })
      }
    }
    if (wants('payment')) {
      for (const pay of [...stock.payments, ...stock.claimPayments]) {
        const tenant = tenants.get(pay.tenancyId)
        if (tenant) out.push({ ...at, ...tenant, kind: 'payment', id: pay.id, amountCents: pay.amountCents, date: dayOf(pay.date) })
      }
    }
    if (wants('claim')) {
      for (const c of await source.find.claims(p.id)) {
        const tenant = tenants.get(c.tenancyId)
        // Eine abgelöste zählt nirgends mehr, wie in list_open_items
        if (tenant && !c.superseded) out.push({ ...at, ...tenant, kind: 'claim', id: c.claimId ?? null, amountCents: c.amountCents, date: dayOf(c.date), texts: present([c.label]) })
      }
    }
  }
  if (wants('receipt')) {
    for (const f of visibleInbox(await source.find.inbox(), caller, only)) {
      out.push({ ...EMPTY, kind: 'receipt', id: f.sha256 || null, propertyId: f.propertyId, propertyName: nameOf(f.propertyId), amountCents: f.readTotalCents, date: dayOf(f.invoiceDate), texts: present([f.fileName, f.issuer]) })
    }
  }
  return out
}

// Womit eine Art überschrieben ist; steht das Gesuchte darin, kommt sie vor denen, die es nur erwähnen
const titleOf = (h: Hit): string => (({ property: h.propertyName, unit: h.unitName, tenancy: h.tenantName, meter: h.texts[0], cost: h.category, payment: '', claim: h.texts[0], receipt: h.texts[0] }) as const)[h.kind] ?? ''
// Nur aus dem schon beschränkten Treffer, nie aus dem Bestand
const textOf = (h: Hit): string => [
  KIND_WORDS[h.kind], h.propertyName, h.unitName, h.tenantName, h.category, h.meterType === null ? null : meterTypeLabel(h.meterType),
  h.amountCents === null ? null : centsSearchText(h.amountCents), dateSearchText(h.date), dateSearchText(h.periodKey), ...h.texts, ...h.contact ?? [],
].filter(Boolean).join(' ')
// IBAN, Zählernummer und Marktlokation stehen auf Papier in Gruppen: ab acht Zeichen auch ohne Leerzeichen verglichen
const compact = (value: string): string => value.replaceAll(/\s/g, '').toLowerCase()
const COMPACT_MIN = 8

function tierOf(h: Hit, words: readonly string[], number: string | null): SearchTier | null {
  const tier = matchTier(words, foldSearch(titleOf(h)), foldSearch(textOf(h)))
  if (tier !== null || number === null) return tier
  return [h.iban, ...h.texts, ...h.contact ?? []].some((v) => v !== undefined && compact(v).includes(number)) ? 4 : null
}

const found = action(search, async ({ query, kind, propertyId, offset }, caller, source) => {
  const stock = await source.stock()
  const only = propertyId === undefined ? undefined : propertyFor(stock, caller, propertyId).id
  const words = searchWords(query)
  const number = compact(query).length >= COMPACT_MIN && /\d/.test(query) ? compact(query) : null
  const hits = (await candidates(stock, caller, source, only, kind)).flatMap((raw) => {
    const hit = restrict(HitSchema, raw, caller.granted) as Hit
    const tier = tierOf(hit, words, number)
    return tier === null ? [] : [{ hit, tier }]
  })
  const order = HitKindSchema.options
  hits.sort((a, b) => a.tier - b.tier || order.indexOf(a.hit.kind) - order.indexOf(b.hit.kind) || byText(b.hit.date ?? '', a.hit.date ?? '')
    || compareName(titleOf(a.hit), titleOf(b.hit)) || byText(a.hit.id ?? '', b.hit.id ?? ''))
  const skip = Number(offset ?? 0)
  return { totalHits: hits.length, nextOffset: skip + HITS_PER_ANSWER < hits.length ? skip + HITS_PER_ANSWER : null, hits: hits.slice(skip, skip + HITS_PER_ANSWER).map((h) => h.hit) }
})

// ---------- Posteingang ----------
const inbox = action(listInbox, async ({ propertyId, offset }, caller, source) => {
  const stock = await source.stock()
  const only = propertyId === undefined ? undefined : propertyFor(stock, caller, propertyId).id
  const { nameOf } = propertiesFor(stock, caller)
  const list = visibleInbox(await source.find.inbox(), caller, only)
  const skip = Number(offset ?? 0)
  return {
    totalReceipts: list.length, nextOffset: skip + RECEIPTS_PER_ANSWER < list.length ? skip + RECEIPTS_PER_ANSWER : null, withoutPropertyHidden: caller.properties !== 'all',
    receipts: list.slice(skip, skip + RECEIPTS_PER_ANSWER).map((f) => ({
      sha256: f.sha256 || null, propertyId: f.propertyId, propertyName: nameOf(f.propertyId), year: f.year, receivedAt: f.receivedAt, status: f.status,
      invoiceDate: dayOf(f.invoiceDate), readTotalCents: f.readTotalCents, fileName: f.fileName, issuer: f.issuer,
    })),
  }
})

export const FIND_ACTIONS: readonly Action[] = [found, inbox]
