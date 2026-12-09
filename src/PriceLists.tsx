import { ChevronDown } from "lucide-react";
import ProductionMenu from "./ProductionMenu";
import "./price-list-layout.css";
import { AdminHeading } from "./AdminLayout";
import { compactMoney as money } from "./commercial-compact";
import { marginRange } from "./margins";
import "./supply-planning.css";
import { MarginBadge, useMarginRanges } from "./MarginBadge";
import SearchSelect from "./SearchSelect";
import { useEffect, useRef, useState } from "react";
import { AppButton, AppIcon } from "./AppIcon";
import { confirmAction } from "./ConfirmDialog";
import ResponsiveTable from "./ResponsiveTable";
import MoneyInput from "./MoneyInput";
import { SearchField } from "./PoolControls";
import { request } from "./commerce";
import { useOperation, type Row } from "./operations";
import { parseNumber } from "./sheet-model";
import { weightRangeLabel } from "./variant-weights";
import { pricesChanged, usePriceRefresh } from "./price-events";
import VariantManager from "./VariantManager";
import "./additional-costs.css";
import { priceCost } from "./price-cost";
const presentationUnits: Record<string, string> = {
  mg: "mg", g: "g", gr: "g", grs: "g", gramo: "g", gramos: "g",
  kg: "kg", kilo: "kg", kilos: "kg", lb: "lb", lbs: "lb", libra: "lb", libras: "lb",
  oz: "oz", onza: "oz", onzas: "oz", "fl oz": "fl oz", "oz fl": "fl oz",
  ml: "ml", mililitro: "ml", mililitros: "ml", l: "L", lt: "L", litro: "L", litros: "L",
  ud: "ud", uds: "ud", u: "ud", unidad: "ud", unidades: "ud",
  pieza: "ud", piezas: "ud", pza: "ud", pzas: "ud",
};

function presentationMeasure(variant: Row) {
  const size = String(variant.name ?? "").trim().toLowerCase();
  const match = size.match(/^(\d+(?:[.,]\d+)?)\s*([a-z]+(?:\s+[a-z]+)?)\.?$/);
  if (match) {
    const quantity = Number(match[1].replace(",", "."));
    const label = match[2].replace(/\s+/g, " ");
    const unit = Object.hasOwn(presentationUnits, label) ? presentationUnits[label] : null;
    if (unit && Number.isFinite(quantity) && quantity > 0) return { quantity, unit, estimated: false };
  }
  const min = Number(variant.weight_min);
  const max = Number(variant.weight_max);
  if (min > 0 && max > min && Number.isFinite(max)) {
    return { quantity: (min + max) / 2, unit: "g", estimated: true };
  }
  return { quantity: 1, unit: "ud", estimated: false };
}

export default function PriceLists({
  company,
  onDirty,
}: {
  company: string;
  onDirty: (dirty: boolean) => void;
}) {
  const state = useOperation(company, "catalog"),
    [data, setData] = useState<Row>({
      lists: [],
      entries: [],
      products: [],
      variants: [],
      currency: "GTQ",
    }),
    [selected, setSelected] = useState(""),
    [draft, setDraft] = useState<Row | null>(null),
    [changes, setChanges] = useState<Record<string, Row>>({}),
    [query, setQuery] = useState(""),
    [variantProduct, setVariantProduct] = useState<Row | null>(null);
  const [costs, setCosts] = useState<Row>({
    company: "",
    catalog: null,
    formulas: [],
    error: "",
  });
  const [rowOrder, setRowOrder] = useState<string[]>([]);
  const batch = useRef<{ payload: string; id: string } | null>(null),
    dirty = !!draft || !!variantProduct || Object.keys(changes).length > 0;
  const loadGeneration = useRef(0);
  async function load() {
    const ticket = ++loadGeneration.current;
    const [next, catalogResult, formulasResult] = await Promise.all([
      request("price_list_command", {
        p_company: company,
        p_action: "list",
      }),
      request("formula_catalog", { p_company: company }).then(
        (value) => ({ value, error: null }),
        (error) => ({ value: null, error }),
      ),
      request("formula_command", { p_company: company, p_action: "list" }).then(
        (value) => ({ value, error: null }),
        (error) => ({ value: null, error }),
      ),
    ]);
    if (ticket !== loadGeneration.current) return;
    const costError = catalogResult.error || formulasResult.error;
    setCosts({
      company,
      catalog: catalogResult.value,
      formulas: formulasResult.value || [],
      error: costError
        ? costError.code === "42501"
          ? "Sin permiso para consultar costos"
          : "No se pudieron cargar los costos"
        : "",
    });
    setData(next);
    setSelected((old) =>
      next.lists.some((l: Row) => l.id === old)
        ? old
        : next.lists.find((l: Row) => l.is_base)?.id || next.lists[0]?.id || "",
    );
  }
  usePriceRefresh(company,()=>{load().catch(e=>state.setError(e.message));});
  useEffect(() => {
    state.run(load);
    return () => {
      loadGeneration.current++;
    };
  }, [company]);
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  const [quickFilter,setQuickFilter]=useState("all");
  const marginRanges=useMarginRanges();
  const unitPriceFormat = new Intl.NumberFormat("es-GT", {
    style: "currency",
    currency: data.currency,
    maximumFractionDigits: 4,
  });
  const list = data.lists.find((l: Row) => l.id === selected),
    base = data.lists.find((l: Row) => l.is_base);
  const allRows: Row[] = data.products
    .flatMap((p: Row) => {
      const variants = data.variants
        .filter((v: Row) => v.product_id === p.id)
        .sort(
          (a: Row, b: Row) =>
            Number(a.weight_min ?? Infinity) -
              Number(b.weight_min ?? Infinity) || a.name.localeCompare(b.name),
        );
      return variants.length
        ? variants.map((v: Row) => {
            const e = data.entries.find(
              (e: Row) => e.list_id === selected && e.variant_id === v.id,
            );
            return {
              product: p,
              variant: v,
              entry: e,
              ...(changes[v.id] || {}),
            };
          })
        : [{ product: p, variant: null }];
    })
    .sort(
      (a: Row, b: Row) =>
        a.product.name.localeCompare(b.product.name) ||
        Number(a.variant?.weight_min ?? Infinity) -
          Number(b.variant?.weight_min ?? Infinity),
    );
  const rowRanks = new Map(rowOrder.map((id, index) => [id, index]));
  const rows = allRows
    .filter((r) =>
      [
        r.product.name,
        r.product.sku,
        r.variant?.name,
        r.variant?.commercial_code,
        r.variant?.sku,
        r.variant ? weightRangeLabel(r.variant) : "",
        ...Object.entries(r.variant?.attributes || {}).flat(),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
    .sort(
      (a, b) =>
        (rowRanks.get(a.variant?.id || a.product.id) ?? Infinity) -
        (rowRanks.get(b.variant?.id || b.product.id) ?? Infinity),
    );
  function current(r: Row): Row {
    return (
      changes[r.variant.id] || {
        id: r.entry?.id || "",
        revision: r.entry?.revision || 0,
        variant_id: r.variant.id,
        price: r.entry?.price ?? "",
        active: r.entry?.active ?? false,
      }
    );
  }
  function edit(r: Row, patch: Row) {
    setChanges((old) => ({
      ...old,
      [r.variant.id]: { ...current(r), ...patch },
    }));
    state.setError("");
  }
  async function discard() {
    if (
      dirty &&
      !(await confirmAction("Hay cambios sin guardar. ¿Salir sin guardar?"))
    )
      return false;
    setDraft(null);
    setChanges({});
    batch.current = null;
    return true;
  }
  async function select(id: string) {
    if (id === selected) return;
    if (await discard()) setSelected(id);
  }
  async function editList(row?: Row) {
    if (!(await discard())) return;
    setDraft(row ? { ...row } : { name: "", active: true, is_base: false });
  }
  async function saveList() {
    if (!draft) return;
    if (
      draft.is_base &&
      base &&
      base.id !== draft.id &&
      !(await confirmAction(
        "La lista «" +
          draft.name +
          "» reemplazará a «" +
          base.name +
          "» como lista base. ¿Confirmar?",
        { title: "Cambiar lista base" },
      ))
    )
      return;
    await state.run(async () => {
      const saved = await request("price_list_command", {
        p_company: company,
        p_action: "save_list",
        p_data: { ...draft, expected_base_id: base?.id || null },
      });
      setDraft(null);
      setSelected(saved.id);
      await load();
      pricesChanged(company);
      state.setNotice("Lista guardada.");
    });
  }
  async function deleteList() {
    if (!list || !(await discard())) return;
    if (
      !(await confirmAction(
        "¿Eliminar la lista «" +
          list.name +
          "» y sus precios sin historial? Si tiene referencias históricas, se conservará.",
        { title: "Eliminar lista" },
      ))
    )
      return;
    await state.run(async () => {
      await request("price_list_command", {
        p_company: company,
        p_action: "delete_list",
        p_data: { id: list.id, revision: list.revision },
      });
      await load();
      pricesChanged(company);
      state.setNotice("Lista eliminada.");
    });
  }
  async function deleteEntry(r: Row) {
    const value = current(r);
    if (value.delete) {
      edit(r, { delete: false });
      return;
    }
    if (!value.id) {
      setChanges((old) => {
        const next = { ...old };
        delete next[r.variant.id];
        return next;
      });
      return;
    }
    if (
      await confirmAction(
        "¿Eliminar el precio de " +
          r.variant.name +
          " de esta lista al guardar los cambios? Si tiene historial, deberás desactivarlo.",
        { title: "Eliminar precio", confirmText: "Eliminar", danger: true },
      )
    )
      edit(r, { delete: true });
  }
  async function saveGrid() {
    const values = Object.values(changes).filter((v) => v.id || v.price !== "");
    if (!values.length) {
      setChanges({});
      return;
    }
    if (values.length > 500) {
      state.setError("Guarda como máximo 500 cambios a la vez.");
      return;
    }
    if (
      values.some(
        (v) =>
          !v.delete &&
          (parseNumber(String(v.price)) === null ||
            parseNumber(String(v.price))! < 0),
      )
    ) {
      state.setError("Indica precios válidos, mayores o iguales a cero.");
      return;
    }
    await state.run(async () => {
      const payload = {
        list_id: selected,
        rows: values.map((v) => ({
          ...v,
          price: v.delete ? undefined : parseNumber(String(v.price)),
        })),
      };
      const encoded = JSON.stringify(payload);
      if (!batch.current || batch.current.payload !== encoded)
        batch.current = { payload: encoded, id: crypto.randomUUID() };
      await request("price_list_command", {
        p_company: company,
        p_action: "save_grid",
        p_data: { ...payload, batch_id: batch.current.id },
      });
      setChanges({});
      batch.current = null;
      await load();
      pricesChanged(company);
      state.setNotice(values.length + " precio(s) guardados.");
    });
  }
  function paste(e: React.ClipboardEvent<HTMLInputElement>, r: Row) {
    const text = e.clipboardData
      .getData("text/plain")
      .replace(/\r/g, "")
      .trimEnd();
    if (!text.includes("\n")) return;
    e.preventDefault();
    const lines = text.split("\n");
    if (lines.some((s) => s.includes("\t"))) {
      state.setError(
        "Copia solamente la columna de precios para pegarlos en orden.",
      );
      return;
    }
    const targets = gridRows.filter((x) => x.v).map((x) => x.r),
      start = targets.findIndex((x) => x.variant.id === r.variant.id);
    if (
      start < 0 || start + lines.length > targets.length ||
      lines.some((s) => parseNumber(s) === null || parseNumber(s)! < 0)
    ) {
      state.setError(
        "El pegado contiene precios inválidos o supera las variantes visibles.",
      );
      return;
    }
    const edits: Record<string, Row> = {};
    lines.forEach((s, i) => {
      const row = targets[start + i];
      edits[row.variant.id] = {
        ...current(row),
        price: parseNumber(s),
        active: true,
        delete: false,
      };
    });
    setChanges((old) => ({ ...old, ...edits }));
    state.setNotice(
      lines.length + " precios pegados. Revisa y guarda los cambios.",
    );
  }
  const gridRows=rows.map(r=>{
    const v = r.variant,
      value = v ? current(r) : null;
    const reference =
      v &&
      costs.catalog?.presentations?.find(
        (p: Row) => p.id === v.id,
      );
    const previewReference =
      list?.is_base && value
        ? {
            ...reference,
            id: v?.id,
            currency: data.currency,
            price:
              value.active && !value.delete
                ? parseNumber(String(value.price))
                : null,
          }
        : reference;
    const estimate =
      v &&
      costs.company === company &&
      costs.catalog &&
      !costs.error
        ? priceCost(
            v,
            costs.formulas,
            costs.catalog,
            previewReference,
          )
        : {
            cost: null,
            reason:
              (costs.company === company && costs.error) ||
              "Pendiente",
            source: "",
          };
    const price =
      value && !value.delete && value.active
        ? parseNumber(String(value.price))
        : null;
    const measure = v ? presentationMeasure(v) : null;
    const rate = price != null && measure ? price / measure.quantity : null;
    const unitPrice = rate != null && Number.isFinite(rate) ? rate : null;
    const costPerMeasure = estimate.cost != null && measure
      ? estimate.cost / measure.quantity
      : null;
    const margin =
      estimate.cost != null && price != null
        ? price - estimate.cost
        : null;
    return {r,v,value,estimate,price,measure,unitPrice,costPerMeasure,margin};
  }).filter(({r,v,value,estimate,price,margin})=>{
    switch(quickFilter){
      case "unpriced":return price==null;
      case "uncosted":return estimate.cost==null;
      case "low":return margin!=null&&price!=null&&price>0&&marginRange(margin/price*100,marginRanges)===marginRanges[0];
      case "inactive":return !r.product.active||(v&&!v.active)||(value?.id&&!value.active);
      default:return true;
    }
  });
  const measureMoney=(value:number)=>unitPriceFormat.format(value).replace(/^GTQ\s*/,"Q");
  const modifiedCount = Object.keys(changes).length;
  const deletePriceButton = (row: Row, value: Row) => <AppButton type="button"
    className={`secondary catalog-icon-button${value.delete ? "" : " price-delete-icon"}`}
    iconKey={value.delete ? "action.back" : "action.delete"}
    aria-label={value.delete ? "Conservar precio" : "Eliminar precio"}
    title={value.delete ? "Conservar precio" : "Eliminar precio"}
    disabled={state.busy || !list?.active} onClick={() => deleteEntry(row)} />;
  const renderPriceDetails = ({v,estimate,price,measure,unitPrice,costPerMeasure,margin}: (typeof gridRows)[number]) => {
    const groups = [
      { title: "Costos", items: [
        ["Fabricación", estimate.manufacturingCost == null ? null : money(estimate.manufacturingCost,data.currency)],
        ["Gastos adicionales", estimate.expenses == null ? null : money(estimate.expenses,data.currency)],
        ["Costo total", money(estimate.cost,data.currency)],
      ] },
      { title: "Rentabilidad", items: [
        ["Diferencia precio/costo", money(margin,data.currency)],
        ["Margen", price!=null&&price>0&&margin!=null ? <MarginBadge value={margin/price*100}/> : "Pendiente"],
        ["Recargo sobre costo", margin!=null&&estimate.cost>0 ? (margin/estimate.cost*100).toFixed(2)+" %" : null],
      ] },
      { title: "Características y valores unitarios", items: [
        ["Peso promedio", estimate.midpoint != null ? Number(estimate.midpoint).toLocaleString("es-GT",{maximumFractionDigits:4})+" g" : null],
        ["Rango de peso", v?.weight_min != null && v?.weight_max != null ? weightRangeLabel(v).replace(/ g/g, "\u00a0g") : null],
        [`Costo / ${measure?.unit ?? ""}`, measure ? costPerMeasure==null?"Pendiente":measureMoney(costPerMeasure) : null],
        [`Venta / ${measure?.unit ?? ""}`, measure ? unitPrice==null?"Pendiente":measureMoney(unitPrice) : null],
      ] },
    ] as const;
    return <>
      <div className="price-detail-groups">{groups.map(({ title,items }) => {
        const applicable = items.filter(([,value])=>value!=null);
        if (!applicable.length) return null;
        return <dl aria-label={title} className="price-detail-values" key={title}>
          {applicable.map(([label,value])=>
            <div key={label} className={label==="Costo total" ? "price-detail-total" : undefined}>
              <dt>{label}</dt><dd>{value}</dd>
            </div>)}
        </dl>;
      })}</div>
      {(estimate.reason || estimate.source) && <small>{estimate.reason || estimate.source}</small>}
      {measure?.estimated && <small>Importes por unidad de medida según peso promedio del rango.</small>}
    </>;
  };
  return (
    <section className="catalog additional-cost-settings price-lists">
      <div className="price-list-toolbar">
      <AdminHeading title="Listas de precios">
        <div className="actions">
          <AppButton
            iconKey="action.add"
            aria-label="Nueva lista"
            disabled={state.busy}
            onClick={() => editList()}
          >
            Nueva
          </AppButton>
          <AppButton
            iconKey="action.refresh"
            aria-label="Actualizar" title="Actualizar"
            className="secondary catalog-icon-button"
            disabled={state.busy}
            onClick={async () => {
              if (await discard()) state.run(load);
            }}
          >
            ×
          </AppButton>
          {list && !draft && <ProductionMenu document="la lista de precios">
            <AppButton className="secondary" iconKey="action.delete" disabled={state.busy || list.is_base}
              onClick={deleteList}>Eliminar lista</AppButton>
          </ProductionMenu>}
        </div>
      </AdminHeading>
      {!draft && <>
          <div className="price-list-picker">
            <div className="price-list-selector">
              <SearchSelect
                aria-label="Lista de precios"
                value={selected}
                disabled={state.busy}
                onChange={(e) => select(e.target.value)}
              >
                <option value="">Seleccionar lista</option>
                {data.lists.map((l: Row) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                    {l.is_base ? " · Base" : ""}
                    {!l.active ? " · Inactiva" : ""}
                  </option>
                ))}
              </SearchSelect>
              <ChevronDown size={16} aria-hidden="true" />
            </div>
            {list && (
                  <AppButton
                    className="secondary catalog-icon-button"
                    disabled={state.busy}
                    iconKey="action.edit"
                    aria-label="Editar lista" title="Editar lista"
                    onClick={() => editList(list)}
                  >
                    ×
                  </AppButton>
            )}
          </div>
          <div className="price-list-search">
            <SearchField
              aria-label="Buscar precio"
              placeholder="Producto, SKU o variante…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="commercial-toggle supply-filters" role="group" aria-label="Filtros de precios">
            {[["all","Todos"],["unpriced","Sin precio"],["uncosted","Sin costo"],["low","Margen bajo"],["inactive","Inactivos"]].map(([key,label])=><button type="button" key={key} className="secondary" aria-pressed={quickFilter===key} onClick={()=>setQuickFilter(key)}>{label}</button>)}
          </div>
      </>}
      </div>
      {state.error && (
        <p role="alert" className="error">
          <AppIcon name="status.error" />
          {state.error}
        </p>
      )}
      {state.notice && <p role="status">{state.notice}</p>}
      {draft ? (
        <form
          data-dirty-managed
          onSubmit={(e) => {
            e.preventDefault();
            saveList();
          }}
        >
          <fieldset className="settings-grid" disabled={state.busy}>
            <legend>{draft.id ? "Editar lista" : "Nueva lista"}</legend>
            <label>
              Nombre
              <input
                required
                maxLength={120}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            <label>
              Lista base
              <SearchSelect
                value={String(draft.is_base)}
                onChange={(e) =>
                  setDraft({ ...draft, is_base: e.target.value === "true" })
                }
              >
                <option value="false">No</option>
                <option value="true">Sí</option>
              </SearchSelect>
            </label>
            <label>
              Estado
              <SearchSelect
                value={String(draft.active)}
                onChange={(e) =>
                  setDraft({ ...draft, active: e.target.value === "true" })
                }
              >
                <option value="true">Activa</option>
                <option value="false">Inactiva</option>
              </SearchSelect>
            </label>
            <div className="form-actions form-wide">
              <AppButton iconKey="action.save">Guardar cambios</AppButton>
              <AppButton
                className="secondary"
                type="button"
                iconKey="action.cancel"
                onClick={discard}
              >
                Cancelar
              </AppButton>
            </div>
          </fieldset>
        </form>
      ) : (
        <>
          <div className="table-wrap supply-price-desktop">
            <ResponsiveTable
              onSortRows={(indexes) =>
                setRowOrder(
                  indexes.map((i) => gridRows[i].v?.id || gridRows[i].r.product.id),
                )
              }
            >
              <thead>
                <tr>
                  <th>Producto</th>
                  <th>SKU</th>
                  <th>Variante</th>
                  <th>Peso</th>
                  <th>Atributos</th>
                  <th>
                    Precio {data.currency === "GTQ" ? "Q" : data.currency}
                  </th>
                  <th>Costo total estimado / unidad</th>
                  <th>
                    Margen y diferencia aprox.<small>Precio − costo</small>
                  </th>
                  <th>Costo estimado por UM</th>
                  <th>Precio de venta por UM</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {gridRows.map(({r,v,value,estimate,price,measure,unitPrice,costPerMeasure,margin}) => {
                  return (
                    <tr
                      key={v?.id || r.product.id}
                      className={value?.delete ? "price-pending-delete" : ""}
                    >
                      <td className="admin-name">{r.product.name}</td>
                      <td>{v?.sku || r.product.sku || "—"}</td>
                      <td className="admin-name">
                        {v ? variantLabel(v) : "Sin variantes comerciales"}
                      </td>
                      <td>{v ? weightRangeLabel(v) : "—"}</td>
                      <td>
                        {Object.entries(v?.attributes || {})
                          .map(([k, v]) => k + ": " + v)
                          .join(" · ") || "—"}
                      </td>
                      <td>
                        {v ? (
                          <MoneyInput
                            currency={data.currency} compact
                            aria-label={"Precio de " + v.name}
                            type="number"
                            min="0"
                            step="any"
                            placeholder="Pendiente"
                            disabled={
                              state.busy || !list?.active || value!.delete
                            }
                            value={value!.price}
                            onPaste={(e) => paste(e, r)}
                            onChange={(e) =>
                              edit(r, {
                                price: e.target.value,
                                active: !value!.id ? true : value!.active,
                              })
                            }
                          />
                        ) : (
                          <span>Pendiente</span>
                        )}
                      </td>
                      <td
                        className="price-estimate"
                        data-sort-value={estimate.cost ?? ""}
                      >
                        {estimate.cost == null
                          ? "Pendiente"
                          : money(estimate.cost, data.currency)}
                      </td>
                      <td
                        data-mobile-visible
                        data-sort-value={margin ?? ""}
                        className={
                          margin == null
                            ? "price-estimate"
                            : margin < 0
                              ? "price-estimate margin-negative"
                              : margin > 0
                                ? "price-estimate margin-positive"
                                : "price-estimate"
                        }
                      >
                        {margin == null
                          ? "Pendiente"
                          : money(margin, data.currency)}
                        {margin != null && (
                          <>
                            <small>
                              Margen / venta:{" "}
                              {price != null && price > 0 ? (
                                <MarginBadge value={(margin / price) * 100} />
                              ) : (
                                "Pendiente"
                              )}
                            </small>
                            <small>
                              Recargo / costo:{" "}
                              {estimate.cost != null && estimate.cost > 0
                                ? ((margin / estimate.cost) * 100).toFixed(2) +
                                  " %"
                                : "Pendiente"}
                            </small>
                          </>
                        )}
                      </td>
                      <td className="price-estimate" data-sort-value={costPerMeasure ?? ""}>
                        {costPerMeasure == null || !measure
                          ? "Pendiente"
                          : <>{measureMoney(costPerMeasure)} / {measure.unit}
                              {measure.estimated && <small>Según peso promedio del rango</small>}</>}
                      </td>
                      <td className="price-estimate" data-sort-value={unitPrice ?? ""}>
                        {unitPrice == null || !measure
                          ? "Pendiente"
                          : <>{measureMoney(unitPrice)} / {measure.unit}
                              {measure.estimated && <small>Según peso promedio del rango</small>}</>}
                      </td>
                      <td>
                        {v ? (
                          <SearchSelect
                            aria-label={"Estado del precio de " + v.name}
                            disabled={
                              state.busy ||
                              !list?.active ||
                              value!.delete ||
                              (!value!.id && value!.price === "")
                            }
                            value={value!.active ? "active" : "inactive"}
                            onChange={(e) =>
                              edit(r, { active: e.target.value === "active" })
                            }
                          >
                            {!value!.id && value!.price === "" ? (
                              <option value="inactive">Pendiente</option>
                            ) : (
                              <>
                                <option value="active">Activo</option>
                                <option value="inactive">Inactivo</option>
                              </>
                            )}
                          </SearchSelect>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="actions">
                        {!v && r.product.active && (
                          <AppButton
                            type="button"
                            className="secondary"
                            iconKey="action.add"
                            disabled={state.busy}
                            onClick={() => setVariantProduct(r.product)}
                          >
                            Crear variante
                          </AppButton>
                        )}
                        {v && (value!.id || changes[v.id]) && deletePriceButton(r, value!)}
                        {v && <details className="commercial-details price-card-details">
                          <summary>Detalles del precio</summary>
                          {renderPriceDetails({r,v,value,estimate,price,measure,unitPrice,costPerMeasure,margin})}
                        </details>}
                      </td>
                    </tr>
                  );
                })}
                {!gridRows.length && (
                  <tr>
                    <td colSpan={12}>No hay productos para esta búsqueda.</td>
                  </tr>
                )}
              </tbody>
            </ResponsiveTable>
          </div>
          <div className="supply-price-mobile">{gridRows.map(row => {
            const {r,v,value,estimate,price,margin}=row;
            return <article className="commercial-card" key={v?.id||r.product.id}>
              <header className="price-card-heading">
                <strong>{r.product.name}</strong>
                <small>{[v?.sku || r.product.sku, v?.commercial_code].filter(Boolean).filter((code,index,all)=>all.indexOf(code)===index).join(" · ")}</small>
                {v && <small>{[v.name, v.weight_min != null && v.weight_max != null ? weightRangeLabel(v) : "",
                  ...Object.entries(v.attributes || {}).map(([key,value])=>`${key}: ${value}`)].filter(Boolean).join(" · ")}</small>}
              </header>
              <div className="supply-price-metrics">
                <label>Precio <span className="price-metric-value">{v ? <MoneyInput compact currency={data.currency} aria-label={"Precio de "+v.name}
                  min="0" value={value!.price} placeholder="Pendiente" disabled={state.busy||!list?.active||value!.delete}
                  onPaste={e=>paste(e,r)} onChange={e=>edit(r,{price:e.target.value,active:!value!.id||value!.active})}/> : <strong>—</strong>}</span></label>
                <div>Costo <span className="price-metric-value"><strong>{money(estimate.cost,data.currency)}</strong></span></div>
                <div>Margen <span className="price-metric-value"><MarginBadge stacked value={price!=null&&price>0&&margin!=null?margin/price*100:null}/></span></div>
              </div>
              <details className="commercial-details price-card-details"><summary>Detalles del precio</summary>
                {renderPriceDetails(row)}
                <div className="price-card-actions">
                  {v ? <label>Estado <SearchSelect aria-label={"Estado del precio de " + v.name} value={value!.active?"active":"inactive"}
                    disabled={state.busy||!list?.active||value!.delete||(!value!.id&&value!.price==="")} onChange={e=>edit(r,{active:e.target.value==="active"})}>
                    {!value!.id&&value!.price==="" ? <option value="inactive">Pendiente</option> : <>
                      <option value="active">Activo</option><option value="inactive">Inactivo</option>
                    </>}
                  </SearchSelect></label> : r.product.active && <AppButton className="secondary" onClick={()=>setVariantProduct(r.product)}>Crear variante</AppButton>}
                  {v && (value!.id||changes[v.id]) && deletePriceButton(r, value!)}
                </div>
              </details>
            </article>;
          })}{!gridRows.length&&<p>No hay productos para estos filtros.</p>}</div>
          {modifiedCount > 0 && <div className="supply-footer price-list-savebar">
            <small>{modifiedCount} {modifiedCount === 1 ? "registro modificado" : "registros modificados"}</small>
            <div>
              <AppButton className="secondary" iconKey="action.cancel" disabled={state.busy} onClick={discard}>Descartar</AppButton>
              <AppButton iconKey="action.save" disabled={state.busy || !list?.active} onClick={saveGrid}>Guardar</AppButton>
            </div>
          </div>}
        </>
      )}
      {variantProduct && (
        <VariantManager
          company={company}
          product={variantProduct}
          onClose={() => setVariantProduct(null)}
          onChanged={load}
        />
      )}
    </section>
  );
}
import { variantLabel } from "./variant-label";
