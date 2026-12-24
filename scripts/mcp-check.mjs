// Startet das fertige Installationspaket für KI-Programme (#1245) auf diesem System, wie ein KI-Programm es tut, ohne Mietfuchs:
// Der Adapter muss sich melden, seine eingebauten Werkzeuge nennen und verständlich sagen, dass Mietfuchs nicht läuft.
//
//   node scripts/mcp-check.mjs <Datei.mcpb>
//
// Läuft in release.yml unter Windows, macOS und Linux mit Node 20 (kleinste Fassung im Manifest) und 24. Deshalb ohne das SDK
// und ohne TypeScript; adm-zip kommt aus dem Server.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const file = process.argv[2]
if (!file) {
  console.error('Aufruf: node scripts/mcp-check.mjs <Datei.mcpb>')
  process.exit(1)
}
const AdmZip = createRequire(path.join(root, 'server', 'package.json'))('adm-zip')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-mcp-check-'))
new AdmZip(path.resolve(file)).extractAllTo(dir)
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'))

const child = spawn(process.execPath, manifest.server.mcp_config.args.map((/** @type {string} */ a) => a.replace('${__dirname}', dir)), {
  // Port 9 ist geschlossen: Es darf nichts antworten
  env: { ...process.env, MIETFUCHS_URL: 'http://127.0.0.1:9', MIETFUCHS_KEY: 'mietfuchs_pruefung' },
  stdio: ['pipe', 'pipe', 'inherit'],
})
/** @param {string} message @returns {never} */
function fail(message) {
  child.kill()
  console.error(`KI-Paket: ${message}`)
  process.exit(1)
}
const timer = setTimeout(() => fail('keine Antwort nach 60 Sekunden'), 60_000)
const lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]()
let id = 0
/** @param {string} method @param {object} params @returns {Promise<any>} */
async function request(method, params) {
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })}\n`)
  for (;;) {
    const { value, done } = await lines.next()
    if (done) fail('der Adapter hat sich beendet')
    const message = JSON.parse(value)
    if (message.id !== id) continue
    if (message.error) fail(`${method}: ${JSON.stringify(message.error)}`)
    return message.result
  }
}
const hello = await request('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'Prüfung', version: '1' } })
if (hello.serverInfo?.version !== manifest.version) fail(`meldet Fassung ${hello.serverInfo?.version} statt ${manifest.version}`)
child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
const { tools } = await request('tools/list', {})
if (tools.length !== manifest.tools.length || tools.some((/** @type {any} */ t) => t.annotations?.readOnlyHint !== true)) fail(`nennt ${tools.length} Werkzeuge statt ${manifest.tools.length}, alle nur lesend`)
const answer = await request('tools/call', { name: 'list_properties', arguments: {} })
if (answer.isError !== true || !/antwortet kein Mietfuchs/.test(answer.content[0].text)) fail(`unerwartete Antwort ohne Mietfuchs: ${JSON.stringify(answer)}`)

// Schließt das KI-Programm die Verbindung, endet der Adapter von selbst
const exited = new Promise((resolve) => child.once('exit', resolve))
child.stdin.end()
const code = await exited
clearTimeout(timer)
if (code !== 0) fail(`beendet sich mit ${code}`)
fs.rmSync(dir, { recursive: true, force: true })
console.log(`KI-Paket ${manifest.version}: ${tools.length} Werkzeuge, startet mit Node ${process.version} unter ${process.platform} ${process.arch}`)
