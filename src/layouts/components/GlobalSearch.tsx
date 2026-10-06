import React, { useEffect } from 'react';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';
import { CommandPalette } from '@/shared/components/ui/CommandPalette';

/**
 * Binds the global search palette to ⌘K / Ctrl+K.
 *
 * Reads `ui.searchOpen` from the canonical store so it stays in sync with the
 * sidebar's "Quick find" affordance.
 */
export const GlobalSearch: React.FC = () => {
  const open = useWorkOSStore((s) => s.ui.searchOpen);
  const openSearch = useWorkOSStore((s) => s.openSearch);
  const closeSearch = useWorkOSStore((s) => s.closeSearch);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isK = e.key === 'k' || e.key === 'K';
      if (!isK) return;
      if (!(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      if (open) closeSearch();
      else openSearch();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, openSearch, closeSearch]);

  return <CommandPalette open={open} onClose={closeSearch} />;
};
