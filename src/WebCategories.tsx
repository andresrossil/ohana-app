import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { AppButton } from "./AppIcon";
import { supabase } from "./client";
import ProductImage from "./ProductImage";

type Category = {
  id: string; name: string; slug: string; description: string | null; photo_path: string | null;
  display_order: number | null; active: boolean; show_on_home: boolean;
};

export async function uploadCatalogPhoto(company: string, file: File) {
  const extensions: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
  if (!extensions[file.type] || file.size > 3 * 1024 * 1024) {
    throw Error("La fotografía debe ser PNG, JPG o WebP de hasta 3 MB.");
  }
  const image = await createImageBitmap(file);
  image.close();
  const path = `${company}/${crypto.randomUUID()}.${extensions[file.type]}`;
  const { error } = await supabase.storage.from("catalog-images").upload(path, file);
  if (error) throw error;
  return path;
}

export default function WebCategories({ company, onDirty }: { company: string; onDirty: (dirty: boolean) => void }) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [edit, setEdit] = useState<Category | null>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const { data, error } = await supabase.from("web_categories")
      .select("id,name,slug,description,photo_path,display_order,active,show_on_home")
      .eq("company_id", company).order("display_order", { nullsFirst: false }).order("name");
    if (error) throw error;
    setCategories(data);
  }
  useEffect(() => {
    void load().catch(error => setError(error.message));
  }, [company]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    let upload: string | null = null;
    let saved = false;
    try {
      const name = String(form.get("name")).trim();
      if (!name) throw Error("Escribe el nombre de la categoría.");
      const slug = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      if (!edit && !slug) throw Error("El nombre debe incluir letras o números.");
      const file = form.get("photo");
      if (file instanceof File && file.size) upload = await uploadCatalogPhoto(company, file);
      const values = {
        company_id: company, name, slug: edit?.slug ?? slug,
        description: String(form.get("description") ?? "").trim() || null,
        photo_path: upload ?? (form.has("remove_photo") ? null : edit?.photo_path ?? null),
        display_order: form.get("display_order") === "" ? null : Number(form.get("display_order")),
        active: form.has("active"), show_on_home: form.has("show_on_home"),
      };
      const result = edit
        ? await supabase.from("web_categories").update(values).eq("company_id", company).eq("id", edit.id)
        : await supabase.from("web_categories").insert(values);
      if (result.error) throw result.error;
      saved = true;
      onDirty(false);
      setEdit(undefined);
      await load();
    } catch (error) {
      if (upload && !saved) await supabase.storage.from("catalog-images").remove([upload]);
      setError((error as { message?: string }).message ?? "No se pudo guardar la categoría.");
    } finally {
      setBusy(false);
    }
  }
  return <section className="company-settings">
    <h2>Categorías web</h2>
    {error && <p className="error" role="alert">{error}</p>}
    {edit === undefined ? <>
      <AppButton type="button" iconKey="action.add" onClick={() => { setError(""); setEdit(null); }}>Nueva categoría</AppButton>
      <ul>
        {categories.map(category => <li key={category.id}>
          {category.name} · {category.active ? "Activa" : "Inactiva"}
          <AppButton type="button" className="secondary" iconKey="action.edit" onClick={() => { setError(""); setEdit(category); }}>Editar</AppButton>
        </li>)}
      </ul>
    </> : <form onSubmit={save} onChange={() => onDirty(true)}>
      <fieldset className="settings-grid" disabled={busy}>
        <label>Nombre<input name="name" required maxLength={160} defaultValue={edit?.name ?? ""} /></label>
        <label>Orden de exhibición<input name="display_order" type="number" min="0" max="2147483647" step="1" defaultValue={edit?.display_order ?? ""} /></label>
        <label className="form-wide">Descripción<textarea name="description" defaultValue={edit?.description ?? ""} /></label>
        <label>Fotografía representativa<input name="photo" type="file" accept="image/png,image/jpeg,image/webp" /></label>
        {edit?.photo_path && <div className="product-form-photo">
          <ProductImage path={edit.photo_path} name={edit.name} />
          <label className="check-label"><input name="remove_photo" type="checkbox" /> Quitar fotografía</label>
        </div>}
        <label className="check-label"><input name="show_on_home" type="checkbox" defaultChecked={edit?.show_on_home ?? false} /> Mostrar en página de inicio</label>
        <label className="check-label"><input name="active" type="checkbox" defaultChecked={edit?.active ?? true} /> Activa</label>
      </fieldset>
      <div className="form-actions">
        <AppButton type="button" className="secondary" disabled={busy} onClick={() => { onDirty(false); setEdit(undefined); }}>Cancelar</AppButton>
        <AppButton type="submit" disabled={busy} iconKey="action.save">Guardar categoría</AppButton>
      </div>
    </form>}
  </section>;
}
