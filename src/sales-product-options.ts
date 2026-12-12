type ProductVariantOption = {
  id?: unknown;
  name?: unknown;
  product_name?: unknown;
  label?: unknown;
  variant_name?: unknown;
  size?: unknown;
  sku?: unknown;
  barcode?: unknown;
  weight?: unknown;
  weight_min?: unknown;
  weight_max?: unknown;
  attributes?: Record<string, unknown> | null;
};

export type SalesProductOptionParts = {
  product: string;
  variant: string;
  weight: string;
  label: string;
};

const spanishOrder = new Intl.Collator("es", { sensitivity: "base", numeric: true });

function text(value: unknown): string {
  return value == null ? "" : String(value).trim();
}

function normalize(value: unknown): string {
  return text(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es");
}

function weightText(variant: ProductVariantOption): string {
  const min = variant.weight_min == null || text(variant.weight_min) === "" ? Number.NaN : Number(variant.weight_min);
  const max = variant.weight_max == null || text(variant.weight_max) === "" ? Number.NaN : Number(variant.weight_max);
  const format = (value: number) => value.toLocaleString("es-GT", { maximumFractionDigits: 2 });
  if (Number.isFinite(min) && Number.isFinite(max)) {
    return `${format(min)}${min === max ? "" : `–${format(max)}`} g`;
  }
  if (Number.isFinite(min)) return `${format(min)} g`;
  if (Number.isFinite(max)) return `${format(max)} g`;
  return text(variant.weight);
}

export function salesProductOptionParts(variant: ProductVariantOption): SalesProductOptionParts {
  const product = text(variant.product_name) || text(variant.name) || "Producto";
  const attributes = Object.values(variant.attributes ?? {}).filter((value) => typeof value === "string").map(text).filter(Boolean);
  const variation = text(variant.size) || text(variant.label) || text(variant.variant_name) || attributes.join(" · ");
  const weight = weightText(variant);
  return { product, variant: variation, weight, label: [product, variation, weight].filter(Boolean).join(" · ") };
}

export function filterSalesProductOptions<T extends ProductVariantOption>(variants: T[], query: string): T[] {
  const term = normalize(query);
  return variants
    .filter((variant) => {
      if (!term) return true;
      const parts = salesProductOptionParts(variant);
      const searchable = [
        variant.id,
        variant.name,
        variant.product_name,
        variant.label,
        variant.variant_name,
        variant.size,
        variant.sku,
        variant.barcode,
        variant.weight,
        variant.weight_min,
        variant.weight_max,
        ...Object.values(variant.attributes ?? {}),
        parts.label,
      ];
      return searchable.some((value) => normalize(value).includes(term));
    })
    .sort((a, b) =>
      spanishOrder.compare(salesProductOptionParts(a).label, salesProductOptionParts(b).label) ||
      spanishOrder.compare(text(a.sku), text(b.sku)),
    );
}
