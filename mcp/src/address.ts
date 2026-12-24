// Die Adresse von Mietfuchs, wie der Nutzer sie einträgt. Reine Funktion, ohne Netz.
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

const HINT = 'Tragen Sie die Adresse ein, die im Browser steht, wenn Mietfuchs offen ist, zum Beispiel http://localhost:3001.'

// Nur Protokoll, Name und Port zählen: Aus der Adresszeile oder mit „Adresse kopieren“ kommt oft noch ein Pfad mit
export function parseAddress(given: string): URL {
  const text = given.trim()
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
