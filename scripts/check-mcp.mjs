// Typprüfung und Tests des MCP-Adapters (#1245): `node scripts/check-mcp.mjs types|tests`, Teil von `npm run typecheck` und
// `npm test`. Wie desktop/ installiert `npm install` den Ordner mcp/ nicht mit, denn das offizielle SDK braucht nur der
// Adapter. Fehlt die Installation, sagt die Prüfung das und überspringt ihn; in der CI (CI gesetzt) ist das ein Fehler.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const mode = process.argv[2]
if (mode !== 'types' && mode !== 'tests') {
  console.error('Aufruf: node scripts/check-mcp.mjs types|tests')
  process.exit(1)
}
if (!fs.existsSync(path.join(root, 'mcp', 'node_modules', '@modelcontextprotocol', 'client'))) {
  const message = 'MCP-Adapter (mcp/) nicht installiert, Prüfung übersprungen. Nachholen mit: npm --prefix mcp install'
  if (process.env.CI) {
    console.error(message)
    process.exit(1)
  }
  console.log(message)
  process.exit(0)
}
const args = mode === 'types'
  ? [path.join(root, 'server', 'node_modules', 'typescript', 'bin', 'tsc'), '-p', path.join(root, 'mcp')]
  : ['--test']
const { status } = spawnSync(process.execPath, args, { cwd: path.join(root, 'mcp'), stdio: 'inherit' })
process.exit(status ?? 1)
