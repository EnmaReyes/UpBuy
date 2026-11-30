// Calculo unico de descuento. El porcentaje siempre se deriva de los dos
// precios reales; no existe un porcentaje manual que se pueda editar.
export function calcularDescuentoPorcentaje(
  precioOriginal: number | string | null | undefined,
  precioDescuento: number | string | null | undefined,
): number {
  if (
    precioOriginal === null ||
    precioOriginal === undefined ||
    precioDescuento === null ||
    precioDescuento === undefined ||
    (typeof precioOriginal === "string" && precioOriginal.trim() === "") ||
    (typeof precioDescuento === "string" && precioDescuento.trim() === "")
  ) {
    return 0;
  }

  const original = Number(precioOriginal);
  const descuento = Number(precioDescuento);

  if (
    !Number.isFinite(original) ||
    !Number.isFinite(descuento) ||
    original <= 0 ||
    descuento < 0
  ) {
    return 0;
  }

  const porcentaje = ((original - descuento) / original) * 100;
  if (!Number.isFinite(porcentaje)) return 0;

  return Math.min(100, Math.max(0, Math.round(porcentaje)));
}

// A partir del precio actual y el precio comparado obtiene original + final.
// Acepta tanto `compareAtPrice` como precio original anterior como precio
// descontado, igual que el backend, para que la vista previa no diverja.
export function preciosParaDescuento(
  precio: number | string | null | undefined,
  precioComparado: number | string | null | undefined,
): { precioOriginal: number; precioDescuento: number } {
  const numero = (value: number | string | null | undefined): number | null => {
    if (
      value === null ||
      value === undefined ||
      (typeof value === "string" && value.trim() === "")
    ) {
      return null;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : null;
  };

  const precioBase = numero(precio) ?? 0;
  const comparado = numero(precioComparado);
  let precioOriginal = precioBase;
  let precioDescuento = precioBase;

  if (comparado !== null) {
    if (comparado > precioBase) {
      precioOriginal = comparado;
      precioDescuento = precioBase;
    } else if (comparado < precioBase) {
      precioOriginal = precioBase;
      precioDescuento = comparado;
    }
  }

  precioOriginal = Math.max(precioDescuento, precioOriginal);
  return { precioOriginal, precioDescuento };
}
