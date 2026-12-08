import { useEffect, type RefObject } from "react";

export function useCompactFormViewport(body: RefObject<HTMLDivElement | null>, dialogSelector = ".compact-form-dialog, .wtw-dialog") {
  useEffect(() => {
    const viewport = window.visualViewport;
    let frame = 0;
    function keepFocusedFieldVisible() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const field = document.activeElement;
        if (!(field instanceof HTMLElement) || !body.current?.contains(field)) return;
        const dialog = body.current.closest(dialogSelector);
        if (!dialog) return;
        const scroll = body.current.matches("[data-admin-scroll], .wtw-body") ? body.current : dialog;
        const bounds = scroll.getBoundingClientRect();
        const header = dialog.querySelector(".compact-form-header")?.getBoundingClientRect();
        const footer = dialog.querySelector(".compact-form-actions")?.getBoundingClientRect();
        const target = field.getBoundingClientRect();
        const top = Math.max(bounds.top, header?.bottom ?? bounds.top);
        const bottom = Math.min(bounds.bottom, footer?.top ?? bounds.bottom);
        if (target.top < top) scroll.scrollBy({ top: target.top - top - 8 });
        else if (target.bottom > bottom) scroll.scrollBy({ top: target.bottom - bottom + 8 });
      });
    }
    viewport?.addEventListener("resize", keepFocusedFieldVisible);
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", keepFocusedFieldVisible);
    };
  }, [body, dialogSelector]);
}

export function scrollCompactFormToStart(body: HTMLDivElement | null) {
  const scroll = body?.matches("[data-admin-scroll], .wtw-body") ? body : body?.closest(".compact-form-dialog");
  scroll?.scrollTo({ top: 0 });
}
