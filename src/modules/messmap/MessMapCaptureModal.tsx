import * as React from 'react';
import { Wand2, Command } from 'lucide-react';
import {
  Modal,
  Button,
  Textarea,
  useWorkOSStore,
  AIFacade,
  Badge,
} from '../../shared';

export const MessMapCaptureModal: React.FC = () => {
  // This modal is intentionally NOT bound to `ui.captureOpen`.
  //
  // It used to be, which meant it and the plain `CaptureModal` (rendered by
  // `<Overlays />`, bound to `ui.captureOpen`) both flipped open on the same flag:
  // two stacked dialogs, two competing `body.style.overflow` effects, and two Escape
  // handlers calling onClose twice. They are also different UIs - this one extracts
  // entities with the AI facade, that one is a plain note.
  //
  // Local state is the correct scope: the shortcut is global, but the dialog only
  // means anything on the MessMap surface, and nothing outside this component reads it.
  const [captureOpen, setCaptureOpen] = React.useState(false);
  const { addCapture, pushToast } = useWorkOSStore();
  const [text, setText] = React.useState('');
  const [loading, setLoading] = React.useState(false);

  const handleShortcut = React.useCallback((e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      setCaptureOpen(!captureOpen);
    }
  }, [captureOpen, setCaptureOpen]);

  React.useEffect(() => {
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [handleShortcut]);

  React.useEffect(() => {
    if (captureOpen) {
      setText('');
    }
  }, [captureOpen]);

  const submit = async () => {
    const trimmed = text.trim();
    if (!trimmed) {
      pushToast('Paste text to capture', 'error');
      return;
    }
    setLoading(true);
    try {
      const extracted = await AIFacade.extractFromText(trimmed);
      // Captured without a project: file it from the MessMap inbox later.
      const capture = addCapture({ ...extracted, projectId: '' });
      const total =
        extracted.tasks.length +
        extracted.requirements.length +
        extracted.deadlines.length +
        extracted.blockers.length;
      pushToast(`Quick capture: extracted ${total} items`, 'success');
      setText('');
      setCaptureOpen(false);
    } catch {
      pushToast('Quick capture failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={captureOpen}
      onClose={() => setCaptureOpen(false)}
      title={
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-700 border border-brand-200">
            <Wand2 className="h-4 w-4" />
          </span>
          <span>Quick capture</span>
          <Badge variant="outline" size="sm" className="ml-auto">
            <Command className="h-3 w-3 mr-1" />
            ⇧ K
          </Badge>
        </div>
      }
      description="Paste notes, bullets, threads — we'll extract tasks, requirements, deadlines, and blockers."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={() => setCaptureOpen(false)} disabled={loading}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            loading={loading}
            leftIcon={<Wand2 className="h-4 w-4" />}
            disabled={!text.trim()}
          >
            Extract
          </Button>
        </>
      }
    >
      <Textarea
        rows={8}
        autoFocus
        placeholder={`Paste text here… (press ⌘/Ctrl+Enter to extract)\n\n- Todo: Launch beta by Jan 15\n- Must: GDPR data deletion in 30 days\n- Blocked by legal approval on terms`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && text.trim()) {
            submit();
          }
        }}
      />
      <p className="mt-3 text-xs text-ink-500">
        Tip: Use <kbd className="rounded border border-white/10 bg-surface px-1 py-0.5 font-mono text-[10px]">⌘K</kbd> anywhere to open this.
      </p>
    </Modal>
  );
};
