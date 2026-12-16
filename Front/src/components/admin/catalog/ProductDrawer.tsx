"use client";

import { useMemo, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowDown,
  ArrowUp,
  CircleAlert,
  Eye,
  EyeOff,
  ImageOff,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  X,
} from "lucide-react";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import { SafeImage } from "@/components/shared/SafeImage";
import { StepUpDialog } from "@/components/admin/StepUpDialog";
import { useAdminAction } from "@/components/admin/orders/useAdminAction";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { formatPrice } from "@/lib/format";
import { normalizeImageUrl } from "@/lib/image-url";
import {
  calcularDescuentoPorcentaje,
  preciosParaDescuento,
} from "@/lib/discount";
import { isSupportedVideoUrl, parseVideoUrl } from "@/lib/video";
import { ApiError } from "@/services/api/client";
import {
  createAdminCategory,
  createAdminWholesaleSupplier,
  restoreAdminProductImages,
  setAdminProductImages,
  setAdminProductVisibility,
  updateAdminProduct,
} from "@/services/admin/catalog.actions";
import type {
  AdminCategory,
  AdminProduct,
  AdminWholesaleSupplier,
} from "@/types/admin";
import { cn } from "@/lib/utils";

// Ficha de edicion del producto. Se abre en un panel lateral (drawer) y
// conserva la curva de animacion del resto del panel. El precio, el stock y la
// ficha son de UPBUY (en productos propios); los datos del proveedor son de solo
// lectura: la sincronizacion los actualiza y UPBUY nunca los pisa a mano.

type FormState = {
  name: string;
  description: string;
  price: string;
  compareAtPrice: string;
  stock: string;
  featured: boolean;
  categoryIds: string[];
  sizes: string[];
  colors: string[];
  wholesaleSupplierId: string;
};

const fieldClass =
  "h-11 w-full rounded-lg border border-border bg-background px-3 text-sm text-carbon placeholder:text-muted-foreground focus-visible:border-terracotta focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60";

const labelClass =
  "text-[11px] font-semibold tracking-[0.12em] text-coffee-deep uppercase";

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

function initialForm(product: AdminProduct): FormState {
  return {
    name: product.name ?? "",
    description: product.description ?? "",
    price: String(product.price ?? ""),
    compareAtPrice:
      product.compareAtPrice === null || product.compareAtPrice === undefined
        ? ""
        : String(product.compareAtPrice),
    stock: String(product.stock ?? 0),
    featured: Boolean(product.destacadas),
    categoryIds: product.categories.map((category) => category.id),
    sizes: product.sizes ?? [],
    colors: product.colors ?? [],
    wholesaleSupplierId: product.wholesaleSupplierId ?? "",
  };
}

function initialImages(product: AdminProduct): string[] {
  const gallery = [...(product.gallery ?? [])]
    .sort((a, b) => a.position - b.position)
    .map((image) => image.url);
  const list = gallery.length > 0 ? gallery : (product.images ?? []);
  const normalized = list
    .map((url) => normalizeImageUrl(url))
    .filter((url): url is string => Boolean(url));
  return [...new Set(normalized)];
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

export function ProductDrawer({
  product,
  categories,
  wholesaleSuppliers,
  canWrite,
  onClose,
  onSaved,
}: {
  product: AdminProduct;
  categories: AdminCategory[];
  wholesaleSuppliers: AdminWholesaleSupplier[];
  canWrite: boolean;
  onClose: () => void;
  onSaved: (product: AdminProduct, message: string) => void;
}) {
  const [form, setForm] = useState<FormState>(() => initialForm(product));
  const [categoryOptions, setCategoryOptions] =
    useState<AdminCategory[]>(categories);
  const [newCategory, setNewCategory] = useState("");
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [wholesaleOptions, setWholesaleOptions] =
    useState<AdminWholesaleSupplier[]>(wholesaleSuppliers);
  const [newWholesale, setNewWholesale] = useState("");
  const [creatingWholesale, setCreatingWholesale] = useState(false);
  const [wholesaleError, setWholesaleError] = useState<string | null>(null);
  const originalImages = useMemo(() => initialImages(product), [product]);
  const [images, setImages] = useState<string[]>(originalImages);
  const [newImage, setNewImage] = useState("");
  const [promotionVideos, setPromotionVideos] = useState<string[]>(
    product.promotionVideos ?? [],
  );
  const [newVideo, setNewVideo] = useState("");
  const [videoError, setVideoError] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [sizeInput, setSizeInput] = useState("");
  const [colorInput, setColorInput] = useState("");
  const [variableError, setVariableError] = useState<string | null>(null);

  // La accion del editor (guardar, visibilidad, restaurar imagenes) pasa por el
  // hook canonico: detecta el step-up, guarda la accion pendiente y la repite
  // tras validar el codigo. `busy` y `error` son los unicos del editor.
  const {
    busy,
    error,
    setError,
    stepUpOpen,
    setStepUpOpen,
    run,
    retry,
  } = useAdminAction();

  // Mientras el step-up esta abierto la ficha deja de ser modal para que el
  // dialogo reciba el foco; aun asi se bloquean sus acciones.
  const locked = busy || stepUpOpen;

  useBodyScrollLock(true);

  const visible = product.status === "active" && product.active;
  // El stock de un producto de proveedor lo mueve la sincronización; el backend
  // responde 422 si se intenta editar, así que aquí solo se muestra.
  const isSupplierProduct = Boolean(product.supplierProductId);
  const priceValue = Number(form.price);
  const compareAtPriceValue = form.compareAtPrice.trim()
    ? Number(form.compareAtPrice)
    : null;
  const { precioOriginal, precioDescuento } = preciosParaDescuento(
    priceValue,
    compareAtPriceValue,
  );
  // No se permite escribir el porcentaje: sale de los dos precios validados.
  const discountValue = calcularDescuentoPorcentaje(
    precioOriginal,
    precioDescuento,
  );
  const finalPrice = Number.isFinite(priceValue) ? precioDescuento : 0;
  const cost = product.cost === null ? null : Number(product.cost);
  const margin =
    cost !== null && cost >= 0 && finalPrice > 0
      ? ((finalPrice - cost) / finalPrice) * 100
      : null;
  const imagesDirty =
    images.length !== originalImages.length ||
    images.some((url, index) => url !== originalImages[index]);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  // El stock nunca admite negativos: mientras se escribe se recorta a cero.
  const updateStock = (value: string) => {
    if (value.trim() === "") {
      update("stock", "");
      return;
    }
    const parsed = Number(value);
    update("stock", !Number.isFinite(parsed) || parsed < 0 ? "0" : value);
  };

  const toggleCategory = (id: string) =>
    setForm((current) => ({
      ...current,
      categoryIds: current.categoryIds.includes(id)
        ? current.categoryIds.filter((item) => item !== id)
        : [...current.categoryIds, id],
    }));

  // Alta rapida de categoria desde la ficha: se crea y queda asignada al
  // producto. Un producto puede tener varias categorias a la vez.
  const createCategory = async () => {
    const name = newCategory.trim();
    if (!name || !canWrite) return;

    setCreatingCategory(true);
    setCategoryError(null);
    try {
      const created = await createAdminCategory({ name });
      setCategoryOptions((current) =>
        current.some((category) => category.id === created.id)
          ? current
          : [...current, created],
      );
      setForm((current) => ({
        ...current,
        categoryIds: current.categoryIds.includes(created.id)
          ? current.categoryIds
          : [...current.categoryIds, created.id],
      }));
      setNewCategory("");
    } catch (caught) {
      setCategoryError(
        errorMessage(caught, "No se pudo crear la categoría."),
      );
    } finally {
      setCreatingCategory(false);
    }
  };

  // Alta rapida de proveedor mayorista desde la ficha del producto.
  const createWholesale = async () => {
    const name = newWholesale.trim();
    if (!name || !canWrite) return;

    setCreatingWholesale(true);
    setWholesaleError(null);
    try {
      const created = await createAdminWholesaleSupplier({ name });
      setWholesaleOptions((current) =>
        current.some((supplier) => supplier.id === created.id)
          ? current
          : [...current, created].sort((a, b) => a.name.localeCompare(b.name)),
      );
      update("wholesaleSupplierId", created.id);
      setNewWholesale("");
    } catch (caught) {
      setWholesaleError(
        errorMessage(caught, "No se pudo crear el proveedor mayorista."),
      );
    } finally {
      setCreatingWholesale(false);
    }
  };

  const addImage = () => {
    const raw = newImage.trim();
    if (!raw) return;
    if (!/^https:\/\//i.test(raw)) {
      setImageError("La imagen debe usar una URL https.");
      return;
    }
    const url = normalizeImageUrl(raw);
    if (!url) {
      setImageError("La imagen debe usar una URL https.");
      return;
    }
    if (images.includes(url)) {
      setImageError("Esa URL ya está en la galería.");
      return;
    }
    if (images.length >= 8) {
      setImageError("Máximo 8 imágenes por producto.");
      return;
    }
    setImages((current) => [...current, url]);
    setNewImage("");
    setImageError(null);
  };

  const moveImage = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= images.length) return;
    setImages((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const moveVideo = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= promotionVideos.length) return;
    setPromotionVideos((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  // Dedupe sin tildes ni mayusculas: evita "M" y "m", o "Azul" y "azul".
  const dedupeKey = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();

  const addVariable = (kind: "sizes" | "colors", raw: string) => {
    const value = raw.trim();
    if (!value) return false;
    const singular = kind === "sizes" ? "talla" : "color";
    const plural = kind === "sizes" ? "tallas" : "colores";
    if (value.length > 40) {
      setVariableError(`Cada ${singular} admite hasta 40 caracteres.`);
      return false;
    }
    if (form[kind].some((item) => dedupeKey(item) === dedupeKey(value))) {
      setVariableError(
        `${kind === "sizes" ? "Esa talla" : "Ese color"} ya está en la lista.`,
      );
      return false;
    }
    if (form[kind].length >= 50) {
      setVariableError(`El máximo es 50 ${plural}.`);
      return false;
    }
    setVariableError(null);
    setForm((current) => ({ ...current, [kind]: [...current[kind], value] }));
    return true;
  };

  const submitSize = () => {
    if (addVariable("sizes", sizeInput)) setSizeInput("");
  };

  const submitColor = () => {
    if (addVariable("colors", colorInput)) setColorInput("");
  };

  const removeVariable = (kind: "sizes" | "colors", index: number) =>
    setForm((current) => ({
      ...current,
      [kind]: current[kind].filter((_, i) => i !== index),
    }));

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canWrite) return;

    setError(null);
    const name = form.name.trim();
    if (!name) {
      setError("El nombre es obligatorio.");
      return;
    }
    if (!form.price.trim() || !Number.isFinite(priceValue) || priceValue < 0) {
      setError("El precio debe ser un número mayor o igual a cero.");
      return;
    }

    let compareAtPrice: number | null = null;
    if (form.compareAtPrice.trim()) {
      compareAtPrice = Number(form.compareAtPrice);
      if (!Number.isFinite(compareAtPrice) || compareAtPrice < 0) {
        setError("El precio anterior debe ser un número válido.");
        return;
      }
    }

    // El stock solo se edita en productos propios; en los de proveedor lo mueve
    // la sincronización y el backend rechazaría el cambio.
    let stock: number | undefined;
    if (!isSupplierProduct) {
      const parsedStock = Number(form.stock);
      if (
        !form.stock.trim() ||
        !Number.isFinite(parsedStock) ||
        parsedStock < 0
      ) {
        setError("El stock debe ser un número entero mayor o igual a cero.");
        return;
      }
      stock = Math.trunc(parsedStock);
    }

    await run(async () => {
      let updated = await updateAdminProduct(product.id, {
        name,
        description: form.description.trim() || null,
        price: Math.round(priceValue),
        compareAtPrice:
          compareAtPrice === null ? null : Math.round(compareAtPrice),
        stock,
        destacadas: form.featured,
        categoryIds: form.categoryIds,
        sizes: form.sizes,
        colors: form.colors,
        promotionVideos,
        wholesaleSupplierId: form.wholesaleSupplierId || null,
      });

      if (imagesDirty) {
        updated = await setAdminProductImages(product.id, images);
      }

      onSaved(updated, "Cambios guardados.");
      onClose();
    }).catch(() => {
      // `run` ya dejo el mensaje en `error`; el formulario sigue intacto.
    });
  };

  const changeVisibility = async (nextVisible: boolean) => {
    if (!canWrite) return;

    await run(async () => {
      const updated = await setAdminProductVisibility(product.id, nextVisible);
      onSaved(
        updated,
        nextVisible
          ? "Producto visible en la tienda."
          : "Producto oculto. Se puede volver a mostrar cuando quieras.",
      );
      onClose();
    }).catch(() => {
      // `run` ya dejo el mensaje en `error`.
    });
  };

  const restoreImages = async () => {
    if (!canWrite) return;

    await run(async () => {
      const updated = await restoreAdminProductImages(product.id);
      onSaved(updated, "Imágenes restauradas desde el proveedor.");
      onClose();
    }).catch(() => {
      // `run` ya dejo el mensaje en `error`.
    });
  };

  return (
    <>
      <Drawer
        open
        onOpenChange={(open) => {
          if (!open && !locked) onClose();
        }}
        modal={!stepUpOpen}
        disablePointerDismissal={stepUpOpen}
        swipeDirection="right"
      >
        <DrawerContent className="bg-card text-carbon max-sm:h-dvh! max-sm:rounded-none! max-sm:border-l-0! data-[swipe-axis=x]:[--drawer-content-width:100%] data-[swipe-axis=x]:sm:[--drawer-content-width:65vw]">
          <div className="flex h-full min-h-0 flex-col">
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-4 py-3 sm:px-5 sm:py-4">
              <div className="min-w-0">
                <DrawerTitle className="truncate font-heading text-base font-semibold text-carbon sm:text-lg">
                  {product.name}
                </DrawerTitle>
                <DrawerDescription className="mt-0.5 truncate text-xs text-coffee-deep">
                  {product.sku} · {product.provider ?? "Sin proveedor"}
                </DrawerDescription>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={locked}
                aria-label="Cerrar ficha"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-coffee-deep transition-colors hover:bg-muted hover:text-carbon focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
              >
                <X aria-hidden="true" className="h-5 w-5" />
              </button>
            </div>

            <motion.div
              animate={{ opacity: 1, y: 0 }}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5"
              initial={{ opacity: 0, y: 6 }}
              transition={{ duration: 0.25, ease: EASE_OUT }}
            >
              <form
                id="product-edit-form"
                onSubmit={save}
                className="flex flex-col gap-4 sm:gap-5"
              >
                <section className="flex flex-col gap-3" aria-labelledby="edit-basics">
                  <h3
                    id="edit-basics"
                    className="font-heading text-sm font-semibold text-carbon"
                  >
                    Datos de la ficha
                  </h3>

                  <div>
                    <label htmlFor="product-name" className={labelClass}>
                      Nombre
                    </label>
                    <input
                      id="product-name"
                      value={form.name}
                      onChange={(event) => update("name", event.target.value)}
                      maxLength={255}
                      disabled={!canWrite || locked}
                      className={`${fieldClass} mt-1`}
                    />
                  </div>

                  <div>
                    <label htmlFor="product-description" className={labelClass}>
                      Descripción
                    </label>
                    <textarea
                      id="product-description"
                      value={form.description}
                      onChange={(event) =>
                        update("description", event.target.value)
                      }
                      rows={4}
                      disabled={!canWrite || locked}
                      className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-carbon placeholder:text-muted-foreground focus-visible:border-terracotta focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="product-price" className={labelClass}>
                        Precio de venta
                      </label>
                      <input
                        id="product-price"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={1}
                        value={form.price}
                        onChange={(event) =>
                          update("price", event.target.value)
                        }
                        disabled={!canWrite || locked}
                        className={`${fieldClass} mt-1 tabular-nums`}
                      />
                    </div>
                    <div>
                      <label htmlFor="product-compare" className={labelClass}>
                        Precio anterior
                      </label>
                      <input
                        id="product-compare"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={1}
                        value={form.compareAtPrice}
                        onChange={(event) =>
                          update("compareAtPrice", event.target.value)
                        }
                        disabled={!canWrite || locked}
                        className={`${fieldClass} mt-1 tabular-nums`}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="product-discount" className={labelClass}>
                        Descuento (%) calculado
                      </label>
                      <output
                        id="product-discount"
                        className={`${fieldClass} mt-1 block bg-muted text-muted-foreground tabular-nums`}
                        aria-live="polite"
                      >
                        {discountValue}%
                      </output>
                    </div>
                    <div className="flex items-end">
                      <label className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-3 text-sm text-carbon has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
                        <input
                          type="checkbox"
                          checked={form.featured}
                          onChange={(event) =>
                            update("featured", event.target.checked)
                          }
                          disabled={!canWrite || locked}
                          className="h-4 w-4 accent-terracotta"
                        />
                        <Star aria-hidden="true" className="h-4 w-4 text-terracotta" />
                        Destacado
                      </label>
                    </div>
                  </div>
                  <p className="text-[11px] text-coffee-deep">
                    Precio final en la tienda:{" "}
                    <span className="font-semibold text-carbon tabular-nums">
                      {formatPrice(finalPrice)}
                    </span>
                    {discountValue > 0 ? ` (${discountValue}% de descuento)` : ""}
                  </p>

                  {!isSupplierProduct ? (
                    <div>
                      <label htmlFor="product-stock" className={labelClass}>
                        Stock
                      </label>
                      <input
                        id="product-stock"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={1}
                        value={form.stock}
                        onChange={(event) => updateStock(event.target.value)}
                        disabled={!canWrite || locked}
                        className={`${fieldClass} mt-1 tabular-nums`}
                      />
                      <p className="mt-1 text-[11px] text-coffee-deep">
                        Unidades disponibles. Ajústalo cuando quieras; al llegar
                        a cero la tienda lo marca como agotado.
                      </p>
                    </div>
                  ) : null}
                </section>

                <section
                  className="rounded-xl border border-border bg-muted/40 p-3"
                  aria-labelledby="edit-metrics"
                >
                  <h3
                    id="edit-metrics"
                    className="flex items-center gap-1.5 font-heading text-sm font-semibold text-carbon"
                  >
                    <Lock aria-hidden="true" className="h-3.5 w-3.5 text-coffee-deep" />
                    Datos del proveedor
                  </h3>
                  <dl className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                    <div>
                      <dt className="text-[11px] text-coffee-deep uppercase">
                        Costo
                      </dt>
                      <dd className="font-semibold text-carbon tabular-nums">
                        {cost === null ? "—" : formatPrice(cost)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-coffee-deep uppercase">
                        Markup
                      </dt>
                      <dd className="font-semibold text-carbon tabular-nums">
                        {product.markup === null
                          ? "—"
                          : `${product.markup}%`}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-coffee-deep uppercase">
                        Margen
                      </dt>
                      <dd className="font-semibold text-carbon tabular-nums">
                        {margin === null ? "—" : `${margin.toFixed(1)}%`}
                      </dd>
                    </div>
                    {isSupplierProduct ? (
                      <div>
                        <dt className="text-[11px] text-coffee-deep uppercase">
                          Stock
                        </dt>
                        <dd className="font-semibold text-carbon tabular-nums">
                          {product.stock}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                  {product.providerSku || product.sourceUrl ? (
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-coffee-deep">
                      {product.providerSku ? (
                        <span>
                          SKU del proveedor:{" "}
                          <span className="font-semibold text-carbon">
                            {product.providerSku}
                          </span>
                        </span>
                      ) : null}
                      {product.sourceUrl ? (
                        <a
                          href={product.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-terracotta-deep underline-offset-2 hover:underline"
                        >
                          Abrir producto original
                        </a>
                      ) : null}
                    </div>
                  ) : null}
                  <p className="mt-2 text-[11px] leading-relaxed text-coffee-deep">
                    {product.supplierProductId
                      ? "El stock y los datos del proveedor solo los actualiza la sincronización. No se editan desde UPBUY."
                      : "Producto propio: puedes ajustar el stock manualmente desde esta ficha."}
                  </p>
                </section>

                <section className="flex flex-col gap-2" aria-labelledby="edit-wholesale">
                  <h3
                    id="edit-wholesale"
                    className="font-heading text-sm font-semibold text-carbon"
                  >
                    Proveedor mayorista
                  </h3>
                  <p className="text-xs leading-relaxed text-coffee-deep">
                    Agrupa este producto con los del mismo origen físico. El
                    carrito usa esta relación para recomendar compras que no
                    dividan el envío.
                  </p>
                  <select
                    value={form.wholesaleSupplierId}
                    onChange={(event) =>
                      update("wholesaleSupplierId", event.target.value)
                    }
                    disabled={!canWrite || locked}
                    aria-label="Proveedor mayorista del producto"
                    className={fieldClass}
                  >
                    <option value="">Sin asignar</option>
                    {wholesaleOptions.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </option>
                    ))}
                  </select>

                  {canWrite ? (
                    <div className="flex gap-2">
                      <input
                        value={newWholesale}
                        onChange={(event) => {
                          setNewWholesale(event.target.value);
                          setWholesaleError(null);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            createWholesale();
                          }
                        }}
                        placeholder="Nuevo mayorista"
                        maxLength={120}
                        disabled={locked || creatingWholesale}
                        aria-label="Nombre del nuevo proveedor mayorista"
                        className={`${fieldClass} min-w-0`}
                      />
                      <button
                        type="button"
                        onClick={createWholesale}
                        disabled={
                          locked || creatingWholesale || !newWholesale.trim()
                        }
                        className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-sm font-semibold text-carbon transition-colors hover:border-carbon focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                      >
                        <Plus aria-hidden="true" className="h-4 w-4" />
                        {creatingWholesale ? "Añadiendo…" : "Añadir"}
                      </button>
                    </div>
                  ) : null}
                  {wholesaleError ? (
                    <p role="alert" className="text-xs text-terracotta-deep">
                      {wholesaleError}
                    </p>
                  ) : null}
                </section>

                <section className="flex flex-col gap-2" aria-labelledby="edit-categories">
                  <h3
                    id="edit-categories"
                    className="font-heading text-sm font-semibold text-carbon"
                  >
                    Categorías
                  </h3>
                  <p className="text-xs leading-relaxed text-coffee-deep">
                    Puedes asignar varias categorías al mismo producto.
                  </p>
                  {categoryOptions.length === 0 ? (
                    <p className="text-sm text-coffee-deep">
                      Todavía no hay categorías. Crea la primera aquí abajo.
                    </p>
                  ) : (
                    <fieldset className="grid gap-1.5 sm:grid-cols-2">
                      <legend className="sr-only">Categorías del producto</legend>
                      {categoryOptions.map((category) => (
                        <label
                          key={category.id}
                          className={cn(
                            "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                            form.categoryIds.includes(category.id)
                              ? "border-terracotta bg-terracotta/5 text-carbon"
                              : "border-border bg-background text-coffee-deep hover:border-coffee/40",
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={form.categoryIds.includes(category.id)}
                            onChange={() => toggleCategory(category.id)}
                            disabled={!canWrite || locked}
                            className="h-4 w-4 accent-terracotta"
                          />
                          <span className="truncate">{category.name}</span>
                          {!category.isActive ? (
                            <span className="ml-auto text-[10px] uppercase">
                              Inactiva
                            </span>
                          ) : null}
                        </label>
                      ))}
                    </fieldset>
                  )}

                  {canWrite ? (
                    <div className="mt-1 rounded-lg border border-dashed border-border bg-background p-3">
                      <label htmlFor="new-category" className={labelClass}>
                        Añadir categoría
                      </label>
                      <div className="mt-1 flex gap-2">
                        <input
                          id="new-category"
                          value={newCategory}
                          onChange={(event) => {
                            setNewCategory(event.target.value);
                            setCategoryError(null);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              createCategory();
                            }
                          }}
                          placeholder="Ej. Deportivo"
                          maxLength={120}
                          disabled={locked || creatingCategory}
                          className={`${fieldClass} min-w-0`}
                        />
                        <button
                          type="button"
                          onClick={createCategory}
                          disabled={
                            locked ||
                            creatingCategory ||
                            !newCategory.trim()
                          }
                          className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-sm font-semibold text-carbon transition-colors hover:border-carbon focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                        >
                          {creatingCategory ? (
                            <Loader2
                              aria-hidden="true"
                              className="h-4 w-4 animate-spin"
                            />
                          ) : (
                            <Plus aria-hidden="true" className="h-4 w-4" />
                          )}
                          {creatingCategory ? "Creando…" : "Añadir"}
                        </button>
                      </div>
                      <p className="mt-1 text-[11px] text-coffee-deep">
                        Se crea y se asigna a este producto. Guarda los cambios
                        para confirmarlo.
                      </p>
                      {categoryError ? (
                        <p
                          role="alert"
                          className="mt-1 text-xs text-terracotta-deep"
                        >
                          {categoryError}
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  {form.categoryIds.length === 0 ? (
                    <p className="text-[11px] text-terracotta-deep">
                      Sin categoría: la tienda no lo mostrará en los filtros.
                    </p>
                  ) : null}
                </section>

                <section className="flex flex-col gap-3" aria-labelledby="edit-variables">
                  <h3
                    id="edit-variables"
                    className="font-heading text-sm font-semibold text-carbon"
                  >
                    Tallas y colores
                  </h3>

                  <div className="flex flex-col gap-2">
                    <span className={labelClass}>Tallas</span>
                    <div className="flex gap-2">
                      <input
                        value={sizeInput}
                        onChange={(event) => {
                          setSizeInput(event.target.value);
                          if (variableError) setVariableError(null);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            submitSize();
                          }
                        }}
                        placeholder="S, M, L, XL, 36, 38…"
                        maxLength={40}
                        disabled={!canWrite || locked || form.sizes.length >= 50}
                        aria-label="Nueva talla"
                        className={`${fieldClass} min-w-0`}
                      />
                      <button
                        type="button"
                        onClick={submitSize}
                        disabled={
                          !canWrite ||
                          locked ||
                          form.sizes.length >= 50 ||
                          !sizeInput.trim()
                        }
                        className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-sm font-semibold text-carbon transition-colors hover:border-carbon focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                      >
                        <Plus aria-hidden="true" className="h-4 w-4" />
                        Añadir
                      </button>
                    </div>
                    {form.sizes.length > 0 ? (
                      <ul className="flex flex-wrap gap-2">
                        {form.sizes.map((value, index) => (
                          <li
                            key={`${value}-${index}`}
                            className="inline-flex items-center gap-1 rounded-full border border-border bg-background py-1 pr-1 pl-3 text-xs text-carbon"
                          >
                            {value}
                            <button
                              type="button"
                              onClick={() => removeVariable("sizes", index)}
                              disabled={!canWrite || locked}
                              aria-label={`Quitar talla ${value}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-coffee-deep transition-colors hover:bg-terracotta/10 hover:text-terracotta focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-30"
                            >
                              <X aria-hidden="true" className="h-3.5 w-3.5" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-2">
                    <span className={labelClass}>Colores</span>
                    <div className="flex gap-2">
                      <input
                        value={colorInput}
                        onChange={(event) => {
                          setColorInput(event.target.value);
                          if (variableError) setVariableError(null);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            submitColor();
                          }
                        }}
                        placeholder="Negro, blanco, verde oliva…"
                        maxLength={40}
                        disabled={!canWrite || locked || form.colors.length >= 50}
                        aria-label="Nuevo color"
                        className={`${fieldClass} min-w-0`}
                      />
                      <button
                        type="button"
                        onClick={submitColor}
                        disabled={
                          !canWrite ||
                          locked ||
                          form.colors.length >= 50 ||
                          !colorInput.trim()
                        }
                        className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-sm font-semibold text-carbon transition-colors hover:border-carbon focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                      >
                        <Plus aria-hidden="true" className="h-4 w-4" />
                        Añadir
                      </button>
                    </div>
                    {form.colors.length > 0 ? (
                      <ul className="flex flex-wrap gap-2">
                        {form.colors.map((value, index) => (
                          <li
                            key={`${value}-${index}`}
                            className="inline-flex items-center gap-1 rounded-full border border-border bg-background py-1 pr-1 pl-3 text-xs text-carbon"
                          >
                            {value}
                            <button
                              type="button"
                              onClick={() => removeVariable("colors", index)}
                              disabled={!canWrite || locked}
                              aria-label={`Quitar color ${value}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-coffee-deep transition-colors hover:bg-terracotta/10 hover:text-terracotta focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-30"
                            >
                              <X aria-hidden="true" className="h-3.5 w-3.5" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>

                  {variableError ? (
                    <p role="alert" className="text-xs text-terracotta-deep">
                      {variableError}
                    </p>
                  ) : null}
                  <p className="text-[11px] text-coffee-deep">
                    Si defines tallas o colores, el cliente deberá elegir antes de
                    comprar.
                  </p>
                </section>

                <section className="flex flex-col gap-2" aria-labelledby="edit-images">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3
                      id="edit-images"
                      className="font-heading text-sm font-semibold text-carbon"
                    >
                      Imágenes
                    </h3>
                    {product.supplierProductId ? (
                      <button
                        type="button"
                        onClick={restoreImages}
                        disabled={!canWrite || locked}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-semibold text-carbon transition-colors hover:border-carbon focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                      >
                        <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
                        Restaurar del proveedor
                      </button>
                    ) : null}
                  </div>

                  {images.length === 0 ? (
                    <p className="flex items-center gap-2 rounded-lg border border-dashed border-border bg-background px-3 py-4 text-sm text-coffee-deep">
                      <ImageOff aria-hidden="true" className="h-4 w-4" />
                      Sin imágenes. Agrega una URL https.
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {images.map((url, index) => (
                        <li
                          key={`${url}-${index}`}
                          className="flex flex-col gap-1 rounded-lg border border-border bg-background p-2 sm:flex-row sm:items-center sm:gap-2"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <SafeImage
                              src={url}
                              alt={`Imagen ${index + 1} de ${product.name}`}
                              className="h-12 w-12 shrink-0 rounded-md object-cover"
                              fallback={
                                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-muted text-coffee-deep">
                                  <ImageOff aria-hidden="true" className="h-4 w-4" />
                                </span>
                              }
                            />
                            <span className="min-w-0 flex-1 truncate text-xs text-coffee-deep">
                              {url}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center justify-end sm:justify-start">
                            <button
                              type="button"
                              onClick={() => moveImage(index, -1)}
                              disabled={!canWrite || locked || index === 0}
                              aria-label={`Subir imagen ${index + 1}`}
                              className="inline-flex h-11 w-11 items-center justify-center rounded-md text-coffee-deep hover:bg-muted disabled:opacity-30 sm:h-9 sm:w-9"
                            >
                              <ArrowUp aria-hidden="true" className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveImage(index, 1)}
                              disabled={
                                !canWrite || locked || index === images.length - 1
                              }
                              aria-label={`Bajar imagen ${index + 1}`}
                              className="inline-flex h-11 w-11 items-center justify-center rounded-md text-coffee-deep hover:bg-muted disabled:opacity-30 sm:h-9 sm:w-9"
                            >
                              <ArrowDown aria-hidden="true" className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setImages((current) =>
                                  current.filter((_, i) => i !== index),
                                )
                              }
                              disabled={!canWrite || locked}
                              aria-label={`Quitar imagen ${index + 1}`}
                              className="inline-flex h-11 w-11 items-center justify-center rounded-md text-terracotta-deep hover:bg-terracotta/10 disabled:opacity-30 sm:h-9 sm:w-9"
                            >
                              <Trash2 aria-hidden="true" className="h-4 w-4" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="flex gap-2">
                    <label htmlFor="new-image" className="sr-only">
                      URL de la nueva imagen
                    </label>
                    <input
                      id="new-image"
                      value={newImage}
                      onChange={(event) => setNewImage(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          addImage();
                        }
                      }}
                      placeholder="https://…"
                      inputMode="url"
                      disabled={!canWrite || locked || images.length >= 8}
                      className={`${fieldClass} min-w-0`}
                    />
                    <button
                      type="button"
                      onClick={addImage}
                      disabled={
                        !canWrite || locked || images.length >= 8 || !newImage.trim()
                      }
                      className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-sm font-semibold text-carbon transition-colors hover:border-carbon focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                    >
                      <Plus aria-hidden="true" className="h-4 w-4" />
                      Añadir
                    </button>
                  </div>
                  <p className="text-[11px] text-coffee-deep">
                    Máximo 8 imágenes https. La primera es la principal.
                  </p>
                  {imageError ? (
                    <p role="alert" className="text-xs text-terracotta-deep">
                      {imageError}
                    </p>
                  ) : null}
                </section>

                <section className="flex flex-col gap-2" aria-labelledby="edit-videos">
                  <h3 id="edit-videos" className="font-heading text-sm font-semibold text-carbon">
                    Material de promoción (videos)
                  </h3>
                  <ul className="flex flex-col gap-2">
                    {promotionVideos.map((url, index) => {
                      const video = parseVideoUrl(url);
                      return (
                        <li
                          key={`${url}-${index}`}
                          className="flex items-center gap-2 rounded-lg border border-border bg-background p-2"
                        >
                          <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-md bg-muted">
                            {video?.posterUrl ? (
                              <SafeImage
                                src={video.posterUrl}
                                alt=""
                                className="h-full w-full object-cover"
                              />
                            ) : null}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs text-coffee-deep">
                              {url}
                            </span>
                            <span className="text-[10px] font-semibold text-terracotta-deep uppercase">
                              {video
                                ? video.provider === "youtube"
                                  ? "YouTube"
                                  : "Drive"
                                : "No soportado"}
                            </span>
                          </span>
                          <div className="flex shrink-0 items-center">
                            <button
                              type="button"
                              onClick={() => moveVideo(index, -1)}
                              disabled={!canWrite || locked || index === 0}
                              aria-label={`Subir video ${index + 1}`}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-md text-coffee-deep hover:bg-muted disabled:opacity-30"
                            >
                              <ArrowUp aria-hidden="true" className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveVideo(index, 1)}
                              disabled={
                                !canWrite ||
                                locked ||
                                index === promotionVideos.length - 1
                              }
                              aria-label={`Bajar video ${index + 1}`}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-md text-coffee-deep hover:bg-muted disabled:opacity-30"
                            >
                              <ArrowDown aria-hidden="true" className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPromotionVideos((current) =>
                                  current.filter((_, i) => i !== index),
                                )
                              }
                              disabled={!canWrite || locked}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-md text-terracotta-deep hover:bg-terracotta/10 disabled:opacity-30"
                              aria-label={`Quitar video ${index + 1}`}
                            >
                              <Trash2 aria-hidden="true" className="h-4 w-4" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="flex gap-2">
                    <input
                      value={newVideo}
                      onChange={(e) => {
                        setNewVideo(e.target.value);
                        if (videoError) setVideoError(null);
                      }}
                      placeholder="https://drive.google.com/... o https://youtube.com/..."
                      disabled={!canWrite || locked || promotionVideos.length >= 5}
                      className={`${fieldClass} min-w-0`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const url = newVideo.trim();
                        if (!url) return;
                        if (!isSupportedVideoUrl(url)) {
                          setVideoError(
                            "Solo se aceptan enlaces https de Google Drive o YouTube.",
                          );
                          return;
                        }
                        if (promotionVideos.includes(url)) {
                          setVideoError("Ese video ya está en la lista.");
                          return;
                        }
                        if (promotionVideos.length >= 5) {
                          setVideoError("Máximo 5 videos por producto.");
                          return;
                        }
                        setVideoError(null);
                        setPromotionVideos((current) => [...current, url]);
                        setNewVideo("");
                      }}
                      disabled={!canWrite || locked || promotionVideos.length >= 5 || !newVideo.trim()}
                      className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-sm font-semibold text-carbon transition-colors hover:border-carbon focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                    >
                      <Plus aria-hidden="true" className="h-4 w-4" />
                      Añadir
                    </button>
                  </div>
                  {videoError ? (
                    <p role="alert" className="text-xs text-terracotta-deep">
                      {videoError}
                    </p>
                  ) : null}
                  <p className="text-[11px] text-coffee-deep">
                    Máximo 5 videos. Acepta enlaces https de Google Drive y
                    YouTube. El orden define cómo se muestran.
                  </p>
                </section>

                <section className="flex flex-col gap-2" aria-labelledby="edit-visibility">
                  <h3
                    id="edit-visibility"
                    className="font-heading text-sm font-semibold text-carbon"
                  >
                    Visibilidad
                  </h3>
                  <p className="text-xs leading-relaxed text-coffee-deep">
                    {visible
                      ? "Ahora es visible en la tienda. Ocultarlo lo saca del catálogo sin borrarlo."
                      : "Ahora no aparece en la tienda. Hazlo visible cuando la ficha esté lista."}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {visible ? (
                      <button
                        type="button"
                        onClick={() => changeVisibility(false)}
                        disabled={!canWrite || locked}
                        className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-terracotta/40 bg-terracotta/5 px-3 text-sm font-semibold text-terracotta-deep transition-colors hover:bg-terracotta/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                      >
                        {busy ? (
                          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                        ) : (
                          <EyeOff aria-hidden="true" className="h-4 w-4" />
                        )}
                        Ocultar de la tienda
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => changeVisibility(true)}
                        disabled={!canWrite || locked}
                        className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-carbon px-3 text-sm font-semibold text-cream transition-colors hover:bg-terracotta-deep focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                      >
                        {busy ? (
                          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                        ) : (
                          <Eye aria-hidden="true" className="h-4 w-4" />
                        )}
                        Hacer visible
                      </button>
                    )}
                  </div>
                </section>

                {error ? (
                  <p
                    role="alert"
                    className="flex items-start gap-1.5 rounded-lg border border-terracotta/30 bg-terracotta/5 p-3 text-sm text-terracotta-deep"
                  >
                    <CircleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                    {error}
                  </p>
                ) : null}

                {!canWrite ? (
                  <p className="rounded-lg border border-border bg-muted p-3 text-xs text-coffee-deep">
                    Tu rol puede consultar el catálogo, pero no editarlo.
                  </p>
                ) : null}
              </form>
            </motion.div>

            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-3">
              <button
                type="button"
                onClick={onClose}
                disabled={locked}
                className="inline-flex h-11 flex-1 items-center justify-center rounded-lg border border-border bg-background px-4 text-sm font-semibold text-carbon transition-colors hover:border-carbon focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50 sm:flex-none"
              >
                Cancelar
              </button>
              <button
                type="submit"
                form="product-edit-form"
                disabled={!canWrite || locked}
                className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-carbon px-4 text-sm font-semibold text-cream transition-colors hover:bg-terracotta-deep focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none"
              >
                {busy ? (
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                ) : null}
                {busy ? "Guardando…" : "Guardar cambios"}
              </button>
            </div>
          </div>
        </DrawerContent>
      </Drawer>

      <StepUpDialog
        open={stepUpOpen}
        onOpenChange={setStepUpOpen}
        actionLabel="Ocultar producto"
        description="Ocultar un producto lo saca de la tienda pública. Para confirmarlo necesitamos un código reciente."
        onVerified={async () => {
          // `retry` repite la acción que quedó pendiente (ocultar) y conserva
          // el estado del formulario. Si la acción falla, el mensaje queda en
          // el editor.
          await retry().catch(() => {});
        }}
      />
    </>
  );
}
