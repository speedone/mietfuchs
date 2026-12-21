// Das Schreiben zur Freigabe der Kaution nach dem Auszug (#899), ohne DOM (depositRelease.test.ts): bei verpfändetem
// Sparbuch und Bürgschaft, wo kein Geld beim Vermieter liegt und die Aufstellung zum Auszug nichts auszuzahlen hat.
// Briefkopf, Anschrift und Gruß wie der Brief zur Kaution (depositLetter.ts), gezeichnet in components/DepositLetter.tsx.
//
// **Fester Text, keine Bausteine in der Datenbank, nichts eingefroren.** Gelesen (13.12.2026):
// - Sparbuch: Das Pfandrecht an einer Forderung entsteht nach den Regeln ihrer Übertragung und wird der Bank angezeigt
//   (§§ 1274 Abs. 1, 1280 BGB). Aufgehoben wird es durch „die Erklärung des Pfandgläubigers gegenüber dem Verpfänder oder
//   dem Eigentümer, dass er das Pfandrecht aufgebe“ (§ 1255 Abs. 1 BGB, über § 1273 Abs. 2 Satz 1 auch für das Pfandrecht
//   an Rechten). Der Brief geht an den Mieter als Verpfänder und erklärt genau das; der Bank kann er ihn vorlegen.
// - Bürgschaft: Der Sicherungsnehmer kann verpflichtet sein, „die Sicherung zurückzugewähren, sobald feststeht, daß die
//   Sicherung nicht mehr in Anspruch genommen werden kann“; geschuldet ist die „Herausgabe der Bürgschaftsurkunde an die
//   Bürgin“ (BGH, Urteil vom 04.07.2002, VII ZR 502/99, Rn. 16 und 22, zu einer Bürgschaft am Bau). § 371 Satz 1 BGB
//   gibt dem Schuldner neben der Quittung die Rückgabe des Schuldscheins; das LG Berlin (Urteil vom 16.06.1998,
//   20 O 613/97) sprach die Herausgabe einer Mietbürgschaftsurkunde nach § 371 BGB zu. Deshalb geht die Urkunde an den
//   Bürgen, mit einer Abschrift dieses Schreibens.
// - Einbehalt: Die Kaution sichert auch Nachforderungen aus einer noch ausstehenden Betriebskostenabrechnung; ein
//   angemessener Teil darf bis zum Ablauf der Abrechnungsfrist einbehalten werden (BGH, Urteil vom 18.01.2006,
//   VIII ZR 71/05, Leitsatz, entschieden für eine Kaution in Geld). Mit Einbehalt gibt das Schreiben beim Sparbuch nur
//   frei, was darüber hinausgeht, und begrenzt bei der Bürgschaft die Inanspruchnahme auf ihn; die Urkunde bleibt bis
//   dahin. Den Betrag trägt der Vermieter ein (`depositHoldCents`), Mietfuchs schlägt keinen vor.
// Wie der Brief zur Kaution nennt er keine Norm, keine Frist und kein „ich“ oder „wir“.
import type { EffectiveLandlord } from '../../shared/landlord.ts'
import { entranceOf, premisesOf, recipientLines, returnLine, unitAddress, type EntranceUnit } from '../../shared/landlord.ts'
import { depositReleaseTitle, type DepositReleaseForm } from '../../shared/deposit.ts'
import { salutationOf } from '../../shared/letter.ts'
import { fmtDate, fmtEuro } from './api'
import { holdBody, type DepositHoldForm } from './depositForm'
import type { DepositLetterView } from './depositLetter'
import { infoRows } from './letterView'
import type { Property, Tenancy } from './types'

export type DepositReleaseView = Pick<DepositLetterView, 'head' | 'subject' | 'salutation' | 'greeting' | 'signature'> & {
  // Die Absätze des Briefs in ihrer Reihenfolge, mit Einbehalt darunter die Zeile „Zurückbehalten: …“.
  body: string[]
}

export function depositReleaseView(i: {
  tenancy: Pick<Tenancy, 'tenantName' | 'correspondenceAddress' | 'letterSalutation' | 'depositHoldCents' | 'depositHoldNote'> & { end: string }
  form: DepositReleaseForm
  unitName: string
  // #964: die Anschrift der Wohnung; Briefanschrift (ohne abweichende am Mietverhältnis) und Betreff nennen sie
  unit?: EntranceUnit | null
  // Durchsicht M1: die Einheiten des Objekts, damit ein Zimmer die Anschrift seiner Wohnung bekommt (`entranceOf`)
  units?: readonly EntranceUnit[]
  property: Pick<Property, 'name' | 'address'> | null
  landlord: Pick<EffectiveLandlord, 'landlordName' | 'landlordAddress' | 'landlordContact'>
  today: string
}): DepositReleaseView {
  const { tenancy: t, property, landlord } = i
  const name = landlord.landlordName.trim()
  const where = [i.unitName.trim(), unitAddress(entranceOf(i.unit, i.units ?? []), property) || (property?.name ?? '').trim()].filter((x) => x !== '').join(', ')
  const back = returnLine(landlord, property)
  const holdCents = t.depositHoldCents ?? 0
  const amount = fmtEuro(holdCents)
  const held = holdCents > 0 ? `Zurückbehalten: ${fmtEuro(holdCents)}${t.depositHoldNote?.trim() ? ` (${t.depositHoldNote.trim()})` : ''}` : null
  const intro = `Ihr Mietverhältnis${where ? ` über die Wohnung ${where}` : ''} endete am ${fmtDate(t.end)}.`
  const bank = 'Dieses Schreiben können Sie Ihrer Bank vorlegen. Verlangt die Bank für die Freigabe eine Erklärung vor Ort oder einen gemeinsamen Termin, melden Sie sich bitte.'
  const body = i.form === 'pledged'
    ? held === null
      ? [intro, 'Das Pfandrecht an dem Sparbuch, das Sie als Kaution verpfändet haben, wird hiermit aufgegeben; das Sparbuch ist freigegeben.', bank]
      // Durchsicht S1: Der Betrag steht in der Erklärung selbst; die Zeile darunter nennt nur noch den Grund dazu.
      : [intro, `Das Pfandrecht an dem Sparbuch, das Sie als Kaution verpfändet haben, wird hiermit aufgegeben, soweit das Guthaben ${amount} übersteigt; in Höhe von ${amount} bleibt es bestehen.`, held,
        'Über diesen Teil erhalten Sie gesondert Nachricht.', bank]
    : held === null
      ? [intro, 'Aus der Bürgschaft, die Sie als Kaution gestellt haben, werden keine Ansprüche mehr geltend gemacht.', 'Die Bürgschaftsurkunde geht mit einer Abschrift dieses Schreibens an den Bürgen zurück.']
      : [intro, `Aus der Bürgschaft, die Sie als Kaution gestellt haben, werden höchstens noch ${amount} geltend gemacht.`, held,
        'Die Bürgschaftsurkunde bleibt bis dahin beim Vermieter und geht danach an den Bürgen zurück; darüber erhalten Sie gesondert Nachricht.']
  return {
    head: {
      sender: name,
      senderAddress: landlord.landlordAddress,
      returnLine: back,
      recipient: recipientLines(t.tenantName, t, premisesOf(entranceOf(i.unit, i.units ?? []), property)),
      info: infoRows({ name, returnLine: back, address: landlord.landlordAddress, contact: landlord.landlordContact }, fmtDate(i.today)),
    },
    subject: `Kaution: ${depositReleaseTitle(i.form, t)}${where ? `\n${where}` : ''}`,
    salutation: salutationOf(t.tenantName, t.letterSalutation),
    body,
    greeting: 'Mit freundlichen Grüßen',
    signature: name,
  }
}

// Überschrift und Satz im Fenster „Kaution“ je Form. Was der Vermieter selbst tut, sagt der Satz: das Schreiben an den
// Mieter schicken, bei der Bürgschaft die Urkunde mit einer Abschrift an den Bürgen (BGH VII ZR 502/99, Rn. 22).
export const DEPOSIT_RELEASE_HEADINGS: Record<DepositReleaseForm, string> = {
  pledged: 'Freigabe des Sparbuchs',
  guarantee: 'Rückgabe der Bürgschaft',
}
export const DEPOSIT_RELEASE_TEXTS: Record<DepositReleaseForm, string> = {
  // Durchsicht S3: ein Satz zum Sparbuch selbst, ohne Rechtsaussage. K3: „kein Geld“ sagt schon `NO_MONEY_FORM_TEXT`.
  pledged: 'Das Schreiben an den Mieter erklärt, dass Sie das Pfandrecht aufgeben, mit Einbehalt nur über den Betrag hinaus; der Mieter kann es seiner Bank vorlegen. Liegt das Sparbuch bei Ihnen, geben Sie es mit dem Schreiben zurück.',
  guarantee: 'Das Schreiben an den Mieter sagt, dass Sie keine Ansprüche mehr geltend machen, mit Einbehalt höchstens noch diesen Betrag. Senden Sie die Bürgschaftsurkunde mit einer Abschrift des Schreibens an den Bürgen zurück, meist die Bank oder Versicherung, die sie ausgestellt hat; mit Einbehalt erst, wenn er erledigt ist.',
}
export const DEPOSIT_RELEASE_HOLD_HINT =
  'Was Sie vorerst nicht freigeben, wenn aus einer noch ausstehenden Betriebskostenabrechnung eine Nachzahlung zu erwarten ist: ein angemessener Teil, längstens bis zum Ablauf der Abrechnungsfrist. Der Bundesgerichtshof hat das für eine Kaution in Geld entschieden (Urteil vom 18.01.2006, VIII ZR 71/05); dass es ebenso für Sparbuch und Bürgschaft gilt, nimmt Mietfuchs an. Leer heißt: alles freigeben.'
export const DEPOSIT_RELEASE_HOLD_UNSAVED = 'Speichern Sie zuerst den Einbehalt; das Schreiben nennt den gespeicherten.'
// Durchsicht K1: Steht der Kautionsstatus auf „zurückgezahlt“, ist die Sache vermutlich erledigt.
export const DEPOSIT_RELEASE_DONE_TEXT = 'Laut Kautionsstatus ist die Kaution erledigt. Das Schreiben brauchen Sie nur, wenn Sie es noch nicht verschickt haben.'

// Durchsicht M1: Ungespeichert ist der Einbehalt nur, wenn er geprüft anders ausfällt als gespeichert („300“ ist
// „300,00“, Leerzeichen am Ende des Grunds zählen nicht). Eine Eingabe, die sich nicht speichern ließe, gilt als
// ungespeichert.
export function holdUnsavedOf(form: DepositHoldForm, tenancy: Pick<Tenancy, 'depositHoldCents' | 'depositHoldNote'>): boolean {
  const checked = holdBody(form)
  if ('problems' in checked) return true
  return (checked.body.depositHoldCents ?? undefined) !== tenancy.depositHoldCents || (checked.body.depositHoldNote ?? '') !== (tenancy.depositHoldNote ?? '')
}
