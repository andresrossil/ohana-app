import { useMaterialTypes } from "./MaterialTypesContext";
import SearchSelect from "./SearchSelect";
import { AppButton, AppIcon } from "./AppIcon";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { supabase as db } from "./client";
import type { CatalogRow } from "./sheet-model";
import { linkedBarcode, prefixFor } from "./catalog-model";

export default function CatalogFields({
  company,
  kind,
  item,
  origins,
  compact = false,
  fieldMessage,
  onSkuChange,
  requestCodes = async (requests) => {
    const { data, error } = await db.rpc("suggest_catalog_skus", {
      p_company: company,
      p_requests: requests,
    });
    if (error) throw error;
    return data;
  },
}: {
  company: string;
  kind: "material" | "product";
  item?: CatalogRow | null;
  origins: CatalogRow[];
  compact?: boolean;
  onSkuChange?: () => void;
  fieldMessage?: (name: string) => ReactNode;
  requestCodes?: (
    requests: { key: string; prefix: string }[],
  ) => Promise<{ key: string; sku: string }[]>;
}) {
  const types = useMaterialTypes();
  const [sku, setSku] = useState(item?.sku || ""),
    [barcode, setBarcode] = useState(item?.barcode || ""),
    [custom, setCustom] = useState(!!item?.barcode_custom),
    [classification, setClassification] = useState(item?.classification || ""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const skuRef = useRef(sku),
    customRef = useRef(custom),
    pending = useRef<Promise<{ key: string; sku: string }[]> | null>(null),
    suggestionVersion = useRef(0);
  function changeSku(v: string) {
    skuRef.current = v;
    setSku(v);
    onSkuChange?.();
    if (!customRef.current) setBarcode(linkedBarcode(v, "", false));
  }
  async function suggest(value = classification) {
    const prefix = prefixFor(kind, value, types);
    if (!prefix) {
      setError("Elige una clasificación para sugerir un SKU.");
      return;
    }
    const version = ++suggestionVersion.current;
    setBusy(true);
    setError("");
    try {
      const result = await requestCodes([{ key: "new", prefix }]);
      if (version === suggestionVersion.current && !skuRef.current)
        changeSku(result[0].sku);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (item || kind !== "product") return;
    let active = true;
    const version = suggestionVersion.current;
    setBusy(true);
    pending.current ??= requestCodes([{ key: "new", prefix: "P" }]);
    pending.current
      .then((result) => {
        if (active && version === suggestionVersion.current && !skuRef.current)
          changeSku(result[0].sku);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, []);
  const originField = (
      <label>
        Origen
        <SearchSelect wrapSelection={compact || kind === "material"} data-validation-field={compact ? "origin_id" : undefined} name="origin_id" defaultValue={item?.origin_id || ""}>
          <option value="">Pendiente de definir</option>
          {origins
            .filter((o) => o.active || o.id === item?.origin_id)
            .map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
                {o.active ? "" : " (inactivo)"}
              </option>
            ))}
        </SearchSelect>
        {fieldMessage?.("origin_id")}
      </label>
  );
  return (
    <fieldset className={compact ? "catalog-fields compact-form-grid" : "catalog-fields"}>
      {!compact && <legend>Identificación y organización</legend>}
      {kind === "material" && (
        <label>
          Clasificación
          <SearchSelect
            name="classification"
            data-validation-field={compact ? "classification" : undefined}
            wrapSelection={compact || kind === "material"}
            value={classification}
            onChange={(e) => {
              suggestionVersion.current++;
              setClassification(e.target.value);
              if (!item && !skuRef.current && e.target.value)
                void suggest(e.target.value);
            }}
          >
            <option value="">Pendiente de clasificar</option>
            {types.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name}
              </option>
            ))}
          </SearchSelect>
        </label>
      )}
      {compact && kind === "material" && originField}
      <label className={compact && kind === "material" ? "form-wide" : undefined}>
        SKU (opcional)
        <div className="sku-field">
          <input
            name="sku"
            maxLength={80}
            value={sku}
            onChange={(e) => {
              suggestionVersion.current++;
              changeSku(e.target.value);
            }}
          />
          <AppButton
            type="button"
            className="secondary"
            disabled={busy || !!sku}
            onClick={() => void suggest()}
          >
            {busy ? "Sugiriendo…" : "Sugerir"}
          </AppButton>
        </div>
        {fieldMessage?.("sku")}
      </label>
      {(!compact || kind === "product") && originField}
      <label className={compact ? "form-wide" : undefined}>
        Código de barras (opcional)
        <input
          name="barcode"
          maxLength={80}
          value={barcode}
          pattern="[\x20-\x7E]*"
          title="Hasta 80 letras sin acentos, números o signos ASCII compatibles con Code 128"
          onChange={(e) => {
            customRef.current = true;
            setCustom(true);
            setBarcode(e.target.value);
          }}
        />
        {fieldMessage?.("barcode")}
      </label>
      <label className={compact ? "check-label form-wide" : "check-label"}>
        <input
          type="checkbox"
          checked={!custom}
          onChange={(e) => {
            customRef.current = !e.target.checked;
            setCustom(!e.target.checked);
            if (e.target.checked) setBarcode(linkedBarcode(sku, "", false));
          }}
        />
        Usar el SKU como código de barras
      </label>
      <input type="hidden" name="barcode_custom" value={String(custom)} />
      <p className={compact ? "muted form-wide" : "muted"}>
        Puedes editar o dejar vacíos ambos códigos. Cambiar la clasificación
        conserva el SKU.
      </p>
      {error && (
        <p className={compact ? "error form-wide" : "error"} role="alert">
          <AppIcon name="status.error" />
          {error}
        </p>
      )}
    </fieldset>
  );
}
