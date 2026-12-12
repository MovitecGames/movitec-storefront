import { type BoxCode, type ShippingBox, SHIPPING_BOXES, getBoxOuterDimensions, getBoxUsableVolume } from "./boxes"

export type PackingItemInput = {
  sku: string; name?: string; quantity: number; weight_g: number;
  length_cm: number; width_cm: number; height_cm: number; unit_price: number;
  can_rotate?: boolean; ships_alone?: boolean;
}
export type ExpandedPackingItem = Omit<PackingItemInput, "quantity"> & { can_rotate: boolean; ships_alone: boolean; volume_cm3: number }
export type PackedItemSummary = { sku: string; name?: string; qty: number }
type Dims = { length: number; width: number; height: number }
// Coordenadas y dimensiones en cm. Los espacios libres no se superponen.
type Space = { x: number; y: number; z: number; d: [number, number, number] }
export type Placement = { sku: string; name?: string; x: number; y: number; z: number; dimensions: Dims }
export type PackedPackage = {
  box_code: BoxCode; outer_dimensions_cm: Dims; weight_g: number; declared_value: number;
  items: PackedItemSummary[]; placements: Placement[]; used_volume_cm3: number;
  usable_volume_cm3: number; occupancy_ratio: number;
}
export type PackingSummary = { total_weight_g: number; total_declared_value: number; boxes_used: number; total_volume_cm3: number }
export type PackingResult = { packages: PackedPackage[]; packing_summary: PackingSummary }
export type EnviaPackage = { type: "box"; content: string; amount: number; declaredValue: number; weight: number; weightUnit: "KG"; lengthUnit: "CM"; dimensions: Dims }
export class PackingError extends Error {}
const permutations: [number, number, number][] = [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]
const vol = (d: number[]) => d[0]*d[1]*d[2]
const outerVol = (box: ShippingBox) => box.outer_length_cm*box.outer_width_cm*box.outer_height_cm
const eps = 1e-7
// Limite computacional, no una restriccion comercial de peso.
const MAX_UNITS = 1000

type Working = { box: ShippingBox; spaces: Space[]; items: ExpandedPackingItem[]; placements: Placement[] }
function open(box: ShippingBox): Working {
  return { box, spaces: [{x:0,y:0,z:0,d:[box.inner_length_cm,box.inner_width_cm,box.inner_height_cm]}], items:[], placements:[] }
}
function orientations(item: ExpandedPackingItem): [number,number,number][] {
  const dims = [item.length_cm,item.width_cm,item.height_cm]
  const seen = new Set<string>()
  return (item.can_rotate ? permutations : [permutations[0]]).map(p => p.map(i => dims[i]) as [number,number,number]).filter(d => {
    const k=d.join("/"); if(seen.has(k)) return false; seen.add(k); return true
  })
}
function findSpace(box: Working,item: ExpandedPackingItem, mode: number, orientOrder: number[]) {
  if (box.items.some(i=>i.ships_alone) || (item.ships_alone && box.items.length)) return null
  let best: { index: number; d: [number,number,number]; score: number } | null = null
  for (const [index,s] of box.spaces.entries()) for (const d of orientations(item).sort((a,b)=>{for(const axis of orientOrder){if(a[axis]!==b[axis])return a[axis]-b[axis]}return 0})) {
    if (!d.every((v,i)=>v<=s.d[i]+eps)) continue
    const score = mode===0 ? vol(s.d)-vol(d) : mode===1 ? Math.max(...s.d.map((v,i)=>v-d[i])) : (s.z+d[2])*10000+(s.x+d[0])*100+(s.y+d[1])
    if (!best || score<best.score-eps) best={index,d,score}
  }
  return best
}
function insert(box: Working,item: ExpandedPackingItem,fit: NonNullable<ReturnType<typeof findSpace>>, splitOrder: number[]) {
  const s=box.spaces[fit.index], d=fit.d
  box.items.push(item)
  box.placements.push({sku:item.sku,name:item.name,x:s.x,y:s.y,z:s.z,dimensions:{length:d[0],width:d[1],height:d[2]}})
  const origin=[s.x,s.y,s.z]
  if(splitOrder.length===0) {
    // Espacios maximales: pueden solaparse entre si, pero nunca con una pieza colocada.
    const free: Space[]=[]
    for(const old of box.spaces) {
      const o=[old.x,old.y,old.z], end=o.map((v,i)=>v+old.d[i])
      const itemEnd=origin.map((v,i)=>v+d[i])
      if(o.some((v,i)=>v>=itemEnd[i]-eps||end[i]<=origin[i]+eps)) {free.push(old);continue}
      for(let axis=0;axis<3;axis++) {
        if(origin[axis]>o[axis]+eps) {
          const size=[...old.d] as [number,number,number];size[axis]=origin[axis]-o[axis]
          free.push({...old,d:size})
        }
        if(itemEnd[axis]<end[axis]-eps) {
          const xyz=[...o];xyz[axis]=itemEnd[axis];const size=[...old.d] as [number,number,number];size[axis]=end[axis]-itemEnd[axis]
          free.push({x:xyz[0],y:xyz[1],z:xyz[2],d:size})
        }
      }
    }
    const contains=(a:Space,b:Space)=>{const ao=[a.x,a.y,a.z],bo=[b.x,b.y,b.z];return ao.every((v,i)=>v<=bo[i]+eps&&v+a.d[i]>=bo[i]+b.d[i]-eps)}
    box.spaces=free.filter((sp,i)=>!free.some((other,j)=>i!==j&&contains(other,sp)&&(!contains(sp,other)||j<i)))
    return
  }
  box.spaces.splice(fit.index,1)
  // Particion guillotina: cada corte produce un espacio disjunto.
  const rest=[...s.d] as [number,number,number]
  for(const axis of splitOrder) {
    const child=[...rest] as [number,number,number];child[axis]-=d[axis]
    const xyz=[...origin];xyz[axis]+=d[axis]
    if(child.every(v=>v>eps)) box.spaces.push({x:xyz[0],y:xyz[1],z:xyz[2],d:child})
    rest[axis]=d[axis]
  }
}
function packCandidate(items: ExpandedPackingItem[], preferLarge: boolean, mode: number, split: number[], strategy: number, orientOrder: number[]): Working[] {
  const ordered=[...items].sort((a,b)=>strategy===0 ? b.volume_cm3-a.volume_cm3 || b.weight_g-a.weight_g : strategy===1 ? Math.max(b.length_cm,b.width_cm,b.height_cm)-Math.max(a.length_cm,a.width_cm,a.height_cm) || b.volume_cm3-a.volume_cm3 : strategy===2 ? Math.min(b.length_cm,b.width_cm,b.height_cm)-Math.min(a.length_cm,a.width_cm,a.height_cm) || b.volume_cm3-a.volume_cm3 : strategy===3 ? b.weight_g-a.weight_g : a.volume_cm3-b.volume_cm3)
  const refs=[...SHIPPING_BOXES].sort((a,b)=>(preferLarge?-1:1)*(outerVol(a)-outerVol(b)))
  const boxes: Working[]=[]
  for(const item of ordered) {
    let selected: {box:Working; fit:NonNullable<ReturnType<typeof findSpace>>} | null=null
    for(const box of boxes) {
      const fit=findSpace(box,item,mode,orientOrder)
      if(fit && (!selected || fit.score<selected.fit.score)) selected={box,fit}
    }
    if(!selected) {
      for(const ref of refs) {
        const box=open(ref), fit=findSpace(box,item,mode,orientOrder)
        if(fit) {boxes.push(box);selected={box,fit};break}
      }
    }
    if(!selected) throw new PackingError(`El producto ${item.name || item.sku} no cabe en las cajas configuradas. Coordina el envio con Movitec.`)
    insert(selected.box,item,selected.fit,split)
  }
  // Reempaquetar cada caja en una referencia menor si realmente cabe.
  return boxes.map(old=>{
    for(const ref of [...SHIPPING_BOXES].sort((a,b)=>outerVol(a)-outerVol(b))) {
      if(outerVol(ref)>=outerVol(old.box)) break
      const fresh=open(ref)
      let ok=true
      for(const item of old.items) {
        const fit=findSpace(fresh,item,mode,orientOrder);if(!fit){ok=false;break}
        insert(fresh,item,fit,split)
      }
      if(ok) return fresh
    }
    return old
  })
}
// Segunda pasada acotada: redistribuye las unidades entre dos cajas existentes
// cuando la heuristica inicial utiliza tres o mas. No agrega referencias ni
// altera la tarifa/seguro. Si no mejora el volumen exterior, conserva el plan.
const REBALANCE_MAX_UNITS = 24
const REBALANCE_MAX_GROUPS = 6
const REBALANCE_MAX_PARTITIONS = 1024
const REBALANCE_MAX_ATTEMPTS = 50000

type ItemGroup = { item: ExpandedPackingItem; count: number }

function groupForRebalance(items: ExpandedPackingItem[]): ItemGroup[] {
  const groups = new Map<string, ItemGroup>()
  for (const item of items) {
    const key = JSON.stringify([
      item.sku, item.name, item.weight_g, item.unit_price,
      item.length_cm, item.width_cm, item.height_cm,
      item.can_rotate, item.ships_alone,
    ])
    const previous = groups.get(key)
    if (previous) previous.count++
    else groups.set(key, { item, count: 1 })
  }
  return [...groups.values()]
}

function groupOrders(groups: ItemGroup[]): number[][] {
  const ids = groups.map((_, i) => i)
  if (ids.length <= 4) {
    function all(values: number[]): number[][] {
      if (!values.length) return [[]]
      return values.flatMap((v, i) =>
        all(values.filter((_, j) => i !== j)).map(rest => [v, ...rest])
      )
    }
    return all(ids)
  }
  const score = [
    (i: number) => groups[i].item.volume_cm3,
    (i: number) => Math.max(...orientations(groups[i].item)[0]),
    (i: number) => Math.min(...orientations(groups[i].item)[0]),
    (i: number) => groups[i].item.weight_g,
  ]
  const orders = [ids, [...ids].reverse()]
  for (const fn of score) {
    const sorted = [...ids].sort((a, b) => fn(b) - fn(a))
    orders.push(sorted, [...sorted].reverse())
  }
  return [...new Map(orders.map(order => [order.join(','), order])).values()]
}

// Exige que la base de cada pieza de la nueva distribucion este apoyada
// geometricamente en el fondo o en las caras superiores de otras piezas.
// No pretende certificar resistencia del carton ni proteccion contra golpes.
function hasFullSupport(box: Working): boolean {
  return box.placements.every(p => {
    if (p.z <= eps) return true
    let area = 0
    for (const q of box.placements) {
      if (Math.abs(q.z + q.dimensions.height - p.z) > eps) continue
      const dx = Math.max(0, Math.min(p.x + p.dimensions.length, q.x + q.dimensions.length) - Math.max(p.x, q.x))
      const dy = Math.max(0, Math.min(p.y + p.dimensions.width, q.y + q.dimensions.width) - Math.max(p.y, q.y))
      area += dx * dy
    }
    return area >= p.dimensions.length * p.dimensions.width - eps
  })
}

function rebalanceTwoBoxes(items: ExpandedPackingItem[], initial: Working[], initialVolume: number): Working[] {
  if (initial.length < 3 || items.length > REBALANCE_MAX_UNITS || items.some(i => i.ships_alone)) return initial
  const groups = groupForRebalance(items)
  if (groups.length > REBALANCE_MAX_GROUPS || groups.reduce((n, g) => n * (g.count + 1), 1) > REBALANCE_MAX_PARTITIONS) return initial
  const orders = groupOrders(groups)
  const quantities = groups.map(g => g.count)
  const totalVolume = items.reduce((sum, item) => sum + item.volume_cm3, 0)
  const partitions: { left: number[]; right: number[]; leftVolume: number }[] = []
  function enumerate(i: number, counts: number[], volume: number) {
    if (i === groups.length) {
      if (volume > eps && totalVolume - volume > eps) partitions.push({
        left: [...counts], right: quantities.map((q, j) => q - counts[j]), leftVolume: volume,
      })
      return
    }
    for (let n = 0; n <= quantities[i]; n++) {
      counts.push(n)
      enumerate(i + 1, counts, volume + n * groups[i].item.volume_cm3)
      counts.pop()
    }
  }
  enumerate(0, [], 0)
  let best = initial, bestVolume = initialVolume, attempts = 0
  const cache = new Map<string, Working | null>()
  function fitSubset(ref: ShippingBox, counts: number[]): Working | null {
    const key = ref.code + ':' + counts.join(',')
    if (cache.has(key)) return cache.get(key) ?? null
    const dims = [ref.inner_length_cm, ref.inner_width_cm, ref.inner_height_cm]
    if (counts.some((n, i) => n > 0 && !orientations(groups[i].item).some(d => d.every((v, j) => v <= dims[j] + eps)))) {
      cache.set(key, null)
      return null
    }
    for (const order of orders) for (const mode of [0, 1, 2]) for (const axes of permutations) {
      if (attempts >= REBALANCE_MAX_ATTEMPTS) return null
      attempts++
      const box = open(ref)
      let ok = true
      for (const i of order) {
        for (let j = 0; j < counts[i]; j++) {
          const fit = findSpace(box, groups[i].item, mode, axes)
          if (!fit) { ok = false; break }
          insert(box, groups[i].item, fit, [])
        }
        if (!ok) break
      }
      if (ok && hasFullSupport(box)) { cache.set(key, box); return box }
    }
    cache.set(key, null)
    return null
  }
  // Empezar por pares grandes para hallar pronto una alternativa viable;
  // continuar con pares menores mientras quede presupuesto de busqueda.
  const pairs = SHIPPING_BOXES.flatMap((a, i) => SHIPPING_BOXES.slice(i).map(b => ({
    a, b, volume: outerVol(a) + outerVol(b),
    aCapacity: getBoxUsableVolume(a), bCapacity: getBoxUsableVolume(b),
  }))).filter(p => p.aCapacity + p.bCapacity + eps >= totalVolume && p.volume <= initialVolume + eps)
    .sort((p, q) => q.volume - p.volume)
  for (const p of pairs) {
    if (attempts >= REBALANCE_MAX_ATTEMPTS) break
    if (p.volume > bestVolume + eps || (Math.abs(p.volume - bestVolume) <= eps && best.length <= 2)) continue
    for (const part of partitions) {
      if (attempts >= REBALANCE_MAX_ATTEMPTS) break
      if (part.leftVolume > p.aCapacity + eps || totalVolume - part.leftVolume > p.bCapacity + eps) continue
      // En cajas iguales basta explorar una de las dos asignaciones simetricas.
      if (p.a.code === p.b.code && part.leftVolume > totalVolume / 2 + eps) continue
      const a = fitSubset(p.a, part.left)
      if (!a) continue
      const b = fitSubset(p.b, part.right)
      if (!b) continue
      best = [a, b]
      bestVolume = p.volume
      break
    }
  }
  return best
}

export function packOrder(items: PackingItemInput[]): PackingResult {
  if(!items.length) return {packages:[],packing_summary:{total_weight_g:0,total_declared_value:0,boxes_used:0,total_volume_cm3:0}}
  const expanded: ExpandedPackingItem[]=[]
  for(const i of items) {
    if(!Number.isSafeInteger(i.quantity)||i.quantity<=0||expanded.length+i.quantity>MAX_UNITS) throw new PackingError("Cantidad de juegos invalida o pedido demasiado grande para cotizacion automatica.")
    if(![i.weight_g,i.length_cm,i.width_cm,i.height_cm,i.unit_price].every(v=>typeof v==="number"&&Number.isFinite(v)&&v>0)) throw new PackingError(`Faltan datos logisticos o precio de ${i.name || i.sku}.`)
    for(let n=0;n<i.quantity;n++) expanded.push({...i,can_rotate:i.can_rotate??true,ships_alone:i.ships_alone??false,volume_cm3:i.length_cm*i.width_cm*i.height_cm})
  }
  let best: Working[]|null=null, bestVolume=Infinity
  // Heuristica acotada: compara combinaciones, no garantiza minimo global ni precio minimo.
  for(const preferLarge of [false,true]) for(const mode of (expanded.length<=60?[0,1,2]:[0,1])) for(const split of (expanded.length<=60?[[0,1,2],[2,1,0],[1,0,2],[]]:[[0,1,2],[2,1,0],[1,0,2]])) for(const strategy of (expanded.length<=60?[0,1,2,3,4]:[0,1])) for(const orientOrder of (expanded.length<=60?permutations:[permutations[0]])) {
    const candidate=packCandidate(expanded,preferLarge,mode,split,strategy,orientOrder)
    const volume=candidate.reduce((s,b)=>s+outerVol(b.box),0)
    if(!best || volume<bestVolume-eps || (Math.abs(volume-bestVolume)<eps&&candidate.length<best.length)) {best=candidate;bestVolume=volume}
  }
  if (best) best = rebalanceTwoBoxes(expanded, best, bestVolume)
  const packages: PackedPackage[]=(best||[]).map(b=>{
    const grouped=new Map<string,PackedItemSummary>()
    for(const i of b.items){const prev=grouped.get(i.sku);if(prev)prev.qty++;else grouped.set(i.sku,{sku:i.sku,name:i.name,qty:1})}
    const used=b.items.reduce((s,i)=>s+i.volume_cm3,0), usable=getBoxUsableVolume(b.box)
    return {box_code:b.box.code,outer_dimensions_cm:getBoxOuterDimensions(b.box),weight_g:b.items.reduce((s,i)=>s+i.weight_g,0),declared_value:b.items.reduce((s,i)=>s+i.unit_price,0),items:[...grouped.values()],placements:b.placements,used_volume_cm3:used,usable_volume_cm3:usable,occupancy_ratio:used/usable}
  })
  return {packages,packing_summary:{total_weight_g:packages.reduce((s,p)=>s+p.weight_g,0),total_declared_value:packages.reduce((s,p)=>s+p.declared_value,0),total_volume_cm3:packages.reduce((s,p)=>s+p.used_volume_cm3,0),boxes_used:packages.length}}
}
export function packingResultToEnviaPackages(result: PackingResult): EnviaPackage[] {
  return result.packages.map(p=>({type:"box",content:p.items.map(i=>i.name||i.sku).join(", ").slice(0,60)||"Juegos de mesa",amount:1,declaredValue:p.declared_value,weight:Math.ceil(p.weight_g/10)/100,weightUnit:"KG",lengthUnit:"CM",dimensions:p.outer_dimensions_cm}))
}
