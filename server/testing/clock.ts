// Stellt die Uhr eines Node-Prozesses und aller, die er startet: `NODE_OPTIONS=--import=<diese Datei>` und `NKA_TEST_CLOCK`.
// Danach läuft sie weiter. Zwei Schreibweisen:
// - ein Zeitpunkt (ISO): Jeder Prozess beginnt dort, für einen einzelnen Server um Mitternacht (today.test.ts).
// - `+<Millisekunden>`: um so viel vorgestellt, in allen Prozessen gleich; für ganze Testläufe an einem anderen Tag (#1257,
//   .github/workflows/andere-tage.yml).
// Zertifikate beginnen am wirklichen Tag: Ob eines schon gilt, prüft OpenSSL an der Uhr des Rechners, nicht an `Date`.
const start = process.env.NKA_TEST_CLOCK
if (start !== undefined) {
  const Real = Date
  const offset = /^\+\d+$/.test(start) ? Number(start) : Real.parse(start) - Real.now()
  const now = (): number => Real.now() + (new Error().stack?.includes('/node_modules/selfsigned/') ? 0 : offset)
  globalThis.Date = new Proxy(Real, {
    construct: (target, args: unknown[], newTarget) => Reflect.construct(target, args.length === 0 ? [now()] : args, newTarget) as Date,
    get: (target, key, receiver) => (key === 'now' ? () => Real.now() + offset : Reflect.get(target, key, receiver) as unknown),
  })
}
