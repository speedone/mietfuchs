# Kontoauszug und Einlesen aus Tabellen

Hintergrund und Entscheidungen zu `server/src/`. Verbindliche Regeln stehen in `server/src/CLAUDE.md` und `.claude/rules/`.

## Kontoauszug (#188)

Entwurf: docs/superpowers/specs/2026-11-12-kontoauszug-design.md. Tabellen in server/src/db/CLAUDE.md.

- **Lesen** (`bank/read.ts`, `camt.ts`, `mt940.ts`): rein, Datei hinein, Auszüge und Befunde heraus. MT940 liest die IBAN der Gegenseite aus `?31`;
  ist dort keine, gilt genau eine gültige Kennung `IBAN+` im Zweck (#769, `ibanFromTag`), bei mehreren oder falscher Prüfziffer keine. Der Fingerabdruck
  hängt damit an der IBAN, aber ein gespeicherter Tag wird nur nach Anzahl und Summen verglichen: kein Doppeln, kein Befund. `looksLikeBankFile`
  erkennt einen Auszug am Inhalt (camt-Wurzel, MT940-Kopf, ZIP mit solchem Eintrag); `refuseBankFile` in index.ts
  weist ihn an `/api/upload`, `/api/intake`, `/api/extract` und den Heizrouten mit 422 und `bankFile` ab und löscht die
  Datei. **Kein Modul unter `bank/` importiert aus `ai/`**, und `ai/` nimmt aus `bank/` höchstens `looksLikeBankFile`
  (bank-waechter.test.ts).
- **CSV der Bank** (#1018, `bank/table.ts`, rein; Fenster `BankTableReview.tsx`): wird zu Auszügen im Format `csv`, dahinter derselbe Weg wie camt.
  Spalten und Antworten stehen im Formularfeld `table`; solange etwas offen ist, kommt die Vorschau ohne Marke. Die Kopfzeile wird in den ersten
  40 Zeilen gesucht (Vorspann). Nur Tage vor dem Entstehen der Datei gelten als abgeschlossen (wie camt.052): aus „erstellt am“, sonst per
  Rückfrage. Ein Saldo je Zeile gilt nur, wenn er von Zeile zu Zeile aufgeht; er zeigt mit der Zeilenfolge (`runsOf`), ob zwei Dateien
  mitten am Tag aneinander anschließen oder dasselbe Stück zeigen; ist beides möglich, wird gefragt. Trägt jeder Betrag drei Stellen
  („850.000“), fragt `amountStyleOf`, ob es Tausender sind, ebenso bei Kosten und Zahlungen; Mietverhältnisse lehnen die Zeile ab. `coverage.ts` übergeht ihn, sonst meldete es Lücken, wo nur Tage ohne Umsatz sind. Eine Kontonummer ohne IBAN
  wird gefragt und nie ein eigenes Konto, denn dasselbe stünde aus camt schon da. Die Zuordnung merkt sich der Browser je Kopfzeile
  (`bankTableView.ts`), nur Namen und Ziele. `isBankHeader` erkennt die Umsatzliste auch für `looksLikeBankFile` und „Zahlungen einlesen“.
- **Einlesen** (`bank/importPlan.ts`, `planBankImport`): planen gegen den Bestand, Regeln 1 bis 9 der Spec mit
  Nummer im Code. Einheit des Abgleichs ist der abgeschlossene Buchungstag je Konto; Quelle ist die einzelne
  Seite (#1324): `bank/overlap.ts` entscheidet für ein ZIP, für die Seiten einer Datei und gegen den gespeicherten Tag mit
  derselben Regel. `assemble` beweist über den Endsaldo, welche Seiten ein Auszug sind; `relate` sagt je Tag, ob zwei Quellen
  dasselbe zeigen, aneinander anschließen oder ob es offen ist. Verschiedene Formate werden nie addiert (Vorrang 053, MT940,
  052). Sonst gelten alle Zeilen, und können zwei dieselbe Zahlung sein, ist es eine Frage vom Typ `line`; sie hält das Einlesen
  nicht auf, nur diese Zeile bleibt zurück. Gleiche Zahlungen eines Tages sind eine Frage, auch aus mehreren
  Auszügen (`paymentsOf`, #1449), und sie zählt mit, was schon übernommen ist (`counted`): Zwei Fragen zur selben Zahlung beantwortet jeder
  zweimal mit dem, was auf seinem Konto steht, und hätte danach eine zu viel. Dieselbe Zahlung heißt dabei `samePayment` (lines.ts):
  gleicher Betrag, verträglicher Zahler und derselbe Text, zwischen zwei Formaten auch ein gekürzter; Miete und Garage zählen getrennt.
  Kann das Gegenstück nur eine Zeile mit anderem Text sein, nennt die Frage die Stelle, aber keine Zahl. Eine Antwort, die nicht zur
  Anzahl passt, gilt nicht, und die Frage bleibt. Bei privaten Umsätzen eines Mischkontos fehlt `counted`, denn dort steht nur die
  Tagessumme: Wer dieselbe Frage nach dem Zurücknehmen oder beim nächsten Einlesen noch einmal mit „zwei“ beantwortet, hat in der
  Tagessumme eine zu viel. Ein Eingang, der die Miete eines noch unbekannten Zahlers sein kann (`unknownPayer`), zählt dagegen mit, sobald
  er schon einzeln dasteht: Sonst brächte dieselbe ehrliche Antwort „zwei“ eine Miete zu viel. `bank_open_lines` hält je Datei und Tag, was
  offen blieb (Karte „Konten“ nennt es statt „lückenlos“) und was als „eine Zahlung“ beantwortet ist; gemerkt gilt das nur für
  dieselbe Datei (Prüfsumme) und den Import des Gegenstücks, möglichst eines, das wirklich gespeichert ist. Wird dieser zurückgenommen, ist die Frage wieder offen (SET NULL).
  Hält der Abgleich an einem Tag mit einem gemerkten „Nein“ beim nächsten Einlesen dieser Datei eine Zeile für neu, fragt er, statt sie zu buchen (#1578).
  Privates auf dem Mischkonto steht dort ohne Betrag. Vorher stand hier ein Erkennen von Reihen, das für jede neue Aufteilung eine Ausnahme brauchte und still
  Umsätze verlor. Ein Saldo gilt nur als Beweis, wenn er zu dieser Seite gehört: Manche Bank wiederholt den Anfangssaldo des
  ganzen Auszugs auf jeder Seite. Nennt die Bank Kennungen, entscheiden sie in jedem Durchgang vor den Salden, auch bei
  Sammelbuchungen. Steht Nachgebuchtes außer der Datumsfolge, sagt der Saldo nichts über den einzelnen Tag.
  Zwei Auszüge mit getrennten Zeiträumen, deren Salden aneinander schließen (`chainsOf`, auch über schon Eingelesenes), sind nie
  Kopien voneinander; ist das nicht bewiesen, wird nach einer Zeile mit Buchungstag außerhalb ihres Zeitraums gefragt. Ebenso (#1459), auch
  bei zwei Formaten, wenn sich die Salden vor dem Tag widersprechen, der eine Auszug mit dem Endsaldo des anderen beginnt oder der Text ein ganz
  anderer ist, oder wenn der andere Auszug dieselbe Zahlung öfter zeigt, und
  wenn zwei Auszüge desselben Formats eine Zeile gemeinsam und je noch eine andere zeigen. Kennt der Bestand eine Zahlung schon zweimal aus Auszügen, die
  auch dieselbe zeigen könnten, ist die dritte eine Frage (`countedTwice`, #1462): Der Vermieter hat dort mitgezählt, was er auf seinem
  Konto sieht, vielleicht auch die, die erst jetzt kommt. Was eine Datei schon brachte, bekommt sie beim erneuten Einlesen zurück, je
  Auszug mit demselben Zeitraum, auch die offenen Zeilen (`pairOwn`, #1463); sonst hinge eine Zahlung am falschen Import und käme aus dem
  nächsten Auszug noch einmal. **Sammelbuchungen** (#1570): Zeigt eine Datei die Posten einzeln, die eine andere in einem anderen Format als Sammelbuchung nennt,
  wird diese aufgelöst (`split`), und es gelten die Regeln für einzelne Zeilen. Ohne Frage bekannt sind die Posten nur, wenn alle
  aufgehen; kommt nur einer dazu, steht er ohne die Angaben der Sammelbuchung da. Nennt eine Datei nur die Summe (`groupSums`), ist es
  dasselbe Geld, wenn Anfangs- und Endsaldo des Tages gleich sind, sonst nennt die Frage beide Seiten (`others`). Im selben Format
  wird nie aufgelöst: Dort nennt eine Bank sie immer gleich, und gleich hohe Umsätze daneben sind andere. Auf dem Mischkonto
  fehlen einer gespeicherten Sammelbuchung ihre privaten Posten (#1573); dieselbe ist sie, wenn Summe und Postenzahl gleich sind und alle übrigen auch dort stehen (`partsOf`). Fehlt ihr ein Posten, der nicht privat ist, oder nennt die Bank eine andere Kennung, ohne dass ein Saldo beide gleichsetzt, wird gefragt (`otherBatch`). Welche gespeicherten Posten zusammengehören, sagt ohne Kennung die Datei (`batchStarts`). Die Zahlung eines Mieters gilt nur dann als Teil einer privaten Tagessumme, wenn diese genau aufgeht, und
  nie, wenn schon das Private desselben Auszugs in dieser Datei sie ausfüllt (`filled`). Ein anderer Auszug derselben Datei zählt dabei
  nicht: Was nur er zeigt, ist neu. Passt von zwei gleich hohen Eingängen unbekannter Zahler nur einer in die Summe, weiß Mietfuchs nicht,
  welcher, und fragt nach beiden. Könnte sie darin stecken, fragt Mietfuchs nicht „Ist es derselbe?“,
  sondern ob sie einzeln übernommen werden soll (`privateSum`), auch beim Eingang eines noch unbekannten Zahlers (`unknownPayer`): Die ehrliche Antwort „eine Zahlung“ ließe sonst eine Miete weg, die
  mit dem Privaten nichts zu tun hat. Ein Tagesbericht und
  eine CSV-Datei gelten bis zum Tag vor dem Abruf: Was bis dahin nachgebucht ist, steht darin. **Bekannte Grenze**: Zwei gleiche
  Zahlungen desselben Buchungstags, eine nachgebucht, und ein Auszug mit der zweiten, dessen Anfangssaldo auf diesen Tag oder wenige Tage
  davor datiert ist (MT940, camt.053 ohne `FrToDt`). Die zweite fehlt still, wenn kein Saldo sie von der ersten trennt: weil die erste nur aus
  einem Tagesbericht oder einer CSV-Datei bekannt ist oder weitere Nachbuchungen den Saldo vor dem Tag unbekannt machen. Sind
  gleiche mit „zwei“ oder „drei“ beantwortet und wird danach ein Import zurückgenommen und wieder eingelesen, kann selten eine
  fehlen oder doppelt dastehen, denn gemerkt ist nur „dieselbe“, nicht „zwei“ (Zahlen im PR #1457). Manche Bank
  datiert den Anfangssaldo auf den ersten Tag des Auszugs; eine Frage käme dann zu jeder Miete am Monatsersten. Gleiche Salden
  allein beweisen keine Kopie, denn der Saldo kann zurückkehren. `bank_days` hält den Beitrag **je Import**; ein Nachtrag gehört dem Import, der ihn brachte, und
  geht mit ihm. Nicht erkennbar bleiben eine fehlende
  Seite, deren Umsätze sich aufheben, zwei Seiten mit gleichen Zeilen und gleichen Salden ohne Kennung im selben ZIP und Nachgebuchtes auf
  einer Seite, die einzeln neben Tagesauszügen oder einem Tagesbericht eingelesen wird. Alte Doppelte (bis 0.29) findet `bank/duplicates.ts` an Importen mit
  `fingerprint_version` 1: sicher über die Salden, sonst als Frage. Auf dem **Mischkonto** (Voreinstellung) wird nur
  gespeichert, was von oder an Mieter- bzw. Zahler-IBANs geht oder per Antwort zur Vermietung gehört; Eingänge
  unbekannter Herkunft sind Rückfragen, Ausgänge an Unbekannt privat. camt.054 zerlegt nur eine gespeicherte,
  unverknüpfte Sammelbuchung desselben Tags, vollständig und auf dem Mischkonto nur mit Mieter-Posten. Routen
  `POST /api/bank/import/plan` (Trockenlauf) und `POST /api/bank/import` (neu geplant in der Schreibschlange, Marke,
  409 mit neuer Vorschau); die Datei bleibt im Arbeitsspeicher (eigener multer, 20 MB). Die Oberfläche zeigt nicht
  `sentence`, sondern baut Vorschau und Mitteilung aus `summary` („eingelesen“, nicht „übernommen“; `alreadyImportedOn`
  nur beim schon eingelesenen Auszug).
  **Vorschlag zur Rückfrage** (`bank/importSuggest.ts`, Nachtrag 13.11.): Passen Name (Wörter des Mieternamens ohne
  Anrede, Umlaute umschrieben, in beliebiger Reihenfolge) und Betrag (Monats-Soll des Buchungsmonats, des Vor- oder
  Folgemonats) zu genau einem Mietverhältnis, trägt die Frage `suggestion`; der Client belegt die Antwort damit vor.
  Nur der Name ist kein Beleg. Der Vorschlag kommt erst in der Route dazu (`withSuggestions`), Plan und Marke bleiben.
  **Mieternummer im Zweck** (#1085, Rangfolge im Kopf von importSuggest.ts): Nennt der Zweck die `tenantNumber` genau
  eines Mietverhältnisses (über alle Objekte, im selben Zeitfenster wie der Name), ist das der Vorschlag, auch ohne Name
  und Betrag; Grund „Mieternummer … im Verwendungszweck passt zu …“. Rang: IBAN (dann gibt es keine Rückfrage) vor
  Nummer vor Name und Betrag. Nur auf dem Mischkonto, denn nur dort fragt die Vorschau. Dieselbe Nummer an mehreren
  im Zeitfenster (Vergleich wie der Hinweis am Feld, ohne Groß/Klein; ein längst beendetes zählt nicht, beim
  Mieterwechsel darf sie mitgehen) oder das genannte außerhalb: die Nummer sagt nichts, Name und Betrag gelten weiter.
  Verschiedene Nummern im Zweck oder Nummer und Name samt Betrag auf verschiedene: kein Vorschlag. **Ganzes Wort**
  (`purposeNamesNumber`, Fälle in bank-import-suggest.test.ts): IBANs im Zweck (auch in Vierergruppen, klein
  geschrieben oder direkt hinter „IBAN“; erst ab 15 Zeichen) ausgeblendet; davor und dahinter kein Buchstabe,
  keine Ziffer und kein verbindendes Zeichen (`. , / : - +`) vor einer Ziffer (Datum, Uhrzeit, Betrag, „12/2026“), nicht
  neben EUR/Euro/€; eine Fundstelle in einer längeren Nummer zählt nicht. Nummern aus ein oder zwei Zeichen, ohne Ziffer
  oder jahresartig (1900 bis 2099) nur direkt hinter dem Wort („Mieternummer“, „Mieter-Nr.“, „MNr.“, „Kd.-Nr.“). Hausnummer, Vorwahl
  oder Postleitzahl gleich einer Nummer ab drei Ziffern träfe; der Vermieter bestätigt. Offene Umsätze (match.ts),
  also auch das reine Vermieterkonto, lesen die Nummer nicht.
  **Gemerkte Zahler** (`tenancy_payers`): `GET /api/bank/payers`, `DELETE /api/bank/payers/:id` (Verlauf „Gemerkten
  Zahler entfernt“); entfernt fragt das nächste Einlesen wieder, Gespeichertes bleibt. Karte „Gemerkte Zahler“ auf der
  Reiter „Kontoauszug“ des Mietkontos.
- **Lückenlos** (`bank/coverage.ts`): nur über Auszüge mit Salden, ein enthaltener Auszug zählt nicht; Wortlaut nie
  „Einnahmen vollständig“. Überlappen sich zwei nur teilweise (#1383), schließt der spätere an, wenn sein Anfangssaldo dem
  Saldo des früheren am Tag davor gleicht (dessen Anfangssaldo plus die Tagessummen des Kontos davor) und die Salden des
  früheren mit diesen Tagessummen selbst aufgehen; sonst ist es eine Lücke über die Tage der Überlappung (`overlapping`).
  Gleiche Salden an den Enden genügen weiter wie zuvor, auch in einer Überlappung (Anfangssaldo auf dem Vortag); die neue
  Regel schließt nur zusätzlich an und macht aus keinem „lückenlos“ eine Lücke.
- **Fremde Währung** (#1387, `addBookings` in `bank/statement.ts`): Eine Buchung ohne sicheren Eurobetrag bleibt draußen, der
  Auszug gilt trotzdem. Seine Salden enthalten ihren Eurowert und passen nicht zu den gelesenen Umsätzen; beim Abgleich gilt er
  deshalb wie einer ohne Salden (`heldBalances`), am Import stehen die Salden der Bank. Dass außer ihr noch ein Umsatz fehlt, ist
  nur an der Richtung der Differenz zu erkennen (dann lehnt die Saldenprobe ab, ebenso bei fremden Ein- und Ausgängen in einem
  Auszug, denn dann passt jede Differenz); sonst nennt die Vorschau die Differenz, und der Vermieter vergleicht. Ein Eurobetrag der
  Bank (`TxAmt`, `CntrValAmt`, nie `InstdAmt`) gilt nur, wenn die Salden ihn bestätigen, im Tagesbericht also nie: Er kann vor dem
  Entgelt stehen. MT940 nennt immer den Betrag in Kontowährung, sein Kennbuchstabe belegt nichts. Ein Tag mit fremder Buchung gilt
  in overlap.ts nie als ganz (`lacking`), sonst erledigte die Datei die offene Frage zum Eurobetrag aus einer anderen.
  Am Import stehen nur Tag, Anzahl und der Rest laut Salden (`skippedDays`), denn Privates steht auf einem Mischkonto nie einzeln
  da; der Tag gilt als eingelesen und öffnet `openDaysOf` nicht. Der Hinweis am Konto (`foreignDaysOf`) fasst je Tag zusammen und
  bleibt, bis der Vermieter ihn erledigt (`done`, am Import, fällt mit ihm). **Mietfuchs rechnet nicht aus, ob die Buchung
  inzwischen in Euro dasteht**: Über mehrere Dateien, offene Fragen und Rücknahmen hinweg brauchte das Merker an vielen Importen
  ohne fremde Währung, für einen seltenen Fall.
  `coverageOf` rechnet mit dem Rest: Ein Auszug gilt als aufgegangen, wenn seine Umsätze ohne oder mit genau diesem Rest die Salden
  ergeben. Ob das Konto lückenlos heißen darf, entscheidet danach nur der offene Hinweis (`coverageText`). Ohne bekannten Rest
  (mehrere Seiten oder Auszüge in einem Import) bleibt eine teilweise Überlappung eine Lücke, auch nach „Erledigt“. Nimmt jemand
  einen Import zurück, gehen erledigte Hinweise zu den Tagen, die er brachte, wieder auf: Er kann die Buchung in Euro gebracht haben.
- **Zurückgenommener Import** (#1403, `lostDaysOf`): Jeder Import merkt sich in `skippedDays` mit `known` die Tage seiner Datei, die
  schon ein anderer gebracht hatte. Hat kein vorhandener Import mehr etwas zu so einem Tag, heißt das Konto nicht lückenlos und
  nennt die Datei, die ihn enthält; noch einmal eingelesen, bringt sie ihn. Beträge spielen keine Rolle, darum stimmt es auch auf dem
  Mischkonto, neben Nachgebuchtem und neben fremder Währung. Überlappen sich die übrigen Auszüge, geht ihr Saldo ohne den Tag
  nicht auf; die Kette geht dann trotzdem über sie weiter (#1555), sonst stünde dort eine Lücke zwischen Auszügen, die jeden Tag
  abdecken. Eine wirkliche Lücke davor geht den fehlenden Tagen vor. Zwei Grenzen: Brachten zwei Importe je einen Teil eines Tages, fällt
  das Fehlen eines Teils so nicht auf. Importe aus der Zeit vor `known` tragen nichts. In beiden Fällen bleibt nur
  `unbalancedOf`, und das meldet neben Nachgebuchtem nur, was kein Nachbuchen erklärt, und schweigt bei unbekanntem Rest.
- **Geht ein Auszug auf?** (#1384, `unbalancedOf`): Je Auszug der Kette Anfangssaldo plus Tagessummen gegen den Endsaldo; geht
  es sicher nicht auf, heißt das Konto nicht „lückenlos“, sondern nennt Auszug und Differenz (`unbalanced`). **Kein Fehlalarm
  geht vor**: Sicher zum Auszug gehören nur seine eigenen Zeilen an inneren Tagen; Zeilen am ersten und letzten Tag (Vortag,
  Ende um 00:00 Uhr) und Zeilen anderer Auszüge (dasselbe oder dort nachgebucht) dürfen dazugehören oder nicht. Ungesagt bleibt
  es bei CSV und Tagesbericht im Zeitraum (Ausnahme: nächster Punkt), ausgelassenen Tagen und bei Importen, zu denen schon die Meldung
  über doppelte Umsätze (#1324) spricht; mit offenen Umsätzen gilt deren Satz. Nachgebuchtes macht jeden Auszug
  unsicher, der den Zeitraum des Imports berührt, über den es gespeichert ist: Die Zeile steht an ihrem Buchungstag, in den
  Salden steht der Umsatz am Tag, an dem die Bank ihn gebucht hat. Gemeldet wird daneben nur eine Differenz, die keine Verteilung der
  unsicheren Umsätze erklärt (`beyondLate`, #1462): Unsicher ist, was in den zwei Wochen vor dem zweiten Tag des Auszugs oder in seinen letzten zwei
  Wochen datiert ist oder aus einem Import kommt, der später endet. Steht eine Zeile außerhalb des Zeitraums ihres Imports, zählt dieser Zeitraum statt des Datums, denn darin hat die Bank
  sie gebucht; so stört auch eine Wochen später gebuchte nicht. Bei mehr als zwölf unsicheren Umsätzen, einer Tagessumme aus mehreren privaten
  darunter oder einem beteiligten Import ohne Salden bleibt es ungesagt. **Bekannte Grenze**: Steht nichts Nachgebuchtes außerhalb seines Zeitraums, greift
  diese Prüfung nicht, und ein kürzerer Auszug kann eine nachgebuchte Zahlung, die über einen längeren gespeichert ist, als Differenz melden. **Das Vorzeichen der Differenz deutet nichts**: Ein fehlender
  Ausgang macht sie positiv wie ein doppelter Eingang, der Satz bleibt deshalb neutral; `candidateOf` nennt als Anhaltspunkt
  einen Umsatz über genau den Betrag nur, wenn er mindestens zweimal gleich dasteht. Der Satz rät zuerst nur zum erneuten Einlesen, denn Zurücknehmen
  verlangt gelöste Zuordnungen; den Weg danach (Backup, „Lösen, Zahlung behalten“, zurücknehmen, neu einlesen, die erfasste
  Zahlung verknüpfen) nennt die Anleitung `bankStatement`. Die Tagessummen ordnet `indexDays` einmal, jede Prüfung liest
  ihren Ausschnitt.
- **Doppelte Zahlung aus CSV oder Tagesbericht** (#1404, `repeatedIn`): Zeilen aus diesen Dateien einfach mitzuzählen, meldet
  gesunde Konten (Nachgebuchtes steht dort am Buchungstag, in den Salden erst im nächsten Auszug). Genannt wird deshalb nur, was
  sich genau erklärt: Der Auszug geht in keiner Lesart seiner Salden auf (`balancesOf`: ohne ersten oder letzten Tag,
  zurückdatiert), und die Differenz ist der Betrag eines Umsatzes, der mehrfach gleich dasteht. Gegenprobe für zwei echte gleiche,
  von denen die Bank einen später bucht: Geht der nächste Auszug nicht auf, bleibt es ungesagt; in den letzten zwei Wochen des
  jüngsten Auszugs wartet die Aussage. Ungesagt bleiben zwei verschiedene doppelte
  Zahlungen in einem Auszug und private auf dem Mischkonto. Der Zufallslauf in bank-coverage.test.ts vergleicht gesunde Konten mit
  der Aussage ohne diese Regel (`INV_ROUNDS` für lange Läufe). Zurückzunehmen ist hier die CSV-Datei, nicht der Auszug
  (`candidate.fileName`).
- **Auszug ohne neue Umsätze** (#1437): Kennt das Konto seine Tage schon aus einer CSV-Datei oder einem Tagesbericht, steht er trotzdem als
  Import da, denn nur seine Salden belegen „lückenlos“. Nicht, wenn andere Auszüge mit Salden jeden seiner Tage enthalten. So ein
  Import hat keine Tagessummen: Zurückgenommen, nimmt er nur die Salden mit. Beim Abgleich der Umsätze (`bringing` in
  `bank/importPlan.ts`) redet er nicht mit, sonst fragte dieselbe Datei beim zweiten Mal anders. Dass jede Reihenfolge dasselbe ergibt,
  prüft die Invariante in bank-import-plan.test.ts (`INV_ROUNDS`). Bestätigt er nur Nachgebuchtes (Buchungstag vor seinem Beginn), gilt
  er in `indexDays` selbst als Import mit Nachgebuchtem. Eine Differenz meldet er nur, wenn kein Nachbuchen sie erklärt (`beyondLate`):
  Seine Umsätze waren ja da, übrig bleibt meist etwas, das die Bank erst nach seinem Ende gebucht hat. Passt er in einer Überlappung nicht an einen anderen, geht die Kette
  ohne ihn weiter, sonst hieße ein gesundes Konto „Salden passen nicht“. **Bekannte Grenze**: Schließen zwei Auszüge nicht aneinander an und
  liest jemand danach einen dritten, dessen Tage beide schon enthalten, wird der nicht gemerkt und schließt die Kette nicht.
- **Bekannte Grenze der doppelten Zahlung** (#1404): Zwei echte gleiche Zahlungen am selben Tag, eine davon nachgebucht, und ein Auszug, dessen
  Beginn auf diesem Tag liegt (MT940, auch camt.053 mit Beginn am Vortag). Die erste steckt dann schon im Anfangssaldo, die zweite bringt
  der Auszug, und der Tag gilt ganz als seiner: Mietfuchs nennt eine doppelte Zahlung mit ihrer Datei, obwohl beide echt sind. Ebenso, wenn
  neben zwei gleichen eine dritte gleich hohe erst nach dem Ende des Auszugs gebucht wird. 1 bis 3 von rund 26.000 Zufallskonten mit
  absichtlich vielen gleichen Beträgen. Den ersten Tag auszunehmen, verschwiege die doppelte Miete vom Ersten; deshalb bleibt es dabei.
- **Abgelehnte Auszüge** (#1409, `bank_refused_statements`): Scheitert die Saldenprobe, schreibt das Einlesen Datei und Zeitraum ans
  Konto, bei einem ZIP auch die Datei darin. Fehlen kann daraus nur etwas an Tagen, die kein anderer Auszug mit Salden deckt, denn dessen
  Salden gehen mit allen Umsätzen auf. Das entscheidet `openPeriod` **beim Lesen**: Gespeichert ist immer der ganze Zeitraum, sonst fehlte
  der Hinweis, wenn der gute Auszug zurückgenommen wird. Für denselben Zeitraum gilt der letzte Versuch. CSV und Tagesbericht belegen
  nichts, dafür gibt es „Erledigt“. Kein Hinweis entsteht, wo das Konto unbekannt oder die Datei gar nicht lesbar ist, und solange nur die
  Vorschau lief.
- **Zuordnen** (`bank/match.ts`, `bank/linkPlan.ts`): Vorschlag nur über die IBAN; `lookupTenancy` liefert Treffer oder
  Grund (#769): Steht die IBAN bei mehreren am Buchungstag laufenden Mietverhältnissen, entscheidet der Betrag (Soll
  des Buchungsmonats oder unverknüpfte erfasste Zahlung bis 15 Tage), nur bei genau einem. **Grün** nur, wenn innen grün
  (Monatsmiete ohne Monat oder erfasste Zahlung) und ohne `doubt`: Mieter-IBAN (sonst `payer`), und der Betrag kann zu
  keinem anderen Mietverhältnis mit dieser IBAN gehören, auch keinem nicht laufenden (`mayBelongToOther`, sonst `other`:
  Soll im Vor-, Buchungs-, Folgemonat, zwei- und dreifach und als Summe, Summe der Solls von mindestens zwei anderen,
  Kaution und Rate nur eines laufenden oder bis zum Folgemonat beginnenden, offene Nachzahlung, Rückstand; ein laufendes
  ohne Soll; die anderen stehen in `doubt.tenancyIds`, die Seite nennt das erste). `other` gilt auch, wenn nur eines läuft (Spec, „Mehrere laufende Mietverhältnisse“, Stufe 1);
  sonst gelb. **Teil der Monatsmiete** (#890, Regel 7, `sollParts`): Hängt ein Stellplatz als eigener Posten am Mietverhältnis
  (`monthlyParkingCents` aus der Zeile des Mietkontos, also brutto wie das Soll), ist innen auch grün, was genau die Stellplatzmiete oder genau
  das Soll ohne sie ist (Grund „Betrag wie Stellplatzmiete“ bzw. „… wie Monatsmiete ohne Stellplatz“), sonst keine Teilsumme; als Miete
  ohne Monat, Tilgung unverändert. Diese Teile zählen auch in `mayBelongToOther`; zwischen mehreren laufenden entscheiden sie nicht
  (`lookupTenancy` nur mit dem ganzen Soll). Invariante gegen die wahre Herkunft: invariant-kontoauszug-herkunft.test.ts. **Sammelüberweisung** (Stufe 2, `collectiveSuggestion`): Betrag gleich der
  Summe der Solls genau einer Auswahl von mindestens zwei, alle laufenden Solls bekannt, keines passt einzeln: Teile mit
  eigenem `tenancyId` je Teil, immer gelb, Satz mit Beschriftungen im Client (`suggestionText`). **Gemerkt** (Stufe 3,
  `rememberedSuggestion`, `bookedHistory` aus den Links in `readBankState`, nichts gespeichert): gingen alle früheren
  Eingänge gleicher IBAN und genau gleichen Betrags ganz als Miete an dasselbe laufende Mietverhältnis, dieses, immer
  gelb; Kaution, Nachzahlung, beiseitegelegt, Teilbuchung oder verschiedene Ziele verhindern es; sonst `noSuggestion` (`noIban`, `unknownIban`, `ambiguous` mit `tenancyIds`) an der Ansicht des Umsatzes,
  beim Lesen gebildet, nicht gespeichert; `tenancyFor` bleibt die reine IBAN-Auflösung; erfasste Zahlung oder
  Kautionsbuchung gleichen Betrags in 7 Tagen wird verknüpft (eine Verrechnung aus der Kaution nie), eine erfasste
  Zahlung gleichen Betrags bis 15 Tage entfernt macht gelb und geht vor; eine Rate der Kaution (ein Drittel, in den ersten 100 Tagen, solange Kaution laut Buchungen offen und nicht laut
  Stammdaten erhalten, Betrag ungleich dem Soll dieses und des Folgemonats, nicht bei Bürgschaft oder Verpfändung) wird gelb
  als Kaution vorgeschlagen, mit „Kaution“ im Zweck in derselben Zeit jeder Betrag bis zur offenen Kaution, in Höhe der Miete
  jederzeit (#1517, Regel 10); ohne das Wort machen zwei gleiche Eingänge nahe dem Beginn eine Miete in Höhe der offenen Kaution gelb. Ein
  **Ausgang mit „Kaution“ im Zweck** ist bei vereinbarter Geldkaution gelb „Kaution zurückgezahlt“, auch ohne Buchung,
  aber nicht, wenn laut Buchungen nichts mehr beim Vermieter liegt
  (sonst griffe der allgemeine Rest „Auszahlung an den Mieter, etwa ein Guthaben“). Eine **Überweisung der Kaution an den
  Erwerber** (#1169, `handOverSuggestion`) geht an eine unbekannte IBAN: gelb, wenn genau eine gebuchte Übergabe gleichen Betrags
  in 7 Tagen passt oder der Zweck „Kaution“ nennt und der Betrag genau dem Stand eines einzigen Mietverhältnisses gleicht, das
  übergeben werden darf und nicht vor dem Übergang endete. Auf einem Mischkonto wird ein solcher Ausgang gar nicht gespeichert; dort bucht man von Hand. Gebucht wird nur, was als Entscheidung kommt; Datum Buchungstag, Notiz der
  Zweck, **nie ein Monat von selbst**. **Monat laut Verwendungszweck** (#693, `bank/purposeMonth.ts`, rein; die
  Regel steht im Kopf der Datei, die Tabelle der Zwecke samt Fehlalarmen in bank-purpose-month.test.ts): `monthInPurpose`
  erkennt einen Monat nur bei **genau einer** Nennung, die trägt: Monatsname mit vierstelligem Jahr direkt dahinter, ein
  ausgeschriebener Name, der kein Vor- oder Nachname ist (nicht April, Mai, Juli, August), unmittelbar hinter dem Wort der
  Miete, oder MM/JJJJ bzw. JJJJ-MM unmittelbar hinter ihm. Abkürzungen und Namen wie „Jan“, „August“, „Mai“ ohne Jahr, ein
  Monat oder eine Zahlenform an anderer Stelle („Whg 5/2026“), ein Datum, „seit“/„ab“/„bis“ und ein zweiter Monat
  verhindern den Vorschlag, ebenso „Kaution“, „Rechnung“, „Nachzahlung“, „Guthaben“. Ohne Jahr gilt der nächstliegende
  Monat nur von zwei Monaten vor bis einen nach dem Buchungsmonat. **Im Zweifel kein Monat**: Ein verpasster kostet
  nichts, ein falscher stünde dauerhaft gelb da. Liegt der Monat im Mietverhältnis, ist der Betrag genau das Soll dieses
  Monats **und ändert der Monat die Tilgung**, trägt der Vorschlag „Miete“ ihn in `target.designatedMonth` und ist gelb,
  auch wenn er sonst grün wäre (nur am letzten Schritt von `suggestInner`, also nie bei erfasster Zahlung, Kaution,
  Rücklastschrift, Nachzahlung). **Ändert er nichts, bleibt die Zeile wie ohne Erkennung** (grün ohne Monat; wer jeden
  Monat „Miete 11/2026“ schreibt und nichts schuldet): `monthChangesNothing` am `MatchContext`, gerechnet in
  `bank/monthEffect.ts` mit der Tilgung selbst, keine zweite Regel. Der Eingang wird ohne und mit Monat zu den Zahlungen
  des Objekts gelegt (je mit einer Kennung vor und nach allen anderen, weil sie am selben Tag die Reihenfolge
  entscheidet); nur bei gleichem Beginn des Kontos (`ledgerStartOf`) und gleichen Teilen aus `allocateRentPayments`
  ändert er nichts. Offene Umsätze desselben Mietverhältnisses bis zum selben Tag gehen dabei als Mietzahlungen ohne
  Monat mit hinein (`readBankState`, denn sie können im selben Lauf gebucht werden; ein Auszug über ein Jahr bleibt so
  grün), aber nur, wenn ihr eigener Vorschlag genau das ist (`newPayment` Miete ohne Monat, ohne `parts`). Jeder andere
  offene Umsatz davor macht den Monat wirksam: verknüpfte erfasste Zahlung (stünde sonst doppelt in der Rechnung),
  Kaution, Nachzahlung, Aufteilung, eigener Monat, Ausgang (Rücklastschrift), ohne Vorschlag, oder derselbe Tag, der
  in der Folge erst danach kommt. **Grenze**: Gerechnet wird mit dem Vorschlag des Vorläufers. Bucht der Vermieter
  einen grünen Vorläufer anders (andere Art, mit Monat, geteilt) oder legt ihn beiseite und bucht im selben Lauf den
  späteren grün ohne Monat, kann dieser eine andere Forderung tilgen, als sein Zweck nennt. Bucht er den Vorläufer
  zuerst, rechnet die Seite danach neu, denn dann ist er eine gebuchte Zahlung (oder kein offener Umsatz mehr). Invariante in invariant-kontoauszug-monat.test.ts: Dann sind `rentLedger` und `taxReport` jedes
  Jahres mit und ohne Monat gleich (einzige Ausnahme der Vermerk `designatedOutside`). Der Planer liest den Zweck nie:
  `designatedMonth` steht nur an der Zahlung, wenn die Entscheidung ihn nennt (bestätigter Vorschlag oder von Hand im
  Monatsfeld der Zeile), nur bei Art Miete und nur für einen Monat des Mietverhältnisses, sonst ein Problem des Umsatzes
  schon in der Vorschau (Wortlaut wie `guardPayment`). Grund: § 366 Abs. 1 BGB (die bestimmte Schuld wird getilgt); ob
  ein Zweck eine Bestimmung ist, ist Auslegung und bleibt beim Vermieter. **Wirkung**: Ein Monat an der Zahlung ändert
  die Teile der Tilgung und damit alles, was sie liest, wie bei jeder Zahlung mit `designatedMonth`: im Mietkonto, welcher
  Monat offen ist, in der Steuer die Aufteilung des Zuflusses auf Miete und Umlagen (`income.received.rentCents`,
  `allocationsCents`) und am Jahreswechsel das Jahr (`turnOfYear`: 850 € vom 28.12. mit Monat Januar stehen als
  `forwardCents` und zählen im Folgejahr); Lexikon, Anleitung, docs/funktionsweise.md und der Hinweis am Feld sagen es.
  Das Soll kennt `bankLedgerOf` für jedes Jahr mit Umsätzen, das davor und das danach und das laufende; ein Monat mit
  Jahr weiter weg bekommt keinen Vorschlag. Der Stand der Kaution wird schon im Plan geprüft; fehlt jeder Eingang (auch im selben
  Lauf), nennt die Ablehnung den Weg über „Kaution führen“, und dass „erhalten“ in den Stammdaten keine Buchung ist.
  **Antwort beim Einlesen** (#763): Was der Vermieter zu einem Eingang unbekannter Herkunft beantwortet (Mieteingang oder
  Kaution, Mietverhältnis), steht am Umsatz (`answer_tenancy_id`, `answer_as`, ohne Fremdschlüssel) und wird unter
  „Offene Umsätze“ zum gelben Vorschlag (`answeredSuggestion` in bank/match.ts, vor Stufe 2 und 3; „Miete“ über
  `suggestInner`, nie grün). Eine CSV-Datei liest `bank/table.ts` (#1018).
  **Rückgabe** (#1512, `bank/returns.ts`, dort die Quelle der Kennungen: Anlage 3 des DFÜ-Abkommens): `reversal` am Umsatz ist
  nur, was die Bank sagt (camt `RvslInd`, `RtrInf`, Geschäftsvorfall; MT940 R-Kennzeichen, `NRTI`, Geschäftsvorfallcode;
  Buchungstext auch in CSV). Das Wort im Zweck liest erst `bank/match.ts` (Regel 9), so wirkt es auch bei Umsätzen aus
  älteren Einlesungen. Vorschlag ist die negative Mietzahlung über genau die frühere Miete, ein Mehrbetrag bis 20 €
  bleibt offen (`parts` mit einem Teil); sonst `noSuggestion` mit `returned`. Die Rückgabe trägt den Monat ihrer Miete
  (`designatedMonth`, #1532) nur, wo er sicher ist: Ihr Zweck nennt ihn (`returnReference`, weiter als beim Eingang: auch „Miete
  Mai“ ohne Jahr) oder den Tag der einen Lastschrift (kurz vor der Rückgabe meint ein Tag meist diese selbst), oder er nennt beides nicht und nur eine Miete kommt infrage; nie bei zwei
  Zahlungen für denselben Monat. Sonst sagt der Grund, dass der Zweck es offen lässt. Das Mietkonto rechnet mit Monat, als wäre
  die Zahlung nie gekommen (mietkonto.md); ohne Monat nimmt sie die zuletzt getilgten Monate zurück. Miete und Rückgabe stehen oft im selben Auszug, daher `proposedPayments` aus `readBankState`,
  dort am selben Tag die Rückgabe zuletzt. **Bekannte Grenze:** Ohne Monat bucht der Rechenkern am selben Tag die Rücknahme
  zuerst, sie trifft dann einen früheren Monat; der Vorschlag sagt es. **Bestand aus 0.29.0:** camt nannte dort die Seite ohne IBAN als
  Gegenseite. `formerParty` am gelesenen Umsatz hält sie fest, sonst stünde jede solche Rückgabe nach erneutem Einlesen doppelt
  da. Die Zeile der Datei trägt beide Lesarten (`former` in lines.ts), und die eine Paarung lässt beide gelten: gleiche Kennung,
  dann die heutige, dann die frühere, ein Sammler nur als Ganzes. **Kein eigener Durchgang vorab**: Zwei Paarungen nacheinander
  vergaben dieselbe Zeile zweimal oder ließen eine übrig. Die frühere Lesart zählt nur gegenüber Importen vor Fassung 3
  (`RETURN_PARTY_VERSION`); nennt die Bank beide Seiten, ist das Ergebnis ohne sie dasselbe wie vor #1512. MT940 und CSV kennen `formerParty` nicht, dort
  zählt eine Zeile ohne IBAN, die nicht als Rückgabe galt. Sprechen Kennung oder Zweck dagegen und belegt es kein Saldo, wird
  gefragt (`doubtOfEarly`). Wächter: invariant-kontoauszug-folgen.test.ts. **Bekannte Grenzen:** Auf dem Mischkonto steht eine
  solche Rückgabe nur in der Tagessumme; eine gleich hohe eines anderen Mieters am selben Tag gilt dann als sie und wird nicht
  gemeldet. Nennt die Bank niemanden, sehen gleiche Rückgaben zweier Mieter gleich aus.
  „Alle Ausgänge ohne Vorschlag beiseitelegen“ lässt Rückgaben stehen, sonst gälte die Miete weiter als bezahlt; ohne Mietverhältnis
  sagt es `returned` an `noSuggestion`. Nennt ein Ausgang die Kaution und kennzeichnet ihn die Bank nicht, bleibt er deren Rückzahlung.
  **Nachzahlung und Guthaben am Betrag** (#308, `bank/settlementMatch.ts`, rein; was offen ist, rechnet seit #763
  settlementClaims.ts, siehe Mietkonto): offen ist je Mietverhältnis und
  **aktuellem** Abschluss (Objekt und getrennte Heizkostenabrechnung, nie `closed_settlement_history`, nie die
  Live-Berechnung) der Saldo abzüglich der Zahlungen der Art „Abrechnung“, abgeleitet, nie gespeichert. Eine Zahlung trägt
  keinen Zeitraum: Sie tilgt Abrechnungen, deren Zeitraum vor ihrem Datum endete, zuerst was es bei ihrem Eingang schon gab
  (`repaymentOrder`, #1336), nur in ihrer
  Richtung; ein Rest ohne passende Abrechnung bleibt unbeachtet. Vorschlag gelb, nur bei genauem Betrag, nur wenn genau eine
  Abrechnung passt, nach dem Ende des Zeitraums und ab dem Versand, ohne Versanddatum ab dem Tag des Abschlusses (den Abzug
  gebuchter Zahlungen begrenzt das nicht). Archive gelesen wie `creditedByTenancy` (`scope`) und `depositStatements`
  (`settledSeparately`). Der erste passende Umsatz in Datumsfolge reserviert die Abrechnung (`suggestWithSettlement`,
  `readBankState`), wie eine vorgeschlagene erfasste Zahlung. Eingang gleich der Nachzahlung (Mietkonto ohne Rückstand)
  oder Monats-Soll + Nachzahlung (Miete des Buchungsmonats ganz offen, sonst kein Rückstand; `BankSuggestion.parts`),
  Ausgang gleich dem Guthaben (vor der Rückzahlung der Kaution, außer der Betrag gleicht ihr). Kein Vorschlag bei
  „Kaution“ im Zweck, bei Betrag gleich dem Soll und bei `creditedAsPaid`. Das Mietkonto liefert `bankLedgerOf` in
  index.ts (Rückstand aus der Ansicht des laufenden Jahres mit den Abrechnungen, Monat aus der des Buchungsjahrs). Ohne
  Zeile und ohne Übertrag ist ein Konto nur ausgeglichen, wenn das Mietverhältnis vor dem Jahr endete und sein Konto
  geführt war (`ledgerTenancy`); sonst unbekannt, kein Vorschlag. `applyBankLinks` geht über
  `insertEntityIn` bzw. `insertDepositEntriesIn`, ein Eintrag im Verlauf je Lauf. Das Monats-Soll liefert
  `bankLedgerOf` (index.ts) aus dem Mietkonto, für die Rückfrage beim Einlesen nur das Soll (`sollOnly`);
  `GET /api/bank/open-count` zählt ohne es (Cockpit).
- **Konto umbenennen und entfernen** (#764): `PUT /api/bank/accounts/:id` mit `label` (die Karte „Konten“ öffnet dazu ein Fenster),
  `DELETE /api/bank/accounts/:id` nur ohne Import (409 mit Satz; Tage, Umsätze und Zuordnungen hängen immer an einem Import,
  also verwaist nichts). Das Zurücknehmen des letzten Imports lässt das Konto stehen.
- **Wächter an Zielen** (`db/bankGuard.ts`): Eine verknüpfte **Zahlung** ändert weder Betrag noch Datum noch
  Mietverhältnis (#764, `linkedPaymentRefusal`: der Umsatz der Bank ist die Wahrheit; Notiz und Monat bleiben frei, Weg
  „Lösen …“ im Reiter „Kontoauszug“ des Mietkontos). Eine verknüpfte Kautionsbuchung lässt sich senken, aber nicht
  über den Umsatz heben, die Art wechseln (außer Eingang und Ertrag, Rückzahlung und Übergabe an den Erwerber) oder umhängen; „Ist das die Kaution?“ hängt die
  Zuordnung mit um. Lösen (`DELETE /api/bank/links/:id`) löscht das Ziel nur, wenn es aus dem Umsatz entstand.

## Einlesen aus einer Tabelle (#695)

Erste Stufe: **Zählerstände** aus einer CSV-Datei, zweite: **Mietverhältnisse** (unten). Ablauf wie beim Kontoauszug: `POST /api/import/readings/plan`
(Trockenlauf, `DRY_RUN_ROUTES`) und `POST /api/import/readings` (neu geplant in der Schreibschlange, Marke, 409 mit neuer
Vorschau), Datei im Feld `table` (eigener multer im Arbeitsspeicher, 2 MB), Antworten als JSON im Feld `decisions`,
`GET /api/import/readings/template` liefert die Vorlage. Das Objekt kommt aus `?property=`, nie aus einer Spalte.

- **Lesen** ([tableImport/csv.ts](../../server/src/tableImport/csv.ts), rein): Trennzeichen aus der Kopfzeile (Semikolon, Komma,
  Tabulator; eine Zeile `sep=;` davor nennt es und zählt nicht mit), Anführungszeichen, BOM, CRLF; die Kodierung errät `decodeText` aus bank/read.ts (UTF-8, sonst
  Windows-1252), dazu UTF-16 mit Marke. Nur CSV, keine weitere Abhängigkeit. `line` zählt wie das Tabellenprogramm. Ein Anführungszeichen, das bis zum Ende offen bleibt, lehnt die Datei mit seiner Zeile ab (sonst wäre der Rest still eine Zelle).
- **Planen** ([tableImport/readingImport.ts](../../server/src/tableImport/readingImport.ts), `planReadingImport`): je Zeile `new`,
  `question`, `choose`, `skipped`, `duplicate` oder `rejected` (Typen in shared/types.ts). **Zähler nie geraten**: genau
  ein Treffer über die Zählernummer (`numberKey`: ohne Groß und Klein und ohne Leerraum, „x1“ trifft „X 1“; führende
  Nullen, Bindestriche und jedes andere Zeichen zählen), ohne Nummer über Name und Wohnung (`loose`: dieselben Wörter;
  „Haus“ für den Zähler ohne Wohnung); sonst eine
  Wahl je Zähler der Tabelle (`choices`, Kandidaten sind die passenden, ohne Treffer alle des Objekts), auch bei einer
  Nummer, die der Bestand nicht kennt. **Trifft die Nummer, widersprechen aber Name oder Wohnung der Zeile** dem
  gefundenen Zähler (`sameWords`: kein Widerspruch, wenn eine Angabe nur einen Teil der anderen nennt), ist die Zeile
  eine Rückfrage mit beiden Angaben. **Spalten**: erkannt am Namen, eine Einheit in Klammern dahinter zählt nicht
  („Stand (m³)“); passen zwei Spalten auf dieselbe Angabe („Wert“ und „Stand“), wird die Datei mit beiden Namen
  abgelehnt; steht die Kopfzeile nicht in der ersten Zeile, sagt es die Meldung. **Eine Zeile mit mehr gefüllten Zellen
  als die Kopfzeile wird abgelehnt** (ein Komma im Stand einer mit Komma getrennten Datei ergäbe sonst still 1234 statt
  1234,5). Zahl über `parseNumberDe` (shared/numbers.ts, derselbe Leser wie die Formulare), **außer bei mehrdeutiger
  Schreibweise** (`ambiguousNumber`: genau ein Punkt oder Komma vor genau drei Ziffern, „123.456“, „1,234“; aufgebaut
  auf `ambiguousThousands` der Formulare): Die wird nie still gelesen. Beweisen die eindeutigen Werte der Spalte genau
  eine Schreibweise (`numberStyleEvidence`: „98.5“ den Dezimalpunkt, „98,5“ oder „1.234,5“ die deutsche), gilt sie;
  sonst ist die Zeile `ambiguous`, die Vorschau trägt `numberQuestion` (Beispiel, beide Lesarten, Zeilen), und erst die
  Antwort `decisions.numbers` liest sie. Das Formular der Handeingabe bleibt bei #105.
  Datum deutsch oder ISO (`parseDay`, kein zweistelliges Jahr, eine Uhrzeit außer Mitternacht wird abgelehnt). **Doppelte** (gleicher Zähler, Tag, Stand im Bestand oder
  weiter oben in der Datei) werden übersprungen; derselbe Tag mit anderem Stand wird abgelehnt (zwei Ablesungen am
  selben Tag verteilt die Berechnung nicht, #69). Am Tag eines erfassten Zählerwechsels gelten dessen beide Stände als erfasst, ein anderer wird mit dem Wechsel abgelehnt. Eine Antwort zur Wahl gilt nur mit einem Zähler aus `candidates`. **Rückfrage** aus `readingQuestionLines`
  (shared/readingQuestion.ts, dieselbe Funktion wie im Fenster der Ablesung, #663), gegen den Bestand und die übrigen
  Zeilen der Datei; eingelesen nur mit Bestätigung (`confirmed`). **Abgelehnt** mit „Zeile N: Grund“: unlesbar, Datum in
  einem abgeschlossenen Zeitraum des Objekts (`closedAt`), und was der Wächter beim Speichern ablehnte
  (`readingRefusal` in db/repository.ts, etwa der Versorgungszähler in einer abgeschlossenen Heizperiode). Ein
  Zählerwechsel, eine Schätzung und ein Hinweis kommen nie aus der Tabelle. `ready` erst, wenn jede Wahl (Zähler, Schreibweise) beantwortet ist
  und etwas zu schreiben bleibt.
- **Schreiben** (`insertReadings` in db/repository.ts): alle Zeilen in einer Transaktion über `insertEntityIn`, ein
  Eintrag im Verlauf mit der Zahl („24 Zählerstände aus einer Tabelle eingelesen“, `retitleCurrentGroup`); „Rückgängig“
  nimmt genau sie zurück. Tests: reading-import.test.ts (jede Regel), api-tabelle-einlesen.test.ts (Routen, Objekt,
  Abschluss, Zufallstest Einlesen und Rückgängig zeilengleich).
- **Stände zu einem Stichtag** (#1004, `POST /api/readings/on-date`, Rumpf `{ date, readings: [{ meterId, value, note? }] }`):
  alle Zähler eines Objekts mit einem Datum, über denselben Weg (`insertReadings`, ein Eintrag im Verlauf „N
  Zählerstände zum TT.MM.JJJJ erfasst“). Ganz oder gar nicht: Jede Zeile geht durch `readingRefusal` und muss einen Stand
  ab 0 tragen; jede Ablehnung nennt den Zähler, alle zusammen in einer 400 mit „Gespeichert wurde nichts.“. Alle Zähler
  gehören zu einem Objekt, auch ohne `?property=` (400); ein Tag, den es nicht gibt, ist ein Satz vorab. Die Antwort
  nennt `groupId` für „Rückgängig …“ genau dieses Laufs. Fragen wie Rückgang oder doppelter Tag stellt nur die
  Oberfläche (client/src/readingsOnDate.ts). Tests: api-staende-stichtag.test.ts, Schritt in revertFlows.ts.
- **Ableseliste per KI** (#896, [extractReadingList.ts](../../server/src/extractReadingList.ts)): `POST /api/import/readings/read` (multer im
  Arbeitsspeicher: `pages` bis 30 Bilder, je bis 20 MB und zusammen bis 60 MB, geprüft an der angekündigten Länge vor dem
  Lesen und an der Summe danach; ohne angekündigte Länge (stückweise gesendet) 411, nach dem Verwerfen des Rumpfs;
  `layout` als JSON, je Seite der Text oder `null` für das nächste Bild; ein Foto ohne `layout`; `shortened` als JSON,
  die Seiten, deren Text der Browser auf 20000 Zeichen gekürzt hat), Antwort über `aiResponse` als Strom,
  `ReadingListResult { csv, rows, pages, dropped, shortened }`, `pages` ist die Zahl der Seiten der Liste (`listPagesOf`
  gibt `total`, auch mit leeren Seiten am Ende), `shortened` die gekürzt gelesenen Seiten (im Browser oder hier); die
  Oberfläche nennt sie, denn am Ende können Zeilen fehlen (`listResultText`). **Die KI liest
  nur**: je Seite eine Anfrage (Schritt `readingList`, 1200 s, die ganze Liste höchstens eine Stunde oder das eingestellte
  Zeitlimit, `totalMs`), je Zeile Zählernummer, Bezeichnung, Wohnung, Datum, Stand
  und die Zeile als Text, alles wie gedruckt (der Stand als Text, damit der Plan die Schreibweise entscheidet, auch
  `ambiguousNumber`). **Streng geprüft** (`readingListFromAnswer`, Durchsicht #896): Der Stand muss genau einer Zahl der
  gelesenen Zeile gleichen, wie gedruckt (`numbersOf`: Ziffern, Punkte, Kommas, nicht an Buchstabe oder Bindestrich
  beginnend), die nicht zu Nummer oder Datum gehört; eine Zahl aus der Antwort (`98.25`) zählt nur, wenn sie so dasteht,
  sonst mit eigenem Grund. **Gruppen eines Tausenders zählen nie einzeln**: mit Apostroph („12'345“) ist es eine Zahl
  (12345); mit Leerzeichen („12 345“, „Whg 1 234,5“) ist nicht zu entscheiden, ob ein Tausender oder zwei Angaben, und
  jeder Stand aus diesen Ziffern fällt weg (lieber von Hand als falsch). Die Nummer muss als ganze Nummer dastehen
  (`spansOf`: Grenzen an Buchstaben, Ziffern und daran hängenden Bindestrichen, „KW-10“ nicht in „KW-100“). Bei einer
  Seite mit Text gilt beides auch gegen den Text der Seite, das Datum muss dort als derselbe Tag stehen (`daysIn`:
  31.12.2025, 31.12.25, 2025-12-31, „31. Dezember 2025“; ein bestätigtes Datum in einer Schreibweise, die der Plan nicht
  kennt, geht als 31.12.2025 weiter), und hat die Seite Zeilen, stehen Nummer und Stand in derselben (`sameLine`; nennt
  keine Zeile mit der Nummer eine weitere Zahl, liefert pdf.js jede Zelle als Zeile, und die Seite gilt als Ganzes).
  Wohnung, jedes Datum der Zeile, Uhrzeit („10:30“), Monat („12/2025“) und eine laufende Nummer am Zeilenanfang vor der
  Zählernummer („1 KW-100 …“, bis 999) zählen nie als Stand (`takenIn`; „Whg 3 123,5“). **Stand und Datum gehören
  zusammen** (`bindStand`, Integrationsdurchsicht S1: ein Vorjahresstand zum Ablesedatum ergab still Verbrauch 0): Jede
  Zahl der Zeile, die Stand sein kann, gehört zum nächstgelegenen Datum; nennt die Zeile mehrere Tage und steht der Stand
  nicht beim gelesenen, fällt die Zeile weg. Nennt sie Daten, aber keins ist das gelesene (Zeile des Vorjahres mit dem
  Datum der Ablesung, Durchsicht M1), ist es eine Rückfrage, kein Wegfall: Das einzige Datum kann auch ein Eich- oder
  Einbaudatum sein. Bleiben beim Datum (oder ohne eigenes Datum in der Zeile) mehrere solche
  Zahlen, ist es eine **Rückfrage**, kein Wegfall: Spalte `Hinweis der Prüfung` (`READING_CHECK_COLUMN`, nur wenn eine
  Zeile sie trägt), die der Plan zu den Rückfragen einer sonst neuen Zeile legt (Spalte `check`), eingelesen nur mit
  „Trotzdem einlesen“. Entschieden so, weil Listen mit Vorjahres- und Ablesespalte unter einem Datum im Kopf üblich sind
  und ein Wegfall sie ganz von Hand verlangte. Bei einer Seite mit Text gilt das auch für ihre Zeilen mit Nummer und
  Stand (die KI kann die Zeile gekürzt wiedergeben, „KW-100 31.12.2025 1.189,3“ aus „KW-100 31.12.2024 1.189,3“): fällt
  der Stand in jeder weg, fällt er weg; ordnet eine ihn einem anderen Datum zu oder bleibt ein Zweifel, Rückfrage.
  **Grenze**: Steht in der Zeile nur der Vorjahresstand ohne Datum und das Ablesedatum nur im Kopf, erkennt die Prüfung
  das nicht; Kontrolle ist dann die Vorschau mit dem Text der Datei.
  Sonst, und ohne Text der Zeile, fällt die Zeile mit Grund in `dropped` (Seite, Text, Satz). Ein Datum, das nur über der Liste steht, gilt für jede Zeile; die Vorschau markiert
  es (`dateNotInLine` in client/src/readingImportView.ts). Zeichen, mit denen ein Tabellenprogramm eine Formel beginnt
  (= + - @, auch nach Tabulator oder Wagenrücklauf), fallen am Anfang der Texte weg, nicht am Stand. Scheitert eine
  Seite, scheitert das Lesen. Der Server gibt die Zeilen als CSV-Datei im Format der Vorlage zurück, mit der Spalte „Text
  aus der Datei“ für Seiten mit Text und „Von der KI gelesene Zeile“ für Bilder; der Plan liest beide als `sourceText`,
  die zweite mit `sourceRead`. Danach
  derselbe Weg wie eine Tabelle: Die Oberfläche schickt die CSV an `…/plan` und `/api/import/readings`, mit allen Regeln
  oben, Verlauf und „Rückgängig“ unverändert. **Gespeichert wird nichts**, auch die Liste nicht (kein Beleg); die
  Bestätigung externer Dienste gilt wie bei Belegen. Ein Zähler, den der Bestand nicht kennt (Liste des Messdienstes mit
  anderen Häusern), ist eine Wahl, die `ready` sperrt, bis „Nicht einlesen“ gewählt ist. Tests: reading-list.test.ts,
  api-tabelle-einlesen.test.ts („Ableseliste per KI“).
- **Mietverhältnisse** (zweite Stufe, [tableImport/tenancyImport.ts](../../server/src/tableImport/tenancyImport.ts), `planTenancyImport`):
  derselbe Ablauf unter `/api/import/tenancies` (`…/plan`, `…/template`). Gemeinsame Bausteine (Spaltennamen, `loose`,
  `parseDay`) in [tableImport/tableText.ts](../../server/src/tableImport/tableText.ts). **Zeilen mit derselben Wohnung, demselben Mieter
  (beide `loose`) und demselben Einzug sind ein Mietverhältnis**; jede nennt, was ab „Gilt ab“ gilt (leer: ab Einzug,
  ein Monat wie `01.2025` ab dem Ersten), eine leere Zelle ändert nichts; eine Zeile ohne Einzug gehört zum einzigen
  Mietverhältnis dieses Mieters in dieser Wohnung der Datei, sonst abgelehnt. Befund je Mietverhältnis (`entries`, Schlüssel
  der Antworten ist die erste Zeile): `new`, `question`, `choose`, `skipped`, `duplicate`, `rejected`. **Nie raten**: die
  Wohnung nur bei genau einem gleichen Namen im Objekt, sonst eine Wahl je Wohnung der Tabelle (`choices`, ohne Treffer alle
  Wohnungen; eine Antwort mit einer Wohnung eines anderen Objekts gilt nicht). Widersprüche zwischen Zeilen (anderer Auszug,
  anderer Betrag oder andere Personen ab demselben Monat bzw. Tag) und ein Betrag mit mehr als zwei Nachkommastellen
  („1,200“; `parseEuroCell` über `parseNumberDe`) werden abgelehnt. **Prüfungen wie im Formular**: Personen zum Einzug
  Pflicht (ganze Zahl ab 0), außer bei einer Einheit ohne Wohnzweck am Einzug (`isNonResidential`, #880): Dort gilt ohne
  Angabe 0 ab Einzug; entschieden in Schritt 4, wenn die Einheit feststeht (auch eine gewählte). Auszug vor Einzug,
  Kalendertag, Stufe vor dem Einzug oder nach dem Auszug, Kaltmiete und Vorauszahlung nur ab einem Monatsersten (der
  Einzug selbst darf mitten im Monat liegen, die erste Stufe gilt dann ab seinem Monat), dazu `tenancyRefusal` (db/repository.ts: Verschmelzung und `guardTenancy` ohne Schreiben, etwa die
  Wohnung mit Zimmern). **Eine abgelehnte Zeile nimmt ihr Mietverhältnis mit**, auch eine mit zu vielen Zellen; eine ohne Wohnung, ohne Mieter, mit unlesbarem oder ohne eindeutigen Einzug jedes, zu dem sie nach ihren übrigen Angaben gehören könnte (`mayBelong`), mit Satz, der sie nennt.
  **Überschneidung** mit einem Mietverhältnis derselben Wohnung, im Bestand oder in der Datei (`overlapsOf`, wie das
  Formular): Rückfrage, angelegt nur mit `confirmed`. **Angelegt wird nur Neues**: gibt es Wohnung, Mieter und Einzug
  schon, ist es bei gleichem Auszug, gleichen Personen und Staffeln `duplicate`, sonst abgelehnt mit dem Unterschied; ein
  erfasstes Mietverhältnis ändert das Einlesen nie. **Abgeschlossen**: berührt die Spanne Einzug bis Auszug einen
  abgeschlossenen Zeitraum der Betriebskostenabrechnung des Objekts oder eine abgeschlossene getrennte Heizkostenabrechnung (Weg d) einer Anlage, die die Wohnung versorgt, abgelehnt; ebenso ein Stand eines Heizkostenverteilers, Wärme- oder Warmwasserzählers der versorgten Wohnung oder jedes Zählers der Anlage (Versorgung, Wärme fürs Warmwasser, Wärme gesamt) in einer solchen Heizperiode ([tableImport/heatingClosed.ts](../../server/src/tableImport/heatingClosed.ts); strenger als das Formular, das dort nur den Versorgungszähler sperrt, wie beim Abschluss der Betriebskosten). Der Rumpf ist der des Formulars (`persons`
  = letzte Stufe); Kaution, Kontakt, IBAN, Art der Miete, Pauschalen und Heizstaffeln kommen nie aus der Tabelle.
  Rechnet die Anlage der Wohnung die Heizkosten mit eigener Heizvorauszahlung ab (`separateHeatingPlant` in
  shared/heatingPeriod.ts, dieselbe Regel wie das Formular), trägt ein Mietverhältnis mit Vorauszahlung den Hinweis
  `note` (sperrt nichts; bei Weg d nur, wenn das Mietverhältnis die offene Spanne berührt): Die Vorauszahlung wird als NK-Vorauszahlung angelegt, die Heizvorauszahlung ist von Hand in
  der Staffel nachzutragen (Integrationsdurchsicht 0.21 K4).
  Schreiben über `insertTenancies` (eine Transaktion, Verlauf „N Mietverhältnisse aus einer Tabelle eingelesen“). Tests:
  tenancy-import.test.ts, api-tabelle-mietverhaeltnisse.test.ts. **Offen** (#695): Formate der Tabellenprogramme außer CSV (keine zusätzliche Abhängigkeit).

**Dienstleister** (#1277, [tableImport/contractorImport.ts](../../server/src/tableImport/contractorImport.ts), Routen
`/api/import/contractors` mit `/plan` und `/template`), derselbe Ablauf mit Marke und 409, aber für den ganzen Bestand ohne
`?property=`. Anders als oben:

- **Spalten ordnet der Vermieter zu** (`decisions.columns`, je Spalte ein Ziel), denn eine gewachsene Adressliste heißt, wie sie
  heißt. Der Vorschlag kommt aus den Spaltennamen, ohne Kopfzeile (`decisions.header`) aus dem Inhalt.
  **Sicheres erkennt Mietfuchs, bei Unsicherem fragt es, still verloren geht nichts**: Als Kopfzeile gilt nur eine Zeile mit
  drei erkannten Spalten, oder mit zweien und ohne Nummern; sonst bleibt sie als Zeile in der Vorschau, und eine Frage steht darüber. Jede
  Spalte mit Inhalt und ohne Ziel wird genannt. Neue Sonderregeln erst, wenn Fragen nicht genügt.
  Die Kopfzeile darf unter einem Titel stehen; Spalten mit Inhalt wählen zuerst, denn ein Adressbuch hat jede Angabe mehrfach.
  Typische Kopfzeilen prüft die Tabelle `HEADERS` in contractor-import.test.ts: Fehlt eine Schreibweise, dort zuerst ergänzen.
- **Namen sind eindeutig**, weil über sie verknüpft wird. Ein Zweiter gleichen Namens mit anderer Anschrift ist wählbar und heißt
  dann „Hans Müller (München)“ (`createAs`). Eine ausgelassene Zeile hält die nächste gleichen Namens nicht auf, legt sie aber
  auch nicht von selbst an. Steht „Hans Müller (München)“ mit gleicher Anschrift schon da, ist die Zeile dieser Eintrag: Dieselbe
  Liste ein zweites Mal ergibt nichts Neues.
- **Weicht eine vorhandene Angabe ab** (`differs`), ergänzt nur `fill:<id>` für genau diese Zeile, nicht die Sammelwahl `fill`:
  Es kann jemand anderes gleichen Namens sein.
- **Nie überschreiben, nie still zusammenführen**: Geschrieben wird über `writeContractorBatch`; Ergänzen und mögliche
  Doppeleinträge brauchen je Zeile eine Antwort (`decisions.answers`), ohne sie bleibt die Zeile aus.
- **Verlorene Nullen werden genannt, nicht geraten** (Telefon ohne 0 oder +, vierstellige PLZ); eine Nummer in der Schreibweise
  „4,9E+11“ wird nicht übernommen. Text aus der Datei bleibt Text, auch „=…“; entschärft wird bei der Ausfuhr (`textField`).

**Kosten** (#1024, [tableImport/costImport.ts](../../server/src/tableImport/costImport.ts), Routen `/api/import/costs`), derselbe
Ablauf je Objekt; Spalten wie bei den Dienstleistern (gemeinsam: `columns.ts`, `ImportColumns.tsx`), Beträge, Tage und Zeiträume in
`cellValues.ts`:

- **Rückfragen gelten für die Angabe, nicht für die Zeile** (`decisions.values`): Kostenart, Zeitraum, fremdes Objekt, Tag oder
  Monat zuerst, Beträge mit Minus ohne Gutschriftwort (schon ab
  einer Zeile, sonst würden Ausgaben einer gemischten Liste still zu Gutschriften). `matchCategory` liefert nur den genannten Vorschlag. Eine neue Antwort nimmt die
  Bestätigungen einzelner Zeilen zurück (`withValue`), denn die Zeile ist danach eine andere.
- **Eine Spalte „Objekt“ wählt nie das Objekt**, sie hält nur Zeilen anderer Objekte heraus. Ebenso ein Objektname als
  Überschrift über seinen Zeilen (`propertySections`); steht einmal einer da, fragt jede unbekannte Überschrift nach.
- **Dieselben Wächter wie das Formular**: `previewCostItem` läuft durch `guardCostItem` und sammelt dessen Rückfragen; „Trotzdem
  einlesen“ setzt die `confirm…`-Felder. Geteilt wird über die Bausteine von `saveCostItemSplit`.
- **Abgelehnte Zeilen sperren das Einlesen nicht**, sie stehen in Vorschau und Meldung. Das ist gefahrlos, weil dieselbe Tabelle
  ein zweites Mal nichts doppelt anlegt (`identical`, je Position einmal gezählt). Nennt die Tabelle Lohnanteil, Umsatzsteuer,
  Zahlungstag, Leistungszeitraum oder Notiz anders, ist die Zeile nicht „schon erfasst“, sondern eine Rückfrage (`differences`).
- **Nicht dabei**: Schlüssel, die weitere Angaben brauchen (eigene Heizkostenabrechnung, laut Gemeinschaftsabrechnung), werden mit
  dem Satz des Formulars abgelehnt.

**Zahlungen** (#1024, [tableImport/paymentImport.ts](../../server/src/tableImport/paymentImport.ts), Routen `/api/import/payments`),
mit denselben Bausteinen (`importPlan.ts`, `shared/tableImport.ts`, `TableImportDrawer.tsx`):

- **Der Mieter wird nie geraten**: Sicher ist nur ein voller Name mit genau einem passenden Mietverhältnis, dem die Wohnung nicht
  widerspricht und der in keinem anderen Objekt steht. „Nach dem Datum“ ist eine Wahl des Vermieters, denn rund um einen Wechsel
  zahlt auch der Vorgänger noch.
- **Kaution geht in `deposit_entries`**, mit Minus als `refunded`. Geprüft wird der Stand über alle Zeilen, geschrieben werden die
  Eingänge vor den Rückzahlungen (`insertTablePayments`, eine Transaktion in `keepingArrears`).
- **`designatedMonth`** kommt aus der Spalte „Für Monat“; aus dem Verwendungszweck (`monthInPurpose`) nur nach der Rückfrage.
- **Dubletten** mit dem Abstand des Kontoauszugs (`NEARBY_PAYMENT_DAYS`), gegen Zahlungen und Kautionsbuchungen, ohne Buchungen ohne
  Geldfluss (Verrechnung, Aufrechnung).
- **Geteilt Gebuchtes**: Verglichen werden auch Summen je Mieter und Tag über alle Arten, in beide Richtungen (`subsets`), denn ein
  Umsatz über 850 € steht oft als 700 € Miete und 150 € Kaution im Bestand. Was einzeln übereinstimmt, zählt dabei nicht mit.
- **Der Beginn des Mietkontos** gilt dem ganzen Objekt; verschiebt ihn die Tabelle nach vorn, steht das über der Vorschau (`remark`).
- **Nicht dabei**: Zahlungen auf Forderungen, denn die Tabelle nennt nicht, auf welche.

**Wohnungen** (#1019, [tableImport/unitImport.ts](../../server/src/tableImport/unitImport.ts), Routen `/api/import/units`), mit
denselben Bausteinen:

- **Eine gespeicherte Fläche wird nie geändert und gilt nie als leer**, auch 0 m² nicht. Leeres (Art, Etage, Zimmerzahl,
  Miteigentumsanteile, Notiz) ergänzt die Antwort `fill` einer Zeile `existing`; ohne Antwort bleibt alles.
- **Zimmer und Umbauten** bekommen keine Art: Sie folgt der Wohnung oder der Staffel. Verglichen werden Art und Nutzung von heute.
- **Zusätzliche Fläche** belastet die Verteilung ebenso: ein eindeutiges Summenwort allein ist eine Überschrift; nach
  allem, was so groß ist wie die Zeilen darüber zusammen (auch ohne Stellplätze, auf 1 % oder 1 m²), gleichen Namen und ab
  1.000 m² wird gefragt; ein Stellplatz mit Fläche einmal für alle (`parkingArea`), auch wenn nur der Name ihn nennt.
- **Eigentumswohnung**: Eine Tabelle der Gemeinschaft enthält fremde Wohnungen, die den Anteil des eigenen Mieters drückten.
  Ab der zweiten Einheit, vorhandene mitgezählt, ist jede neue Zeile eine Frage, bei mehreren Wohnungen auch die erste.
- **Der Bestand kommt aus `readUnits`**, nicht aus `readStock`: Dort fehlen Etage und Notiz.
