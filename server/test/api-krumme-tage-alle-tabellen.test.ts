// Krumme Tage in jeder Tabelle (#1343, #1374): **Keine lesende Route antwortet mit einem Serverfehler, weil irgendwo im
// Bestand ein Tag steht, der keiner ist.** Die Listen fragen mit dem Bestand, wie er gespeichert ist; seit die
// Zeitlogik bei einem unlesbaren Tag wirft (shared/time), wird aus jeder Stelle, die ihn ungelesen weiterrechnet, ein 500.
//
// Der Test leitet beides ab, damit Neues von selbst mitgeprüft wird:
// - **die Datumsspalten aus dem Schema** der Datenbank (Name der Spalte, dazu jede Spalte, in der ein Tag oder Monat steht),
// - **die Routen aus dem Quelltext** von index.ts (jedes `app.get('/api/…')`).
// Der Bestand entsteht über die API (Haus mit Heizanlage und eigener Heizperiode, abgeschlossene Abrechnung, Versand je
// Mieter, Einwendung, Ausstattung, Arbeiten, Erinnerung, Schaden, Forderung, Raten, Kaution, Darlehen); Tabellen, die
// danach noch leer sind, bekommen eine Zeile unmittelbar in die Datenbank. Was leer bleibt, steht namentlich in `EMPTY`.
//
// Je Tabelle und je Gift ('' , '2025-07', '2025-13-01') werden alle ihre Datumsspalten in allen Zeilen gesetzt (was die
// Datenbank ablehnt, entfällt), dann jede Route gefragt, die vorher geantwortet hat. `KRUMM_JE_SPALTE=1` setzt jede
// Spalte einzeln, um einen Befund einzugrenzen (dauert ein Vielfaches).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { databaseFile } from '../src/db/open.ts'
import { withEnv, type Server } from '../testing/api.ts'
import { house, json, ok, post, separatePlant } from '../testing/dispatchHouse.ts'

const POISONS = ['', '2025-07', '2025-13-01'] as const
const DAY_NAME = /(^|_)(on|date|from|to|start|end|since|until|at|month)$/
// Keine Daten des Bestands, oder ein Schlüssel statt eines Tages
const NOT_STOCK = /^(__|sqlite_|change_|journal|serial)/
const NOT_A_DAY = new Set(['cost_items.period', 'closed_settlements.period', 'closed_settlement_history.period'])

type Row = Record<string, unknown>
const sql = <T>(s: Server, run: (db: DatabaseSync) => T): T => {
  const db = new DatabaseSync(databaseFile(s.dataDir))
  try { db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON'); return run(db) } finally { db.close() }
}
const tablesOf = (db: DatabaseSync): { name: string; sql: string }[] =>
  (db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table'").all() as { name: string; sql: string }[]).filter((t) => !NOT_STOCK.test(t.name))
const count = (db: DatabaseSync, t: string): number => (db.prepare(`SELECT count(*) AS n FROM "${t}"`).get() as { n: number }).n
const columnsOf = (db: DatabaseSync, t: string) => (db.prepare(`PRAGMA table_xinfo("${t}")`).all() as { name: string; type: string; notnull: number; dflt_value: unknown; pk: number; hidden: number }[]).filter((c) => c.hidden === 0)
const isText = (c: { type: string }): boolean => c.type === '' || /text/i.test(c.type)

// Eine Zeile für eine leere Tabelle: Pflichtspalten und Datumsspalten, Fremdschlüssel auf eine vorhandene Zeile, Werte
// nach den Prüfbedingungen der Tabelle (Auswahl, Muster, JSON, Länge, Bereich). Lehnt die Datenbank die Zeile mit den
// freiwilligen Datumsspalten ab (eine Bedingung über mehrere Spalten), kommt sie ohne sie.
function fillEmptyTables(db: DatabaseSync): string[] {
  const failed = new Set<string>()
  const valueOf = (t: string, ddl: string, c: { name: string; type: string; pk: number }, fks: { from: string; to: string | null; table: string }[]): unknown => {
    const fk = fks.find((f) => f.from === c.name)
    if (fk) return (db.prepare(`SELECT "${fk.to ?? 'id'}" AS v FROM "${fk.table}" LIMIT 1`).get() as { v: unknown } | undefined)?.v
    if (FIXED[t]?.[c.name] !== undefined) return FIXED[t][c.name]
    const first = /'([^']*)'|(-?\d+)/.exec(new RegExp(`"${c.name}" IN \\(([^)]*)\\)`).exec(ddl)?.[1] ?? '')
    if (first) return first[1] ?? Number(first[2])
    const glob = new RegExp(`"${c.name}" GLOB '([^']*)'`).exec(ddl)?.[1]
    if (glob) { const digits = [...'20250615']; return glob.replace(/\[0-9\]/g, () => digits.shift() ?? '0') }
    if (ddl.includes(`json_valid("${c.name}")`)) return '{}'
    const length = new RegExp(`length\\("${c.name}"\\) = (\\d+)`).exec(ddl)?.[1]
    if (length) return 'a'.repeat(Number(length))
    const from = new RegExp(`"${c.name}" BETWEEN (\\d+) AND`).exec(ddl)?.[1]
    if (from) return Number(from)
    if (/int|real/i.test(c.type)) return 1
    if (/month$|period$/.test(c.name)) return '2025-06'
    if (DAY_NAME.test(c.name)) return '2025-06-15'
    return c.pk > 0 ? `x-${t}` : 'x'
  }
  for (let progress = true; progress;) {
    progress = false
    for (const { name: t, sql: ddl } of tablesOf(db)) {
      if (count(db, t) > 0 || t in KEEP_EMPTY) continue
      const fks = db.prepare(`PRAGMA foreign_key_list("${t}")`).all() as { from: string; to: string | null; table: string }[]
      const columns = columnsOf(db, t)
      const required = columns.filter((c) => (c.notnull === 1 && c.dflt_value === null) || c.pk > 0 || FIXED[t]?.[c.name] !== undefined)
      const dated = columns.filter((c) => !required.includes(c) && isText(c) && DAY_NAME.test(c.name))
      failed.add(t)
      for (const need of [[...required, ...dated], required]) {
        const values = need.map((c) => valueOf(t, ddl, c, fks))
        if (values.includes(undefined)) break
        try {
          db.prepare(`INSERT INTO "${t}" (${need.map((c) => `"${c.name}"`).join(', ')}) VALUES (${need.map(() => '?').join(', ')})`).run(...(values as (string | number)[]))
          progress = true
          failed.delete(t)
          break
        } catch { /* nächster Versuch */ }
      }
    }
  }
  return [...failed].sort()
}

// Die Datumsspalten einer Tabelle: nach dem Namen, und jede Textspalte, in der ein Tag oder Monat steht.
function dayColumns(db: DatabaseSync, t: string): string[] {
  return columnsOf(db, t).filter((c) => isText(c) && c.pk === 0 && !NOT_A_DAY.has(`${t}.${c.name}`)).filter((c) => {
    if (DAY_NAME.test(c.name)) return true
    return (db.prepare(`SELECT count(*) AS n FROM "${t}" WHERE "${c.name}" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' OR "${c.name}" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'`).get() as { n: number }).n > 0
  }).map((c) => c.name)
}

// Jede GET-Route aus index.ts, die Platzhalter mit dem Bestand gefüllt. Was sich nicht füllen lässt, fällt weg.
function routesOf(ids: Record<string, string | undefined>): string[] {
  const source = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/index.ts'), 'utf8')
  const found = [...new Set([...source.matchAll(/app\.get\(['`](\/api\/[^'`]+)['`]/g)].map((m) => m[1] as string))]
  // Was eine Route an Angaben verlangt, bekommt jede mit; die übrigen übergehen es.
  const q = `?property=${ids.property}&format=json&scope=property&from=2025-01&q=a&tenancyId=${ids.tenancies}&tenancy=${ids.tenancies}`
  const out: string[] = []
  for (const route of found) {
    if (/\/api\/(backup|restore|update|events|export|ai\/|auth|health)/.test(route)) continue
    const owner = /^\/api\/([a-zA-Z-]+)/.exec(route)?.[1] ?? ''
    const heating = owner === 'heating-settlement' || owner === 'heating-plants'
    const fill = (period: string): string | null => {
      let missing = false
      const path = route.replace(/:([a-zA-Z]+)/g, (_, name: string) => {
        const value = name === 'period' ? period : name === 'year' ? '2025' : name === 'plant' ? ids.plant : name === 'tenancyId' ? ids.tenancies : name === 'id' ? ids[owner] : undefined
        if (value === undefined) missing = true
        return value ?? ''
      })
      return missing ? null : path
    }
    for (const period of heating ? ['2025-05', '2026-05'] : ['2025', '2024']) {
      const filled = fill(period)
      if (filled === null) break
      out.push(`${filled}${q}&year=2025${heating ? `&period=${period}` : ''}`)
      if (!route.includes(':period') && !route.includes(':year')) break
    }
  }
  return [...new Set(out)]
}

test('krumme Tage in jeder Tabelle: keine lesende Route antwortet mit einem Serverfehler', { timeout: 900_000 }, () => withEnv({ NKA_TEST_TODAY: '2026-11-20' }, async (s) => {
  // ---------- Bestand über die API ----------
  const { a, b, eg, propertyId } = await house(s)
  const plant = await separatePlant(s)
  // Abschließen, öffnen, wieder abschließen: So gibt es die geltende und eine frühere Fassung, beim Objekt wie bei der Anlage.
  const heating = `/api/heating-settlement/${plant.id}/2025-05`
  for (const url of ['/api/settlement/2025', heating]) {
    await ok(await json(s, 'POST', `${url}/close`, { sentAt: '2026-06-20' }), 201)
    await post(s, `${url}/objections`, { tenancyId: a.id, receivedOn: '2026-07-01', status: 'open', note: 'Müll' })
    await ok(await json(s, 'DELETE', `${url}/close`))
    await ok(await json(s, 'POST', `${url}/close`, { sentAt: '2026-08-20' }), 201)
    await ok(await json(s, 'PUT', `${url}/dispatch/${b.id}`, { ownDate: true, sentAt: '2026-09-01' }))
    await post(s, `${url}/objections`, { tenancyId: a.id, receivedOn: '2026-09-10', status: 'open', note: 'Hauswart' })
  }
  const equipment = await post<{ id: string }>(s, '/api/equipment', { unitId: eg.id, kind: 'smokeAlarm', quantity: 3, installedOn: '2024-03-01' })
  const work = await post<{ id: string }>(s, '/api/works', { equipmentId: equipment.id, kind: 'inspection', dutyKey: 'smokeAlarm.inspection', doneOn: '2026-10-20', contractor: 'Elektro Muster' })
  await post(s, '/api/custom-reminders', { allProperties: true, title: 'Versicherung prüfen', dueOn: '2027-06-30', repeatMonths: 12, note: null })
  await post(s, '/api/damages', { unitId: eg.id, tenancyId: a.id, title: 'Brandfleck', noticedOn: '2026-05-02' })
  const claim = await post<{ id: string }>(s, '/api/tenant-claims', { tenancyId: a.id, kind: 'damage', date: '2026-01-10', amountCents: 18000, reason: 'Tür ersetzt' })
  await post(s, '/api/installment-plans', { tenancyId: a.id, subject: 'claim', designation: `forderung:${claim.id}`, agreedOn: '2026-10-15', rates: [{ dueOn: '2026-11-01', cents: 9000 }, { dueOn: '2026-12-01', cents: 9000 }] })
  await post(s, '/api/deposit-entries', { tenancyId: a.id, kind: 'received', date: '2025-01-01', amountCents: 120000 })
  await post(s, '/api/loans', { label: 'Hausbank', amountCents: 10_000_000, paidOutOn: '2019-04-01', firstPaymentOn: '2019-05-31', splits: [{ validFrom: null, parts: [{ propertyId, unitId: null, amountCents: 10_000_000 }] }] })
  await post(s, '/api/payments', { tenancyId: a.id, date: '2025-07-03', amountCents: 55000 })
  const meter = await post<{ id: string }>(s, '/api/meters', { unitId: eg.id, type: 'kaltwasser', name: 'KW', installedOn: '2024-05-01' })
  for (const [date, value] of [['2024-12-31', 0], ['2025-12-31', 9]] as const) await post(s, '/api/readings', { meterId: meter.id, date, value })

  // ---------- leere Tabellen füllen, Spalten und Routen ableiten ----------
  // Leer bleiben darf nur, was keine Datumsspalte trägt, oder was in `EMPTY` steht.
  const empty = sql(s, (db) => fillEmptyTables(db).filter((t) => columnsOf(db, t).some((c) => isText(c) && DAY_NAME.test(c.name))))
  const ids: Record<string, string | undefined> = { property: propertyId, properties: propertyId, tenancies: a.id, units: eg.id, plant: plant.id, 'heating-plants': plant.id, works: work.id, equipment: equipment.id }
  for (const [owner, table] of [['documents', 'documents'], ['assessments', 'assessments'], ['costItems', 'cost_items'], ['installment-plans', 'installment_plans'], ['journal', 'change_groups']] as const) {
    ids[owner] = sql(s, (db) => (db.prepare(`SELECT id AS v FROM "${table}" LIMIT 1`).get() as { v: string | number } | undefined)?.v)?.toString()
  }
  const get = async (route: string): Promise<{ status: number; text: string }> => {
    const res = await fetch(`${s.base}${route}`, { signal: AbortSignal.timeout(120_000) })
    return { status: res.status, text: (await res.text()).slice(0, 200) }
  }
  const ask = async (routes: readonly string[]): Promise<{ route: string; status: number; text: string }[]> => {
    const out: { route: string; status: number; text: string }[] = []
    for (let i = 0; i < routes.length; i += 12) out.push(...await Promise.all(routes.slice(i, i + 12).map(async (route) => ({ route, ...(await get(route)) }))))
    return out
  }
  const all = routesOf(ids)
  const baseline = await ask(all)
  const live = baseline.filter((r) => r.status === 200).map((r) => r.route)
  if (process.env.KRUMM_ZEIGEN) console.log(`Routen ${all.length}, davon 200: ${live.length}; nicht 200:\n${baseline.filter((r) => r.status !== 200).map((r) => `  ${r.status} ${r.route} ${r.text.slice(0, 90)}`).join('\n')}\nleer: ${empty.join(', ')}`)
  assert.deepEqual(baseline.filter((r) => r.status >= 500).map((r) => `${r.route}: ${r.text}`), [], 'schon der gefüllte Bestand ergibt einen Serverfehler')
  assert.ok(live.length >= MIN_LIVE, `nur ${live.length} Routen antworten auf den gefüllten Bestand`)
  assert.deepEqual(empty, EMPTY, 'Tabellen, die leer bleiben: füllen oder mit Grund eintragen')

  // ---------- Gifte ----------
  const findings: string[] = []
  let poisoned = 0
  const targets = sql(s, (db) => tablesOf(db).filter((t) => count(db, t.name) > 0).map((t) => ({ table: t.name, columns: dayColumns(db, t.name) })).filter((t) => t.columns.length > 0))
  // Je Durchgang einige Tabellen zusammen (die Mietverhältnisse für sich: ohne Einzug antwortet fast jede Route mit 409
  // und käme an den übrigen Giften nicht vorbei); `KRUMM_JE_SPALTE=1` nimmt jede Spalte einzeln.
  type Target = { table: string; columns: string[] }
  const alone = (t: Target): boolean => t.table === 'tenancies'
  const rest = targets.filter((t) => !alone(t))
  const groups: Target[][] = process.env.KRUMM_JE_SPALTE ? targets.flatMap((t) => t.columns.map((c) => [{ table: t.table, columns: [c] }]))
    : [...targets.filter(alone).map((t) => [t]), ...Array.from({ length: Math.ceil(rest.length / TABLES_AT_ONCE) }, (_, i) => rest.slice(i * TABLES_AT_ONCE, (i + 1) * TABLES_AT_ONCE))]
  for (const group of groups) {
    const before = sql(s, (db) => group.map(({ table, columns }) => db.prepare(`SELECT rowid AS rid, ${columns.map((c) => `"${c}"`).join(', ')} FROM "${table}"`).all() as Row[]))
    for (const poison of POISONS) {
      // Jede Spalte für sich, damit eine Prüfbedingung der Datenbank nur ihre Spalte auslässt
      const set = sql(s, (db) => group.flatMap(({ table, columns }) => columns.filter((c) => { try { db.prepare(`UPDATE "${table}" SET "${c}" = ?`).run(poison); return true } catch { return false } }).map((c) => `${table}.${c}`)))
      if (set.length > 0) {
        poisoned += set.length
        for (const r of await ask(live)) {
          if (r.status >= 500 && !KNOWN.some((k) => group.some((t) => t.table === k.table) && r.route.startsWith(k.route))) findings.push(`${set.join(', ')} = „${poison}“: ${r.route.replace(/\?property=.*$/, '')} ${r.status} ${r.text}`)
        }
      }
      sql(s, (db) => group.forEach(({ table, columns }, i) => { for (const row of before[i] ?? []) for (const c of columns) db.prepare(`UPDATE "${table}" SET "${c}" = ? WHERE rowid = ?`).run(row[c] as string | null, row.rid as number) }))
    }
  }
  if (process.env.KRUMM_ZEIGEN) console.log(`vergiftet: ${poisoned} Spalten in ${groups.length} Gruppen`)
  assert.deepEqual(findings, [])
  assert.ok(poisoned >= MIN_POISONED, `nur ${poisoned} Spalten vergiftet`)
  // Danach antwortet wieder alles wie vorher: Die Gifte sind zurückgenommen, nichts ist hängen geblieben.
  assert.deepEqual((await ask(live)).filter((r) => r.status !== 200).map((r) => r.route), [])
}))

// Untergrenzen, damit der Test nicht still zusammenschrumpft
const MIN_LIVE = 115
const MIN_POISONED = 150
const TABLES_AT_ONCE = 4
// Serverfehler, die es schon vor der Umstellung auf shared/time gab und die ein eigenes Thema sind
const KNOWN: readonly { table: string; route: string; why: string }[] = [
  { table: 'loan_terms', route: '/api/property-return', why: 'die Zinsschätzung eines Darlehens rechnet mit dem Beginn einer Kondition, wie er gespeichert ist („Invalid time value“ bei „2025-13-01“); eine Kondition wegzulassen änderte die Zinsen still' },
]
// Tabellen, die keine erfundene Zeile bekommen, mit Grund. Ihre Datumsspalten prüft dieser Test nicht.
const KEEP_EMPTY: Readonly<Record<string, string>> = {
  period_changes: 'Wechsel des Abrechnungszeitraums',
  heating_period_changes: 'Wechsel der Heizperiode',
  supplementary_settlements: 'braucht den festgeschriebenen Stand einer Nachberechnung; eine erfundene Zeile lässt jede Abrechnung scheitern',
}
// Was sich aus den Prüfbedingungen nicht ablesen lässt
const FIXED: Readonly<Record<string, Readonly<Record<string, string | number>>>> = {
  bank_accounts: { other_id: 'Konto 1' },
}
// Tabellen ohne Zeile, mit Grund
const EMPTY: string[] = []
