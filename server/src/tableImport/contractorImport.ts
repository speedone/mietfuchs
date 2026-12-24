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
import { addressKey, addressWords, mentions } from '../../../shared/contractorAddress.ts'
import {
  CONTRACTOR_IMPORT_COLUMNS, type ContractorImportAnswer, type ContractorImportColumn, type ContractorImportDecisions, type ContractorImportPlan, type ContractorImportRow,
} from '../../../shared/contractorImport.ts'
import { CONTRACTOR_BATCH_MAX, CONTRACTOR_FIELDS, contractorBatchTitle, contractorKey, contractorNameText, contractorProblem, contractorSimilarKey, type ContractorField, type ContractorInput } from '../../../shared/contractors.ts'
import type { Contractor } from '../../../shared/types.ts'
import { andList } from '../../../shared/wording.ts'
import { DamageError } from '../db/damages.ts'
import { contractorFieldsOf } from '../db/contractors.ts'
import type { CsvOptions, CsvTable } from './csv.ts'
import { plain } from './tableText.ts'

export const CONTRACTOR_TEMPLATE: readonly (readonly string[])[] = [
  ['Name', 'Gewerk', 'Ansprechpartner', 'Telefon', 'Notdienst', 'E-Mail', 'Straße', 'PLZ', 'Ort', 'Kundennummer', 'Notiz'],
  ['Sanitär Muster GmbH', 'Sanitär', 'Frau Rohr', '0351 123456', '0171 1234567', 'info@example.com', 'Werkstraße 7', '01067', 'Dresden', 'K-4711', ''],
]
export const contractorImportTitle = (created: number, filled: number): string => `${contractorBatchTitle(created, filled)} (aus einer Tabelle)`

// ---------- Spalten ----------

const COLUMN_NAMES: Record<ContractorImportColumn, readonly string[]> = {
  name: ['firma', 'firmenname', 'unternehmen', 'dienstleister', 'handwerker', 'lieferant', 'kreditor', 'betrieb', 'company', 'nameoderfirma', 'firmaname', 'namefirma', 'organisation', 'name1', 'firma1', 'firmenbezeichnung', 'bezeichnungderfirma', 'namederfirma', 'lieferantenname', 'handwerkername', 'dienstleistername', 'companyname', 'organizationname', 'organization1name'],
  firstName: ['vorname', 'firstname', 'givenname'],
  lastName: ['nachname', 'familienname', 'lastname', 'surname', 'familyname'],
  trade: ['gewerk', 'branche', 'kategorie', 'taetigkeit', 'leistung', 'fachgebiet', 'kategorien', 'categories'],
  contactPerson: ['ansprechpartner', 'ansprechpartnerin', 'ansprechperson', 'kontaktperson', 'kontakt'],
  phone: ['telefon', 'telefonnummer', 'telefonnr', 'tel', 'telnr', 'festnetz', 'rufnummer', 'telefongeschaeftlich', 'telefonfirma', 'telefon1', 'tel1', 'telefon2', 'tel2', 'telbuero', 'telefonbuero', 'phone', 'phonenumber', 'businessphone', 'phone1value'],
  mobile: ['mobil', 'handy', 'mobiltelefon', 'mobilnummer', 'handynummer', 'mobilnr', 'handynr', 'mobile', 'mobilephone'],
  emergencyPhone: ['notdienst', 'notdienstnummer', 'notdiensttelefon', 'notruf', 'notfallnummer', 'telefonnotdienst'],
  email: ['email', 'emailadresse', 'mail', 'mailadresse', 'mailkontakt', 'email1', 'emailaddress', 'email1value'],
  address: ['anschrift', 'adresse', 'address', 'firmenanschrift'],
  street: ['strasse', 'str', 'strassehausnummer', 'strasseundhausnummer', 'strassehausnr', 'strassenr', 'strasseundnr', 'strassegeschaeftlich', 'strasseundhausnr', 'street', 'businessstreet', 'address1street'],
  houseNumber: ['hausnummer', 'hausnr', 'hnr'],
  postcode: ['plz', 'postleitzahl', 'postleitzahlgeschaeftlich', 'postalcode', 'zip', 'zipcode', 'businesspostalcode', 'address1postalcode'],
  city: ['ort', 'stadt', 'plzort', 'plzundort', 'postleitzahlort', 'ortgeschaeftlich', 'wohnort', 'city', 'businesscity', 'address1city'],
  country: ['land', 'landregion', 'landregiongeschaeftlich', 'country', 'businesscountryregion', 'businesscountry', 'address1country'],
  customerNumber: ['kundennummer', 'kundennr', 'kdnr', 'kdnummer', 'ihrekundennummer', 'unserekundennummer', 'meinekundennummer'],
  note: ['notiz', 'notizen', 'bemerkung', 'bemerkungen', 'anmerkung', 'anmerkungen', 'kommentar', 'hinweis', 'notes', 'note'],
}
// Zählt nur, wo keine geschäftliche Spalte mit Inhalt da ist: Im Adressbuch steht die Privatperson so
const PRIVATE_NAMES: Partial<Record<ContractorImportColumn, readonly string[]>> = {
  phone: ['telefonprivat', 'homephone'], street: ['strasseprivat', 'homestreet'], postcode: ['postleitzahlprivat', 'homepostalcode'], city: ['ortprivat', 'homecity'],
}
// Kommt in die Notiz, mit dem Spaltennamen davor
// Spaltennamen ohne eigenes Ziel: Sie sprechen für eine Kopfzeile, ihr Inhalt wird genannt
const NO_TARGET = ['fax', 'fax1', 'fax2', 'faxnummer', 'telefax']
const NOTE_WITH_NAME = ['name2', 'firma2', 'zusatz', 'namenszusatz', 'firmenzusatz']
// Füllt ein Adressbuch bei jedem Eintrag von selbst; dafür warnt niemand
const NEVER_MISSED = /label$|type$|formatted$|^(?:labels|groupmembership|photo|fileas|anrede|prioritaet|priority|geschlecht|gender|privat|private|vertraulichkeit|sensitivity|nr|lfdnr|id)$/
const GENERIC_NAME = ['name', 'bezeichnung', 'namedesdienstleisters']
const headerKey = (cell: string): string => plain(cell.replace(/\s*[([][^)\]]*[)\]]\s*$/, ''))
const byHeader = new Map<string, ContractorImportColumn>((Object.keys(COLUMN_NAMES) as ContractorImportColumn[]).flatMap((id) => COLUMN_NAMES[id].map((n) => [n, id] as const)))
const byPrivate = new Map<string, ContractorImportColumn>((Object.keys(PRIVATE_NAMES) as ContractorImportColumn[]).flatMap((id) => (PRIVATE_NAMES[id] ?? []).map((n) => [n, id] as const)))
const PHONES: readonly (ContractorImportColumn | undefined)[] = ['phone', 'mobile', 'emergencyPhone']
// „Telefon/Mobil“, „Name / Firma“: zusammengesetzt gilt nur, wenn alle Teile dasselbe meinen. „Telefon/E-Mail“ bleibt ohne Ziel
function columnOf(cell: string): ContractorImportColumn | undefined {
  const whole = byHeader.get(headerKey(cell))
  if (whole) return whole
  const parts = cell.split(/\/|&|\+|,|\s(?:und|oder|bzw\.)\s/i).map((p) => (GENERIC_NAME.includes(headerKey(p)) ? 'name' : byHeader.get(headerKey(p))))
  if (parts.length < 2) return undefined
  if (parts.every((p) => PHONES.includes(p))) return 'phone'
  return parts.every((p) => p === parts[0]) ? parts[0] : undefined
}
const isKnownName = (cell: string): boolean => {
  const key = headerKey(cell)
  return columnOf(cell) !== undefined || byPrivate.has(key) || GENERIC_NAME.includes(key) || NOTE_WITH_NAME.includes(key) || NO_TARGET.includes(key)
}
const filledCells = (cells: readonly string[]): string[] => cells.filter((c) => c !== '')
const knownCount = (cells: readonly string[]): number => cells.filter(isKnownName).length
export const CONTRACTOR_SPLIT = 'zum Beispiel nach Anfangsbuchstaben'
// Sicher ist eine Kopfzeile mit drei erkannten Spalten, auch neben „Umsatz 2025“, oder mit zweien ohne Nummer und „@“. Alles andere fragt Mietfuchs, statt eine
// Firma zu verschlucken
const hasValue = (cells: readonly string[]): boolean => cells.some((c) => /\d{3}|@/.test(c) && !isKnownName(c))
const couldBeHeader = (cells: readonly string[]): boolean => knownCount(cells) >= 2
const isHeader = (cells: readonly string[]): boolean => knownCount(cells) >= 3 || (couldBeHeader(cells) && !hasValue(cells))
export const CONTRACTOR_TABLE: CsvOptions = { isHeader: couldBeHeader, split: CONTRACTOR_SPLIT }

type Line = { line: number; cells: string[] }
const HEADER_WITHIN = 10
// Wo die Spaltennamen stehen, -1 ohne. Darüber darf nur ein Titel stehen, kein voller Eintrag.
const headerIndex = (all: readonly Line[], test: (cells: readonly string[]) => boolean): number => all.slice(0, HEADER_WITHIN).findIndex(({ cells }, i) =>
  test(cells) && all.slice(0, i).every((r) => filledCells(r.cells).length < Math.min(filledCells(cells).length, 3)))

// Steht „Firma“ und „Name“ da, ist „Name“ die Person dort. Eine zweite Spalte für dieselbe Angabe bleibt ohne Vorschlag.
// Spalten mit Inhalt wählen zuerst: Ein Adressbuch hat jede Angabe mehrfach, die meisten leer.
function suggestByHeader(header: readonly string[], columns: readonly string[][]): (ContractorImportColumn | null)[] {
  const used = new Set<ContractorImportColumn>()
  const out: (ContractorImportColumn | null)[] = header.map(() => null)
  const keys = header.map(headerKey)
  const take = (i: number, id: ContractorImportColumn | undefined) => {
    if (id === undefined || !fits(id, columns[i] ?? []) || out[i] !== null || (used.has(id) && id !== 'note')) return
    used.add(id)
    out[i] = id
  }
  const hasContent = (i: number) => (columns[i] ?? []).some((c) => c !== '')
  const indexes = header.map((_, i) => i)
  for (const group of [indexes.filter(hasContent), indexes.filter((i) => !hasContent(i))]) {
    for (const i of group) take(i, columnOf(header[i] ?? '') ?? (NOTE_WITH_NAME.includes(keys[i] ?? '') ? 'note' : undefined))
    for (const i of group) {
      if (GENERIC_NAME.includes(keys[i] ?? '')) take(i, !used.has('name') ? used.has('firstName') && !used.has('lastName') ? 'lastName' : 'name' : used.has('lastName') || used.has('contactPerson') ? undefined : 'contactPerson')
    }
    const business = used.has('address') || used.has('street') || used.has('postcode') || used.has('city')
    for (const i of group) {
      const id = byPrivate.get(keys[i] ?? '')
      if (id === 'phone' || !business) take(i, id)
    }
  }
  // „Nr.“ ist nur gleich hinter einer Straße ohne Zahlen die Hausnummer, sonst eine laufende Nummer
  const street = out.indexOf('street')
  if (street !== -1 && ['nr', 'nummer', 'no'].includes(keys[street + 1] ?? '') && !mostlyNumbered(columns[street] ?? [])) take(street + 1, 'houseNumber')
  return out
}
// Kreditorennummern sind nie ein Name, und „Sachsen“ ist kein Land: Die Spalte bleibt dann ohne Ziel und wird genannt
function fits(id: ContractorImportColumn, cells: readonly string[]): boolean {
  const filled = filledCells(cells)
  const mostly = (test: (c: string) => boolean) => filled.length === 0 || filled.filter(test).length * 2 > filled.length
  if (id === 'name' || id === 'firstName' || id === 'lastName' || id === 'contactPerson') return mostly((c) => /\p{L}/u.test(c))
  return id !== 'country' || mostly((c) => HOME.has(plain(c)) || ABROAD.has(plain(c)))
}
const mostlyNumbered = (streets: readonly string[]): boolean => {
  const filled = filledCells(streets)
  return filled.filter((s) => /\d/.test(s)).length * 2 > filled.length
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
  const text = (i: number) => out[i] === null && filledCells(columns[i] ?? []).length > 0 && fits('name', columns[i] ?? [])
  const name = out.findIndex((_, i) => text(i))
  if (name !== -1) out[name] = 'name'
  const afterPostcode = out.indexOf('postcode') + 1
  if (afterPostcode > 0 && !used.has('city') && text(afterPostcode)) out[afterPostcode] = 'city'
  return out
}

// Ob die erste Zeile eine Überschrift sein könnte: Ein Wort heißt wie eine Spalte, oder unter „Büro“ stehen lauter Nummern
function maybeHeader(all: readonly Line[]): boolean {
  const [first, ...rest] = all
  const cells = first?.cells ?? []
  // Mit einer Nummer oder „@“ und höchstens einem Spaltennamen ist die Zeile ein Eintrag
  if (rest.length === 0 || hasValue(cells)) return false
  if (knownCount(cells) > 0) return true
  if (filledCells(cells).length < 2) return false
  return suggestByContent(cells.map((_, i) => rest.slice(0, 50).map((r) => cellText(r.cells[i] ?? ''))))
    .some((id, i) => id !== null && id !== 'name' && id !== 'city' && cells[i] !== '')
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

const HOME = new Set(['de', 'd', 'deu', 'deutschland', 'germany', 'brd', 'bundesrepublikdeutschland'])
// Woher ein Handwerker oder Hersteller hierzulande kommt; was hier fehlt, nennt die Vorschau
const ABROAD = new Set(`at aut a oesterreich austria ch che schweiz switzerland li lie liechtenstein lu lux luxemburg luxembourg fr fra frankreich france
  be bel belgien belgium nl nld niederlande netherlands dk dnk daenemark denmark pl pol polen poland cz cze tschechien czechia it ita italien italy
  es esp spanien spain pt prt portugal gb gbr uk grossbritannien vereinigteskoenigreich unitedkingdom ie irl irland ireland se swe schweden sweden
  no nor norwegen norway fi fin finnland finland hu hun ungarn hungary sk svk slowakei slovakia si svn slowenien slovenia hr hrv kroatien croatia
  ro rou rumaenien romania bg bgr bulgarien bulgaria gr grc griechenland greece ee est estland estonia lv lva lettland latvia lt ltu litauen lithuania
  tr tur tuerkei turkey us usa vereinigtestaaten unitedstates`.split(/\s+/))
// Ob die Anschrift den Teil schon nennt. Ein Ort ohne Postleitzahl zählt nur hinter der Straße: „Berliner Straße 5“ liegt nicht
// schon deshalb in Berlin
const nameAlready = (address: string, part: string): boolean => (/\d/.test(part)
  ? mentions(addressKey(address), part)
  : addressKey(address) === addressKey(part) || addressWords(address.replace(/^[^,\d]*(?:\d+\s?[a-z]?\b)?/i, '')).includes(addressWords(part)))

const townOf = (address: string): string | undefined => /\b\d{4,5}\s+([^,]+)/.exec(address)?.[1]
// `places`: Ort oder sonst Straße, um zwei gleiche Namen zu unterscheiden
type Read = { input: Partial<ContractorInput>; notes: string[]; places: string[] }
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
    v[target] = text
  })
  const abroad = v.country !== undefined && ABROAD.has(plain(v.country))
  if (v.country !== undefined && !abroad && !HOME.has(plain(v.country))) notes.push(`Land: „${v.country}“ kennt Mietfuchs nicht als Land. Es wird nicht übernommen.`)
  if (v.postcode !== undefined && /^\d{4}$/.test(v.postcode) && !abroad) notes.push(`PLZ: „${v.postcode}“ hat nur vier Stellen. Liegt der Ort in Deutschland, hat das Tabellenprogramm die führende Null entfernt.`)
  const person = [v.firstName, v.lastName].filter(Boolean).join(' ')
  const street = [v.street, v.houseNumber].filter(Boolean).join(' ')
  const city = [v.postcode, v.city].filter(Boolean).join(' ')
  // „Adresse; PLZ; Ort“: Die Adresse ist dort nur die Straße
  const given = v.address
  const parts = [street, city, ...(abroad && v.country && (given || street || city) ? [v.country] : [])]
  const rest = parts.filter((part) => part !== '' && !(given !== undefined && nameAlready(given, part)))
  const address = [given, ...rest].filter(Boolean).join(', ')
  if (abroad && address === '') notes.push(`Land: „${v.country}“ ohne Anschrift wird nicht übernommen.`)
  if (v.mobile !== undefined && v.phone !== undefined) extra.unshift(`Mobil: ${v.mobile}`)
  // Eine Privatperson in einer Liste mit Firmenspalte: Der Name steht dann beim Ansprechpartner
  const name = v.name ?? (person || v.contactPerson)
  if (v.name === undefined && person === '' && v.contactPerson !== undefined) notes.push('In der Zeile steht keine Firma; als Name dient der Ansprechpartner.')
  const contact = v.contactPerson ?? (person || undefined)
  // Firma, Ansprechpartner und eine dritte Person: Die dritte steht in der Notiz
  if (person !== '' && ![name, contact].some((n) => contractorKey(n ?? '') === contractorKey(person))) extra.unshift(`Name: ${person}`)
  const input: Partial<ContractorInput> = {
    name, trade: v.trade, contactPerson: contact !== undefined && contractorKey(contact) !== contractorKey(name ?? '') ? contact : undefined, address: address || undefined,
    phone: v.phone ?? v.mobile, emergencyPhone: v.emergencyPhone, email: v.email, customerNumber: v.customerNumber, note: extra.join('\n') || undefined,
  }
  const town = v.city?.replace(/^\d{4,5}\s+/, '') ?? townOf(address)
  return { input, notes, places: [town, street || address.split(',')[0]].filter((p): p is string => !!p) }
}

const FILLABLE = CONTRACTOR_FIELDS.map((f) => f.id).filter((id): id is Exclude<ContractorField, 'name'> => id !== 'name')
// Dieselbe Angabe in anderer Schreibweise ist keine Abweichung
const comparable = (id: ContractorField, value: string): string =>
  id === 'phone' || id === 'emergencyPhone' ? value.replace(/\D/g, '').replace(/^(?:0049|49)/, '0') : id === 'address' ? addressKey(value) : value.toLowerCase().replace(/\s+/g, ' ')

// ---------- Der Plan ----------

const answerOf = (d: ContractorImportDecisions, line: number): ContractorImportAnswer | undefined => (Object.hasOwn(d.answers, String(line)) ? d.answers[String(line)] : undefined)

type Seen = { line: number; skipped: boolean; fields: ContractorInput; places: string[] }
type Who = Pick<ContractorInput, 'address' | 'phone'>
const samePhone = (a: string, b: string): boolean => comparable('phone', a) === comparable('phone', b)
// Zwei gleichen Namens können dieselben sein: Die Anschrift entscheidet, ohne sie das Telefon
const maybeSame = (a: Who, b: Who): boolean => (a.address !== null && b.address !== null
  ? addressKey(a.address) === addressKey(b.address) : a.phone === null || b.phone === null || samePhone(a.phone, b.phone))
// Sicher dieselben sind sie nur mit gleicher Anschrift, oder ganz ohne Anschrift mit gleichem Telefon
const surelySame = (a: Who, b: Who): boolean => (a.address !== null || b.address !== null
  ? a.address !== null && b.address !== null && addressKey(a.address) === addressKey(b.address) : a.phone !== null && b.phone !== null && samePhone(a.phone, b.phone))
const whereText = ({ address, phone }: Who): string => (address !== null ? `mit der Anschrift „${address}“` : `mit dem Telefon „${phone}“`)
// Weicht eine dieser Angaben ab, kann es jemand anderes sein: Dann ergänzt nur eine Antwort für genau diese Zeile
const TELLING: readonly ContractorField[] = ['contactPerson', 'address', 'phone', 'emergencyPhone', 'email', 'customerNumber']
const LISTED = 5
const quotedList = (list: readonly string[]): string =>
  andList([...list.slice(0, LISTED).map((n) => `„${n}“`), ...(list.length > LISTED ? [`${(list.length - LISTED).toLocaleString('de-DE')} weitere`] : [])])

export function planContractorImport(table: CsvTable, list: readonly Contractor[], decisions: ContractorImportDecisions): ContractorImportPlan {
  const all: Line[] = [{ line: table.headerLine ?? 1, cells: table.header }, ...table.rows]
  const found = headerIndex(all, isHeader)
  const possible = found === -1 ? headerIndex(all, couldBeHeader) : -1
  const header = decisions.header ?? found !== -1
  const asked = decisions.header === undefined && !header && (possible !== -1 || maybeHeader(all))
  const at = Math.max(found, possible, 0)
  const headCells = all[at]?.cells ?? []
  const rows = header ? all.slice(at + 1) : all
  const width = header ? headCells.length : Math.max(...rows.map((r) => r.cells.length))
  const cellsOf = (i: number) => rows.map((r) => cellText(r.cells[i] ?? ''))
  const indexes = Array.from({ length: width }, (_, i) => i)
  const contents = indexes.map(cellsOf)
  const suggested = header && knownCount(headCells) > 0 ? suggestByHeader(headCells, contents) : suggestByContent(contents.map((c) => c.slice(asked ? at + 1 : 0, 50 + at)))
  const targets = indexes.map((i) => (decisions.columns?.[i] !== undefined ? decisions.columns[i] ?? null : suggested[i] ?? null))
  const columns = indexes.map((i) => ({
    name: (header ? headCells[i] : '') || `Spalte ${i + 1}`, sample: contents[i]?.find((c) => c !== '')?.slice(0, 80) ?? null, target: targets[i] ?? null,
  }))

  const notices: ContractorImportPlan['notices'] = []
  const warn = (text: string) => notices.push({ level: 'warning', text })
  const above = header ? all.slice(0, at).flatMap((r) => filledCells(r.cells)) : []
  if (above.length > 0) notices.push({ level: 'hint', text: `Über den Spaltennamen steht ${andList(above.map((t) => `„${t}“`))}. Das wird nicht eingelesen.` })
  if (asked) warn(`Ist ${at === 0 ? 'die erste Zeile' : `Zeile ${all[at]?.line.toLocaleString('de-DE')}`} die Überschrift? Dort steht ${quotedList(filledCells(headCells))}. Dann setzen Sie das Häkchen, sonst zählt sie als Dienstleister.`)
  // Was ohne Ziel bleibt, steht immer da, ab einer Spalte; eine Warnung ist es, solange der Vermieter nichts gewählt hat
  // Der volle Name neben Vor- und Nachname steht schon im Ergebnis
  const [first, last] = [contents[targets.indexOf('firstName')], contents[targets.indexOf('lastName')]]
  const isFullName = (i: number) => !!first && !!last && !!contents[i]?.every((c, k) => c === '' || contractorKey(c) === contractorKey(`${first[k]} ${last[k]}`))
  const open = columns.filter((c, i) => c.target === null && c.sample !== null && !isFullName(i)).map((c) => ({ ...c, minor: header && NEVER_MISSED.test(headerKey(c.name)) }))
  const unread = (list: typeof open) => andList(list.map((c) => `„${c.name}“ (z. B. „${c.sample?.slice(0, 40)}“)`))
  const [missed, minor] = decisions.columns === undefined ? [open.filter((c) => !c.minor), open.filter((c) => c.minor)] : [[], open]
  if (missed.length > 0) warn(`Noch ohne Ziel: ${unread(missed)}. Das wird nicht eingelesen; ordnen Sie zu, was Sie brauchen.`)
  if (minor.length > 0) notices.push({ level: 'hint', text: `Nicht eingelesen wird: ${unread(minor)}.` })
  const homeland = contents[targets.indexOf('country')]?.find((c) => HOME.has(plain(c)))
  if (homeland) notices.push({ level: 'hint', text: `Das Land steht nur bei Anschriften im Ausland dabei, „${homeland}“ also nicht.` })
  if (decisions.columns === undefined && !header && targets.every((t) => t === null || t === 'name')) warn('Mietfuchs hat nur Namen erkannt, keine Telefonnummern und keine Anschriften. Ist das die richtige Datei? Dann stimmt es so.')
  const streets = contents[targets.indexOf('street')]
  if (streets && filledCells(streets).length > 0 && !targets.includes('houseNumber') && !mostlyNumbered(streets)) warn('Bei den meisten Straßen fehlt die Hausnummer. Steht sie in einer anderen Spalte, wählen Sie dort „Hausnummer“.')

  const nothing = (problem: string): ContractorImportPlan => ({
    header, headerLine: at > 0 ? all[at]?.line ?? null : null, notices, columns, problem, rows: [], summary: { total: rows.length, create: 0, fill: 0, undecided: 0, rejected: 0 }, ready: false, batch: { create: [], fill: [] },
  })
  if (rows.length === 0) return nothing('Die Tabelle enthält nur die Spaltennamen und keine Dienstleister.')
  if (rows.length > CONTRACTOR_BATCH_MAX) return nothing(`Höchstens ${CONTRACTOR_BATCH_MAX.toLocaleString('de-DE')} Dienstleister lassen sich auf einmal einlesen. Bitte teilen Sie die Tabelle auf, ${CONTRACTOR_SPLIT}.`)
  const twice = targets.find((t, i) => t !== null && t !== 'note' && targets.indexOf(t) !== i)
  if (twice) return nothing(`„${columnLabel(twice)}“ ist zwei Spalten zugeordnet. Bitte wählen Sie eine davon, die andere lassen Sie aus oder nehmen sie in die Notiz.`)
  if (!targets.some((t) => t === 'name' || t === 'lastName' || t === 'firstName')) return nothing('Bitte wählen Sie, in welcher Spalte der Name oder die Firma steht.')

  const byKey = new Map(list.map((c) => [contractorKey(c.name), c]))
  // Zum Namen die Einträge „Name (…)“
  const suffixed = new Map<string, Contractor[]>()
  for (const c of list) {
    const base = /^(.+?) \(.+\)$/.exec(contractorKey(c.name))?.[1]
    if (base) suffixed.set(base, [...suffixed.get(base) ?? [], c])
  }
  const near = new Map<string, Contractor[]>()
  for (const c of list) near.set(contractorSimilarKey(c.name), [...near.get(contractorSimilarKey(c.name)) ?? [], c])
  const seen = new Map<string, Seen[]>()
  const seenSimilar = new Map<string, { line: number; name: string }>()
  const filledBy = new Map<string, number>()
  const batch: ContractorImportPlan['batch'] = { create: [], fill: [] }
  const read = rows.map((r) => readRow(r.cells, targets, header ? headCells : null))
  // Vergebene Namen: Verzeichnis und ganze Datei, dazu was hier entsteht
  const taken = new Set([...byKey.keys(), ...read.map((r) => contractorKey(r.input.name ?? ''))])
  // „Hans Müller (München)“: der Ort, wenn er unterscheidet, sonst die Straße
  const ownName = (name: string, places: readonly string[], others: readonly string[]): string => {
    const free = [...places.filter((p) => !others.some((o) => addressKey(o) === addressKey(p))), ...places].map((p) => `${name} (${p})`)
      .find((n) => !taken.has(contractorKey(n)) && contractorProblem('name', n) === null)
    let own = free ?? `${name} (2)`
    for (let n = 3; taken.has(contractorKey(own)); n++) own = `${name} (${n})`
    taken.add(contractorKey(own))
    return own
  }

  const out = rows.map(({ line, cells }, index): ContractorImportRow => {
    const { input, notes, places } = read[index]!
    const name = contractorNameText(input.name ?? '')
    const row = (kind: ContractorImportRow['kind'], more: Partial<ContractorImportRow> = {}): ContractorImportRow => ({
      line, name, kind, action: null, targets: [], notes,
      details: FILLABLE.flatMap((id) => { const value = input[id]; return value ? [{ label: labelOf(id), value }] : [] }), ...more,
    })
    const filled = filledCells(cells)
    const again = header && cells.join('\n') === headCells.join('\n')
    if (again || (filled.every(isKnownName) && (filled.length > 1 || (index === 0 && !header)))) return row('heading', { details: [], notes: ['Hier stehen Spaltennamen, kein Dienstleister.'] })
    if (cells.slice(width).some((c) => c !== '')) return row('rejected', { notes: ['Die Zeile hat mehr Spalten als die Zeile mit den Spaltennamen. Steht das Trennzeichen in einem Text, gehört er in Anführungszeichen.'] })
    if (name === '') return row('rejected', { notes: ['Der Name fehlt.'] })
    let fields: ContractorInput
    try {
      fields = contractorFieldsOf({ ...input, name }, null)
    } catch (e) {
      if (e instanceof DamageError) return row('rejected', { notes: [e.message] })
      throw e
    }
    const key = contractorKey(name)
    const answer = answerOf(decisions, line)
    const before = seen.get(key) ?? []
    // Merken, was mit der Zeile geschieht: Eine ausgelassene hält die nächste gleichen Namens nicht auf
    const remember = (skipped: boolean) => { seen.set(key, [...seen.get(key) ?? [], { line, skipped, fields, places }]) }
    const createAs = (own: string) => {
      batch.create.push({ ...fields, name: own, despiteSimilar: true })
      const near = contractorSimilarKey(own)
      if (!seenSimilar.has(near)) seenSimilar.set(near, { line, name: own })
    }
    // „Hans Müller (München)“ mit gleicher Anschrift ist derselbe wie „Hans Müller“ dort, sonst fragte jedes Einlesen neu
    const exact = byKey.get(key)
    const sure = exact && surelySame(exact, fields) ? exact : (suffixed.get(key) ?? []).find((c) => surelySame(c, fields))
    const existing = sure ?? exact
    if (sure && sure !== exact) notes.unshift(`Steht im Verzeichnis als „${sure.name}“.`)
    const live = before.filter((s) => !s.skipped)
    const same = live.find((s) => maybeSame(s.fields, fields))
    if (same) {
      const more = FILLABLE.filter((id) => fields[id] !== null && (same.fields[id] === null || comparable(id, same.fields[id]) !== comparable(id, fields[id])))
      return row('repeated', { notes: [`„${name}“ steht schon in Zeile ${same.line}. Eingelesen wird nur die erste.${more.length > 0 ? ` Anders als dort: ${andList(more.map(labelOf))}.` : ''}`] })
    }
    if (live[0] && !sure) {
      const own = ownName(name, places, live.flatMap((s) => s.places))
      notes.unshift(`„${name}“ steht schon in Zeile ${live[0].line}, dort ${whereText(live[0].fields)}. Sind es zwei, legen Sie diese Zeile unter eigenem Namen an.`)
      remember(answer !== 'create')
      if (answer === 'create') createAs(own)
      return row('repeated', { createAs: own, action: answer === 'create' ? 'create' : null })
    }
    if (before[0] && !existing) {
      notes.unshift(`„${name}“ steht auch in Zeile ${before[0].line}, die Sie auslassen.`)
      remember(answer !== 'create')
      if (answer === 'create') createAs(name)
      return row('repeated', { createAs: name, action: answer === 'create' ? 'create' : null })
    }
    // Heißt die erste Zeile genau wie eine Spalte, ist sie wohl die Überschrift: nichts vorausgewählt
    const asks = !header && index === at && isKnownName(name)
    remember(answer === 'skip' || (asks && answer !== 'create'))

    const missingAt = (c: Contractor) => FILLABLE.filter((id) => c[id] === null && fields[id] !== null)
    const fill = (c: Contractor, kind: 'fill' | 'similar', more: Partial<ContractorImportRow>): ContractorImportRow => {
      const other = filledBy.get(c.id)
      if (other !== undefined) return row(kind, { ...more, notes: [...notes, `„${c.name}“ wird schon mit Zeile ${other} ergänzt; diese Zeile bleibt aus.`] })
      filledBy.set(c.id, line)
      batch.fill.push({ id: c.id, values: Object.fromEntries(missingAt(c).map((id) => [id, fields[id]])) })
      return row(kind, { ...more, action: 'fill' })
    }
    const targetOf = (c: Contractor) => ({ id: c.id, name: c.name, fields: missingAt(c).map(labelOf) })

    if (existing) {
      for (const id of FILLABLE) {
        const [now, next] = [existing[id], fields[id]]
        if (now !== null && next !== null && comparable(id, now) !== comparable(id, next)) notes.push(`${labelOf(id)}: Im Verzeichnis steht „${now}“, das bleibt.`)
      }
      const target = targetOf(existing)
      let other: Partial<ContractorImportRow> = {}
      if (TELLING.some((id) => { const [now, next] = [existing[id], fields[id]]; return now !== null && next !== null && comparable(id, now) !== comparable(id, next) })) other.differs = true
      if (!maybeSame(existing, fields)) {
        const own = ownName(name, places, [townOf(existing.address ?? '') ?? ''])
        notes.push('Ist es jemand anderes, legen Sie die Zeile unter eigenem Namen an.')
        other.createAs = own
        if (answer === 'create') {
          createAs(own)
          other.action = 'create'
        }
      }
      if (target.fields.length === 0) return row('known', other)
      return answer === `fill:${existing.id}` || (answer === 'fill' && !other.differs) ? fill(existing, 'fill', { ...other, targets: [target] }) : row('fill', { ...other, targets: [target] })
    }

    const similarKey = contractorSimilarKey(name)
    const inFile = seenSimilar.get(similarKey)
    if (!inFile) seenSimilar.set(similarKey, { line, name })
    const similar = near.get(similarKey) ?? []
    if (similar.length > 0 || inFile) {
      notes.unshift(...similar.map((c) => `Ähnlich wie „${c.name}“ im Verzeichnis.`), ...(inFile ? [`Ähnlich wie „${inFile.name}“ in Zeile ${inFile.line}.`] : []))
      const possible = similar.map(targetOf).filter((t) => t.fields.length > 0)
      const chosen = similar.find((c) => answer === `fill:${c.id}` && possible.some((t) => t.id === c.id))
      if (chosen) return fill(chosen, 'similar', { targets: possible })
      if (answer !== 'create') return row('similar', { targets: possible })
      batch.create.push({ ...fields, despiteSimilar: true })
      return row('similar', { action: 'create', targets: possible })
    }
    if (asks) {
      notes.unshift(`„${name}“ ist auch ein Spaltenname. Bitte wählen Sie, ob das ein Dienstleister ist.`)
      if (answer !== 'create') return row('new', { asks })
      batch.create.push(fields)
      return row('new', { asks, action: 'create' })
    }
    if (answer === 'skip') return row('new')
    batch.create.push(fields)
    return row('new', { action: 'create' })
  })
  const asks = (r: ContractorImportRow) => r.asks === true || r.kind === 'similar' || r.kind === 'fill' || (r.kind === 'repeated' && r.createAs !== undefined)
  const undecided = out.filter((r) => asks(r) && r.action === null && (answerOf(decisions, r.line) === undefined || (r.differs && answerOf(decisions, r.line) === 'fill'))).length
  return {
    header, headerLine: at > 0 ? all[at]?.line ?? null : null, notices, columns, problem: null, rows: out, batch,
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
