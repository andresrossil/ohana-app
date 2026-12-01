import { useState } from "react";
import { purchaseLineTotal, purchaseUnitPrice } from "./purchase-line-model";

export default function PurchaseAmounts({ quantity, price, discount, onQuantity, onPrice, onDiscount, required, quantityRequired, step = "any", currency, quantityLabel = "Cantidad", quantityMinimum, priceLabel = "Precio unitario" }: {
  quantity: string | number; price: string | number; discount?: string | number;
  onQuantity: (value: string) => void; onPrice: (value: string) => void; onDiscount: (value: string) => void;
  required?: boolean; quantityRequired?: boolean; quantityMinimum?: string; step?: string; currency: string; quantityLabel?: string; priceLabel?: string;
}) {
  const [totalText, setTotalText] = useState<string | null>(null);
  const total = purchaseLineTotal(quantity, price, discount);
  return <div className="purchase-amounts">
    <label>{quantityLabel}<input type="number" inputMode="decimal" min={quantityMinimum ?? (step === "1" ? "1" : "0.00000001")} step={step} required={required || quantityRequired}
      value={quantity} onChange={event => onQuantity(event.target.value)} /></label>
    <label>{priceLabel}<input type="number" inputMode="decimal" min="0" step="any" required={required}
      value={price} onChange={event => onPrice(event.target.value)} /></label>
    <label>Descuento ({currency})<input type="number" inputMode="decimal" min="0" step="any"
      value={discount ?? "0"} onChange={event => onDiscount(event.target.value)} /></label>
    <label>Total ({currency})<input type="number" inputMode="decimal" min="0" step="0.01" disabled={!(Number(quantity) > 0)}
      value={totalText ?? total?.toFixed(2) ?? ""} onBlur={() => setTotalText(null)} onChange={event => {
        setTotalText(event.target.value);
        onPrice(purchaseUnitPrice(quantity, event.target.value, discount));
      }} /></label>
  </div>;
}
