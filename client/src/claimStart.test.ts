// „Forderung anlegen“ aus Meldung, Schaden und Arbeit (#1125): wann angeboten, womit vorbelegt, und wann es die Forderung
// schon gibt. Ohne DOM.
import { describe, expect, it } from 'vitest'
import type { CostItem, Damage, Tenancy, TenantClaimView, WorkEntry } from '../../shared/types.ts'
import { backToOriginLabel, claimCaseOfDamage, claimCaseOfWork, claimOffer, claimStart, LIABILITY_TEXT, type ClaimStock } from './claimStart'

const plain = (s: string): string => s.replace(/\u00a0/g, ' ')
const damage = (patch: Partial<Damage> = {}): Damage => ({
  id: 'd1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: 't1', noticedOn: '2026-03-01', reportedBy: null, title: 'Balkontür beschädigt',
  description: null, cause: 'tenant', insurance: null, status: 'open', doneOn: null, kind: null, contractor: null, ...patch,
})
const request = (patch: Partial<Damage> = {}) => damage({ kind: 'request', cause: 'unknown', title: 'Schlüssel verloren', ...patch })
const work = (patch: Partial<WorkEntry> = {}): WorkEntry => ({
  id: 'w1', propertyId: 'p1', unitId: 'u1', equipmentId: null, dutyKey: null, kind: 'repair', doneOn: '2026-03-10', contractor: null, byCommunity: false,
  description: 'Zylinder getauscht', note: null, damageId: 'd1', costItemIds: ['c1'], dutyEquipmentIds: [], ...patch,
})
const item = (id: string, amountCents: number, patch: Partial<CostItem> = {}) => ({ id, amountCents, category: 'Nicht umlagefähig', ...patch }) as CostItem
const claim = (patch: Partial<TenantClaimView> = {}): TenantClaimView => ({
  designation: 'forderung:f1', tenancyId: 't1', tenantName: 'Becker', unitName: 'EG', kind: 'damage', label: 'Schaden: Balkontür', date: '2026-03-12',
  amountCents: 20000, paidCents: 5000, openCents: 15000, payments: [], claimId: 'f1', reason: 'Balkontür', ...patch,
})
const stock = (patch: Partial<ClaimStock> = {}): ClaimStock => ({
  works: [work()], costItems: [item('c1', 18000)], damages: [damage()], equipment: [], claims: [],
  tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Becker', start: '2024-01-01', end: null } as Tenancy], ...patch,
})

describe('wann angeboten', () => {
  it('Schaden nur bei Ursache „durch den Mieter“ mit Mietverhältnis', () => {
    expect(claimCaseOfDamage(damage(), stock())).not.toBeNull()
    for (const cause of ['unknown', 'wear', 'thirdParty', 'chance'] as const) expect(claimCaseOfDamage(damage({ cause }), stock())).toBeNull()
    expect(claimCaseOfDamage(damage({ tenancyId: null }), stock())).toBeNull()
  })
  it('Meldung immer, wenn ein Mietverhältnis feststeht', () => {
    expect(claimCaseOfDamage(request(), stock())).not.toBeNull()
    expect(claimCaseOfDamage(request({ tenancyId: null }), stock())).toBeNull()
  })
  it('Arbeit nach ihrer Meldung oder ihrem Schaden, sonst nach dem Bewohner am Tag der Arbeit', () => {
    expect(claimCaseOfWork(work(), stock({ damages: [damage({ cause: 'wear' })] }))).toBeNull()
    expect(claimCaseOfWork(work(), stock())?.tenancyId).toBe('t1')
    expect(claimCaseOfWork(work({ damageId: null }), stock())?.tenancyId).toBe('t1')
    expect(claimCaseOfWork(work({ damageId: null, doneOn: '2023-01-01' }), stock())).toBeNull()
    expect(claimCaseOfWork(work({ damageId: null, unitId: null }), stock())).toBeNull()
    expect(claimCaseOfWork(work({ damageId: null, kind: 'maintenance' }), stock())).toBeNull()
  })
})

describe('Vorbelegung', () => {
  const start = (d: Damage, s: ClaimStock) => claimStart(claimCaseOfDamage(d, s) ?? expect.fail('kein Angebot'), s, '2026-04-20')

  it('Schaden: Art, Grund, Verknüpfung, Betrag aus der Rechnung mit Satz zur Herkunft', () => {
    const s = start(damage(), stock())
    expect(s.form).toEqual({ tenancyId: 't1', kind: 'damage', date: '2026-04-20', amount: '180,00', reason: 'Balkontür beschädigt', damageId: 'd1', taxable: true, note: '', number: '' })
    expect(plain(s.notice)).toBe(`Der Betrag ist ein Vorschlag aus der verknüpften Kostenposition: 180,00 €. ${LIABILITY_TEXT}`)
    expect(s.origin).toEqual({ kind: 'damage', id: 'd1', label: 'Zurück zum Schaden' })
  })
  it('Meldung: Art offen und nicht als Schaden verknüpft (der Server lehnt sie ab)', () => {
    const s = start(request(), stock({ damages: [request()] }))
    expect(s.form).toMatchObject({ kind: '', damageId: '', reason: 'Schlüssel verloren', amount: '180,00' })
    expect(s.origin.label).toBe('Zurück zur Meldung')
  })
  it('mehrere Arbeiten: Summe, jede Position einmal, Erstattung abgezogen', () => {
    const works = [work({ costItemIds: ['c1', 'c2'] }), work({ id: 'w2', costItemIds: ['c2', 'c3'] }), work({ id: 'w3', damageId: 'anderer', costItemIds: ['c4'] })]
    const s = start(damage(), stock({ works, costItems: [item('c1', 100000), item('c2', 1050), item('c3', -40000), item('c4', 7)] }))
    expect(s.form.amount).toBe('610,50')
    expect(plain(s.notice)).toContain('aus 3 verknüpften Kostenpositionen von 2 Arbeiten: 1.010,50 € abzüglich 400,00 € Gutschriften.')
  })
  it('nie negativ: gedeckt durch die Erstattung oder ohne Rechnung bleibt der Betrag leer, mit Satz', () => {
    const covered = start(damage(), stock({ works: [work({ costItemIds: ['c1', 'c2'] })], costItems: [item('c1', 100), item('c2', -200)] }))
    expect(covered.form.amount).toBe('')
    expect(covered.notice).toContain('Gutschriften decken die verknüpften Kosten')
    const none = start(damage(), stock({ works: [] }))
    expect(none.form.amount).toBe('')
    expect(none.notice).toContain('noch keine Rechnung als Kostenposition verknüpft')
  })
  it('Vorsteuer: Bei steuerpflichtiger Vermietung ohne die Umsatzsteuer', () => {
    const t = [{ id: 't1', unitId: 'u1', tenantName: 'Laden', start: '2024-01-01', end: null, vat: [{ from: '2024-01', treatment: 'opted' }] }] as unknown as Tenancy[]
    const costItems = [item('c1', 11900, { inputVatCents: 1900 })]
    expect(start(damage(), stock({ costItems })).form.amount).toBe('119,00')
    const s = start(damage(), stock({ costItems, tenancies: t }))
    expect(s.form.amount).toBe('100,00')
    expect(s.notice).toContain('ohne die Umsatzsteuer')
  })
  it('eine umgelegte Position wird genannt, damit sie nicht zweimal verlangt wird', () => {
    expect(start(damage(), stock({ costItems: [item('c1', 18000, { category: 'Hauswart' })] })).notice).toContain('schon über die Betriebskosten')
    expect(start(damage(), stock()).notice).not.toContain('Betriebskosten')
  })
  it('eine Rechnung, die auch zu einer Arbeit außerhalb des Vorgangs gehört, wird genannt (S1)', () => {
    const sentence = 'Die Rechnung gehört auch zu einer anderen Arbeit; verlangen Sie nur den Anteil dieses Mieters.'
    expect(start(damage(), stock({ works: [work(), work({ id: 'w2', damageId: 'anderer' })] })).notice).toContain(sentence)
    expect(start(damage(), stock({ works: [work(), work({ id: 'w2', damageId: 'anderer', costItemIds: ['c9'] })] })).notice).not.toContain(sentence)
    expect(start(damage(), stock({ works: [work(), work({ id: 'w2' })] })).notice).not.toContain(sentence)
  })
  it('Arbeit ohne Meldung: Grund aus der Beschreibung, sonst Art und Tag; langer Grund passt in das Feld', () => {
    const of = (w: WorkEntry) => claimStart(claimCaseOfWork(w, stock()) ?? expect.fail('kein Angebot'), stock({ works: [w] }), '2026-04-20')
    expect(of(work({ damageId: null })).form).toMatchObject({ kind: '', damageId: '', reason: 'Zylinder getauscht' })
    expect(of(work({ damageId: null })).origin).toEqual({ kind: 'work', id: 'w1', label: 'Zurück zur Arbeit' })
    expect(of(work({ damageId: null, description: null })).form.reason).toBe('Reparatur vom 10.03.2026')
    expect(of(work({ damageId: null, description: 'x'.repeat(300) })).form.reason).toHaveLength(200)
  })
  it('Arbeit an einem Schaden: der ganze Schaden, zurück zu ihm', () => {
    const s = stock({ works: [work(), work({ id: 'w2', costItemIds: ['c2'] })], costItems: [item('c1', 100), item('c2', 250)] })
    const c = claimStart(claimCaseOfWork(work(), s) ?? expect.fail('kein Angebot'), s, '2026-04-20')
    expect(c.form).toMatchObject({ amount: '3,50', damageId: 'd1', kind: 'damage' })
    expect(c.origin.kind).toBe('damage')
  })
})

describe('gibt es schon', () => {
  const offer = (d: Damage, claims: TenantClaimView[] | null, patch: Partial<ClaimStock> = {}) => {
    const s = stock({ claims, damages: [d], ...patch })
    return claimOffer(claimCaseOfDamage(d, s) ?? expect.fail('kein Angebot'), s)
  }
  it('Schaden: über die Verknüpfung, auch bezahlt', () => {
    expect(offer(damage(), []).existing).toBeNull()
    expect(offer(damage(), [claim({ damageId: 'anderer' })]).existing).toBeNull()
    const hit = offer(damage(), [claim({ damageId: 'd1' })])
    expect(hit.existing?.claimId).toBe('f1')
    expect(plain(hit.text)).toBe('Mieter: Becker. Dazu steht schon eine Forderung im Mietkonto: Schaden: Balkontür, 200,00 €, davon offen 150,00 €.')
    expect(plain(offer(damage(), [claim({ damageId: 'd1', openCents: 0 })]).text)).toContain('200,00 €, beglichen.')
  })
  it('Kleinreparatur an einer verknüpften Position zählt als Forderung', () => {
    expect(offer(request(), [claim({ kind: 'smallRepair', costItemId: 'c1', claimId: undefined, reason: undefined })]).existing).not.toBeNull()
    expect(offer(request(), [claim({ kind: 'smallRepair', costItemId: 'c9', claimId: undefined, reason: undefined })]).existing).toBeNull()
  })
  const small = (costItemId: string, patch: Partial<TenantClaimView> = {}) =>
    claim({ designation: `kleinreparatur:${costItemId}`, kind: 'smallRepair', costItemId, claimId: undefined, reason: undefined, label: 'Kleinreparatur: Zylinder', ...patch })
  it('Kleinreparatur eines anderen Mieters an derselben Rechnung sperrt nicht (M1)', () => {
    const o = offer(request(), [small('c1', { tenancyId: 't2', tenantName: 'Nachbar' })])
    expect(o).toMatchObject({ existing: null, canCreate: true })
  })
  it('Kleinreparatur über nur eine von mehreren Positionen: beides angeboten, die zugeordnete nicht im Betrag (M1)', () => {
    const s = stock({ works: [work({ costItemIds: ['c1', 'c2'] })], costItems: [item('c1', 8000), item('c2', 30000)], claims: [small('c1')] })
    const c = claimCaseOfDamage(damage(), s) ?? expect.fail('kein Angebot')
    const o = claimOffer(c, s)
    expect(o.existing?.costItemId).toBe('c1')
    expect(o.canCreate).toBe(true)
    expect(o.text).toContain('deckt nicht alle Kosten')
    const started = claimStart(c, s, '2026-04-20')
    expect(started.form.amount).toBe('300,00')
    expect(plain(started.notice)).toContain('Die Kleinreparatur ist nicht enthalten.')
    // Alles zugeordnet, oder der Rest ist nur eine Gutschrift: kein zweites Angebot
    expect(claimOffer(c, { ...s, claims: [small('c1'), small('c2')] }).canCreate).toBe(false)
    expect(claimOffer(c, { ...s, costItems: [item('c1', 8000), item('c2', -100)] }).canCreate).toBe(false)
    // Steht die Forderung selbst schon da, gilt sie
    const both = claimOffer(c, { ...s, claims: [small('c1'), claim({ damageId: 'd1' })] })
    expect(both.existing?.claimId).toBe('f1')
    expect(both.canCreate).toBe(false)
  })
  it('Meldung mit Forderung wird zum Schaden: an Mieter, Grund und Datum erkannt, solange keine Verknüpfung steht (S3)', () => {
    const own = { kind: 'key' as const, reason: 'Balkontür beschädigt' }
    expect(offer(damage(), [claim(own)]).existing?.claimId).toBe('f1')
    expect(offer(damage(), [claim({ ...own, damageId: 'anderer' })]).existing).toBeNull()
    expect(offer(damage(), [claim({ ...own, tenancyId: 't2' })]).existing).toBeNull()
    expect(offer(damage(), [claim({ ...own, date: '2026-02-28' })]).existing).toBeNull()
  })
  it('nennt den Mieter; an einer Arbeit ohne Meldung auch, warum er und was bei einem Schaden des Vormieters gilt (S5)', () => {
    for (const claims of [[], null, [claim({ damageId: 'd1' })]]) expect(offer(damage(), claims).text).toMatch(/^Mieter: Becker\./)
    const w = work({ damageId: null })
    const c = claimCaseOfWork(w, stock()) ?? expect.fail('kein Angebot')
    const o = claimOffer(c, stock({ works: [w] }))
    expect(o.text).toMatch(/^Mieter: Becker, wohnte am 10\.03\.2026 dort\./)
    expect(o.text).toContain('Vormieter')
    expect(offer(damage(), []).text).not.toContain('Vormieter')
  })
  it('Meldung: am selben Grund beim selben Mieter, nicht älter als die Meldung', () => {
    const own = { kind: 'key' as const, reason: 'Schlüssel verloren' }
    expect(offer(request(), [claim(own)]).existing).not.toBeNull()
    expect(offer(request(), [claim({ ...own, reason: ' schlüssel verloren ' })]).existing).not.toBeNull()
    expect(offer(request(), [claim({ ...own, reason: 'Etwas anderes' })]).existing).toBeNull()
    expect(offer(request(), [claim({ ...own, tenancyId: 't2' })]).existing).toBeNull()
    expect(offer(request(), [claim({ ...own, date: '2026-02-28' })]).existing).toBeNull()
    expect(offer(request(), [claim({ ...own, kind: 'arrears' })]).existing).toBeNull()
  })
  it('Forderungen nicht geladen: angeboten, aber gesagt', () => {
    const o = offer(damage(), null)
    expect(o.existing).toBeNull()
    expect(o.text).toContain('ließ sich nicht prüfen')
  })
})

it('Rückweg: Beschriftung je Herkunft', () => {
  expect(backToOriginLabel('damage', true)).toBe('Zurück zur Meldung')
  expect(backToOriginLabel('damage', false)).toBe('Zurück zum Schaden')
  expect(backToOriginLabel('work', false)).toBe('Zurück zur Arbeit')
})
