// Modulo compartido: sin secretos ni dependencias de Node.
import { shippingInsuranceLabel, type ShippingInsuranceMode } from "./b2b-shipping-policy"
export type ShippingSelection = {
  version: 1; carrier: string; service: string; label: string;
  carrier_id: string | number | null; service_id: string | number | null;
  quote_id: string | number | null; quoted_at: string; currency: "COP";
  total_price: number; base_price: number | null; tax: number | null;
  insurance: number | null; additional_services: number | null; additional_charges: number | null;
  cost_summary: unknown; delivery_estimate: string; delivery_date: string;
  packages: any[]; packing_summary: any; declared_value_basis: "PVP" | "B2B";
  // Opcionales para conservar la firma de cotizaciones V1 ya iniciadas.
  insurance_mode?: ShippingInsuranceMode; insured_value?: number | null;
  policy_version?: string; risk_terms?: string;
}
export function moneyField(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null
  if (typeof value === "string" && !/^\d+(?:\.\d+)?$/.test(value.trim())) return null
  const n=Number(value);return Number.isFinite(n)&&n>=0?n:null
}
// ENVIA devuelve el monto reconocido en costSummary.costAdditionalServices.
// No multiplicar value por amount: en envios multipieza value ya es el total.
export function quotedInsuranceValue(costSummary: unknown): number | null {
  if (!Array.isArray(costSummary)) return null
  let total = 0
  let found = false
  for (const row of costSummary) {
    if (!Array.isArray(row?.costAdditionalServices)) continue
    for (const service of row.costAdditionalServices) {
      if (String(service?.additionalService || "").trim().toLowerCase() !== "insurance") continue
      const value = moneyField(service.value)
      if (value === null) return null
      total += value
      found = true
    }
  }
  return found && Number.isFinite(total) ? total : null
}
export function hasDeclaredInsurance(service: any, expectedValue: unknown): boolean {
  const declared = moneyField(expectedValue)
  const insured = quotedInsuranceValue(service?.costSummary)
  return declared !== null && declared > 0 && insured !== null &&
    Math.abs(insured - declared) < 0.01 && moneyField(service?.insurance) !== null
}
export function fullRatePrice(service: any): number | null {
  if(String(service?.currency||"").trim().toUpperCase()!=="COP")return null
  const n=moneyField(service?.totalPrice ?? service?.total_price)
  return n!==null&&n>0 ? n : null
}
export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")
}
function money(value:unknown){const n=moneyField(value);return n===null?"No informado":new Intl.NumberFormat("es-CO",{style:"currency",currency:"COP",maximumFractionDigits:0}).format(n)}
function str(value:unknown){return escapeHtml(value)||"No informado"}
export function buildShippingDetailsHtml(selection: ShippingSelection | null, internal = false) {
  if(!selection) return ""
  const rows=selection.packages.map((p,index)=>`<tr><td>${index+1} (${str(p.box_code)})</td><td>${str(p.outer_dimensions_cm?.length)} × ${str(p.outer_dimensions_cm?.width)} × ${str(p.outer_dimensions_cm?.height)} cm</td><td>${str(Number(p.weight_g)/1000)} kg</td><td>${money(p.declared_value)}</td>${internal?`<td>${(Array.isArray(p.items)?p.items:[]).map((i:any)=>`${str(i.name||i.sku)} × ${str(i.qty)}`).join("<br>")}</td>`:""}</tr>`).join("")
  return `<div style="margin:24px 0;padding:16px;border:1px solid #e5e7eb;border-radius:12px;background:#f8fafc;line-height:1.6">
  <h3 style="margin-top:0">Información del envío nacional</h3>
  <p><strong>Transportadora:</strong> ${str(selection.carrier)}<br><strong>Servicio:</strong> ${str(selection.label||selection.service)}<br><strong>Entrega estimada:</strong> ${str(selection.delivery_estimate||selection.delivery_date)}<br><strong>Fecha de cotización:</strong> ${str(selection.quoted_at)}<br><strong>Valor cobrado:</strong> ${money(selection.total_price)}<br><strong>Aseguramiento:</strong> ${selection.insurance_mode ? shippingInsuranceLabel(selection.insurance_mode) : "No registrado; verificar"}<br><strong>Valor comercial declarado:</strong> ${money(selection.packing_summary?.total_declared_value)}<br><strong>Cargo de aseguramiento informado por ENVÍA:</strong> ${money(selection.insurance)}</p>
  ${internal?`<p><strong>Código del servicio:</strong> ${str(selection.service_id ?? selection.service)}<br><strong>Referencia de cotización:</strong> ${str(selection.quote_id)}<br><strong>Flete base:</strong> ${money(selection.base_price)}<br><strong>Seguro informado por ENVÍA:</strong> ${money(selection.insurance)}<br><strong>Modalidad de aseguramiento:</strong> ${selection.insurance_mode === "insurance" ? "Seguro de la transportadora (insurance)" : selection.insurance_mode === "sin_adicional" ? "Sin aseguramiento adicional solicitado; pueden existir cargos o coberturas básicas" : "No registrada; verificar"}<br><strong>Valor reconocido para aseguramiento en la cotización:</strong> ${selection.insurance_mode === "sin_adicional" ? "No se solicitó cobertura adicional" : money(selection.insured_value)}<br><strong>Impuestos:</strong> ${money(selection.tax)}<br><strong>Servicios adicionales:</strong> ${money(selection.additional_services)}<br><strong>Otros cargos:</strong> ${money(selection.additional_charges)}<br><strong>Base del valor declarado:</strong> ${selection.declared_value_basis === "B2B" ? "Valor comercial B2B" : "PVP (cotización anterior)"}<br><strong>Valor declarado:</strong> ${money(selection.packing_summary?.total_declared_value)}</p><p>El total es el informado por ENVÍA; los conceptos del desglose no se suman nuevamente.</p>`:""}
  ${selection.policy_version && selection.risk_terms ? `<p><strong>Condiciones de envío aceptadas (${str(selection.policy_version)}):</strong> ${str(selection.risk_terms)}</p>` : ""}
  <p><strong>Paquetes estimados:</strong> ${selection.packages.length}</p>
  <table cellpadding="7" border="1" style="border-collapse:collapse;width:100%;border-color:#e5e7eb;font-size:13px"><thead><tr><th>Caja</th><th>Dimensiones exteriores</th><th>Peso de mercancía</th><th>Valor declarado</th>${internal?"<th>Contenido</th>":""}</tr></thead><tbody>${rows}</tbody></table>
  ${internal?"<p>Verificar el embalaje, el peso bruto, el valor declarado, el aseguramiento y la tarifa antes de generar la guía. Despachar por la transportadora, servicio y modalidad de aseguramiento seleccionados; si deben cambiar, coordinar y registrar el cambio. Mantener el valor comercial declarado aun sin aseguramiento adicional. Si el servicio no permite registrar correctamente el valor de la mercancía o cumplir la cobertura elegida, detener la generación de la guía y coordinar una alternativa con el comprador.</p>":"<p>Las dimensiones y paquetes son estimaciones de preparación. El despacho se coordina tras verificar el pago.</p>"}</div>`
}
export function buildLegacyShippingHtml(mode:string, carrier:unknown, service:unknown, price:unknown){
  if(mode!=="nacional")return ""
  return `<div style="margin:24px 0;padding:16px;border:1px solid #e5e7eb;border-radius:12px"><h3>Información del envío nacional</h3><p><strong>Transportadora:</strong> ${str(carrier)}<br><strong>Servicio:</strong> ${str(service)}<br><strong>Valor cobrado:</strong> ${money(price)}</p><p>Cotización anterior: detalle de paquetes no registrado. Verificar antes de despachar.</p></div>`
}
