// Die Angaben zu einem Beleg im Belegordner (#170), soweit sie sich aus der Datei selbst ergeben.
//
// **Das ist der Rückfall, nicht der Regelfall.** Seit #170 hält die Tabelle `uploads` zu jedem
// neu hochgeladenen Beleg Originalname, Art, Hochladezeit und Prüfsumme fest. Zu allem, was davor
// hochgeladen wurde, und zu jedem Beleg aus einem Backup einer älteren Version weiß die Datenbank
// aber nichts, und diese Belege sollen im Belegordner trotzdem vollständig dastehen. Was hier aus
// der Datei gelesen wird, ist deshalb dasselbe, was die Tabelle trüge.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import type { UploadInfo } from '../../shared/types.ts'

// Hochgeladene Belege heißen `<Date.now()>_<Name>` (diskStore in index.ts). Dreizehn Ziffern
// sind die Millisekunden seit 1970 zwischen 2001 und 2286; was davor oder danach läge, ist kein
// Zeitstempel, sondern ein Name, der zufällig mit Ziffern beginnt.
const STAMP = /^(\d{13})_(.+)$/
const PLAUSIBLE_FROM = Date.UTC(2015, 0, 1)

const stampOf = (file: string): number | null => {
  const match = STAMP.exec(file)
  if (!match) return null
  const ms = Number(match[1])
  return ms >= PLAUSIBLE_FROM ? ms : null
}

export function originalNameOf(file: string): string {
  const match = STAMP.exec(file)
  return match && stampOf(file) !== null ? match[2] : file
}

// **Der Zeitstempel im Namen vor der Zeit der Datei.** Er ist auf die Millisekunde genau und
// übersteht jedes Backup unverändert. Die Zeit der Datei dagegen setzt das Wiederherstellen aus
// dem ZIP-Eintrag, und ein ZIP speichert sie auf zwei Sekunden genau und in Ortszeit ohne Zone:
// Ein Backup aus dem Docker-Image (UTC), eingespielt auf einem Rechner in deutscher Zeit,
// verschöbe die Anzeige um ein bis zwei Stunden.
export function uploadedAtOf(file: string, mtime: Date): string {
  const ms = stampOf(file)
  return new Date(ms ?? mtime.getTime()).toISOString()
}

const MIME_BY_EXTENSION: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
}

// Die Art eines gespeicherten Belegs (Spalte `uploads.mime_type` und Rückfall ohne Zeile). Eine E-Rechnung als XML-Datei
// (#189) hat ihre Art, wird aber nie als XML ausgeliefert: `.xml` steht nicht in der Liste oben (`servedTypeOf`).
const isXmlName = (file: string): boolean => path.extname(file).toLowerCase() === '.xml'
export function mimeTypeOf(file: string): string {
  if (isXmlName(file)) return 'application/xml'
  return MIME_BY_EXTENSION[path.extname(file).toLowerCase()] ?? 'application/octet-stream'
}

// Die Art, die in `uploads` steht: bei XML immer `application/xml`, gleich was der Browser angab (`text/xml` oder nichts).
export function storedTypeOf(file: string, declaredType: string): string {
  return isXmlName(file) ? 'application/xml' : declaredType || mimeTypeOf(file)
}

// ---------- Belege ohne Skript (#517) ----------
//
// Belege kommen unter /uploads vom selben Ursprung wie die App. Ein Skript in einem Beleg liefe beim Öffnen mit den
// Rechten der Seite: Es könnte die API aufrufen und im Programmfenster die Brücke `window.mietfuchsDesktop`. Zwei
// Schichten verhindern das:
//
// 1. **Beim Hochladen** lehnt der Server Dateien ab, die Skript tragen können (SVG, HTML, XHTML, XML und Verwandte).
//    Fachlich braucht sie niemand: Ein Beleg ist ein PDF oder ein Foto, und die KI-Auswertung liest auch nur diese
//    (extract.ts). Geprüft werden Endung **und** angegebener Typ; der Inhalt nicht, denn ausgeliefert wird nach der
//    Endung (Schicht 2), und eine getarnte Datei („rechnung.png“ mit SVG darin) zeigt der Browser dank `nosniff`
//    höchstens als kaputtes Bild an. **Eine Ausnahme: die E-Rechnung als XML-Datei** (#189). Sie lässt `carriesScript`
//    mit `eInvoiceXml` nur mit Endung `.xml` und einem Typ ohne Skript durch (leer, `application/octet-stream`,
//    `application/xml`, `text/xml`), und nur auf den Routen der Belege (index.ts); nach dem Speichern prüft der Server
//    **ausnahmsweise den Inhalt** (`isEInvoiceDocument`) und löscht alles, was keine E-Rechnung ist. Ausgeliefert wird
//    sie nach Schicht 2 nur als Download; lesbar zeigt sie die Oberfläche aus GET /api/e-invoice/:file.
// 2. **Beim Ausliefern** (index.ts) trägt jede Antwort `X-Content-Type-Options: nosniff` und
//    `Content-Security-Policy: sandbox`: eigener, undurchsichtiger Ursprung, kein Skript. Das gilt auch für PDF, denn
//    die Betrachter von Chromium (also auch des Programmfensters) und Firefox zeigen ein PDF unter diesem Header
//    weiter an (nachgemessen mit Chromium 1248, Electron 45 und Firefox 1555 für #517). Chromium wendet ihn auf ein
//    PDF allerdings nicht an, das Dokument bleibt gleich-ursprünglich; das schadet nicht, weil darin nur der
//    Betrachter läuft: Das JavaScript eines PDFs hat keinen Zugriff auf die Seite, und `submitForm` und `launchURL`
//    aus einem PDF kamen beim Server nicht an (nachgemessen in Electron 45 und Chromium 1248). Der Typ kommt nur aus der
//    Liste oben (`servedTypeOf`); alles andere, auch eine SVG-Datei aus einem alten Backup, geht als Download hinaus.
const SCRIPT_EXTENSIONS = new Set(['.svg', '.svgz', '.html', '.htm', '.shtml', '.xhtml', '.xht', '.xml', '.xsl', '.xslt', '.mht', '.mhtml'])

const E_INVOICE_TYPES = new Set(['', 'application/octet-stream', 'application/xml', 'text/xml'])

export function carriesScript(name: string, declaredType: string, { eInvoiceXml = false }: { eInvoiceXml?: boolean } = {}): boolean {
  const type = declaredType.split(';')[0].trim().toLowerCase()
  if (eInvoiceXml && isXmlName(name) && E_INVOICE_TYPES.has(type)) return false
  if (SCRIPT_EXTENSIONS.has(path.extname(name).toLowerCase())) return true
  return type === 'text/html' || type.endsWith('/xml') || type.endsWith('+xml') || type === 'multipart/related' || type === 'message/rfc822'
}

export const SCRIPT_REFUSAL = 'Belege nimmt Mietfuchs als PDF oder Bild an (etwa JPG oder PNG), dazu E-Rechnungen als XML-Datei (XRechnung). SVG- und HTML-Dateien und anderes XML können Programmcode enthalten und werden deshalb nicht gespeichert.'

// Kontoauszüge gehören in den Reiter „Kontoauszug“ des Mietkontos (#188), nie in den Belegordner.
export const BANK_FILE_TEXT = 'Das ist ein Kontoauszug. Kontoauszüge lesen Sie im Mietkonto im Reiter „Kontoauszug“ ein.'
export const UPLOAD_MAX_BYTES = 25 * 1024 * 1024

// Der Name im Belegordner, hochgeladen oder geholt. NFC: macOS liefert „ü“ gern zerlegt als „u“ plus Trema, das der
// Filter sonst zerschnitte. Ohne Schrägstrich, also nie außerhalb des Ordners.
export const storedNameOf = (name: string, stamp: number): string => `${stamp}_${name.normalize('NFC').replace(/[^\w.\-äöüÄÖÜß]/g, '_')}`

// Der Typ, unter dem ein Beleg ausgeliefert wird: einer aus der Liste oben oder `null`, dann nur als Download.
export function servedTypeOf(file: string): string | null {
  return MIME_BY_EXTENSION[path.extname(file).toLowerCase()] ?? null
}

// Die Prüfsumme einer Datei, **gestreamt und asynchron**: Ein Beleg kann 25 MB groß sein, und
// eine Altablage hat Hunderte davon. Synchron gelesen hielte das den ganzen Server an, auch
// /healthz (Durchsicht). Gerechnet wird je Beleg nur einmal; danach steht sie in der Tabelle
// `uploads` (siehe backfill in index.ts).
export function hashFile(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    fs.createReadStream(file)
      .on('error', reject)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')))
  })
}

export const sha256Of = (content: Buffer): string => createHash('sha256').update(content).digest('hex')

// Was der Belegordner über eine Datei ohne Eintrag in der Datenbank erfährt. Objekt und Jahr
// fehlen: Ein solcher Beleg liegt, solange er an keiner Position hängt, unzugeordnet im
// Posteingang. Die Prüfsumme kommt mit `sha256`, wenn sie schon gerechnet ist, sonst ist sie leer
// („noch nicht gerechnet“); gelesen wird die Datei hier nie.
//
// Mit `row` (der Zeile aus der Datenbank) gilt, was dort steht; Größe und Zeit der Datei kommen
// immer von der Platte. `null`, wenn der Eintrag keine gewöhnliche Datei ist (ein Unterordner)
// oder zwischen Auflisten und Lesen verschwunden ist: Die Liste übergeht ihn, statt zu scheitern.
export function describeFile(dir: string, file: string, row?: Omit<UploadInfo, 'mtime'>, sha256 = ''): UploadInfo | null {
  let st: fs.Stats
  try {
    st = fs.statSync(path.join(dir, file))
  } catch {
    return null
  }
  if (!st.isFile()) return null
  if (row) return { ...row, file, size: st.size, mtime: st.mtime.toISOString() }
  return {
    file,
    size: st.size,
    mtime: st.mtime.toISOString(),
    originalName: originalNameOf(file),
    mimeType: mimeTypeOf(file),
    uploadedAt: uploadedAtOf(file, st.mtime),
    sha256,
    propertyId: null,
    year: null,
    period: null,
    invoiceDate: null,
    kind: 'receipt',
    folderId: null,
    serial: null,
  }
}

// Alle Belege im Ordner, je Eintrag einzeln: Was sich nicht beschreiben lässt, fällt heraus.
// `names` (#1079): nur diese Namen aus dem Ordner beschreiben (schon gelesen, in der Reihenfolge des Ordners); die
// übrigen Dateien werden dann nicht einmal angesehen.
export function describeFolder(dir: string, rows: Map<string, Omit<UploadInfo, 'mtime'>>, names: readonly string[] = fs.readdirSync(dir)): UploadInfo[] {
  const list: UploadInfo[] = []
  for (const name of names) {
    const info = describeFile(dir, name, rows.get(name))
    if (info) list.push(info)
  }
  return list
}

// Die Dateien im Belegordner, genau so geschrieben, wie sie dort stehen. Ob ein Name einen Beleg nennt, entscheidet
// dieser Vergleich und nicht `existsSync`: Unter Windows und macOS fände der Name in anderer Groß- und Kleinschreibung
// oder anderer Unicode-Form (NFC/NFD) dieselbe Datei, ihre Zeile in der Datenbank aber nicht (#974, Durchsicht).
// Eine Verknüpfung (Symlink) auf eine Datei zählt wie bei `describeFolder` (statSync folgt ihr), eine auf einen Ordner
// oder ins Leere nicht.
export function listedUploads(dir: string): Set<string> {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return new Set()
  }
  const isFile = (e: fs.Dirent): boolean => {
    if (e.isFile()) return true
    if (!e.isSymbolicLink()) return false
    try {
      return fs.statSync(path.join(dir, e.name)).isFile()
    } catch {
      return false
    }
  }
  return new Set(entries.filter(isFile).map((e) => e.name))
}
