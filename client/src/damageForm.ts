// Schäden (#801, PR 7, Entwurf 8 und 10.4) ohne React: Formular des Fensters „Schaden“, Auswahllisten (jede enthält den
// gespeicherten Wert), Zeilen der Liste und die Sätze zu Kaution und Versicherung. Dieselben Grenzen wie der Server
// (shared/damages.ts); ob Wohnung, Gerät und Mietverhältnis zusammenpassen, entscheidet der Server.
//
// Geld steht nie am Schaden (E4, E30): Kosten sind die Positionen seiner Arbeiten, eine Erstattung der Versicherung eine
// Gutschrift bei den Kosten. Die Liste zeigt die Summe der Positionen seiner Arbeiten.
import { readDay } from '../../shared/readDay.ts'
import { dayText, fmtDate } from './api'
import type { Checked, Problem } from './formProblems'
import { unitText } from './unitText'
import { isFullDay } from '../../shared/equipment.ts'
import {
  DAMAGE_CAUSE_LABELS, DAMAGE_CAUSES, DAMAGE_DESCRIPTION_MAX, DAMAGE_INSURANCE_LABELS, DAMAGE_INSURANCES, DAMAGE_REPORTED_BY_MAX,
  DAMAGE_STATUS_LABELS, DAMAGE_STATUSES, DAMAGE_TITLE_MAX, damageNoun, isDamageCause, isDamageClosed, isDamageInsurance, isDamageStatus, isRequest,
} from '../../shared/damages.ts'
import type { CostItem, CustomReminder, Damage, DamageCause, DamageInsurance, DamageKind, DamageStatus, Equipment, StoredDocument, Tenancy, Unit, WorkEntry } from '../../shared/types.ts'
import { WORK_CONTRACTOR_MAX, WORK_KIND_LABELS } from '../../shared/works.ts'

export type DamageField = 'title' | 'noticedOn' | 'reportedBy' | 'contractor' | 'description' | 'doneOn'
export type DamageForm = {
  // Meldung (#893) oder Schaden (`null`)
  kind: DamageKind | null
  title: string
  noticedOn: string
  reportedBy: string
  contractor: string
  // '' das ganze Haus, `unit:<Wohnung>`, `equipment:<Gerät>` (wie bei der Arbeit)
  place: string
  tenancyId: string
  description: string
  cause: DamageCause
  insurance: DamageInsurance | ''
  status: DamageStatus
  doneOn: string
}
export type DamageBody = {
  kind: DamageKind | null
  title: string
  noticedOn: string
  reportedBy: string | null
  contractor: string | null
  unitId: string | null
  equipmentId: string | null
  tenancyId: string | null
  description: string | null
  cause: DamageCause
  insurance: DamageInsurance | null
  status: DamageStatus
  doneOn: string | null
}
type Option = { value: string; label: string }

export const DAMAGE_CAUSE_OPTIONS: readonly Option[] = DAMAGE_CAUSES.map((c) => ({ value: c, label: DAMAGE_CAUSE_LABELS[c] }))
// „abgelehnt oder zurückgezogen“ (#893) nur bei der Meldung; ein Schaden aus älteren Daten zeigt den Stand, bietet ihn
// aber nicht an (gesperrte Option, damit der angezeigte Wert dem gespeicherten entspricht).
export function damageStatusOptions(form: Pick<DamageForm, 'kind' | 'status'>): (Option & { disabled?: true })[] {
  return DAMAGE_STATUSES
    .filter((s) => s !== 'declined' || form.kind === 'request' || form.status === 'declined')
    .map((s) => (s === 'declined' && form.kind !== 'request' ? { value: s, label: DAMAGE_STATUS_LABELS[s], disabled: true as const } : { value: s, label: DAMAGE_STATUS_LABELS[s] }))
}
export const DAMAGE_INSURANCE_OPTIONS: readonly Option[] = [
  { value: '', label: 'Keine Angabe' },
  ...DAMAGE_INSURANCES.map((i) => ({ value: i, label: DAMAGE_INSURANCE_LABELS[i] })),
]

export const placeOfDamage = (d: Pick<Damage, 'unitId' | 'equipmentId'>): string =>
  d.equipmentId ? `equipment:${d.equipmentId}` : d.unitId ? `unit:${d.unitId}` : ''

export function damageFormOf(damage: Damage | null, today: string, place = '', equipment: readonly Pick<Equipment, 'id' | 'unitId'>[] = [], tenancies: readonly PlaceTenancy[] = [], kind: DamageKind | null = null): DamageForm {
  if (!damage) {
    const blank: DamageForm = { kind, title: '', noticedOn: today, reportedBy: '', contractor: '', place: '', tenancyId: '', description: '', cause: 'unknown', insurance: '', status: 'open', doneOn: '' }
    return place === '' ? blank : withDamagePlace(blank, place, equipment, tenancies)
  }
  return {
    kind: damage.kind ?? null,
    title: damage.title,
    noticedOn: damage.noticedOn,
    reportedBy: damage.reportedBy ?? '',
    contractor: damage.contractor ?? '',
    place: placeOfDamage(damage),
    tenancyId: damage.tenancyId ?? '',
    description: damage.description ?? '',
    cause: damage.cause,
    insurance: damage.insurance ?? '',
    status: damage.status,
    doneOn: damage.doneOn ?? '',
  }
}

// Die Wohnung des Orts: bei einem Gerät seine Wohnung.
export function unitOfPlace(place: string, equipment: readonly Pick<Equipment, 'id' | 'unitId'>[]): string | null {
  const [where, id] = place.split(':')
  if (where === 'unit' && id) return id
  if (where === 'equipment' && id) return equipment.find((e) => e.id === id)?.unitId ?? null
  return null
}

// Mietverhältnisse zur Auswahl „Betroffenes bzw. verursachendes Mietverhältnis“: die der Wohnung des Orts (am Haus alle
// des Objekts), das gespeicherte immer. Neueste zuerst.
// Auswahlfelder schneiden lange Einträge ab (client/CLAUDE.md, Felder): Titel und Namen gekürzt mit „…“, damit ein
// Eintrag bei etwa 30 Zeichen bleibt (Durchsicht K4).
// Gekürzt wird an einer Wortgrenze (Praxisprüfung #802: „Frau Schulz (1. OG l…)“ las sich wie ein Fehler); nur ein
// einzelnes langes Wort wird notfalls mittendrin gekürzt.
export function clipLabel(text: string, max: number): string {
  if (text.length <= max) return text
  const head = text.slice(0, max - 1)
  const space = head.lastIndexOf(' ')
  return `${(space >= max / 2 ? head.slice(0, space) : head).trimEnd()}…`
}

// Eine Wahl „Mietverhältnis“: der Name, an einer Wohnung ohne sie (sie steht schon unter „Wo“), am Haus mit der Wohnung
// kurz dahinter; ein beendetes mit „bis JJJJ“. Rund 30 Zeichen, der Name geht vor (Praxisprüfung #802).
const LABEL_MAX = 30
function tenancyChoiceLabel(t: Pick<Tenancy, 'tenantName' | 'end'>, unit: string | null): string {
  const until = t.end ? `, bis ${t.end.slice(0, 4)}` : ''
  if (unit === null) return `${clipLabel(t.tenantName, LABEL_MAX - until.length)}${until}`
  const name = clipLabel(t.tenantName, 20)
  return `${name} (${clipLabel(unit, Math.max(6, LABEL_MAX - name.length - 3 - until.length))})${until}`
}

// Das einzige Mietverhältnis der Wohnung am Tag „bemerkt am“, sonst keines (dann wählt der Vermieter selbst).
export function soleTenancyOf(tenancies: readonly (Pick<Tenancy, 'id' | 'unitId'> & Partial<Pick<Tenancy, 'start' | 'end'>>)[], unitId: string | null, day: string): string {
  if (unitId === null) return ''
  const living = tenancies.filter((t) => t.unitId === unitId && t.start !== undefined && t.start <= day && (t.end == null || t.end >= day))
  return living.length === 1 ? living[0]?.id ?? '' : ''
}

export function damageTenancyOptions(
  tenancies: readonly Pick<Tenancy, 'id' | 'unitId' | 'tenantName' | 'start' | 'end'>[],
  units: readonly Pick<Unit, 'id' | 'name'>[],
  unitId: string | null,
  current: string,
): Option[] {
  const unitName = new Map(units.map((u) => [u.id, u.name]))
  const offered = tenancies
    .filter((t) => unitId === null || t.unitId === unitId || t.id === current)
    .slice()
    .sort((a, b) => (a.start === b.start ? (a.id < b.id ? -1 : 1) : a.start < b.start ? 1 : -1))
    .map((t) => ({ value: t.id, label: tenancyChoiceLabel(t, unitId === null ? unitName.get(t.unitId) ?? '-' : null) }))
  const options: Option[] = [{ value: '', label: 'Keines' }, ...offered]
  if (current !== '' && !options.some((o) => o.value === current)) options.push({ value: current, label: 'Nicht mehr vorhanden' })
  return options
}

// Ein anderer Ort nimmt ein Mietverhältnis einer anderen Wohnung mit (der Server täte es auch); am Haus bleibt es stehen,
// dort darf jedes Mietverhältnis des Objekts Verursacher sein (Durchsicht S3).
// Ohne gewähltes Mietverhältnis wird der einzige Mieter der Wohnung vorgewählt (Praxisprüfung #802).
type PlaceTenancy = Pick<Tenancy, 'id' | 'unitId'> & Partial<Pick<Tenancy, 'start' | 'end'>>
export function withDamagePlace(form: DamageForm, place: string, equipment: readonly Pick<Equipment, 'id' | 'unitId'>[], tenancies: readonly PlaceTenancy[]): DamageForm {
  const unit = unitOfPlace(place, equipment)
  const tenancy = tenancies.find((t) => t.id === form.tenancyId)
  const keeps = form.tenancyId === '' || (tenancy !== undefined && (unit === null || tenancy.unitId === unit))
  const tenancyId = keeps ? form.tenancyId : ''
  return { ...form, place, tenancyId: tenancyId !== '' ? tenancyId : soleTenancyOf(tenancies, unit, form.noticedOn) }
}
// Ein anderer Stand als „erledigt“ nimmt den Tag mit; „erledigt“ schlägt heute vor.
export const withDamageStatus = (form: DamageForm, status: DamageStatus, today: string): DamageForm =>
  ({ ...form, status, doneOn: status === 'done' ? form.doneOn || today : '' })

const textOf = (value: string, max: number, field: DamageField, what: string, problems: Problem<DamageField>[], noun: string): string | null => {
  const t = value.trim()
  if (t.length > max) problems.push({ field, short: 'Zu lang', text: `${noun}: ${what} ist zu lang (höchstens ${max.toLocaleString('de-DE')} Zeichen).` })
  return t === '' ? null : t
}

export function damageBody(form: DamageForm, today: string): Checked<DamageBody, DamageField> {
  const problems: Problem<DamageField>[] = []
  const request = form.kind === 'request'
  const noun = request ? 'Meldung' : 'Schaden'
  const title = textOf(form.title, DAMAGE_TITLE_MAX, 'title', 'Der Titel', problems, noun)
  if (title === null) {
    problems.push({ field: 'title', short: 'Titel fehlt', text: request
      ? 'Meldung: Sagen Sie im Titel, was gemeldet wurde, etwa „Abfluss im Bad verstopft“.'
      : 'Schaden: Geben Sie dem Schaden einen Titel, etwa „Balkontür beschädigt“.' })
  }
  if (!isFullDay(form.noticedOn)) problems.push({ field: 'noticedOn', short: 'Tag fehlt', text: request ? 'Meldung: Wählen Sie im Kalender, wann gemeldet wurde.' : 'Schaden: Wählen Sie im Kalender, wann er bemerkt oder gemeldet wurde.' })
  else if (form.noticedOn > today) problems.push({ field: 'noticedOn', short: 'In der Zukunft', text: `${noun}: Der Tag liegt in der Zukunft.` })
  const reportedBy = textOf(form.reportedBy, DAMAGE_REPORTED_BY_MAX, 'reportedBy', '„Gemeldet von“', problems, noun)
  const contractor = textOf(form.contractor, WORK_CONTRACTOR_MAX, 'contractor', '„Beauftragt“', problems, noun)
  const description = textOf(form.description, DAMAGE_DESCRIPTION_MAX, 'description', 'Die Beschreibung', problems, noun)
  let doneOn: string | null = null
  if (form.status === 'done' && form.doneOn !== '') {
    if (!isFullDay(form.doneOn)) problems.push({ field: 'doneOn', short: 'Kein Tag', text: `${noun}: Wählen Sie „Erledigt am“ im Kalender oder lassen Sie es leer.` })
    else if (form.doneOn > today) problems.push({ field: 'doneOn', short: 'In der Zukunft', text: `${noun}: „Erledigt am“ liegt in der Zukunft.` })
    else if (isFullDay(form.noticedOn) && form.doneOn < form.noticedOn) {
      problems.push({ field: 'doneOn', short: request ? 'Vor der Meldung' : 'Vor dem Schaden', text: request ? 'Meldung: „Erledigt am“ liegt vor dem Tag der Meldung.' : 'Schaden: „Erledigt am“ liegt vor dem Tag, an dem er bemerkt wurde.' })
    }
    else doneOn = form.doneOn
  }
  if (problems.length > 0 || title === null || !isDamageCause(form.cause) || !isDamageStatus(form.status)) return { problems }
  const [where, id] = form.place.split(':')
  return {
    body: {
      kind: request ? 'request' : null,
      title,
      noticedOn: form.noticedOn,
      reportedBy,
      contractor,
      unitId: where === 'unit' && id ? id : null,
      equipmentId: where === 'equipment' && id ? id : null,
      tenancyId: form.tenancyId === '' ? null : form.tenancyId,
      description,
      // Eine Meldung hat keine Ursache und keine Versicherung (E2); was im Formular stehen blieb, geht nicht mit.
      cause: request ? 'unknown' : form.cause,
      insurance: !request && isDamageInsurance(form.insurance) ? form.insurance : null,
      status: form.status,
      doneOn,
    },
  }
}

export const DAMAGE_STALE_FIELDS = {
  kind: 'Art', title: 'Titel', noticedOn: 'Bemerkt am', reportedBy: 'Gemeldet von', contractor: 'Beauftragt', unitId: 'Wo', equipmentId: 'Wo', tenancyId: 'Mietverhältnis',
  description: 'Beschreibung', cause: 'Ursache', insurance: 'Versicherung', status: 'Stand', doneOn: 'Erledigt am',
} as const
// Bei einer Meldung (#893) heißen Titel und Tag im Fenster anders.
export const damageStaleFields = (kind: DamageKind | null): Record<keyof typeof DAMAGE_STALE_FIELDS, string> =>
  kind === 'request' ? { ...DAMAGE_STALE_FIELDS, title: 'Was wurde gemeldet', noticedOn: 'Gemeldet am' } : DAMAGE_STALE_FIELDS

// Entwurf 8.4: Ursache „Mieter“ mit Mietverhältnis zeigt den Weg zur Kaution. Mietfuchs verrechnet nichts selbst.
export const DEPOSIT_DAMAGE_TEXT = 'Wollen Sie den Schaden mit der Kaution verrechnen, buchen Sie das in der Kaution des Mietverhältnisses als Verrechnung mit dem Zweck „Schaden“. Eine mit Schäden verrechnete Kaution ist für die Steuer eine Einnahme; die Steuerübersicht nennt sie.'
export const depositJumpOf = (d: Pick<DamageForm, 'cause' | 'tenancyId'>): string | null => (d.cause === 'tenant' && d.tenancyId !== '' ? d.tenancyId : null)

// Entwurf 8.2, E30: Die Erstattung der Versicherung ist eine Gutschrift bei den Kosten, verknüpft mit der Arbeit.
export const INSURANCE_REFUND_TEXT = 'Die Gutschrift der Versicherung anlegen Sie als Gutschrift (negativer Betrag) auf der Seite Kosten in der Kostenart „Nicht umlagefähig“ und verknüpfen sie mit der Arbeit zu diesem Schaden. Die Betriebskostenabrechnung bleibt unberührt; in der Steuer mindert sie die Werbungskosten und die Summe zum anschaffungsnahen Aufwand, genau einmal.'
export const insuranceHint = (d: Pick<DamageForm, 'insurance'>): string | null => (d.insurance === 'paid' ? INSURANCE_REFUND_TEXT : null)

export const DAMAGE_MONEY_HINT = 'Kosten tragen Sie als Arbeit zu diesem Schaden ein und verknüpfen dort die Kostenposition. Der Schaden selbst hat keinen Betrag.'
// #893 (E4, E5): Erledigt wird über die Arbeit („damit erledigt“) oder bei Kleinigkeiten über den Stand.
export const REQUEST_MONEY_HINT = 'Ist die Meldung erledigt, tragen Sie die Arbeit dazu ein; mit „Meldung damit erledigt“ steht sie dann auf erledigt. Für einen künftigen Besuch des Handwerkers legen Sie einen Termin an. Kleinigkeiten ohne Rechnung setzen Sie hier unter „Stand“ auf erledigt. Die Meldung selbst hat keinen Betrag.'

// ---------- Liste ----------

export type DamageRow = { damage: Damage; kindLabel: 'Meldung' | 'Schaden'; date: string; where: string; status: string; cause: string; works: number; costCents: number; costCount: number }
// Der Ort in Worten, für die Listen und ihren Druck (#1125)
export function damagePlaceText(d: Pick<Damage, 'unitId' | 'equipmentId'>, units: readonly Pick<Unit, 'id' | 'name'>[], equipment: readonly Pick<Equipment, 'id' | 'label'>[]): string {
  const unit = d.unitId ? unitText(units.find((u) => u.id === d.unitId)?.name ?? 'gelöscht') : 'Ganzes Haus'
  return d.equipmentId ? `${equipment.find((e) => e.id === d.equipmentId)?.label ?? 'Gerät'}${d.unitId ? `, ${unit}` : ''}` : unit
}
export function damageRows(
  damages: readonly Damage[],
  units: readonly Pick<Unit, 'id' | 'name'>[],
  equipment: readonly Pick<Equipment, 'id' | 'label'>[],
  works: readonly Pick<WorkEntry, 'damageId' | 'costItemIds'>[],
  costs: readonly Pick<CostItem, 'id' | 'amountCents'>[],
): DamageRow[] {
  const amount = new Map(costs.map((c) => [c.id, c.amountCents]))
  // Offene zuerst, darin der jüngste zuerst; am selben Tag nach Kennung.
  const rank = (d: Damage) => (isDamageClosed(d.status) ? 1 : 0)
  return damages
    .slice()
    .sort((a, b) => rank(a) - rank(b) || (a.noticedOn === b.noticedOn ? (a.id < b.id ? -1 : 1) : a.noticedOn < b.noticedOn ? 1 : -1))
    .map((d) => {
      const own = works.filter((w) => w.damageId === d.id)
      const ids = [...new Set(own.flatMap((w) => w.costItemIds))]
      return {
        damage: d,
        kindLabel: damageNoun(d),
        date: fmtDate(d.noticedOn),
        where: damagePlaceText(d, units, equipment),
        status: d.status === 'done' && d.doneOn ? `erledigt am ${fmtDate(d.doneOn)}` : DAMAGE_STATUS_LABELS[d.status],
        cause: DAMAGE_CAUSE_LABELS[d.cause],
        works: own.length,
        costCents: ids.reduce((sum, id) => sum + (amount.get(id) ?? 0), 0),
        costCount: ids.length,
      }
    })
}

// Die Auswahl „Zum Schaden“ im Fenster „Arbeit“: offene zuerst, der gespeicherte immer.
// Eine Meldung (#893) mit „Meldung:“ davor; erledigte und abgelehnte nur, wenn gespeichert.
export function workDamageOptions(damages: readonly Pick<Damage, 'id' | 'title' | 'noticedOn' | 'status' | 'kind'>[], current: string): Option[] {
  const options: Option[] = [
    { value: '', label: 'Keinem' },
    ...damages
      .filter((d) => !isDamageClosed(d.status) || d.id === current)
      .map((d) => ({ value: d.id, label: isRequest(d) ? `Meldung: ${clipLabel(d.title, 9)}, ${fmtDate(d.noticedOn)}` : `${clipLabel(d.title, 18)}, ${fmtDate(d.noticedOn)}` })),
  ]
  if (current !== '' && !options.some((o) => o.value === current)) options.push({ value: current, label: 'Nicht mehr vorhanden' })
  return options
}

export const damageDeleteQuestion = (works: number, request = false, reminders = 0): string =>
  [
    request ? 'Die Meldung verschwindet aus der Liste.' : 'Der Schaden verschwindet aus der Liste.',
    works > 0 ? `${works === 1 ? 'Die Arbeit dazu bleibt' : `Die ${works} Arbeiten dazu bleiben`} mit ihren Kosten stehen, nur ohne Verweis.` : null,
    reminders > 0 ? `${reminders === 1 ? 'Der Termin dazu bleibt' : `Die ${reminders} Termine dazu bleiben`} unter „Eigene Termine“, nur ohne Verweis.` : null,
    `Dokumente dazu bleiben am Objekt bzw. an der Wohnung. Über den Verlauf lässt ${request ? 'sie' : 'er'} sich zurückholen.`,
  ].filter(Boolean).join(' ')

// Was am Schaden hängt (Entwurf 10.4, Durchsicht K5): seine Arbeiten und Dokumente als Zeilen im Fenster, das jüngste
// zuerst. Nur zum Lesen; angelegt wird über „Arbeit anlegen“ und „Dokument anlegen“ an der Zeile.
export function damageRecordLines(
  works: readonly Pick<WorkEntry, 'id' | 'kind' | 'doneOn' | 'contractor'>[],
  documents: readonly Pick<StoredDocument, 'id' | 'title' | 'date'>[],
): { key: string; text: string }[] {
  const newest = <T,>(list: readonly T[], day: (x: T) => string) => list.slice().sort((a, b) => (day(a) < day(b) ? 1 : day(a) > day(b) ? -1 : 0))
  return [
    ...newest(works, (w) => w.doneOn).map((w) => ({
      key: `w:${w.id}`, text: `Arbeit: ${WORK_KIND_LABELS[w.kind]} am ${fmtDate(w.doneOn)}${w.contractor ? `, ${w.contractor}` : ''}`,
    })),
    ...newest(documents, (d) => d.date).map((d) => ({ key: `d:${d.id}`, text: `Dokument: ${d.title}, ${fmtDate(d.date)}` })),
  ]
}

// Die offenen Termine dazu, für die Zeile der Liste, ihren Druck und die Datei
export const openReminderLines = (damageId: string, reminders: readonly Pick<CustomReminder, 'id' | 'title' | 'dueOn' | 'doneOn' | 'damageId'>[]): { id: string; text: string }[] =>
  damageReminderLines(reminders.filter((r) => r.damageId === damageId && r.doneOn === null))
// Die Termine zu einer Meldung oder einem Schaden (#1224): offene zuerst nach Tag, dann erledigte, der jüngste zuerst.
export function damageReminderLines(reminders: readonly Pick<CustomReminder, 'id' | 'title' | 'dueOn' | 'doneOn'>[]): { id: string; text: string }[] {
  const open = reminders.filter((r) => r.doneOn === null).sort((a, b) => (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : 0))
  const done = reminders.filter((r) => r.doneOn !== null).sort((a, b) => ((a.doneOn ?? '') < (b.doneOn ?? '') ? 1 : (a.doneOn ?? '') > (b.doneOn ?? '') ? -1 : 0))
  return [...open.map((r) => ({ id: r.id, text: readDay(r.dueOn) === null ? `${r.title}, Tag unlesbar (${dayText(r.dueOn)})` : `${r.title} am ${fmtDate(r.dueOn)}` })), ...done.map((r) => ({ id: r.id, text: `${r.title}, erledigt am ${fmtDate(r.doneOn ?? r.dueOn)}` }))]
}

// ---------- Meldungen (#893) ----------

// Feld „Art“ im Fenster: Schaden oder Meldung. Zur Meldung nur ohne Ursache und Versicherung (E2, der Server lehnt es
// sonst ab); der Grund steht an der Wahl.
export type KindOption = { value: '' | DamageKind; label: string; disabled: boolean; reason?: string }
export function damageKindOptions(form: Pick<DamageForm, 'kind' | 'cause' | 'insurance' | 'status'>): KindOption[] {
  const blocked = form.kind !== 'request' && (form.cause !== 'unknown' || form.insurance !== '')
  // Den Stand „abgelehnt oder zurückgezogen“ gibt es nur bei der Meldung (Nachgang #893).
  const declined = form.kind === 'request' && form.status === 'declined'
  return [
    declined
      ? { value: '', label: 'Schaden', disabled: true, reason: 'Den Stand „abgelehnt oder zurückgezogen“ gibt es nur bei einer Meldung: Wählen Sie zuerst einen anderen Stand.' }
      : { value: '', label: 'Schaden', disabled: false },
    blocked
      ? { value: 'request', label: 'Meldung', disabled: true, reason: 'Eine Meldung hat keine Ursache und keine Versicherung: Setzen Sie zuerst die Ursache auf „unbekannt“ und leeren Sie die Versicherung.' }
      : { value: 'request', label: 'Meldung', disabled: false },
  ]
}
export const withDamageKind = (form: DamageForm, value: '' | DamageKind): DamageForm => ({ ...form, kind: value === 'request' ? 'request' : null })
export const DAMAGE_KIND_HINT = 'Meldung: ein Anliegen des Mieters, das Sie erledigen. Schaden: wenn die Ursache, eine Versicherung oder eine Beschädigung durch den Mieter eine Rolle spielt.'

// Offene Meldungen (Reiter „Anstehend“, E7): nicht erledigt und nicht abgelehnt, die älteste zuerst (wer am längsten wartet).
export function openRequests<T extends Pick<Damage, 'id' | 'kind' | 'status' | 'noticedOn'>>(damages: readonly T[]): T[] {
  return damages
    .filter((d) => isRequest(d) && !isDamageClosed(d.status))
    .slice()
    .sort((a, b) => (a.noticedOn === b.noticedOn ? (a.id < b.id ? -1 : 1) : a.noticedOn < b.noticedOn ? -1 : 1))
}

export type DamageAction = 'reminder' | 'work' | 'done' | 'document'

// Menü an einem Schaden oder einer Meldung (#893): „Arbeit anlegen“ heißt wie der Knopf im Fenster; an einer Meldung,
// solange sie offen ist, dazu „Heute erledigt“ für Kleinigkeiten ohne Rechnung (E5).
export function damageMenu(d: Pick<Damage, 'kind' | 'status'>): { id: DamageAction; label: string; reason: null }[] {
  const request = isRequest(d)
  return [
    // Ein künftiger Termin (#1224), solange noch etwas zu tun ist
    ...(!isDamageClosed(d.status) ? [{ id: 'reminder' as const, label: 'Termin anlegen', reason: null }] : []),
    { id: 'work', label: 'Arbeit anlegen', reason: null },
    ...(request && !isDamageClosed(d.status) ? [{ id: 'done' as const, label: 'Heute erledigt', reason: null }] : []),
    { id: 'document', label: 'Dokument anlegen', reason: null },
  ]
}

