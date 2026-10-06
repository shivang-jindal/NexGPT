import { useState, useCallback } from 'react';
import {
  Sparkles,
  Beaker,
  Download,
  Grid3X3,
  List,
  FileSpreadsheet,
  FileJson,
  Camera,
} from 'lucide-react';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';
import { Button } from '@/shared/components/Button';
import { Badge } from '@/shared/components/Badge';
import { Toast } from '@/shared/components/Toast';
import { cn } from '@/shared/utils/cn';
import type { ScreenshotCard } from '@/shared/types';
import Uploader from './Uploader';
import CardsPanel from './CardsPanel';
import { exportCSV, exportJSON } from './utils/export';
import type { GalleryView } from './types';

const SAMPLE_DATA: ScreenshotCard[] = [
  {
    id: 'sample-1',
    projectId: 'snapflow-demo',
    title: 'Onboarding Flow Dashboard',
    body: 'User onboarding analytics dashboard showing completion rates, drop-off points by step, and average time-to-first-value metrics.',
    tags: ['dashboard', 'onboarding', 'analytics', 'metrics'],
    imageUrl:
      'https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=1200&q=70',
    aiGenerated: true,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 2).toISOString(),
  },
  {
    id: 'sample-2',
    projectId: 'snapflow-demo',
    title: 'Billing Settings Page',
    body: 'Subscription management interface with plan tiers, billing cycle selector, invoice history, and payment method update.',
    tags: ['billing', 'settings', 'saas', 'payments'],
    imageUrl:
      'https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1200&q=70',
    aiGenerated: true,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 26).toISOString(),
  },
  {
    id: 'sample-3',
    projectId: 'snapflow-demo',
    title: 'Mobile Login Screen',
    body: 'iOS login screen with social auth options (Google, Apple, email), biometric auth toggle, and forgot password link.',
    tags: ['mobile', 'ios', 'auth', 'login'],
    imageUrl:
      'https://images.unsplash.com/photo-1512941937669-90a1b58e7e9c?auto=format&fit=crop&w=1200&q=70',
    aiGenerated: true,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 50).toISOString(),
  },
  {
    id: 'sample-4',
    projectId: 'snapflow-demo',
    title: 'Kanban Task Board',
    body: 'Project management kanban view with columns: Backlog, In Progress, Review, Done. Cards show assignees, priorities, labels, and due dates.',
    tags: ['kanban', 'tasks', 'project', 'workflow'],
    imageUrl:
      'https://images.unsplash.com/photo-1611224923853-80b023f02d71?auto=format&fit=crop&w=1200&q=70',
    aiGenerated: true,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 72).toISOString(),
  },
];

export default function SnapFlowPage() {
  const view = 'grid';
  const [galleryView, setGalleryView] = useState<GalleryView>(view);
  const [uploading, setUploading] = useState(false);

  const screenshots = useWorkOSStore((s) => s.screenshots);
  const addScreenshots = useWorkOSStore((s) => s.addScreenshots);
  const updateScreenshot = useWorkOSStore((s) => s.updateScreenshot);
  const removeScreenshot = useWorkOSStore((s) => s.removeScreenshot);
  const addTask = useWorkOSStore((s) => s.addTask);
  const reorderScreenshots = useWorkOSStore((s) => s.reorderScreenshots);

  const isEmpty = screenshots.length === 0;

  const handleAnalyzeComplete = useCallback(
    (cards: ScreenshotCard[]) => {
      addScreenshots(cards);
    },
    [addScreenshots]
  );

  const handleLoadSamples = () => {
    addScreenshots(SAMPLE_DATA);
    Toast.show({
      title: 'Sample screenshots loaded',
      description: `${SAMPLE_DATA.length} AI-analyzed screenshots added to gallery.`,
      variant: 'success',
    });
  };

  const handleUpdate = (id: string, updates: Partial<ScreenshotCard>) => {
    updateScreenshot(id, updates);
    Toast.show({
      title: 'Updated',
      description: 'Screenshot updated successfully.',
      variant: 'success',
    });
  };

  const handleDelete = (id: string) => {
    removeScreenshot(id);
    Toast.show({
      title: 'Deleted',
      description: 'Screenshot removed from gallery.',
      variant: 'info',
    });
  };

  const handleExportAll = (format: 'csv' | 'json') => {
    if (screenshots.length === 0) return;
    if (format === 'csv') exportCSV(screenshots);
    else exportJSON(screenshots);
    Toast.show({
      title: `Exported ${format.toUpperCase()}`,
      description: `${screenshots.length} item${screenshots.length > 1 ? 's' : ''} downloaded.`,
      variant: 'success',
    });
  };

  const handleAddTask = (card: ScreenshotCard) => {
    addTask({
      id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      projectId: card.projectId || 'inbox',
      title: card.title ?? 'From screenshot',
      description: card.body ?? '',
      tags: card.tags ?? [],
      status: 'todo',
      priority: 'medium',
      createdAt: new Date().toISOString(),
    });
  };

  return (
    <div className="min-h-screen bg-surface-soft">
      <div className="relative">
        <div className="absolute inset-x-0 top-0 h-72 bg-surface-muted pointer-events-none" />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10">
          <header className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5 pb-8">
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-2.5">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-brand-500 to-brand-600 text-ink-50 flex items-center justify-center shadow-lift">
                  <Camera className="w-5 h-5" />
                </div>
                <Badge variant="brand" size="sm" className="flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  AI Powered
                </Badge>
              </div>
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-ink-900 font-display leading-tight">
                Screenshot Intelligence
              </h1>
              <p className="mt-2 text-base sm:text-lg text-ink-500 max-w-2xl">
                Upload product screenshots and let AI extract UI structure,
                features, user flows, and actionable insights automatically.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="sm:hidden flex items-center rounded-lg border border-white/10 bg-surface p-0.5">
                <Button
                  size="sm"
                  variant={galleryView === 'grid' ? 'surface' : 'ghost'}
                  onClick={() => setGalleryView('grid')}
                  className={galleryView === 'grid' ? 'shadow-soft' : ''}
                >
                  <Grid3X3 className="w-4 h-4" />
                </Button>
                <Button
                  size="sm"
                  variant={galleryView === 'list' ? 'surface' : 'ghost'}
                  onClick={() => setGalleryView('list')}
                  className={galleryView === 'list' ? 'shadow-soft' : ''}
                >
                  <List className="w-4 h-4" />
                </Button>
              </div>
              <Button
                variant="ghost"
                onClick={handleLoadSamples}
                size="sm"
              >
                <Beaker className="w-4 h-4 mr-2" />
                Load Sample
              </Button>
              <div className="relative">
                <ExportMenu
                  disabled={screenshots.length === 0}
                  onExport={handleExportAll}
                />
              </div>
            </div>
          </header>

          <section className="mb-10">
            <Uploader
              onAnalyzeComplete={handleAnalyzeComplete}
              className={cn(uploading && 'pointer-events-none opacity-60')}
            />
          </section>

          <section>
            {isEmpty ? (
              <div className="rounded-3xl border border-white/10 bg-surface p-8 sm:p-12 text-center shadow-soft animate-fade-in">
                <div className="w-16 h-16 rounded-2xl bg-night-800 text-ink-600 flex items-center justify-center mx-auto mb-5">
                  <Camera className="w-8 h-8" />
                </div>
                <h2 className="text-xl font-semibold text-ink-900 mb-2">
                  No screenshots yet
                </h2>
                <p className="text-ink-500 max-w-md mx-auto mb-6">
                  Drop screenshots above to begin AI analysis, or load sample data
                  to see how SnapFlow extracts product intelligence.
                </p>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                  <Button variant="brand" onClick={handleLoadSamples}>
                    <Beaker className="w-4 h-4 mr-2" />
                    Load Sample Screenshots
                  </Button>
                </div>
              </div>
            ) : (
              <CardsPanel
                cards={screenshots}
                view={galleryView}
                onViewChange={setGalleryView}
                onUpdate={handleUpdate}
                onDelete={handleDelete}
                onAddTask={handleAddTask}
                onReorder={reorderScreenshots}
                title={
                  screenshots.length > 0
                    ? `Screenshot Gallery`
                    : 'Screenshot Gallery'
                }
                subtitle={`${screenshots.length} item${screenshots.length > 1 ? 's' : ''} analyzed`}
                searchable
                sortable
                emptyTitle="No results"
                emptyDescription="Try adjusting your search or upload more screenshots."
              />
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function ExportMenu({
  disabled,
  onExport,
}: {
  disabled?: boolean;
  onExport: (format: 'csv' | 'json') => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <Button
        variant="surface"
        size="sm"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
      >
        <Download className="w-4 h-4 mr-2" />
        Export
      </Button>
      {open && !disabled && (
        <>
          <div
            className="fixed inset-0 z-10"
            onClick={() => setOpen(false)}
          />
          <div className="absolute right-0 top-full mt-1.5 w-48 shadow-pop bg-panel border border-panel-border py-1.5 z-20 animate-fade-in">
            <button
              type="button"
              onClick={() => {
                onExport('csv');
                setOpen(false);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-ink-700 hover:bg-night-900 rounded-lg mx-1 w-[calc(100%-8px)]"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Export as CSV
            </button>
            <button
              type="button"
              onClick={() => {
                onExport('json');
                setOpen(false);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-ink-700 hover:bg-night-900 rounded-lg mx-1 w-[calc(100%-8px)]"
            >
              <FileJson className="w-4 h-4" />
              Export as JSON
            </button>
          </div>
        </>
      )}
    </div>
  );
}
