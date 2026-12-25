// Sucht zu einem eingesetzten Fehler eine Eingabe, an der er auffällt (#1340, scripts/kern-fangquote.mjs --suchen, mit
// `--import faultHook.mjs`): Die Aufrufe, die seine Zeile erreichen, werden abgewandelt, bis der Kern mit Fehler etwas
// anderes ergibt als der festgehaltene Stand. Weil der Kern ohne Fehler dort dasselbe ergibt wie der Stand, zeigt die
// Abweichung den Fehler: Sein Ergebnis steht bei dieser Eingabe in der Ausgabe.
//
// Bevorzugt werden Abwandlungen, die nur Werte ändern (Beträge, Tage, Mengen, Listen), damit die Eingabe ein Bestand
// bleibt, wie er vorkommen kann; erst die zweite Hälfte der Zeit lässt auch Felder weg oder tauscht Kennwörter.
//
// Standardeingabe: JSON `{ ids, known, seconds, seed }` (`known`: schon gefundene Aufrufe, die zuerst probiert werden).
// Ausgabe: eine Zeile `=` mit `{ line }` (der Aufruf, kodiert), `{ known: k }` oder `{}`.
import fs from 'node:fs'
import { openInputs } from './kernelFaultRun.ts'
import { collectDonors, mutateArgs, rngOf } from './kernelMutate.ts'

const say = (value: unknown): never => { fs.writeSync(1, `=${JSON.stringify(value)}\n`); process.exit(0) }
const job = JSON.parse(fs.readFileSync(0, 'utf8')) as { ids: string[], known: string[], seconds: number, seed: number }
const inputs = await openInputs().catch((e: unknown) => say({ failed: String(e).slice(0, 200) }))
const { driver } = inputs
job.known.forEach((line, k) => { try { if (inputs.callDiffers(driver.decodeCall(line))) say({ known: k }) } catch { say({ known: k }) } })
const bases = job.ids.flatMap((id) => { const call = inputs.callOf(id); return call === null ? [] : [call] })
if (bases.length === 0) say({})
const donors = collectDonors(bases.slice(0, 400).map((call) => call.args))
const started = Date.now()
for (let i = 0; Date.now() - started < job.seconds * 1000; i++) {
  const rnd = rngOf(job.seed * 1_000_003 + i)
  const base = bases[Math.floor(rnd() * bases.length)]
  if (base === undefined) break
  const plainOnly = Date.now() - started < job.seconds * 500
  let mutated = mutateArgs(base.args, rnd, donors)
  for (let tries = 0; plainOnly && !mutated.plain && tries < 6; tries++) mutated = mutateArgs(base.args, rnd, donors)
  if (mutated.changes.length === 0 || (plainOnly && !mutated.plain)) continue
  const call = { ...base, args: mutated.args }
  let differs: boolean
  try { differs = inputs.callDiffers(call) } catch { differs = true }
  if (differs) say({ line: driver.encodeCall(call), tries: i + 1, plain: mutated.plain, changes: mutated.changes })
}
say({})
