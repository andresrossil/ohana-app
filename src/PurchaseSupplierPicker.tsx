import { useState } from "react";
import { createPortal } from "react-dom";
import { AppButton, AppIcon } from "./AppIcon";
import BusinessPartners from "./BusinessPartners";

export default function PurchaseSupplierPicker({ onSupplier, company, iconOnly = false }: {
  onSupplier: (id: string) => Promise<void>; company: string; iconOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  return <>
    <AppButton type="button" className="secondary" iconKey={iconOnly ? "action.add" : undefined}
      aria-label="Nuevo proveedor" title="Nuevo proveedor"
      onClick={() => { setError(""); setOpen(true); }}>{iconOnly?<AppIcon name="action.add"/>:"Nuevo proveedor"}</AppButton>
    {error && <p role="alert">{error}</p>}
    {open && createPortal(<BusinessPartners company={company} partnerType="supplier" onDirty={() => {}} onSaved={async () => {}}
      inlineCreate={{ close: () => setOpen(false), saved: id => {
        setOpen(false);
        void onSupplier(id).catch(error => setError(error.message));
      } }}/>, document.querySelector(".chrome-shell") ?? document.body)}
  </>;
}
