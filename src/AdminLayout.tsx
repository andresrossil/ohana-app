import { useRef, type ReactNode } from "react";
import { AppButton } from "./AppIcon";
import { tabTarget } from "./admin-presentation";

export function AdminHeading({ title, children, className = "" }: {
  title: string; children?: ReactNode; className?: string;
}) {
  return <header className={`admin-module-heading ${className}`} data-admin-sticky>
    <h1>{title}</h1>{children}
  </header>;
}

export function AdminTabs({ id, label, items, selected, onSelect, className = "", panelPrefix }: {
  id: string; label: string; items: readonly string[]; selected: number;
  onSelect: (index: number) => void; className?: string; panelPrefix: string;
}) {
  const tabs = useRef<HTMLDivElement>(null);
  return <div id={`${id}-tabs`} ref={tabs} className={`dashboard-tabs ${className}`}
    data-extra={items.length === 5} role="tablist" aria-label={label}>
    {items.map((name, index) => <button key={name} type="button" role="tab" id={`${id}-tab-${index}`}
      aria-controls={`${panelPrefix}-${index}`} aria-selected={index === selected} tabIndex={index === selected ? 0 : -1}
      onClick={() => onSelect(index)} onKeyDown={event => {
        const next = tabTarget(event.key, index, items.length);
        if (next == null) return;
        event.preventDefault();
        onSelect(next);
        tabs.current?.querySelectorAll("button")[next]?.focus();
      }}>{name}</button>)}
  </div>;
}

export function AdminFilters({ active, onClear, children, className = "" }: {
  active: boolean; onClear: () => void; children: ReactNode; className?: string;
}) {
  return <details className="commercial-details admin-filter-panel">
    <summary>Filtros adicionales{active && " · Activos"}</summary>
    <div className={className}>
      {children}
      {active && <AppButton type="button" className="secondary" onClick={onClear}>Limpiar filtros</AppButton>}
    </div>
  </details>;
}

export function AdminClose({ label, disabled, onClose }: {
  label: string; disabled?: boolean; onClose: () => void;
}) {
  return <AppButton type="button" className="secondary catalog-icon-button" iconKey="action.cancel"
    aria-label={label} title="Cerrar" disabled={disabled} onClick={onClose} />;
}
