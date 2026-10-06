import React, { useState } from 'react';
import { cn } from '@/shared/utils/cn';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';
import { Modal } from '@/shared/components/ui/Modal';
import { Button } from '@/shared/components/ui/Button';
import { Textarea } from '@/shared/components/ui/Textarea';
import { Select } from '@/shared/components/ui/Select';
import { Chip } from '@/shared/components/ui/Chip';
import type { CaptureKind } from '@/shared/types';
import { Sparkles, Mic, ImagePlus, FileText } from 'lucide-react';

type Kind = CaptureKind;

const kindOptions: { value: Kind; label: string; icon: React.ReactNode }[] = [
  { value: 'note', label: 'Note', icon: <FileText className="h-3.5 w-3.5" /> },
  { value: 'screenshot', label: 'Screenshot', icon: <ImagePlus className="h-3.5 w-3.5" /> },
  { value: 'voice', label: 'Voice', icon: <Mic className="h-3.5 w-3.5" /> },
];

/**
 * Quick-capture dialog bound to `ui.captureOpen` on the canonical store.
 *
 * Captures are stored without a project when none is chosen (projectId is
 * required by the type, so the inbox sentinel `''` maps to an empty string and
 * `CaptureList` treats empty projectId as "Inbox").
 */
export const CaptureModal: React.FC = () => {
  const open = useWorkOSStore((s) => s.ui.captureOpen);
  const closeCapture = useWorkOSStore((s) => s.closeCapture);
  const addCapture = useWorkOSStore((s) => s.addCapture);
  const pushToast = useWorkOSStore((s) => s.pushToast);
  const projects = useWorkOSStore((s) => s.projects);
  const currentProjectId = useWorkOSStore((s) => s.currentProjectId);

  const [kind, setKind] = useState<Kind>('note');
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState<string>('');
  const [body, setBody] = useState('');

  const submit = () => {
    const trimmed = title.trim();
    if (!trimmed) return;

    addCapture({
      projectId: projectId || currentProjectId || '',
      type: kind,
      title: trimmed,
      content: body.trim() || undefined,
      sourceText: [trimmed, body.trim()].filter(Boolean).join('\n\n'),
      images: [],
    });

    pushToast({ kind: 'success', title: 'Captured', body: trimmed });
    setTitle('');
    setBody('');
    setKind('note');
    setProjectId('');
    closeCapture();
  };

  return (
    <Modal
      open={open}
      onClose={closeCapture}
      size="md"
      title={
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
            <Sparkles className="h-4 w-4" />
          </div>
          Quick Capture
        </div>
      }
      description="Dump anything here. MessMap will structure it later."
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={closeCapture}>
            Cancel
          </Button>
          <Button
            size="sm"
            leftIcon={<Sparkles className="h-3.5 w-3.5" />}
            onClick={submit}
            disabled={!title.trim()}
          >
            Capture
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {kindOptions.map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => setKind(o.value)}
              className={cn('tab-item h-7 text-xs', kind === o.value && 'active')}
            >
              {o.icon}
              {o.label}
            </button>
          ))}
          <div className="ml-auto">
            <Chip variant="brand" size="sm" iconLeft={<Sparkles className="h-3 w-3" />}>
              AI triage available
            </Chip>
          </div>
        </div>

        <Textarea
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="What just happened? A meeting, a screenshot, an ideaâ€¦"
          rows={3}
          autoFocus
        />

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-ink-500">Link to project</label>
            <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">Inbox (no project)</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-ink-500">
              Add detail <span className="text-ink-500">(optional)</span>
            </label>
            <Textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Add context, URLs, snippetsâ€¦"
              rows={1}
              className="h-10 py-2"
            />
          </div>
        </div>

        <p className="text-[11px] text-ink-600">
          Captures are stored locally. Open MessMap to extract tasks, requirements and
          deadlines from them.
        </p>
      </div>
    </Modal>
  );
};
