// Dienstleister aus einer Tabelle einlesen (#1277): planen gegen das Verzeichnis. Tabelle, Verzeichnis und Antworten hinein,
// je Zeile ein Befund und der Stapel für `writeContractorBatch` heraus; geschrieben wird hier nichts. Die Route plant beim
// Ausführen in der Schreibschlange neu und vergleicht die Prüfmarke, wie bei den Zählerständen (readingImport.ts).
//
// Grundsätze:
// - **Spalten schlägt Mietfuchs vor, der Vermieter entscheidet.** Eine eigene Liste heißt, wie sie heißt; oft fehlt die
//   Kopfzeile ganz, dann rät der Vorschlag am Inhalt.
// - **Vorhandenes bleibt.** Steht der Name im Verzeichnis, wird nur Leeres ergänzt und nur nach Antwort; Abweichendes nennt die
//   Zeile. Ein möglicher Doppeleintrag (`contractorSimilarKey`) ist eine Rückfrage, auch zwischen zwei Zeilen der Datei.
// - **Alles bleibt Text.** Telefon und PLZ behalten ihre führende Null; hat das Tabellenprogramm sie schon verloren, sagt es ein
//   Hinweis, ergänzt wird nichts. Beginnt ein Wert mit „=“, bleibt er Text: Die Ausfuhr entschärft ihn (`textField`).
import crypto from 'node:crypto'
import { addressKey } from '../../../shared/contractorAddress.ts'
import {
  CONTRACTOR_IMPORT_COLUMNS, type ContractorImportAnswer, type ContractorImportColumn, type ContractorImportDecisions, type ContractorImportPlan, type ContractorImportRow,
} from '../../../shared/contractorImport.ts'
import { CONTRACTOR_FIELDS, contractorBatchTitle, contractorKey, contractorNameText, contractorSimilarKey, type ContractorField, type ContractorInput } from '../../../shared/contractors.ts'
import type { Contractor } from '../../../shared/types.ts'
import { DamageError } from '../db/damages.ts'
import { contractorFieldsOf } from '../db/contractors.ts'
import type { CsvTable } from './csv.ts'
import { plain } from './tableText.ts'

export const CONTRACTOR_TEMPLATE: readonly (readonly string[])[] = [
  ['Name', 'Gewerk', 'Ansprechpartner', 'Telefon', 'Notdienst', 'E-Mail', 'Straße', 'PLZ', 'Ort', 'Kundennummer', 'Notiz'],
  ['Sanitär Muster GmbH', 'Sanitär', 'Frau Rohr', '0351 123456', '0171 1234567', 'info@example.com', 'Werkstraße 7', '01067', 'Dresden', 'K-4711', ''],
]
export const contractorImportTitle = (created: number, filled: number): string => `${contractorBatchTitle(created, filled)} (aus einer Tabelle)`

// ---------- Spalten ----------

const COLUMN_NAMES: Record<ContractorImportColumn, readonly string[]> = {
  name: ['firma', 'firmenname', 'unternehmen', 'dienstleister', 'handwerker', 'lieferant', 'kreditor', 'betrieb', 'company', 'nameoderfirma', 'firmaname', 'namefirma', 'organisation'],
  firstName: ['vorname', 'firstname', 'givenname'],
  lastName: ['nachname', 'familienname', 'lastname', 'surname'],
  trade: ['gewerk', 'branche', 'kategorie', 'taetigkeit', 'leistung', 'fachgebiet'],
  contactPerson: ['ansprechpartner', 'ansprechpartnerin', 'ansprechperson', 'kontaktperson', 'kontakt'],
  phone: ['telefon', 'telefonnummer', 'telefonnr', 'tel', 'telnr', 'festnetz', 'rufnummer', 'telefongeschaeftlich', 'telefonfirma', 'telefon1', 'phone', 'businessphone'],
  mobile: ['mobil', 'handy', 'mobiltelefon', 'mobilnummer', 'handynummer', 'mobilnr', 'handynr', 'mobile', 'mobilephone'],
  emergencyPhone: ['notdienst', 'notdienstnummer', 'notdiensttelefon', 'notruf', 'notfallnummer', 'telefonnotdienst'],
  email: ['email', 'emailadresse', 'mail', 'mailadresse', 'email1'],
  address: ['anschrift', 'adresse', 'address', 'firmenanschrift'],
  street: ['strasse', 'str', 'strassehausnummer', 'strasseundhausnummer', 'strassehausnr', 'strassenr', 'strasseundnr', 'strassegeschaeftlich', 'street', 'businessstreet'],
  houseNumber: ['hausnummer', 'hausnr'],
  postcode: ['plz', 'postleitzahl', 'postleitzahlgeschaeftlich', 'businesspostalcode'],
  city: ['ort', 'stadt', 'plzort', 'plzundort', 'postleitzahlort', 'ortgeschaeftlich', 'city', 'businesscity'],
  customerNumber: ['kundennummer', 'kundennr', 'kdnr', 'kdnummer', 'ihrekundennummer', 'unserekundennummer', 'meinekundennummer'],
  note: ['notiz', 'notizen', 'bemerkung', 'bemerkungen', 'anmerkung', 'anmerkungen', 'kommentar', 'hinweis'],
}
const GENERIC_NAME = ['name', 'bezeichnung', 'namedesdienstleisters']
const headerKey = (cell: string): string => plain(cell.replace(/\s*[([][^)\]]*[)\]]\s*$/, ''))
const byHeader = new Map<string, ContractorImportColumn>((Object.keys(COLUMN_NAMES) as ContractorImportColumn[]).flatMap((id) => COLUMN_NAMES[id].map((n) => [n, id] as const)))
const isKnownName = (cell: string): boolean => byHeader.has(headerKey(cell)) || GENERIC_NAME.includes(headerKey(cell))

// Steht „Firma“ und „Name“ da, ist „Name“ die Person dort. Eine zweite Spalte für dieselbe Angabe bleibt ohne Vorschlag.
function suggestByHeader(header: readonly string[]): (ContractorImportColumn | null)[] {
  const used = new Set<ContractorImportColumn>()
  const take = (id: ContractorImportColumn | undefined): ContractorImportColumn | null => {
    if (id === undefined || (used.has(id) && id !== 'note')) return null
    used.add(id)
    return id
  }
  const first = header.map((cell) => take(byHeader.get(headerKey(cell))))
  return first.map((id, i) => {
    if (id !== null || !GENERIC_NAME.includes(headerKey(header[i] ?? ''))) return id
    return take(!used.has('name') ? used.has('firstName') && !used.has('lastName') ? 'lastName' : 'name' : used.has('lastName') || used.has('contactPerson') ? undefined : 'contactPerson')
  })
}

const PHONE = /^(?:\+|00|0|\()[\d\s()/.-]{5,}$/
// Ohne Spaltennamen am Inhalt der ersten Zeilen, nur wo die Mehrheit der gefüllten Zellen eindeutig ist
function suggestByContent(columns: readonly string[][]): (ContractorImportColumn | null)[] {
  const used = new Set<ContractorImportColumn>()
  const out = columns.map((cells): ContractorImportColumn | null => {
    const filled = cells.filter((c) => c !== '')
    const most = (test: (c: string) => boolean) => filled.length > 0 && filled.filter(test).length * 2 > filled.length
    const id: ContractorImportColumn | null = most((c) => /^\S+@\S+\.\S+$/.test(c)) ? 'email'
      : most((c) => /^\d{5}$/.test(c)) ? 'postcode'
        : most((c) => PHONE.test(c)) ? (used.has('phone') ? 'mobile' : 'phone')
          : most((c) => /\p{L}.*,\s*\d{5}\s+\p{L}/u.test(c)) ? 'address'
            : most((c) => /^\d{5}\s+\p{L}/u.test(c)) ? 'city'
              : most((c) => /^\p{L}.*\s\d+\s?[a-z]?(?:\s?-\s?\d+\s?[a-z]?)?$/iu.test(c)) ? 'street' : null
    if (id === null || used.has(id)) return null
    used.add(id)
    return id
  })
  const text = (i: number) => out[i] === null && (columns[i] ?? []).some((c) => /\p{L}{2}/u.test(c))
  const name = out.findIndex((_, i) => text(i))
  if (name !== -1) out[name] = 'name'
  const afterPostcode = out.indexOf('postcode') + 1
  if (afterPostcode > 0 && !used.has('city') && text(afterPostcode)) out[afterPostcode] = 'city'
  return out
}

// ---------- Eine Zeile ----------

const labelOf = (id: ContractorField): string => CONTRACTOR_FIELDS.find((f) => f.id === id)?.label ?? id
// Der Apostroph, den die eigene Ausfuhr vor „+49 …“ setzt, und die Schreibweise ="0351…", mit der manche Liste ihre Nullen rettet
const cellText = (raw: string): string => {
  const text = raw.replace(/^'(?=\s*[=+\-@])/, '').trim()
  return (/^="([^"]*)"$/.exec(text)?.[1] ?? text).trim()
}
const NUMBER_COLUMNS: readonly ContractorImportColumn[] = ['phone', 'mobile', 'emergencyPhone', 'customerNumber', 'postcode']
const columnLabel = (id: ContractorImportColumn): string => CONTRACTOR_IMPORT_COLUMNS.find((c) => c.id === id)?.label ?? id

type Read = { input: Partial<ContractorInput>; notes: string[] }
function readRow(cells: readonly string[], targets: readonly (ContractorImportColumn | null)[], header: readonly string[] | null): Read {
  const v: Partial<Record<ContractorImportColumn, string>> = {}
  const extra: string[] = []
  const notes: string[] = []
  targets.forEach((target, i) => {
    let text = cellText(cells[i] ?? '')
    if (target === null || text === '') return
    if (NUMBER_COLUMNS.includes(target) && /^\d+(?:[.,]\d+)?e\+?\d+$/i.test(text)) {
      notes.push(`${columnLabel(target)}: „${text}“ hat das Tabellenprogramm umgeschrieben, die Nummer ist darin verloren. Sie wird nicht übernommen.`)
      return
    }
    if (target === 'note') {
      const name = header?.[i] ?? ''
      extra.push(name === '' || COLUMN_NAMES.note.includes(headerKey(name)) ? text : `${name}: ${text}`)
      return
    }
    text = text.replace(/\s*[\r\n]+\s*/g, target === 'address' ? ', ' : ' ')
    if ((target === 'phone' || target === 'mobile' || target === 'emergencyPhone') && /^[1-9]\d{6,}$/.test(text.replace(/[\s()/.-]/g, '')) && !/^49/.test(text)) {
      notes.push(`${columnLabel(target)}: „${text}“ beginnt weder mit 0 noch mit +. Vielleicht hat das Tabellenprogramm die führende Null entfernt.`)
    }
    if (target === 'postcode' && /^\d{4}$/.test(text)) notes.push(`PLZ: „${text}“ hat nur vier Stellen. Vielleicht hat das Tabellenprogramm die führende Null entfernt.`)
    v[target] = text
  })
  const person = [v.firstName, v.lastName].filter(Boolean).join(' ')
  const street = [v.street, v.houseNumber].filter(Boolean).join(' ')
  const city = [v.postcode, v.city].filter(Boolean).join(' ')
  // „Adresse; PLZ; Ort“: Die Adresse ist dort nur die Straße
  const rest = [street, city].filter((part) => part !== '' && !(v.address !== undefined && addressKey(v.address).includes(addressKey(part))))
  const address = [v.address, ...rest].filter(Boolean).join(', ')
  if (v.mobile !== undefined && v.phone !== undefined) extra.unshift(`Mobil: ${v.mobile}`)
  const input: Partial<ContractorInput> = {
    name: v.name ?? person, trade: v.trade, contactPerson: v.contactPerson ?? (v.name !== undefined && person !== '' ? person : undefined), address: address || undefined,
    phone: v.phone ?? v.mobile, emergencyPhone: v.emergencyPhone, email: v.email, customerNumber: v.customerNumber, note: extra.join('\n') || undefined,
  }
  return { input, notes }
}

const FILLABLE = CONTRACTOR_FIELDS.map((f) => f.id).filter((id): id is Exclude<ContractorField, 'name'> => id !== 'name')
// Dieselbe Angabe in anderer Schreibweise ist keine Abweichung
const comparable = (id: ContractorField, value: string): string =>
  id === 'phone' || id === 'emergencyPhone' ? value.replace(/\D/g, '').replace(/^(?:0049|49)/, '0') : id === 'address' ? addressKey(value) : value.toLowerCase().replace(/\s+/g, ' ')

// ---------- Der Plan ----------

const answerOf = (d: ContractorImportDecisions, line: number): ContractorImportAnswer | undefined => (Object.hasOwn(d.answers, String(line)) ? d.answers[String(line)] : undefined)

export function planContractorImport(table: CsvTable, list: readonly Contractor[], decisions: ContractorImportDecisions): ContractorImportPlan {
  const header = decisions.header ?? table.header.some(isKnownName)
  const rows = header ? table.rows : [{ line: table.headerLine ?? 1, cells: table.header }, ...table.rows]
  const width = header ? table.header.length : Math.max(...rows.map((r) => r.cells.length))
  const cellsOf = (i: number) => rows.map((r) => cellText(r.cells[i] ?? ''))
  const indexes = Array.from({ length: width }, (_, i) => i)
  const suggested = header ? suggestByHeader(table.header) : suggestByContent(indexes.map((i) => cellsOf(i).slice(0, 50)))
  const targets = indexes.map((i) => (decisions.columns?.[i] !== undefined ? decisions.columns[i] ?? null : suggested[i] ?? null))
  const columns = indexes.map((i) => ({
    name: (header ? table.header[i] : '') || `Spalte ${i + 1}`, sample: cellsOf(i).find((c) => c !== '')?.slice(0, 80) ?? null, target: targets[i] ?? null,
  }))
  const nothing = (problem: string): ContractorImportPlan => ({
    header, columns, problem, rows: [], summary: { total: rows.length, create: 0, fill: 0, undecided: 0, rejected: 0 }, ready: false, batch: { create: [], fill: [] },
  })
  if (rows.length === 0) return nothing('Die Tabelle enthält nur die Spaltennamen und keine Dienstleister.')
  const twice = targets.find((t, i) => t !== null && t !== 'note' && targets.indexOf(t) !== i)
  if (twice) return nothing(`„${columnLabel(twice)}“ ist zwei Spalten zugeordnet. Bitte wählen Sie eine davon, die andere lassen Sie aus oder nehmen sie in die Notiz.`)
  if (!targets.some((t) => t === 'name' || t === 'lastName' || t === 'firstName')) return nothing('Bitte wählen Sie, in welcher Spalte der Name oder die Firma steht.')

  const byKey = new Map(list.map((c) => [contractorKey(c.name), c]))
  const near = new Map<string, Contractor[]>()
  for (const c of list) near.set(contractorSimilarKey(c.name), [...near.get(contractorSimilarKey(c.name)) ?? [], c])
  const seen = new Map<string, number>()
  const seenSimilar = new Map<string, { line: number; name: string }>()
  const filledBy = new Map<string, number>()
  const batch: ContractorImportPlan['batch'] = { create: [], fill: [] }

  const out = rows.map(({ line, cells }): ContractorImportRow => {
    const { input, notes } = readRow(cells, targets, header ? table.header : null)
    const name = contractorNameText(input.name ?? '')
    const row = (kind: ContractorImportRow['kind'], more: Partial<ContractorImportRow> = {}): ContractorImportRow => ({
      line, name, kind, action: null, targets: [], notes,
      details: FILLABLE.flatMap((id) => { const value = input[id]; return value ? [{ label: labelOf(id), value }] : [] }), ...more,
    })
    if (cells.slice(width).some((c) => c !== '')) return row('rejected', { notes: ['Die Zeile hat mehr Spalten als die erste. Steht das Trennzeichen in einem Text, gehört er in Anführungszeichen.'] })
    if (name === '') return row('rejected', { notes: ['Der Name fehlt.'] })
    let fields: ContractorInput
    try {
      fields = contractorFieldsOf({ ...input, name }, null)
    } catch (e) {
      if (e instanceof DamageError) return row('rejected', { notes: [e.message] })
      throw e
    }
    const key = contractorKey(name)
    const before = seen.get(key)
    if (before !== undefined) return row('repeated', { notes: [`„${name}“ steht schon in Zeile ${before}. Eingelesen wird nur die erste.`] })
    seen.set(key, line)

    const answer = answerOf(decisions, line)
    const missingAt = (c: Contractor) => FILLABLE.filter((id) => c[id] === null && fields[id] !== null)
    const fill = (c: Contractor, kind: 'fill' | 'similar', targetsOf: ContractorImportRow['targets']): ContractorImportRow => {
      const other = filledBy.get(c.id)
      if (other !== undefined) return row(kind, { targets: targetsOf, notes: [...notes, `„${c.name}“ wird schon mit Zeile ${other} ergänzt; diese Zeile bleibt aus.`] })
      filledBy.set(c.id, line)
      batch.fill.push({ id: c.id, values: Object.fromEntries(missingAt(c).map((id) => [id, fields[id]])) })
      return row(kind, { action: 'fill', targets: targetsOf, notes })
    }
    const targetOf = (c: Contractor) => ({ id: c.id, name: c.name, fields: missingAt(c).map(labelOf) })

    const existing = byKey.get(key)
    if (existing) {
      for (const id of FILLABLE) {
        const [now, next] = [existing[id], fields[id]]
        if (now !== null && next !== null && comparable(id, now) !== comparable(id, next)) notes.push(`${labelOf(id)}: Im Verzeichnis steht „${now}“, das bleibt.`)
      }
      const target = targetOf(existing)
      if (target.fields.length === 0) return row('known')
      return answer === 'fill' ? fill(existing, 'fill', [target]) : row('fill', { targets: [target] })
    }

    const similarKey = contractorSimilarKey(name)
    const inFile = seenSimilar.get(similarKey)
    if (!inFile) seenSimilar.set(similarKey, { line, name })
    const similar = near.get(similarKey) ?? []
    if (similar.length > 0 || inFile) {
      notes.unshift(...similar.map((c) => `Ähnlich wie „${c.name}“ im Verzeichnis.`), ...(inFile ? [`Ähnlich wie „${inFile.name}“ in Zeile ${inFile.line}.`] : []))
      const possible = similar.map(targetOf).filter((t) => t.fields.length > 0)
      const chosen = similar.find((c) => answer === `fill:${c.id}` && possible.some((t) => t.id === c.id))
      if (chosen) return fill(chosen, 'similar', possible)
      if (answer !== 'create') return row('similar', { targets: possible })
      batch.create.push({ ...fields, despiteSimilar: true })
      return row('similar', { action: 'create', targets: possible })
    }
    if (answer === 'skip') return row('new')
    batch.create.push(fields)
    return row('new', { action: 'create' })
  })
  const undecided = out.filter((r) => (r.kind === 'similar' || r.kind === 'fill') && r.action === null && answerOf(decisions, r.line) === undefined).length
  return {
    header, columns, problem: null, rows: out, batch,
    summary: { total: out.length, create: batch.create.length, fill: batch.fill.length, undecided, rejected: out.filter((r) => r.kind === 'rejected').length },
    ready: batch.create.length + batch.fill.length > 0,
  }
}

export const contractorImportToken = (plan: ContractorImportPlan): string =>
  crypto.createHash('sha256').update(JSON.stringify([plan.columns.map((c) => c.target), plan.rows, plan.batch])).digest('hex')

// Die Antworten aus dem Formularfeld `decisions` (JSON); `null`, wenn sie nicht lesbar sind.
export function contractorDecisionsOf(raw: unknown): ContractorImportDecisions | null {
  if (raw === undefined || raw === '') return { answers: {} }
  let v: unknown
  try { v = typeof raw === 'string' ? JSON.parse(raw) : null } catch { return null }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null
  const { header, columns, answers } = v as Record<string, unknown>
  const isColumn = (c: unknown): c is ContractorImportColumn | null => c === null || CONTRACTOR_IMPORT_COLUMNS.some((x) => x.id === c)
  const isAnswer = (a: unknown): a is ContractorImportAnswer => a === 'create' || a === 'skip' || a === 'fill' || (typeof a === 'string' && a.startsWith('fill:'))
  if (header !== undefined && typeof header !== 'boolean') return null
  if (columns !== undefined && !(Array.isArray(columns) && columns.every(isColumn))) return null
  if (answers === null || typeof answers !== 'object' || Array.isArray(answers) || !Object.values(answers).every(isAnswer)) return null
  return { ...(header === undefined ? {} : { header }), ...(columns === undefined ? {} : { columns }), answers: answers as ContractorImportDecisions['answers'] }
}
