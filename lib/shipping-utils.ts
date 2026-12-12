// Los metadatos explicitos (gramos y centimetros) son la fuente de datos.
const keys = {
  weight_g: ["weight_g", "weight-g", "weight_grams", "weight-grams", "weight"],
  length_cm: ["length_cm", "length-cm", "lenght_cm", "lenght-cm", "length"],
  width_cm: ["width_cm", "width-cm", "widht_cm", "widht-cm", "width"],
  height_cm: ["height_cm", "height-cm", "height"],
} as const

export function positiveNumber(raw: unknown): number {
  if (typeof raw !== "number" && typeof raw !== "string") return 0
  if (typeof raw === "string" && !/^\d+(?:[.,]\d+)?$/.test(raw.trim())) return 0
  const n = Number(typeof raw === "string" ? raw.trim().replace(",", ".") : raw)
  return Number.isFinite(n) && n > 0 ? n : 0
}

export function readPhysicalFields(item: any) {
  const sources = [item.variant?.metadata, item.metadata, item.variant?.product?.metadata, item.product?.metadata]
  const read = (names: readonly string[]) => {
    for (const source of sources) {
      for (const name of names) {
        const n = positiveNumber(source?.[name])
        if (n > 0) return n
      }
    }
    return 0
  }
  return { weight_g: read(keys.weight_g), length_cm: read(keys.length_cm), width_cm: read(keys.width_cm), height_cm: read(keys.height_cm) }
}

export function buildShippingItems(items: any[]) {
  return items.map((item, index) => ({
    sku: String(item.id || `ITEM-${index + 1}`),
    name: String(item.title || `Producto ${index + 1}`),
    quantity: positiveNumber(item.quantity),
    ...readPhysicalFields(item),
    unit_price: positiveNumber(item.unit_price),
    can_rotate: item.variant?.metadata?.can_rotate !== false && item.variant?.metadata?.can_rotate !== "false",
    ships_alone: item.variant?.metadata?.ships_alone === true || item.variant?.metadata?.ships_alone === "true",
  }))
}

export function calculateCartPhysicalSummary(items: any[]) {
  let totalWeightGrams = 0
  let totalVolumeCm3 = 0
  for (const item of buildShippingItems(items)) {
    totalWeightGrams += item.weight_g * item.quantity
    totalVolumeCm3 += item.length_cm * item.width_cm * item.height_cm * item.quantity
  }
  return { totalWeightGrams, totalWeightKg: totalWeightGrams / 1000, totalVolumeCm3 }
}
