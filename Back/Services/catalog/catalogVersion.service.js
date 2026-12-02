const {
  Product,
  Category,
  ProductHomeSection,
} = require("../../DataBase/models/index.js");

// Version del catalogo publico.
//
// Devuelve el `updatedAt` mas reciente entre productos, categorias y
// curaduria de la portada. La tienda lo consulta con polling ligero para
// detectar cambios y refrescarse sola (no expone nada del negocio: solo un
// timestamp).
const getVersion = async () => {
  const [product, category, home] = await Promise.all([
    Product.max("updatedAt"),
    Category.max("updatedAt"),
    ProductHomeSection.max("updatedAt"),
  ]);

  const stamps = [product, category, home]
    .filter(Boolean)
    .map((value) => new Date(value).getTime())
    .filter((value) => Number.isFinite(value));

  if (stamps.length === 0) return null;

  return new Date(Math.max(...stamps)).toISOString();
};

module.exports = { getVersion };