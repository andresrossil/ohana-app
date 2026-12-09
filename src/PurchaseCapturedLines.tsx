import { adminMoney as money } from "./admin-presentation";
import ResponsiveTable from "./ResponsiveTable";
import { AppButton } from "./AppIcon";


type Line = { key: string | number; material: string; supplier: string; quantity: unknown; unit?: string; price?: string; total: number | null; currency: string };

export default function PurchaseCapturedLines({ lines, editable, removable = editable, receipt = false, onEdit, onRemove }: {
  lines: Line[]; editable: boolean; removable?: boolean; receipt?: boolean; onEdit: (key: Line["key"]) => void; onRemove: (key: Line["key"]) => void;
}) {
  return <div className={receipt ? "purchase-captured purchase-receipt-materials" : "purchase-captured"}><ResponsiveTable mobileTable={false} mobileInitiallyExpanded={false} compactRowActions>
    <thead><tr><th>Material</th><th>Proveedor</th><th>Cantidad</th><th>Precio unitario</th><th>Total</th><th>Acciones</th></tr></thead>
    <tbody>{lines.map(line => <tr key={line.key}>
      <td>{line.material}</td><td>{line.supplier || "—"}</td><td data-mobile-visible data-sort-value={String(line.quantity)}>{String(line.quantity || "—")} {line.unit}</td>
      <td data-mobile-visible data-sort-value={line.price ?? ""}>{line.price ? money(line.price,line.currency,8) : "—"}</td>
      <td data-mobile-visible data-sort-value={line.total ?? ""}>{money(line.total, line.currency)}</td>
      <td data-mobile-visible className="actions">
        <AppButton type="button" className="secondary catalog-icon-button" iconKey={editable ? "action.edit" : "action.expand"} aria-label={editable ? "Editar línea" : "Ver línea"} onClick={() => onEdit(line.key)}/>
        {removable && <AppButton type="button" className="secondary danger catalog-icon-button" iconKey="action.delete" aria-label="Quitar línea" onClick={() => onRemove(line.key)}/>}
      </td>
    </tr>)}</tbody>
  </ResponsiveTable></div>;
}
