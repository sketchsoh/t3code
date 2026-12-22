/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */

function normalizeMachineLabel(label: string): string {
  return label
    .replaceAll("\u2019", "'")
    .replaceAll("\u2018", "'")
    .replaceAll("\u02bc", "'")
    .replaceAll("\u2032", "'")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

const EXACT_PLACES: Readonly<Record<string, string>> = {
  "cachy desktop": "Camp Half-Blood",
  "dern's macbook pro": "Argo II",
  "dern's server": "Brooklyn House",
};

export function placeOfMachine(
  label: string | null | undefined,
  options?: { readonly os?: string | null | undefined },
): string | null {
  if (options?.os?.toLowerCase() === "windows") return "Camp Jupiter";
  if (label === null || label === undefined) return null;
  const normalized = normalizeMachineLabel(label);
  if (normalized.length === 0) return null;
  const exact = EXACT_PLACES[normalized];
  if (exact !== undefined) return exact;
  if (/\bwindows\b/.test(normalized)) return "Camp Jupiter";
  return null;
}

export function machineLabelWithPlace(
  label: string | null | undefined,
  options?: { readonly os?: string | null | undefined },
): string {
  const real = label?.trim() ?? "";
  const place = placeOfMachine(label, options);
  if (place === null) return real;
  if (real.length === 0) return place;
  return `${place} (${real})`;
}
