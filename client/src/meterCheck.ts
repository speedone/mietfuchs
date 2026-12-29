// Die Ampel „Zählerstände“ im Cockpit, ohne DOM prüfbar.
import type { CaptureMethod, CostItem, Meter, MeterType, Notice, SelfPotView, Unit } from './types'
import { servesUnit } from '../../shared/heatingPeriod.ts'
import { missingDevicesLines } from './heatingSelfView'
import { todoRuleOf } from '../../shared/heatingTodo.ts'
import { meterTypesInUse } from './cockpitChecks'
import { andList } from '../../shared/wording.ts'
import { sentences } from '../../shared/noticeText.ts'
import { plantOfSubject } from './notices'

// Verbrauchsangaben des Servers je Zähler (gleiche Form wie auf der Zähler-Seite). `notices` trägt dieselben
// Meldungen wie `warnings` mit Code; ein älterer Server schickt sie nicht.
// `periodCovered`: Decken Ablesungen den gewählten Zeitraum (Regel des Servers, `readingsCoverPeriod` in calc.ts)?
// `readingCount` zählt alle Ablesungen aller Jahre und sagt das ab dem zweiten Jahr nicht mehr; es gilt nur noch,
// wenn ein älterer Server das Feld nicht schickt.
// `periodGap`: die Tage ohne Ablesung; `periodSlack`: Tage am Rand, die fehlen, aber im Spielraum des Servers liegen;
// `lastReadingOn`: die jüngste Ablesung überhaupt; `longUnread`: sie liegt weiter als der Spielraum vor dem Zeitraum.
type Span = { from: string; to: string }
export type MeterConsumption = { meterId: string; readingCount: number; periodCovered?: boolean; periodGap?: Span | null; periodSlack?: Span[]; lastReadingOn?: string | null; longUnread?: boolean; warnings: string[]; notices?: Notice[] }
const uncovered = (c: MeterConsumption): boolean => (c.periodCovered === undefined ? c.readingCount < 2 : !c.periodCovered)

// Die abgelaufene Eichfrist (Heizung PR 21) ist eine Warnung und keine Sperre: Mietfuchs rechnet mit den
// Werten, und die Stände sind vollständig. Sie macht einen Zähler deshalb nicht unvollständig, sondern hat im
// Cockpit eine eigene gelbe Zeile (Prüfung des Plans, M1).
// Ob eine Meldung die Stände fraglich macht, sagt ihre Stufe (Browserprüfung 0.16.0, M1): Ein Hinweis wie die
// geschätzte Ablesung (#98) nennt nur etwas, Anfang und Ende sind da. Warnungen und Fehler zu den Ständen (negativer
// Verbrauch, zwei Ablesungen am selben Tag, Wechsel ohne Endstand) verschieben Geld zwischen Mietern und bleiben rot.
const CALIBRATION_CODE = 'meter.calibration-overdue'
// Ein abgelöster Zähler, der vergessen sein kann (#1496): ebenso eine eigene gelbe Zeile, denn die Stände gelten als vollständig.
const LATE_SWAP_CODE = 'meter.replaced-late'
const readingProblems = (c: MeterConsumption): number =>
  c.notices
    ? c.notices.filter((n) => (n.level === 'warning' || n.level === 'error') && n.code !== CALIBRATION_CODE && n.code !== LATE_SWAP_CODE).length
    : c.warnings.length

// Welche Zähler für die verbrauchsabhängige Umlage zählen und welchen davon Anfang oder Ende
// fehlt oder deren Stände unplausibel sind.
export function meterReadiness(
  meters: Meter[],
  consumption: MeterConsumption[],
  meterTypes: ReadonlySet<MeterType | null | undefined>,
): { relevant: Meter[], incomplete: Meter[] } {
  // Der Hauptzähler (ohne Wohnung) zählt mit (#136): Seit #116 kann er die Verteilbasis sein, und
  // fehlt dann sein Endstand, stimmt die Abrechnung nicht, obwohl alle Wohnungszähler vollständig sind.
  const relevant = meters.filter((m) => meterTypes.has(m.type))
  const incomplete = relevant.filter((m) => {
    const c = consumption.find((x) => x.meterId === m.id)
    return !c || uncovered(c) || readingProblems(c) > 0
  })
  return { relevant, incomplete }
}

// Die Auswahl der Zähler aus den Kostenpositionen des Zeitraums (#693), eine für Cockpit und Seite Zähler: `relevant`
// zählt die grüne Cockpit-Zeile „Zählerstände“, `incomplete` meldet die rote und trägt auf der Seite Zähler den Satz zur
// Lücke. Ohne Umlage nach Verbrauch im Zeitraum (auch im laufenden Jahr, solange keine solche Position erfasst ist)
// meldet sie keinen, ebenso wenig einen Zähler einer Sparte, nach der nichts umgelegt wird.
export function reportedMeters(meters: Meter[], consumption: MeterConsumption[], periodItems: CostItem[]): { relevant: Meter[], incomplete: Meter[] } {
  return meterReadiness(meters, consumption, meterTypesInUse(periodItems))
}

// Ein Datum deutsch, aus der Zeichenkette gebaut, damit keine Zeitzone einen Tag verschiebt.
const day = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
const utc = (iso: string): number => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))
const daysIn = (s: Span): number => Math.round((utc(s.to) - utc(s.from)) / 86400000) + 1

// Der Text der roten Cockpit-Zeile „Zählerstände“: je Zähler die Tage ohne Ablesung, wenn der Server sie nennt. Sagt
// der Server, dass ein Zähler schon vor dem Zeitraum länger nicht abgelesen wurde (`longUnread`), nennt ein Satz den
// Tag und den Weg für einen getauschten Zähler. **Zum Löschen rät die Zeile nie** (Durchsicht): Mit dem Zähler gingen
// seine Ablesungen, und eine offene Abrechnung früherer Jahre rechnete die Wohnung dann ohne Zähler.
export function incompleteDetail(incomplete: Meter[], consumption: MeterConsumption[]): string {
  const of = (m: Meter) => consumption.find((x) => x.meterId === m.id)
  const names = incomplete.map((m) => {
    const gap = of(m)?.periodGap
    return gap ? `${m.name} (${gapPhrase(gap)})` : m.name
  })
  const idle = incomplete.flatMap((m) => {
    const on = idleSince(of(m))
    return on ? [`${m.name} (zuletzt abgelesen am ${day(on)})`] : []
  })
  const late = incomplete.some((m) => startsLate(of(m)))
  const list = `Anfang/Ende fehlt oder unplausibel bei: ${andList(names)}`
  const more = [
    ...(idle.length > 0 ? [`Schon länger nicht abgelesen: ${andList(idle)}. Wurde ein solcher Zähler getauscht, ${REPLACED_WAY}`] : []),
    ...(late ? [LATE_WAY] : []),
  ]
  return more.length === 0 ? list : `${list}. ${more.join(' ')}`
}

// Die Teile der Zeile, die auch am Zähler stehen (#693): eine Regel für Cockpit und Seite Zähler.
const gapPhrase = (gap: Span): string => `ohne Ablesung vom ${day(gap.from)} bis ${day(gap.to)}`
const idleSince = (c: MeterConsumption | undefined): string | null => (c?.longUnread && c.lastReadingOn ? c.lastReadingOn : null)
// Liegt nach der Lücke noch eine Ablesung, fehlt nicht der Endstand, sondern der Anfang (oder ein Stück mittendrin):
// Dann nennt ein Satz das Einbaudatum, das jeder Zähler tragen kann und ab dem der Server Ablesungen verlangt.
const startsLate = (c: MeterConsumption | undefined): boolean => !!c?.periodGap && !!c.lastReadingOn && c.lastReadingOn > c.periodGap.to
const REPLACED_WAY = 'erfassen Sie die erste Ablesung des neuen Geräts als Zählerwechsel.'
const LATE_WAY = 'Wurde der Zähler erst im Zeitraum eingebaut, tragen Sie am Zähler das Einbaudatum ein.'

// Der Satz am Zähler auf der Seite Zähler (#693): dieselben Tage und Auswege wie die Cockpit-Zeile, für einen Zähler.
// Gefragt wird nur die Angabe des Servers (`periodGap`); ohne sie (gedeckt, älterer Server) steht nichts da, und die
// Zelle sagt wie bisher „zu wenig Ablesungen“. Wer vom Cockpit über „Hier beheben“ kommt, sieht so, welcher Zähler
// gemeint ist. Ob der Satz erscheint, entscheidet die Seite mit `reportedMeters`: nur an Zählern, die das Cockpit meldet.
export function gapNotice(c: MeterConsumption | undefined): string | null {
  const gap = c?.periodGap
  if (!gap) return null
  const phrase = gapPhrase(gap)
  const idle = idleSince(c)
  return [
    `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)}.`,
    ...(idle ? [`Zuletzt abgelesen am ${day(idle)}. Wurde der Zähler getauscht, ${REPLACED_WAY}`] : []),
    ...(startsLate(c) ? [LATE_WAY] : []),
    // #1560: Abgelesen ist nur vor der Lücke, also fehlt der Stand zu ihrem letzten Tag. Bei einem lange nicht abgelesenen
    // Zähler steht stattdessen der Satz zum Tausch.
    ...(!idle && c?.lastReadingOn && c.lastReadingOn < gap.from ? [`Es fehlt der Stand zum ${day(gap.to)}.`] : []),
  ].join(' ')
}

// #1560: Der Zähler, den „Hier beheben → Zähler“ zeigt, wenn der Hinweis an der Wohnung hängt: zuerst einer mit Lücke im Zeitraum,
// sonst der erste der Wohnung. Ein Zimmer ohne eigenen Zähler hängt an dem seiner Wohnung. `null`, wenn es keinen gibt.
export function unitJumpMeter(unitId: string, meters: readonly Meter[], consumption: readonly MeterConsumption[], units: readonly Pick<Unit, 'id' | 'parentUnitId'>[] = []): string | null {
  const at = (id: string | null | undefined) => meters.filter((m) => !!id && m.unitId === id)
  const room = at(unitId)
  const own = room.length > 0 ? room : at(units.find((u) => u.id === unitId)?.parentUnitId)
  const withGap = own.find((m) => consumption.some((c) => c.meterId === m.id && !!c.periodGap))
  return (withGap ?? own[0])?.id ?? null
}

// Ruhiger Zusatz der grünen Zeile: Tage am Rand des Zeitraums, die keine Ablesung deckt und die der Server hinnimmt.
// Die Abrechnung rechnet diese Tage nicht mit; wer es weiß, kann den Stand zum Stichtag nachtragen.
export function slackDetail(relevant: Meter[], consumption: MeterConsumption[]): string {
  const parts = relevant.flatMap((m) => (consumption.find((x) => x.meterId === m.id)?.periodSlack ?? []).map((s) => {
    const n = daysIn(s)
    return `${m.name} vom ${day(s.from)} bis ${day(s.to)} (${n} ${n === 1 ? 'Tag' : 'Tage'})`
  }))
  return parts.length === 0 ? '' : ` Nicht erfasst und in der Abrechnung nicht mitgerechnet: ${andList(parts)}.`
}

// Zähler, deren Eichfrist laut Angabe des Vermieters vor einer Ablesung des Zeitraums abgelaufen ist.
const metersWith = (code: string, meters: Meter[], consumption: MeterConsumption[]): Meter[] => {
  const ids = new Set(consumption.filter((c) => (c.notices ?? []).some((n) => n.code === code)).map((c) => c.meterId))
  return meters.filter((m) => ids.has(m.id))
}
export const overdueMeters = (meters: Meter[], consumption: MeterConsumption[]): Meter[] => metersWith(CALIBRATION_CODE, meters, consumption)

// Zähler, die als ausgetauscht gelten, aber vergessen sein können.
export const lateSwapMeters = (meters: Meter[], consumption: MeterConsumption[]): Meter[] => metersWith(LATE_SWAP_CODE, meters, consumption)
export const lateSwapDetail = (late: Meter[]): string =>
  `${late.length === 1 ? 'Gilt' : 'Gelten'} als ausgetauscht, weil dort ein neuer Zähler beginnt: ${andList(late.map((m) => m.name))}. ${late.length === 1 ? 'Hängt er noch, tragen Sie seinen Stand nach; ist er ausgebaut, steht am Zähler, was die Frage erledigt.' : 'Hängen sie noch, tragen Sie ihre Stände nach; sind sie ausgebaut, steht am Zähler, was die Frage erledigt.'}`

// Positionen „Heizung und Warmwasser“, bei denen ein Mieter mangels Verbrauchsanteil kürzen darf
// (#140). Für sie sind Ablesungen sehr wohl nötig. Gelesen wird der Hinweis der Berechnung und
// nicht noch einmal die Regel angewendet: Sie hängt an Teilnehmern, Mischfällen und der Frage, was
// nach § 2 HeizkostenV als Wohnung zählt (shared/heating.ts), und zweimal hingeschrieben sagten
// Cockpit und Abrechnung irgendwann Verschiedenes. Eine Abrechnung ohne Hinweise (vor #112
// abgeschlossen) ergibt eine leere Liste.
export function heatingWithoutConsumption(settlement: { notices?: Notice[] }): string[] {
  return (settlement.notices ?? [])
    .filter((n) => n.code === 'heating.not-by-consumption' && n.subject?.kind === 'costItem')
    .map((n) => n.subject?.id ?? '')
}

// Der Text der Cockpit-Zeile „Eichfrist“ (Heizung PR 21): eine Warnung zum Prüfen, kein sicherer Fehler, denn
// eine Verlängerung im Stichprobenverfahren (§ 35 MessEV) ist am Zähler nicht zu sehen.
export function calibrationDetail(overdue: Meter[]): string {
  return `Eichfrist abgelaufen bei: ${andList(overdue.map((m) => m.name))}. Mietfuchs rechnet mit den Werten; bestreitet ein Mieter sie, müssen Sie beweisen, dass sie stimmen. ` +
    'Hat der Messdienst die Frist im Stichprobenverfahren verlängern lassen, tragen Sie das verlängerte Jahr am Zähler ein.'
}

// Die eigene Heizkostenabrechnung in der Zeile „Zählerstände“ (#721): Bei `method: 'self'` verteilt Mietfuchs die
// Heizkosten nach Ablesungen der Heizperiode, ohne dass eine Position den Schlüssel „nach Zähler“ trägt; die Zeile
// sagte „Ablesungen nicht erforderlich“. Wie bei `heatingWithoutConsumption` wird gelesen, was die Berechnung meldet
// (`heating.self-incomplete` an der Anlage), und nicht noch einmal ihre Regel angewendet: Sie kennt Stichtage,
// Zwischenablesungen, Gerätewechsel und Schätzungen nach § 9a. Genannt wird je Befund der erste Satz, der sagt, was fehlt.
// `null`: keine eigene Heizkostenabrechnung in dieser Abrechnung, oder sie verteilt nach einer Vereinbarung „nach
// Wohnfläche“ und braucht keine Ablesungen. `target`: wo eingetragen wird, die Seite Zähler bei einem fehlenden oder
// widersprüchlichen Stand, sonst die Seite Heizkosten (Werte des Ablesedienstes, Anteil nach Verbrauch, Vorrat).
// #757 Punkt 4: `pots` für die fehlenden Geräte; dieselben Sätze wie die Zeile „Ablesungen vollständig“ in „Was fehlt
// noch“ (`missingDevicesLines`), und dieselben Hinweise zum Thema Ablesungen (`todoRuleOf`, shared/heatingTodo.ts).
type SelfStatementRef = { plantId: string; from: string; to: string; self?: { ok: boolean; agreedArea?: true; capture?: CaptureMethod; pots?: readonly SelfPotView[] } }
export type SelfHeatingReadings =
  | { state: 'complete'; detail: string }
  // `cta`: die Beschriftung des Knopfs, wo sie von der Vorgabe abweicht (fehlende Geräte: erst anlegen, Durchsicht von
  // #757, B3).
  | { state: 'incomplete'; detail: string; lines: string[]; plantId: string; target: 'zaehler' | 'heizkosten'; cta?: string }
const READING_MISSING = /fehlt ein Stand|Endstand des alten Geräts|zwei verschiedene Stände|weniger als vorher|tragen Sie die Stände ein/
export function selfHeatingReadings(settlement: { heating?: readonly SelfStatementRef[]; notices?: Notice[] }): SelfHeatingReadings | null {
  const own = (settlement.heating ?? []).filter((h) => h.self && !h.self.agreedArea)
  const first = own[0]
  if (!first) return null
  const plantIds = new Set(own.map((h) => h.plantId))
  // `heating.share-invalid` (#690): der fehlende oder ungültige Anteil nach Verbrauch, früher unter „unvollständig“.
  const open = (settlement.notices ?? []).filter((n) => (n.code === 'heating.self-incomplete' || n.code === 'heating.share-invalid') && plantIds.has(plantOfSubject(n.subject) ?? ''))
  const intro = 'Die Heizkosten werden nach der Heizkostenverordnung mit Ablesungen verteilt.'
  if (open.length > 0) {
    const lines = [...new Set(open.map((n) => (sentences(n.text)[0] ?? n.text).trim()))]
    const service = own.some((h) => h.self?.capture === 'serviceValues')
    const target = !service && lines.some((l) => READING_MISSING.test(l)) ? 'zaehler' : 'heizkosten'
    return { state: 'incomplete', detail: `${intro} Für die eigene Heizkostenabrechnung fehlt noch:`, lines, plantId: plantOfSubject(open[0]?.subject) ?? first.plantId, target }
  }
  // #757 Punkt 4: Verteilt die Abrechnung, aber ohne Geräte (nur nach Fläche) oder mit einer Warnung zu den Ablesungen,
  // ist die Zeile nicht „vollständig“. Gelesen wird, was „Was fehlt noch“ dazu sagt, keine eigene Regel.
  const devices = own.flatMap((h) => (h.self?.pots ? missingDevicesLines({ capture: h.self.capture ?? 'heatMeter', pots: [...h.self.pots] }, 'auf der Seite Heizkosten').map((l) => ({ l, h })) : []))
  const readings = (settlement.notices ?? []).filter((n) => {
    const rule = todoRuleOf(n.code)
    return 'step' in rule && rule.step === 'readings' && (n.level === 'warning' || n.level === 'error') && plantIds.has(plantOfSubject(n.subject) ?? '')
  })
  if (devices.length > 0 || readings.length > 0) {
    // Fehlen Geräte, sagen ihre Sätze es (der Hinweis „Kein Verbrauch erfasst“ dazu wiederholte es nur).
    const lines = [...new Set(devices.length > 0 ? devices.map((d) => d.l) : readings.map((n) => (sentences(n.text)[0] ?? n.text).trim()))]
    const at = devices[0]?.h ?? own.find((h) => readings.some((n) => plantOfSubject(n.subject) === h.plantId)) ?? first
    const service = at.self?.capture === 'serviceValues'
    const cta = devices.length === 0 ? {} : { cta: service ? 'Werte eintragen' : 'Geräte anlegen' }
    return { state: 'incomplete', detail: `${intro} Für die eigene Heizkostenabrechnung fehlt noch:`, lines, plantId: at.plantId, target: service ? 'heizkosten' : 'zaehler', ...cta }
  }
  const broken = own.find((h) => h.self && !h.self.ok)
  if (broken) {
    return { state: 'incomplete', detail: `${intro} Die eigene Heizkostenabrechnung ist noch unvollständig; was fehlt, steht auf der Seite Heizkosten.`, lines: [], plantId: broken.plantId, target: 'heizkosten' }
  }
  const spans = [...new Set(own.map((h) => `${day(h.from)} bis ${day(h.to)}`))]
  return { state: 'complete', detail: `Eigene Heizkostenabrechnung: Die Stände für die ${spans.length === 1 ? 'Heizperiode' : 'Heizperioden'} ${andList(spans)} sind vollständig.` }
}

// #761 (Durchsicht K3): „Hier beheben → Zähler“ mit dem Bezug `heatingDevices` (Geräte einer Anlage mit eigener
// Heizkostenabrechnung). Geöffnet wird ein Gerät einer Wohnung, die die Anlage versorgt: zuerst eines, dem für den Zeitraum
// etwas fehlt (`reported`), sonst das erste. Ohne Gerät `null`: Dann ist eins anzulegen, die Seite bleibt oben.
const DEVICE_TYPES: readonly MeterType[] = ['hkv', 'waerme', 'warmwasser']
export function heatingDeviceMeter(
  plantId: string,
  plants: readonly { id: string; units: readonly { unitId: string }[] | null }[],
  units: readonly Pick<Unit, 'id' | 'noConnection' | 'parentUnitId'>[],
  meters: readonly Pick<Meter, 'id' | 'unitId' | 'type' | 'heatingPlantId'>[],
  reported: ReadonlySet<string>,
): string | null {
  const plant = plants.find((p) => p.id === plantId)
  if (!plant) return null
  const served = new Set(units.filter((u) => servesUnit(plant, { id: u.id, noConnection: u.noConnection, parentUnitId: u.parentUnitId })).map((u) => u.id))
  const devices = meters.filter((m) => m.unitId !== null && served.has(m.unitId) && !m.heatingPlantId && DEVICE_TYPES.includes(m.type))
  return (devices.find((m) => reported.has(m.id)) ?? devices[0])?.id ?? null
}
