import { createContext, useLayoutEffect, type RefObject } from "react";

export const DashboardTableContext = createContext(false);

/** Preserve the real table head and its sort controls, including in a horizontal scroller. */
export function useStickyTable(ref: RefObject<HTMLTableElement | null>, enabled: boolean, wideMobile: boolean) {
  useLayoutEffect(() => {
    const table = ref.current;
    const head = table?.tHead;
    if (!table || !head || !enabled) return;
    const dialog = table.closest('[role="dialog"]');
    const scope = dialog ?? table.closest("main");
    const topBar = dialog ? null : table.closest(".shell")?.querySelector(".app-topbar");
    const report = table.closest(".dashboard-panel, .admin-report-region");
    const title = report?.querySelector(":scope > .dashboard-report-header, :scope > [data-admin-report-title]");
    const tabs = table.closest(".ohana-home")?.querySelector(".dashboard-tabs");
    const heading = scope?.querySelector(":scope > [data-admin-sticky], :scope > header");
    const filters = table.closest(".materials-catalog")?.querySelector(".materials-search-tools");
    const priceControls = table.closest(".price-lists")?.querySelector(".price-list-toolbar");
    const salesControls = table.closest(".sales-worklist")?.querySelector(".sales-worklist-sticky");
    const ancestors: HTMLElement[] = [];
    for (let node = table.parentElement; node && node !== document.body; node = node.parentElement) {
      ancestors.push(node);
      if (node === dialog) break;
    }
    let scrollRoot: HTMLElement | undefined;
    let barrier = false;
    let translation = 0;
    let frame = 0;

    function update() {
      if (!table || !head || !table.getClientRects().length) return;
      const rootTop = scrollRoot ? scrollRoot.getBoundingClientRect().top + scrollRoot.clientTop : 0;
      let limit = Math.max(rootTop, topBar?.getBoundingClientRect().bottom ?? 0);
      for (const item of [heading, tabs, title, filters, salesControls, priceControls]) {
        if (!item) continue;
        const style = getComputedStyle(item);
        const bounds = item.getBoundingClientRect();
        if (style.position === "sticky" && bounds.height && bounds.top <= limit + 1) {
          limit = Math.max(limit, bounds.bottom);
        }
      }
      const naturalTop = head.getBoundingClientRect().top - translation;
      const next = barrier ? Math.max(0, Math.min(limit - naturalTop,
        table.getBoundingClientRect().bottom - naturalTop - head.offsetHeight)) : 0;
      if (next !== translation) head.style.setProperty("--table-sticky-shift", next + "px");
      translation = next;
      head.style.setProperty("--table-sticky-top", Math.max(0, limit - rootTop) + "px");
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; update(); });
    }

    function measure() {
      barrier = false;
      scrollRoot = undefined;
      for (const ancestor of ancestors) {
        const { overflowY } = getComputedStyle(ancestor);
        if (!/^(auto|scroll|hidden|overlay)$/.test(overflowY)) continue;
        if (overflowY !== "hidden" && ancestor.scrollHeight > ancestor.clientHeight + 1) {
          scrollRoot = ancestor;
          break;
        }
        barrier = true;
      }
      head?.toggleAttribute("data-sticky-offset", barrier);
      if (!barrier) {
        translation = 0;
        head?.style.removeProperty("--table-sticky-shift");
      }
      update();
    }

    const sizes = new ResizeObserver(measure);
    for (const node of [table, head, topBar, title, filters, heading, tabs, salesControls, priceControls, ...ancestors]) {
      if (node) sizes.observe(node);
    }
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    measure();
    return () => {
      sizes.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", schedule, true);
      cancelAnimationFrame(frame);
      head.removeAttribute("data-sticky-offset");
      head.style.removeProperty("--table-sticky-shift");
      head.style.removeProperty("--table-sticky-top");
    };
  }, [enabled, ref, wideMobile]);
}
