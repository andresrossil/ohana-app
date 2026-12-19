import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { AppButton } from "./AppIcon";
import { supabase } from "./client";
import ProductImage from "./ProductImage";
import CatalogBadge from "./CatalogBadge";
import ResponsiveTable from "./ResponsiveTable";
import "./web-categories.css";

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
  const [photo, setPhoto] = useState<File>();
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [preview, setPreview] = useState("");
  const photoInput = useRef<HTMLInputElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!photo) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  function open(category: Category | null) {
    setError("");
    setPhoto(undefined);
    setPhotoRemoved(false);
    setEdit(category);
  }

  function close() {
    onDirty(false);
    setError("");
    setEdit(undefined);
    setPhoto(undefined);
  }

  function removePhoto() {
    if (photoInput.current) photoInput.current.value = "";
    setPhoto(undefined);
    setPhotoRemoved(true);
    onDirty(true);
  }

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
        photo_path: upload ?? (photoRemoved ? null : edit?.photo_path ?? null),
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
      setPhoto(undefined);
      await load();
    } catch (error) {
      if (upload && !saved) await supabase.storage.from("catalog-images").remove([upload]);
      setError((error as { message?: string }).message ?? "No se pudo guardar la categoría.");
    } finally {
      setBusy(false);
    }
  }
  const existingPhoto = photoRemoved ? null : edit?.photo_path;
  const hasPhoto = Boolean(photo || existingPhoto);
  return <section className="web-categories">
    <header className="admin-module-heading web-categories-heading">
      <h2>Categorías web</h2>
      <AppButton type="button" iconKey="action.add" disabled={busy} onClick={() => open(null)}>Nueva categoría</AppButton>
    </header>
    {edit === undefined && error && <p className="error" role="alert">{error}</p>}
    <div className="table-wrap">
      <ResponsiveTable className="web-category-table" showAllMobileFields sortable={false} aria-label="Categorías web">
        <thead><tr>
          <th>Fotografía</th><th>Nombre</th><th>Orden de exhibición</th>
          <th>Mostrar en inicio</th><th>Estado</th><th>Acciones</th>
        </tr></thead>
        <tbody>
          {categories.map(category => <tr key={category.id}>
            <td className="web-category-photo-cell"><div className="web-category-image web-category-thumb">
              <ProductImage path={category.photo_path} name={category.name} />
            </div></td>
            <td className="web-category-name"><strong>{category.name}</strong></td>
            <td>{category.display_order ?? "—"}</td>
            <td>{category.show_on_home ? "Sí" : "No"}</td>
            <td><CatalogBadge active={category.active} label={category.active ? "Activa" : "Inactiva"} /></td>
            <td className="web-category-action">
              <AppButton type="button" className="secondary catalog-icon-button" iconKey="action.edit"
                aria-label={`Editar ${category.name}`} title="Editar" disabled={busy} onClick={() => open(category)} />
            </td>
          </tr>)}
        </tbody>
      </ResponsiveTable>
      {categories.length === 0 && !error && <p className="empty">Aún no hay categorías web.</p>}
    </div>
    {edit !== undefined && <div className="overlay compact-form-overlay">
      <section className="modal compact-form-dialog web-category-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="compact-form-header">
          <h2 id={titleId}>{edit ? "Editar categoría" : "Nueva categoría"}</h2>
          <AppButton type="button" className="secondary catalog-icon-button" iconKey="action.cancel"
            aria-label="Cerrar ventana" disabled={busy} onClick={close} />
        </header>
        <form className="compact-form" onSubmit={save} onChange={() => onDirty(true)} aria-busy={busy}>
          <div className="compact-form-body">
            {error && <p className="error" role="alert">{error}</p>}
            <fieldset className="web-category-fields" disabled={busy}>
              <label>Nombre<input name="name" required maxLength={160} defaultValue={edit?.name ?? ""} /></label>
              <label>Orden de exhibición<input name="display_order" type="number" min="0" max="2147483647" step="1" defaultValue={edit?.display_order ?? ""} /></label>
              <label className="web-category-wide">Descripción<textarea name="description" rows={3} defaultValue={edit?.description ?? ""} /></label>
              <fieldset className="web-category-wide web-category-photo-field">
                <legend>Fotografía representativa</legend>
                <div className="web-category-image web-category-preview">
                  {preview ? <img src={preview} alt="Vista previa de la fotografía" /> :
                    <ProductImage path={existingPhoto} name={edit?.name ?? "la categoría"} />}
                </div>
                <input ref={photoInput} name="photo" type="file" hidden accept="image/png,image/jpeg,image/webp"
                  onChange={event => setPhoto(event.currentTarget.files?.[0])} />
                <div className="web-category-photo-actions">
                  <AppButton type="button" className="secondary" iconKey="action.upload" onClick={() => photoInput.current?.click()}>
                    {hasPhoto ? "Sustituir fotografía" : "Seleccionar fotografía"}
                  </AppButton>
                  {hasPhoto && <AppButton type="button" className="secondary" iconKey="action.cancel" onClick={removePhoto}>Quitar fotografía</AppButton>}
                </div>
              </fieldset>
              <div className="web-category-wide web-category-flags">
                <label className="check-label"><input name="show_on_home" type="checkbox" defaultChecked={edit?.show_on_home ?? false} /> Mostrar en página de inicio</label>
                <label className="check-label"><input name="active" type="checkbox" defaultChecked={edit?.active ?? true} /> Activa</label>
              </div>
            </fieldset>
          </div>
          <footer className="compact-form-actions">
            <AppButton type="button" className="secondary" disabled={busy} onClick={close}>Cancelar</AppButton>
            <AppButton type="submit" disabled={busy} iconKey="action.save">Guardar categoría</AppButton>
          </footer>
        </form>
      </section>
    </div>}
  </section>;
}
