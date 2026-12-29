// Zufallszahlen mit festem Startwert für die Tests beider Seiten (#1543), damit ein Fehlschlag wiederkommt.
//
// mulberry32: rechnet durchgehend in 32 Bit (`Math.imul`). Der früher kopierte Generator (`seed * 1103…`) rechnete
// über 2^53 hinaus und wiederholte sich dadurch nach 10.466 Zahlen; die unteren Bits standen fast still, `seed % 2` war
// in mehr als 99 von 100 Fällen 0. Der Wächter in server/test/random.test.ts hält ihn draußen.

/** Zahlen von 0 (einschließlich) bis 1 (ausschließlich). */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Ganze Zahlen von 0 bis n - 1. */
export function makeDice(seed: number): (n: number) => number {
  const rnd = makeRng(seed)
  return (n) => Math.floor(rnd() * n)
}
