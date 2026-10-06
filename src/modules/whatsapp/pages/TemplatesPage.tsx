import * as React from 'react';
import { FileText, Trash2, Plus, Eye } from 'lucide-react';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { Badge, Button, Input, Modal, Textarea, Empty, Select } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';

const CATEGORIES = ['promotional', 'transactional', 'followup', 'auto_reply'] as const;

/** Message templates with `{{variable}}` discovery and a live preview. */
export const TemplatesPage: React.FC = () => {
  const { messageTemplates, addTemplate, updateTemplate, deleteTemplate, renderTemplate } =
    useWorkOSWholesalerStore();

  const [open, setOpen] = React.useState(false);
  const [preview, setPreview] = React.useState<string | null>(null);

  const [name, setName] = React.useState('');
  const [content, setContent] = React.useState('');
  const [category, setCategory] = React.useState<(typeof CATEGORIES)[number]>('promotional');

  const variables = Array.from(content.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)).map((m) => m[1]);
  const uniqueVars = Array.from(new Set(variables));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !content.trim()) return;
    addTemplate({ name: name.trim(), content, category });
    setName('');
    setContent('');
    setCategory('promotional');
    setOpen(false);
  };

  return (
    <PageBody>
      <PageHeader
        eyebrow="WhatsApp"
        eyebrowIcon={<FileText className="h-3.5 w-3.5" />}
        title="Templates"
        description="Reusable messages. Wrap placeholders in double braces, e.g. {{name}} — variables are detected automatically."
        actions={
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>
            New template
          </Button>
        }
      />

      {messageTemplates.length === 0 ? (
        <Empty
          title="No templates yet"
          description="Create one to reuse across campaigns and auto-replies."
          icon={<FileText className="h-7 w-7" />}
          action={<Button onClick={() => setOpen(true)}>Create template</Button>}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {messageTemplates.map((t) => (
            <Panel
              key={t.id}
              title={
                <span className="flex items-center gap-2">
                  {t.name}
                  <Badge variant={t.active ? 'success' : 'muted'} size="sm">
                    {t.active ? 'Active' : 'Paused'}
                  </Badge>
                </span>
              }
              actions={
                <>
                  <button
                    type="button"
                    className="inline-flex h-7 min-w-[72px] items-center justify-center gap-1.5 px-2.5 text-xs font-medium text-ink-600 transition hover:bg-white/[0.06] hover:text-ink-800"
                    onClick={() => setPreview(t.id)}
                    aria-label={`Preview ${t.name}`}
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    className="inline-flex h-7 min-w-[72px] items-center justify-center gap-1.5 px-2.5 text-xs font-medium text-ink-600 transition hover:bg-white/[0.06] hover:text-ink-800"
                    onClick={() => updateTemplate(t.id, { active: !t.active })}
                    aria-label={`Toggle ${t.name}`}
                  >
                    {t.active ? 'Pause' : 'Resume'}
                  </button>
                  <button
                    type="button"
                    className="btn-icon btn-icon-sm text-ink-600 hover:bg-rose-500/[0.12] hover:text-rose-300"
                    onClick={() => deleteTemplate(t.id)}
                    aria-label={`Delete ${t.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              }
            >
              <p className="whitespace-pre-wrap rounded-xl border border-white/10 bg-surface-soft p-3 text-sm text-ink-700">
                {t.content}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Badge variant="info" size="sm">
                  {t.category}
                </Badge>
                {t.variables.map((v) => (
                  <Badge key={v} variant="muted" size="sm">
                    {`{{${v}}}`}
                  </Badge>
                ))}
              </div>
            </Panel>
          ))}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="New template"
        description="Use {{placeholders}} for anything that changes per recipient."
        size="lg"
      >
        <form onSubmit={submit} className="space-y-4">
          <Input
            label="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New stock arrival"
            required
          />
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-500">
              Category
            </label>
            <Select value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
          <Textarea
            label="Message"
            rows={6}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Hi {{name}}, {{item}} just arrived — {{qty}} available at ₹{{price}}."
            required
          />
          {uniqueVars.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-ink-500">Detected:</span>
              {uniqueVars.map((v) => (
                <Badge key={v} variant="info" size="sm">
                  {`{{${v}}}`}
                </Badge>
              ))}
            </div>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || !content.trim()}>
              Save template
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={preview !== null}
        onClose={() => setPreview(null)}
        title="Preview"
        description={
          preview
            ? `${uniqueVars.length || ''} variables shown with sample values`.trim()
            : undefined
        }
      >
        {preview ? (
          <div className="space-y-3">
            <div className="rounded-xl2 border border-white/10 bg-surface-soft p-4 text-sm leading-relaxed text-ink-800">
              {renderTemplate(preview, { name: 'Priya', item: 'Cotton Saree Set', qty: '120', price: '1200', total: '3600' })}
            </div>
            <p className="text-xs text-ink-500">
              Sample values are substituted for every detected variable.
            </p>
          </div>
        ) : null}
      </Modal>
    </PageBody>
  );
};
