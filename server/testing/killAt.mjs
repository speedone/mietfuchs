// Beendet den Server hart (SIGKILL) unmittelbar vor der n-ten Handlung, wie ein Absturz an genau dieser Stelle. Geladen mit
// `--import`. Gezählt wird erst, wenn die Datei `NKA_KILL_LOG` da ist: jede Änderung an einer Datei im Datenordner, die zur
// Datenbank oder zu einem Vermerk gehört, und jede schreibende Anweisung. Jede Handlung steht danach in dieser Datei.
//
// Mit `NKA_KILL_SNAP` stirbt er nicht, sondern legt vor jeder Handlung eine Kopie des Datenordners unter ihrer Nummer ab: Das
// ist, was ein Absturz dort hinterließe, und ein einziger Lauf liefert alle Stellen. `NKA_KILL_HOLD` (Muster gegen
// „Handlung Dateiname“) hält Dateien fest wie ein Virenscanner unter Windows. `NKA_KILL_ANSWER` (Muster gegen „POST /pfad“)
// beendet ihn im selben Atemzug, in dem die Antwort auf diese Anfrage hinausgeht: Der Nutzer hat sie, der Server tut nichts mehr.
import fs from 'node:fs'
import { ServerResponse } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { syncBuiltinESMExports } from 'node:module'
import path from 'node:path'

const log = String(process.env.NKA_KILL_LOG)
const at = Number(process.env.NKA_KILL_AT)
const snap = process.env.NKA_KILL_SNAP
const hold = process.env.NKA_KILL_HOLD ? new RegExp(process.env.NKA_KILL_HOLD) : null
const dataDir = String(process.env.NKA_DATA_DIR)
const { appendFileSync, cpSync, existsSync } = fs
let count = 0
let migrating = 0
// Eine frische Datenbank entsteht über Hunderte Anweisungen, von ihnen genügt eine Kopie alle 400. Die Zeile mit `folder_id`
// räumt jeder Schreibvorgang auf.
/** @param {string} what */
const worthKeeping = (what) => !what.includes('folder_id') && (!/`|__drizzle|^commit/i.test(what) || migrating++ % 400 === 200)
/** @param {string} what */
const step = (what) => {
  if (!existsSync(log)) return
  count++
  appendFileSync(log, `${what}\n`)
  if (snap && worthKeeping(what)) cpSync(dataDir, path.join(snap, String(count)), { recursive: true, preserveTimestamps: true })
  if (count === at) process.kill(process.pid, 'SIGKILL')
}
/** @type {any} */
const target = fs
for (const name of ['renameSync', 'rmSync', 'copyFileSync', 'utimesSync', 'writeFileSync', 'openSync']) {
  const original = target[name]
  target[name] = (/** @type {any[]} */ ...args) => {
    const files = args.filter((a) => typeof a === 'string').map((a) => path.basename(a))
    if (hold?.test(`${name} ${files[0]}`) && existsSync(args[0])) throw Object.assign(new Error(`EBUSY: resource busy or locked, '${args[0]}'`), { code: 'EBUSY', syscall: name })
    // Was nichts ändert, zählt nicht: Davor zu enden ist dasselbe wie davor oder danach
    const writes = name === 'openSync' ? /[wa]/.test(String(args[1])) : name !== 'rmSync' || existsSync(args[0])
    if (writes && files.some((f) => /^(mietfuchs\.sqlite|einspielen|db\.json|gesperrt|sicherung-vor|update-ang)/.test(f))) step(`${name} ${files.join(' ')}`)
    return original(...args)
  }
}
syncBuiltinESMExports()
const { exec, prepare } = DatabaseSync.prototype
// Einzelne Anweisungen schreiben sich selbst fest, deshalb zählt jede, die etwas ändert
/** @param {string} sql */
const commits = (sql) => { if (/^\s*(commit|insert|update|delete)\b/i.test(sql)) step(sql.trim().slice(0, 40).replace(/\s+/g, ' ')) }
DatabaseSync.prototype.exec = function (sql) { commits(sql); return exec.call(this, sql) }
DatabaseSync.prototype.prepare = function (sql, ...rest) { commits(sql); return prepare.call(this, sql, ...rest) }
if (process.env.NKA_KILL_ANSWER) {
  const answer = new RegExp(process.env.NKA_KILL_ANSWER)
  const { end } = ServerResponse.prototype
  /** @type {any} */
  const response = ServerResponse.prototype
  response.end = function (/** @type {any[]} */ ...args) {
    const sent = Reflect.apply(end, this, args)
    if (answer.test(`${this.req.method} ${/** @type {any} */ (this.req).originalUrl ?? this.req.url}`)) process.kill(process.pid, 'SIGKILL')
    return sent
  }
}
