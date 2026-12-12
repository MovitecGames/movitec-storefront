// Solo lectura: productos publicados que devuelve la Store API.
// Ejecutar: node --env-file=.env.local scripts/audit-shipping.cjs "C:\\ruta\\auditoria.csv"
const fs=require("node:fs")
const path=require("node:path")
const os=require("node:os")
const aliases={weight_g:["weight_g","weight-g","weight_grams","weight-grams","weight"],length_cm:["length_cm","length-cm","lenght_cm","lenght-cm","length"],width_cm:["width_cm","width-cm","widht_cm","widht-cm","width"],height_cm:["height_cm","height-cm","height"]}
function number(v){if(typeof v!=="number"&&typeof v!=="string")return null;if(typeof v==="string"&&!/^\d+(?:[.,]\d+)?$/.test(v.trim()))return null;const n=Number(typeof v==="string"?v.trim().replace(",","."):v);return Number.isFinite(n)&&n>0?n:null}
const csv=v=>'"'+String(v??"").replace(/"/g,'""')+'"'
async function main(){
  const base=process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL?.replace(/\/+$/,"")
  const key=process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
  if(!base||!key)throw new Error("Faltan las variables de Medusa en el entorno local.")
  const out=process.argv[2]||path.join(os.tmpdir(),"movitec-auditoria-envios.csv")
  const rows=[];const seen=new Set();let offset=0,limit=50
  while(true){
    const u=new URL(base+"/store/products");u.searchParams.set("limit",String(limit));u.searchParams.set("offset",String(offset));u.searchParams.set("fields","*variants,+variants.metadata,+metadata")
    const r=await fetch(u,{headers:{"x-publishable-api-key":key},cache:"no-store"})
    if(!r.ok)throw new Error(`Medusa respondio HTTP ${r.status}. No se modificaron datos.`)
    const data=await r.json(),products=data.products
    if(!Array.isArray(products))throw new Error("Respuesta de catalogo inesperada.")
    for(const p of products){if(seen.has(p.id))throw new Error("La paginacion devolvio productos repetidos; auditoria detenida.");seen.add(p.id);for(const v of p.variants||[]){const values={},notes=[],missing=[],conflicts=[];for(const [field,keys] of Object.entries(aliases)){let matches=[];for(const [source,metadata] of [["variante",v.metadata],["producto",p.metadata]])for(const k of keys){const n=number(metadata?.[k]);if(n!==null)matches.push({source,k,n})}const m=matches[0];values[field]=m?.n??"";if(!m)missing.push(field);else if(m.source!=="variante"||m.k!==field)notes.push(`${field}: ${m.source}/${m.k}`);if(new Set(matches.map(x=>x.n)).size>1)conflicts.push(field)}const status=missing.length?"FALTAN_DATOS":conflicts.length?"CONFLICTO":notes.length?"NORMALIZAR":"OK";rows.push([p.title,v.title,v.sku,v.id,status,values.weight_g,values.length_cm,values.width_cm,values.height_cm,missing.join(" | "),notes.join(" | "),conflicts.join(" | ")])}}
    offset+=products.length;if(products.length<limit||(Number.isFinite(data.count)&&offset>=data.count))break
  }
  const header=["Producto","Variante","SKU","ID variante","Estado","Peso g","Largo cm","Ancho cm","Alto cm","Faltantes","Alias o respaldo","Conflictos"]
  // Evita interpretar texto de catalogo como formulas al abrir CSV en Excel.
  const safe=v=>typeof v==="string"&&/^[=+\-@\t\r]/.test(v)?"'"+v:v
  fs.writeFileSync(out,"\ufeff"+[header,...rows].map(row=>row.map(v=>csv(safe(v))).join(";")).join("\r\n")+"\r\n","utf8")
  console.log("Productos:",seen.size,"Variantes:",rows.length);console.log("Resultado:",out);console.log("No se modifico el catalogo de Medusa.")
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
