import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { buildShippingItems } from "./shipping-utils"
import { commercialDeclaredValue, commercialMerchandiseTotal, isShippingInsuranceMode, SHIPPING_POLICY_VERSION, shippingRiskTerms, type ShippingInsuranceMode } from "./b2b-shipping-policy"
import { fullRatePrice, moneyField, hasDeclaredInsurance, quotedInsuranceValue, type ShippingSelection } from "./b2b-shipping-details"

export const SHIPPING_CART_FIELDS = "*items,+items.metadata,+items.variant,+items.variant.metadata,+metadata,+shipping_address,+billing_address"
export const SHIPPING_QUOTE_TTL_MS = 2*60*60*1000
const clean=(v:unknown)=>String(v??"").replace(/\s+/g," ").trim()
const addr=(a:any)=>[a?.address_1,a?.city,a?.province,a?.postal_code,a?.country_code].map(v=>clean(v).toUpperCase())
// Canonical JSON (JSONB may reorder object keys).
function canonical(v:any): string {
  if(v===undefined)return "null"
  if(v===null || typeof v!=="object") return JSON.stringify(v)
  if(Array.isArray(v))return `[${v.map(canonical).join(",")}]`
  return `{${Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>`${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`
}
function hash(v:any){return createHash("sha256").update(canonical(v)).digest("hex")}
export function cartShippingFingerprint(cart:any){
  return hash({id:cart?.id,currency:clean(cart?.currency_code).toUpperCase(),address:addr(cart?.shipping_address),items:buildShippingItems(cart?.items||[]).sort((a,b)=>a.sku.localeCompare(b.sku))})
}
export function destinationMatchesCart(destination:any, cart:any){
  return canonical(addr({address_1:destination?.street,city:destination?.city,province:destination?.state,postal_code:destination?.postalCode,country_code:destination?.country}))===canonical(addr(cart?.shipping_address))
}
function secret(){
  const key=process.env.SHIPPING_QUOTE_SECRET?.trim()||process.env.ENVIA_API_TOKEN?.trim()
  if(!key)throw new Error("Falta la configuracion de firma de cotizaciones.")
  return key
}
function sign(payload:any){return createHmac("sha256",secret()).update("movitec:shipping:v1:"+canonical(payload)).digest("hex")}
export type SignedShippingQuote = { fingerprint:string; selection:ShippingSelection; signature:string }
function scalar(v:any):string|number|null{return typeof v==="string"||typeof v==="number"?v:null}
function formatEstimate(v:any){if(typeof v==="string"||typeof v==="number")return String(v);return v&&typeof v==="object"?[v.date,v.time,v.dateDifference].map(clean).filter(Boolean).join(" · "):""}
function cartPvp(cart:any) {
  return buildShippingItems(cart?.items||[]).reduce((sum,item)=>sum+item.quantity*item.unit_price,0)
}
export function signShippingRate(cart:any, service:any, carrier:string, packages:any[], summary:any, quotedAt:string, insuranceMode:ShippingInsuranceMode):SignedShippingQuote|null {
  const price=fullRatePrice(service)
  if(!price||!clean(carrier)||!clean(service?.service))return null
  if(!isShippingInsuranceMode(insuranceMode))return null
  const declared = commercialDeclaredValue(cartPvp(cart))
  if(declared<=0 || summary?.total_declared_value!==declared || packages.reduce((s,p)=>s+Number(p.declared_value),0)!==declared)return null
  if(insuranceMode === "insurance" && !hasDeclaredInsurance(service, declared))return null
  const insuredValue = insuranceMode === "insurance" ? quotedInsuranceValue(service.costSummary) : null
  const selection:ShippingSelection={version:1,carrier:clean(carrier),service:clean(service.service),label:clean(`${carrier} ${service.serviceDescription||service.service}`),carrier_id:scalar(service.carrierId),service_id:scalar(service.serviceId),quote_id:scalar(service.quoteId),quoted_at:quotedAt,currency:"COP",total_price:price,base_price:moneyField(service.basePrice??service.base_price),tax:moneyField(service.taxes??service.totalTax??service.total_tax),insurance:moneyField(service.insurance),additional_services:moneyField(service.additionalServices),additional_charges:moneyField(service.additionalCharges),cost_summary:service.costSummary??null,delivery_estimate:formatEstimate(service.deliveryEstimate),delivery_date:formatEstimate(service.deliveryDate),packages,packing_summary:summary,declared_value_basis:"B2B",insurance_mode:insuranceMode,insured_value:insuredValue,policy_version:SHIPPING_POLICY_VERSION,risk_terms:shippingRiskTerms(insuranceMode)}
  const payload={fingerprint:cartShippingFingerprint(cart),selection}
  return {...payload,signature:sign(payload)}
}
export class ShippingQuoteError extends Error {}
export function verifyShippingQuote(cart:any, metadata:any, shippingCost:number, checkExpiry=true):ShippingSelection|null {
  if(metadata?.delivery_mode!=="nacional")return null
  const q=metadata.selected_shipping_quote as SignedShippingQuote|undefined
  if(!q||typeof q.signature!=="string"||!q.selection||q.selection.version!==1)throw new ShippingQuoteError("Vuelve al checkout y cotiza nuevamente el envio nacional.")
  const expected=sign({fingerprint:q.fingerprint,selection:q.selection})
  if(!/^[a-f0-9]{64}$/.test(q.signature)||!timingSafeEqual(Buffer.from(expected,"hex"),Buffer.from(q.signature,"hex")))throw new ShippingQuoteError("La cotizacion de envio no es valida. Vuelve a cotizar.")
  if(q.fingerprint!==cartShippingFingerprint(cart))throw new ShippingQuoteError("El carrito o destino cambio. Vuelve a cotizar el envio.")
  // Pagos nuevos: exigir modalidad, valor comercial y aceptación de esta cotización.
  // Pagos Wompi previamente iniciados: conservar su snapshot y firma original.
  if(checkExpiry || q.selection.policy_version === SHIPPING_POLICY_VERSION) {
    const sel=q.selection
    const pvp=cartPvp(cart), commercial=commercialMerchandiseTotal(pvp), declared=commercialDeclaredValue(pvp)
    if(sel.policy_version!==SHIPPING_POLICY_VERSION || sel.declared_value_basis!=="B2B" ||
      !isShippingInsuranceMode(sel.insurance_mode) || sel.risk_terms!==shippingRiskTerms(sel.insurance_mode) ||
      declared<=0 || sel.packing_summary?.total_declared_value!==declared ||
      !Array.isArray(sel.packages) || sel.packages.reduce((s,p)=>s+Number(p.declared_value),0)!==declared ||
      moneyField(metadata.checkout_total_with_commercial_terms)===null || Math.abs(Number(metadata.checkout_total_with_commercial_terms)-commercial)>0.01) {
      throw new ShippingQuoteError("La cotización no corresponde a las condiciones comerciales vigentes. Vuelve a cotizar.")
    }
    if(sel.insurance_mode === "insurance" && (!hasDeclaredInsurance({insurance:sel.insurance,costSummary:sel.cost_summary},declared) || sel.insured_value!==declared)) {
      throw new ShippingQuoteError("La cotización no confirma el aseguramiento solicitado. Vuelve a cotizar.")
    }
    if(sel.insurance_mode === "sin_adicional" && sel.insured_value!==null) throw new ShippingQuoteError("Modalidad de aseguramiento inválida.")
    if(checkExpiry && (metadata.checkout_review_confirmed!==true || metadata.selected_shipping_terms_acceptance?.quote_signature!==q.signature || metadata.selected_shipping_terms_acceptance?.policy_version!==SHIPPING_POLICY_VERSION)) {
      throw new ShippingQuoteError("Debes aceptar las condiciones de envío de la cotización seleccionada.")
    }
  }
  const at=Date.parse(q.selection.quoted_at), age=Date.now()-at
  if(checkExpiry&&(!Number.isFinite(age)||age< -60000||age>SHIPPING_QUOTE_TTL_MS))throw new ShippingQuoteError("La cotizacion de envio vencio. Vuelve a cotizar.")
  if(!Number.isFinite(shippingCost)||shippingCost!==q.selection.total_price||Number(metadata.selected_shipping_price)!==shippingCost||clean(metadata.selected_shipping_carrier)!==q.selection.carrier||clean(metadata.selected_shipping_service)!==q.selection.service)throw new ShippingQuoteError("La tarifa o transportadora seleccionada no coincide con la cotizacion. Vuelve a cotizar.")
  return q.selection
}
export function sameShippingSelection(a:unknown,b:unknown){return canonical(a)===canonical(b)}

// Reintentos de una misma referencia: comparar las condiciones que afectan
// el despacho, no la hora ni el ID de una nueva cotizacion equivalente.
export function sameShippingTerms(a: any, b: any) {
  const terms=(q:any)=>q ? {fingerprint:q.fingerprint, carrier:q.selection?.carrier,service:q.selection?.service,service_id:q.selection?.service_id,price:q.selection?.total_price,packages:q.selection?.packages,insurance_mode:q.selection?.insurance_mode,insured_value:q.selection?.insured_value,declared_value_basis:q.selection?.declared_value_basis,policy_version:q.selection?.policy_version} : null
  return canonical(terms(a))===canonical(terms(b))
}

export function verifyShippingIncluded(selection:ShippingSelection|null,total:number,merchandise:number,retention:number,ica:number,fee:number) {
  if(!selection)return
  const expected=merchandise+selection.total_price-retention-ica+fee
  if(![total,expected,merchandise,retention,ica,fee].every(Number.isFinite)||Math.abs(total-expected)>0.01) throw new ShippingQuoteError("El total no coincide con la tarifa de envio seleccionada. Regresa al checkout.")
}
