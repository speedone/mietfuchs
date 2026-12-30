// Der Baum der Unterlagen (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, 5.1, 5.1a,
// 5.2, 14.6, 15): aus den Stammdaten, den eigenen Ordnern und dem Platz jedes Dokuments und jedes Belegs abgeleitet, nie
// gespeichert. Rein, für Oberfläche (PR 2) und Export (ZIP je Ordner).
//
// - Je Objekt ein Zweig: „Haus allgemein“ (bei einer vermieteten Eigentumswohnung „Gemeinschaftseigentum“), darunter
//   Geräte & Prüfungen, Schäden und Arbeiten des Hauses, dann die Wohnungen. Eine Eigentumswohnung (Art `etw` mit genau
//   einer Wohnung) ist eine Ebene: Was die Wohnung zeigte, steht unmittelbar am Objekt.
// - Unter der Wohnung die Mietverhältnisse, das laufende zuerst, frühere nach Beginn absteigend; ab drei früheren
//   gesammelt unter „Frühere Mieter (n)“. Mietverhältnisse und Wohnungen bleiben immer sichtbar.
// - Mietfuchs-Ordner unterhalb der Wohnung (Geräte, Schäden, Arbeiten, je Gerät) erscheinen erst mit Inhalt; am Haus
//   erscheinen Geräte und Schäden immer, Arbeiten nur mit Inhalt (14.6). Jeder Schaden und jede Arbeit steht im Ordner,
//   auch ohne Datei (#892), und zählt als Inhalt der Gruppe und des Geräts darüber.
// - Eine Arbeit steht beim Schaden, sonst beim Gerät, sonst unter „Arbeiten“ ihres Platzes.
// - Ein Schaden mit Mietverhältnis steht zusätzlich im Ordner des Mieters unter „Schäden“ (#892), als Verweis: eine Kopie
//   seines Zweigs (Einträge, Arbeiten, eigene Ordner) mit Kennungen `ref:<Mietverhältnis>:<Kennung>` und `refOf` auf das
//   Original. Ein Verweis ist kein Platz (`slots`), Abgelegtes geht über den Anker an den Schaden; Suche, Sichten und
//   ZIP zählen seine Einträge nur, wo das Original nicht im selben Zweig steht.
// - Forderungen gegen den Mieter (#1083: Kleinreparatur, Schaden, Schlüssel, Sonstiges, Mietrückstand aus einem anderen
//   Programm) stehen im Ordner des Mieters unter „Forderungen“, jede mit ihrem Stand, auch ohne Dokument. Die Gruppe ist
//   kein Platz und hat keine Datei (kein Eintrag, nicht im ZIP); ohne Forderung fehlt sie.
// - Ein Beleg steht, wo seine Position hingehört (5.2): mit Arbeit bei der Arbeit, sonst bei der einen Wohnung, die die
//   Position allein betrifft, sonst unter Haus allgemein. Ein Beleg in einem eigenen Ordner steht dort. Ohne Position
//   (Eingang) und Zählerfotos stehen nicht im Baum.
// - Ein Beleg an einem Darlehen (#1148) steht unter „Darlehen“ am ersten beteiligten Objekt, auch wenn er zugleich an einer
//   Kostenposition hängt; an jedem weiteren Objekt steht ein Verweis auf den Ordner des Darlehens. Ein Jahresauszug zählt
//   zum 31.12. seines Jahres, damit ihn die Sicht „nach Jahr“ dort zeigt. Abgelegt wird am Darlehen, nicht hier.
// - Archivierte Objekte unter „Archivierte Objekte“ (immer vorhanden, auch leer), eigene Ordner ganz oben darüber.
import { dayOfStamp } from './today.ts'
import type { CostItem, Damage, DocumentFolder, DocumentKind, Equipment, Property, StoredDocument, Tenancy, TenantClaimView, Unit, UploadInfo, WorkEntry } from './types.ts'
import { compareName } from './compareName.ts'
import { WORK_KIND_LABELS } from './works.ts'
import { isNotAllocable } from './categories.ts'
import { participantsOf } from './allocation.ts'

export type FolderAnchor = Pick<DocumentFolder, 'propertyId' | 'unitId' | 'tenancyId' | 'equipmentId' | 'damageId' | 'workId'>

export type ArchiveNodeKind = 'property' | 'common' | 'unit' | 'tenancy' | 'formerTenants' | 'devices' | 'device' | 'damages' | 'damage' | 'works' | 'work' | 'folder' | 'archivedProperties' | 'claims' | 'loans' | 'loan'

export type ArchiveNode = {
  id: string
  kind: ArchiveNodeKind
  label: string
  children: ArchiveNode[]
  entries: ArchiveEntry[]
  // Wohin etwas gehört, das hier abgelegt wird (bei Gruppen der Platz darüber).
  anchor: FolderAnchor
  custom: boolean
  archived: boolean
  // Verweis (#892): Kennung des Knotens, den dieser zeigt (Schaden im Ordner des Mieters und alles darunter), sonst null.
  refOf: string | null
  // Mieternummer (#902), nur am Knoten eines Mietverhältnisses mit Nummer: Die Suche findet darüber Mietverhältnis und
  // Unterlagen, die Bezeichnung des Ordners (und damit Pfade im ZIP) bleibt, wie sie war.
  tenantNumber?: string
  // Meldung (#893): nur am Knoten einer Meldung und an seinem Verweis; die Oberfläche sagt dann „Meldung“.
  request?: true
  // Forderungen gegen den Mieter (#1083), nur an der Gruppe „Forderungen“ im Ordner des Mieters: die jüngste zuerst.
  claims?: TenantClaimView[]
}

export type ArchiveEntry = {
  source: 'document' | 'upload'
  // Kennung des Dokuments bzw. Dateiname des Belegs
  id: string
  serial: number | null
  date: string
  kind: DocumentKind | 'rechnung'
  title: string
  amountCents: number | null
  costItemId: string | null
  generated: boolean
  locked: boolean
  retainUntil: string | null
  permanent: boolean
  // Für Export und Inhaltsverzeichnis: Dateiname im Datenordner (Endung), Originalname, Kostenart.
  file: string | null
  originalName: string | null
  category: string | null
  allocable: boolean | null
}

export type ArchiveInput = {
  properties: Property[]
  units: Unit[]
  tenancies: Pick<Tenancy, 'id' | 'unitId' | 'tenantName' | 'start' | 'end' | 'tenantNumber'>[]
  equipment: Pick<Equipment, 'id' | 'propertyId' | 'unitId' | 'label'>[]
  // `kind` (#893): Meldungen stehen unter „Meldungen“; fehlt es, ist es ein Schaden.
  damages: (Pick<Damage, 'id' | 'propertyId' | 'unitId' | 'equipmentId' | 'tenancyId' | 'title' | 'noticedOn'> & Partial<Pick<Damage, 'kind'>>)[]
  works: Pick<WorkEntry, 'id' | 'propertyId' | 'unitId' | 'equipmentId' | 'damageId' | 'kind' | 'doneOn' | 'costItemIds'>[]
  folders: DocumentFolder[]
  documents: StoredDocument[]
  uploads: UploadInfo[]
  costItems: Pick<CostItem, 'id' | 'key' | 'propertyId' | 'category' | 'description' | 'vendor' | 'amountCents' | 'invoiceFile' | 'directUnitId' | 'participantUnitIds' | 'tenancyAmounts' | 'customShares' | 'paidOn'>[]
  // Belege mit gebuchten Zeilen (Belegbuchung): Dateiname → Kennungen der Positionen.
  uploadLinks: Record<string, string[]>
  // Forderungen gegen den Mieter (#1083) mit ihrem Stand, gerechnet in server/src/tenantClaims.ts; fehlt es, keine.
  claims?: TenantClaimView[]
  // Darlehen mit Belegen (#1148): die beteiligten Objekte in ihrer Reihenfolge und je Beleg das Jahr des Auszugs.
  loans?: ArchiveLoan[]
}
export type ArchiveLoan = { id: string, label: string, propertyIds: string[], files: { file: string, year: number | null }[] }

export type ArchiveOptions = { today: string }

const NONE: FolderAnchor = { propertyId: null, unitId: null, tenancyId: null, equipmentId: null, damageId: null, workId: null }
const at = (propertyId: string | null, extra: Partial<FolderAnchor> = {}): FolderAnchor => ({ ...NONE, propertyId, ...extra })

function node(id: string, kind: ArchiveNodeKind, label: string, anchor: FolderAnchor, archived: boolean, custom = false): ArchiveNode {
  return { id, kind, label, children: [], entries: [], anchor, custom, archived, refOf: null }
}

const hasContent = (n: ArchiveNode): boolean => n.entries.length > 0 || n.children.some(hasContent)
// Ein Schaden oder eine Arbeit darunter (#892): hält Gruppe und Gerät sichtbar, auch ohne Datei.
const holdsRecord = (n: ArchiveNode): boolean => n.children.some((c) => c.kind === 'damage' || c.kind === 'work' || holdsRecord(c))
const year = (iso: string | null): string => (iso ? iso.slice(0, 4) : '')

// Der Name aus der Bezeichnung eines Mietverhältnisses, ohne den Zeitraum, den `tenancyLabel` anhängt (#902, Suche).
export const tenancyLabelName = (label: string): string => label.replace(/ \((seit \d{4}|\d{4}-\d{4})\)$/, '')

export function tenancyLabel(t: Pick<Tenancy, 'tenantName' | 'start' | 'end'>, today: string): string {
  const name = t.tenantName.trim() || 'Ohne Namen'
  if (t.end === null || t.end >= today) return `${name} (seit ${year(t.start)})`
  return `${name} (${year(t.start)}-${year(t.end)})`
}

// Wo ein Beleg ohne eigenen Ordner steht (5.2).
// #651: einmal je Baum gebaut statt je Beleg (13.000 Belege mal 2.300 Mietverhältnisse: 2 s auf der Seite Unterlagen).
// Wie vorher: bei doppelter Kennung eines Mietverhältnisses gilt das letzte (`new Map`), bei einer Position in mehreren
// Arbeiten die erste (`find`).
type AnchorLookup = { tenancyUnit: ReadonlyMap<string, string>; workOf: ReadonlyMap<string, ArchiveInput['works'][number]> }
function anchorLookupOf(input: ArchiveInput): AnchorLookup {
  const workOf = new Map<string, ArchiveInput['works'][number]>()
  for (const w of input.works) for (const id of w.costItemIds) if (!workOf.has(id)) workOf.set(id, w)
  return { tenancyUnit: new Map(input.tenancies.map((t) => [t.id, t.unitId])), workOf }
}
function uploadAnchor(items: ArchiveInput['costItems'], lookup: AnchorLookup): FolderAnchor | null {
  if (items.length === 0) return null
  const { tenancyUnit } = lookup
  const places = items.map((c): FolderAnchor => {
    const work = lookup.workOf.get(c.id)
    if (work) {
      if (work.damageId !== null) return at(work.propertyId, { damageId: work.damageId })
      if (work.equipmentId !== null) return at(work.propertyId, { equipmentId: work.equipmentId })
      return at(work.propertyId, { workId: work.id })
    }
    const units = new Set<string>()
    if (c.directUnitId) units.add(c.directUnitId)
    else if ((participantsOf(c) ?? []).length > 0) participantsOf(c)?.forEach((u) => units.add(u))
    else if (c.tenancyAmounts) for (const [t, cents] of Object.entries(c.tenancyAmounts)) { if (cents !== 0) units.add(tenancyUnit.get(t) ?? `?${t}`) }
    else if (c.customShares) for (const [u, share] of Object.entries(c.customShares)) { if (share > 0) units.add(u) }
    const [only] = units
    return units.size === 1 && only !== undefined && !only.startsWith('?') ? at(c.propertyId, { unitId: only }) : at(c.propertyId)
  })
  const first = places[0] as FolderAnchor
  const key = (a: FolderAnchor) => JSON.stringify(a)
  if (places.every((p) => key(p) === key(first))) return first
  // Mehrere Orte: Haus allgemein des ersten Objekts (nach Kennung, damit es feststeht).
  const props = [...new Set(places.map((p) => p.propertyId as string))].sort()
  return at(props[0] ?? null)
}

const isLocked = (d: Pick<StoredDocument, 'lockedUntil'>, today: string): boolean => d.lockedUntil !== null && d.lockedUntil >= today

export function documentEntry(d: StoredDocument, today: string): ArchiveEntry {
  return {
    source: 'document', id: d.id, serial: d.serial, date: d.date, kind: d.kind, title: d.title, amountCents: null, costItemId: null,
    generated: d.generatedRef !== null, locked: isLocked(d, today), retainUntil: d.retainUntil, permanent: d.permanent,
    file: d.file, originalName: d.originalName, category: null, allocable: null,
  }
}

// Der Titel eines Belegs am Darlehen, auch für das Steuer-ZIP.
export const loanFileTitle = (label: string, year: number | null, originalName: string): string => (year === null ? originalName : `Jahresauszug ${year} ${label}`)
function loanFileEntry(u: UploadInfo, items: ArchiveInput['costItems'], label: string, year: number | null): ArchiveEntry {
  const entry = uploadEntry(u, items)
  return {
    ...entry, kind: items.length > 0 ? 'rechnung' : 'sonstiges',
    title: loanFileTitle(label, year, u.originalName), date: year === null ? entry.date : `${year}-12-31`,
  }
}

function uploadEntry(u: UploadInfo, items: ArchiveInput['costItems']): ArchiveEntry {
  const first = items[0]
  const paid = items.map((c) => c.paidOn).filter((p): p is string => typeof p === 'string').sort()[0]
  return {
    source: 'upload', id: u.file, serial: u.serial, date: u.invoiceDate ?? paid ?? dayOfStamp(u.uploadedAt), kind: 'rechnung',
    title: first ? (first.vendor?.trim() ? `${first.vendor.trim()} ${first.description}`.trim() : first.description) : u.originalName,
    amountCents: items.length > 0 ? items.reduce((s, c) => s + c.amountCents, 0) : null, costItemId: first?.id ?? null,
    generated: false, locked: false, retainUntil: null, permanent: false,
    file: u.file, originalName: u.originalName, category: first?.category ?? null,
    allocable: first ? !isNotAllocable(first.category) : null,
  }
}

// Schäden: der jüngste zuerst, am selben Tag nach Kennung, überall gleich (Wohnung, Gerät, Verweis beim Mieter).
const byNoticed = (a: Pick<Damage, 'id' | 'noticedOn'>, b: Pick<Damage, 'id' | 'noticedOn'>): number =>
  (a.noticedOn < b.noticedOn ? 1 : a.noticedOn > b.noticedOn ? -1 : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

const byDate = (a: ArchiveEntry, b: ArchiveEntry): number =>
  (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) || (a.serial ?? 0) - (b.serial ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

export function buildArchiveTree(input: ArchiveInput, options: ArchiveOptions): ArchiveNode[] {
  const { today } = options
  // Plätze: Schlüssel des Ankers → Knoten, an dem Abgelegtes und eigene Ordner hängen.
  const slots = new Map<string, ArchiveNode>()
  const slotKey = (a: FolderAnchor): string => JSON.stringify([a.propertyId, a.unitId, a.tenancyId, a.equipmentId, a.damageId, a.workId])
  const register = (n: ArchiveNode): ArchiveNode => { slots.set(slotKey(n.anchor), n); return n }

  const archivedRoot = node('archived', 'archivedProperties', 'Archivierte Objekte', NONE, true)
  const roots: ArchiveNode[] = []
  // Mietfuchs-Ordner, die erst mit Inhalt erscheinen; am Ende ausgedünnt.
  const hideEmpty = new Set<ArchiveNode>()
  // Gruppe „Schäden“ je Mietverhältnis (#892)
  const tenancyDamages = new Map<string, ArchiveNode>()
  // Gruppe „Meldungen“ je Mietverhältnis (#893), nur mit Inhalt
  const tenancyRequests = new Map<string, ArchiveNode>()
  // Gruppe „Forderungen“ je Mietverhältnis (#1083), nur mit Forderung
  const tenancyClaims = new Map<string, ArchiveNode>()
  const isReq = (d: { kind?: Damage['kind'] }): boolean => d.kind === 'request'

  const properties = [...input.properties].sort((a, b) => compareName(a.name, b.name) || (a.id < b.id ? -1 : 1))
  for (const p of properties) {
    const archived = p.archivedOn !== null && p.archivedOn !== undefined
    const pNode = register(node(`property:${p.id}`, 'property', p.name, at(p.id), archived))
    // Ohne eigenen Knoten „Objekt“ für Abgelegtes: Was am Objekt liegt, liegt unter Haus allgemein.
    slots.delete(slotKey(pNode.anchor))
    const topUnits = input.units.filter((u) => u.propertyId === p.id && !u.parentUnitId).sort((a, b) => compareName(a.name, b.name))
    const etw = p.kind === 'etw' && topUnits.length === 1
    const common = register(node(`common:${p.id}`, 'common', etw ? 'Gemeinschaftseigentum' : 'Haus allgemein', at(p.id), archived))
    pNode.children.push(common)

    // Geräte, Schäden, Arbeiten eines Platzes (Haus: unitId null).
    const addEquipmentEtc = (parent: ArchiveNode, unitId: string | null, scope: string): void => {
      const devices = node(`devices:${scope}`, 'devices', 'Geräte & Prüfungen', parent.anchor, archived)
      const damages = node(`damages:${scope}`, 'damages', 'Schäden', parent.anchor, archived)
      const works = node(`works:${scope}`, 'works', 'Arbeiten', parent.anchor, archived)
      // Meldungen (#893): eigene Gruppe, erscheint nur mit Inhalt, auch am Haus (Baum ohne Meldungen wie bisher).
      const requests = node(`requests:${scope}`, 'damages', 'Meldungen', parent.anchor, archived)
      for (const e of input.equipment.filter((x) => x.propertyId === p.id && x.unitId === unitId).sort((a, b) => compareName(a.label, b.label))) {
        const n = register(node(`device:${e.id}`, 'device', e.label, at(p.id, { equipmentId: e.id }), archived))
        hideEmpty.add(n)
        devices.children.push(n)
      }
      for (const d of input.damages.filter((x) => x.propertyId === p.id && x.unitId === unitId && x.equipmentId === null).sort(byNoticed)) {
        const n = register(node(`damage:${d.id}`, 'damage', d.title, at(p.id, { damageId: d.id }), archived))
        if (isReq(d)) n.request = true
        ;(isReq(d) ? requests : damages).children.push(n)
      }
      // Schäden an einem Gerät stehen beim Gerät.
      for (const d of input.damages.filter((x) => x.propertyId === p.id && x.unitId === unitId && x.equipmentId !== null).sort(byNoticed)) {
        const dev = devices.children.find((c) => c.id === `device:${d.equipmentId}`)
        // Am Gerät stehen Schäden und Meldungen nebeneinander; die Meldung trägt „Meldung:“ davor (Durchsicht S2).
        const n = register(node(`damage:${d.id}`, 'damage', isReq(d) ? `Meldung: ${d.title}` : d.title, at(p.id, { damageId: d.id }), archived))
        if (isReq(d)) n.request = true
        ;(dev ?? (isReq(d) ? requests : damages)).children.push(n)
      }
      for (const w of input.works.filter((x) => x.propertyId === p.id && x.unitId === unitId).sort((a, b) => (a.doneOn < b.doneOn ? 1 : -1))) {
        const n = register(node(`work:${w.id}`, 'work', `${WORK_KIND_LABELS[w.kind]} ${w.doneOn.split('-').reverse().join('.')}`, at(p.id, { workId: w.id }), archived))
        const host = (w.damageId !== null ? slots.get(slotKey(at(p.id, { damageId: w.damageId }))) : undefined)
          ?? (w.equipmentId !== null ? slots.get(slotKey(at(p.id, { equipmentId: w.equipmentId }))) : undefined)
          ?? works
        host.children.push(n)
      }
      if (unitId !== null) { hideEmpty.add(devices); hideEmpty.add(damages) }
      hideEmpty.add(works)
      hideEmpty.add(requests)
      parent.children.push(devices, damages, requests, works)
    }
    addEquipmentEtc(common, null, p.id)

    const addUnit = (u: Unit, parent: ArchiveNode, asProperty: boolean): void => {
      const uNode = asProperty ? parent : node(`unit:${u.id}`, 'unit', u.name, at(p.id, { unitId: u.id }), archived)
      if (asProperty) uNode.anchor = at(p.id, { unitId: u.id })
      register(uNode)
      const tenancies = input.tenancies.filter((t) => t.unitId === u.id)
      // Laufende vor künftigen (Durchsicht Steuer T5), je Gruppe der jüngste Beginn zuerst.
      const started = (t: (typeof tenancies)[number]): number => (t.start <= today ? 0 : 1)
      const current = tenancies.filter((t) => t.end === null || t.end >= today).sort((a, b) => started(a) - started(b) || (a.start < b.start ? 1 : -1))
      const former = tenancies.filter((t) => t.end !== null && t.end < today).sort((a, b) => (a.start < b.start ? 1 : -1))
      const tNode = (t: (typeof tenancies)[number]) => {
        const n = register(node(`tenancy:${t.id}`, 'tenancy', tenancyLabel(t, today), at(p.id, { tenancyId: t.id }), archived))
        if (t.tenantNumber) n.tenantNumber = t.tenantNumber
        // Schäden des Mieters (#892), gefüllt, wenn alle Einträge stehen; vor den eigenen Ordnern des Mietverhältnisses.
        const group = node(`damages:tenancy:${t.id}`, 'damages', 'Schäden', n.anchor, archived)
        hideEmpty.add(group)
        tenancyDamages.set(t.id, group)
        const requests = node(`requests:tenancy:${t.id}`, 'damages', 'Meldungen', n.anchor, archived)
        hideEmpty.add(requests)
        tenancyRequests.set(t.id, requests)
        const claims = node(`claims:tenancy:${t.id}`, 'claims', 'Forderungen', n.anchor, archived)
        hideEmpty.add(claims)
        tenancyClaims.set(t.id, claims)
        n.children.push(group, requests, claims)
        return n
      }
      uNode.children.push(...current.map(tNode))
      if (former.length >= 3) {
        const group = node(`former:${u.id}`, 'formerTenants', `Frühere Mieter (${former.length})`, uNode.anchor, archived)
        group.children.push(...former.map(tNode))
        uNode.children.push(group)
      } else {
        uNode.children.push(...former.map(tNode))
      }
      addEquipmentEtc(uNode, u.id, u.id)
      for (const room of input.units.filter((r) => r.parentUnitId === u.id).sort((a, b) => compareName(a.name, b.name))) addUnit(room, uNode, false)
      if (!asProperty) parent.children.push(uNode)
    }
    if (etw) {
      // Eine Ebene: Die Wohnung ist das Objekt; ihr Platz ist der Knoten des Objekts.
      const only = topUnits[0] as Unit
      addUnit(only, pNode, true)
    } else {
      for (const u of topUnits) addUnit(u, pNode, false)
    }
    ;(archived ? archivedRoot.children : roots).push(pNode)
  }

  // Eigene Ordner: nach Platz und Eltern.
  const folderNodes = new Map<string, ArchiveNode>()
  const propertyArchived = new Map(input.properties.map((p) => [p.id, p.archivedOn !== null && p.archivedOn !== undefined]))
  for (const f of input.folders) {
    folderNodes.set(f.id, node(`folder:${f.id}`, 'folder', f.name, { propertyId: f.propertyId, unitId: f.unitId, tenancyId: f.tenancyId, equipmentId: f.equipmentId, damageId: f.damageId, workId: f.workId }, f.propertyId !== null && propertyArchived.get(f.propertyId) === true, true))
  }
  const topFolders: ArchiveNode[] = []
  const sortedFolders = [...input.folders].sort((a, b) => compareName(a.name, b.name) || (a.id < b.id ? -1 : 1))
  // Eigene Ordner hängen unter den Mietfuchs-Ordnern ihres Platzes, nach ihnen.
  const pendingCustom = new Map<ArchiveNode, ArchiveNode[]>()
  for (const f of sortedFolders) {
    const n = folderNodes.get(f.id) as ArchiveNode
    const parent = f.parentFolderId !== null ? folderNodes.get(f.parentFolderId) : undefined
    if (parent) { parent.children.push(n); continue }
    const slot = f.propertyId === null ? undefined : slots.get(slotKey(n.anchor))
    if (slot) pendingCustom.set(slot, [...(pendingCustom.get(slot) ?? []), n])
    else topFolders.push(n)
  }
  for (const [slot, list] of pendingCustom) slot.children.push(...list)

  // Dokumente
  for (const d of input.documents) {
    const entry = documentEntry(d, today)
    const folder = d.folderId !== null ? folderNodes.get(d.folderId) : undefined
    const anchor: FolderAnchor = d.damageId !== null ? at(d.propertyId, { damageId: d.damageId })
      : d.equipmentId !== null ? at(d.propertyId, { equipmentId: d.equipmentId })
        : d.workId !== null ? at(d.propertyId, { workId: d.workId })
          : d.tenancyId !== null ? at(d.propertyId, { tenancyId: d.tenancyId })
            : d.unitId !== null ? at(d.propertyId, { unitId: d.unitId })
              : at(d.propertyId)
    const target = folder ?? slots.get(slotKey(anchor)) ?? (d.propertyId !== null ? slots.get(slotKey(at(d.propertyId))) : undefined)
    target?.entries.push(entry)
  }

  // Belege mit Position
  const itemsByFile = new Map<string, ArchiveInput['costItems']>()
  const itemById = new Map(input.costItems.map((c) => [c.id, c]))
  for (const c of input.costItems) if (c.invoiceFile) itemsByFile.set(c.invoiceFile, [...(itemsByFile.get(c.invoiceFile) ?? []), c])
  for (const [file, ids] of Object.entries(input.uploadLinks)) {
    const list = itemsByFile.get(file) ?? []
    for (const id of ids) { const c = itemById.get(id); if (c && !list.includes(c)) list.push(c) }
    itemsByFile.set(file, list)
  }
  const lookup = anchorLookupOf(input)
  const loansByFile = new Map<string, { loan: ArchiveLoan, year: number | null }[]>()
  for (const loan of input.loans ?? []) for (const f of loan.files) loansByFile.set(f.file, [...(loansByFile.get(f.file) ?? []), { loan, year: f.year }])
  const loanNodes = new Map<string, ArchiveNode>()
  for (const u of input.uploads) {
    if (u.kind !== 'receipt') continue
    const items = itemsByFile.get(u.file) ?? []
    const atLoans = loansByFile.get(u.file)
    if (atLoans && (u.folderId === null || !folderNodes.has(u.folderId))) {
      for (const { loan, year: statement } of atLoans) {
        const n = loanNodes.get(loan.id) ?? node(`loan:${loan.id}`, 'loan', loan.label, at(loan.propertyIds[0] ?? null), false)
        loanNodes.set(loan.id, n)
        n.entries.push(loanFileEntry(u, items, loan.label, statement))
      }
      continue
    }
    const anchor = uploadAnchor(items, lookup)
    if (anchor === null) continue
    const folder = u.folderId !== null ? folderNodes.get(u.folderId) : undefined
    const target = folder ?? slots.get(slotKey(anchor)) ?? slots.get(slotKey(at(anchor.propertyId)))
    target?.entries.push(uploadEntry(u, items))
  }

  // Darlehen (#1148): der Ordner am ersten beteiligten Objekt, das es gibt, an jedem weiteren ein Verweis darauf.
  const propertyNodes = new Map([...roots, ...archivedRoot.children].map((n) => [n.id, n]))
  for (const loan of [...(input.loans ?? [])].sort((a, b) => compareName(a.label, b.label) || (a.id < b.id ? -1 : 1))) {
    const original = loanNodes.get(loan.id)
    if (!original) continue
    const hosts = loan.propertyIds.flatMap((id) => { const h = propertyNodes.get(`property:${id}`); return h ? [{ id, host: h }] : [] })
    hosts.forEach(({ id, host }, i) => {
      let group = host.children.find((c) => c.kind === 'loans')
      if (!group) { group = node(`loans:${id}`, 'loans', 'Darlehen', at(id), host.archived); host.children.push(group) }
      if (i === 0) { original.anchor = at(id); original.archived = host.archived; group.children.push(original) }
      else group.children.push({ ...original, id: `ref:${id}:${original.id}`, refOf: original.id, anchor: at(id), archived: host.archived, entries: [...original.entries] })
    })
  }

  // Verweise auf Schäden im Ordner des Mieters (#892): der Zweig des Schadens, wie er jetzt steht, mit eigenen Kennungen.
  const mirror = (n: ArchiveNode, prefix: string): ArchiveNode =>
    ({ ...n, id: `${prefix}${n.id}`, refOf: n.id, entries: [...n.entries], children: n.children.map((c) => mirror(c, prefix)) })
  for (const d of [...input.damages].sort(byNoticed)) {
    const group = d.tenancyId !== null ? (isReq(d) ? tenancyRequests : tenancyDamages).get(d.tenancyId) : undefined
    const original = slots.get(slotKey(at(d.propertyId, { damageId: d.id })))
    if (group && original) group.children.push(mirror(original, `ref:${d.tenancyId}:`))
  }

  // Forderungen im Ordner des Mieters (#1083): die jüngste zuerst, am selben Tag nach Bestimmung.
  for (const c of input.claims ?? []) {
    const group = tenancyClaims.get(c.tenancyId)
    if (group) (group.claims ??= []).push(c)
  }
  for (const group of tenancyClaims.values()) {
    group.claims?.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) || (a.designation < b.designation ? -1 : a.designation > b.designation ? 1 : 0))
  }

  // Leere Mietfuchs-Ordner ausblenden, Einträge sortieren.
  const finish = (n: ArchiveNode): void => {
    n.children.forEach(finish)
    n.children = n.children.filter((c) => !hideEmpty.has(c) || hasContent(c) || holdsRecord(c) || (c.claims?.length ?? 0) > 0)
    n.entries.sort(byDate)
  }
  const all = [...roots, ...topFolders, archivedRoot]
  all.forEach(finish)
  return all
}

// Alle Einträge eines Knotens samt Unterordnern, mit dem Pfad der Ordner ab dem Knoten.
export function entriesBelow(n: ArchiveNode, path: string[] = []): { entry: ArchiveEntry, path: string[] }[] {
  return [...n.entries.map((entry) => ({ entry, path })), ...n.children.flatMap((c) => entriesBelow(c, [...path, c.label]))]
}

export function findNode(nodes: ArchiveNode[], id: string): ArchiveNode | null {
  for (const n of nodes) {
    if (n.id === id) return n
    const hit = findNode(n.children, id)
    if (hit) return hit
  }
  return null
}
