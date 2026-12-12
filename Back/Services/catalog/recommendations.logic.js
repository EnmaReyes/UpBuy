// Logica pura del motor de recomendaciones del carrito.
//
// Se mantiene sin acceso a base de datos para poder probarla de forma aislada.
// El servicio (recommendations.service.js) le pasa las filas del carrito y usa
// el mayorista dominante para buscar candidatos.

const MAX_IDS = 20;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Acepta `ids` como arreglo o como cadena separada por comas. Deja solo UUIDs
// validos, sin duplicados y con un tope defensivo contra entradas enormes.
const sanitizeIds = (input) => {
  const list = Array.isArray(input) ? input : String(input || "").split(",");
  const seen = new Set();
  const result = [];

  for (const raw of list) {
    const id = String(raw || "").trim();
    if (!UUID_RE.test(id) || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    if (result.length >= MAX_IDS) break;
  }

  return result;
};

// Devuelve el mayorista que mas aparece en el carrito.
//
// Empate: se resuelve por id (orden estable) para que el resultado no dependa
// del orden de la consulta. `supplierCount` es cuantos mayoristas distintos
// hay en el carrito: el front lo usa para el aviso de multi-mayorista.
const pickDominantWholesaleSupplier = (cartRows = []) => {
  const counts = new Map();

  for (const row of cartRows) {
    const id = row?.wholesaleSupplierId;
    if (!id) continue;
    counts.set(id, (counts.get(id) || 0) + 1);
  }

  let best = null;
  for (const [id, count] of counts) {
    if (
      !best ||
      count > best.count ||
      (count === best.count && id < best.id)
    ) {
      best = { id, count };
    }
  }

  return {
    dominant: best ? best.id : null,
    supplierCount: counts.size,
  };
};

module.exports = {
  MAX_IDS,
  sanitizeIds,
  pickDominantWholesaleSupplier,
};
