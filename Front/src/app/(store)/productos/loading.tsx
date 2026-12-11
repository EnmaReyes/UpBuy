// Estado de carga del catalogo. Next lo muestra al instante en cuanto se pulsa
// un filtro (categoria, busqueda o curaduria) mientras el Server Component
// vuelve a resolver los productos. Se parece al layout real para que el cambio
// no se sienta como una pantalla congelada ni salte de golpe.
//
// Respeta `prefers-reduced-motion`: el pulso se apaga con `motion-reduce`.

const SKELETON_ITEMS = Array.from({ length: 8 }, (_, index) => index);

export default function ProductosLoading() {
  return (
    <div className="bg-background" aria-busy="true" aria-live="polite">
      <section className="relative isolate overflow-hidden bg-carbon pt-[calc(2.5rem+env(safe-area-inset-top))] pb-28 md:pt-36 lg:pb-36">
        <div className="relative z-10 container-page">
          <div className="h-4 w-24 animate-pulse rounded bg-cream/20 motion-reduce:animate-none" />
          <div className="mt-8 grid gap-6 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-8">
              <div className="h-4 w-20 animate-pulse rounded bg-terracotta/40 motion-reduce:animate-none" />
              <div className="mt-4 h-12 w-3/4 animate-pulse rounded bg-cream/20 motion-reduce:animate-none sm:h-16" />
            </div>
            <div className="lg:col-span-4">
              <div className="h-4 w-full animate-pulse rounded bg-cream/15 motion-reduce:animate-none" />
            </div>
          </div>
        </div>
      </section>

      <section className="section-y">
        <div className="container-page">
          <div className="mb-8 h-11 w-56 animate-pulse rounded-lg border border-border bg-card motion-reduce:animate-none" />

          <div className="flex flex-col gap-4 border-b border-border pb-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="h-5 w-40 animate-pulse rounded bg-muted motion-reduce:animate-none" />
            <div className="h-10 w-full max-w-md animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
          </div>

          <div className="mt-8 grid grid-cols-2 gap-4 sm:gap-6 md:grid-cols-3 lg:grid-cols-4">
            {SKELETON_ITEMS.map((item) => (
              <div key={item} className="flex flex-col gap-3">
                <div className="aspect-[5/6] w-full animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
                <div className="h-4 w-3/4 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                <div className="h-4 w-1/2 animate-pulse rounded bg-muted motion-reduce:animate-none" />
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
