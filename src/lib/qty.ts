/** Quantità leggibili: 0.5 → "½", 1.25 → "1¼", 3 → "3". */
const FR: [number, string][] = [[0.25, '¼'], [0.5, '½'], [0.75, '¾'], [1 / 3, '⅓'], [2 / 3, '⅔']]
export function fmtQty(n: number): string {
  const whole = Math.floor(n + 1e-6)
  const rest = n - whole
  if (rest < 0.01) return String(whole)
  const f = FR.find(([v]) => Math.abs(v - rest) < 0.02)
  if (f) return (whole ? String(whole) : '') + f[1]
  return n.toLocaleString('it-IT', { maximumFractionDigits: 2 })
}
