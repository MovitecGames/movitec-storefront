// Politica B2B compartida por el checkout y el servidor. No contiene secretos.
export type ShippingInsuranceMode = "insurance" | "sin_adicional"
export const SHIPPING_POLICY_VERSION = "b2b-nacional-2026-12-v1"
export function commercialTermsForTotal(totalPvp: number) {
  if (totalPvp >= 4000000) return { rate: 0.38, label: "Condición comercial 38%" }
  if (totalPvp >= 2000000) return { rate: 0.35, label: "Condición comercial 35%" }
  if (totalPvp >= 800000) return { rate: 0.32, label: "Condición comercial 32%" }
  return { rate: 0, label: "Sin condición comercial por volumen" }
}
export function commercialMerchandiseTotal(totalPvp: number) {
  return totalPvp - totalPvp * commercialTermsForTotal(totalPvp).rate
}
export function commercialDeclaredValue(totalPvp: number) {
  return Math.round(commercialMerchandiseTotal(totalPvp))
}
export function isShippingInsuranceMode(value: unknown): value is ShippingInsuranceMode {
  return value === "insurance" || value === "sin_adicional"
}
export function shippingInsuranceLabel(mode: ShippingInsuranceMode) {
  return mode === "insurance" ? "Con aseguramiento" : "Sin aseguramiento adicional"
}
export function shippingRiskTerms(mode: ShippingInsuranceMode) {
  const common = "El comprador elige la transportadora y encomienda a Comercializadora AETOS S.A.S. (Movitec Games) la gestión del despacho por cuenta del comprador. La entrega comercial se pacta al entregar efectivamente la mercancía a la transportadora elegida, debidamente embalada y documentada. Los riesgos propios del transporte no imputables a Movitec Games se someten al régimen legal aplicable y a las condiciones del servicio contratado. El comprador asume las pérdidas no cubiertas o no indemnizadas por dichos riesgos, en cuanto la ley lo permita; Movitec Games no garantiza su reposición ni indemnización con recursos propios. Movitec Games no actúa como transportador ni asegurador y facilitará los documentos y la gestión de reclamaciones que le correspondan. Se mantienen las responsabilidades legales de Movitec Games por sus propios actos, omisiones e incumplimientos y los derechos irrenunciables del comprador."
  const specific = mode === "insurance"
    ? "El comprador solicita el aseguramiento por el valor comercial de la mercancía. La cobertura, límites, deducibles, exclusiones y reclamaciones se rigen por las condiciones aplicables de la transportadora."
    : "El comprador decide no solicitar aseguramiento adicional y conoce que pueden existir coberturas básicas o indemnizaciones legales y que la recuperación puede ser limitada. Esta decisión no equivale a renunciar a los derechos frente a la transportadora."
  return common + " " + specific
}
// Reparte pesos enteros sin perder ni duplicar valor. Desempate por indice de caja.
export function allocateCommercialDeclaredValues(pvpValues: number[], cartPvp?: number): number[] {
  if (!pvpValues.length || pvpValues.some(n => !Number.isFinite(n) || n <= 0)) throw new Error("Valores comerciales de paquetes inválidos.")
  const totalPvp = pvpValues.reduce((sum, n) => sum + n, 0)
  const total = commercialDeclaredValue(cartPvp ?? totalPvp)
  if (!Number.isSafeInteger(total) || total <= 0) throw new Error("Valor comercial declarado inválido.")
  const shares = pvpValues.map((n, i) => { const exact = n / totalPvp * total; const base = Math.floor(exact); return {i, base, fraction: exact-base} })
  const rest = total - shares.reduce((sum, s) => sum + s.base, 0)
  if (rest < 0 || rest > shares.length) throw new Error("No fue posible distribuir el valor declarado.")
  const ranked = [...shares].sort((a,b) => b.fraction-a.fraction || a.i-b.i)
  for (let i=0; i<rest; i++) ranked[i].base++
  const allocated = shares.map(s=>s.base)
  if (allocated.some(n=>n<=0) || allocated.reduce((a,b)=>a+b,0)!==total) throw new Error("Valor declarado de una caja inválido.")
  return allocated
}
