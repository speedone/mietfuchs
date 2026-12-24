---
paths:
  - "mcp/**"
  - "scripts/package-mcp.mjs"
  - "scripts/mcp-check.mjs"
  - "server/src/api/*.ts"
---
# Adapter für KI-Programme (MCP)

- **Das SDK bleibt in `mcp/`**, nie im Server. Der Adapter kennt nur Adresse und Schlüssel und spricht nur `GET /api/v1`: keine
  Datenbank, keine Dateien, kein Schreiben. package-mcp.mjs bricht bei jedem anderen Node-Modul ab.
- **Keine Aktion steht im Adapter.** Werkzeuge entstehen aus openapi.json; eine neue Aktion im Server erscheint von selbst.
- **Geldfelder der Schnittstelle heißen `cents` oder enden auf `Cents`**, ihre Beschreibung endet auf „in Cent“. Daran erkennt der
  Adapter sie und gibt dem Modell Euro; ein anders benannter Betrag käme um den Faktor 100 falsch an.
- **Ein vorläufiges Ergebnis trägt `draft: true`**, nur daran hängt die Warnung vor den Zahlen.
- **Erst `/healthz`, dann der Schlüssel**; keine Weiterleitung, `http://` nur im eigenen Netz. Nach stderr gehen nie Schlüssel oder
  etwas aus einer Antwort (`Problem.logged`).
- Texte von einem anderen Rechner (Beschreibung, Antworten) sind begrenzt und für das Modell als Daten gekennzeichnet.
- Nach einem Update des SDK: Paket bauen (neue eingebaute Pakete verlangen ihren Lizenztext in `mcp/licenses/`) und Tests.
