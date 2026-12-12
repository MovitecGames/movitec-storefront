// Pruebas locales sin red, sin pagos y sin usar credenciales reales.
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const ts = require("typescript")
const root = path.resolve(__dirname, "..")
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "movitec-shipping-test-"))
let count = 0
const test = (name, fn) => { fn(); count++; console.log("OK:", name) }
try {
  for (const name of ["lib/envia/boxes.ts", "lib/envia/packing.ts", "lib/shipping-utils.ts", "lib/b2b-shipping-policy.ts", "lib/b2b-shipping-details.ts", "lib/b2b-shipping-server.ts"]) {
    const r = ts.transpileModule(fs.readFileSync(path.join(root,name),"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,strict:true},reportDiagnostics:true})
    assert.equal((r.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error).length,0)
    const output=path.join(temp,name.replace(/\.ts$/, ".js"));fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,r.outputText)
  }
  const {packOrder,packingResultToEnviaPackages} = require(path.join(temp,"lib/envia/packing.js"))
  const {SHIPPING_BOXES}=require(path.join(temp,"lib/envia/boxes.js"))
  const {buildShippingItems,readPhysicalFields}=require(path.join(temp,"lib/shipping-utils.js"))
  const {fullRatePrice,buildShippingDetailsHtml,quotedInsuranceValue,hasDeclaredInsurance}=require(path.join(temp,"lib/b2b-shipping-details.js"))
  const {commercialTermsForTotal,commercialDeclaredValue,allocateCommercialDeclaredValues,SHIPPING_POLICY_VERSION,shippingRiskTerms}=require(path.join(temp,"lib/b2b-shipping-policy.js"))
  const {signShippingRate,verifyShippingQuote,verifyShippingIncluded,sameShippingTerms,destinationMatchesCart}=require(path.join(temp,"lib/b2b-shipping-server.js"))
  const productRows=[
    ["Keep the Heroes Out!",7,1650,28,7,28,345000],
    ["Incómodos Invitados",2,1450,6,33,22,290000],
    ["Wavelength Español",2,1100,30,30,10,290000],
    ["Smart 10 Familiar",3,540,14,5,25,170000],
  ]
  const cart={id:"cart_test",currency_code:"cop",shipping_address:{address_1:"Direccion de prueba",city:"Cali",province:"Valle del Cauca",postal_code:"760001",country_code:"co"},items:productRows.map(([title,quantity,weight_g,length_cm,width_cm,height_cm,unit_price],i)=>({id:"line_"+i,title,quantity,unit_price,variant:{metadata:{weight_g,length_cm,width_cm,height_cm}}}))}
  const items=buildShippingItems(cart.items)
  let packing
  test("Metadatos con errores de escritura y coma decimal",()=>{assert.deepEqual(readPhysicalFields({variant:{metadata:{"weight-g":"1100",lenght_cm:"30,5","widht-cm":"30",height_cm:"10"}}}),{weight_g:1100,length_cm:30.5,width_cm:30,height_cm:10})})
  test("Campos de variante incompletos: respaldo por atributo de linea",()=>{assert.equal(readPhysicalFields({variant:{metadata:{weight_g:0}},metadata:{weight_g:1450}}).weight_g,1450)})
  test("Caso Cali: 14 juegos, 18270 g, 70378 cm3 y 4085000 COP",()=>{packing=packOrder(items);assert.equal(packing.packing_summary.total_weight_g,18270);assert.equal(packing.packing_summary.total_volume_cm3,70378);assert.equal(packing.packing_summary.total_declared_value,4085000);assert.equal(packing.packages.flatMap(p=>p.items).reduce((s,i)=>s+i.qty,0),14);assert.ok(packing.packages.length>=2);console.log("  Paquetes estimados:",packing.packages.map(p=>`${p.box_code} ${p.weight_g/1000} kg`).join(" | "))})
  test("Posiciones dentro de caja y sin superposicion",()=>{for(const p of packing.packages){const box=SHIPPING_BOXES.find(b=>b.code===p.box_code);const placed=p.placements;for(let i=0;i<placed.length;i++){let a=placed[i];assert.ok(a.x>=0&&a.y>=0&&a.z>=0);assert.ok(a.x+a.dimensions.length<=box.inner_length_cm+1e-6&&a.y+a.dimensions.width<=box.inner_width_cm+1e-6&&a.z+a.dimensions.height<=box.inner_height_cm+1e-6);for(let j=i+1;j<placed.length;j++){let b=placed[j];assert.ok(a.x+a.dimensions.length<=b.x+1e-6||b.x+b.dimensions.length<=a.x+1e-6||a.y+a.dimensions.width<=b.y+1e-6||b.y+b.dimensions.width<=a.y+1e-6||a.z+a.dimensions.height<=b.z+1e-6||b.z+b.dimensions.height<=a.z+1e-6)}}}})
  test("Rebalanceo Cali: dos XL habituales, menor volumen y cantidades completas",()=>{
    assert.equal(packing.packages.length,2)
    assert.ok(packing.packages.every(p=>p.box_code==="XL"))
    const units=new Map()
    for(const p of packing.packages) for(const i of p.items) units.set(i.sku,(units.get(i.sku)||0)+i.qty)
    assert.deepEqual([...units.entries()].sort(),items.map(i=>[i.sku,i.quantity]).sort())
    const volume=packing.packages.reduce((sum,p)=>sum+p.outer_dimensions_cm.length*p.outer_dimensions_cm.width*p.outer_dimensions_cm.height,0)
    assert.equal(volume,96162)
    for(const p of packing.packages){
      assert.equal(p.weight_g,p.items.reduce((sum,i)=>sum+items.find(x=>x.sku===i.sku).weight_g*i.qty,0))
      assert.equal(p.declared_value,p.items.reduce((sum,i)=>sum+items.find(x=>x.sku===i.sku).unit_price*i.qty,0))
      console.log("  Caja",p.box_code,p.weight_g/1000,"kg",p.declared_value,"COP",p.items.map(i=>i.qty+" x "+i.name).join(" | "))
    }
  })
  test("Rebalanceo: cada juego apoya toda su base en fondo u otras piezas",()=>{
    for(const box of packing.packages)for(const p of box.placements){
      if(p.z<=1e-7)continue
      let support=0
      for(const q of box.placements){
        if(Math.abs(q.z+q.dimensions.height-p.z)>1e-7)continue
        support+=Math.max(0,Math.min(p.x+p.dimensions.length,q.x+q.dimensions.length)-Math.max(p.x,q.x))*Math.max(0,Math.min(p.y+p.dimensions.width,q.y+q.dimensions.width)-Math.max(p.y,q.y))
      }
      assert.ok(support>=p.dimensions.length*p.dimensions.width-1e-7)
    }
  })
  test("Cada paquete lleva peso, medidas y valor; no se duplica el valor declarado",()=>{const p=packingResultToEnviaPackages(packing);assert.equal(p.reduce((s,b)=>s+b.declaredValue,0),4085000);assert.ok(p.every(x=>x.amount===1&&x.weight>0&&x.weightUnit==="KG"&&x.lengthUnit==="CM"))})
  test("Rechaza peso ausente, dimensiones nulas y cantidad fraccionaria",()=>{for(const change of [{weight_g:0},{width_cm:0},{quantity:1.5}])assert.throws(()=>packOrder([{...items[0],...change}]))})
  test("Rechaza juego que no cabe en ninguna caja",()=>{assert.throws(()=>packOrder([{...items[0],length_cm:100,quantity:1}]))})
  test("Respeta productos que viajan solos",()=>{const p=packOrder([{...items[0],quantity:2,ships_alone:true}]);assert.equal(p.packages.length,2);assert.ok(p.packages.every(b=>b.items[0].qty===1))})
  test("Tarifas: solo total positivo en COP",()=>{assert.equal(fullRatePrice({currency:"COP",totalPrice:"78125"}),78125);for(const s of [{currency:"USD",totalPrice:100},{currency:"COP",totalPrice:null,basePrice:100},{currency:"COP",totalPrice:""},{currency:"COP",totalPrice:0},{totalPrice:100}])assert.equal(fullRatePrice(s),null)})
  // El secreto de prueba se fija solo en este proceso.
  process.env.SHIPPING_QUOTE_SECRET="test-only-not-production"
  const net=allocateCommercialDeclaredValues(packing.packages.map(p=>p.declared_value))
  const commercialPacking={packages:packing.packages.map((p,i)=>({...p,declared_value:net[i]})),packing_summary:{...packing.packing_summary,total_declared_value:net.reduce((s,n)=>s+n,0)}}
  test("Valor B2B: tramos comerciales, redondeo y reparto exacto en dos cajas",()=>{
    for(const [pvp,discount] of [[799999,0],[800000,.32],[1999999,.32],[2000000,.35],[3999999,.35],[4000000,.38],[4085000,.38]]){
      assert.equal(commercialTermsForTotal(pvp).rate,discount)
      assert.equal(commercialDeclaredValue(pvp),Math.round(pvp-pvp*discount))
    }
    assert.equal(commercialPacking.packing_summary.total_declared_value,2532700)
    assert.deepEqual([...net].sort((a,b)=>a-b),[1249300,1283400])
    assert.equal(allocateCommercialDeclaredValues([400001,400002]).reduce((a,b)=>a+b,0),commercialDeclaredValue(800003))
  })
  const rate={currency:"COP",service:"ecommerce",serviceDescription:"Ecommerce",totalPrice:78125,basePrice:53380,insurance:24745,serviceId:11,deliveryEstimate:"2 dias",costSummary:[{costAdditionalServices:[{additionalService:"insurance",value:2532700,amount:1,cost:24745}]}]}
  const q=signShippingRate(cart,rate,"coordinadora",commercialPacking.packages,commercialPacking.packing_summary,new Date().toISOString(),"insurance")
  const meta={delivery_mode:"nacional",selected_shipping_carrier:"coordinadora",selected_shipping_service:"ecommerce",selected_shipping_price:78125,selected_shipping_quote:q,checkout_total_with_commercial_terms:2532700,checkout_review_confirmed:true,selected_shipping_terms_acceptance:{quote_signature:q.signature,policy_version:SHIPPING_POLICY_VERSION}}
  test("Firma valida y registro exacto del servicio",()=>{assert.equal(verifyShippingQuote(cart,meta,78125).carrier,"coordinadora");assert.equal(verifyShippingQuote(cart,meta,78125).total_price,78125);assert.equal(verifyShippingQuote(cart,{delivery_mode:"pickup"},0),null)})
  test("El destino coincide con la direccion guardada",()=>{assert.equal(destinationMatchesCart({street:"Direccion de prueba",city:"Cali",state:"Valle del Cauca",postalCode:"760001",country:"CO"},cart),true)})
  test("Rechaza tarifa o firma modificadas",()=>{assert.throws(()=>verifyShippingQuote(cart,meta,1));assert.throws(()=>verifyShippingQuote(cart,{...meta,selected_shipping_quote:{...q,selection:{...q.selection,total_price:1}}},78125))})
  test("Rechaza otro carrito, cambio de cantidad o cambio de direccion",()=>{for(const c of [{...cart,id:"other"},{...cart,items:cart.items.map((i,j)=>j===0?{...i,quantity:i.quantity+1}:i)},{...cart,shipping_address:{...cart.shipping_address,postal_code:"110111"}}])assert.throws(()=>verifyShippingQuote(c,meta,78125))})
  test("Expiracion previa al pago; no vence despues de un pago iniciado",()=>{const old=signShippingRate(cart,rate,"coordinadora",commercialPacking.packages,commercialPacking.packing_summary,new Date(Date.now()-3*3600000).toISOString(),"insurance");assert.throws(()=>verifyShippingQuote(cart,{...meta,selected_shipping_quote:old},78125));assert.equal(verifyShippingQuote(cart,{...meta,selected_shipping_quote:old},78125,false).total_price,78125);assert.ok(sameShippingTerms(q,old))})
  test("El total debe incluir el envio seleccionado",()=>{verifyShippingIncluded(q.selection,2532700+78125,2532700,0,0,0);assert.throws(()=>verifyShippingIncluded(q.selection,2532700,2532700,0,0,0))})
  test("Correo interno contiene servicio, cajas y nombres; escapa HTML",()=>{const html=buildShippingDetailsHtml({...q.selection,carrier:"<script>"},true);assert.ok(html.includes("&lt;script&gt;")&&html.includes("Ecommerce")&&html.includes("Smart 10 Familiar"));assert.ok(!html.includes("<script>"));assert.ok(!buildShippingDetailsHtml(q.selection,false).includes("Smart 10 Familiar"))})
  test("Seguro: reconoce valor total multipieza sin multiplicar por amount",()=>{const cs=[{costAdditionalServices:[{additionalService:"insurance",value:4085000,amount:3,cost:39850}]}];assert.equal(quotedInsuranceValue(cs),4085000);assert.ok(hasDeclaredInsurance({costSummary:cs,insurance:39850,calculatedDeclaredValue:0},4085000))})
  test("Seguro: reconoce desglose individual de Servientrega",()=>{const cs=[1955000,1380000,750000].map(value=>({costAdditionalServices:[{additionalService:"insurance",value,amount:1}]}));assert.equal(quotedInsuranceValue(cs),4085000);assert.ok(hasDeclaredInsurance({costSummary:cs,insurance:53105},4085000))})
  test("Seguro: rechaza ausencia, cobertura parcial y valor cero",()=>{for(const cs of [[],[{costAdditionalServices:[{additionalService:"insurance",value:0}]}],[{costAdditionalServices:[{additionalService:"insurance",value:3455000}]}],[{costAdditionalServices:[{additionalService:"envia_insurance",value:4085000}]}]]){assert.equal(hasDeclaredInsurance({costSummary:cs,insurance:0},4085000),false);assert.equal(signShippingRate(cart,{...rate,costSummary:cs},"coordinadora",commercialPacking.packages,commercialPacking.packing_summary,new Date().toISOString(),"insurance"),null)}})
  test("Seguro: precio total sin sumar nuevamente; registro firmado y correo",()=>{assert.equal(q.selection.insurance_mode,"insurance");assert.equal(q.selection.insured_value,2532700);assert.equal(q.selection.total_price,78125);assert.ok(buildShippingDetailsHtml(q.selection,true).includes("Seguro de la transportadora (insurance)"));assert.equal(verifyShippingQuote(cart,meta,78125).insured_value,2532700)})
  test("Seguro: cotizaciones V1 no autorizan pagos nuevos; Wompi previo conserva compatibilidad",()=>{const crypto=require("node:crypto");const oldSelection={...q.selection};delete oldSelection.insurance_mode;delete oldSelection.insured_value;delete oldSelection.policy_version;delete oldSelection.risk_terms;oldSelection.declared_value_basis="PVP";oldSelection.packages=packing.packages;oldSelection.packing_summary=packing.packing_summary;oldSelection.cost_summary=null;const payload={fingerprint:q.fingerprint,selection:oldSelection};function canonical(v){if(v===undefined)return "null";if(v===null||typeof v!=="object")return JSON.stringify(v);if(Array.isArray(v))return `[${v.map(canonical).join(",")}]`;return `{${Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>`${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`};const old={...payload,signature:crypto.createHmac("sha256",process.env.SHIPPING_QUOTE_SECRET).update("movitec:shipping:v1:"+canonical(payload)).digest("hex")};const oldMeta={...meta,selected_shipping_quote:old};assert.throws(()=>verifyShippingQuote(cart,oldMeta,78125));assert.equal(verifyShippingQuote(cart,oldMeta,78125,false).total_price,78125);assert.equal(sameShippingTerms(q,old),false)})
  test("Modalidad sin adicional: mantiene valor comercial, cargos básicos y texto en ambos correos",()=>{
    const basicRate={...rate,insurance:6200,basePrice:53380,totalPrice:59580,costSummary:[{costAdditionalServices:[{additionalService:"insurance",value:0,cost:6200}]}]}
    const noExtra=signShippingRate(cart,basicRate,"coordinadora",commercialPacking.packages,commercialPacking.packing_summary,new Date().toISOString(),"sin_adicional")
    assert.ok(noExtra)
    assert.equal(noExtra.selection.insured_value,null)
    assert.equal(noExtra.selection.packing_summary.total_declared_value,2532700)
    assert.equal(noExtra.selection.total_price,59580)
    assert.equal(noExtra.selection.insurance,6200)
    const noMeta={...meta,selected_shipping_price:59580,selected_shipping_quote:noExtra,selected_shipping_terms_acceptance:{quote_signature:noExtra.signature,policy_version:SHIPPING_POLICY_VERSION}}
    assert.equal(verifyShippingQuote(cart,noMeta,59580).insurance_mode,"sin_adicional")
    assert.equal(sameShippingTerms(q,noExtra),false)
    for(const internal of [false,true]) assert.ok(buildShippingDetailsHtml(noExtra.selection,internal).includes("Sin aseguramiento adicional"))
    assert.throws(()=>verifyShippingQuote(cart,{...noMeta,selected_shipping_terms_acceptance:meta.selected_shipping_terms_acceptance},59580))
  })
  test("Rechaza aceptación ausente, cotización anterior, monto comercial cambiado y modo alterado",()=>{
    for(const change of [{checkout_review_confirmed:false},{selected_shipping_terms_acceptance:null},{checkout_total_with_commercial_terms:4085000},{selected_shipping_terms_acceptance:{...meta.selected_shipping_terms_acceptance,policy_version:"incorrecta"}}]) assert.throws(()=>verifyShippingQuote(cart,{...meta,...change},78125))
    assert.throws(()=>verifyShippingQuote(cart,{...meta,selected_shipping_quote:{...q,selection:{...q.selection,insurance_mode:"sin_adicional"}}},78125))
    assert.equal(signShippingRate(cart,rate,"coordinadora",packing.packages,packing.packing_summary,new Date().toISOString(),"insurance"),null)
    assert.equal(q.selection.risk_terms,shippingRiskTerms("insurance"))
  })
  console.log(`\n${count} pruebas aprobadas (sin conectar a servicios externos).`)
} finally {fs.rmSync(temp,{recursive:true,force:true})}
