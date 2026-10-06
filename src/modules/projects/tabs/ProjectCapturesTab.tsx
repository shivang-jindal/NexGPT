import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Button,
  Input,
  Badge,
  EmptyState,
} from '@/shared/components/ui';
import {
  ImagePlus,
  FileImage,
  FileText,
  Link2,
  StickyNote,
  Plus,
  Upload,
  ExternalLink,
  Sparkles,
} from 'lucide-react';
import type { Capture } from '@/shared/types';
import { format } from 'date-fns';
import { cn } from '@/shared/utils/cn';

/**
 * Presentation per capture kind. `Partial` because captures can be untyped
 * (`type` is optional), and the map predates the current `CaptureKind` union.
 */
const captureTypeMeta: Partial<
  Record<
    NonNullable<Capture['type']>,
    { label: string; icon: React.ComponentType<{ className?: string }>; tone: string; badge: 'default' | 'success' | 'warning' | 'info' | 'muted' }
  >
> = {
  image: {
    label: 'Image',
    icon: FileImage,
    tone: 'bg-accent-violet/[0.15] text-ink-500',
    badge: 'default',
  },
  file: {
    label: 'File',
    icon: FileImage,
    tone: 'bg-accent-sky/[0.15] text-ink-500',
    badge: 'info',
  },
  link: {
    label: 'Link',
    icon: Link2,
    tone: 'bg-brand-50 text-brand-700',
    badge: 'info',
  },
  note: {
    label: 'Note',
    icon: StickyNote,
    tone: 'bg-accent-amber/[0.15] text-ink-700',
    badge: 'warning',
  },
};

export function ProjectCapturesTab() {
  const { project: projectId = '' } = useParams();
  const captures = useWorkOSStore((s) =>
    s.captures.filter((c) => c.projectId === projectId),
  );
  const addCapture = useWorkOSStore((s) => s.addCapture);

  const [mode, setMode] = useState<'upload' | 'link' | 'note'>('upload');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [content, setContent] = useState('');
  const [dragOver, setDragOver] = useState(false);

  function submit() {
    if (!title.trim()) return;
    const type: Capture['type'] =
      mode === 'upload' ? 'image' : mode === 'link' ? 'link' : 'note';
    addCapture({
      projectId,
      type,
      title: title.trim(),
      url: url.trim() || undefined,
      content: content.trim() || undefined,
    });
    setTitle('');
    setUrl('');
    setContent('');
  }

  return (
    <div className="animate-fade-in grid gap-6 lg:grid-cols-3">
      <section className="lg:col-span-2">
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-4 space-y-0">
            <div>
              <CardTitle>Captures</CardTitle>
              <CardDescription>
                Whiteboards, links, notes, and artifacts gathered throughout the project.
              </CardDescription>
            </div>
            <Badge variant="info">{captures.length} captured</Badge>
          </CardHeader>
          <CardContent className="pt-0">
            {captures.length === 0 ? (
              <EmptyState
                icon={<ImagePlus className="h-6 w-6" />}
                title="Nothing captured yet"
                description="Upload screenshots, paste PRD links, or jot down quick notes to start building the project memory."
              />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {captures.map((c) => (
                  <SnapFlowCard key={c.id} capture={c} />
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      <section>
        <Card className="sticky top-6 h-fit">
          <CardHeader>
            <CardTitle>Capture something</CardTitle>
            <CardDescription>
              SnapFlow ingests images, links, and notes into the project context.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-0">
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-night-900 p-1">
              {(
                [
                  { k: 'upload', label: 'Upload', icon: <Upload className="h-3.5 w-3.5" /> },
                  { k: 'link', label: 'Link', icon: <Link2 className="h-3.5 w-3.5" /> },
                  { k: 'note', label: 'Note', icon: <StickyNote className="h-3.5 w-3.5" /> },
                ] as const
              ).map((t) => {
                const active = mode === t.k;
                return (
                  <button
                    key={t.k}
                    onClick={() => setMode(t.k)}
                    className={cn(
                      'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors',
                      active ? 'bg-surface text-ink-900 shadow-soft' : 'text-ink-500 hover:text-ink-800',
                    )}
                  >
                    {t.icon}
                    {t.label}
                  </button>
                );
              })}
            </div>

            {mode === 'upload' ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f && !title.trim()) setTitle(f.name.replace(/\.[^.]+$/, ''));
                }}
                className={cn(
                  'flex flex-col items-center justify-center gap-2 rounded-xl2 border border-dashed p-8 text-center transition-colors',
                  dragOver
                    ? 'border-brand-500 bg-brand-50/60 text-brand-700'
                    : 'border-white/10 bg-surface-soft text-ink-500',
                )}
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-surface shadow-soft text-ink-600">
                  <Upload className="h-6 w-6" />
                </div>
                <div>
                  <div className="text-sm font-medium text-ink-800">Drop files here</div>
                  <div className="mt-0.5 text-xs text-ink-500">PNG, JPG, PDF up to 20MB</div>
                </div>
              </div>
            ) : null}

            <Input
              label="Title"
              placeholder="Whiteboard sketch — auth flow"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />

            {mode === 'link' ? (
              <Input
                label="URL"
                placeholder="https://notion.so/…"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            ) : null}

            {mode === 'note' ? (
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-ink-800">Content</label>
                <textarea
                  placeholder="Meeting notes, action items, quotes…"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className="min-h-[120px] w-full resize-y rounded-xl border border-white/10 bg-surface px-3.5 py-2.5 text-sm shadow-soft focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/[0.15]"
                />
              </div>
            ) : null}

            <Button
              variant="primary"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={submit}
              disabled={!title.trim()}
              className="w-full"
            >
              Capture to project
            </Button>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

const FALLBACK_CAPTURE_META = {
  label: 'Capture',
  icon: FileText,
  tone: 'bg-night-800 text-ink-600',
  badge: 'muted',
} as const;

function SnapFlowCard({ capture }: { capture: Capture }) {
  const meta =
    (capture.type ? captureTypeMeta[capture.type] : undefined) ?? FALLBACK_CAPTURE_META;
  const Icon = meta.icon;
  return (
    <article
      className={cn(
        'group relative flex flex-col overflow-hidden rounded-xl2 border border-white/10 bg-surface shadow-soft transition-all hover:-translate-y-0.5 hover:shadow-card',
      )}
    >
      <div className={cn('flex items-center gap-3 border-b border-white/10 p-4', meta.tone)}>
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.07] backdrop-blur-sm ring-1 ring-white">
          <Icon className="h-4 w-4" />
        </div>
        <div className="flex-1">
          <Badge variant={meta.badge}>{meta.label}</Badge>
        </div>
        <Sparkles className="h-4 w-4 opacity-0 transition-opacity group-hover:opacity-60" />
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <h4 className="font-medium text-ink-900 line-clamp-2">{capture.title}</h4>
        {capture.content ? (
          <p className="text-sm leading-relaxed text-ink-600 line-clamp-4">
            {capture.content}
          </p>
        ) : capture.url && capture.type === 'image' ? (
          <div className="aspect-video overflow-hidden rounded-lg bg-gradient-to-br from-ink-100 via-ink-50 to-brand-50">
            <div className="flex h-full items-center justify-center text-xs text-ink-600">
              Preview placeholder
            </div>
          </div>
        ) : null}
        <div className="mt-auto flex items-center justify-between pt-2 text-xs text-ink-500">
          <span>{format(new Date(capture.createdAt), 'MMM d, yyyy')}</span>
          {capture.url ? (
            <a
              href={capture.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium text-brand-600 hover:text-brand-700"
            >
              Open
              <ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
        </div>
      </div>
    </article>
  );
}
