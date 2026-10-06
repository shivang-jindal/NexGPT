import React from 'react';
import { ChevronDown, Check } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * A themed dropdown that replaces the native `<select>`.
 *
 * WHY NOT A NATIVE SELECT
 * A native control draws its popup with the OS chrome: on Windows that is a
 * light, rounded, system-styled list that ignores the app palette entirely, and
 * no stylesheet can reach it. Every other overlay here is a real themed panel, so
 * the dropdowns were the one part of the UI that looked borrowed. This renders a
 * fixed-positioned panel built from the same tokens as Modal and Drawer.
 *
 * DROP-IN CONTRACT
 * Call sites keep using `<option>` children and `onChange={e => ...e.target.value}`,
 * so no caller had to change. Children are read for their value/label rather
 * than rendered, which is what lets the API stay familiar.
 *
 * `position: fixed` is deliberate: cards and panels in this app use
 * `overflow-hidden`, so an absolutely-positioned popup would be clipped. The
 * popup measures the trigger's rect instead.
 */

export interface SelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value' | 'defaultValue'> {
  value?: string;
  defaultValue?: string;
  onChange?: React.ChangeEventHandler<HTMLSelectElement>;
  /** Rendered above the trigger instead of below when there is no room. */
  placement?: 'auto' | 'top';
}

interface Opt {
  value: string;
  label: string;
  disabled: boolean;
}

/** Read `<option>` children into plain data. */
function readOptions(children: React.ReactNode): Opt[] {
  const out: Opt[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    const props = child.props as { value?: unknown; disabled?: boolean; children?: React.ReactNode };
    if (props.value === undefined) return;
    out.push({
      value: String(props.value),
      label:
        typeof props.children === 'string'
          ? props.children
          : React.Children.toArray(props.children)
              .filter((c): c is React.ReactElement => React.isValidElement(c))
              .map((c) => {
                const inner = (c.props as { children?: React.ReactNode }).children;
                return typeof inner === 'string' ? inner : '';
              })
              .join('')
              .trim() || String(props.value),
      disabled: Boolean(props.disabled),
    });
  });
  return out;
}

export const Select = React.forwardRef<HTMLButtonElement, SelectProps>(function Select(
  { className, children, value, defaultValue, onChange, disabled, name, required, id, placement = 'auto', ...rest },
  ref
) {
  const options = React.useMemo(() => readOptions(children), [children]);

  const isControlled = value !== undefined;
  const [inner, setInner] = React.useState<string>(defaultValue ?? '');
  const selected = isControlled ? (value as string) : inner;

  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const [drop, setDrop] = React.useState<{ top: number; left: number; width: number; above: boolean } | null>(null);

  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const listRef = React.useRef<HTMLDivElement | null>(null);
  const typeahead = React.useRef({ buf: '', at: 0 });

  const setRefs = React.useCallback(
    (node: HTMLButtonElement | null) => {
      triggerRef.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) (ref as React.MutableRefObject<HTMLButtonElement | null>).current = node;
    },
    [ref]
  );

  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === selected)
  );
  const selectedLabel = options[selectedIndex]?.label ?? '';

  const commit = (opt: Opt) => {
    if (opt.disabled) return;
    if (!isControlled) setInner(opt.value);
    // Callers read `e.target.value`, so hand back a compatible shape.
    onChange?.({ target: { value: opt.value, name } } as unknown as React.ChangeEvent<HTMLSelectElement>);
    setOpen(false);
    triggerRef.current?.focus();
  };

  /** Measure the trigger and place the popup in viewport space. */
  const place = React.useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - r.bottom;
    const need = Math.min(options.length * 34 + 10, 280);
    const above = placement === 'top' || (placement === 'auto' && spaceBelow < need + 12 && r.top > spaceBelow);
    setDrop({
      top: above ? Math.max(8, r.top - need - 6) : r.bottom + 6,
      left: Math.max(8, Math.min(r.left, window.innerWidth - r.width - 8)),
      width: r.width,
      above,
    });
  }, [options.length, placement]);

  const openIt = () => {
    if (disabled) return;
    setActive(selectedIndex);
    place();
    setOpen(true);
  };

  // Close on outside click / Escape, and keep positioned while open.
  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onScroll = () => place();
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onScroll);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, place]);

  // Keep the highlighted option inside the scroll window.
  React.useEffect(() => {
    if (!open || !listRef.current) return;
    const node = listRef.current.querySelector<HTMLElement>(`[data-idx="${active}"]`);
    node?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const move = (delta: number) => {
    setActive((prev) => {
      let next = prev;
      for (let step = 0; step < options.length; step++) {
        next = (next + delta + options.length) % options.length;
        if (!options[next].disabled) return next;
      }
      return prev;
    });
  };

  const onTriggerKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open) openIt();
      else move(1);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        openIt();
      } else move(-1);
    }
  };

  const onListKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      move(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      move(-1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(options.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (options[active]) commit(options[active]);
    } else if (e.key.length === 1 && /\S/.test(e.key)) {
      // Type-ahead: jump to the first option starting with the typed prefix.
      const now = Date.now();
      const t = typeahead.current;
      t.buf = now - t.at > 700 ? e.key : t.buf + e.key;
      t.at = now;
      const needle = t.buf.toLowerCase();
      const found = options.findIndex(
        (o) => !o.disabled && o.label.toLowerCase().startsWith(needle)
      );
      if (found >= 0) setActive(found);
    }
  };

  return (
    <div ref={rootRef} className="relative w-full">
      <button
        ref={setRefs}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? `${id ?? 'select'}-listbox` : undefined}
        aria-activedescendant={open ? `${id ?? 'select'}-opt-${active}` : undefined}
        aria-required={required || undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openIt())}
        onKeyDown={onTriggerKeyDown}
        className={cn(
          'select flex w-full items-center justify-between gap-2 text-left',
          'disabled:cursor-not-allowed disabled:opacity-45',
          className
        )}
        {...(rest as React.ButtonHTMLAttributes<HTMLButtonElement>)}
      >
        <span className={cn('truncate', !selectedLabel && 'text-ink-500')}>{selectedLabel}</span>
        <ChevronDown
          className={cn('h-4 w-4 shrink-0 text-ink-500 transition-transform', open && 'rotate-180')}
          aria-hidden
        />
      </button>

      {open && drop ? (
        <div
          ref={listRef}
          id={`${id ?? 'select'}-listbox`}
          role="listbox"
          tabIndex={-1}
          onKeyDown={onListKeyDown}
          style={{
            position: 'fixed',
            top: drop.top,
            left: drop.left,
            width: drop.width,
            maxHeight: 280,
          }}
          className="z-[90] overflow-y-auto border border-panel-border bg-panel py-1 shadow-pop animate-fade-in"
        >
          {options.map((opt, i) => {
            const isSel = opt.value === selected;
            return (
              <div
                key={opt.value}
                id={`${id ?? 'select'}-opt-${i}`}
                role="option"
                aria-selected={isSel}
                aria-disabled={opt.disabled || undefined}
                data-idx={i}
                onMouseEnter={() => setActive(i)}
                onClick={() => commit(opt)}
                className={cn(
                  'flex cursor-pointer items-center gap-2 px-3 py-2 text-sm transition-colors',
                  // Selected reads as a rail, matching the command palette, so a
                  // chosen option never looks like a hovered one.
                  isSel
                    ? 'bg-white/[0.07] text-ink-100 shadow-[inset_2px_0_0_0_theme(colors.ink.200)]'
                    : i === active
                      ? 'bg-white/[0.05] text-ink-100'
                      : 'text-ink-600',
                  opt.disabled && 'cursor-not-allowed opacity-45'
                )}
              >
                <span className="min-w-0 flex-1 truncate">{opt.label}</span>
                {isSel ? <Check className="h-3.5 w-3.5 shrink-0 text-ink-200" aria-hidden /> : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Native fallback for form submission and for tests that query by value. */}
      {name ? (
        <select
          name={name}
          value={selected}
          required={required}
          hidden
          disabled={disabled}
          tabIndex={-1}
          aria-hidden
          onChange={() => undefined}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
});
