// Ein Lauf mit eingesetztem Fehler (#1340, scripts/kern-fangquote.mjs startet ihn mit `--import faultHook.mjs`): liest
// die Kennungen der Eingaben von der Standardeingabe (JSON-Liste), rechnet sie der Reihe nach und hört bei der ersten
// auf, an der der Kern von heute vom festgehaltenen Stand abweicht. Vor jeder Eingabe eine Zeile `@Kennung`, damit der
// Aufrufer sieht, woran ein Lauf hängt; am Ende eine Zeile `=` mit dem Ergebnis als JSON.
import fs from 'node:fs'
import { openInputs } from './kernelFaultRun.ts'

const say = (line: string): void => { fs.writeSync(1, `${line}\n`) }
const wanted = JSON.parse(fs.readFileSync(0, 'utf8')) as string[]
let inputs: Awaited<ReturnType<typeof openInputs>>
try {
  inputs = await openInputs()
} catch (e) {
  // Ungültiger Quelltext ist kein Fund; alles andere beim Laden schon (der Kern lässt sich mit dem Fehler nicht starten).
  say(`=${JSON.stringify(e instanceof SyntaxError ? { invalid: String(e.message) } : { by: 'laden', how: e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 200) : String(e), ran: 0 })}`)
  process.exit(0)
}
let ran = 0
for (const id of wanted) {
  say(`@${id}`)
  ran++
  let differs: boolean
  let how = 'abweichung'
  try { differs = inputs.differs(id) } catch (e) { differs = true; how = e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 200) : String(e) }
  if (differs) { say(`=${JSON.stringify({ by: id, how, ran })}`); process.exit(0) }
}
say(`=${JSON.stringify({ by: null, ran })}`)
