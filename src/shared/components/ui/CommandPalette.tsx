import React, { useMemo, useState, useEffect } from 'react';
import { useFocusTrap } from '@/shared/hooks/useFocusTrap';
import { cn } from '@/lib/utils';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  FolderKanban,
  CheckSquare,
  Radar,
  Sparkles,
  ArrowRight,
  FileX2,
  ShieldAlert,
  BookOpen,
} from 'lucide-react';
import { Input } from './Input';
import type { SearchItem, SearchItemType } from '@/shared/search';
import { filterItems } from '@/shared/search';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';
import { Chip } from './Chip';

type TabKey = 'all' | 'projects' | 'tasks' | 'requirements' | 'captures' | 'findings';

const tabs: { key: TabKey; label: string; filter?: SearchItemType }[] = [
  { key: 'all', label: 'All' },
  { key: 'projects', label: 'Projects', filter: 'project' },
  { key: 'tasks', label: 'Tasks', filter: 'task' },
  { key: 'requirements', label: 'Requirements', filter: 'requirement' },
  { key: 'captures', label: 'Captures', filter: 'capture' },
  { key: 'findings', label: 'Findings', filter: 'finding' },
];

const TypeIcon: React.FC<{ type: SearchItemType; className?: string }> = ({ type, className }) => {
  const props = { className };
  switch (type) {
    case 'project':
      return <FolderKanban {...props} />;
    case 'task':
      return <CheckSquare {...props} />;
    case 'requirement':
      return <Radar {...props} />;
    case 'capture':
      return <Sparkles {...props} />;
    case 'finding':
      return <ShieldAlert {...props} />;
    case 'lesson':
    case 'insight':
      return <BookOpen {...props} />;
    default:
      return <Search {...props} />;
  }
};

const typeBadgeVariant: Record<
  SearchItemType,
  'brand' | 'info' | 'warning' | 'success' | 'danger' | 'default'
> = {
  project: 'brand',
  task: 'info',
  requirement: 'warning',
  capture: 'success',
  blocker: 'danger',
  decision: 'default',
  finding: 'danger',
  lesson: 'success',
  insight: 'brand',
  stock: 'info',
  contact: 'info',
  campaign: 'brand',
};

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  placeholder?: string;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  placeholder = 'Search projects, tasks, requirements, capturesâ€¦',
}) => {
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<TabKey>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  // Subscribe to the entity lists so results recompute when data changes.
  const projects = useWorkOSStore((s) => s.projects);
  const tasks = useWorkOSStore((s) => s.tasks);
  const requirements = useWorkOSStore((s) => s.requirements);
  const captures = useWorkOSStore((s) => s.captures);
  const findings = useWorkOSStore((s) => s.findings);

  const allItems = useMemo<SearchItem[]>(() => {
    const projectName = (id: string) => projects.find((p) => p.id === id)?.name;
    return [
      ...projects.map((p) => ({
        id: p.id,
        type: 'project' as const,
        title: p.name,
        subtitle: p.description,
        path: `/projects/${p.id}`,
        tags: p.tags,
      })),
      ...tasks.map((t) => ({
        id: t.id,
        type: 'task' as const,
        title: t.title,
        subtitle: projectName(t.projectId),
        path: `/projects/${t.projectId}/tasks`,
        tags: [t.status, t.priority],
      })),
      ...requirements.map((r) => ({
        id: r.id,
        type: 'requirement' as const,
        title: r.title,
        subtitle: projectName(r.projectId),
        path: `/projects/${r.projectId}/requirements`,
        tags: [r.status],
      })),
      ...captures.map((c) => ({
        id: c.id,
        type: 'capture' as const,
        title: c.title || c.sourceText?.slice(0, 80) || 'Capture',
        subtitle: c.projectId ? projectName(c.projectId) : 'Inbox',
        path: c.projectId ? `/projects/${c.projectId}/captures` : '/capture',
        tags: c.type ? [c.type] : undefined,
      })),
      ...findings.map((f) => ({
        id: f.id,
        type: 'finding' as const,
        title: f.title,
        subtitle: projectName(f.projectId),
        path: '/requirements',
        tags: f.severity ? [String(f.severity)] : undefined,
      })),
    ];
  }, [projects, tasks, requirements, captures, findings]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveTab('all');
      setActiveIndex(0);
      const t = setTimeout(() => inputRef.current?.focus(), 20);
      return () => clearTimeout(t);
    }
  }, [open]);

  const results = useMemo(() => {
    const filter = tabs.find((t) => t.key === activeTab)?.filter;
    const byTab = activeTab === 'all' || !filter ? allItems : allItems.filter((i) => i.type === filter);
    return filterItems(query, byTab).slice(0, 30);
  }, [query, activeTab, allItems]);

  useEffect(() => {
    if (activeIndex >= results.length) setActiveIndex(0);
  }, [results, activeIndex]);

  const select = React.useCallback(
    (item: SearchItem) => {
      onClose();
      navigate(item.path);
    },
    [navigate, onClose],
  );

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => Math.min(results.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && results[activeIndex]) {
        e.preventDefault();
        select(results[activeIndex]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, results, activeIndex, select, onClose]);

  /**
   * Focus containment.
   *
   * The input is already focused on open, but nothing stopped Tab from walking out of the
   * palette and into the page behind it, and nothing returned focus to the opener on close.
   * `onClose` is deliberately not passed: this component's own listener already handles
   * Escape alongside Arrow/Enter, and handing it to the hook too would close the palette
   * twice per keypress.
   */
  const panelRef = useFocusTrap<HTMLDivElement>(open);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[95] animate-fade-in">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div className="relative z-10 mx-auto mt-[12vh] w-full max-w-xl px-4">
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label="Search"
          className="overflow-hidden rounded-xl2 border border-panel-border bg-panel shadow-pop animate-pop"
        >
          <div className="p-3 border-b border-white/10 border-ink-800">
            <Input
              ref={inputRef}
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
              placeholder={placeholder}
              leftAddon={<Search className="h-4 w-4" />}
              rightAddon={
                <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded-md border border-white/10 bg-black/30 px-1.5 py-0.5 text-[10px] font-medium text-ink-500">
                  <span>âŽ</span>
                </kbd>
              }
            />
            <div className="mt-3 flex flex-wrap gap-1.5">
              {tabs.map((t) => (
                <button
                  key={t.key}
                  onClick={() => {
                    setActiveTab(t.key);
                    setActiveIndex(0);
                  }}
                  className={cn(
                    'tab-item h-7 text-xs',
                    activeTab === t.key && 'active'
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <div className="max-h-[420px] overflow-y-auto thin-scrollbar p-2">
            {results.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-night-800 text-ink-600 bg-ink-800 text-ink-500">
                  <FileX2 className="h-6 w-6" />
                </div>
                <div className="mt-3 text-sm font-semibold text-ink-900">
                  No results
                </div>
                <div className="mt-1 text-sm muted">
                  Try another keyword or switch category.
                </div>
              </div>
            ) : (
              <ul className="space-y-0.5">
                {results.map((item, i) => (
                  <li key={item.id}>
                    <button
                      onMouseEnter={() => setActiveIndex(i)}
                      onClick={() => select(item)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors',
                        i === activeIndex
                          ? 'bg-white/[0.07] shadow-[inset_2px_0_0_0_theme(colors.ink.200)]'
                          : 'hover:bg-white/[0.04]'
                      )}
                    >
                      <div
                        className={cn(
                          'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                          i === activeIndex
                            ? 'bg-white/[0.10] text-ink-800'
                            : 'bg-white/[0.05] text-ink-500'
                        )}
                      >
                        <TypeIcon type={item.type} className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-ink-900">
                          {item.title}
                        </div>
                        {item.subtitle && (
                          <div className="truncate text-xs muted">{item.subtitle}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <Chip size="sm" variant={typeBadgeVariant[item.type]}>
                          {item.type}
                        </Chip>
                        <ArrowRight className="h-3.5 w-3.5 text-ink-600 text-ink-500" />
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-white/10 px-4 py-2.5 text-xs text-ink-500 border-ink-800 text-ink-600">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded-md border border-white/10 bg-night-900 px-1.5 py-0.5 text-[10px] border-ink-700 bg-ink-800">â†‘â†“</kbd>
                Navigate
              </span>
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded-md border border-white/10 bg-night-900 px-1.5 py-0.5 text-[10px] border-ink-700 bg-ink-800">esc</kbd>
                Close
              </span>
            </div>
            <span>{results.length} results</span>
          </div>
        </div>
      </div>
    </div>
  );
};
