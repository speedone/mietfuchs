// Dieselbe Adresse eines KI-Dienstes, gleich wie sie geschrieben ist (#1527): Groß- und Kleinschreibung des Rechners,
// Standardport, Leerzeichen und Schrägstrich am Ende zählen nicht; Protokoll, Rechner, Port und Pfad schon. Der Server bindet
// daran den Schlüssel, die Oberfläche sagt damit vor dem Speichern, dass er neu einzugeben ist. Unlesbar: ''.
export function addressId(url: string): string {
  try {
    const u = new URL(url.trim())
    u.hash = ''
    u.pathname = u.pathname.replace(/\/+$/, '')
    return u.href.replace(/\/$/, '')
  } catch {
    return ''
  }
}
