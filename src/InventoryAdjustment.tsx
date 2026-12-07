import { AdminClose } from "./AdminLayout";
import { adminDate } from "./admin-presentation";
import { useEffect, useRef, useState } from "react";
import { request } from "./commerce";
import { keyedRequest, today, useOperation, type Row } from "./operations";
import SearchSelect from "./SearchSelect";
import ResponsiveTable from "./ResponsiveTable";
import AutoTextarea from "./AutoTextarea";
import { AppButton, AppIcon } from "./AppIcon";
import { confirmAction } from "./ConfirmDialog";
import { parseTSV, formatTSV, parseNumber } from "./sheet-model";
import { priceCost } from "./price-cost";
import FormSection from "./FormSection";
import { IconDetails } from "./PoolControls";
import { scrollCompactFormToStart, useCompactFormViewport } from "./compact-form-viewport";
import { inventoryCountPreview } from "./inventory-count-preview";
import "./inventory-documents.css";
import "./inventory-count.css";

export const inventoryRequest = (
  company: string,
  action: string,
  data: Row = {},
) =>
  request("inventory_command", {
    p_company: company,
    p_action: action,
    p_data: data,
  });
export const inventoryKinds: Record<string, string> = {
  opening: "Inventario inicial",
  adjust_in: "Entrada por ajuste",
  adjust_out: "Salida por ajuste",
  count: "Conteo de inventario",
  reversal: "Reversión",
  receipt: "Compra",
  production: "Producción",
  sale: "Venta",
  gift: "Regalo",
  order_reservation: "Reserva",
  order_cancel: "Cancelación",
  release: "Liberación",
  adjustment: "Ajuste anterior",
};
const columns: readonly (readonly [string, string])[] = [
  ["article", "Artículo (SKU o nombre)"],
  ["quantity", "Cantidad"],
  ["unit", "Unidad"],
  ["notes", "Observaciones"],
] as const;
const empty = (): Row => ({
  count_action: "count",
  line_key: crypto.randomUUID(),
  article: "",
  quantity: "",
  unit_id: "",
  unit_cost: "",
  weight: "",
  lot_id: "",
  lot_label: "",
  external_code: "",
  notes: "",
});
const norm = (s: any) =>
  String(s ?? "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export default function InventoryAdjustment({
  company,
  onClose,
  onSaved,
  reversal,
  correction,
  countMode = false,
}: {
  company: string;
  currency: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
  reversal?: string;
  correction?: string;
  countMode?: boolean;
}) {
  const state = useOperation(company, "inventory");
  const body = useRef<HTMLDivElement>(null);
  const reviewSection = useRef<HTMLElement>(null);
  const [collapsedRows, setCollapsedRows] = useState<Set<string>>(new Set());
  useCompactFormViewport(body);
  const [cat, setCat] = useState<Row>({
      materials: [],
      variants: [],
      units: [],
      lots: [],
      physical: [],
    }),
    [rows, setRows] = useState<Row[]>([]),
    [kind, setKind] = useState(
      countMode ? "count" : reversal ? "reversal" : correction ? "adjust_in" : "opening",
    ),
    [date, setDate] = useState(today()),
    [reason, setReason] = useState(countMode ? "Conteo físico de inventario" : ""),
    [notes, setNotes] = useState(""),
    [review, setReview] = useState<Row | null>(null),
    [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (state.error) scrollCompactFormToStart(body.current);
    else if (review) {
      reviewSection.current?.focus({ preventScroll: true });
      reviewSection.current?.scrollIntoView({ block: "start", inline: "nearest" });
    }
  }, [review, state.error]);
  useEffect(() => {
    state.run(async () => {
      const c = await inventoryRequest(company, "catalog");
      setCat(c);
    });
  }, [company]);
  const articles: Row[] = [
    ...cat.materials.map((m: Row) => ({
      ...m,
      key: "m:" + m.id,
      item_kind: "material",
      displayName: m.name,
      label: [m.sku, m.name].filter(Boolean).join(" · "),
    })),
    ...cat.variants.map((v: Row) => ({
      ...v,
      key: "v:" + v.id,
      item_kind: "variant",
      displayName: [v.product_name, v.label].filter(Boolean).join(" · "),
      label: [v.sku, v.product_name, v.label].filter(Boolean).join(" · "),
    })),
  ];
  const outgoing = kind === "adjust_out";
  const num=(n:any)=>n==null?"—":Number(n).toLocaleString("es-GT",{maximumFractionDigits:2});
  const countActions:Record<string,string>={count:"Conteo real",adjust_in:"Entrada por ajuste",adjust_out:"Salida por ajuste"};
  const displayColumns=columns;
  const exportColumns:readonly (readonly [string,string])[]=countMode?[...columns,["count_action","Acción"]]:columns;
  function countValues(r: Row) {
    const article = articles.find(candidate => candidate.key === r.article);
    const base = cat.units.find((unit: Row) => unit.id === article?.unit_id);
    const unit = cat.units.find((candidate: Row) => candidate.id === r.unit_id) || base;
    const factor = article?.item_kind === "variant" ? 1 : unit && base ? Number(unit.base_factor) / Number(base.base_factor) : null;
    const balance = cat.balances?.find((candidate: Row) => candidate.item_kind === r.item_kind && candidate.item_id === r.item_id);
    const theoretical = article && factor ? Number(balance?.on_hand || 0) / factor : null;
    return inventoryCountPreview(theoretical, r.quantity, r.count_action || "count");
  }
  const countNumber = new Intl.NumberFormat("es-GT", { maximumFractionDigits: 8 });
  function countText(value: number | null, unit?: string, signed = false) {
    return value == null ? "—" : [signed && value > 0 ? "+" + countNumber.format(value) : countNumber.format(value), unit].filter(Boolean).join(" ");
  }
  function changed() {
    setDirty(true);
    setReview(null);
  }
  function update(index: number, patch: Row) {
    changed();
    setRows((old) => old.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }
  function selectArticle(r: Row, key: string): Row {
    const a = articles.find((x) => x.key === key);
    const unit =
      a?.item_kind === "material"
        ? a.unit_id
        : cat.units.find(
            (u: Row) =>
              u.dimension === "count" &&
              Number(u.base_factor) === 1 &&
              u.symbol === "ud",
          )?.id ||
          cat.units.find(
            (u: Row) => u.dimension === "count" && Number(u.base_factor) === 1,
          )?.id;
    return {
      ...r,
      article: key,
      item_kind: a?.item_kind,
      item_id: a?.id,
      unit_id: unit || "",
      lot_id: "",
      individual_unit_id: "",
      external_code: "",
      unresolved: "",
      quantity: r.quantity,
    };
  }
  function findArticle(value: string) {
    const n = norm(value);
    const exact = articles.filter((a) =>
      [a.sku, a.barcode, a.label, a.name].some((x) => x && norm(x) === n),
    );
    return exact.length === 1 ? exact[0] : undefined;
  }
  function paste(text: string, start = rows.length, col = 0) {
    const matrix = parseTSV(text).filter((r) => r.some((c) => c.trim()));
    if (!matrix.length) return;
    let mapping: string[] = columns.map((x) => x[0]);
    const aliases: Record<string, string> = {
      sku: "article",
      codigo: "article",
      "codigo de articulo": "article",
      articulo: "article",
      material: "article",
      nombre: "article",
      producto: "article",
      "peso real (g)": "ignore",
      peso: "ignore",
      lote: "ignore",
      cantidad: "quantity",
      "cantidad real": "quantity",
      accion: "count_action",
      unidad: "unit",
      um: "unit",
      "costo unitario": "ignore",
      costo: "ignore",
      "monto total": "ignore",
      valor: "ignore",
      observaciones: "notes",
      "identificador individual": "ignore",
    };
    const header = matrix[0].map(
      (v) =>
        aliases[norm(v)] || columns.find((c) => norm(c[1]) === norm(v))?.[0],
    );
    if (header.includes("article") && header.filter(Boolean).length >= 2) {
      mapping = header.map((x) => x || "ignore");
      const preferred = matrix[0].findIndex((v) =>
        ["sku", "codigo", "codigo de articulo"].includes(norm(v)),
      );
      if (preferred >= 0)
        mapping = mapping.map((f, i) =>
          f === "article" && i !== preferred ? "ignore" : f,
        );
      matrix.shift();
      col = 0;
    }
    if (matrix.length + start > 500) {
      state.setError("Máximo 500 filas por documento.");
      return;
    }
    const next = rows.map((r) => ({ ...r }));
    const errors: string[] = [];
    matrix.forEach((cells, j) => {
      const idx = start + j;
      let r = next[idx] || empty();
      cells.forEach((value, k) => {
        const field = mapping[k + col];
        if (!field) return;
        if (field === "article") {
          const a = findArticle(value);
          if (a) r = selectArticle(r, a.key);
          else {
            r.article = "";
            if (countMode) {
              delete r.item_id;
              delete r.item_kind;
            }
            r.unresolved = value;
            errors.push(`Fila ${idx + 1}: artículo no identificado: ${value}`);
          }
        } else if (field === "count_action") {
          const action=Object.keys(countActions).find(key=>norm(key)===norm(value)||norm(countActions[key])===norm(value));
          if(action)r.count_action=action;
          else if(value.trim())errors.push(`Fila ${idx+1}: acción no identificada: ${value}`);
        } else if (field === "unit") {
          const u = cat.units.filter(
            (u: Row) =>
              norm(u.symbol) === norm(value) || norm(u.name) === norm(value),
          );
          if (u.length === 1) r.unit_id = u[0].id;
          else if (value.trim())
            errors.push(`Fila ${idx + 1}: unidad no identificada: ${value}`);
        } else if (field === "lot") {
          if (outgoing) {
            const lots = cat.lots.filter(
              (l: Row) =>
                l.item_id === r.item_id &&
                (norm(l.label) === norm(value) || norm(l.id) === norm(value)),
            );
            r.lot_id = lots.length === 1 ? lots[0].id : "";
            if (value && !r.lot_id)
              errors.push(`Fila ${idx + 1}: lote no identificado`);
          } else r.lot_label = value;
        } else if (["quantity", "weight", "unit_cost"].includes(field)) {
          const n = value.trim() ? parseNumber(value) : null;
          if (value.trim() && n == null)
            errors.push(`Fila ${idx + 1}: número inválido`);
          r[field] = n == null ? "" : String(n);
          if (field === "unit_cost") r.cost_manual = true;
        } else if (field !== "ignore") r[field] = value;
      });
      next[idx] = r;
    });
    changed();
    setRows(next);
    state.setError(errors.join("\n"));
  }
  function payload(catalog = cat) {
    return {
      kind,
      ...(correction ? { corrects_id: correction } : {}),
      date,
      reason,
      notes,
      ...(reversal
        ? { reverses_id: reversal }
        : {
            lines: rows.map((r) => ({
              line_key: r.line_key,
              item_kind: r.item_kind,
              item_id: r.item_id,
              quantity: r.quantity,
              ...(countMode?{count_action:r.count_action||"count"}:{}),
              unit_id: r.unit_id || null,
              cost_mode: "current",
              unit_cost:
                r.item_kind === "variant" && catalog.math
                  ? (priceCost(
                      catalog.variants.find((v: Row) => v.id === r.item_id) ||
                        {},
                      catalog.formulas,
                      catalog.math,
                    ).manufacturingCost ?? null)
                  : null,
              weight: r.weight || null,
              lot_id: r.lot_id || null,
              lot_label: r.lot_label,
              individual_unit_id: r.individual_unit_id || null,
              external_code: r.external_code,
              notes: r.notes,
            })),
          }),
    };
  }
  async function currentPayload() {
    if (reversal) return payload();
    const c = await inventoryRequest(company, "catalog");
    if(countMode)setCat(c);
    if (!rows.some((r) => r.item_kind === "variant")) return payload(c);
    const [math, formulas] = await Promise.all([
      request("formula_catalog", { p_company: company }),
      request("formula_command", { p_company: company, p_action: "list" }),
    ]);
    return payload({ ...c, math, formulas });
  }
  async function close() {
    if (state.busy) return;
    if (
      !dirty ||
      (await confirmAction("Hay cambios sin guardar. ¿Salir sin guardar?"))
    )
      onClose();
  }
  function validateCountChoices() {
    if (countMode && body.current?.querySelector("input[data-search-select]:invalid")) {
      throw Error("Selecciona una opción válida en los campos de artículo, acción y unidad.");
    }
  }
  async function preview() {
    await state.run(async () => {
      validateCountChoices();
      if (!reason.trim() || !date) throw Error("Completa la fecha y el motivo del documento.");
      if (rows.some((r) => !r.item_id) && !reversal)
        throw Error("Selecciona un artículo válido en todas las filas.");
      if (countMode) {
        const missing = rows.findIndex(row => String(row.quantity ?? "").trim() === "");
        if (missing !== -1) throw Error(`Fila ${missing + 1}: captura una cantidad. Escribe 0 si el conteo real es cero.`);
      }
      setReview(
        await inventoryRequest(company, "review", await currentPayload()),
      );
    });
  }
  const confirmButton = review && (
    <AppButton
      disabled={state.busy}
      onClick={() =>
        state.run(async () => {
          validateCountChoices();
          await keyedRequest(
            company,
            "inventory_command",
            {
              ...(await currentPayload()),
              proof: review.proof,
              acknowledged: true,
            },
            "confirm",
          );
          setDirty(false);
          setReview(null);
          try {
            await onSaved();
          } finally {
            onClose();
          }
        })
      }
    >
      {countMode ? "Confirmar documento" : "Confirmar ajuste"}
    </AppButton>
  );
  const reviewButton = (
    <AppButton type="button" iconKey="action.confirm"
      disabled={
        state.busy || !reason.trim() || (!reversal && !rows.length)
      }
      onClick={preview}
    >
      Revisar documento
    </AppButton>
  );
  const cancel = <AppButton type="button" className="secondary" disabled={state.busy} onClick={close}>Cancelar</AppButton>;
  const documentFields = (
    <div className={countMode ? "compact-form-grid" : "settings-grid"}>
      {countMode?<div className="inventory-document-value"><strong>Tipo de movimiento</strong><span>Conteo físico · entrada o salida automática</span></div>:<label>
        Tipo de movimiento
        <SearchSelect
          value={kind}
          disabled={!!reversal || state.busy}
          onChange={(e) => {
            changed();
            setKind(e.target.value);
            setRows(
              rows.map((r) => ({
                ...r,
                unit_cost: "",
                lot_id: "",
                individual_unit_id: "",
              })),
            );
          }}
        >
          {[
            ...(correction ? [] : ["opening"]),
            "adjust_in",
            "adjust_out",
            ...(reversal ? ["reversal"] : []),
          ].map((k) => (
            <option key={k} value={k}>
              {inventoryKinds[k]}
            </option>
          ))}
        </SearchSelect>
      </label>}
      <label>
        Fecha efectiva
        <input
          type="date"
          max={today()}
          value={date}
          onChange={(e) => {
            changed();
            setDate(e.target.value);
          }}
        />
      </label>
      <small className="inventory-document-value">Número automático al confirmar</small>
      <label>
        Motivo obligatorio
        <AutoTextarea
          maxLength={500}
          value={reason}
          onChange={(e) => {
            changed();
            setReason(e.target.value);
          }}
        />
      </label>
      <label className={countMode ? "form-wide" : undefined}>
        {countMode ? "Observaciones generales" : "Observaciones"}
        {countMode ? <textarea rows={2} maxLength={2000} value={notes} onChange={(e) => {
          changed();
          setNotes(e.target.value);
        }} /> : <AutoTextarea maxLength={2000} value={notes} onChange={(e) => {
          changed();
          setNotes(e.target.value);
        }} />}
      </label>
    </div>
  );
  function addLine() {
    const line = empty();
    changed();
    if (!countMode) setCollapsedRows(previous => new Set([...previous, ...rows.filter(row=>row.item_id&&String(row.quantity).trim()).map(row=>row.line_key)]));
    setRows(previous => [...previous, line]);
    requestAnimationFrame(() => {
      const article = document.getElementById(`inventory-line-${line.line_key}`)?.querySelector<HTMLInputElement>("input[data-search-select]");
      article?.focus({ preventScroll: true });
      article?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }
  const addLineButton = <AppButton type="button" className="secondary" iconKey="action.add"
    disabled={state.busy} onClick={addLine}>Agregar línea</AppButton>;

  const pasteFields = (
    <>
      <div className={countMode ? "inventory-count-import" : "inventory-paste"}>
        <label>
          {countMode ? "Pega las filas aquí" : "Pegar filas desde Excel"}
          <textarea
            rows={2}
            placeholder={columns.map((c) => c[1]).join(" | ")}
            value=""
            onChange={() => {}}
            onPaste={(e) => {
              e.preventDefault();
              paste(e.clipboardData.getData("text"));
            }}
          />
        </label>
        {countMode?<IconDetails open={false} className="inventory-count-help">
          <summary><AppIcon name="status.info" /> Ayuda para pegar filas</summary>
          <p>Usa el nombre exacto, SKU o código de barras. Puedes incluir encabezados de artículo, cantidad, unidad, observaciones y acción.</p>
          <p>Conteo real reemplaza el total físico y admite cero. Entrada por ajuste suma la cantidad y Salida por ajuste la resta. El sistema vuelve a validar las existencias al confirmar.</p>
        </IconDetails>:<small>
          Pega aquí sin crear filas. Usa SKU, nombre exacto o código de
          barras existente. Ingresa únicamente cantidades. El costo
          vigente se asigna automáticamente al confirmar. Las cantidades
          siempre son positivas; el tipo determina entrada o salida.
        </small>}
      </div>
      <div className={countMode ? "inventory-count-tools" : "actions"}>
        <AppButton
          className="secondary"
          onClick={() =>
            state.run(async () => {
              await navigator.clipboard.writeText(
                formatTSV([
                  exportColumns.map((c) => c[1]),
                  ...rows.map((r) =>
                    exportColumns.map(([key]) =>
                      key === "count_action"?countActions[r.count_action||"count"]:key === "article"
                        ? articles.find((a) => a.key === r.article)
                            ?.sku ||
                          (countMode ? articles.find((a) => a.key === r.article)?.label : "") ||
                          r.unresolved ||
                          ""
                        : key === "unit"
                          ? cat.units.find(
                              (u: Row) => u.id === r.unit_id,
                            )?.symbol || ""
                          : key === "lot"
                            ? outgoing
                              ? r.lot_id
                              : r.lot_label
                            : String(r[key] ?? ""),
                    ),
                  ),
                ]),
              );
            })
          }
        >
          Copiar tabla
        </AppButton>
      </div>

    </>
  );
  const itemTable = (
    <div className="table-wrap">
      <ResponsiveTable
        className={countMode ? "inventory-count-table" : "inventory-edit-table"}
        mobileTable={false}
        compactRowActions
        onSortRows={(indexes) => {
          setReview(null);
          setRows(indexes.map((i) => rows[i]));
        }}
      >
        <thead>
          <tr>
            <th>#</th>
            <th>Tipo de artículo</th>
            {countMode&&<th>Acción</th>}
            {displayColumns.map((c) => (
              <th key={c[0]}>{c[1]}</th>
            ))}
            {countMode&&<><th>Existencia teórica</th><th>Existencia resultante</th><th>Diferencia</th></>}
            <th>Acciones</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const a = articles.find((a) => a.key === r.article),
              bu = cat.units.find((u: Row) => u.id === a?.unit_id);
            const values = countMode ? countValues(r) : null;
            const unit = cat.units.find((u: Row) => u.id === (r.unit_id || a?.unit_id))?.symbol;
            const rowOpen = !collapsedRows.has(r.line_key);
            const direction = values?.difference == null ? "Pendiente"
              : values.difference > 0 ? "Entrada" : values.difference < 0 ? "Salida" : "Sin diferencia";
            const action = countActions[r.count_action || "count"];
            return (
              <tr key={r.line_key} id={`inventory-line-${r.line_key}`} data-count-collapsed={countMode && !rowOpen ? "true" : undefined} data-adjustment-collapsed={!countMode && !rowOpen ? "true" : undefined}>
                <td className={countMode ? "count-index" : undefined}>{i + 1}</td>
                <td className={countMode ? "count-type" : undefined}>
                  {r.item_kind === "material"
                    ? "Material"
                    : r.item_kind === "variant"
                      ? "Producto terminado"
                      : "—"}
                </td>
                {countMode&&<td className="count-action"><SearchSelect wrapSelection aria-label="Acción de inventario" value={r.count_action||"count"} onChange={e=>update(i,{count_action:e.target.value})}>{Object.entries(countActions).map(([key,label])=><option key={key} value={key}>{label}</option>)}</SearchSelect><small>{r.count_action==="adjust_in"?"Suma la cantidad encontrada":r.count_action==="adjust_out"?"Resta la cantidad indicada":"Captura el total físico real"}</small></td>}
                {columns.map(([key], ci) => (
                  <td
                    key={key}
                    data-sort-value={key === "article" ? a?.label : key === "unit" ? unit : undefined}
                    className={countMode ? "count-field count-" + key : "adjustment-field adjustment-" + key}
                    onPaste={(e) => {
                      if (
                        e.clipboardData
                          .getData("text")
                          .includes("\t") ||
                        e.clipboardData.getData("text").includes("\n")
                      ) {
                        e.preventDefault();
                        paste(e.clipboardData.getData("text"), i, ci);
                      }
                    }}
                  >
                    {key === "article" ? (
                      <>
                        {(countMode || a || r.unresolved) && <button type="button" className={countMode ? "count-row-summary" : "adjustment-row-summary"} aria-expanded={rowOpen}
                          onClick={() => setCollapsedRows(old => {
                            const next = new Set(old);
                            if (next.has(r.line_key)) next.delete(r.line_key);
                            else next.add(r.line_key);
                            return next;
                          })}>
                          <span><strong>{a?.displayName || r.unresolved || `Artículo ${i + 1}`}</strong>
                            {a?.sku && <small>SKU {a.sku}</small>}
                            {!rowOpen && <small>{r.quantity === "" ? "Sin cantidad" : [r.quantity, unit].filter(Boolean).join(" ")}
                              {countMode ? ` · ${action} · Diferencia ${countText(values?.difference ?? null, unit, true)}` : r.notes ? ` · ${r.notes}` : ""}</small>}
                          </span>
                          <AppIcon name={rowOpen ? "action.collapse" : "action.expand"} />
                        </button>}
                        <div className={countMode ? "count-article-control" : "adjustment-article-control"}>
                        <SearchSelect
                          aria-label="Buscar artículo por nombre, SKU o código de barras"
                          resolveText={value => findArticle(value)?.key}
                          wrapSelection={countMode}
                          value={r.article}
                          onChange={(e) =>
                            update(
                              i,
                              selectArticle(r, e.target.value),
                            )
                          }
                        >
                          <option value="">
                            Nombre, SKU o código de barras
                          </option>
                          {articles.map((a) => (
                            <option key={a.key} value={a.key}>
                              {a.barcode && a.barcode !== a.sku ? `${a.label} · ${a.barcode}` : a.label}
                            </option>
                          ))}
                        </SearchSelect>
                        {r.unresolved && (
                          <small className="error">
                            {r.unresolved}
                          </small>
                        )}
                        </div>
                      </>
                    ) : !countMode && !rowOpen ? (
                      <span>{key === "unit" ? unit : r[key]}</span>
                    ) : key === "unit" ? (
                      <SearchSelect
                        aria-label={countMode ? "Unidad de medida" : undefined}
                        wrapSelection={countMode}
                        value={r.unit_id}
                        onChange={(e) => {
                          update(i, {
                            unit_id: e.target.value,
                          });
                        }}
                      >
                        <option value="">Seleccionar</option>
                        {cat.units
                          .filter((x: Row) =>
                            a?.item_kind === "variant"
                              ? x.dimension === "count" &&
                                Number(x.base_factor) === 1
                              : !bu || x.dimension === bu.dimension,
                          )
                          .map((u: Row) => (
                            <option key={u.id} value={u.id}>
                              {u.name} ({u.symbol})
                            </option>
                          ))}
                      </SearchSelect>
                    ) : key === "notes" && countMode ? (
                      <textarea aria-label="Observaciones de la línea" rows={2} value={r.notes} maxLength={1000}
                        onChange={e => update(i, { notes: e.target.value })} />
                    ) : key === "notes" ? (
                      <AutoTextarea
                        value={r.notes}
                        maxLength={1000}
                        onChange={(e) =>
                          update(i, { notes: e.target.value })
                        }
                      />
                    ) : (
                      <input
                        type={
                          ["weight", "quantity"].includes(key)
                            ? "number"
                            : "text"
                        }
                        step="any"
                        min="0"
                        aria-label={countMode ? "Cantidad" : undefined}
                        inputMode={["weight", "quantity"].includes(key) ? "decimal" : undefined}
                        readOnly={outgoing && key === "weight"}
                        value={r[key] ?? ""}
                        onChange={(e) =>
                          update(i, { [key]: e.target.value })
                        }
                      />
                    )}
                  </td>
                ))}

                {values && <>
                  <td className="count-indicator count-theory" data-sort-value={values.theoretical ?? ""}>{countText(values.theoretical, unit)}</td>
                  <td className="count-indicator count-result" data-sort-value={values.resulting ?? ""}>{countText(values.resulting, unit)}</td>
                  <td className="count-indicator count-difference" data-sort-value={values.difference ?? ""} data-direction={direction}>
                    {countText(values.difference, unit, true)}
                    <small>{direction}</small>
                  </td>
                </>}
                <td className={countMode ? "count-remove" : undefined}>
                  <AppButton
                    type="button"
                    className="secondary catalog-icon-button"
                    iconKey={countMode ? "action.cancel" : "action.delete"}
                    aria-label={`Quitar línea ${i + 1}`}
                    title="Quitar línea"
                    disabled={state.busy}
                    onClick={() => {
                      changed();
                      setRows(rows.filter((_, j) => j !== i));
                    }}
                  >

                  </AppButton>
                </td>
              </tr>
            );
          })}
        </tbody>
      </ResponsiveTable>
    </div>
  );
  const reviewContent = (
    <>
      {review && (
        <section className="inventory-review" ref={reviewSection} tabIndex={-1}>
          <h3>Revisar documento · {review.line_count} líneas</h3>
          {countMode&&<p>{review.changed_count} artículos con diferencia · {review.unchanged_count} sin movimiento. Las filas sin diferencia se conservarán en la captura histórica y no generarán entradas ni salidas.</p>}
          <p>
            {inventoryKinds[review.kind]} · {adminDate(review.date)} · {review.reason}
          </p>
          <p>
            {review.quantity_totals
              ?.map((x: Row) => `${num(x.quantity)} ${x.unit}`)
              .join(" · ")}{" "}
          </p>
          {!countMode&&notes.trim()&&<small>{notes}</small>}
          {!countMode&&<ul className="adjustment-review-lines">{(review.lines??[]).map((r:Row)=><li key={r.line_key}>
            <strong>{[r.snapshot?.sku,r.snapshot?.name].filter(Boolean).join(" · ")}</strong>
            <span>{num(r.quantity)} {r.snapshot?.input_unit}</span>
            {r.notes&&<small>{r.notes}</small>}
          </li>)}</ul>}
          {countMode&&<div className="table-wrap">
            <ResponsiveTable>
              <thead>
                <tr>
                  {(countMode?["Artículo","Acción","Cantidad capturada","Teórico","Existencia resultante","Diferencia","Movimiento","Unidad"]:["Artículo", "Cantidad", "Unidad"]).map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(countMode?review.counts:review.lines).map((r: Row) => (
                  <tr key={r.line_key}>
                    <td>
                      {(r.snapshot||r).sku} · {(r.snapshot||r).name}
                      <small>{(r.snapshot||r).variant}</small>
                    </td>
                    {countMode?<><td>{countActions[r.action||"count"]}</td><td data-sort-value={r.captured_quantity??r.actual}>{countText(r.captured_quantity??r.actual)}</td><td data-sort-value={r.theoretical}>{countText(r.theoretical)}</td><td data-sort-value={r.actual}>{countText(r.actual)}</td><td data-sort-value={r.difference}>{countText(r.difference, undefined, true)}</td><td>{Number(r.difference)>0?"Entrada":Number(r.difference)<0?"Salida":"Sin movimiento"}</td><td>{r.unit}</td></>:<><td data-sort-value={r.quantity}>{num(r.quantity)}</td><td>{r.snapshot.input_unit}</td></>}
                  </tr>
                ))}
              </tbody>
            </ResponsiveTable>
          </div>}
          {review.warnings.length > 0 && (
              <ul>
                {review.warnings.map((s: string, i: number) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
          )}
          {countMode && confirmButton}
        </section>
      )}

    </>
  );
  const alerts = (
    <>
      {reversal && (
        <p className="inventory-hint">
          La reversión utiliza las líneas y costos históricos del documento
          original. Solo puede confirmarse si las existencias y unidades
          correspondientes están disponibles.
        </p>
      )}
      {correction && (
        <p className="inventory-hint">
          Corrección vinculada al documento {correction}. Registra
          únicamente la diferencia de entrada o salida; el original se
          conserva.
        </p>
      )}
      {state.error && (
        <p className="error" role="alert">
          <AppIcon name="status.error" />
          {state.error}
        </p>
      )}

    </>
  );
  return (
    <div className="overlay compact-form-overlay">
      <section
        className={countMode ? "modal inventory-adjustment compact-form-dialog inventory-count-dialog" : "modal inventory-adjustment compact-form-dialog admin-scroll-dialog inventory-adjustment-dialog"}
        role="dialog"
        aria-modal="true"
        aria-label={countMode ? "Conteo de inventario" : "Ajuste de existencias"}
        data-navigation-dirty={dirty}
        aria-busy={state.busy}
      >
        {countMode ? <>
          <div className="compact-form-header">
            <h2>Conteo de inventario</h2>
            <AppButton type="button" className="secondary catalog-icon-button" iconKey="action.cancel"
              aria-label="Cerrar conteo de inventario" title="Cerrar" disabled={state.busy} onClick={close} />
          </div>
          <fieldset className="compact-form" disabled={state.busy}>
            <div ref={body} className="compact-form-body">
              {alerts}
              <FormSection initiallyOpen={false} title="Datos del documento" icon="status.info">{documentFields}</FormSection>
              <FormSection initiallyOpen={false} title="Pegar filas desde Excel" icon="action.upload">{pasteFields}</FormSection>
              <FormSection title="Detalle de artículos" icon="module.inventory">
                {rows.length ? itemTable : <p className="muted">Agrega una línea o pega artículos desde Excel.</p>}
                <div className="inventory-add-line">{addLineButton}</div>
              </FormSection>
              {reviewContent}
            </div>
            <div className="compact-form-actions inventory-count-footer">{addLineButton}{cancel}{reviewButton}</div>
          </fieldset>
        </> : <>
          <header className="compact-form-header">
            <h2>Ajuste de existencias {review && <small>· En revisión</small>}</h2>
            <AdminClose label="Cerrar ajuste de existencias" disabled={state.busy} onClose={close}/>
          </header>
          <fieldset className="compact-form" disabled={state.busy}>
            <div className="compact-form-body" ref={body} data-admin-scroll>
              {alerts}
              {review ? reviewContent : <>
                <FormSection initiallyOpen={!reason.trim() || !date} title="Datos del documento" icon="status.info">{documentFields}</FormSection>
                {!reversal && <>
                  {rows.length ? itemTable : <p className="muted">Agrega una línea o pega artículos desde Excel.</p>}
                  <div className="inventory-add-line">{addLineButton}</div>
                  <FormSection initiallyOpen={false} title="Pegar desde Excel" icon="action.upload">{pasteFields}</FormSection>
                </>}
              </>}
            </div>
            <div className="compact-form-actions inventory-adjustment-footer">
              {review ? <><AppButton className="secondary" iconKey="action.back" onClick={()=>setReview(null)}>Volver a editar</AppButton>{confirmButton}</>
                : <><small>{rows.length} líneas</small>{!reversal&&addLineButton}{reviewButton}</>}
            </div>
          </fieldset>
        </>}
      </section>
    </div>
  );
}
