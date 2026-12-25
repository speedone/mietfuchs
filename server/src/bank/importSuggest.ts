// Vorschlag zu einer Rückfrage beim Einlesen (#188, Nachtrag 13.11.): Fragt die Vorschau nach einem Eingang von
// unbekannter IBAN, schlägt sie ein Mietverhältnis vor, wenn Name und Betrag zu genau einem passen. Der Name allein ist
// kein Beleg (dieselbe Person kann privat überweisen), deshalb nur zusammen mit dem Betrag, und der Vermieter bestätigt
// mit „Einlesen“. Der Vorschlag ändert den Plan nicht und steht nicht in der Prüfmarke.
//
// Mieternummer im Verwendungszweck (#1085). Rangfolge der Belege:
// 1. IBAN (Mieter oder gemerkter Zahler): Dann fragt die Vorschau gar nicht (bank/importPlan.ts, Regel 7), die
//    Zuordnung macht bank/match.ts. Die Nummer kommt erst bei unbekannter IBAN ins Spiel.
// 2. Mieternummer: Nennt der Zweck die Nummer genau eines Mietverhältnisses, ist das der Vorschlag, auch ohne
//    passenden Namen oder Betrag. Die Nummer vergibt der Vermieter selbst und gibt sie im Anschreiben vor
//    (`{Mieternummer}`, #1011); wer sie in den Zweck schreibt, meint dieses Mietverhältnis, oft zahlt ein anderer
//    (Eltern, Sozialamt) mit anderem Namen. Ein stärkerer Beleg als der Name, deshalb vor Name und Betrag.
// 3. Name und Betrag zusammen.
// Im Zweifel kein Vorschlag: Steht dieselbe Nummer an mehreren Mietverhältnissen im Zeitfenster (über alle Objekte;
// ein längst beendetes zählt nicht, denn beim Mieterwechsel darf die Nummer mitgehen), sagt die Nummer nichts, Name und
// Betrag gelten weiter, ebenso, wenn das genannte Mietverhältnis außerhalb des Zeitfensters liegt. Nennt der Zweck die
// Nummern mehrerer Mietverhältnisse, oder zeigen Nummer und Name samt Betrag auf verschiedene, gibt es keinen.
import type { BankImportQuestion } from '../../../shared/types.ts'
import { addIsoDays } from './coverage.ts'

export type SuggestTenancy = { id: string; tenantName: string; start: string; end: string | null; tenantNumber?: string | null }
export type ImportSuggestion = { tenancyId: string; reason: string }

// Anreden und Zusätze, die in Kontoauszügen vor dem Namen stehen und nichts unterscheiden.
const FILLERS = new Set(['familie', 'fam', 'herr', 'herrn', 'frau', 'eheleute', 'dr', 'prof', 'und', 'u'])

// Ein Name als Menge von Wörtern: klein, Umlaute wie im Zahlungsverkehr umschrieben (ä → ae, ß → ss), übrige
// Zeichen ohne Akzent, Bindestrich und Komma trennen.
export function nameTokens(name: string): string[] {
  const folded = name.toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/ı/g, 'i')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
  return [...new Set(folded.split(/[^a-z0-9]+/).filter((w) => w !== '' && !FILLERS.has(w)))]
}

const monthOf = (iso: string) => iso.slice(0, 7)
const shiftMonth = (month: string, by: number): string => {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1))
  return d.toISOString().slice(0, 7)
}

// Ein beendetes Mietverhältnis zahlt mitunter nach; bis drei Monate nach dem Ende zählt es mit.
const AFTER_END_DAYS = 92

// Wann steht eine Mieternummer im Verwendungszweck? Als ganzes Wort (`numberSpans`):
// - verglichen ohne Unterschied zwischen Groß und Klein und mit Leerraum zu einem Zeichen zusammengezogen, wie der
//   Hinweis am Feld (client/src/tenantNumber.ts);
// - IBANs im Zweck (auch in Vierergruppen, klein geschrieben oder direkt hinter „IBAN“) zählen nicht, sonst träfe „0532“ in „DE89 3704 0044 0532 …“;
// - davor und dahinter kein Buchstabe und keine Ziffer, und kein Zeichen, das Zahlen verbindet (Punkt, Komma,
//   Schrägstrich, Doppelpunkt, Bindestrich, Plus), wenn dahinter bzw. davor eine Ziffer folgt: So bleiben Datum
//   („01.12.2026“, „2026-12-01“), Uhrzeit, Betrag („1.234,56“), „12/2026“ und „4712-2“ draußen, „Nr.4712“ und
//   „EREF+4712“ aber drin;
// - kein Betrag: nicht direkt vor oder hinter „EUR“, „Euro“ oder „€“;
// - Nummern aus ein oder zwei Zeichen, solche ohne Ziffer und solche, die wie ein Jahr aussehen (1900 bis 2099),
//   zählen nur direkt hinter dem Wort der Mieternummer („Mieternummer 12“, „Mieter-Nr.: EG“, „MNr. 12“, „Kd.-Nr. 12“):
//   Als bloßes Wort stehen sie zu oft für Wohnung, Geschoss, Haus, Monat, Personen oder Jahr.
const IBAN_IN_TEXT = /(?<![a-z0-9])[a-z]{2}\d{2}(?: ?[a-z0-9]{4}){2,7}(?: ?[a-z0-9]{1,3})?(?![a-z0-9])/gi
const ALNUM = /[\p{L}\p{N}]/u
const DIGIT = /\p{N}/u
const JOINERS = new Set(['.', ',', '/', ':', '-', '+'])
const LABEL_BEFORE = /(?<!\p{L})(?:mieter|kunden|kd|m)[\s.-]{0,2}(?:nummer|nr)\.?[\s.:#]*$/u
const CURRENCY_AFTER = /^\s*(?:eur\b|euro\b|€|,-)/
const CURRENCY_BEFORE = /(?:\beur|\beuro|€)\s*$/
const needsLabel = (n: string): boolean => n.replace(/ /g, '').length <= 2 || !/\d/.test(n) || /^(?:19|20)\d\d$/.test(n)

const foldNumber = (s: string): string => s.trim().replace(/\s+/g, ' ').toLowerCase()
// Eine IBAN hat mindestens 15 Zeichen (Norwegen); kürzere Folgen wie „MN12 4711 2025“ bleiben stehen.
const foldPurpose = (s: string): string => s.replace(/iban(?=[a-z]{2}\d{2})/gi, 'IBAN ').replace(IBAN_IN_TEXT, (m) => (m.replace(/ /g, '').length >= 15 ? ' '.repeat(m.length) : m)).replace(/\s/g, ' ').toLowerCase()

// Wo die Nummer im (gefalteten) Zweck als ganzes Wort steht, als [Anfang, Ende).
function numberSpans(text: string, number: string): [number, number][] {
  const n = foldNumber(number)
  if (n === '') return []
  // Mehrfacher Leerraum im Zweck zählt wie einer; gesucht wird deshalb mit einem Muster.
  const pattern = new RegExp(n.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(' +'), 'g')
  const spans: [number, number][] = []
  for (const m of text.matchAll(pattern)) {
    const start = m.index
    const end = start + m[0].length
    const before = text[start - 1] ?? ''
    const after = text[end] ?? ''
    if (before !== '' && ALNUM.test(before)) continue
    if (after !== '' && ALNUM.test(after)) continue
    if (JOINERS.has(before) && DIGIT.test(text[start - 2] ?? '')) continue
    if (JOINERS.has(after) && DIGIT.test(text[end + 1] ?? '')) continue
    const head = text.slice(0, start)
    const tail = text.slice(end)
    if (CURRENCY_AFTER.test(tail) || CURRENCY_BEFORE.test(head)) continue
    if (needsLabel(n) && !LABEL_BEFORE.test(head)) continue
    spans.push([start, end])
  }
  return spans
}

// Steht die Mieternummer im Verwendungszweck (Regel oben)?
export function purposeNamesNumber(purpose: string, number: string): boolean {
  return numberSpans(foldPurpose(purpose), number).length > 0
}

// Die Mietverhältnisse, deren Nummer der Zweck nennt. Liegt eine Fundstelle ganz in der einer längeren Nummer („170“
// in „M-170“), zählt nur die längere.
function numberHits(purpose: string, tenancies: readonly SuggestTenancy[]): SuggestTenancy[] {
  const text = foldPurpose(purpose)
  const found = tenancies.flatMap((t) => (t.tenantNumber ? numberSpans(text, t.tenantNumber).map((span) => ({ t, span })) : []))
  const inside = (a: [number, number], b: [number, number]) => b[0] <= a[0] && a[1] <= b[1] && b[1] - b[0] > a[1] - a[0]
  const kept = found.filter((f) => !found.some((g) => inside(f.span, g.span)))
  return [...new Set(kept.map((f) => f.t))]
}

// Wie die Suche im Zweck (`foldNumber`): ohne Leerraum außen, mehrfacher innen wie einer, ohne Unterschied zwischen Groß
// und Klein (Integrationsdurchsicht 0.27.0, K6: „M 17“ und „M  17“ sind dieselbe Nummer); ebenso der Hinweis am Feld
// (client/src/tenantNumber.ts).
const numberKey = (n: string | null | undefined): string => foldNumber(n ?? '')

export function suggestForQuestion(
  q: Extract<BankImportQuestion, { type: 'entry' }>,
  tenancies: readonly SuggestTenancy[],
  monthlySollCents: (tenancyId: string, month: string) => number | null,
  blocked: ReadonlySet<string> = new Set(),
): ImportSuggestion | null {
  if (q.amountCents <= 0) return null
  // `blocked` (#1374): Mietverhältnisse eines Objekts, das sich nicht rechnen lässt (unlesbarer Einzug). Sie haben kein Soll
  // und kein Zeitfenster, fielen also still aus der Suche, und ein anderes mit demselben Namen stünde als eindeutig da. Passt
  // eines von ihnen nach Nummer oder Name (ohne Betrag und Fenster, die kennt hier niemand), bleibt die Frage leer. Nach der
  // IBAN muss niemand sehen: Bei bekannter IBAN fragt die Vorschau nicht (Regel 1 oben).
  if (blocked.size > 0) {
    const payer = new Set(nameTokens(q.counterpartyName ?? ''))
    const fits = (t: SuggestTenancy): boolean => { const tenant = nameTokens(t.tenantName); return tenant.length > 0 && tenant.every((w) => payer.has(w)) }
    if (numberHits(q.purpose, tenancies).some((t) => blocked.has(t.id)) || tenancies.some((t) => blocked.has(t.id) && fits(t))) return null
  }
  const inWindow = (t: SuggestTenancy): boolean =>
    t.start <= addIsoDays(q.bookingDate, 31) && (t.end === null || addIsoDays(t.end, AFTER_END_DAYS) >= q.bookingDate)
  // Verschiedene Nummern im Zweck: kein Vorschlag. Dieselbe an mehreren Mietverhältnissen: die Nummer sagt nichts.
  const named = numberHits(q.purpose, tenancies)
  if (new Set(named.map((t) => numberKey(t.tenantNumber))).size > 1) return null
  // Doppelt heißt: mehrere im Zeitfenster. Geht die Nummer beim Mieterwechsel mit (der Hinweis am Feld erlaubt das),
  // zählt das längst beendete Mietverhältnis nicht. Liegt das genannte außerhalb, sagt die Nummer nichts.
  const current = named.filter(inWindow)
  const byNumber = current.length === 1 ? current[0] : null
  const byName = byNameAndAmount(q, tenancies, monthlySollCents, inWindow)
  if (byNumber !== null) {
    if (byName !== null && byName.id !== byNumber.id) return null
    return { tenancyId: byNumber.id, reason: `Mieternummer ${(byNumber.tenantNumber ?? '').trim()} im Verwendungszweck passt zu ${byNumber.tenantName}.` }
  }
  return byName === null ? null : { tenancyId: byName.id, reason: `Name und Betrag passen zu ${byName.tenantName}.` }
}

function byNameAndAmount(
  q: Extract<BankImportQuestion, { type: 'entry' }>,
  tenancies: readonly SuggestTenancy[],
  monthlySollCents: (tenancyId: string, month: string) => number | null,
  inWindow: (t: SuggestTenancy) => boolean,
): SuggestTenancy | null {
  if (!q.counterpartyName) return null
  const payer = new Set(nameTokens(q.counterpartyName))
  const month = monthOf(q.bookingDate)
  const months = [month, shiftMonth(month, -1), shiftMonth(month, 1)]
  const hits = tenancies.filter((t) => {
    if (!inWindow(t)) return false
    const tenant = nameTokens(t.tenantName)
    if (tenant.length === 0 || !tenant.every((w) => payer.has(w))) return false
    return months.some((m) => monthlySollCents(t.id, m) === q.amountCents)
  })
  return hits.length === 1 ? hits[0] : null
}
