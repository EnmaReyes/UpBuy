const { sendError } = require("../Utils/respond.js");
const catalog = require("../Services/catalog/catalogQuery.service.js");
const catalogAdmin = require("../Services/catalog/catalogAdmin.service.js");
const wholesaleSuppliers = require("../Services/catalog/wholesaleSuppliers.service.js");
const {
  notifyCatalogChanged,
} = require("../Services/catalog/catalogRevalidate.service.js");

// GET /api/products  (publico)
const list = async (req, res) => {
  try {
    const { q, category, featured, sort, limit, offset } = req.query || {};
    return res.json(
      await catalog.listPublished({
        q,
        category,
        featured,
        onlyNew: req.query?.new,
        sort,
        limit,
        offset,
      }),
    );
  } catch (error) {
    return sendError(res, error, "No se pudo listar el catálogo");
  }
};

// GET /api/products/:slug  (publico; acepta slug, sku o id)
const detail = async (req, res) => {
  try {
    return res.json(await catalog.getBySlugOrSku(req.params.slug));
  } catch (error) {
    return sendError(res, error, "No se pudo obtener el producto");
  }
};

// GET /api/admin/products
const listAdmin = async (req, res) => {
  try {
    const {
      q,
      status,
      provider,
      visibility,
      hasCategory,
      published,
      stock,
      limit,
      offset,
    } = req.query || {};
    return res.json(
      await catalog.listAdmin({
        q,
        status,
        provider,
        visibility,
        hasCategory,
        published,
        stock,
        limit,
        offset,
      }),
    );
  } catch (error) {
    return sendError(res, error, "No se pudo listar el catálogo");
  }
};

// GET /api/admin/products/unpublished  (bandeja global de proveedores)
const listUnpublished = async (req, res) => {
  try {
    const { q, availability, provider, page, limit } = req.query || {};
    return res.json(
      await catalog.listUnpublished({ q, availability, provider, page, limit }),
    );
  } catch (error) {
    return sendError(res, error, "No se pudo listar la bandeja del catálogo");
  }
};

// GET /api/admin/products/:id
const detailAdmin = async (req, res) => {
  try {
    return res.json(await catalog.getAdmin(req.params.id));
  } catch (error) {
    return sendError(res, error, "No se pudo obtener el producto");
  }
};

// POST /api/admin/products  (alta manual desde el panel)
const create = async (req, res) => {
  try {
    const body = req.body || {};
    const product = await catalogAdmin.createProduct({
      patch: body,
      uid: req.user?.id || null,
      ip: req.ip || null,
    });
    notifyCatalogChanged();
    return res.status(201).json(product);
  } catch (error) {
    return sendError(res, error, "No se pudo crear el producto");
  }
};

// PATCH /api/admin/products/:id
const update = async (req, res) => {
  try {
    const body = req.body || {};
    const product = await catalog.updateProduct({
      productId: req.params.id,
      patch: body,
      confirmSlugChange: body.confirmSlugChange === true,
    });
    notifyCatalogChanged();
    return res.json(product);
  } catch (error) {
    return sendError(res, error, "No se pudo actualizar el producto");
  }
};

// POST /api/admin/products/:id/visibility
const visibility = async (req, res) => {
  try {
    const { visible } = req.body || {};
    const product = await catalogAdmin.setVisibility({
      productId: req.params.id,
      visible,
    });
    notifyCatalogChanged();
    return res.json(product);
  } catch (error) {
    return sendError(res, error, "No se pudo cambiar la visibilidad");
  }
};

// POST /api/admin/products/bulk
const bulk = async (req, res) => {
  try {
    const { ids, action, payload } = req.body || {};
    const result = await catalogAdmin.bulk({ ids, action, payload });
    notifyCatalogChanged();
    return res.json(result);
  } catch (error) {
    return sendError(res, error, "No se pudo aplicar la acción en lote");
  }
};

// PUT /api/admin/products/:id/images
const setImages = async (req, res) => {
  try {
    const { images } = req.body || {};
    const product = await catalogAdmin.setImages({
      productId: req.params.id,
      images,
    });
    notifyCatalogChanged();
    return res.json(product);
  } catch (error) {
    return sendError(res, error, "No se pudieron actualizar las imágenes");
  }
};

// POST /api/admin/products/:id/images/restore
const restoreImages = async (req, res) => {
  try {
    const product = await catalogAdmin.restoreImages({
      productId: req.params.id,
    });
    notifyCatalogChanged();
    return res.json(product);
  } catch (error) {
    return sendError(res, error, "No se pudieron restaurar las imágenes");
  }
};

// POST /api/admin/products/:id/restore-sync  (devolver campos al proveedor)
const restoreSync = async (req, res) => {
  try {
    const product = await catalogAdmin.restoreSync({
      productId: req.params.id,
      fields: req.body?.fields,
      uid: req.user?.id,
    });
    notifyCatalogChanged();
    return res.json(product);
  } catch (error) {
    return sendError(res, error, "No se pudo restaurar la sincronización");
  }
};

// GET /api/admin/products/suppliers  (proveedores activos para el alta manual)
const listSuppliers = async (req, res) => {
  try {
    return res.json({ suppliers: await catalog.listCatalogSuppliers() });
  } catch (error) {
    return sendError(res, error, "No se pudieron listar los proveedores");
  }
};

// GET /api/admin/wholesale-suppliers  (mayoristas para el panel)
const listWholesaleSuppliers = async (req, res) => {
  try {
    const includeInactive = req.query?.includeInactive === "true";
    return res.json({
      suppliers: await wholesaleSuppliers.listWholesaleSuppliers({
        includeInactive,
      }),
    });
  } catch (error) {
    return sendError(res, error, "No se pudieron listar los proveedores mayoristas");
  }
};

// POST /api/admin/wholesale-suppliers  (alta de un mayorista)
const createWholesaleSupplier = async (req, res) => {
  try {
    const supplier = await wholesaleSuppliers.createWholesaleSupplier({
      name: req.body?.name,
    });
    return res.status(201).json(supplier);
  } catch (error) {
    return sendError(res, error, "No se pudo crear el proveedor mayorista");
  }
};

module.exports = {
  list,
  detail,
  listAdmin,
  listUnpublished,
  detailAdmin,
  create,
  update,
  visibility,
  bulk,
  setImages,
  restoreImages,
  restoreSync,
  listSuppliers,
  listWholesaleSuppliers,
  createWholesaleSupplier,
};