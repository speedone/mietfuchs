// Die Migrationen gibt es auf zwei Wegen: von der Platte (npm-Betrieb und Docker-Image) und
// aus dem eingebetteten Modul (Bun-Programmdatei, siehe scripts/embed-migrations.mjs). Zwei
// Wege heißt: Sie können auseinanderlaufen. Dieser Test hält sie zusammen.
//
// Dazu die Regel aus server/drizzle/README.md, geprüft statt nur aufgeschrieben: Die Marke über
// dem Inhalt jeder Migration darf sich nicht ändern. Wer einen bereits veröffentlichten Schritt
// nachbessert, ändert sie, und dann wird dieser Test rot statt eines Nutzers Datenbestand.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from 'drizzle-kit/api'
import * as schema from '../src/db/schema.ts'
import { hashOf, loadMigrations, parseJournal, splitStatements, toSqlValue } from '../src/db/client.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, '..', '..')
const migrationsDir = path.join(root, 'server', 'drizzle')
const embeddedFile = path.join(root, 'server', 'src', 'db', 'embedded-migrations.js')

test('der eingebettete Stand entspricht den Dateien auf der Platte', async () => {
  // Frisch erzeugen, damit der Test nicht einen alten Stand von einem früheren Lauf vergleicht.
  execFileSync(process.execPath, [path.join(root, 'scripts', 'embed-migrations.mjs')], { cwd: root })
  const { migrations: embedded } = await import(`file://${embeddedFile.split(path.sep).join('/')}?frisch=${Date.now()}`)
  const fromDisk = await loadMigrations()
  assert.deepEqual(embedded, fromDisk, 'eingebettet und auf der Platte müssen dasselbe sein')
})

// Nummer und Zeitpunkt müssen zur Reihenfolge passen, auch nach dem Umnummerieren. `applyMigrations` erkennt fehlende Schritte an
// der Prüfsumme und nicht am Zeitpunkt; Drizzles eigener Migrator aber überspränge einen Schritt mit älterem Zeitpunkt still.
type JournalEntry = { idx: number; tag: string; when: number }
const orderProblems = (entries: readonly JournalEntry[]): string[] => entries.flatMap((e, i) => {
  const before = entries[i - 1]
  return [
    ...(e.idx === i && e.tag.startsWith(`${String(i).padStart(4, '0')}_`) ? [] : [`${e.tag}: Nummer oder idx passt nicht zum Platz ${i}`]),
    ...(before && e.when <= before.when ? [`${e.tag}: when liegt nicht nach dem von ${before.tag}`] : []),
  ]
})

test('die Prüfung der Reihenfolge meldet ältere und gleiche Zeitpunkte, Lücken und doppelte Nummern', () => {
  const at = (idx: number, tag: string, when: number): JournalEntry => ({ idx, tag, when })
  assert.deepEqual(orderProblems([at(0, '0000_a', 5), at(1, '0001_b', 6)]), [])
  for (const when of [4, 5]) assert.deepEqual(orderProblems([at(0, '0000_a', 5), at(1, '0001_b', when)]), ['0001_b: when liegt nicht nach dem von 0000_a'])
  assert.equal(orderProblems([at(0, '0000_a', 5), at(2, '0002_b', 6)]).length, 1)
  assert.equal(orderProblems([at(0, '0000_a', 5), at(1, '0000_b', 6)]).length, 1)
})

test('jede Migration im Journal hat ihre Datei, und die Reihenfolge stimmt', async () => {
  const journal = JSON.parse(fs.readFileSync(path.join(migrationsDir, 'meta', '_journal.json'), 'utf8'))
  const migrations = await loadMigrations()
  assert.equal(migrations.length, journal.entries.length)
  assert.deepEqual(orderProblems(journal.entries), [])
  for (const m of migrations) {
    assert.ok(fs.existsSync(path.join(migrationsDir, `${m.tag}.sql`)), `Datei zu ${m.tag}`)
    assert.ok(m.statements.length > 0, `${m.tag} enthält Anweisungen`)
  }
})

// Die Marken der bereits veröffentlichten Schritte. Ein neuer Schritt kommt unten dazu, ein
// vorhandener wird nie geändert. Ändert ihn doch jemand, passt seine Marke nicht mehr.
const VEROEFFENTLICHT: Record<string, string> = {
  '0000_ordinary_karnak': 'd37deabbc5753761291aa59754f1569d11591512821c1825c180b41da1109fe9',
  // Mehrere Objekte (#92). Eingetragen vor dem Merge und nicht erst beim Release: Jeder Push auf
  // main veröffentlicht das Image ghcr.io/speedone/mietfuchs:main, und ab dann haben Nutzer
  // diese Schritte angewendet.
  '0001_objekte': '6cffdd54299e361e826b45ccdda8da9b53ad265020f8cc3a601569cd4f44e100',
  '0002_objekte_pflicht': '51304780eb2e8ad1f0333f6b18dd329a60ec001ee82f32d4adb7350bbd3d7f45',
  // Verteilbasis erweitern (#94).
  '0003_verteilbasis': '6ab375fd88adf1f65f20fc928422b40dcfd7d4fa4cd111013aec412c0eb86428',
  '0004_verteilbasis_bedingungen': '186b5b46f6785fdaf01d406f9c3040fb1ee8374ab00c1e3ab36e1e03f56955a1',
  // Nebenkostenmodell am Mietverhältnis (#93).
  '0005_mietmodell': 'efb7a4bcd10936d2c7b81547dc6b165815edd8109b4e35a21985ea1fe0aa6ce4',
  '0006_mietmodell_bedingungen': 'e3e8edcdd6b7e1353f60285d2c172c632583a0434633569bb7c65471c797cf42',
  '0007_pauschale': 'a20f80e56b92f2f3f4abf5f5b1a5b300c9ab6d30a8c0abc53bc1070bbd6429b3',
  '0008_eigenbetraege': '7bdddcbf821254935aab0edace93460b7c838470e651001e5f20d5c74d83874f',
  '0009_abschluss_verlauf': 'd68cb5d05641d52b7c3f96a08f0fbf664cb214db053ebcf2c4176c582129f63b',
  '0010_ohne_anschluss': '78e852dae3ad183f2dbbcaaa15fb3b47e2889ed7458287fad6cfb16e63ed761f',
  '0011_kabel_baujahr': '5ab69587079473d1b0af45d15d09ed5882407dd7c2a5373c7743fbd4b4880e8d',
  // Angaben zu Belegen (#170).
  // Vor der Veröffentlichung neu erzeugt (Spalte kind, Durchsicht); der Schritt hat den Arbeitszweig nie verlassen.
  '0012_belege': '02a985bcc59b65113f13754a77ce17b4800357f8149ce5b73690c4d8e4b7bf71',
  // Belegbuchung (#170). Eingetragen vor dem Merge, wie 0001: Jeder Push auf main veröffentlicht
  // das Image, und ab dann haben Nutzer den Schritt angewendet. Wird 0013 vor dem Push neu
  // erzeugt, hier die neue Marke eintragen. Neu erzeugt in der Schlussdurchsicht (Spalte requested_year, I1)
  // und in der Integrationsdurchsicht (Spalte reassessed, H1); main hat der Schritt nie erreicht.
  '0013_belegbuchung': '5d795633e62b473feb51bebd39c506e8572bf29838a11aa211c9ab152ac3bd2a',
  // Abrechnungszeitraum (#208). Eingetragen vor dem Merge, wie 0001: Jeder Push auf main
  // veröffentlicht das Image, und ab dann haben Nutzer die Schritte angewendet. Werden 0014 oder
  // 0015 vor dem Push neu erzeugt, hier die neue Marke eintragen.
  '0014_zeitraum': '1ecbae16aa915909c1ad530ab2bbc8d2696df0fb1caca86539d0f618fc2727bf',
  '0015_zeitraum_pflicht': 'e535b04eab6a8bee3e0c3acaf25e89c5592c8166490e89b670aed4f928d19442',
  // Leistungszeitraum, Jahr der Zahlung, Brennstoffmerkmal (#208, PR 3). Eingetragen vor dem
  // Merge; werden 0016 oder 0017 vor dem ersten Push neu erzeugt, hier die neue Marke eintragen.
  '0016_leistungszeitraum': '2bed08c8351a3f4f5406e5029cda357d3fa6f4bc9416c3030251b65002d01588',
  '0017_leistungszeitraum_pruefung': '704a4352ea7810cd18325a9ce8e8443a96313908b9688492cc7db61c076c3991',
  // Heizung PR 4. Wird PR 3 vor dem Push neu erzeugt, werden diese beiden Schritte neu erzeugt und
  // die Marken hier ersetzt.
  '0018_heizanlage': '17887b3be11aa23782feeae5ff30b011298d3c360f3a1e22b5561877b216a01f',
  '0019_heizanlage_bedingungen': '20506c7a6cddb70de5c0ca509fadebdbe722ee666f89205be8052f64b873e17c',
  // Heizung PR 5. Wird PR 4 vor dem Push neu erzeugt, wird dieser Schritt neu erzeugt und die Marke
  // hier ersetzt.
  '0020_heizperiode': '3ea767aa7c4597181555eeda5b781ce48c144e46421244fe0d5dc3060c36d83e',
  // Heizung PR 6. Wird PR 5 vor dem Push neu erzeugt, wird dieser Schritt neu erzeugt und die
  // Marke hier ersetzt.
  '0021_co2_messdienst': 'e4b544dd481fd450ea2b09f9c26ef9d6a04af39aaab90f3d2867b11de7ddc43a',
  // Heizung PR 7. Wird ein früherer Schritt vor dem Push neu erzeugt, werden diese beiden Schritte
  // neu erzeugt und die Marken hier ersetzt.
  '0022_lieferungen': '1fead047c247bb489df09a25a5f2dcba6eae96d2ee94ff1c04e14cc9eb7370db',
  '0023_lieferungen_bedingungen': '0e73c25626805e01fb878d234ab71f42736917ce967196bc96aa713117daad6a',
  // Heizung PR 8. Wird PR 8 vor dem Push neu erzeugt, werden diese beiden Schritte neu erzeugt und die
  // Marken hier ersetzt.
  '0024_vorrat': '790d0a3771f7504c2cda7fae1497a5251ca343b67f2f62b333aacdc0e164ade8',
  '0025_vorrat_bedingungen': '3545f80a98da04aff0f80639e9890888c1f9ac3cfab9a4fdf8c28297213e072b',
  // Heizung PR 9 (Kesseltausch). Wird der Schritt vor dem Push neu erzeugt, hier die neue Marke eintragen.
  // Neu erzeugt in der Durchsicht von #238 (Spalte building_with, Recht I3) und in ihrer Nachprüfung
  // (Spalte takes_over_stock); main hat er nie erreicht.
  '0026_kesseltausch': '50b85a7bcbe2d3e8dd367a83895e076909aa7050bfa0bd38d27d5f5bcbab5337',
  // Heizung PR 10. Wird ein Schritt von PR 9 vor dem Push neu erzeugt, werden diese beiden Schritte
  // neu erzeugt und die Marken hier ersetzt. Neu erzeugt in der Nachprüfung von #239 (Tabelle
  // heating_self_spans, W1/W2 und Runde 3; 0028 ist wieder der Stand von Runde 1); main hat er nie erreicht.
  '0027_heizkostenabrechnung': 'd86baa5699643afc2e0ac837a95a21630f589ad329407a1dc534e65ae0d4709a',
  '0028_heizkostenabrechnung_bedingungen': '3898a4defcee79eacb162e80d1c2b74910ff98211ce51289e529337588dfe54e',
  // Heizung PR 11 (Warmwasser). Wird ein Schritt davor vor dem Push neu erzeugt, werden diese beiden
  // Schritte neu erzeugt und die Marken hier ersetzt.
  '0029_warmwasser': 'f6d62af1554a999b3656e0e6ddaede7801f12ca09919463f0714df3e77077d6d',
  '0030_warmwasser_bedingungen': '70bd0e5c1985b194afe1a3d309c244d4e4e7a52ef027f484798ad355552d6f16',
  // Heizung PR 12 (Heizkostenverteiler und Ablesedienst). Wird ein Schritt davor vor dem Push neu
  // erzeugt, werden diese beiden Schritte neu erzeugt und die Marken hier ersetzt.
  '0031_hkv': 'bb0a2160eca94099a689bd27d279213dea7ea0ee45d2903886fb73aad491c226',
  '0032_hkv_bedingungen': '3deed9e24e0f674d9fb16bfebdc3cd41b8944c313d43c6365cb211ceb52a4449',
  // Heizung PR 13 (Schätzung nach § 9a), neu erzeugt mit der Durchsicht von #242 (Grund, Erfassung, Einheit). Wird ein Schritt von PR 12 vor dem Push neu erzeugt, wird dieser
  // Schritt neu erzeugt und die Marke hier ersetzt.
  '0033_schaetzung': 'ec08c84ef61a91c67f770f34aaaa321093981bf4f92bdefc120bb980db72e325',
  // Heizung PR 14 (Pflichtangaben nach § 6a, § 11, § 2): erst die Spalten, dann die Bedingungen. Wird ein Schritt
  // davor neu erzeugt, werden diese beiden neu erzeugt.
  '0034_pflichtangaben': 'ccb396773010e9ce632fafa32d034bc8a2878179b9cb367f8fc2b1df33525149',
  '0035_pflichtangaben_bedingungen': '33f3efa315491aedc2588d98d155ded3528c08674b88d6923b4d887348655348',
  // Heizung PR 17 (Rechtswerte des Vermieters), beim Einreihen hinter PR 14 neu erzeugt (vorher 0034_rechtswerte).
  '0036_rechtswerte': 'fa04523c822daae898ca0df2f0232974756e1ee0b16c4548f983e482bbead86b',
  // Heizung PR 15 (#212): Betriebsstrom, Spalten und Bedingungen. Wird vor dem Merge ein anderer PR
  // davor eingereiht, werden beide Schritte neu erzeugt und die Marken hier ersetzt (wie 0036 bei PR 17).
  '0037_betriebsstrom': '3db36489ededcfad423b5357b9ef630bf8cd5e519d60c906ae5d588bc0652010',
  '0038_betriebsstrom_bedingungen': '014caffd9f0830b49f0f773ffef8f1e9b13bf01becd9bb17f398711b2396713d',
  // Durchsicht von #252: Verweis des Abzugs auf seine Stromrechnung (G-K3) und weitere Bedingungen.
  '0039_betriebsstrom_rechnung': 'd22026ba92def77199d78861dc8b87da6ba326acde9427582461d2a206196b00',
  '0040_betriebsstrom_rechnung_bedingungen': 'e2eecf27fec26048119dc209fdf662657fd9dc3309a90345e00c9e9225e40bf1',
  // Angabe an der Heizanlage, wie der Betriebsstrom erfasst ist (#266).
  '0041_betriebsstrom_angabe': '94e4d24d44f0e495635b97cada6b1aaca11c08e8a81a493172f40fd701aae751',
  '0042_betriebsstrom_angabe_bedingungen': '8135925667a0a3c6c12c40ba421dbc9d5447f8ab376ba6927363c9253b4e4d22',
  // Heizung PR 16 (#213): Wärmelieferung, Contracting und Angaben zur Umstellung.
  '0043_waermelieferung': 'eeeff16072c8d2a0aae9e91b524eeb9d2eab80bc0f613e56d229f0fb955bdb64',
  '0044_waermelieferung_bedingungen': 'ddf0ba665f5ea0ec4d6d08ae5019aab806ed09e2a6e5cb10b1eca73500878faa',
  // Heizung PR 22 (#99): monatliche Verbrauchsinformation, eine neue Tabelle samt Bedingungen in einem Schritt
  // (kein Neubau einer bestehenden Tabelle). Wird vor dem Merge ein anderer PR davor eingereiht, wird der
  // Schritt neu erzeugt und die Marke hier ersetzt.
  '0045_verbrauchsinfo': 'dc4a4796c387372915cbc4875a03638231a476d38abc8fc5b48ab3c1883b80ab',
  // Heizung PR 21 (#98): eine Spalte an `meters`, danach ihre Bedingungen im Neubau. Wird vor dem Merge ein
  // anderer PR davor eingereiht (PR 18, PR 19), werden beide Schritte neu erzeugt und die Marken hier ersetzt.
  '0046_eichfrist': '63919a2e200380422b92dbd2a3f4a213a4d28a7bb96beee94e94c099b79dff69',
  '0047_eichfrist_bedingungen': '49516eb29851052b6872639d50790b3c7909e52f8796d5ab0eb92afc9e9b5113',
  // Heizung PR 18 (#215): Merkmale nach §§ 5a, 5b, 5d CO2KostAufG an Heizanlage, Objekt und Mietverhältnis, danach
  // ihre Bedingungen im Neubau der drei Tabellen. Wird vor dem Merge ein anderer PR davor eingereiht, werden beide
  // Schritte neu erzeugt und die Marken hier ersetzt.
  '0048_gmodg': 'ef5a9fb55225d55c3f156396388a0e5e72d0912b2d7094d4f307a930ebd949ff',
  '0049_gmodg_bedingungen': 'cd6436edeb5048ad3e74fcac65330714d91c947dfeb8ae603ae0ead5570bb127',
  // Heizung PR 19 (#97): „Mieter heizt selbst“ an der Bedingung des Heizmodells. Entsteht #251 vorher, wird neu nummeriert.
  '0050_heizmodell_bedingungen': '979c6a51940cb3e849ecf5c40bd31e557eeeb021be61c7fe47d298c3ee7326f6',
  '0051_co2_erstattung': 'e86c45142ebab514818eb66f24e697e079d7bbcfcddf8740c06670a53f139ba8',
  // Durchsicht S-2: die Art der Selbstversorgung, Spalte und Bedingungen in zwei Schritten.
  '0052_selbstversorgung_art': '6ec38b08901f1041b7004cf22fb4cb7e55b5a86258f11d1f9f2923e866ae3986',
  '0053_selbstversorgung_art_bedingungen': '158eb57b89c3fdc9719abfe68029e1dbc088200b2b2b22af52c129e431d85258',
  // #251: Gutschrift ohne Rechnung, Spalte und Bedingung in zwei Schritten (nach PR 18, 19, 21 als 0054/0055 neu
  // erzeugt). Wird vor dem Merge ein anderer PR davor eingereiht, werden beide Schritte neu erzeugt und die Marken ersetzt.
  '0054_gutschrift_ohne_rechnung': '8633158cbfbdb4c92b7d28b86ad9a04bdba89cd44ea446794c8f5b74e0b2f5a5',
  '0055_gutschrift_ohne_rechnung_bedingungen': '1fc0eeeaf991d182b605ecf06f57b9d7ad8dde0cdd4a1eec7eac786c9ce4e476',
  // Nachgetragen am 27.11.2026 (fehlten in der Liste, veröffentlicht seit 0.12.0; seit ihrem Anlegen unverändert).
  '0056_zahlungsdatum': 'c9f10910019f7a08272fd0bc56e62b3083e7b213aac71f02c951cb9a9f94ffa9',
  '0057_zahlungsdatum_bedingungen': 'df912a90cd6d9c64c5afb57461c52e95a1b14ef7d1b3015f962984b5068a7c8b',
  // #280: die Art einer Zahlung, Spalte mit Vorgabe „rent“ und Bedingung in zwei Schritten (nach #330 als 0058/0059 neu
  // erzeugt). Wird vor dem Merge ein anderer PR davor eingereiht, werden beide Schritte neu erzeugt und die Marken ersetzt.
  '0058_zahlungsart': '8a8d8cb03e0b6097acf8ef304d1187492d5e8ee57b20877a53a3d4f68ed40581',
  '0059_zahlungsart_bedingungen': '401935f55d38ffafdcd67f0e3b86a682c33ac9f965a9151031f790ec8dc0a0c9',
  // #290: Bundesland am Objekt (Fristen und Feiertage), Spalte und Bedingung in zwei Schritten (nach #328 als
  // 0060/0061 neu erzeugt). Wird vor dem Merge ein anderer PR davor eingereiht, werden beide Schritte neu erzeugt
  // und die Marken ersetzt.
  '0060_bundesland': '4553e45643c584947b7dc193ae4a216af5b3ac01049795243d818a3f6a4d76e8',
  '0061_bundesland_bedingung': '95f0407dab0f6a9421d80935f336b81f8f1c477a446873548833207e6a83c9d4',
  // #258: die Umlagevereinbarung je Mietverhältnis (cost_item_contract). Wird vor dem Merge ein anderer PR davor
  // eingereiht, wird der Schritt neu erzeugt und die Marke ersetzt.
  '0062_kosten_vertrag': '5919ae32ddedf2e1a67268ba7f583d2b762d92dad7487289909ff96683a0bee6',
  // #270: am Abzug des Betriebsstroms, ob er dem Messdienst gemeldet ist; Spalte und Bedingung in zwei Schritten. Wird
  // vor dem Merge ein anderer PR davor eingereiht, werden beide Schritte neu erzeugt und die Marken ersetzt.
  '0063_betriebsstrom_gemeldet': '99f6d5daebf177094a79c6e3d1d07e56150c7660297cb1803dc883fbc1114871',
  '0064_betriebsstrom_gemeldet_bedingung': 'f9846e5c1a86612ef85758688cd84ee2816c7f30fd5a97220f0ad787df1d9495',
  // #415: die Texte des Anschreibens je Ebene, die Anpassung der Vorauszahlung je Mieter und die Falzmarken. Wird vor dem
  // Merge ein anderer PR davor eingereiht, wird der Schritt neu erzeugt und die Marke ersetzt.
  '0065_anschreiben': '932fedc5b3c8bc712ccb56f73ea52dad6723fa2ea14a121cc3065684d54ec2ad',
  // #257: die ortsübliche Warmmiete je Wohnung (unit_local_rents) und die direkt an Dritte gezahlten Kosten je
  // Mietverhältnis (tenancy_direct_charges). Wird vor dem Merge ein anderer PR davor eingereiht, wird der Schritt neu erzeugt
  // und die Marke ersetzt.
  '0066_ortsuebliche_miete': 'ce4bc86a16067fa26001e5f5c17fce3d07bda30a0e8879f0900ad05a29adfddf',
  // #259: die Nutzungswechsel einer Einheit (unit_usage_changes). Wird vor dem Merge ein anderer PR davor
  // eingereiht, wird der Schritt neu erzeugt und die Marke ersetzt.
  '0067_nutzungswechsel': '145af2eb7878a321169faa408498c418ce3f50679c6994525f236c2432bc7456',
  // #415, Teil 2: Anschrift und Kontakt des Vermieters, „Anschreiben mitdrucken“, Fußzeile, Anrede je Mietverhältnis und
  // das Objekt im Schlüssel der Anschreiben je Mieter (Datenanweisung). Wird vor dem Merge ein anderer PR davor eingereiht,
  // wird der Schritt neu erzeugt, die Datenanweisung wieder angehängt und die Marke ersetzt.
  '0068_anschreiben_teil2': 'ec6708b5449d1f9a31b4547b0a8b84adedd264e4b14101ae013df08ba1a119cd',
  // #318: das Änderungsjournal (change_groups, change_log); die Trigger stehen nicht im Schritt, sie entstehen beim
  // Öffnen (db/journal.ts). Wird vor dem Merge ein anderer PR davor eingereiht, wird der Schritt neu erzeugt und die
  // Marke ersetzt.
  '0069_journal': '0e0b8a409fa913639e1ffd34fe2d8a7e9c91bfc58f94bdf5cfecbfa740136fa4',
  // #415, Teil 2b: Logo und Briefpapier (letter_design, property_letter_designs). Wird vor dem Merge ein anderer PR davor
  // eingereiht, wird der Schritt neu erzeugt und die Marke ersetzt.
  '0070_briefpapier': '78ea72142d083b93845687c8bfa7c7515d7eff764f230fd054b2d1a4541ae94c',
  // #322: der umbaute Raum an der Zuordnung Wohnung–Anlage (Spalte), danach die Bedingungen (Rauminhalt über 0, Maßstab
  // `volume`). Wird vor dem Merge ein anderer PR davor eingereiht, werden beide Schritte neu erzeugt und die Marken ersetzt.
  '0071_umbauter_raum': 'f23762af4b54160ad62aac0d61a2411fc057095843ad8fd2f4aaa6a2318ea6ab',
  '0072_umbauter_raum_bedingung': '6787967df4df190829113c6fe8f0592c97710e0d2484b73aaac406201a30bd2e',
  // #317: der Monat der Anpassung je Mieter (tenancy_letter_adjustments.from_month), danach die Bedingung (JJJJ-MM). Wird
  // vor dem Merge ein anderer PR davor eingereiht, werden beide Schritte neu erzeugt und die Marken ersetzt.
  '0073_anpassung_ab': '90ae182e62dce87a4d834055f0f36b919d0d92c6bd359002fc937fadb6be364c',
  '0074_anpassung_ab_bedingung': 'c69cb4611b76c351f193316e74cd2da764fa9aded2d1049cf0a9a3f8827933c0',
  // #318, Schritte 4 und 5 (veröffentlicht mit 0.13.0): Rücksprung und Papierkorb, danach die Bedingung.
  '0075_verlauf_ruecksprung': '33fe6d87cd312b6cf4bf00c92b164b74f105a14f6b5b82287b5c886cf86aeda1',
  '0076_verlauf_ruecksprung_bedingung': '5a8b6435478cb0030e3ef5a79e24aac47bb03e0bdbe394e98b800cccf9d88936',
  // #455: Quellen aufgeteilter Rechnungen (cost_sources, cost_items.source_id); der Datenschritt in TypeScript ist in
  // data-steps.test.ts festgehalten. Wird vor dem Merge ein anderer PR davor eingereiht, wird der Schritt neu erzeugt
  // und die Marke ersetzt.
  '0077_quellrechnung': '7538641d77fbb6d3e995c8aa3f9f77930edecbd1d47e5eb5b30044322e107cf1',
  // #281: Monat laut Verwendungszweck an der Zahlung (payments.designated_month), danach die Bedingung. Nachgetragen
  // beim Release 0.14.0; auf main seit #485.
  '0078_bestimmung_monat': '4444d12e48e2e08819d086fc01e69187cab656fb232a1699aa269a706dd46339',
  '0079_bestimmung_monat_bedingung': 'd3088397ed8ba678ba5565f2a979fab92326748bc8120aaba2778edfbbb679be',
  // #96 PR 2: Kopf der Anlage V (Aktenzeichen, vier Daten am Objekt, `tenancies.relative`), danach die Bedingungen. Wird
  // vor dem Merge ein anderer PR davor eingereiht, werden beide Schritte neu erzeugt und die Marken ersetzt.
  '0080_anlage_v_kopf': 'b0aa4d93b41fee7484792ae946b2a463b038f39c885429f5b2bfeb5fc13d2a57',
  '0081_anlage_v_kopf_bedingungen': 'e0a3af39a5a3ca86677db2e5004bd5a3c1426290dea0e09ed062b286a975efbf',
  // #262 PR 1: die Verteilung nach § 82b EStDV (cost_items.spread_years, properties.spread_rest_year), danach die
  // Bedingungen (Neubau beider Tabellen). Wird vor dem Merge ein anderer PR davor eingereiht, werden beide Schritte neu
  // erzeugt und die Marken ersetzt.
  '0082_verteilung_82b': '60d0a2823758b911783f46808c4699b28327240dacc9034eb1b5f7b4ef745668',
  '0083_verteilung_82b_bedingungen': 'c2babce16bbde1323bf14a69d4471e4ca11913f40a5722e22b6bc47e96ff7783',
  // Nachgetragen am 27.11.2026 (fehlte in der Liste; seit dem Anlegen unverändert, gleich dem Stand von v0.18.1).
  '0084_umstieg_hinweis': 'cd61f5b1e05649075b960531d03e9dce028400be80ef4ab738d5836e2fef93f7',
  // #98: Bezugszähler und verteilter Rest (vier Tabellen `cost_item_meter_rest…`, `meters.scope`), danach die Bedingungen an
  // `meters` (Neubau der Tabelle). Wird vor dem Merge ein anderer PR davor eingereiht, werden beide Schritte neu erzeugt
  // und die Marken ersetzt.
  '0085_bezugszaehler_rest': '0f43ed7990508484e786d1d9c9e7f576adc3966d36991d4ad08c6a0f6c400de5',
  '0086_bezugszaehler_rest_bedingungen': 'bed6685b53508584fa5ee6051acc4718eb35fa806d3133cd771fdc7424c0247c',
  // #98, Abschlussdurchsicht I2: der Rest-Schlüssel 'standard' („tragen Sie (wie bisher)“) in der Bedingung (Neubau der Tabelle
  // `cost_item_meter_rest`). Wird vor dem Merge ein anderer PR davor eingereiht, wird der Schritt neu erzeugt und die Marke
  // ersetzt.
  '0087_rest_wie_bisher': '2e2c6da4c580cd34f2a86e22ab089eb5c8759414b1c89dc8434ca4288bd02d99',
  // #573: Zimmer einer Wohnung (`units.parent_unit_id`, `cost_items.room_split`), danach die Bedingungen (Neubau von `units` und
  // `cost_items`). Wird vor dem Merge ein anderer PR davor eingereiht, werden beide Schritte neu erzeugt und die Marken ersetzt.
  '0088_zimmer_wohnung': '0c1068fd19c5454f7841956ef8f992ea901e1b2204e60f6380ba49d00aa4d22a',
  '0089_zimmer_wohnung_bedingungen': '98f83e5eaf6fb3382d72553a81800a3a00f3636d2e43fa806fbd0e4cf5ea26e4',
  // #98: geschätzte Ablesung (`readings.estimated`, `readings.estimate_reason`), danach die Bedingungen (Neubau von `readings`).
  // Wird vor dem Merge ein anderer PR davor eingereiht, werden beide Schritte neu erzeugt und die Marken ersetzt.
  '0090_schaetzung_ablesung': 'a68c74b2a24849f52b08d9a58238e6ffa43a66fc9adeae8e7fcdc180c94af686',
  '0091_schaetzung_ablesung_bedingungen': 'afe90d49a585ee978a6cc2023862ec6d52d8bf3f85c9d4d68099d87dae17a5c5',
  // #334: Fälligkeit der Miete am Mietverhältnis, danach die Bedingungen (Neubau von `tenancies`). Eingetragen vor dem
  // Merge; wird vor dem Merge ein anderer PR davor eingereiht, werden beide Schritte neu erzeugt und die Marken ersetzt.
  '0092_faelligkeit_miete': '110f25e84f8afe184667df756d9af94cd697c7cfca424428188cefa74c8c6cb3',
  '0093_faelligkeit_miete_bedingungen': 'dbe03d831c0255cc3f4a0760880b480295aa8ae26bf6ded63965795fe82deb58',
  // Nachgetragen am 27.11.2026: Zahlungs-QR-Code (#624), E-Rechnung (#189), Kaution (#228) und Kontoauszug (#188) sind
  // mit 0.17.0 und 0.18.0 veröffentlicht, die Mieterhöhung (#191) seit dem 20.11.2026 im Image `:main`. Jeder dieser
  // Schritte ist seit seinem Anlegen unverändert (ein Commit je Datei), 0094 bis 0102 gleich dem Stand von v0.18.1.
  '0094_zahlungs_qr': '1544b207aa2f9b3bf8312fe905b932618466da458907c30187841cee99458073',
  '0095_e_rechnung_herkunft': 'dd89ac9a3e8e7a211c2d55f2ae74c276ff6a68d96cacb945b2683cf5d0a0e6cf',
  '0096_e_rechnung_herkunft_bedingungen': '92ab04693ca237367ab9d1d0981a4ba6c5d787b124935d60709608773a0d7482',
  '0097_kaution_buchungen': '87c47a7c40b1600e6cd88e47b20e74e0bc3f9815a31d25c86eaa4079450065ff',
  '0098_kaution_form_bedingung': '86a0a692338d534e8e650563dcb75f55ef1916ed6c34dd3bbac64190b6f6fe4d',
  '0099_kaution_einbehalt': '08fd889894fb361d31d447a27a19aea2d5c2eceae877928de4af6e81c414a963',
  '0100_kaution_einbehalt_bedingung': '13d74105b8cf26c73c6a35949ba78a7b204d7d20e8a21990ecd06abf83a262d0',
  '0101_kaution_index': '3119a66932d46c33bbc17877d58016326b344cbdd84150c5dc468214f6372444',
  '0102_kontoauszug': 'dfdbd48ad8f46c865a7d31a93ad9168d00f9545e70e21cb4a86d661634ef1aec',
  '0103_mieterhoehung_daten': 'b561395ae0ba3a071321a363b23ce9f9f4d032b795a61d084c523907e45dc119',
  '0104_mieterhoehung_bedingungen': '8d36b3e6fbf53e249a387fb0b90f2e6af2d638816d728bf6c839eb6f1a7e41a4',
  // #704: Heizanteil der eigenen Anpassung (`tenancy_letter_adjustments.heating_cents`). Eingetragen vor dem Merge; wird
  // vor dem Merge ein anderer PR davor eingereiht, wird der Schritt neu erzeugt und die Marke ersetzt.
  '0105_anpassung_heizanteil': '57b780586b821a38b93ef4cab27cd04f73304bea3f87424aa1afb35c95d532af',
  // #712: was die zweite Vorauszahlung deckt (`heating_plants.second_prepayment_covers_water`). Eingetragen vor dem Merge;
  // wird vor dem Merge ein anderer PR davor eingereiht, wird der Schritt neu erzeugt und die Marke ersetzt.
  '0106_zweite_vorauszahlung_wasser': '4b8cb23563f48b9e7172c7c9f8b5aecf02e9764d5ad8317c16543bcac9af43f9',
  // #691: Baustein „Guthaben nach dem Auszug“ in den Bedingungen der drei Tabellen der Anschreiben (Neubau). Eingetragen vor
  // dem Merge; wird vor dem Merge ein anderer PR davor eingereiht, wird der Schritt neu erzeugt und die Marke ersetzt.
  '0107_guthaben_auszug': '88add08b2804dc438a158347ce5fe06f267a46d4b1af7d4f6d5ce6198e28e1b4',
  // #704: Sammelbetrag des Messdienstes (`cost_items.includes_water`) und die Antwort `serviceEnclosed` der CO₂-Angaben
  // (Neubau von `co2_statements` wegen der Bedingung an `method`). Eingetragen vor dem Merge; wird vor dem Merge ein
  // anderer PR davor eingereiht, wird der Schritt neu erzeugt und die Marke ersetzt.
  '0108_messdienst_sammelbetrag': '4698a3a1257f0578f15e9cab867866dfef2824201c71250bdd0ff17bdb97b152',
  // #735: womit sich Mietfuchs beim Start öffnet (`settings.open_with`). Eingetragen vor dem Merge; wird vor dem Merge
  // ein anderer PR davor eingereiht, wird der Schritt neu erzeugt und die Marke ersetzt.
  '0109_browser_waehlen': '2b2a0caa33240a8c8473e144bda2258d97bb1b2526336356960c7f31a6eda233',
  '0110_offene_posten': 'cc8098a552d7f7bc234d903e06478302285b5a160c02f8e25c6fa80f2c88bbfc',
  '0111_offene_posten_bedingungen': '71e7cc1e40dd3b711df4fdcb6e90f9bb170742ba58d33da019e96be14e04386f',
  // #762: was „In die Staffel übernehmen“ übernommen hat (`tenancy_letter_taken_steps`). Eingetragen vor dem Merge; wird
  // erst mit dem Release unveränderlich.
  '0112_uebernommene_stufe': '1fec6d3c4a5524981bdf73f855de5845764ce91159cc8c838fe5e7ec92af5a91',
  '0113_hkv_bauart_entfernt': '7222f8bcdccf4340c5fa0ff80ec86576e3d97accef9ec7c801ff19b06a61723d',
  // #790: welche Jahreskorrektur „Gezahlte ansetzen“ eingetragen hat (`prepayment_paid_choices`). Eingetragen vor dem
  // Merge; wird erst mit dem Release unveränderlich.
  '0114_gezahlte_vorauszahlung': '8460f22380756b5314cdec8b35fe2645f288740ac26a41138251ee0a8a74d155',
  // #829: der Stellplatz am Mietverhältnis (`tenancy_parking`, `parking_rents`). Eingetragen vor dem Merge; wird erst mit
  // dem Release unveränderlich.
  '0115_stellplatz': '979eead0b4e260571d29848cd240e6a4a22331b5e0b052b2f44943e0136912b4',
  // #830: Hauswarttätigkeiten und ihre verrechnete Vergütung je Mietverhältnis (tenancy_caretaker_tasks mit ab
  // und bis, tenancy_caretaker_fees) und die Markierung an der Kostenposition (cost_item_caretaker). Nach #829 neu
  // erzeugt; eingetragen vor dem Merge, wird erst mit dem Release unveränderlich.
  '0116_hauswart': '757bdfd973647de2321f0e319092e163cff060d5c738f48cee2012e22b6569ee',
  // #802: die Dokumentenablage (`documents`). Nach #829 und #830 als 0117 neu erzeugt; eingetragen vor dem Merge, wird
  // erst mit dem Release unveränderlich.
  '0117_dokumente': '7dd174e2b4f2d491d3da5b019620b1c0203b8a165309406f331ce5ffc68499df',
  '0118_ausstattung': '50824fc3c2db48828beea4a718513f2986f787baf7782a6f7538f9282cbf9b98',
  '0119_pruefungen': '5a2da3b379f6748475fa9a1d242002d0ad313b5026c318958448dbf66d6fe162',
  '0120_arbeiten': '6d8b9dfe5c54f848ba684858609ed1d26f5aa4862034ad12e0bae956397f9df6',
  '0121_geraeteschluessel': '6e44f00705ca74ee25c3710fbf6cfd9fefb845e7ce79ffa44d9c2a86f783c6e4',
  '0122_schaeden': 'b4083a73d0770dcf12149b51e7f4b7cff08d12fb52e07d805679345fb0394d3f',
  '0123_sammelerledigung': 'cf2a33f86a57515f3c8ede079c8d63e1d419cb27f99cf5c982edae5475dc6551',
  '0124_unterlagen': '32973961af291ec969366f51eaa5c1c62c4d7e0b6417c0f91b0ae3334eaaff21',
  '0125_unterlagen_bedingungen': 'd0747bf93ff09f306bfdc662c2c278692d97cc911611f933b0f06e24b150bdc6',
  '0126_mieterhoehung_texte': '73c6822aebb300e1dc56aba5d1358ea81990fd6c3f4f6dc4be9a523c51b73b8c',
  // Umsatzsteuer Stufe 1 (#316, Sammelzweig feat/umsatzsteuer-1): nach dem Umstellen auf main hinter 0126 neu erzeugt (Plan S1-10), Inhalt gleich.
  '0127_einheit_art': '16c4129a0d2028f862e4bbc12a07c0efebdfad320550327f3454a6c3c9a13d59',
  '0128_einheit_art_bedingungen': '493a0ee7013511f4abd244b4684444f13c6ae0f9e112ee0b5e0a19e3ffff6513',
  '0129_umsatzsteuer': '8720154ce2ed7e4576eb3c48bbe5d2b0c1f1a931837beb5036053e850e9c7841',
  '0130_umsatzsteuer_bedingungen': '42e5827f3d9d6fc0726bc3194cbc687bb37798f8792cdccd0e41e3ef8eb6d7e8',
  '0131_umsatzsteuer_belegzeilen': 'feed30ff4016333758cff43eb31b53120655cc155458fcbe133cebc4ef72ef17',
  '0132_umsatzsteuer_messdienst': 'c3cc9974ea9f64c4c5ba01df3b497729787d9b50c5ddccf9f875a9ac75d2a021',
  '0133_umsatzsteuer_messdienst_bedingungen': 'f922faaa9824e09299571d2ab014f572b0d1f65d757c1a584f7b15f5b326ac79',
  '0134_umsatzsteuer_vorrat': 'ac1c7d2a146453a39ab6cbc9097a718d0c88d61e42197eb38c1225c0e766e007',
  '0135_umsatzsteuer_vorrat_bedingungen': '8ca0ead46e0e8fd2681b0ceb3989d3a03772793f6097f61d8ed77d42f8ca3ce6',
  '0136_umsatzsteuer_grund_falsch_eingetragen': 'd810be88db37c2538aa2bb381e1b35b5f81f78024527c7e657ffa241b85e99bc',
  // Notiz an der Kostenposition (Discussion #703): eine Spalte ohne Bedingung.
  '0137_notiz_kostenposition': '9af8c7c703fac35cf3bb0c268b10b29b66913108477d1bfcf17cd0516d8eb3d1',
  '0138_mieternummer': '799f4ee7f009117682e5ed26df35c15812832c3d1700402a22e25c4a6f32abdb',
  // Schätzung des Betriebsstroms an der Heizanlage (#891): zwei neue Tabellen mit Bedingungen, keine Datenanweisung.
  '0139_betriebsstrom_schaetzung': 'b0801ff72fbd3b4943ecf2208112d1830b72b989e4a6b920eb38fbf138d980e0',
  // Positionen gleicher Kostenart zusammenfassen (#946): eine Spalte ohne Bedingung am Objekt.
  '0140_objekt_positionen_zusammenfassen': '845ef9e308621c9d19183095fd72d1467388d3dd9c7bb6807b4bf698ab792ad8',
  // Zahlungsweg je Mietverhältnis (#945): eine Spalte ohne Bedingung, Baustein `backPaymentDebit` in den drei Tabellen der
  // Texte des Anschreibens (Neubau wie 0107), keine Datenanweisung.
  '0141_zahlungsweg': 'aecb108a0eeb69bc510b1ce6434e364d11856e4d841f942ec90e080dc23e84e9',
  // Vorgaben der Anpassung der Vorauszahlung (#947): zwei neue Tabellen (alle Objekte, je Objekt), keine Datenanweisung.
  '0142_anpassung_vorgaben': '4b54a8c9e2c45b4c8730d84b3082f1ccea1ed04623f56ed57c50b14453d7fe5e',
  // Anschrift der Wohnung (#964): eine Spalte ohne Bedingung.
  '0143_anschrift_wohnung': '380d6f730f1eef7807cb0bddabbb8f677ed83272b90f5fa2dd3dfef3e40dff5e',
  // Leistungszeitraum an der Auswertung (#983): zwei Spalten ohne Bedingung.
  '0144_leistungszeitraum_auswertung': 'da137e9af58f9c64ad1bfa902ce9ffcd09b481188b51fb944ef9d8c4abb34f2d',
  // Aufrechnung im Anschreiben (#1013): zwei neue Tabellen (die Wahl mit dem Tag der Bestätigung), Spalte an payments ohne Bedingung, Baustein creditOffset (Neubau der drei Texttabellen).
  '0145_aufrechnung_anschreiben': '6425a5ce0bcb2e831f992e931e11672923e966ed3514a507b179cab9fd0ec0c7',
  // Kleinreparaturklausel (#982): zwei neue Tabellen mit Bedingungen, keine Datenanweisung.
  '0146_kleinreparatur': '8893b35b8911b94486eb91450a61ec5960a590724c708e77944b11f083ba7763',
  // Vorwegabzug für Gewerbe (#1015): eine neue Tabelle mit Bedingungen, keine Datenanweisung.
  '0147_vorwegabzug_gewerbe': '35bb188583351ea00cbd971f56cbcf2f71fabbef3454107e749f04576fb08ca2',
  // Ratenvereinbarung (#988): drei neue Tabellen (Vereinbarung, Raten, Monate eines Mietrückstands), sonst nichts.
  '0148_ratenvereinbarung': '979d0215ee50c6c0912dcb8e09be8154facaba96f45942defd5f3e7922984d4c',
  // Zeitraum eines Belegs im Posteingang (#1029): eine Spalte an `uploads`, ohne Bedingung und ohne Datenanweisung.
  '0149_beleg_zeitraum': '929c9fb896e794e53128ef1372213e8516f54e4e06cabeff7b8ae81769a2a2b8',
  // Termine der Vorlage des Anschreibens (#1038): zwei neue Tabellen mit Bedingungen, sonst nichts.
  '0150_vorlage_termine': 'ec60781e186124ca7a3575311da04763764ebc408f2955790c1d9f66e6b5a4e9',
  '0151_mieternummer_druck': 'b093253e22558604ac6729e1124a0477a0f0a812e7bb549f84ef3f289dd7a494',
  // Meldungen (#893): Spalte `damages.kind`, dann der Neubau mit ihrer Bedingung und dem Stand `declined`.
  '0152_meldung': 'a570310d73f4303b9c61fe61c9c1382975c97c40a3d82a212850a7a5a42cb48d',
  '0153_meldung_bedingungen': 'c2d9a216f912635981b423d2ba3590f1e1afebd82db13e82be56c634474584be',
  // Leistungsbeginn ohne Ende an der Auswertung (#1028): eine Spalte an `assessments`, ohne Bedingung und ohne Datenanweisung.
  '0154_leistungsbeginn_auswertung': '30b32ac59085f9850a8b1096c8d723c68c72b7c9686f06c7a080f0bed637456f',
  '0155_forderung_zahlung': '8fa37f07491000f9db368346189b97208237fe1a720f90635826d8a72066429c',
  '0156_forderung_zahlung_bedingungen': 'f92337a5754841849a70aa30fa18400ba1005805ece55bb6ddf6c33d8966fd2d',
  '0157_kleinreparatur_zahlung_verschoben': '078f475a12e77eb979f02db9007b6709c4455fa99554ed975ea70a9e6f1fef6f',
  '0158_sonstige_forderungen': '19b692025d61ac3c45d501b8a2f5529948f318f3167bc0fbb5588ac7c49d5b64',
  '0159_kaution_forderung': '11b0c07e74c1737541d1464a2bdc75f95357bad43169c06aaf3c36b8c727acc4',
  // Tag der Rückgabe der Wohnung (#1071): Beginn der Verjährung nach § 548 BGB.
  '0160_rueckgabe_wohnung': 'e934e6ce000338f5fd40883a1d3d919c288f91829b1c184e14c929615b69560f',
  // Ratenvereinbarung über eine sonstige Forderung (#1036): Gegenstand `claim` mit Bestimmung.
  '0161_raten_forderung': '8c1e3296889c9aea7269d5beabc1b8101cf92bacd2d299928f883ae3878eb284',
  // Mieteinzug in einem anderen Programm (#1119): Monat am Objekt.
  '0162_mieten_anderswo': 'fd418fe7f1b58bc842e31bdf87379ea3605cecac39b947c051a24b83e9d8a1c9',
  // Merkmale der Wohnung (#1156): eigene Tabelle.
  '0163_wohnung_merkmale': '7a31b3ababba4138f165dbb8ec8c26a0b280c847e2a120c98fd46289137223e2',
  // Gespeicherte Ansichten der Berichte (#1147): eigene Tabelle.
  '0164_gespeicherte_ansichten': 'd4a57ab9bb4e46313ecf1fb983336ccfc9acb166a89c6192c53adbd52f0083e5',
  // Runde einer Mieterhöhung (#1154): zwei neue Tabellen, `rent_increases` bleibt, wie sie ist.
  '0165_mieterhoehung_runde': '3c65ebdd937aab8887e744b5b7a346de397ebf73e5565f5b9ba01d93fcace222',
  // Übergabe der Kaution an den Erwerber (#1169): `deposit_entries` neu gebaut mit einer weiteren Art, keine Datenanweisung.
  '0166_kaution_erwerber': '53fd2e63a394be50e77fa8c83ba0f08d22d7b0230451af63332d533bce96f6dd',
  // Leerstandsmiete je Einheit (#1199): eigene Tabelle.
  '0167_leerstandsmiete': 'a0fcf1f75f1194c3251103a1fbff887270f97600057bf25d6b6d720efe4caddc',
  // Schlüssel je Einheit und Objekt (#1198): zwei eigene Tabellen.
  '0168_schluessel': '81ec3c87999e246dac1feea85c795bde49f8a85e6d856b8afafd732e1b23c8e1',
  // Art der Arbeitskosten nach § 35a EStG (#698): eine Spalte an `cost_items`, ohne Bedingung.
  '0169_lohnanteil_art': '2ea9baab707c609fd63a63dc300bed74246ff0c5ee1392df630295762b881538',
  // Versand je Mieter (#699): eigene Tabelle, keine Datenanweisung.
  '0170_versand_je_mieter': '3b00af27c283a216ca3382b441ffe7228c1b0dd12ce22f0ce0a40816ddee42f7',
  // Einwendungen (#1016): eigene Tabelle, keine Datenanweisung.
  '0171_einwendungen': '178b7c69df02fb1fc59979705943567df2882601c823de3c088db9f968c66cf7',
  // Vermieter auf Berichten und Listen (#1223): ein Schalter in den Einstellungen, NULL heißt nein.
  '0172_vermieter_auf_blaettern': 'ec6d6fa137f196408977be91119618b22a36828687ebe4b50d20cd863d306ac1',
  // Termin zu Meldung oder Schaden (#1224): eine Spalte an `custom_reminders` samt Index, ohne Fremdschlüssel.
  '0173_termin_meldung': '44d72542119df5b4d88cb93bf3a5fea51b9dce0dbfdea07ba3b347e2c6002974',
  // #1148: Kaufpreis, Kaufnebenkosten und Kaufpreis des vermieteten Teils am Objekt
  '0174_kaufpreis': '03e063de59fa6ff77e0eabe22b635b1ce2c69cb0cca79432578ab5d8a2a66568',
  // Eigene Texte in Zahlungserinnerungen und im Schreiben zur Forderung (#1225): zwei eigene Tabellen.
  '0175_eigene_texte': '1a50c47ceb9e46a456c97748603ced6924bd11543dd87ef297ef64ee1bd993d4',
  // Freie Briefe (#1226): Vorlagen und abgelegte Briefe, zwei eigene Tabellen.
  '0176_freie_briefe': 'f872b2de43cdc69a7f1daa2fb8668c03a4c054b16b307b5b0ea2ec141b4360d3',
  // Dienstleister (#901): eigene Tabelle und die Spalte „Beauftragt“ am Schaden.
  '0177_dienstleister': 'a4309e49d91ad98e9eb29662e47067687e151f6bd30da28d80445eda21e37dd1',
  // #1148: Darlehen mit Aufteilung, Konditionen, Jahreswerten, Sondertilgungen und Belegen; sieben neue Tabellen
  '0178_darlehen': '58b931e83c1c34590c2807bd2e4d484d3a5d31b413335b03ec02989852d8c5bd',
  // #1148: „Prüfe ich später“ der Karte „Jahresauszüge der Bank“, eine Spalte in den Einstellungen
  '0179_darlehen_erinnerung': '9c4254de8cb1eeba057549fb6e23cb818342b38cdfa6fc3b578dc98b4624e7a9',
  // Nummer der Forderung (#1250): eine eigene Tabelle.
  '0180_forderung_nummer': '83c9f51e5e956e1982acda128e6a7fb390afe6d9e9e55e291a451bae71eefe76',
  // Marktlokation am Stromzähler (#1263): eine Spalte an `meters`, ohne Bedingung.
  '0181_marktlokation': '6ae78ebf60cd56a743fbcb6698d16ae7dba47f9d335245e97038a9048350b055',
  // #1148: Zuordnung einer Kostenposition zur Finanzierung, eine neue Tabelle
  '0182_zuordnung_finanzierung': '68520c2042ba54937f393c2831e8c8154e06db683da7a3d6c94d9eb0909f68e6',
  // #1243: Wer eine Änderung ausgelöst hat, zwei Spalten an `change_groups`, ohne Bedingung. Wird vor dem Merge ein anderer
  // PR davor eingereiht, wird der Schritt neu erzeugt und die Marke ersetzt.
  '0183_journal_ausloeser': '1ab9a0f16cc3ca0ad2dea563bb0102e073e8fbd918e31cc853591bc3d0f900f4',
  // Welche Dokumente aus Paperless-ngx schon geholt sind (#1246).
  '0184_paperless': '4c19fee6936972370b2077dede6250eb3f9f950500e8769c75cedb84c10fa7eb',
  // Welche Sendungen anderer Programme schon angenommen sind (#1247).
  '0185_schnittstelle_sendungen': 'b440a585eaa7083fb40217f1b7a1a559a42c445158482418e3ab5b9d28b00316',
  // Für welche Wohnungen ein Energieausweis gilt (#1074).
  '0186_ausweis_wohnungen': 'f9bd30ab3fde114dbe8ca7f19329fdf04de23ff8760d95819b7c8d6759ba3d24',
  // Der angelegte Stellplatz am Mietverhältnis (#1313).
  '0187_stellplatz_einheit': 'af22fc597dec2c90805c1ac025ea4fec29f557ce203202f8563206db909a80fa',
  // Nachberechnung (#1021)
  '0188_nachberechnung': '031bfbc8386b31dd6ea84147fb8b3fe757393131a9c5f57d34c04cda9d6c3632',
  // Stromzähler mit zwei Tarifen (#1023).
  '0189_zwei_tarife': '42820396e446b127f19bd4108152dc2058992ccace82b183fdb085ffcf672d9d',
  // Leistungszeitraum je Zeile einer E-Rechnung, Buchen nach Zahlung (#1033).
  '0190_zeilenzeitraum': '8fa0a111d04b4c2d996711674c7a669e9ec83a99464cbe79fc0f080d88dd8076',
  // Tagessummen je Import und Umsätze mit offener Frage (#1324).
  '0191_bank_tage_je_import': '7e5952733a3f4ae58dedefbfe4eb5c5bbdd1149807507758b87c80c65f4ff319',
  // Kontoauszug als CSV: Format und ausgelassene Tage (#1018, #1321).
  '0192_kontoauszug_csv': '3dd54e2707eb5e196d725832ca0047f98ecae7df6b3c11469b2aa20c91757ee5',
  // Abgelehnte Auszüge, an die das Konto erinnert (#1409).
  '0193_abgelehnte_auszuege': '99659eae46192dc31b4b588d2097d658faaf39778b02b67b3f659363394bf0cd',
}

test('ein bereits veröffentlichter Migrationsschritt ist unverändert', async () => {
  for (const m of await loadMigrations()) {
    const erwartet = VEROEFFENTLICHT[m.tag]
    if (!erwartet) continue // ohne Marke: das meldet der Test darunter
    assert.equal(
      m.hash,
      erwartet,
      `Der Schritt ${m.tag} wurde nachträglich verändert. Das darf nicht sein: Wer ihn schon ` +
        `angewendet hat, behält die alte Fassung, und ab da weichen zwei Datenbestände ` +
        `voneinander ab, die sich für denselben halten. Korrigiert wird mit einem neuen Schritt.`,
    )
  }
})

// Die Liste hatte Lücken: 14 Schritte waren veröffentlicht, aber nicht eingetragen, und der Wächter oben übersprang sie
// still („ein neuer Schritt“). Seitdem gilt: Jeder Schritt der Kette trägt eine Marke. Ein neuer Schritt bekommt sie im
// selben PR, vor dem Merge, denn jeder Push auf main veröffentlicht das Image `:main`.
test('jeder Migrationsschritt trägt eine Marke in VEROEFFENTLICHT', async () => {
  const ohne = (await loadMigrations()).filter((m) => VEROEFFENTLICHT[m.tag] === undefined).map((m) => `'${m.tag}': '${m.hash}',`)
  assert.deepEqual(ohne, [], 'Marke in VEROEFFENTLICHT eintragen (die Zeile steht fertig hier), im selben PR wie der Schritt')
  const tags = new Set((await loadMigrations()).map((m) => m.tag))
  assert.deepEqual(Object.keys(VEROEFFENTLICHT).filter((tag) => !tags.has(tag)), [], 'Marke ohne Schritt: Ein Schritt wird nie gelöscht')
})

test('die Marke hängt wirklich am Inhalt', () => {
  assert.notEqual(hashOf('CREATE TABLE a (id text)'), hashOf('CREATE TABLE a (id text );'))
  assert.equal(hashOf('gleich'), hashOf('gleich'))
})

// Git stellt Textdateien beim Auschecken unter Windows auf CRLF um. Ohne Normalisierung hinge
// die Marke am Betriebssystem, und der Test oben schlüge auf einem frisch geklonten
// Windows-Rechner fehl, auf dem Linux-Runner der CI aber nicht. Eine Marke, die vom Rechner
// abhängt, taugt nicht als Marke.
test('die Marke ist auf jedem System dieselbe, egal welche Zeilenenden', () => {
  const lf = 'CREATE TABLE a (id text);\n--> statement-breakpoint\nCREATE TABLE b (id text);\n'
  const crlf = lf.replace(/\n/g, '\r\n')
  assert.equal(hashOf(crlf), hashOf(lf))
  assert.deepEqual(splitStatements(crlf), splitStatements(lf))
})

test('Anweisungen werden an der Marke von drizzle-kit zerlegt', () => {
  assert.deepEqual(splitStatements('EINS;\n--> statement-breakpoint\nZWEI;'), ['EINS;', 'ZWEI;'])
  assert.deepEqual(splitStatements('  NUR EINE;  '), ['NUR EINE;'])
  assert.deepEqual(splitStatements(''), [])
})

// `JSON.parse` liefert `any`, und ein `any` nimmt jede Behauptung widerspruchslos an. Der
// Bauweg (scripts/embed-migrations.mjs) prüft an denselben Stellen und sagt, was fehlt; dieser
// Weg hier ist der, den ein Vermieter tatsächlich geht, und darf nicht weniger können.
test('eine kaputte Buchführung wird nicht durchgewinkt, sondern benannt', () => {
  const kaputt: [string, unknown, RegExp][] = [
    ['gar kein Objekt', 42, /kein Feld/],
    ['kein entries', { schritte: [] }, /kein Feld/],
    ['entries ist keine Liste', { entries: 'nein' }, /keine Liste/],
    ['entries ist leer', { entries: [] }, /keinen einzigen/],
    ['Eintrag ohne Felder', { entries: [{}] }, /braucht die Felder/],
    ['Tippfehler im Feldnamen', { entries: [{ tag: 'x', wann: 1 }] }, /braucht die Felder/],
    ['tag ist leer', { entries: [{ tag: '', when: 1 }] }, /kein brauchbares .tag/],
    ['when ist Text', { entries: [{ tag: 'x', when: '1' }] }, /kein brauchbares .when/],
    ['when ist NaN', { entries: [{ tag: 'x', when: Number.NaN }] }, /kein brauchbares .when/],
  ]
  for (const [was, raw, erwartet] of kaputt) {
    assert.throws(() => parseJournal(raw, 'journal.json'), erwartet, was)
  }
  // Und was in Ordnung ist, kommt durch.
  assert.deepEqual(parseJournal({ entries: [{ tag: '0000_x', when: 5, extra: 'egal' }] }, 'journal.json'), [
    { tag: '0000_x', when: 5 },
  ])
})

// `undefined` darf nicht still zu NULL werden: In SQL ist `= NULL` nie wahr, eine Abfrage käme
// also leer zurück, und niemand erführe warum.
test('undefined an die Datenbank ist ein Fehler mit Ansage, kein stilles NULL', () => {
  assert.throws(() => toSqlValue(undefined), /undefined/)
  assert.throws(() => toSqlValue({ a: 1 }), /lässt sich nicht an SQLite übergeben/)
  // Was erlaubt ist, geht unverändert durch; `null` bleibt ausdrücklich `null`.
  assert.equal(toSqlValue(null), null)
  assert.equal(toSqlValue(42), 42)
  assert.equal(toSqlValue('Meier'), 'Meier')
  assert.equal(toSqlValue(true), 1)
  assert.equal(toSqlValue(false), 0)
})

// Beim Neubau einer Tabelle schreibt drizzle-kit eine Prüfbedingung, die eine Spalte mit dem
// Tabellennamen anspricht, mit dem Namen des Zwischenstands (`"__new_closed_settlements"."settlement"`).
// Das SQLite unter Node und im Linux-Bun schreibt den Verweis beim Umbenennen mit; das SQLite des
// Systems unter macOS nicht, und dort scheiterte der Schritt mit „no such column“: Die
// Programmdatei startete nach dem Update ohne Datenbank (#92, gefunden auf dem macOS-Runner).
// Prüfbedingungen sprechen ihre Spalten deshalb unqualifiziert an, und dieser Test hält es für
// jeden Schritt fest.
test('kein Migrationsschritt verweist auf einen Zwischenstand beim Neubau', async () => {
  for (const m of await loadMigrations()) {
    for (const statement of m.statements) {
      assert.doesNotMatch(statement, /"__new_[a-z_]+"\./, `${m.tag}: Verweis auf eine Spalte des Zwischenstands`)
    }
  }
})

// Kette gleich schema.ts (#316, Plan S1-10): Wer die Schritte eines Zweigs nach dem Umstellen auf `main` neu nummeriert
// oder neu erzeugt, kann eine Spalte, eine Bedingung oder einen Index verlieren, ohne dass ein anderer Test es merkt
// (die Marken prüfen nur den Inhalt jedes Schritts, nicht das Ergebnis). Verglichen wird zweimal: der Stand des letzten
// Schnappschusses gegen schema.ts (drizzle-kit hätte nichts zu erzeugen), und eine Datenbank aus der Kette gegen eine,
// die drizzle-kit in einem Zug aus schema.ts anlegt. Die Reihenfolge der Spalten und Indizes zählt nicht: Ein angefügtes
// `ALTER TABLE … ADD` hängt hinten an, die Tabelle aus einem Zug nimmt die Reihenfolge des Schemas.
test('Kette gleich schema.ts: Schnappschuss und Datenbank aus allen Schritten entsprechen dem Schema', async () => {
  const current = await generateSQLiteDrizzleJson(schema)
  const entries = parseJournal(JSON.parse(fs.readFileSync(path.join(migrationsDir, 'meta', '_journal.json'), 'utf8')), '_journal.json')
  const last = entries.at(-1)
  if (!last) return assert.fail('Das Journal nennt keinen Schritt')
  const snapshot = JSON.parse(fs.readFileSync(path.join(migrationsDir, 'meta', `${last.tag.slice(0, 4)}_snapshot.json`), 'utf8'))
  assert.deepEqual(await generateSQLiteMigration(snapshot, current), [], `schema.ts weicht vom Schnappschuss nach ${last.tag} ab; fehlt ein Schritt?`)

  const fromSchema = new DatabaseSync(':memory:')
  for (const statement of await generateSQLiteMigration(await generateSQLiteDrizzleJson({}), current)) fromSchema.exec(statement)
  const fromChain = new DatabaseSync(':memory:')
  fromChain.exec('PRAGMA foreign_keys = OFF')
  for (const m of await loadMigrations()) for (const statement of m.statements) fromChain.exec(statement)
  const byText = (a: unknown, b: unknown) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)
  const shape = (db: DatabaseSync) => db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations' ORDER BY name").all().map((row) => {
    const name = String(row.name)
    return {
      name,
      columns: db.prepare(`PRAGMA table_xinfo("${name}")`).all().map(({ cid: _cid, ...c }) => c).sort(byText),
      foreignKeys: db.prepare(`PRAGMA foreign_key_list("${name}")`).all().map(({ id: _id, seq: _seq, ...f }) => f).sort(byText),
      indexes: db.prepare(`PRAGMA index_list("${name}")`).all().map(({ seq: _seq, ...i }) => ({ ...i, columns: db.prepare(`PRAGMA index_info("${String(i.name)}")`).all().map((c) => c.name) })).sort(byText),
      // drizzle-kit schreibt jede Bedingung in eine eigene Zeile, beim Anlegen wie beim Neubau
      checks: String(row.sql).split('\n').map((l) => l.trim().replace(/,$/, '')).filter((l) => l.startsWith('CONSTRAINT ')).sort(),
    }
  })
  const chain = shape(fromChain)
  assert.ok(chain.some((t) => t.checks.length > 0), 'ohne Bedingungen prüfte der Vergleich nichts')
  assert.deepEqual(chain, shape(fromSchema))
})
