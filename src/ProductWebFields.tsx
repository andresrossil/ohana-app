import { useEffect, useState } from "react";
import { supabase } from "./client";
import SearchSelect from "./SearchSelect";
import ProductImage from "./ProductImage";

type Category = { id: string; name: string; active: boolean };
const sections = [
  ["web_summary", "Descripción breve"], ["description", "Descripción completa"],
  ["web_ingredients", "Ingredientes"], ["web_benefits", "Beneficios"],
  ["web_directions", "Modo de uso"], ["web_storage", "Conservación"],
  ["web_delivery", "Información de entrega"],
] as const;

export default function ProductWebFields({ company, item, onChange }: {
  company: string;
  item?: Record<string, any> | null;
  onChange: () => void;
}) {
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
    <label className="check-label form-wide"><input name="published" type="checkbox" defaultChecked={item?.published ?? false} /> Publicar producto en tienda</label>
    <label>Nombre comercial<input name="web_name" maxLength={160} defaultValue={item?.web_name ?? ""} placeholder={item?.name ?? "Nombre del producto"} /></label>
    <label>Categoría web
      <SearchSelect name="web_category_id" value={categoryId} onChange={event => { setCategoryId(event.target.value); onChange(); }}>
        <option value="">Sin categoría</option>
        {categories.filter(category => category.active || category.id === item?.web_category_id).map(category =>
          <option key={category.id} value={category.id}>{category.name}{category.active ? "" : " (inactiva)"}</option>)}
      </SearchSelect>
    </label>
    {error && <small role="alert" className="form-wide">{error}</small>}
    <label>Orden de exhibición<input name="web_display_order" type="number" min="0" step="1" max="2147483647" defaultValue={item?.web_display_order ?? ""} /></label>
    {sections.map(([name, label]) => <label key={name} className="form-wide">{label}
      <textarea name={name} rows={2} defaultValue={item?.[name] ?? ""} />
    </label>)}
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
