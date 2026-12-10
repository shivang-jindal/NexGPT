/**
 * Typed confirmation for irreversible operations.
 *
 * A click-through dialog is not enough for "delete all local records": a stray
 * click or a keyboard slip can destroy an operator's work. Requiring the user
 * to type a specific phrase proves intent. Nothing here performs the action —
 * the caller's callback runs only after an exact match.
 */
import * as React from 'react';
import { Button, Input } from '@/shared/components/ui';

/** Exact-match check, exported so it can be tested without a browser. */
export function confirmationMatches(typed: string, phrase: string): boolean {
  return typed === phrase;
}

export interface TypedConfirmProps {
  /** The destructive action label shown to the user. */
  label: string;
  /** What will be lost — plain language, no euphemism. */
  consequence: string;
  /** The exact phrase the user must type. */
  phrase: string;
  onConfirm: () => void;
}

export const TypedConfirm: React.FC<TypedConfirmProps> = ({ label, consequence, phrase, onConfirm }) => {
  const [open, setOpen] = React.useState(false);
  const [typed, setTyped] = React.useState('');
  const matches = confirmationMatches(typed, phrase);

  const close = () => {
    setOpen(false);
    setTyped('');
  };

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Confirm: ${label}`}
        >
          <div className="card w-full max-w-lg p-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-rose-300">
              Irreversible action
            </p>
            <h2 className="mt-2 text-lg font-bold text-ink-900">{label}</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-600">{consequence}</p>
            <p className="mt-3 text-xs text-ink-500">
              Type <code className="font-mono font-semibold text-ink-900">{phrase}</code> to confirm.
            </p>
            <div className="mt-4">
              <Input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={phrase}
                aria-label="Confirmation phrase"
                autoFocus
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={close}>Cancel</Button>
              <Button
                variant="danger"
                disabled={!matches}
                onClick={() => {
                  if (!matches) return;
                  close();
                  onConfirm();
                }}
              >
                Confirm
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
