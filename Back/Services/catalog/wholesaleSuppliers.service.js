// Catalogo de proveedores mayoristas (origen fisico del producto).
//
// No confundir con los proveedores de dropshipping (Supplier). Aqui solo se
// administra el nombre visible del mayorista y su estado; los productos se
// vinculan desde el alta y la edicion del catalogo.
const { Op } = require("sequelize");
const { WholesaleSupplier } = require("../../DataBase/models/index.js");
const HttpError = require("../../Utils/HttpError.js");

const slugify = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

const publicShape = (row) => ({
  id: row.id,
  name: row.name,
  slug: row.slug,
  isActive: Boolean(row.isActive),
});

// Lista de mayoristas para el panel. Por defecto incluye los activos: los
// inactivos no se ofrecen para asignar en un producto nuevo.
const listWholesaleSuppliers = async ({ includeInactive = false } = {}) => {
  const rows = await WholesaleSupplier.findAll({
    where: includeInactive ? {} : { isActive: true },
    attributes: ["id", "name", "slug", "isActive"],
    order: [["name", "ASC"]],
    raw: true,
  });
  return rows.map(publicShape);
};

// Alta de un mayorista desde el panel. El slug es unico; si ya existe, se
// agrega un sufijo numerico para no romper el contrato del panel.
const createWholesaleSupplier = async ({ name } = {}) => {
  const clean = String(name || "").trim();
  if (!clean) {
    throw new HttpError(400, "El nombre del proveedor mayorista es obligatorio");
  }
  if (clean.length > 120) {
    throw new HttpError(
      400,
      "El nombre del proveedor mayorista no puede superar 120 caracteres",
    );
  }

  const duplicated = await WholesaleSupplier.findOne({
    where: { name: { [Op.iLike]: clean } },
    attributes: ["id"],
  });
  if (duplicated) {
    throw new HttpError(
      409,
      "Ya existe un proveedor mayorista con ese nombre",
    );
  }

  const base = slugify(clean) || "mayorista";
  let slug = base;
  let attempt = 1;
  while (attempt <= 50) {
    const taken = await WholesaleSupplier.findOne({
      where: { slug },
      attributes: ["id"],
    });
    if (!taken) break;
    attempt += 1;
    slug = `${base}-${attempt}`.slice(0, 80);
  }

  const created = await WholesaleSupplier.create({
    name: clean,
    slug,
    isActive: true,
  });

  return publicShape(created);
};

// Valida que el mayorista exista y este activo. Devuelve el id o null.
// Lo usan el alta y la edicion de productos antes de guardar la FK.
const resolveWholesaleSupplierId = async (value) => {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;

  const id = String(value).trim();
  const supplier = await WholesaleSupplier.findByPk(id, {
    attributes: ["id", "isActive"],
  });
  if (!supplier) {
    throw new HttpError(400, "El proveedor mayorista no existe");
  }
  if (!supplier.isActive) {
    throw new HttpError(400, "El proveedor mayorista esta inactivo");
  }
  return supplier.id;
};

module.exports = {
  listWholesaleSuppliers,
  createWholesaleSupplier,
  resolveWholesaleSupplierId,
};
