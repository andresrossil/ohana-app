import { useId, useMemo, useState } from "react";
import type { ClipboardEvent, KeyboardEvent } from "react";
import { X, ChevronDown, ChevronRight } from "lucide-react";
import { purchaseLineTotal, purchaseUnitPrice, purchasePricePolicy, purchaseClipboardMatrix, normalizePurchaseNumber } from "./purchase-line-model";
import { adminMoney as money } from "./admin-presentation";
import ResponsiveTable from "./ResponsiveTable";
import type { Row } from "./operations";

const fields = ["material", "presentation", "quantity", "unit", "unit_price", "discount", "total", "notes"] as const;
type Field = typeof fields[number];
const normal = (value: unknown) => String(value ?? "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");
const emptyLine = () => ({ _editor_id: crypto.randomUUID(), material: "", presentation: "", unit: "", quantity: "", unit_price: "", discount: "", price_policy: "update", notes: "" });

export default function PurchaseLinesEditor({ lines, materials, units, presentations, prices, supplier, currency, editable, busy, planLines, onChange }: {
  lines: Row[]; materials: Row[]; units: Row[]; presentations: Row[]; prices: Row[]; supplier: string; currency: string;
  editable: boolean; busy: boolean; planLines: Row[]; onChange: (lines: Row[]) => void;
}) {
  const materialList = useId(), presentationList = useId(), unitList = useId();
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set([0]));
  const [invalid, setInvalid] = useState<Set<string>>(() => new Set());
  const [totalDrafts, setTotalDrafts] = useState<Record<number, string>>({});
  const writable = editable && !busy;
  const setLine = (index: number, patch: Row) => onChange(lines.map((line, i) => i === index ? { ...line, ...patch } : line));
  const findMaterial = (value: string) => {
    const matches = materials.filter(row => [row.id, row.name, row.sku, row.barcode].some(alias => normal(alias) === normal(value)));
    return matches.length === 1 ? matches[0] : undefined;
  };
  const sortedMaterials = useMemo(() => [...materials].sort((a, b) => String(a.name).localeCompare(String(b.name), "es", { sensitivity: "base" })), [materials]);
  const materialText = (line: Row) => String(line._material_text ?? materials.find(row => row.id === line.material)?.name ?? "");
  const setCell = (index: number, field: Field, value: string) => {
    const item = lines[index];
    const errorKey = `${index}:${field}`;
    setInvalid(previous => { const next = new Set(previous); next.delete(errorKey); return next; });
    if (field === "material") {
      const match = findMaterial(value);
      if (!match) { setLine(index, { material: "", _material_text: value }); setInvalid(previous => new Set(previous).add(errorKey)); return; }
      if (match.id === item.material) { setLine(index, { _material_text: undefined }); return; }
      setLine(index, { supplier: item.supplier ?? supplier, material: match.id, _material_text: undefined, unit: match.unit_id ?? "", presentation: "", quantity: item.quantity || "1", unit_price: item.unit_price || "0" });
      return;
    }
    if (field === "presentation") {
      const options = presentations.filter(row => row.raw_material_id === item.material && (!supplier || row.supplier_id === supplier));
      const offer = options.find(row => [row.id, row.name].some(alias => normal(alias) === normal(value))) ?? (value ? undefined : null);
      if (value && !offer) { setLine(index, { _presentation_text: value }); setInvalid(previous => new Set(previous).add(errorKey)); return; }
      if (!offer) { setLine(index, { presentation: "", _presentation_text: undefined }); return; }
      if (item.presentation === offer.id) { setLine(index, { _presentation_text: undefined }); return; }
      const price = prices.find(row => row.presentation_id === offer.id && row.currency === currency);
      setLine(index, { supplier: offer.supplier_id ?? supplier, presentation: offer.id, _presentation_text: undefined, unit: offer.unit_id, quantity: String(offer.quantity), ...(price && Number(offer.quantity) > 0 ? { unit_price: String(Number(price.amount) / Number(offer.quantity)) } : {}) });
      return;
    }
    if (field === "unit") {
      const material = materials.find(row => row.id === item.material);
      const base = units.find(row => row.id === material?.unit_id);
      const options = units.filter(unit => !base || unit.dimension === base.dimension);
      const unit = options.find(row => [row.id, row.name, row.symbol].some(alias => normal(alias) === normal(value)));
      if (!unit) { setLine(index, { unit: "", _unit_text: value }); setInvalid(previous => new Set(previous).add(errorKey)); return; }
      setLine(index, { unit: unit.id, _unit_text: undefined }); return;
    }
    if (field === "total") { setLine(index, { unit_price: purchaseUnitPrice(item.quantity, value, item.discount) }); return; }
    setLine(index, { [field]: value });
  };
  const remove = (index: number) => {
    const next = lines.filter((_, i) => i !== index);
    onChange(next.length ? next : [{ ...emptyLine(), supplier }]);
    setExpanded(new Set([Math.max(0, index - 1)]));
  };
  const add = (at = lines.length, values: Row = emptyLine()) => {
    const next = [...lines]; next.splice(at, 0, { ...values, supplier }); onChange(next);
    setExpanded(previous => new Set([...previous, at]));
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`[data-purchase-cell="${at}:material"]`)?.focus());
  };
  const onPaste = (event: ClipboardEvent<HTMLTableElement>) => {
    const target = event.target as HTMLElement;
    const cell = target.closest<HTMLElement>("[data-purchase-cell]");
    if (!cell) return;
    const text = event.clipboardData.getData("text/plain");
    if (!text.includes("\t") && !/[\r\n]/.test(text)) return;
    event.preventDefault();
    const [startRow, startField] = String(cell.dataset.purchaseCell).split(":");
    const rowIndex = Number(startRow), fieldIndex = fields.indexOf(startField as Field);
    if (fieldIndex < 0) return;
    const matrix = purchaseClipboardMatrix(text);
    const next = [...lines];
    while (next.length < rowIndex + matrix.length) next.push({ ...emptyLine(), supplier });
    const bad: string[] = [];
    matrix.forEach((row, r) => row.forEach((value, c) => {
      const field = fields[fieldIndex + c]; if (!field) return;
      const index = rowIndex + r, item = next[index];
      if (field === "material") {
        const matched = findMaterial(value);
        next[index] = matched ? matched.id === item.material ? { ...item, supplier: item.supplier ?? supplier, _material_text: undefined } : { ...item, supplier: item.supplier ?? supplier, material: matched.id, _material_text: undefined, unit: matched.unit_id ?? "", presentation: "", quantity: item.quantity || "1", unit_price: item.unit_price || "0" }
          : { ...item, material: "", _material_text: value };
        if (value && !matched) bad.push(`${index}:${field}`);
      } else if (field === "presentation") {
        const options = presentations.filter(row => row.raw_material_id === item.material && (!supplier || row.supplier_id === supplier));
        const offer = options.find(row => [row.id, row.name].some(alias => normal(alias) === normal(value)));
        if (value && !offer) { next[index] = { ...item, _presentation_text: value }; bad.push(`${index}:${field}`); }
        else if (!value) next[index] = { ...item, presentation: "", _presentation_text: undefined };
        else {
          if (item.presentation === offer?.id) { next[index] = { ...item, _presentation_text: undefined }; return; }
          const price = prices.find(row => row.presentation_id === offer?.id && row.currency === currency);
          next[index] = { ...item, supplier: offer?.supplier_id ?? supplier, presentation: offer?.id ?? "", _presentation_text: undefined, unit: offer?.unit_id ?? item.unit, quantity: String(offer?.quantity ?? item.quantity), ...(price && Number(offer?.quantity) > 0 ? { unit_price: String(Number(price.amount) / Number(offer?.quantity)) } : {}) };
        }
      } else if (field === "unit") {
        const material = materials.find(row => row.id === item.material), base = units.find(row => row.id === material?.unit_id);
        const unit = units.find(row => (!base || row.dimension === base.dimension) && [row.id, row.name, row.symbol].some(alias => normal(alias) === normal(value)));
        next[index] = unit ? { ...item, unit: unit.id, _unit_text: undefined } : { ...item, unit: "", _unit_text: value };
        if (value && !unit) bad.push(`${index}:${field}`);
      } else if (field === "total") next[index] = { ...item, unit_price: purchaseUnitPrice(item.quantity, normalizePurchaseNumber(value), item.discount) };
      else next[index] = { ...item, [field]: ["quantity", "unit_price", "discount"].includes(field) ? normalizePurchaseNumber(value) : value };
    }));
    onChange(next); setInvalid(new Set(bad));
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`[data-purchase-cell="${rowIndex}:${fields[fieldIndex]}"]`)?.focus());
  };
  const onSortRows = (indexes: number[]) => onChange(indexes.map(index => lines[index]).filter(Boolean));
  const materialControl = (item: Row, index: number) => <div className="purchase-grid-material">
    <input data-purchase-cell={`${index}:material`} list={materialList} value={materialText(item)} disabled={!writable} aria-label={`Material, línea ${index + 1}`}
      aria-invalid={invalid.has(`${index}:material`) || undefined} className={invalid.has(`${index}:material`) ? "purchase-cell-invalid" : ""}
      onKeyDown={moveOnEnter} onChange={event => { const value = event.target.value; const match = findMaterial(value); if (match) setCell(index, "material", value); else setLine(index, { material: "", _material_text: value }); }}
      onBlur={event => { if (event.currentTarget.value) setCell(index, "material", event.currentTarget.value); }} />
    {item.material && <small>{materials.find(row => row.id === item.material)?.sku ?? ""}</small>}
  </div>;
  const presentationControl = (item: Row, index: number) => {
    const options = presentations.filter(row => row.raw_material_id === item.material && (!supplier || row.supplier_id === supplier));
    const selected = options.find(row => row.id === item.presentation);
    const text = String(item._presentation_text ?? selected?.name ?? "");
    return <input data-purchase-cell={`${index}:presentation`} list={`${presentationList}-${index}`} value={text} disabled={!writable || !item.material} aria-label={`Presentación, línea ${index + 1}`} aria-invalid={invalid.has(`${index}:presentation`) || undefined}
      onKeyDown={moveOnEnter} className={invalid.has(`${index}:presentation`) ? "purchase-cell-invalid" : ""} onChange={event => setLine(index, { _presentation_text: event.target.value })} onBlur={event => setCell(index, "presentation", event.currentTarget.value)} />;
  };
  const unitControl = (item: Row, index: number) => {
    const material = materials.find(row => row.id === item.material), base = units.find(row => row.id === material?.unit_id);
    const options = units.filter(unit => !base || unit.dimension === base.dimension);
    const selected = options.find(row => row.id === item.unit);
    return <input data-purchase-cell={`${index}:unit`} list={`${unitList}-${index}`} value={String(item._unit_text ?? selected?.name ?? selected?.symbol ?? "")} disabled={!writable || !item.material} aria-label={`Unidad, línea ${index + 1}`} aria-invalid={invalid.has(`${index}:unit`) || undefined}
      onKeyDown={moveOnEnter} className={invalid.has(`${index}:unit`) ? "purchase-cell-invalid" : ""} onChange={event => setLine(index, { _unit_text: event.target.value })} onBlur={event => setCell(index, "unit", event.currentTarget.value)} />;
  };
  const moveOnEnter = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.currentTarget instanceof HTMLTextAreaElement) return;
    if (!event.currentTarget.closest(".purchase-lines-desktop")) return;
    event.preventDefault();
    const controls = Array.from(document.querySelectorAll<HTMLElement>(".purchase-lines-desktop [data-purchase-cell]:not(:disabled)"));
    controls[controls.indexOf(event.currentTarget) + 1]?.focus();
  };
  const input = (field: Field, item: Row, index: number, label: string, value: unknown, type = "text") => {
    const rowKey = String(item._editor_id ?? item.id ?? index);
    return <input data-purchase-cell={`${index}:${field}`} aria-label={`${label}, línea ${index + 1}`} type={type} value={field === "total" ? totalDrafts[rowKey] ?? String(value ?? "") : String(value ?? "")} disabled={!writable} min={type === "number" ? "0" : undefined} step={type === "number" ? "any" : undefined}
      onKeyDown={moveOnEnter} onBlur={field === "total" ? () => setTotalDrafts(previous => { const next = { ...previous }; delete next[rowKey]; return next; }) : undefined}
      onChange={event => { if (field === "total") setTotalDrafts(previous => ({ ...previous, [rowKey]: event.target.value })); setCell(index, field, event.target.value); }} />;
  };
  const note = (item: Row, index: number) => <textarea data-purchase-cell={`${index}:notes`} aria-label={`Nota para el proveedor, línea ${index + 1}`} value={String(item.notes ?? planLines.find(row => row.id === item.plan_line)?.notes ?? "")} disabled={!writable} onKeyDown={moveOnEnter} onChange={event => setCell(index, "notes", event.target.value)} />;
  const pricePolicy = (item: Row, index: number) => <label className="purchase-price-update"><input type="checkbox" checked={purchasePricePolicy(item) === "update"} disabled={!writable || !supplier} onChange={event => setLine(index, { price_policy: event.target.checked ? "update" : "keep" })}/>Actualizar precio vigente</label>;
  const comparison = (item: Row) => {
    if (!item.material || !item.unit || !supplier) return null;
    const offer = presentations.find(row => row.id === item.presentation) ?? presentations.find(row => row.raw_material_id === item.material && row.supplier_id === supplier && row.unit_id === item.unit && Number(row.quantity) === 1);
    const current = offer && prices.find(row => row.presentation_id === offer.id && row.currency === currency);
    const next = Number(item.quantity) > 0 ? ((Number(item.quantity) * Number(item.unit_price) - Number(item.discount || 0)) / Number(item.quantity)) * Number(offer?.quantity ?? 1) : null;
    if (next == null || !Number.isFinite(next)) return null;
    const unit = units.find(row => row.id === (offer?.unit_id ?? item.unit))?.symbol ?? "";
    if (!current) return <small data-change="new">Nuevo precio · {money(next, currency)} / {offer?.name ?? unit}</small>;
    const difference = next - Number(current.amount), change = Math.abs(difference) < .00005 ? "same" : difference < 0 ? "down" : "up";
    return <small data-change={change}>Vigente {money(current.amount, currency)} · Nuevo {money(next, currency)} · {difference > 0 ? "+" : ""}{money(difference, currency)} / {offer?.name ?? unit}</small>;
  };
  const row = (item: Row, index: number) => <tr key={item._editor_id ?? item.id ?? index} data-sort-row={index}>
    <td>{materialControl(item, index)}{comparison(item)}</td><td>{presentationControl(item, index)}</td>
    <td>{input("quantity", item, index, "Cantidad", item.quantity, "number")}</td><td>{unitControl(item, index)}</td>
    <td>{input("unit_price", item, index, "Precio unitario", item.unit_price, "number")}</td>
    <td>{input("discount", item, index, "Descuento", item.discount, "number")}</td>
    <td>{input("total", item, index, `Total (${currency})`, purchaseLineTotal(item.quantity, item.unit_price, item.discount)?.toFixed(2) ?? "", "number")}</td>
    <td>{note(item, index)}{pricePolicy(item, index)}</td><td><button type="button" className="purchase-grid-remove" disabled={!writable} aria-label={`Eliminar línea ${index + 1}`} title="Eliminar línea" onClick={() => remove(index)}><X size={16}/></button></td>
  </tr>;
  return <section className="purchase-lines-editor" aria-label="Materiales de la compra">
    <h3>Materiales <span className="purchase-material-count">{lines.filter(item => item.material).length}</span></h3>
    <datalist id={materialList}>{sortedMaterials.flatMap(row => [row.name, row.sku, row.barcode].filter(Boolean).map((value, i) => <option key={`${row.id}-${i}`} value={value} />))}</datalist>
    {lines.map((item, index) => {
      const material = materials.find(row => row.id === item.material), base = units.find(row => row.id === material?.unit_id);
      const availableUnits = units.filter(unit => !base || unit.dimension === base.dimension);
      return <span key={`line-lists-${index}`} hidden>
        <datalist id={`${presentationList}-${index}`}>{presentations.filter(row => row.raw_material_id === item.material && (!supplier || row.supplier_id === supplier)).map(row => <option key={row.id} value={row.name} />)}</datalist>
        <datalist id={`${unitList}-${index}`}>{availableUnits.map(row => <option key={row.id} value={row.name} />)}{availableUnits.map(row => <option key={`${row.id}-symbol`} value={row.symbol} />)}</datalist>
      </span>;
    })}
    <div className="purchase-lines-desktop" onPaste={onPaste}>
      <div className="purchase-lines-scroll"><ResponsiveTable mobileTable sortable onSortRows={onSortRows}>
        <thead><tr>{["Material", "Presentación", "Cantidad", "Unidad de medida", "Precio unitario", "Descuento", `Total (${currency})`, "Nota para el proveedor", ""].map((label, i) => <th key={i}>{label}</th>)}</tr></thead>
        <tbody>{lines.map((item, index) => row(item, index))}</tbody>
      </ResponsiveTable></div>
      <button type="button" className="purchase-lines-add" disabled={!writable || lines.length >= 100} onClick={() => add()}>+ Agregar línea</button>
    </div>
    <div className="purchase-lines-mobile">
      {lines.map((item, index) => {
        const isOpen = expanded.has(index), name = materials.find(row => row.id === item.material)?.name ?? materialText(item) ?? "Línea nueva";
        return <article className="purchase-line-card" key={item._editor_id ?? item.id ?? index}>
          <header><button type="button" className="purchase-line-expand" aria-expanded={isOpen} onClick={() => setExpanded(previous => { const next = new Set(previous); isOpen ? next.delete(index) : next.add(index); return next; })}>{isOpen ? <ChevronDown size={16}/> : <ChevronRight size={16}/>}<span>{name || "Línea nueva"}</span></button>
            <button type="button" className="purchase-grid-remove" disabled={!writable} aria-label={`Eliminar línea ${index + 1}`} onClick={() => remove(index)}><X size={16}/></button></header>
          <div className="purchase-line-summary"><span>{item.quantity || "—"} {units.find(row => row.id === item.unit)?.symbol}</span><span>{item.unit_price ? money(item.unit_price, currency, 6) : "—"}</span><strong>{money(purchaseLineTotal(item.quantity, item.unit_price, item.discount), currency)}</strong></div>
          {isOpen && <div className="purchase-line-card-fields">
            <label className="wide">Material{materialControl(item, index)}</label><label className="wide">Presentación{presentationControl(item, index)}</label>
            <label>Cantidad{input("quantity", item, index, "Cantidad", item.quantity, "number")}</label><label>Unidad de medida{unitControl(item, index)}</label>
            <label>Precio unitario{input("unit_price", item, index, "Precio unitario", item.unit_price, "number")}</label><label>Descuento{input("discount", item, index, "Descuento", item.discount, "number")}</label>
            <label>Total ({currency}){input("total", item, index, `Total (${currency})`, purchaseLineTotal(item.quantity, item.unit_price, item.discount)?.toFixed(2) ?? "", "number")}</label>
            <div className="wide"><label>Nota para el proveedor</label>{note(item, index)}</div>
            <label className="purchase-price-update wide"><input type="checkbox" checked={purchasePricePolicy(item) === "update"} disabled={!writable || !supplier} onChange={event => setLine(index, { price_policy: event.target.checked ? "update" : "keep" })}/>Actualizar precio vigente del material</label>
            {comparison(item)}
          </div>}
        </article>;
      })}
      <button type="button" className="purchase-lines-add" disabled={!writable || lines.length >= 100} onClick={() => add()}>+ Agregar línea</button>
    </div>
  </section>;
}
