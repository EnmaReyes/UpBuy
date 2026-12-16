"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import { SafeImage } from "@/components/shared/SafeImage";
import ParticleButton from "@/components/kokonutui/particle-button";
import { normalizeImageUrl } from "@/lib/image-url";
import {
  createAdminProduct,
  createAdminWholesaleSupplier,
} from "@/services/admin/catalog.actions";
import { ApiError } from "@/services/api/client";
import {
  calcularDescuentoPorcentaje,
  preciosParaDescuento,
} from "@/lib/discount";
import { isSupportedVideoUrl, parseVideoUrl } from "@/lib/video";
import type {
  AdminCategory,
  AdminCatalogSupplierOption,
  AdminProductCreatePayload,
  AdminWholesaleSupplier,
} from "@/types/admin";

// Prefijo del SKU automatico por proveedor (mismo criterio que el backend).
const SKU_PROVIDER_PREFIX: Record<string, string> = {
  manual: "UPBUY",
  upbuy: "UPBUY",
  dropi: "DROP",
  venndelo: "VEN",
  mastershop: "MS",
};

const skuPrefixFor = (provider: string) => {
  const slug = provider.trim().toLowerCase();
  if (SKU_PROVIDER_PREFIX[slug]) return SKU_PROVIDER_PREFIX[slug];
  const clean = slug.replace(/[^a-z0-9]/g, "").toUpperCase().slice(0, 6);
  return clean || "UPBUY";
};

export function ArticuloNuevoForm({
  categories,
  suppliers,
  wholesaleSuppliers,
}: {
  categories: AdminCategory[];
  suppliers: AdminCatalogSupplierOption[];
  wholesaleSuppliers: AdminWholesaleSupplier[];
}) {
  const router = useRouter();

  // Los campos monetarios y de stock nunca aceptan negativos: el backend ya
  // los recorta a cero, aqui lo hacemos visible mientras se escribe.
  const nonNegative = (value: string) => {
    if (value.trim() === "") return "";
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) return "0";
    return value;
  };

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [compareAtPrice, setCompareAtPrice] = useState("");
  const [stock, setStock] = useState("0");
  const [status, setStatus] = useState<"draft" | "active" | "archived">("draft");
  const [active, setActive] = useState(true);
  const [destacadas, setDestacadas] = useState(false);
  const [provider, setProvider] = useState("manual");
  const [customProvider, setCustomProvider] = useState("");
  // ID con el que el proveedor identifica el producto (alimenta el SKU).
  const [providerSku, setProviderSku] = useState("");
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [images, setImages] = useState<string[]>([]);
  const [imageUrl, setImageUrl] = useState("");
  const [promotionVideos, setPromotionVideos] = useState<string[]>([]);
  const [videoUrl, setVideoUrl] = useState("");
  const [sizes, setSizes] = useState<string[]>([]);
  const [sizeInput, setSizeInput] = useState("");
  const [colors, setColors] = useState<string[]>([]);
  const [colorInput, setColorInput] = useState("");
  // Proveedor mayorista (origen fisico). Opcional.
  const [wholesaleSupplierId, setWholesaleSupplierId] = useState("");
  const [wholesaleOptions, setWholesaleOptions] =
    useState<AdminWholesaleSupplier[]>(wholesaleSuppliers);
  const [newWholesale, setNewWholesale] = useState("");
  const [creatingWholesale, setCreatingWholesale] = useState(false);
  const [wholesaleError, setWholesaleError] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);

  const numericPrice = price === "" ? null : Number(price);
  const numericCompareAtPrice =
    compareAtPrice === "" ? null : Number(compareAtPrice);
  const { precioOriginal, precioDescuento } = preciosParaDescuento(
    numericPrice,
    numericCompareAtPrice,
  );
  const discountPercent = calcularDescuentoPorcentaje(
    precioOriginal,
    precioDescuento,
  );

  // Vista previa del SKU: el backend lo deriva del proveedor y su ID
  // (DROP-2165090) o de la secuencia UPBUY-###. Es solo informativa.
  const selectedSupplier = suppliers.find((item) => item.id === provider);
  const effectiveProvider =
    provider === "otro"
      ? customProvider
      : selectedSupplier?.slug ?? (provider === "manual" ? "manual" : provider);
  const providerSkuPreview = providerSku
    .trim()
    .replace(/\s+/g, "")
    .replace(/[^A-Za-z0-9._-]/g, "")
    .toUpperCase();
  const skuPreview = (() => {
    const prefix = skuPrefixFor(effectiveProvider);
    if (providerSkuPreview && prefix !== "UPBUY") {
      return `${prefix}-${providerSkuPreview}`;
    }
    return "UPBUY-###";
  })();

  const addImage = () => {
    const raw = imageUrl.trim();
    if (!raw) return;
    if (images.length >= 8) {
      setError("El maximo es 8 imagenes por producto.");
      return;
    }
    let url: string | null = null;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== "https:") throw new Error();
      url = normalizeImageUrl(raw);
      if (!url || new URL(url).protocol !== "https:") throw new Error();
    } catch {
      setError("Cada imagen necesita una URL valida (https).");
      return;
    }
    if (images.includes(url)) {
      setError("Esa imagen ya esta en la lista.");
      return;
    }
    setError(null);
    setImages((prev) => [...prev, url]);
    setImageUrl("");
  };

  const removeImage = (idx: number) => {
    setImages((prev) => prev.filter((_, i) => i !== idx));
  };

  const addVideo = () => {
    const url = videoUrl.trim();
    if (!url) return;
    if (promotionVideos.length >= 5) {
      setError("El maximo es 5 videos por producto.");
      return;
    }
    if (!isSupportedVideoUrl(url)) {
      setError("Cada video necesita un enlace https de Google Drive o YouTube.");
      return;
    }
    if (promotionVideos.includes(url)) {
      setError("Ese video ya esta en la lista.");
      return;
    }
    setError(null);
    setPromotionVideos((prev) => [...prev, url]);
    setVideoUrl("");
  };

  const removeVideo = (idx: number) => {
    setPromotionVideos((prev) => prev.filter((_, i) => i !== idx));
  };

  const toggleCategory = (id: string) => {
    setCategoryIds((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id],
    );
  };

  // Comparacion de duplicados sin tildes ni mayusculas; se conserva el texto original.
  const dedupeKey = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();

  const addSize = () => {
    const value = sizeInput.trim();
    if (!value) return;
    if (value.length > 40) {
      setError("Cada talla admite hasta 40 caracteres.");
      return;
    }
    if (sizes.some((s) => dedupeKey(s) === dedupeKey(value))) {
      setError("Esa talla ya está agregada.");
      return;
    }
    if (sizes.length >= 50) {
      setError("El maximo es 50 tallas.");
      return;
    }
    setError(null);
    setSizes((prev) => [...prev, value]);
    setSizeInput("");
  };

  const removeSize = (idx: number) => {
    setSizes((prev) => prev.filter((_, i) => i !== idx));
  };

  const addColor = () => {
    const value = colorInput.trim();
    if (!value) return;
    if (value.length > 40) {
      setError("Cada color admite hasta 40 caracteres.");
      return;
    }
    if (colors.some((c) => dedupeKey(c) === dedupeKey(value))) {
      setError("Ese color ya está agregado.");
      return;
    }
    if (colors.length >= 50) {
      setError("El maximo es 50 colores.");
      return;
    }
    setError(null);
    setColors((prev) => [...prev, value]);
    setColorInput("");
  };

  const removeColor = (idx: number) => {
    setColors((prev) => prev.filter((_, i) => i !== idx));
  };

  // Alta rapida de proveedor mayorista desde el formulario: se crea y queda
  // seleccionado para este producto.
  const createWholesale = async () => {
    const name = newWholesale.trim();
    if (!name) return;
    setCreatingWholesale(true);
    setWholesaleError(null);
    try {
      const created = await createAdminWholesaleSupplier({ name });
      setWholesaleOptions((prev) =>
        prev.some((item) => item.id === created.id)
          ? prev
          : [...prev, created].sort((a, b) => a.name.localeCompare(b.name)),
      );
      setWholesaleSupplierId(created.id);
      setNewWholesale("");
    } catch (err) {
      setWholesaleError(
        err instanceof ApiError
          ? err.message
          : "No se pudo crear el proveedor mayorista.",
      );
    } finally {
      setCreatingWholesale(false);
    }
  };

  const submit = async () => {
    setError(null);
    if (!name.trim() || price === "") {
      setError("El nombre y el precio son obligatorios.");
      return;
    }
    if (price.trim() === "" || !Number.isFinite(Number(price)) || Number(price) < 0) {
      setError("El precio debe ser un número válido no negativo.");
      return;
    }
    if (
      compareAtPrice !== "" &&
      (!Number.isFinite(Number(compareAtPrice)) || Number(compareAtPrice) < 0)
    ) {
      setError("El precio de descuento debe ser un número válido no negativo.");
      return;
    }

    let providerFinal = "manual";
    let supplierId: string | undefined;
    if (provider === "otro") {
      providerFinal = customProvider.trim().toLowerCase();
      if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(providerFinal)) {
        setError("Escribe un slug de proveedor válido (letras, números, - o _).");
        return;
      }
    } else if (provider !== "manual") {
      const selected = suppliers.find((item) => item.id === provider);
      if (!selected) {
        setError("El proveedor seleccionado ya no está disponible.");
        return;
      }
      providerFinal = selected.slug;
      supplierId = selected.id;
    }

    const payload: AdminProductCreatePayload = {
      name: name.trim(),
      description: description.trim() || null,
      price: Number(price),
      cost: cost === "" ? undefined : Number(cost),
      compareAtPrice: compareAtPrice === "" ? null : Number(compareAtPrice),
      stock: stock === "" ? 0 : Number(stock),
      active,
      status,
      provider: providerFinal,
      supplierId,
      wholesaleSupplierId: wholesaleSupplierId || null,
      providerSku: providerSku.trim() || null,
      sizes,
      colors,
      destacadas,
      images,
      promotionVideos,
      categoryIds,
    };

    try {
      await createAdminProduct(payload);
      router.push("/admin/catalogo");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "No se pudo crear el producto. Inténtalo de nuevo.",
      );
      throw err;
    }
  };

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(e) => e.preventDefault()}
    >
      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-terracotta/30 bg-terracotta/5 p-4 text-sm text-terracotta-deep"
        >
          {error}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5 text-sm font-medium text-carbon">
          SKU automático
          <output className="flex h-10 items-center rounded-lg border border-coffee/30 bg-muted px-3 font-mono text-sm text-coffee-deep">
            {skuPreview}
          </output>
          <span className="text-xs font-normal text-coffee-deep">
            Se genera con el proveedor + su ID, o con la secuencia UPBUY-###.
          </span>
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-carbon">
          Nombre *
          <input
            className="h-10 rounded-lg border border-coffee/30 px-3"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-carbon sm:col-span-2">
          Descripción
          <textarea
            className="min-h-[80px] rounded-lg border border-coffee/30 px-3 py-2"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-carbon">
          Precio *
          <input
            type="number"
            min={0}
            className="h-10 rounded-lg border border-coffee/30 px-3"
            value={price}
            onChange={(e) => setPrice(nonNegative(e.target.value))}
            required
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-carbon">
          Costo del proveedor
          <input
            type="number"
            min={0}
            className="h-10 rounded-lg border border-coffee/30 px-3"
            value={cost}
            onChange={(e) => setCost(nonNegative(e.target.value))}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-carbon">
          Precio para Descuento
          <input
            type="number"
            min={0}
            className="h-10 rounded-lg border border-coffee/30 px-3"
            value={compareAtPrice}
            onChange={(e) => setCompareAtPrice(nonNegative(e.target.value))}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-carbon">
          Stock
          <input
            type="number"
            min={0}
            className="h-10 rounded-lg border border-coffee/30 px-3"
            value={stock}
            onChange={(e) => setStock(nonNegative(e.target.value))}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-carbon">
          Estado
          <select
            className="h-10 rounded-lg border border-coffee/30 px-3"
            value={status}
            onChange={(e) =>
              setStatus(e.target.value as "draft" | "active" | "archived")
            }
          >
            <option value="draft">Borrador</option>
            <option value="active">Activo</option>
            <option value="archived">Archivado</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-carbon">
          Proveedor
          <select
            className="h-10 rounded-lg border border-coffee/30 px-3"
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
          >
            <option value="manual">Manual (propio de UPBUY)</option>
            {suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name}
              </option>
            ))}
            <option value="otro">Otro proveedor...</option>
          </select>
        </label>
        {provider === "otro" ? (
          <label className="flex flex-col gap-1.5 text-sm font-medium text-carbon">
            Nombre del proveedor
            <input
              className="h-10 rounded-lg border border-coffee/30 px-3"
              value={customProvider}
              onChange={(e) => setCustomProvider(e.target.value)}
              placeholder="slug del proveedor"
              required
            />
          </label>
        ) : null}
        {provider !== "manual" ? (
          <>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-carbon">
              SKU del proveedor
              <input
                className="h-10 rounded-lg border border-coffee/30 px-3"
                value={providerSku}
                onChange={(e) => setProviderSku(e.target.value)}
                placeholder="Ej. DROP-123"
                maxLength={100}
              />
              <span className="text-xs font-normal text-coffee-deep">
                Código con el que el proveedor identifica el producto. Se usa para
                generar el SKU (p. ej. DROP-2165090).
              </span>
            </label>
          </>
        ) : null}
        <div className="flex flex-col gap-1.5 text-sm font-medium text-carbon sm:col-span-2">
          <label htmlFor="wholesale-supplier">Proveedor mayorista</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <select
              id="wholesale-supplier"
              className="h-10 flex-1 rounded-lg border border-coffee/30 px-3"
              value={wholesaleSupplierId}
              onChange={(e) => setWholesaleSupplierId(e.target.value)}
            >
              <option value="">Sin asignar</option>
              {wholesaleOptions.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>
            <div className="flex flex-1 gap-2">
              <input
                className="h-10 flex-1 rounded-lg border border-coffee/30 px-3"
                value={newWholesale}
                onChange={(e) => {
                  setNewWholesale(e.target.value);
                  setWholesaleError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    createWholesale();
                  }
                }}
                placeholder="Nuevo mayorista"
                maxLength={120}
                aria-label="Nombre del nuevo proveedor mayorista"
              />
              <button
                type="button"
                onClick={createWholesale}
                disabled={creatingWholesale || !newWholesale.trim()}
                className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg bg-carbon px-3 text-cream disabled:opacity-50"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {creatingWholesale ? "Añadiendo…" : "Añadir"}
              </button>
            </div>
          </div>
          <span className="text-xs font-normal text-coffee-deep">
            Agrupa el producto con los del mismo origen para recomendarlos en el
            carrito.
          </span>
          {wholesaleError ? (
            <span role="alert" className="text-xs text-terracotta-deep">
              {wholesaleError}
            </span>
          ) : null}
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-carbon">
          Descuento % calculado
          <output className="h-10 rounded-lg border border-coffee/30 bg-muted px-3 tabular-nums text-muted-foreground" aria-live="polite">
            {discountPercent}%
          </output>
        </label>
      </div>

      <fieldset className="flex flex-col gap-4 rounded-xl border border-coffee/20 p-4">
        <legend className="px-1 text-sm font-semibold text-carbon">Variables</legend>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-carbon">Tallas</span>
          <div className="flex gap-2">
            <input
              className="h-10 flex-1 rounded-lg border border-coffee/30 px-3"
              value={sizeInput}
              onChange={(e) => setSizeInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addSize();
                }
              }}
              placeholder="S, M, L, XL, 36, 38…"
              maxLength={40}
              aria-label="Nueva talla"
            />
            <button
              type="button"
              onClick={addSize}
              className="inline-flex h-10 items-center gap-1 rounded-lg bg-carbon px-3 text-cream"
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> Agregar
            </button>
          </div>
          <p className="text-xs text-coffee-deep">
            Si agregas tallas, el cliente deberá elegir una antes de comprar.
          </p>
          <ul className="flex flex-wrap gap-2">
            {sizes.map((s, i) => (
              <li
                key={`${s}-${i}`}
                className="inline-flex items-center gap-1 rounded-full border border-coffee/30 px-3 py-1 text-xs text-carbon"
              >
                {s}
                <button
                  type="button"
                  onClick={() => removeSize(i)}
                  aria-label={`Eliminar talla ${s}`}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full text-coffee-deep transition-colors hover:bg-terracotta/10 hover:text-terracotta focus-visible:ring-2 focus-visible:ring-terracotta focus-visible:outline-none"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-carbon">Colores</span>
          <div className="flex gap-2">
            <input
              className="h-10 flex-1 rounded-lg border border-coffee/30 px-3"
              value={colorInput}
              onChange={(e) => setColorInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addColor();
                }
              }}
              placeholder="Negro, blanco, verde oliva…"
              maxLength={40}
              aria-label="Nuevo color"
            />
            <button
              type="button"
              onClick={addColor}
              className="inline-flex h-10 items-center gap-1 rounded-lg bg-carbon px-3 text-cream"
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> Agregar
            </button>
          </div>
          <p className="text-xs text-coffee-deep">
            Si agregas colores, el cliente deberá elegir uno antes de comprar.
          </p>
          <ul className="flex flex-wrap gap-2">
            {colors.map((c, i) => (
              <li
                key={`${c}-${i}`}
                className="inline-flex items-center gap-1 rounded-full border border-coffee/30 px-3 py-1 text-xs text-carbon"
              >
                {c}
                <button
                  type="button"
                  onClick={() => removeColor(i)}
                  aria-label={`Eliminar color ${c}`}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full text-coffee-deep transition-colors hover:bg-terracotta/10 hover:text-terracotta focus-visible:ring-2 focus-visible:ring-terracotta focus-visible:outline-none"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </fieldset>

      <div className="flex flex-wrap gap-4">
        <label className="inline-flex items-center gap-2 text-sm text-carbon">
          <input
            type="checkbox"
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
          />
          Activo
        </label>
        <label className="inline-flex items-center gap-2 text-sm text-carbon">
          <input
            type="checkbox"
            checked={destacadas}
            onChange={(e) => setDestacadas(e.target.checked)}
          />
          Destacado
        </label>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-carbon">Categorías</span>
        <div className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => toggleCategory(c.id)}
              className={`rounded-full border px-3 py-1 text-xs ${
                categoryIds.includes(c.id)
                  ? "border-terracotta bg-terracotta text-cream"
                  : "border-coffee/30 text-carbon"
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-carbon">Imágenes (URLs)</span>
        <div className="flex gap-2">
          <input
            className="h-10 flex-1 rounded-lg border border-coffee/30 px-3"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="https://..."
          />
          <button
            type="button"
            onClick={addImage}
            className="inline-flex h-10 items-center gap-1 rounded-lg bg-carbon px-3 text-cream"
          >
            <Plus className="h-4 w-4" /> Agregar
          </button>
        </div>
        <ul className="flex flex-col gap-1">
          {images.map((u, i) => (
            <li
              key={`${u}-${i}`}
              className="flex items-center gap-3 rounded-lg border border-coffee/20 px-3 py-2"
            >
              <SafeImage
                src={u}
                alt={`Vista previa de la imagen ${i + 1}`}
                className="h-16 w-16 shrink-0 rounded-md border border-coffee/15 object-cover"
                fallback={
                  <span className="h-16 w-16 shrink-0 rounded-md border border-coffee/15 bg-muted" />
                }
              />
              <span className="min-w-0 flex-1 truncate text-xs text-coffee-deep">
                {u}
              </span>
              <button
                type="button"
                onClick={() => removeImage(i)}
                aria-label={`Eliminar imagen ${i + 1}`}
                className="inline-flex h-11 w-11 items-center justify-center rounded-md text-coffee-deep transition-colors hover:bg-terracotta/10 hover:text-terracotta focus-visible:ring-2 focus-visible:ring-terracotta focus-visible:outline-none"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-carbon">Material de promoción (videos, URLs)</span>
        <div className="flex gap-2">
          <input
            className="h-10 flex-1 rounded-lg border border-coffee/30 px-3"
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            placeholder="https://drive.google.com/... o https://youtube.com/..."
          />
          <button
            type="button"
            onClick={addVideo}
            className="inline-flex h-10 items-center gap-1 rounded-lg bg-carbon px-3 text-cream"
          >
            <Plus className="h-4 w-4" /> Agregar
          </button>
        </div>
        <p className="text-xs text-coffee-deep">
          Acepta enlaces https de Google Drive y YouTube. Máximo 5 videos.
        </p>
        <ul className="flex flex-col gap-2">
          {promotionVideos.map((u, i) => {
            const video = parseVideoUrl(u);
            return (
              <li
                key={`${u}-${i}`}
                className="flex flex-col gap-2 rounded-lg border border-coffee/20 p-3"
              >
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate text-xs text-coffee-deep">{u}</span>
                  <button
                    type="button"
                    onClick={() => removeVideo(i)}
                    aria-label={`Eliminar video ${i + 1}`}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-md text-coffee-deep transition-colors hover:bg-terracotta/10 hover:text-terracotta focus-visible:ring-2 focus-visible:ring-terracotta focus-visible:outline-none"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                {video ? (
                  <div
                    className={`overflow-hidden rounded-md border border-coffee/15 ${
                      video.ratio === 9 / 16 ? "aspect-[9/16] w-40" : "aspect-video w-full"
                    }`}
                  >
                    <iframe
                      src={video.embedUrl}
                      title={`Vista previa del video ${i + 1}`}
                      loading="lazy"
                      className="h-full w-full"
                      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                    />
                  </div>
                ) : (
                  <p className="text-xs text-terracotta-deep">
                    Enlace de video no soportado.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      <div className="flex justify-end">
        <ParticleButton
          type="button"
          onClick={submit}
          pendingLabel="Guardando"
          successLabel="Guardado"
          errorLabel="Reintentar"
        >
          Guardar producto
        </ParticleButton>
      </div>
    </form>
  );
}
