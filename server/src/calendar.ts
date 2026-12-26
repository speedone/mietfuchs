// Kalenderdatei (#801, PR 8, Entwurf docs/superpowers/specs/2026-12-04-wartung-design.md, 9.3 und 9.4): die Einträge
// aus „Demnächst fällig“ (upcomingDeadlines.ts) als iCalendar nach RFC 5545, selbst geschrieben, ohne Bibliothek. Rein,
// ohne Uhr: Den Zeitpunkt (`DTSTAMP`) reicht die Route herein.
//
// Gelesen in RFC 5545: 3.1 (Zeilen höchstens 75 Oktette ohne CRLF, Fortsetzung mit einem Leerzeichen), 3.3.4 (DATE),
// 3.3.11 (TEXT: `\\`, `\;`, `\,`, `\n`; keine Steuerzeichen außer Tab), 3.6.1 (VEVENT: `DTEND` eines ganztägigen
// Ereignisses ist ausschließend, also der Folgetag), 3.8.4.7 (UID), 3.8.7.2 (DTSTAMP in UTC).
//
// **Datensparsamkeit** (Entwurf 9.3, docs/datenschutz.md): Ein Kalenderprogramm kann die Datei an einen Dienst im Netz
// weitergeben. Deshalb nennt jedes Ereignis nur Art, Objekt und Wohnung, nie einen Betrag. Namen der Mieter und die
// Notiz eines eigenen Termins (freier Text, oft mit Namen) stehen nur mit `names` in `DESCRIPTION`, nie im Titel; die
// Abo-Adresse liefert immer ohne. Die Kaution nach Auszug hat keine gesetzliche Frist (ihr Datum ist das Mietende) und
// bleibt draußen.
//
// **Keine Wiederholungsregel** (`RRULE`) für wiederkehrende eigene Termine, abweichend vom Entwurf 9.3: Die UID trägt
// nach E13 den Tag; nach „Erledigt“ rückt der Termin weiter und bekommt eine neue UID. Eine importierte Reihe mit der
// alten UID liefe im Kalender weiter und verdoppelte jeden folgenden Termin. Je Termin steht deshalb nur der nächste
// Tag da, die Wiederholung im Text; das Abo bringt den nächsten von selbst.
import { isCalendarDay } from '../../shared/calendarDay.ts'
import type { UpcomingDeadline } from '../../shared/types.ts'
import { germanDate } from '../../shared/law/register.ts'
import { dayAfter } from '../../shared/time/day.ts'
import { dutyBundleCount, type DutyItem } from '../../shared/dutyBundle.ts'
import { andList } from '../../shared/wording.ts'
import { calendarUid } from './upcomingDeadlines.ts'
import { INVOICE_DUE_SENTENCE } from '../../shared/invoiceNumber.ts'

// Fenster der Datei: zwei Jahre ab heute (Entwurf 9.1); das Cockpit zeigt 90 Tage.
export const CALENDAR_HORIZON_DAYS = 730

export type CalendarEntry = { item: UpcomingDeadline; propertyId: string; propertyName: string }
export type CalendarOptions = { stamp: Date; names: boolean }

// TEXT nach RFC 5545, 3.3.11. Steuerzeichen außer Tab fallen weg; ein Zeilenumbruch wird `\n`.
export function escapeText(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n')
}

// Eine Inhaltszeile, gefaltet nach höchstens 75 Oktetten (ohne CRLF), Fortsetzung mit einem Leerzeichen, das zur
// Länge der Fortsetzungszeile zählt. Gefaltet wird nur zwischen ganzen Zeichen (Codepunkten), nie mitten in UTF-8.
const MAX_OCTETS = 75
export function foldLine(line: string): string {
  const parts: string[] = []
  let current = ''
  let size = 0
  for (const char of line) {
    const octets = Buffer.byteLength(char, 'utf8')
    if (size + octets > MAX_OCTETS) {
      parts.push(current)
      current = ' '
      size = 1
    }
    current += char
    size += octets
  }
  parts.push(current)
  return parts.join('\r\n')
}

const dateValue = (day: string): string => day.replaceAll('-', '')
// SEQUENCE (RFC 5545, 3.8.7.4; Durchsicht K2): Ein Kalender übernimmt eine geänderte Fassung derselben UID nur mit
// höherer Zahl. Gezählt in Minuten seit 2026 nach dem Zeitpunkt der Datei, also bei jeder neuen Datei höher, auch ohne
// Änderung; ein Hash des Inhalts wäre nicht monoton. Passt bis über das Jahr 4000 in eine 32-Bit-Zahl, nie negativ.
const SEQUENCE_EPOCH = Date.UTC(2026, 0, 1)
const sequenceOf = (at: Date): number => Math.max(0, Math.floor((at.getTime() - SEQUENCE_EPOCH) / 60_000))
const stampValue = (at: Date): string => `${at.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`

// Titel und Text eines Eintrags. Wohnung und Gerät gehören zum Titel, der Mieter nie.
type Wording = { title: string; details: string[]; personal: string[] }
function wordingOf(item: UpcomingDeadline): Wording | null {
  switch (item.kind) {
    case 'settlement':
      // E19 (#316): nur Gewerbe, Stellplatz oder Lager, keine gesetzliche Frist (BGH XII ZR 22/07).
      if (item.nonResidential) return {
        title: `${item.heating ? 'Heizkostenabrechnung' : 'Abrechnung'} ${item.label} versenden (Anhalt)`,
        details: ['Abrechnung in angemessener Frist, in der Regel bis zwölf Monate nach Ende des Zeitraums, sofern Ihr Vertrag nichts anderes sagt (BGH XII ZR 22/07).'],
        personal: [],
      }
      return {
        title: `${item.heating ? 'Heizkostenabrechnung' : 'Abrechnung'} ${item.label} versenden (Frist)`,
        details: ['Bis zu diesem Tag muss die Abrechnung den Mietern zugehen (§ 556 Abs. 3 Satz 2 BGB); es zählt der Zugang, nicht das Absenden.'],
        personal: item.missing ? [`Noch nicht versendet an: ${item.missing.join(', ')}`] : [],
      }
    case 'reservation':
      return {
        title: `Nachberechnung zur Abrechnung ${item.label} ${item.unsent ? 'versenden' : 'offen'} (Frist)`,
        details: [item.unsent ? 'Die Nachberechnung ist angelegt, aber noch ohne Versanddatum. Es zählt der Zugang beim Mieter.'
          : 'Die Abrechnung ist unter Vorbehalt abgeschlossen. Bis zu diesem Tag muss die Nachberechnung den Mietern zugehen; kommt die Rechnung ohne Ihr Verschulden später, im Regelfall innerhalb von drei Monaten danach (§ 556 Abs. 3 BGB).'],
        personal: [],
      }
    case 'objection':
      // #316 (Durchsicht S2): nur Gewerbe, Stellplatz oder Lager.
      if (item.nonResidential) return {
        title: `Einwendungen der Mieter, ${item.heating ? 'Heizkostenabrechnung' : 'Abrechnung'} ${item.label} (Anhalt)`,
        details: ['Die Einwendungsfrist für Wohnraum gilt hier nicht (§ 578 BGB); was Ihr Vertrag sagt, geht vor.'],
        personal: [],
      }
      return {
        title: `Einwendungsfrist der Mieter endet etwa, ${item.supplement ? 'Nachberechnung' : item.heating ? 'Heizkostenabrechnung' : 'Abrechnung'} ${item.label}`,
        details: ['Gerechnet ab dem Versanddatum bis zum Monatsende (§ 556 Abs. 3 Satz 5 BGB). Geht die Abrechnung später zu, endet die Frist später.'],
        personal: item.tenants ? [`Mieter: ${item.tenants.join(', ')}`] : [],
      }
    case 'invoiceDue':
      return {
        title: item.plantName !== undefined ? `Rechnung Heizkosten ${item.label} ausstellen, ${item.plantName} (Frist)` : `Rechnung ${item.label} ausstellen (Frist)`,
        details: [INVOICE_DUE_SENTENCE],
        personal: [`Mieter: ${item.tenantName}`],
      }
    // #1016: kein Termin; die Liste des Cockpits nennt sie.
    case 'openObjection':
    case 'deposit':
      return null
    case 'calibration':
      return {
        title: `Eichfrist endet, ${item.meterName}`,
        details: ['Danach darf der Zähler nicht ungeeicht verwendet werden (§ 37 Abs. 1 MessEG). Lassen Sie ihn rechtzeitig tauschen oder eichen.'],
        personal: [],
      }
    // #1148: ohne Betrag und Bank, und ohne Aussage, was danach gilt.
    case 'loanFixedRate':
      return {
        title: `Zinsbindung endet, ${item.label}`,
        details: ['An diesem Tag endet die Zinsbindung, die beim Darlehen eingetragen ist. Klären Sie rechtzeitig mit der Bank, wie es danach weitergeht.'],
        personal: [],
      }
    case 'rentStep':
      return {
        title: `Neue Stufe der Staffelmiete, ${item.unitName}`,
        details: ['Die Stufe ist vereinbart und gilt ohne Erklärung (§ 557a BGB).'],
        personal: [`Mieter: ${item.tenantName}`],
      }
    case 'rentIncrease':
      return {
        title: `${item.increaseKind === 'index' ? 'Indexanpassung' : 'Mieterhöhung'} möglich, ${item.unitName}`,
        details: ['Ab diesem Tag kann ein Verlangen bzw. eine Erklärung zugehen. Wie viel möglich ist, rechnet Mietfuchs im Fenster „Mieterhöhung“.'],
        personal: [`Mieter: ${item.tenantName}`],
      }
    case 'rentConsent':
      if (item.answer) return {
        title: `Klagefrist zur Mieterhöhung endet, ${item.unitName}`,
        details: [`Verlangen mit Zugang am ${germanDate(item.receivedOn)}, eingetragen ist: ${item.answer.status === 'refused' ? 'abgelehnt' : 'teilweise zugestimmt'}. Soweit die Zustimmung fehlt, kann ab dem ${germanDate(item.answer.suitFrom)} und bis zu diesem Tag auf Zustimmung geklagt werden (§ 558b Abs. 2 BGB). Wollen Sie nicht klagen, ist nichts zu tun.`],
        personal: [`Mieter: ${item.tenantName}`],
      }
      return {
        title: item.stage === 'running'
          ? `Zustimmungsfrist zur Mieterhöhung endet, ${item.unitName}`
          : item.stage === 'suit'
            ? `Klagefrist zur Mieterhöhung endet, ${item.unitName}`
            : `Klagefrist zur Mieterhöhung verstrichen, ${item.unitName}`,
        details: [item.stage === 'running'
          ? 'Zustimmen kann der Mieter bis zum Ablauf des zweiten Kalendermonats nach dem Zugang (§ 558b Abs. 1 BGB). Schweigen ist keine Zustimmung.'
          : 'Ohne Zustimmung kann bis zu diesem Tag auf Zustimmung geklagt werden (§ 558b Abs. 2 BGB). Schweigen ist keine Zustimmung.'],
        personal: [`Mieter: ${item.tenantName}`],
      }
    case 'duty': {
      const where = item.unitName ? ` (${item.unitName})` : ''
      const basis = item.rank === 'recommended'
        ? `Empfohlen${item.norm ? ` (${item.norm})` : ''}, keine gesetzliche Pflicht.`
        : item.rank === 'dutyNoInterval'
          ? `Wartung gesetzlich verlangt${item.norm ? ` (${item.norm})` : ''}, ohne festen Abstand; der Termin folgt einer Empfehlung.`
          : `Gesetzlich vorgeschrieben${item.norm ? ` (${item.norm})` : ''}.`
      return {
        title: `${item.byCommunity ? 'Nachweis der Gemeinschaft: ' : ''}${item.title}, ${item.equipmentLabel}${where}`,
        details: [basis, ...(item.byCommunity ? ['Die Prüfung beauftragt die Gemeinschaft der Eigentümer; fordern Sie den Nachweis bei der Verwaltung an.'] : [])],
        personal: [],
      }
    }
    case 'custom':
      return {
        title: `${item.title}${item.unitName ? ` (${item.unitName})` : ''}`,
        details: [`Eigener Termin${item.repeatMonths ? `, wiederholt sich ${item.repeatMonths === 1 ? 'jeden Monat' : `alle ${item.repeatMonths} Monate`}` : ''}.`],
        personal: item.note ? [item.note] : [],
      }
    // #1071: Titel mit der Wohnung, Art und Grund der Forderung und der Mieter nur mit Namen (Grund ist freier Text).
    case 'claimLimitation':
      return {
        title: `Forderung verjährt, ${item.unitName}`,
        details: [
          item.rule === 'return'
            ? 'Ersatzansprüche wegen Veränderung oder Verschlechterung der Wohnung verjähren sechs Monate nach der Rückgabe (§ 548 Abs. 1 BGB).'
            : 'Betrifft die Forderung den Zustand der Wohnung, verjährt sie sechs Monate nach der Rückgabe (§ 548 Abs. 1 BGB), sonst später (§§ 195, 199 BGB).',
          item.returnBasis === 'end' ? 'Gerechnet ab dem Mietende; ein anderer Tag der Rückgabe steht beim Mietverhältnis.' : 'Gerechnet ab dem eingetragenen Tag der Rückgabe.',
          'Eine Zahlungserinnerung hemmt die Verjährung nicht (§ 204 BGB).',
        ],
        personal: [`Mieter: ${item.tenantName}`, `Forderung: ${item.label}`],
      }
    // #1036: Titel mit Rate und Wohnung, nie ein Betrag; Mieter und Gegenstand nur mit Namen.
    case 'installment':
      return {
        title: `Rate ${item.rate + 1} von ${item.count} fällig, ${item.unitName}`,
        details: ['Fälligkeitstag einer Rate aus einer Ratenvereinbarung. Den Stand je Rate zeigt Mietfuchs im Fenster „Ratenvereinbarung“ beim Mietverhältnis.'],
        personal: [`Mieter: ${item.tenantName}`, `Vereinbarung: ${item.label}`],
      }
    case 'depositRate':
      return {
        title: `Kaution: Rate ${item.rate + 1} von ${item.count} fällig, ${item.unitName}`,
        details: ['Eine Geldsumme als Kaution darf der Mieter in drei gleichen Monatsraten zahlen (§ 551 Abs. 2 BGB). Was eingegangen ist, zeigt Mietfuchs im Fenster „Kaution führen“ beim Mietverhältnis.'],
        personal: [`Mieter: ${item.tenantName}`],
      }
    // Kein Termin, nur die Bitte um das Datum der letzten Prüfung (Durchsicht S1); die Route schickt sie nicht einmal.
    case 'dutiesMissingDate':
    // Offene Meldungen haben keinen Termin (#893, E9); die Route schickt sie nicht.
    case 'requestsOpen':
    // Ohne lesbaren Tag kein Ereignis (#1395); die Route schickt sie nicht.
    case 'unreadableDay':
      return null
  }
}

// Gleiche Prüfungen mehrerer Geräte sind ein Ereignis (Praxisrunde A, wie die Zeile in „Demnächst fällig“); alle tragen
// dieselbe UID (`calendarUid`). Titel mit der Zahl, die Wohnungen im Text.
function bundledWording(wording: Wording, group: readonly DutyItem[]): Wording {
  const [first] = group
  if (!first || group.length < 2) return wording
  const units = group.map((d) => d.unitName).filter((n): n is string => n !== null)
  return {
    ...wording,
    title: `${first.byCommunity ? 'Nachweis der Gemeinschaft: ' : ''}${first.title}, ${first.equipmentLabel}: ${dutyBundleCount(group)}`,
    details: [...wording.details, ...(units.length > 0 ? [`Wohnungen: ${[...new Set(units)].join(', ')}`] : [])],
  }
}

const allProperties = (item: UpcomingDeadline): boolean => item.kind === 'custom' && item.allProperties

// Die ganze Datei. Ein Termin für alle Objekte steht einmal da, auch wenn er in jedem Objekt vorkommt.
export function calendarText(all: readonly CalendarEntry[], { stamp, names }: CalendarOptions): string {
  // Ein Termin braucht einen Tag: Ein Eintrag, dessen gespeichertes Datum keiner ist (#1374), steht nicht im Kalender; in
  // Mietfuchs steht er weiter in seiner Liste, wo er sich berichtigen lässt.
  const entries = all.filter((e) => isCalendarDay(e.item.date))
  // Ohne Einträge nur der Rahmen: Streng nach RFC 5545 (3.6) fehlt dann eine Komponente, aber ein erfundener
  // Platzhalter stünde im Kalender des Nutzers (Durchsicht K1).
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Mietfuchs//Termine//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'NAME:Mietfuchs',
    'X-WR-CALNAME:Mietfuchs',
    // Wie oft ein abonnierender Kalender neu fragen soll (RFC 7986, 5.7), dazu die verbreitete Schreibweise
    'REFRESH-INTERVAL;VALUE=DURATION:PT12H',
    'X-PUBLISHED-TTL:PT12H',
  ]
  const seen = new Set<string>()
  const at = stampValue(stamp)
  const sequence = sequenceOf(stamp)
  const nameOf = new Map(entries.map((e) => [e.propertyId, e.propertyName]))
  const groups = new Map<string, DutyItem[]>()
  for (const { item, propertyId } of entries) {
    if (item.kind !== 'duty') continue
    const uid = calendarUid(item, propertyId)
    groups.set(uid, [...(groups.get(uid) ?? []), item])
  }
  for (const { item, propertyId, propertyName } of entries) {
    const plain = wordingOf(item)
    if (!plain) continue
    const uid = calendarUid(item, propertyId)
    if (seen.has(uid)) continue
    seen.add(uid)
    const wording = item.kind === 'duty' ? bundledWording(plain, groups.get(uid) ?? [item]) : plain
    const scope = allProperties(item) ? 'Alle Objekte'
      : item.kind === 'loanFixedRate' ? andList(item.propertyIds.flatMap((id) => nameOf.get(id) ?? []))
        : propertyName
    const description = [...wording.details, ...(names ? wording.personal : [])].join('\n')
    lines.push(
      'BEGIN:VEVENT',
      // UID ist TEXT (3.8.4.7) und wird maskiert wie jeder Text (Durchsicht K3)
      `UID:${escapeText(uid)}`,
      `DTSTAMP:${at}`,
      `DTSTART;VALUE=DATE:${dateValue(item.date)}`,
      `DTEND;VALUE=DATE:${dateValue(dayAfter(item.date))}`,
      `SEQUENCE:${sequence}`,
      'TRANSP:TRANSPARENT',
      `SUMMARY:${escapeText(`${scope}: ${wording.title}`)}`,
      `DESCRIPTION:${escapeText(description)}`,
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return lines.map(foldLine).join('\r\n') + '\r\n'
}
