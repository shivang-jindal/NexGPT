import { useEffect, useRef } from 'react';

/**
 * Elements that can hold focus, in the order the browser would reach them.
 *
 * `disabled` and `hidden` are filtered explicitly rather than relying on the browser:
 * a `<button disabled>` is skipped by Tab in most engines but not universally, and a
 * `[hidden]` element can still be focusable if something overrides `display`.
 */
const FOCUSABLE = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'object',
  'embed',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function focusableWithin(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') return false;
    // `offsetParent` is null for `display: none`, which is how these overlays hide
    // their content when closed. Checking geometry is more reliable than walking
    // computed styles, and avoids a layout-thrashing read per element.
    return el.offsetParent !== null || el.getClientRects().length > 0;
  });
}

/**
 * Keeps keyboard focus inside an open overlay, and gives it back on close.
 *
 * ## Why
 *
 * `Modal`, `Drawer` and `CommandPalette` all set `role="dialog"` and `aria-modal="true"`
 * and all close on Escape. None of them moved focus. Three things followed from that:
 *
 * - Opening a dialog left focus on the trigger behind it. The first Tab press jumped to
 *   the top of the *page*, not into the dialog, so keyboard users never reached the
 *   content they had just opened.
 * - Tabbing onward walked straight through the dialog and into the page behind it, which
 *   `aria-modal="true"` merely claims to the screen reader while leaving true keyboard
 *   behaviour unchanged. An `aria-modal` that does not actually trap focus is worse than
 *   none: it misinforms assistive technology instead of just being incomplete.
 * - Closing left focus on `document.body`, so the next Tab restarted from the top of the
 *   document and the user's position was lost entirely.
 *
 * ## Behaviour
 *
 * On open, focus moves to the first focusable descendant, or to the container itself when
 * the dialog has no focusable content (a confirm dialog with only a footer button has one;
 * a purely informational panel may have none). On close, focus returns to whatever was
 * focused beforehand.
 *
 * The container needs `tabIndex={-1}` to be focusable when it holds no focusable
 * children; the hook sets it if the caller has not.
 *
 * @param open    whether the overlay is currently shown
 * @param onClose invoked on Escape — the hook owns that key, so callers should not also
 *                register their own Escape handler or it will run twice
 */
export function useFocusTrap<T extends HTMLElement = HTMLDivElement>(
  open: boolean,
  onClose?: () => void,
) {
  const ref = useRef<T | null>(null);
  const restoreTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const container = ref.current;
    if (!container) return;

    // Remember where focus came from so it can be handed back. Done before we move
    // focus, otherwise `activeElement` is already the container.
    restoreTo.current = document.activeElement as HTMLElement | null;

    // A dialog with no focusable content still needs to receive focus, otherwise Tab
    // continues from wherever the user was and the trap has nothing to wrap.
    if (!container.hasAttribute('tabindex')) container.setAttribute('tabindex', '-1');

    const first = focusableWithin(container)[0];
    (first ?? container).focus({ preventScroll: true });

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        // Handled here rather than in a separate listener so a caller cannot end up with
        // two Escape handlers and a double onClose.
        if (onClose) {
          e.preventDefault();
          onClose();
        }
        return;
      }

      if (e.key !== 'Tab') return;

      const items = focusableWithin(container!);
      // Nothing to cycle through: hold focus on the container itself.
      if (items.length === 0) {
        e.preventDefault();
        container!.focus({ preventScroll: true });
        return;
      }

      const firstEl = items[0];
      const lastEl = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;

      // Focus outside the dialog (possible if something stole it, or on entry the active
      // element was the container itself): pull it back to the first item.
      if (!active || !container!.contains(active)) {
        e.preventDefault();
        firstEl.focus({ preventScroll: true });
        return;
      }

      // Tab off the last element would escape to the page behind; wrap to the first.
      if (!e.shiftKey && active === lastEl) {
        e.preventDefault();
        firstEl.focus({ preventScroll: true });
        return;
      }

      // Shift+Tab off the first element would escape backwards; wrap to the last.
      if (e.shiftKey && active === firstEl) {
        e.preventDefault();
        lastEl.focus({ preventScroll: true });
      }
    }

    document.addEventListener('keydown', onKeyDown, true);

    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      // Restore focus to the opener. Guarded on `isConnected` because the trigger is
      // often unmounted by whatever closed the dialog — a row that deletes itself, a
      // dialog that removes a list item. Focusing a detached node is a no-op in some
      // engines and throws in others, so the check is load-bearing.
      const target = restoreTo.current;
      if (target && target.isConnected && typeof target.focus === 'function') {
        target.focus({ preventScroll: true });
      }
      restoreTo.current = null;
    };
  }, [open, onClose]);

  return ref;
}