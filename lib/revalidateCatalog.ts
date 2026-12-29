// Las páginas públicas del catálogo (inicio y /productos/[slug]) quedan
// cacheadas (ISR). Cada vez que el admin guarda productos, paquetes,
// precios o banners se borra esa caché a mano, así el cambio se ve en el
// sitio público en la siguiente visita, sin esperar a que venza.
import { revalidatePath } from "next/cache";

export function revalidateCatalog(slugs: Iterable<string> = []) {
  try {
    revalidatePath("/");
    revalidatePath("/productos/[slug]", "page");
    for (const slug of new Set(slugs)) {
      if (slug) revalidatePath(`/productos/${slug}`);
    }
  } catch (err) {
    // Nunca debe tumbar un guardado: en el peor caso la caché vence sola.
    console.error("No se pudo revalidar el catálogo:", err);
  }
}
