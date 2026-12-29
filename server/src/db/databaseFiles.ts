// Die Datenbankdatei bewegen oder kopieren, samt dem, was SQLite daneben liegen lässt (#1530).
//
// Endet Mietfuchs mitten in einem Schreibvorgang, bleibt `<Datei>-journal` liegen. Damit rollt SQLite beim nächsten Öffnen
// den halben Vorgang zurück, und es findet das Journal **nur am Namen**. Bleibt es allein zurück, geht zweierlei kaputt: Die
// bewegte Datei verliert, was sie zum Zurückrollen braucht, und in die Datei, die an ihre Stelle kommt, spielt SQLite das
// fremde Journal ein. Wer `mietfuchs.sqlite` oder eine Sicherung bewegt, nimmt deshalb diese Funktionen, nie `rename` allein.
import fs from 'node:fs'
import { replaceFile } from './changeover.ts'
import { setAsideName } from './open.ts'

// `-shm` fehlt: Es ist nur der Index zu `-wal` und entsteht neu. Mietfuchs schreibt ohne WAL, ein anderes Programm kann
// die Datei aber umgestellt haben.
const COMPANIONS = ['-journal', '-wal']

// **Die Reihenfolge verträgt einen Abbruch**: Erst liegt das Journal am Ziel, dann folgt die Datei, zuletzt verschwindet
// das alte Journal. In jedem Augenblick hat die Datei ihr Journal neben sich.
//
// Hält unter Windows ein Virenscanner das alte Journal fest, ist das kein Fehlschlag: Die Datei ist schon bewegt, und ein
// Abbruch hier träfe den Austausch in seiner Mitte. Wer an die frei gewordene Stelle etwas legt, ruft `setAsideCompanions`.
export async function moveDatabase(from: string, to: string): Promise<void> {
  copyCompanions(from, to)
  await replaceFile(from, to)
  for (const suffix of [...COMPANIONS, '-shm']) {
    try {
      fs.rmSync(`${from}${suffix}`, { force: true })
    } catch { /* siehe oben */ }
  }
}

export function copyDatabase(from: string, to: string): void {
  copyCompanions(from, to)
  fs.copyFileSync(from, to)
}

function copyCompanions(from: string, to: string): void {
  for (const suffix of COMPANIONS) {
    fs.rmSync(`${to}${suffix}`, { force: true })
    if (fs.existsSync(`${from}${suffix}`)) fs.copyFileSync(`${from}${suffix}`, `${to}${suffix}`)
  }
}

// Vor dem Ablegen an einem freien Platz: Ein Journal ohne seine Datei gehört zu einer, die jemand von Hand verschoben hat.
// Es bleibt beiseite liegen, denn sie braucht es vielleicht noch. Mit Wiederholungen; bleibt es fest, wirft es, denn neben
// einem fremden Journal darf dort keine Datenbank entstehen.
export async function setAsideCompanions(target: string): Promise<void> {
  if (fs.existsSync(target)) return
  for (const suffix of COMPANIONS) {
    const file = `${target}${suffix}`
    if (fs.existsSync(file)) await replaceFile(file, setAsideName(file))
  }
}
