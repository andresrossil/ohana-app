import "./action-menu.css";
import { useId, useRef, type ReactNode } from "react";
import { EllipsisVertical } from "lucide-react";

export default function ProductionMenu({ children, document }: { children: ReactNode; document: string }) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  return <>
    <button type="button" className="secondary catalog-icon-button" popoverTarget={id}
      aria-label={`Acciones de ${document}`} title="Acciones"
      onClick={event => {
        const panel = menu.current;
        if (!panel) return;
        const anchor = event.currentTarget.getBoundingClientRect();
        const needed = 16 + 47 * panel.childElementCount;
        const viewport = window.visualViewport;
        const viewportTop = viewport?.offsetTop ?? 0;
        const viewportLeft = viewport?.offsetLeft ?? 0;
        const viewportHeight = viewport?.height ?? window.innerHeight;
        const viewportWidth = viewport?.width ?? window.innerWidth;
        const menuHeight = Math.min(needed, viewportHeight - 16);
        const menuWidth = Math.min(220, viewportWidth - 16);
        const top = anchor.bottom + menuHeight + 8 <= viewportTop + viewportHeight
          ? anchor.bottom + 4 : anchor.top - menuHeight - 4;
        panel.style.top = `${Math.max(viewportTop + 8, top)}px`;
        panel.style.maxHeight = `${Math.max(0, viewportHeight - 16)}px`;
        panel.style.width = `${Math.max(0, menuWidth)}px`;
        const left = Math.max(viewportLeft + 8, Math.min(anchor.right - menuWidth, viewportLeft + viewportWidth - menuWidth - 8));
        panel.style.left = `${left}px`;
      }}>
      <EllipsisVertical size={18} aria-hidden="true" />
    </button>
    <div id={id} ref={menu} popover="auto" className="dashboard-surface production-actions-menu"
      onClick={event => {
        if (event.target instanceof Element && event.target.closest("button")) menu.current?.hidePopover();
      }}>
      {children}
    </div>
  </>;
}
