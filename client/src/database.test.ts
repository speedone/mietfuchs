import { describe, expect, test } from 'vitest'
import { databaseHint, dataFolder, MIGRATION_GUIDE_URL, updateHint } from './database'
import type { DatabaseState } from './types'
import guide from '../../MIGRATION.md?raw'

const state = (changeover: DatabaseState['changeover']): DatabaseState => ({
  open: true, file: 'C:\\daten\\mietfuchs.sqlite', migrations: 0, detail: 'geöffnet', changeover, migrated: null,
})

describe('Hinweis zum Umstieg in die Datenbank', () => {
  test('ohne Zustandsbericht kein Hinweis', () => {
    expect(databaseHint(null, null)).toBeNull()
    expect(databaseHint(undefined, null)).toBeNull()
  })

  test('gab es nichts zu übernehmen, gibt es nichts zu erzählen', () => {
    // Der Normalfall bei jedem Start nach dem ersten.
    expect(databaseHint(state({ state: 'none', message: 'Es ist nichts zu übernehmen.', notes: [] }), null)).toBeNull()
  })

  test('der gelungene Umstieg wird einmal gesagt, mit dem, was sich ändert', () => {
    const hint = databaseHint(
      state({ state: 'done', message: 'Ihre Daten liegen jetzt in einer Datenbank.', notes: ['Das Mietkonto rechnet jetzt anders.'] }),
      null,
    )
    expect(hint).toEqual({
      kind: 'done',
      message: 'Ihre Daten liegen jetzt in einer Datenbank.',
      notes: ['Das Mietkonto rechnet jetzt anders.'],
    })
  })

  test('der gescheiterte Umstieg erklärt, woran es lag', () => {
    const hint = databaseHint(state({ state: 'failed', message: 'Der Umstieg ist nicht gelungen: …', notes: [] }), null)
    expect(hint?.kind).toBe('failed')
  })

  test('weggeklickt bleibt weggeklickt, ein anderer Satz aber nicht', () => {
    // Gemerkt wird die Meldung selbst. Scheitert der Umstieg beim nächsten Start aus einem
    // anderen Grund, soll der neue Satz wieder erscheinen.
    const gescheitert = state({ state: 'failed', message: 'Die Datei db.json ließ sich nicht lesen.', notes: [] })
    expect(databaseHint(gescheitert, 'Die Datei db.json ließ sich nicht lesen.')).toBeNull()
    expect(databaseHint(gescheitert, 'Ein ganz anderer Grund.')).not.toBeNull()
  })
})

describe('Unterbliebener Umstieg (#89)', () => {
  test('eine hereingelegte db.json neben einer gefüllten Datenbank wird gesagt, als Hinweis und nicht als Fehler', () => {
    const hint = databaseHint(state({ state: 'stale', message: 'Die Datenbank enthält bereits Daten …', notes: [] }), null)
    expect(hint).toEqual({ kind: 'stale', message: 'Die Datenbank enthält bereits Daten …', notes: [] })
    expect(databaseHint(state({ state: 'stale', message: 'Die Datenbank enthält bereits Daten …', notes: [] }), 'Die Datenbank enthält bereits Daten …')).toBeNull()
  })
})

describe('Sicherung vor dem Update (#154)', () => {
  const none = { state: 'none' as const, message: 'Es gibt noch keine db.json; es ist nichts zu übernehmen.', notes: [] }
  const migrated = (backup: string, at = '2026-10-01T10:00:00.000Z'): DatabaseState => ({ ...state(none), migrations: 3, migrated: { steps: 3, backup, at } })

  test('ohne nachgeholte Schritte gibt es nichts zu sagen', () => {
    expect(updateHint(null, '0.9.0', null)).toBeNull()
    expect(updateHint(state(none), '0.9.0', null)).toBeNull()
  })

  // Praxistest N-01: ohne Dateinamen; die Sicherung steht im Verlauf (snapshots.ts, „Vor dem Update auf Version …“)
  test('nach dem Update steht die Version, wo die Sicherung zu finden ist, und der Weg zurück da', () => {
    const hint = updateHint(migrated('mietfuchs.sqlite.vor-0003_heizung'), '0.9.0', null)
    expect(hint).toEqual({
      dismissKey: 'mietfuchs.sqlite.vor-0003_heizung@2026-10-01T10:00:00.000Z',
      message: 'Mietfuchs wurde auf Version 0.9.0 aktualisiert. Vorher wurde eine Sicherung Ihrer Daten ' +
        'angelegt; Sie finden sie im Verlauf (Einstellungen, Reiter „Verlauf“). Wie Sie zur vorigen Version ' +
        'zurückkommen, steht in der Anleitung.',
      guideUrl: MIGRATION_GUIDE_URL,
    })
  })

  test('ohne bekannte Version bleibt der Satz trotzdem richtig', () => {
    expect(updateHint(migrated('mietfuchs.sqlite.vor-0001_objekte'), undefined, null)?.message)
      .toMatch(/^Mietfuchs wurde aktualisiert\. Vorher wurde eine Sicherung/)
  })

  test('die Anleitung ist der Abschnitt zum Rückweg in MIGRATION.md, so verankert wie GitHub ihn bildet', () => {
    // Die Überschrift steht wirklich in der Datei, und der Anker entsteht aus ihr so wie bei
    // GitHub: klein geschrieben, Leerzeichen zu Bindestrichen, Umlaute bleiben.
    const heading = guide.split('\n').find((line) => line.startsWith('## ') && line.includes('älteren Version'))
    if (!heading) throw new Error('MIGRATION.md hat keinen Abschnitt zum Rückweg')
    const anchor = heading.slice(3).trim().toLowerCase().replace(/[^\p{L}\p{N} -]/gu, '').replace(/ /g, '-')
    expect(MIGRATION_GUIDE_URL).toBe(`https://github.com/speedone/mietfuchs/blob/main/MIGRATION.md#${anchor}`)
    expect(anchor).toBe('zurück-zu-einer-älteren-version')
  })

  test('weggeklickt bleibt weggeklickt, die Sicherung eines späteren Updates aber nicht', () => {
    // Gemerkt wird der Name der Sicherung; er enthält den ersten nachgeholten Schritt und ist
    // damit je Update ein anderer.
    const gelesen = 'mietfuchs.sqlite.vor-0001_objekte@2026-10-01T10:00:00.000Z'
    expect(updateHint(migrated('mietfuchs.sqlite.vor-0001_objekte'), '0.9.0', gelesen)).toBeNull()
    expect(updateHint(migrated('mietfuchs.sqlite.vor-0003_heizung'), '0.9.0', gelesen)).not.toBeNull()
  })

  test('eine neue Sicherung unter demselben Namen meldet sich wieder', () => {
    // Lag eine Sicherung gleichen Namens schon da (früher gescheitertes Update), legt der Server
    // sie beiseite und sichert neu. Der Name ist derselbe, der Zeitpunkt nicht.
    const gelesen = 'mietfuchs.sqlite.vor-0001_objekte@2026-08-01T10:00:00.000Z'
    expect(updateHint(migrated('mietfuchs.sqlite.vor-0001_objekte'), '0.9.0', gelesen)).not.toBeNull()
  })
})

test('dataFolder: Ordner der Datenbankdatei, mit beiden Trennzeichen', () => {
  expect(dataFolder('/srv/x/mietfuchs.sqlite')).toBe('/srv/x')
  expect(dataFolder('C:\\a\\b\\mietfuchs.sqlite')).toBe('C:\\a\\b')
  expect(dataFolder('mietfuchs.sqlite')).toBeNull()
  expect(dataFolder(undefined)).toBeNull()
})

describe('Datenbank nicht geöffnet', () => {
  const closed: DatabaseState = {
    open: false, file: 'C:\\daten\\mietfuchs.sqlite', migrations: 0,
    detail: 'Die Datenbank stammt aus einer neueren Mietfuchs-Version.',
    changeover: { state: 'none', message: 'Ohne geöffnete Datenbank ist nichts zu übernehmen.', notes: [] }, migrated: null,
  }

  test('der Grund steht da, auch ohne Umstieg', () => {
    // Ohne Konsole (Store, Startmenü, Programmfenster) ist das die einzige Stelle, an der der Grund zu lesen ist
    expect(databaseHint(closed, null)).toEqual({ kind: 'closed', message: closed.detail, notes: [] })
  })

  test('weggeklickt wird er nicht, denn ohne Datenbank geht nichts', () => {
    expect(databaseHint(closed, closed.detail)?.kind).toBe('closed')
  })

  test('nach einem angefangenen Update stehen der Datenordner und die Anleitung dabei (#1523)', () => {
    expect(databaseHint({ ...closed, file: 'C:\\daten\\mietfuchs.sqlite', updateUnfinished: true }, null))
      .toEqual({ kind: 'closed', message: closed.detail, notes: ['Ihr Datenordner: C:\\daten'], guideUrl: MIGRATION_GUIDE_URL })
  })

  test('nach einem unterbrochenen Einspielen steht der Datenordner dabei (#1533)', () => {
    expect(databaseHint({ ...closed, file: 'C:\\daten\\mietfuchs.sqlite', restoreUnfinished: true }, null))
      .toEqual({ kind: 'closed', message: closed.detail, notes: ['Ihr Datenordner: C:\\daten'] })
  })
})
