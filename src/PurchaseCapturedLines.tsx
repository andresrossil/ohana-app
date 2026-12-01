import ResponsiveTable from "./ResponsiveTable";
import { AppButton } from "./AppIcon";
import { money } from "./operations";

type Line = { key: string | number; material: string; supplier: string; quantity: unknown; total: number | null; currency: string };

export default function PurchaseCapturedLines({ lines, editable, removable = editable, onEdit, onRemove }: {
  lines: Line[]; editable: boolean; removable?: boolean; onEdit: (key: Line["key"]) => void; onRemove: (key: Line["key"]) => void;
}) {
  return <div className="purchase-captured"><ResponsiveTable mobileTable={false} mobileInitiallyExpanded={false} compactRowActions>
    <thead><tr><th>Material</th><th>Proveedor</th><th>Cantidad</th><th>Total</th><th>Acciones</th></tr></thead>
    <tbody>{lines.map(line => <tr key={line.key}>
      <td>{line.material}</td><td>{line.supplier || "—"}</td><td data-sort-value={String(line.quantity)}>{String(line.quantity || "—")}</td>
      <td data-mobile-visible data-sort-value={line.total ?? ""}>{money(line.total, line.currency)}</td>
      <td data-mobile-visible className="actions">
        <AppButton type="button" className="secondary" onClick={() => onEdit(line.key)}>{editable ? "Editar" : "Ver"}</AppButton>
        {removable && <AppButton type="button" className="secondary" onClick={() => onRemove(line.key)}>Quitar</AppButton>}
      </td>
    </tr>)}</tbody>
  </ResponsiveTable></div>;
}
