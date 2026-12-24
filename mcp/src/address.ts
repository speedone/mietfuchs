// Die Adresse von Mietfuchs, wie der Nutzer sie einträgt. Reine Funktionen, ohne Netz.
import type { LookupAddress, LookupAllOptions } from 'node:dns'
import net from 'node:net'

// Ein Satz für den Nutzer. `logged` steht im Protokoll des KI-Programms: nie etwas, das Mietfuchs geantwortet hat.
export class Problem extends Error {
  logged: string
  constructor(message: string, logged = message) {
    super(message)
    this.logged = logged
  }
}

// Ohne HTTPS ginge der Schlüssel lesbar durchs Netz: im eigenen erlaubt, ins Internet nie
const HOME_NAMES = /^[^.]+$|\.(?:local|lan|home|internal|localhost|fritz\.box|home\.arpa)$/
const homeAddresses = new net.BlockList()
for (const [address, prefix] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16], ['100.64.0.0', 10]] as const) homeAddresses.addSubnet(address, prefix, 'ipv4')
for (const [address, prefix] of [['::1', 128], ['fc00::', 7], ['fe80::', 10]] as const) homeAddresses.addSubnet(address, prefix, 'ipv6')

const atHome = (host: string): boolean => {
  const family = net.isIP(host)
  return family === 0 ? HOME_NAMES.test(host) : homeAddresses.check(host, family === 4 ? 'ipv4' : 'ipv6')
}

// Kein Beispiel mit Port: Programmfenster, Docker und Programmdatei haben verschiedene, und die Karte kennt den richtigen
export const HINT = 'Sie steht in Mietfuchs unter „Einstellungen → Zugang & Geräte“ in der Karte „Zugänge für andere Programme“, Knopf „Adresse kopieren“.'

// Nur Protokoll, Name und Port zählen: Aus der Adresszeile oder mit „Adresse kopieren“ kommt oft noch ein Pfad mit
export function parseAddress(given: string): URL {
  const text = given.trim()
  if (!text) throw new Problem(`Es ist keine Adresse eingetragen. ${HINT}`)
  // Ohne diese Prüfung gälte der Schlüssel als Rechnername und stünde in Meldung, Protokoll und Namensauflösung
  if (/mietfuchs_/i.test(text)) throw new Problem(`Im Feld für die Adresse steht der Schlüssel. Tragen Sie dort die Adresse ein und den Schlüssel in sein eigenes Feld. ${HINT}`)
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`)
  } catch {
    throw new Problem(`Die Adresse von Mietfuchs ist ungültig. ${HINT}`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Problem(`Die Adresse von Mietfuchs beginnt mit http:// oder https://. ${HINT}`)
  if (url.username || url.password) throw new Problem(`Die Adresse von Mietfuchs darf keine Zugangsdaten enthalten. ${HINT}`)
  if (url.protocol === 'http:' && !atHome(url.hostname.toLowerCase().replace(/^\[|\]$|\.$/g, ''))) {
    throw new Problem('Ohne HTTPS ginge der Schlüssel lesbar durchs Internet. Erlaubt sind http://localhost, Adressen im eigenen Netz und Adressen mit https://.')
  }
  return new URL(url.origin)
}

// Ein Name wie nas.fritz.box ist nur im eigenen Netz zu Hause, anderswo kann er ins Internet führen. Ohne HTTPS zählen deshalb
// nur gefundene Adressen aus dem eigenen Netz; die übrigen fallen weg, denn im Heimnetz nennt der Router oft auch die
// öffentliche IPv6-Adresse desselben Geräts.
export type Resolve = (host: string, options: LookupAllOptions, done: (err: NodeJS.ErrnoException | null, found: LookupAddress[]) => void) => void
const lookupWith = (resolve: Resolve, allowed: (address: string) => boolean): net.LookupFunction => (host, options, done) => resolve(host, { ...options, all: true }, (err, found) => {
  if (err) return done(err, [])
  const own = found.filter(({ address }) => allowed(withoutZone(address)))
  const [first] = own
  if (!first) return done(new Problem(`Der Name ${host} führt zu einer Adresse außerhalb Ihres Netzes. Ohne HTTPS ginge der Schlüssel lesbar durchs Internet, deshalb wurde er nicht gesendet.`), [])
  if (options.all) done(null, own)
  else done(null, first.address, first.family)
})
export const homeOnly = (resolve: Resolve): net.LookupFunction => lookupWith(resolve, atHome)
export const withoutZone = (address: string): string => address.replace(/%.*$/, '')

// Schließt die Gegenstelle nach der Begrüßung die Verbindung, etwa ein Proxy, braucht die Abfrage eine neue. Führt der Name
// inzwischen woandershin, bekäme ein fremdes Gerät den Schlüssel: `hold` legt deshalb die Adresse fest, die geantwortet hat.
export function steadyLookup(resolve: Resolve, secure: boolean): { lookup: net.LookupFunction, hold: (remote: string | undefined) => boolean } {
  let found: LookupAddress[] = []
  let held: LookupAddress | undefined
  const once: Resolve = (host, options, done) => (held ? done(null, [held]) : resolve(host, options, (err, list) => {
    found = err ? [] : list
    done(err, list)
  }))
  return {
    lookup: lookupWith(once, secure ? () => true : atHome),
    hold: (remote) => {
      held = found.find(({ address }) => remote !== undefined && withoutZone(address) === withoutZone(remote))
      // Ohne Auflösung steht in der Adresse schon eine Zahl
      return held !== undefined || found.length === 0
    },
  }
}
