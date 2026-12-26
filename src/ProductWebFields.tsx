import { useEffect, useState } from "react";
import { supabase } from "./client";
import SearchSelect from "./SearchSelect";
import { AppButton } from "./AppIcon";
import FormSection from "./FormSection";
import ProductImage from "./ProductImage";
import { ProductWebAttributes } from "./WebAttributeSettings";

type Category = { id: string; name: string; active: boolean };
const sections = [
  ["description", "Descripción completa"],
  ["web_ingredients", "Ingredientes"], ["web_benefits", "Beneficios"],
  ["web_directions", "Modo de uso"], ["web_storage", "Conservación"],
  ["web_delivery", "Información de entrega"],
] as const;

export default function ProductWebFields({ company, item, productName, onChange }: {
  company: string;
  productName: string;
  item?: Record<string, any> | null;
  onChange: () => void;
}) {
  const [webName, setWebName] = useState(item?.web_name ?? "");
  const [summary, setSummary] = useState(item?.web_summary ?? "");
  const [seoTitle, setSeoTitle] = useState<string>(item?.web_seo_title ?? "");
  const [seoDescription, setSeoDescription] = useState<string>(item?.web_seo_description ?? "");
  const [slug, setSlug] = useState("");
  const [routeError, setRouteError] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const productId = item?.id;
  useEffect(() => {
    if (!productId) return;
    let active = true;
    void supabase.rpc("product_commercial_slug", { p_company: company, p_product: productId })
      .then(({ data, error }) => {
        if (!active) return;
        setRouteError(Boolean(error));
        setSlug(typeof data === "string" ? data : "");
      });
    return () => { active = false; };
  }, [company, productId]);
  const url = slug ? "https://ohananatural.com/producto/" + encodeURIComponent(slug) + "/" : "";
  const displayName = webName.trim() || productName.trim();
  const previewTitle = seoTitle.trim() || (displayName ? displayName + " · OHANA" : "OHANA");
  const previewDescription = seoDescription.trim() || summary.trim();
  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(url);
      setCopyStatus("URL copiada.");
    } catch {
      setCopyStatus("Selecciona la URL para copiarla manualmente.");
    }
  }

  const [categoryId, setCategoryId] = useState(item?.web_category_id ?? "");
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void supabase.from("web_categories").select("id,name,active").eq("company_id", company).order("name")
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setError("No se pudieron consultar las categorías web.");
        else setCategories(data);
      });
    return () => { active = false; };
  }, [company]);
  return <>
    <ProductWebAttributes company={company} initial={item?.web_attribute_ids ?? []} />
    <label className="check-label form-wide"><input name="published" type="checkbox" defaultChecked={item?.published ?? false} /> Publicar producto en tienda</label>
    <label>Nombre comercial<input name="web_name" maxLength={160} value={webName} onChange={event => setWebName(event.target.value)} placeholder={item?.name ?? "Nombre del producto"} /></label>
    <label>Categoría web
      <SearchSelect name="web_category_id" value={categoryId} onChange={event => { setCategoryId(event.target.value); onChange(); }}>
        <option value="">Sin categoría</option>
        {categories.filter(category => category.active || category.id === item?.web_category_id).map(category =>
          <option key={category.id} value={category.id}>{category.name}{category.active ? "" : " (inactiva)"}</option>)}
      </SearchSelect>
    </label>
    {error && <small role="alert" className="form-wide">{error}</small>}
    <label>Orden de exhibición<input name="web_display_order" type="number" min="0" step="1" max="2147483647" defaultValue={item?.web_display_order ?? ""} /></label>
    <label className="form-wide">Descripción breve
      <textarea name="web_summary" rows={2} value={summary} onChange={event => setSummary(event.target.value)} />
    </label>
    {sections.map(([name, label]) => <label key={name} className="form-wide">{label}
      <textarea name={name} rows={2} defaultValue={item?.[name] ?? ""} />
    </label>)}
    <div className="form-wide">
      <FormSection title="Posicionamiento SEO" icon="status.info">
        <div className="compact-form-grid">
          <label className="form-wide">Título SEO
            <input name="web_seo_title" value={seoTitle} onChange={event => setSeoTitle(event.target.value)} placeholder={displayName ? displayName + " · OHANA" : "OHANA"} />
            <small>{Array.from(seoTitle).length} caracteres · Recomendado: hasta 60</small>
          </label>
          <label className="form-wide">Descripción SEO
            <textarea name="web_seo_description" rows={2} value={seoDescription} onChange={event => setSeoDescription(event.target.value)} placeholder={summary.trim()} />
            <small>{Array.from(seoDescription).length} caracteres · Recomendado: hasta 160</small>
          </label>
          <div className="form-wide">
            <label>URL comercial
              <input value={url} readOnly placeholder={routeError ? "No se pudo consultar la URL" : "Aún no hay una URL comercial asignada"} />
            </label>
            {url && <AppButton type="button" className="secondary" onClick={() => void copyUrl()}>Copiar URL</AppButton>}
            <small role="status">{copyStatus}</small>
          </div>
          <div className="form-wide" style={{ overflowWrap: "anywhere" }}>
            <strong>Vista previa en Google</strong>
            <div>{previewTitle}</div>
            {url && <small>{url}</small>}
            {previewDescription && <p>{previewDescription}</p>}
          </div>
        </div>
      </FormSection>
    </div>
    <label className="form-wide">Fotografías adicionales
      <input name="web_gallery" type="file" multiple accept="image/png,image/jpeg,image/webp" />
    </label>
    {(item?.web_gallery_paths ?? []).map((path: string, index: number) =>
      <div key={path} className="product-form-photo">
        <ProductImage path={path} name={`Fotografía adicional ${index + 1}`} />
        <label className="check-label"><input type="checkbox" name="remove_web_gallery" value={path} /> Quitar fotografía</label>
      </div>)}
  </>;
}
