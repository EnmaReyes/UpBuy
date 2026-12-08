// Swatches de color del detalle de producto.
//
// Un color puede ser simple ("Blanco") o compuesto ("Blanco/Amarillo",
// "Negro/Rojo", "Blanco con Azul y Negro"). El compuesto se dibuja como un
// gradiente con los colores que lo forman; nunca se inventa un hex para un
// nombre desconocido: en ese caso se cae al neutro de marca.

export type ColorSwatch =
  | { type: "solid"; color: string }
  | { type: "gradient"; color: string } // CSS listo para `backgroundImage`
  | null;

// Paleta de referencia. La comparacion es sin tildes ni mayusculas.
export const COLOR_SWATCHES: Record<string, string> = {
  NEGRO: "#0B0B0B",
  BLANCO: "#FFFFFF",
  CREMA: "#F5E9D7",
  BEIGE: "#D9C9B3",
  GRIS: "#7F8C8D",
  ROJO: "#C0392B",
  VINOTINTO: "#6B1E2E",
  BURDEOS: "#6B1E2E",
  ROSA: "#E91E63",
  ROSADO: "#E91E63",
  NARANJA: "#D35400",
  TERRACOTA: "#D35400",
  AMARILLO: "#F1C40F",
  VERDE: "#1E7A46",
  AZUL: "#2C3E50",
  "AZUL MARINO": "#1B2A49",
  MARINO: "#1B2A49",
  MORADO: "#6C3483",
  CAFE: "#6E4B3A",
  MARRON: "#6E4B3A",
};

const normalizeColorName = (value: string): string =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

// Separa un color compuesto. "/" es el separador principal; tambien se aceptan
// "+", ",", "|" y las palabras "y" / "con" / "e". "Verde oliva" no se parte.
const SEPARATOR = /\s*[/+|,]\s*|\s+(?:y|con|e)\s+/i;

// Corte duro: cada color ocupa una franja, asi dos colores opuestos (blanco y
// negro) no se mezclan en un gris ilegible.
function buildGradient(hexes: string[]): string {
  const step = 100 / hexes.length;
  const stops = hexes
    .map((hex, index) => {
      const from = (step * index).toFixed(2);
      const to = (step * (index + 1)).toFixed(2);
      return `${hex} ${from}% ${to}%`;
    })
    .join(", ");
  return `linear-gradient(135deg, ${stops})`;
}

/**
 * Resuelve el swatch de un color. Devuelve un color solido, un gradiente, o
 * null cuando ningun componente esta en la paleta (el consumidor usa el neutro).
 */
export function getColorSwatch(value: string): ColorSwatch {
  const parts = String(value ?? "")
    .split(SEPARATOR)
    .map((part) => normalizeColorName(part))
    .filter(Boolean);

  const hexes = parts
    .map((part) => COLOR_SWATCHES[part] ?? null)
    .filter((hex): hex is string => Boolean(hex));

  if (hexes.length === 0) return null;
  if (hexes.length === 1) return { type: "solid", color: hexes[0] };
  return { type: "gradient", color: buildGradient(hexes) };
}