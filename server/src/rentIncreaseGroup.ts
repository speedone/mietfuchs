// Mieterhöhung für eine Gruppe von Wohnungen (#1044, Entwurf docs/superpowers/specs/2026-12-21-mieterhoehung-gruppe-design.md).
// Keine eigene Rechnung: Je Mitglied entsteht der Rumpf, den das Fenster „Mieterhöhung“ schickte (Vergleichsmiete der
// drei gemeinsamen Vergleichswohnungen, eigene Merkmale), gerechnet mit `planEarliestRentIncrease`. Jedes
// Schreiben wird ein eigenes Verlangen mit eigener eingefrorener Grundlage (index.ts); von der Gruppe bleibt nur die Runde
// (#1154, db/rentIncreaseRounds.ts).
import type { Property, RentCapAnswer, RentComparable, RentIncreaseGroupMember, RentIncreaseGroupPropertyLetter, RentIncreaseGroupShared, RentIncreasePlan, RentIncreaseRequest, Tenancy, Unit } from '../../shared/types.ts'
import { planEarliestRentIncrease, rentIncreaseRequestOf, staggeredOverview, type RentIncreaseInput, type RentIncreaseTenancy } from './rentIncrease.ts'
import { monthName } from '../../shared/monthlyInfo.ts'
import { compareText } from './apportion.ts'
import { rentEquipmentIdsOf } from '../../shared/rentEquipment.ts'

// Mehr Mitglieder schickt keine Oberfläche; die Grenze hält eine Anfrage klein (eine Transaktion, ein Verlaufseintrag).
export const GROUP_MAX_MEMBERS = 200

// Der Rumpf eines Mitglieds: die gemeinsamen Angaben, die Kappungsgrenzen-Verordnung seines Objekts und seine Merkmale.
// Fläche und Betriebskostenanteil fehlen: Die Rechnung nimmt die Wohnfläche, und was fehlt, sagt sie. Ohne verlangte
// Miete verlangt das Schreiben den Höchstbetrag (#1075).
export function groupMemberRequest(shared: RentIncreaseGroupShared, member: RentIncreaseGroupMember, propertyId: string | null): RentIncreaseRequest {
  const rentCap = propertyId !== null ? shared.rentCaps[propertyId] : undefined
  return {
    kind: 'comparison',
    ...(shared.receivedOn !== null ? { receivedOn: shared.receivedOn } : {}),
    allStepsEntered: shared.allStepsEntered,
    residential: shared.residential,
    noThirdPartyFunds: shared.noThirdPartyFunds,
    ...(rentCap !== undefined ? { rentCap } : {}),
    ...(shared.comparisonCentsPerM2 !== null ? { comparisonCentsPerM2: shared.comparisonCentsPerM2 } : {}),
    ...(member.rentAtCapDateCents !== null ? { rentAtCapDateCents: member.rentAtCapDateCents } : {}),
    ...(member.rentAtCapDateOn !== null ? { rentAtCapDateOn: member.rentAtCapDateOn } : {}),
    ...(member.operatingCostsCents !== null ? { operatingCostsCents: member.operatingCostsCents } : {}),
    // #1075: weniger als der Höchstbetrag; darüber oder nicht über der bisherigen Miete sperrt die Rechnung wie im Fenster
    ...(member.requestedCents !== null ? { requestedCents: member.requestedCents } : {}),
    ...(member.features.length > 0 ? { features: member.features } : {}),
  }
}

// Die gemeinsamen Angaben des Schreibens (Vergleichswohnungen, Bestätigung zu den Mietern, freier Absatz,
// Aufschlüsselung); Begründungsmittel fest die drei Vergleichswohnungen, eigene Texte gibt es in der Gruppe nicht.
export type RentIncreaseGroupLetter = { comparables: unknown; allTenantsNamed: unknown; extraParagraph: unknown; breakdown?: unknown }
// Das Schreiben eines Mitglieds, ungeprüft (die strenge Prüfung ist `rentIncreaseLetterOf`, wie im Fenster): gemeinsame
// Angaben, die seines Objekts und sein Empfänger.
export function groupMemberLetter(letter: RentIncreaseGroupLetter, byProperty: Partial<RentIncreaseGroupPropertyLetter> | undefined, recipientName: string): Record<string, unknown> {
  return {
    justification: 'comparables', survey: null, expert: null, database: null, comparables: letter.comparables,
    qualifiedSurvey: byProperty?.qualifiedSurvey ?? null, qualified: byProperty?.qualified ?? null,
    recipientName, severalLandlords: byProperty?.severalLandlords === true, allLandlordsNamed: byProperty?.allLandlordsNamed === true,
    allTenantsNamed: letter.allTenantsNamed, extraParagraph: letter.extraParagraph,
    ...(letter.breakdown === true ? { breakdown: true } : {}),
  }
}

type MemberContext = Omit<RentIncreaseInput, 'today' | 'request'>

// Der Plan eines Mitglieds: ohne gemeinsamen Zugang der früheste, wie in der Übersicht (#1067).
export function planGroupMember(today: string, ctx: MemberContext & { property: (MemberContext['property'] & Pick<Property, 'id'>) | null }, shared: RentIncreaseGroupShared, member: RentIncreaseGroupMember): RentIncreasePlan {
  return planEarliestRentIncrease({ today, ...ctx, request: groupMemberRequest(shared, member, ctx.property?.id ?? null) })
}

// Der Rumpf, der mit dem Entwurf einfriert: mit dem Zugang des Plans ausdrücklich, damit die Grundlage dieselbe
// Rechnung ergibt wie das Fenster mit diesem Zugang (rent-increase-gruppe.test.ts).
export function frozenGroupRequest(request: RentIncreaseRequest, plan: RentIncreasePlan): RentIncreaseRequest {
  return { ...request, receivedOn: plan.receivedOn }
}

const unitLabel = (u: Pick<Unit, 'name' | 'propertyId'>, properties: readonly Pick<Property, 'id' | 'name'>[]): string => {
  const name = properties.find((p) => p.id === u.propertyId)?.name ?? ''
  return name === '' ? u.name : `${name}, ${u.name}`
}

// Die eigene Wohnung als Vergleichswohnung (Entwurf Abschnitt 3, Nachtrag nach der Rückmeldung zu #1041): Eine Wohnung
// der Gruppe dient den anderen Mitgliedern als Vergleich (§ 558a Abs. 2 Nr. 4 BGB schließt Wohnungen des Vermieters und
// desselben Hauses nicht aus; genannt wird ihre laufende Miete, die eigene Erhöhung wirkt erst nach dem Zugang,
// § 558b Abs. 1 BGB). Sich selbst dient sie nicht: Gesperrt ist das Schreiben des Mitglieds, dessen eigene Wohnung, ein
// Zimmer davon oder die Wohnung seines Zimmers unter den drei steht; die übrigen gehen. Erkannt wird nur, was „Aus Ihrem
// Bestand“ übernommen ist (`unitId`); von Hand eingegebene Wohnungen kennt Mietfuchs nicht.
// `single`: das Fenster eines Mietverhältnisses (eine Wohnung, keine Gruppe).
export function ownComparableProblem(comparables: readonly RentComparable[], own: Pick<Unit, 'id' | 'parentUnitId'>, units: readonly Pick<Unit, 'id' | 'name' | 'propertyId' | 'parentUnitId'>[], properties: readonly Pick<Property, 'id' | 'name'>[], mode: 'group' | 'single' = 'group'): string | null {
  const related = (id: string): boolean => id === own.parentUnitId || units.some((u) => u.id === id && u.parentUnitId === own.id)
  for (const [i, c] of comparables.entries()) {
    if (!c.unitId || (c.unitId !== own.id && !related(c.unitId))) continue
    const u = units.find((x) => x.id === c.unitId)
    const label = u ? unitLabel(u, properties) : 'Wohnung aus Ihrem Bestand'
    if (mode === 'single') return `Die Vergleichswohnung ${i + 1} (${label}) ist die Wohnung dieses Mietverhältnisses oder hängt mit ihr zusammen. Sie dient nicht als Vergleich für sich selbst; wählen Sie eine andere.`
    if (c.unitId === own.id) return `Die eigene Wohnung ist eine der Vergleichswohnungen (Vergleichswohnung ${i + 1}: ${label}). ${ALONE}`
    return `Die Vergleichswohnung ${i + 1} (${label}) hängt mit der eigenen Wohnung zusammen (Zimmer und Wohnung). ${ALONE}`
  }
  return null
}
const ALONE = 'Legen Sie dieses Schreiben einzeln mit anderen Vergleichswohnungen an.'

const isRoom = (u: Pick<Unit, 'parentUnitId'>): boolean => u.parentUnitId != null && u.parentUnitId !== ''

// Eine Gruppe, die sich so nicht rechnen lässt: zu klein, ein Mietverhältnis doppelt, eines ohne Vergleichsmiete,
// Zimmer und Wohnungen gemischt (sie haben verschiedene Vergleichswohnungen, #793). Eine Staffelmiete schließt die
// Erhöhung nur während der Laufzeit aus (§ 557a Abs. 2 Satz 2 BGB, Integrationsdurchsicht S2): mit der Regel und dem
// Satz des Fensters (`planComparison`), gemessen am Zugang der Gruppe (ohne Angabe heute).
export function groupShapeProblem(members: readonly { tenancy: RentIncreaseTenancy & Pick<Tenancy, 'tenantName'>; unit: Pick<Unit, 'parentUnitId'> }[], receivedOn: string): string | null {
  if (members.length < 2) return 'Eine Gruppe hat mindestens zwei Mietverhältnisse. Für ein einzelnes öffnen Sie das Fenster „Mieterhöhung“ in seiner Zeile.'
  if (members.length > GROUP_MAX_MEMBERS) return `Eine Gruppe hat höchstens ${GROUP_MAX_MEMBERS} Mietverhältnisse.`
  const seen = new Set<string>()
  for (const m of members) {
    if (seen.has(m.tenancy.id)) return `Das Mietverhältnis ${m.tenancy.tenantName} steht zweimal in der Gruppe.`
    seen.add(m.tenancy.id)
    const kind = m.tenancy.rentKind
    if (kind === 'staggered') {
      const last = staggeredOverview(m.tenancy, receivedOn, null).lastFrom
      if (last !== null && compareText(receivedOn.slice(0, 7), last) <= 0) {
        return `${m.tenancy.tenantName}: Während der Laufzeit der Staffelmiete ist eine Erhöhung bis zur Vergleichsmiete ausgeschlossen (§ 557a Abs. 2 Satz 2 BGB). Die letzte Stufe gilt ab ${monthName(last)}; nehmen Sie das Mietverhältnis heraus.`
      }
    } else if (kind !== 'free') {
      const what = kind === 'index' ? 'eine Indexmiete (§ 557b BGB)' : 'keine Angabe zur Art der Miete'
      return `${m.tenancy.tenantName}: Das Mietverhältnis hat ${what}. In der Gruppe steht nur eine Erhöhung auf die Vergleichsmiete; nehmen Sie es heraus.`
    }
  }
  const rooms = members.filter((m) => isRoom(m.unit)).length
  if (rooms > 0 && rooms < members.length) return 'In der Gruppe stehen Zimmer und Wohnungen gemischt. Sie haben verschiedene Vergleichswohnungen; bilden Sie je eine Gruppe.'
  return null
}

const RENT_CAPS: ReadonlySet<unknown> = new Set<RentCapAnswer>(['yes', 'no', 'unknown'])
export type RentIncreaseGroupBody = { shared: RentIncreaseGroupShared; members: (RentIncreaseGroupMember & { token: string | null })[] }

// Der Rumpf der Gruppenrouten, geprüft: entweder die Angaben oder ein Satz für die 400. Die gemeinsamen Angaben und die
// Merkmale prüft dieselbe Funktion wie im Fenster (`rentIncreaseRequestOf`).
export function rentIncreaseGroupBodyOf(body: Record<string, unknown>): RentIncreaseGroupBody | { error: string } {
  const shared = body.shared
  if (typeof shared !== 'object' || shared === null || Array.isArray(shared)) return { error: 'Die gemeinsamen Angaben der Gruppe fehlen.' }
  const s = shared as Record<string, unknown>
  for (const key of ['allStepsEntered', 'residential', 'noThirdPartyFunds'] as const) if (typeof s[key] !== 'boolean') return { error: 'Eine Bestätigung ist ja oder nein.' }
  const checked = rentIncreaseRequestOf({ kind: 'comparison', receivedOn: s.receivedOn ?? null, comparisonCentsPerM2: s.comparisonCentsPerM2 ?? null })
  if ('error' in checked) return checked
  const caps = s.rentCaps ?? {}
  if (typeof caps !== 'object' || caps === null || Array.isArray(caps)) return { error: 'Die Angaben zur Kappungsgrenzen-Verordnung stehen je Objekt.' }
  const rentCaps: Record<string, RentCapAnswer> = {}
  for (const [id, answer] of Object.entries(caps)) {
    if (!RENT_CAPS.has(answer)) return { error: 'Ob eine Kappungsgrenzen-Verordnung gilt, ist ja, nein oder „weiß nicht“.' }
    rentCaps[id] = answer as RentCapAnswer
  }
  const list = body.members
  if (!Array.isArray(list)) return { error: 'Die Mitglieder der Gruppe fehlen.' }
  if (list.length > GROUP_MAX_MEMBERS) return { error: `Eine Gruppe hat höchstens ${GROUP_MAX_MEMBERS} Mietverhältnisse.` }
  const members: RentIncreaseGroupBody['members'] = []
  for (const raw of list as unknown[]) {
    const m = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
    if (typeof m.tenancyId !== 'string' || m.tenancyId === '' || m.tenancyId.length > 100) return { error: 'Ein Mitglied der Gruppe nennt kein Mietverhältnis.' }
    if (m.token !== undefined && m.token !== null && typeof m.token !== 'string') return { error: 'Die Marke eines Mitglieds ist ungültig.' }
    if (m.include !== undefined && typeof m.include !== 'boolean') return { error: 'Ob ein Mitglied ein Schreiben bekommt, ist ja oder nein.' }
    if (m.recipientName !== undefined && m.recipientName !== null && typeof m.recipientName !== 'string') return { error: 'Der Empfänger eines Schreibens ist ein Text.' }
    const f = rentIncreaseRequestOf({ kind: 'comparison', features: m.features ?? null, rentAtCapDateCents: m.rentAtCapDateCents ?? null, rentAtCapDateOn: m.rentAtCapDateOn ?? null, operatingCostsCents: m.operatingCostsCents ?? null, requestedCents: m.requestedCents ?? null })
    if ('error' in f) return f
    // #1052: die Ausstattung je Wohnung, geprüft wie im Fenster (rentEquipmentIdsOf)
    const equipmentIds = rentEquipmentIdsOf(m.equipmentIds)
    if ('problem' in equipmentIds) return { error: equipmentIds.problem }
    const recipient = typeof m.recipientName === 'string' ? m.recipientName.trim() : ''
    members.push({
      tenancyId: m.tenancyId, features: f.features ?? [], include: m.include !== false,
      recipientName: recipient === '' ? null : recipient,
      rentAtCapDateCents: f.rentAtCapDateCents ?? null, rentAtCapDateOn: f.rentAtCapDateOn ?? null, operatingCostsCents: f.operatingCostsCents ?? null,
      requestedCents: f.requestedCents ?? null, equipmentIds, token: typeof m.token === 'string' ? m.token : null,
    })
  }
  return {
    shared: {
      receivedOn: checked.receivedOn ?? null,
      allStepsEntered: s.allStepsEntered as boolean, residential: s.residential as boolean, noThirdPartyFunds: s.noThirdPartyFunds as boolean,
      rentCaps, comparisonCentsPerM2: checked.comparisonCentsPerM2 ?? null,
    },
    members,
  }
}
