// Pin the artwork and its embedded ayah boundaries to the same immutable source.
const SOURCE_REVISION = "5fbcb1d4d92b5a2972ab51472fe991b6066bb6e2";
export function warshPageUrl(page: number): string {
  if (!Number.isInteger(page) || page < 1 || page > 604) throw new Error("Invalid mushaf page");
  return `https://cdn.jsdelivr.net/gh/AhmedAbuelenin/quran-svg-with-aya-clickable-layer@${SOURCE_REVISION}/mushafs/warsh/kfqc/svg/${String(page).padStart(3, "0")}.svg`;
}

export type WarshPage = {
  viewBox: string;
  width: number;
  height: number;
  ayahs: { surah: number; ayah: number; path: string }[];
};

export function parseWarshPage(source: string): WarshPage {
  const document = new DOMParser().parseFromString(source, "image/svg+xml");
  const svg = document.documentElement;
  if (document.querySelector("parsererror") || svg.localName !== "svg") throw new Error("Invalid mushaf SVG");
  const viewBox = svg.getAttribute("viewBox") ?? "";
  const dimensions = viewBox.trim().split(/[\s,]+/).map(Number);
  if (dimensions.length !== 4 || !dimensions.every(Number.isFinite) || dimensions[2] <= 0 || dimensions[3] <= 0) {
    throw new Error("Invalid mushaf viewport");
  }
  // These paths and the artwork share one coordinate system, including its origin.
  // Do not apply coordinates from this edition to the separate tajweed JPEGs.
  const ayahs = Array.from(svg.querySelectorAll("path.ayahPolygon")).map(path => ({
    surah: Number(path.getAttribute("surah")),
    ayah: Number(path.getAttribute("ayah")),
    path: path.getAttribute("d") ?? "",
  }));
  if (!ayahs.length || ayahs.some(ayah => !Number.isInteger(ayah.surah) || ayah.surah < 1 || ayah.surah > 114 || !Number.isInteger(ayah.ayah) || ayah.ayah < 1 || !ayah.path)) {
    throw new Error("Missing mushaf boundaries");
  }
  return { viewBox, width: dimensions[2], height: dimensions[3], ayahs };
}
