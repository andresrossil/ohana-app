import { countProgress } from "./inventory-count-progress";

export default function InventoryProgress({ value }: { value: ReturnType<typeof countProgress> }) {
  return <div className="inventory-progress" aria-label="Avance del levantamiento">
    <div aria-live="polite">
      <span>Total <strong>{value.total}</strong></span>
      <span>Contados <strong>{value.counted}</strong></span>
      <span>Pendientes <strong>{value.pending}</strong></span>
      <strong>{value.percent.toLocaleString("es-GT", { maximumFractionDigits: 1 })} %</strong>
    </div>
    <progress aria-label="Porcentaje de avance" max={100} value={value.percent} />
  </div>;
}
