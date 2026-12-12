import { NextRequest, NextResponse } from "next/server"
import { quoteWithEnvia } from "../../../../lib/envia/quote"
import { medusa } from "../../../../lib/medusa"
import { packOrder, packingResultToEnviaPackages, PackingError } from "../../../../lib/envia/packing"
import { buildShippingItems } from "../../../../lib/shipping-utils"
import { allocateCommercialDeclaredValues, isShippingInsuranceMode } from "../../../../lib/b2b-shipping-policy"
import { SHIPPING_CART_FIELDS, destinationMatchesCart, signShippingRate } from "../../../../lib/b2b-shipping-server"

type JsonObject = Record<string, any>

type DestinationInput = {
  name?: string
  company?: string
  email?: string
  phone?: string
  street?: string
  city?: string
  state?: string
  country?: string
  postalCode?: string
  cityCode?: string
}

function cleanString(value: unknown) {
  return String(value || "").replace(/\s+/g, " ").trim()
}

function normalizeDigits(value: unknown) {
  return cleanString(value).replace(/[^\d]/g, "")
}

function parseBodyAsObject(body: unknown): JsonObject | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return null
  }

  return body as JsonObject
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null)
    const parsed = parseBodyAsObject(body)

    if (!parsed) {
      return NextResponse.json(
        {
          ok: false,
          error: "Debes enviar un body JSON válido.",
        },
        { status: 400 }
      )
    }

    const insuranceMode = parsed.insuranceMode
    if (!isShippingInsuranceMode(insuranceMode)) return NextResponse.json({ok:false,error:"Selecciona la modalidad de aseguramiento antes de cotizar."},{status:400})
    const destination = parseBodyAsObject(parsed.destination)
    const cartId = cleanString(parsed.cartId)
    if (!cartId) return NextResponse.json({ok:false,error:"No se recibio cartId."},{status:400})
    const {cart} = await medusa.store.cart.retrieve(cartId,{fields: SHIPPING_CART_FIELDS} as any)
    const cartItems = buildShippingItems((cart as any)?.items || [])
    if (String(cart?.currency_code || "").toUpperCase() !== "COP") return NextResponse.json({ok:false,error:"Solo se admiten cotizaciones en COP."},{status:422})

    if (!destination) {
      return NextResponse.json(
        {
          ok: false,
          error: "Debes enviar un destino válido.",
        },
        { status: 400 }
      )
    }

    if (!cartItems.length) {
      return NextResponse.json(
        {
          ok: false,
          error: "Debes enviar al menos un item del carrito para cotizar.",
        },
        { status: 400 }
      )
    }

    const normalizedDestination: DestinationInput = {
      name: cleanString(destination.name || "Cliente Movitec"),
      company: cleanString(destination.company),
      email: cleanString(destination.email),
      phone: cleanString(destination.phone || "0000000000"),
      street: cleanString(destination.street),
      city: cleanString(destination.city),
      state: cleanString(destination.state),
      country: cleanString(destination.country || "CO").toUpperCase(),
      postalCode: cleanString(destination.postalCode),
      cityCode: normalizeDigits(destination.cityCode),
    }

    if (
      !normalizedDestination.name ||
      !normalizedDestination.street ||
      !normalizedDestination.city ||
      !normalizedDestination.state ||
      !normalizedDestination.country ||
      !normalizedDestination.postalCode
    ) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Faltan nombre, dirección, ciudad, departamento, país o código postal para cotizar con Envía.",
        },
        { status: 400 }
      )
    }

    if (normalizedDestination.country !== "CO") return NextResponse.json({ok:false,error:"La cotización nacional requiere un destino en Colombia."},{status:422})

    if (!normalizedDestination.cityCode) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Debes validar primero el código postal para obtener el código oficial de ciudad.",
        },
        { status: 400 }
      )
    }

    if (!destinationMatchesCart(normalizedDestination,cart)) return NextResponse.json({ok:false,error:"Guarda los datos de entrega antes de cotizar."},{status:422})
    const result = packOrder(cartItems)
    const declaredValues = allocateCommercialDeclaredValues(result.packages.map(p=>p.declared_value), cartItems.reduce((sum,item)=>sum+item.quantity*item.unit_price,0))
    result.packages = result.packages.map((p,i)=>({...p,declared_value:declaredValues[i]}))
    result.packing_summary.total_declared_value = declaredValues.reduce((a,b)=>a+b,0)
    const packed = { packages: packingResultToEnviaPackages(result), packingSummary: result.packing_summary }

    const quoteResult = await quoteWithEnvia({
      destination: {
        name: normalizedDestination.name || "Cliente Movitec",
        company: normalizedDestination.company || "",
        email: normalizedDestination.email || "",
        phone: normalizedDestination.phone || "0000000000",
        street: normalizedDestination.street || "",
        city: normalizedDestination.city || "",
        state: normalizedDestination.state || "",
        country: normalizedDestination.country || "CO",
        postalCode: normalizedDestination.postalCode || "",
        cityCode: normalizedDestination.cityCode || "",
      },
      packages: packed.packages,
      insuranceMode,
    })

    if (!quoteResult.ok) {
      return NextResponse.json({ok:false,error:quoteResult.error || "Envía no devolvió cotizaciones válidas.",packingSummary:packed.packingSummary},{status:422})
    }
    const quotedAt = new Date().toISOString()
    const packageDetails = result.packages.map(({ placements, ...pkg }) => pkg)
    const quotes = (quoteResult.quotes || []).map(q => ({carrier:q.carrier,ok:true,status:q.status,response:(q.services||[]).flatMap(service=>{
      const signedQuote = signShippingRate(cart,service,q.carrier,packageDetails,packed.packingSummary,quotedAt,insuranceMode)
      if(!signedQuote)return []
      return [{service:signedQuote.selection.service,carrier:q.carrier,serviceDescription:service.serviceDescription,carrierDescription:service.carrierDescription,totalPrice:signedQuote.selection.total_price,basePrice:signedQuote.selection.base_price,totalTax:signedQuote.selection.tax,insurance:signedQuote.selection.insurance,currency:"COP",deliveryEstimate:service.deliveryEstimate,deliveryDate:service.deliveryDate,signedQuote}]
    })})).filter(q=>q.response.length)
    if(!quotes.length)return NextResponse.json({ok:false,error:"No hay tarifas completas en COP para el pedido."},{status:422})
    return NextResponse.json({ok:true,quotedAt,insuranceMode,enviaStatus:200,quotes,packingSummary:packed.packingSummary,payload:{packages:quoteResult.quotes?.[0]?.payload?.packages || packed.packages}},{status:200})
  } catch (error) {
    if(error instanceof PackingError) return NextResponse.json({ok:false,error:error.message},{status:422})
    console.error("[ENVIA_QUOTE_ROUTE] unexpected error", error)

    return NextResponse.json(
      {
        ok: false,
        error: "Ocurrió un error cotizando con Envía.",
      },
      { status: 500 }
    )
  }
}
