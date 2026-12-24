// Stellt die Uhr eines gestarteten Servers, für Tests um Mitternacht: `NODE_OPTIONS=--import=<diese Datei>` und
// `NKA_TEST_CLOCK` mit dem Zeitpunkt des Starts (ISO). Danach läuft sie weiter.
const start = process.env.NKA_TEST_CLOCK
if (start !== undefined) {
  const Real = Date
  const offset = Real.parse(start) - Real.now()
  globalThis.Date = new Proxy(Real, {
    construct: (target, args: unknown[], newTarget) => Reflect.construct(target, args.length === 0 ? [Real.now() + offset] : args, newTarget) as Date,
    get: (target, key, receiver) => (key === 'now' ? () => Real.now() + offset : Reflect.get(target, key, receiver) as unknown),
  })
}
