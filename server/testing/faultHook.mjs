// Setzt beim Laden einen Fehler in ein Modul des Rechenkerns ein (#1340, scripts/kern-fangquote.mjs): Die Datei auf der
// Platte bleibt unverändert, mehrere Läufe nebeneinander stören sich nicht. Der Fehler steht in `KERN_FEHLER` als JSON
// `{ file, start, end, was, text }`; steht an der Stelle nicht `was`, bricht das Laden ab (der Quelltext hat sich geändert).
import { registerHooks } from 'node:module'

const fault = JSON.parse(process.env.KERN_FEHLER ?? 'null')
if (fault !== null) {
  let applied = false
  registerHooks({
    load(url, context, nextLoad) {
      const result = nextLoad(url, context)
      if (!url.endsWith(`/server/src/${fault.file}`)) return result
      const source = String(result.source)
      // Das Abstreifen der Typen ersetzt sie durch Leerraum; die Stellen gelten vorher wie nachher.
      if (source.slice(fault.start, fault.end) !== fault.was && fault.was !== undefined) throw new Error(`KERN_FEHLER passt nicht: An ${fault.file}:${fault.start} steht „${source.slice(fault.start, fault.end)}“, erwartet „${fault.was}“.`)
      applied = true
      return { ...result, source: source.slice(0, fault.start) + fault.text + source.slice(fault.end) }
    },
  })
  process.on('exit', () => { if (!applied) process.stderr.write(`KERN_FEHLER: ${fault.file} wurde nicht geladen.\n`) })
}
