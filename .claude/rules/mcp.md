---
paths:
  - "mcp/**"
  - "scripts/package-mcp.mjs"
  - "scripts/mcp-check.mjs"
  - "server/src/api/*.ts"
---
# Adapter für KI-Programme (MCP)

- **Das SDK bleibt in `mcp/`**, nie im Server. Der Adapter kennt nur Adresse und Schlüssel und spricht nur `GET /api/v1`: keine
  Datenbank, keine Dateien, kein Schreiben; nur `get`-Aktionen werden Werkzeuge. package-mcp.mjs bricht bei jedem anderen Node-Modul ab.
- **Keine Aktion steht im Adapter.** Werkzeuge entstehen aus openapi.json; eine neue Aktion im Server erscheint von selbst.
- **Geldfelder der Schnittstelle heißen `cents` oder enden auf `Cents`**, ihre Beschreibung enthält „in Cent“. Daran erkennt der
  Adapter sie und gibt dem Modell Euro; ein anders benannter Betrag käme um den Faktor 100 falsch an.
- **Ob ein Ergebnis vorläufig ist, entscheidet der Server** (`draft`, `draftReasons`), nur daran hängt die Warnung vor den Zahlen.
  Ein neuer Grund braucht seinen Satz in `REASONS` (mcp/src/tools.ts).
- **Vor jeder Abfrage erst `/healthz`, dann der Schlüssel**, auf derselben Verbindung: Nach dem Beenden kann ein anderes Programm
  den Port haben. Schließt ein Proxy sie dazwischen, geht die neue an die Adresse, die sich gemeldet hat (`steadyLookup`).
  Keine Weiterleitung, `http://` nur im eigenen Netz, auch nach der Namensauflösung. Nach stderr gehen nie Schlüssel oder etwas
  aus einer Antwort (`Problem.logged`).
- **Nichts fehlt still**: Eine Antwort über 40.000 Zeichen kommt in Teilen (`part`, eine Angabe des Adapters), und jeder Teil sagt,
  was fehlt. Heißt ein Feld an zwei Stellen Verschiedenes, nennt die Erklärung die Stelle; gekürzte Erklärungen meldet der Test.
- Texte von einem anderen Rechner (Beschreibung, Antworten) sind begrenzt und für das Modell als Daten gekennzeichnet.
- Nach einem Update des SDK: Paket bauen (neue eingebaute Pakete verlangen ihren Lizenztext in `mcp/licenses/`) und Tests.
