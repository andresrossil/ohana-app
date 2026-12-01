import { createContext, useLayoutEffect, type RefObject } from "react";

export const DashboardTableContext = createContext(false);

/** A horizontal scroll area traps native sticky positioning, so keep the real header
 * in the table and supply only the missing vertical offset in those areas. */
export function useStickyTable(ref: RefObject<HTMLTableElement | null>, enabled: boolean, wideMobile: boolean) {
  useLayoutEffect(() => {
    const table = ref.current;
    const head = table?.tHead;
    if (!table || !head || !enabled) return;
    const report = table.closest(".dashboard-panel");
    const title = report?.querySelector<HTMLElement>(":scope > .dashboard-report-header");
    const filters = table.closest(".materials-catalog")?.querySelector<HTMLElement>(".materials-search-tools");
    const shell = table.closest(".shell");
    const moduleHeader = table.closest("main")?.querySelector<HTMLElement>(":scope > header");
    const topBar = shell?.querySelector<HTMLElement>(".app-topbar");
    const tabs = report?.closest(".ohana-home")?.querySelector<HTMLElement>(".dashboard-tabs");
    const ancestors: HTMLElement[] = [];
    for (let node = table.parentElement; node && node !== document.body; node = node.parentElement) ancestors.push(node);

    let scrollRoot: HTMLElement | undefined;
    let horizontalBarrier = false;
    let translation = 0;
    let top = 0;
    let frame = 0;
    let listening = false;

    function updateOffset() {
      if (!table || !head || !horizontalBarrier) return;
      const bounds = table.getBoundingClientRect();
      const header = head.getBoundingClientRect();
      const naturalTop = header.top - translation;
      const limit = scrollRoot ? scrollRoot.getBoundingClientRect().top + scrollRoot.clientTop + top : top;
      const next = Math.max(0, Math.min(limit - naturalTop, bounds.bottom - naturalTop - header.height));
      if (next === translation) return;
      translation = next;
      head.style.setProperty("--table-sticky-shift", next + "px");
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; updateOffset(); });
    }
    function measure() {
      if (!table || !head) return;
      horizontalBarrier = false;
      scrollRoot = undefined;
      for (const ancestor of ancestors) {
        const { overflowY } = getComputedStyle(ancestor);
        if (!/^(auto|scroll|hidden|overlay)$/.test(overflowY)) continue;
        if (overflowY !== "hidden" && ancestor.scrollHeight > ancestor.clientHeight + 1) {
          scrollRoot = ancestor;
          break;
        }
        horizontalBarrier = true;
      }
      top = scrollRoot ? 0 : (topBar?.getBoundingClientRect().height ?? 0);
      if (title) {
        const titleTop = parseFloat(getComputedStyle(title).top);
        top = (Number.isFinite(titleTop) ? titleTop : top) + title.getBoundingClientRect().height;
      } else if (!scrollRoot) {
        for (const heading of [moduleHeader, filters]) {
          if (!heading) continue;
          const style = getComputedStyle(heading);
          if (style.position === "sticky" && style.display !== "none") {
            top = Math.max(top, (parseFloat(style.top) || 0) + heading.getBoundingClientRect().height);
          }
        }
      }
      head.style.setProperty("--table-sticky-top", (horizontalBarrier ? 0 : top) + "px");
      head.toggleAttribute("data-sticky-offset", horizontalBarrier);
      if (listening !== horizontalBarrier) {
        listening = horizontalBarrier;
        if (listening) window.addEventListener("scroll", schedule, { capture: true, passive: true });
        else window.removeEventListener("scroll", schedule, true);
      }
      if (horizontalBarrier) updateOffset();
      else {
        translation = 0;
        head.style.removeProperty("--table-sticky-shift");
      }
    }
    const sizes = new ResizeObserver(measure);
    for (const node of [table, head, title, filters, moduleHeader, topBar, tabs, table.parentElement, ...ancestors]) {
      if (node) sizes.observe(node);
    }
    window.addEventListener("resize", measure);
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
