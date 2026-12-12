export type BoxCode = "S" | "M" | "L" | "XL"

export type ShippingBox = {
  code: BoxCode
  inner_length_cm: number
  inner_width_cm: number
  inner_height_cm: number
  outer_length_cm: number
  outer_width_cm: number
  outer_height_cm: number
}

// Medidas exteriores suministradas por bodega. Interior estimado restando
// 1 cm total por eje (paredes + holgura). Validar con embalaje fisico.
export const BOX_CLEARANCE_CM = 1
const outerBoxes: Array<[BoxCode, number, number, number]> = [
  ["S", 23, 23, 17],
  ["M", 36.6, 30.5, 25.5],
  ["L", 39.7, 33.3, 32],
  ["XL", 47, 31, 33],
]
export const SHIPPING_BOXES: ShippingBox[] = outerBoxes.map(([code, l, w, h]) => ({
  code,
  inner_length_cm: l - BOX_CLEARANCE_CM,
  inner_width_cm: w - BOX_CLEARANCE_CM,
  inner_height_cm: h - BOX_CLEARANCE_CM,
  outer_length_cm: l,
  outer_width_cm: w,
  outer_height_cm: h,
}))

// Las posiciones tridimensionales ya limitan el espacio utilizable.
export const BOX_USABLE_VOLUME_RATIO = 1

export function getBoxByCode(code: BoxCode): ShippingBox {
  const box = SHIPPING_BOXES.find((b) => b.code === code)

  if (!box) {
    throw new Error(`Box not found: ${code}`)
  }

  return box
}

export function getBoxInnerVolume(box: ShippingBox): number {
  return box.inner_length_cm * box.inner_width_cm * box.inner_height_cm
}

export function getBoxUsableVolume(box: ShippingBox): number {
  return getBoxInnerVolume(box) * BOX_USABLE_VOLUME_RATIO
}

export function getBoxOuterDimensions(box: ShippingBox) {
  return {
    length: box.outer_length_cm,
    width: box.outer_width_cm,
    height: box.outer_height_cm,
  }
}
