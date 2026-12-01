import { useState } from "react";
import { createPortal } from "react-dom";
import { AppButton } from "./AppIcon";
import BusinessPartners from "./BusinessPartners";

export default function PurchaseSupplierPicker({ onSupplier, company }: {
  onSupplier: (id: string) => Promise<void>; company: string;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  return <>
    <AppButton type="button" className="secondary" onClick={() => { setError(""); setOpen(true); }}>Nuevo proveedor</AppButton>
    {error && <p role="alert">{error}</p>}
    {open && createPortal(<BusinessPartners company={company} partnerType="supplier" onDirty={() => {}} onSaved={async () => {}}
      inlineCreate={{ close: () => setOpen(false), saved: id => {
        setOpen(false);
        void onSupplier(id).catch(error => setError(error.message));
      } }}/>, document.querySelector(".chrome-shell") ?? document.body)}
  </>;
}
