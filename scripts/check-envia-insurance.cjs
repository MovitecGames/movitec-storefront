// Test sin red. Respuestas economicas del diagnostico real del 11/12/2026,
// con configuracion y fetch simulados. No se usan credenciales ni se crean guias.
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const ts = require("typescript")
const root = path.resolve(__dirname, "..")
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "movitec-envia-insurance-"))
const fixture = {"coordinadora":{"sin_adicional":[{"carrier":"coordinadora","service":"ground","serviceId":45,"basePrice":68480,"insurance":18600,"totalPrice":87080,"calculatedDeclaredValue":0,"currency":"COP","costSummary":[{"costAdditionalServices":[{"additionalService":"insurance","value":0,"amount":3,"commission":18600,"taxes":0,"cost":18600}]}]},{"carrier":"coordinadora","service":"ecommerce","serviceId":767,"basePrice":67820,"insurance":0,"totalPrice":67820,"calculatedDeclaredValue":0,"currency":"COP","costSummary":[{"costAdditionalServices":[]}]}],"insurance":[{"carrier":"coordinadora","service":"ground","serviceId":45,"basePrice":68480,"insurance":53105,"totalPrice":121585,"calculatedDeclaredValue":0,"currency":"COP","costSummary":[{"costAdditionalServices":[{"additionalService":"insurance","value":4085000,"amount":3,"commission":53105,"taxes":0,"cost":53105}]}]},{"carrier":"coordinadora","service":"ecommerce","serviceId":767,"basePrice":67820,"insurance":39850,"totalPrice":107670,"calculatedDeclaredValue":0,"currency":"COP","costSummary":[{"costAdditionalServices":[{"additionalService":"insurance","value":4085000,"amount":1,"commission":39850,"taxes":0,"cost":39850}]}]}]},"tcc":{"sin_adicional":[{"carrier":"tcc","service":"ecommerce","serviceId":629,"basePrice":122940,"insurance":0,"totalPrice":122940,"calculatedDeclaredValue":0,"currency":"COP","costSummary":[{"costAdditionalServices":[]}]}],"insurance":[{"carrier":"tcc","service":"ecommerce","serviceId":629,"basePrice":122940,"insurance":38335,"totalPrice":161275,"calculatedDeclaredValue":0,"currency":"COP","costSummary":[{"costAdditionalServices":[{"additionalService":"insurance","value":4085000,"amount":3,"commission":38335,"taxes":0,"cost":38335}]}]}]},"servientrega":{"sin_adicional":[{"carrier":"serviEntrega","service":"premier","serviceId":57,"basePrice":89700,"insurance":1950,"totalPrice":91650,"calculatedDeclaredValue":0,"currency":"COP","costSummary":[{"costAdditionalServices":[{"additionalService":"insurance","value":0,"amount":1,"commission":650,"taxes":0,"cost":650}]},{"costAdditionalServices":[{"additionalService":"insurance","value":0,"amount":1,"commission":650,"taxes":0,"cost":650}]},{"costAdditionalServices":[{"additionalService":"insurance","value":0,"amount":1,"commission":650,"taxes":0,"cost":650}]}]},{"carrier":"serviEntrega","service":"industrial","serviceId":145,"basePrice":127530,"insurance":27000,"totalPrice":154530,"calculatedDeclaredValue":0,"currency":"COP","costSummary":[{"costAdditionalServices":[{"additionalService":"insurance","value":0,"amount":1,"commission":9000,"taxes":0,"cost":9000}]},{"costAdditionalServices":[{"additionalService":"insurance","value":0,"amount":1,"commission":9000,"taxes":0,"cost":9000}]},{"costAdditionalServices":[{"additionalService":"insurance","value":0,"amount":1,"commission":9000,"taxes":0,"cost":9000}]}]}],"insurance":[{"carrier":"serviEntrega","service":"premier","serviceId":57,"basePrice":89700,"insurance":53105,"totalPrice":142805,"calculatedDeclaredValue":0,"currency":"COP","costSummary":[{"costAdditionalServices":[{"additionalService":"insurance","value":1955000,"amount":1,"commission":25415,"taxes":0,"cost":25415}]},{"costAdditionalServices":[{"additionalService":"insurance","value":1380000,"amount":1,"commission":17940,"taxes":0,"cost":17940}]},{"costAdditionalServices":[{"additionalService":"insurance","value":750000,"amount":1,"commission":9750,"taxes":0,"cost":9750}]}]},{"carrier":"serviEntrega","service":"industrial","serviceId":145,"basePrice":127530,"insurance":85785,"totalPrice":213315,"calculatedDeclaredValue":0,"currency":"COP","costSummary":[{"costAdditionalServices":[{"additionalService":"insurance","value":1955000,"amount":1,"commission":41055,"taxes":0,"cost":41055}]},{"costAdditionalServices":[{"additionalService":"insurance","value":1380000,"amount":1,"commission":28980,"taxes":0,"cost":28980}]},{"costAdditionalServices":[{"additionalService":"insurance","value":750000,"amount":1,"commission":15750,"taxes":0,"cost":15750}]}]}]}}
const packages = [{"type":"box","content":"Juegos de mesa","amount":1,"declaredValue":1955000,"weight":8.23,"weightUnit":"KG","lengthUnit":"CM","dimensions":{"length":47,"width":31,"height":33}},{"type":"box","content":"Juegos de mesa","amount":1,"declaredValue":1380000,"weight":6.6,"weightUnit":"KG","lengthUnit":"CM","dimensions":{"length":39.7,"width":33.3,"height":32}},{"type":"box","content":"Juegos de mesa","amount":1,"declaredValue":750000,"weight":3.44,"weightUnit":"KG","lengthUnit":"CM","dimensions":{"length":36.6,"width":30.5,"height":25.5}}]
const destination = {name:"Prueba",phone:"1234567890",street:"Direccion de prueba",city:"Santiago de Cali",state:"Valle del Cauca",country:"CO",postalCode:"760001",cityCode:"76001000"}
const originalFetch = global.fetch
let count = 0
let requests = 0
function write(relative, content) { const file=path.join(temp,relative); fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,content) }
async function main() {
  for (const name of ["lib/envia/quote.ts", "lib/b2b-shipping-policy.ts", "lib/b2b-shipping-details.ts"]) {
    const r=ts.transpileModule(fs.readFileSync(path.join(root,name),"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,strict:true},reportDiagnostics:true,fileName:name})
    assert.equal((r.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error).length,0)
    write(name.replace(/\.ts$/, ".js"),r.outputText)
  }
  write("lib/envia/config.js",'exports.getEnviaConfig=()=>({baseUrl:"https://example.invalid",apiToken:"fake-test-only",origin:{name:"Prueba",company:"Prueba",email:"test@example.invalid",phone:"1234567890",street:"Direccion de prueba",city:"Bogota",state:"Bogota DC",country:"CO",postalCode:"110001"}})')
  write("lib/envia/queries.js",'exports.findOfficialStateCode=async()=>({ok:true,stateCode:"TEST"})')
  write("lib/envia/geocodes.js",'exports.validateColombianAddress=async x=>({ok:true,normalized:{...x,cityCode:"76001000"}})')
  process.env.ENVIA_ORIGIN_CITY_CODE="11001000"
  const {quoteWithEnvia}=require(path.join(temp,"lib/envia/quote.js"))
  let mode="insurance"
  let requestedMode="insurance"
  let expectedPackages=packages
  global.fetch=async (url,opts)=>{
    requests++
    assert.equal(url,"https://example.invalid/ship/rate/")
    assert.equal(opts.method,"POST")
    const p=JSON.parse(opts.body)
    assert.equal(p.settings.currency,"COP")
    assert.equal(p.packages.length,expectedPackages.length)
    for (let i=0;i<p.packages.length;i++) {
      assert.equal(p.packages[i].declaredValue,expectedPackages[i].declaredValue)
      assert.deepEqual(p.packages[i].dimensions,expectedPackages[i].dimensions)
      assert.equal(p.packages[i].weight,expectedPackages[i].weight)
      if(requestedMode === "insurance") assert.deepEqual(p.packages[i].additionalServices,[{service:"insurance",data:{amount:expectedPackages[i].declaredValue}}])
      else assert.equal(p.packages[i].additionalServices,undefined)
    }
    let data=fixture[p.shipment.carrier][mode]
    // Synthetic response for the new B2B request; not a live rate.
    if(mode==="insurance" && expectedPackages.length===2){
      const declared=expectedPackages.reduce((sum,p)=>sum+p.declaredValue,0)
      data=data.map(row=>({...row,costSummary:[{costAdditionalServices:[{additionalService:"insurance",value:declared,amount:2,cost:row.insurance}]}]}))
    }
    return new Response(JSON.stringify({meta:"rate",data}),{status:200})
  }
  for (const carrier of Object.keys(fixture)) {
    const result=await quoteWithEnvia({carrier,destination,packages})
    assert.ok(result.ok)
    assert.deepEqual(result.response.map(x=>x.totalPrice),fixture[carrier].insurance.map(x=>x.totalPrice))
    assert.equal(result.quotes[0].payload.packages.reduce((s,p)=>s+p.additionalServices[0].data.amount,0),4085000)
    console.log("OK: solicitud insurance por caja y tarifas del diagnostico:",carrier);count++
  }
  mode="sin_adicional"
  for (const carrier of Object.keys(fixture)) {
    const result=await quoteWithEnvia({carrier,destination,packages})
    assert.equal(result.ok,false)
    assert.ok(result.error.includes("aseguramiento"))
    console.log("OK: rechaza respuesta HTTP 200 sin aseguramiento completo:",carrier);count++
  }
  requestedMode="sin_adicional"
  expectedPackages=[{...packages[0],declaredValue:1283400,weight:8.92},{...packages[0],declaredValue:1249300,weight:9.35}]
  for(const carrier of Object.keys(fixture)){
    const result=await quoteWithEnvia({carrier,destination,packages:expectedPackages,insuranceMode:"sin_adicional"})
    assert.ok(result.ok)
    assert.deepEqual(result.response.map(x=>x.totalPrice),fixture[carrier].sin_adicional.map(x=>x.totalPrice))
    assert.equal(result.quotes[0].payload.packages.reduce((s,p)=>s+p.declaredValue,0),2532700)
    assert.ok(result.quotes[0].payload.packages.every(p=>p.additionalServices===undefined))
    console.log("OK: sin adicional conserva valor B2B de ambas cajas (simulado):",carrier);count++
  }
  requestedMode="insurance"
  mode="insurance"
  for(const carrier of Object.keys(fixture)){
    const result=await quoteWithEnvia({carrier,destination,packages:expectedPackages,insuranceMode:"insurance"})
    assert.ok(result.ok)
    assert.equal(result.quotes[0].payload.packages.reduce((s,p)=>s+p.additionalServices[0].data.amount,0),2532700)
    console.log("OK: aseguramiento por valor B2B de ambas cajas (simulado):",carrier);count++
  }
  assert.equal(requests,12)
  console.log(`\n${count} pruebas de integracion simulada aprobadas. No hubo conexiones externas.`)
}
main().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>{global.fetch=originalFetch;fs.rmSync(temp,{recursive:true,force:true})})
