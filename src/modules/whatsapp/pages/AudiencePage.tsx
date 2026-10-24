import * as React from 'react';
import { Users, UserPlus, Trash2, Pencil, ListChecks, Tag } from 'lucide-react';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { isValidE164, formatDisplay } from '@/shared/utils/phone';
import { Badge, Button, Input, Empty } from '@/shared/components/ui';import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import { cn } from '@/shared/utils/cn';

/**
 * Audience management: contacts (E.164 normalised, blockable) and the
 * segment lists that campaigns target.
 */
export const AudiencePage: React.FC = () => {
  const {
    audienceContacts,
    audienceLists,
    addContact,
    updateContact,
    deleteContact,
    toggleContactOptIn,
    addAudienceList,
    deleteAudienceList,
  } = useWorkOSWholesalerStore();

  const [tab, setTab] = React.useState<'contacts' | 'lists'>('contacts');
  const [name, setName] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [tags, setTags] = React.useState('');
  const [phoneError, setPhoneError] = React.useState<string | undefined>();
  const [search, setSearch] = React.useState('');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) return;
    if (!isValidE164(phone)) {
      setPhoneError('Enter a valid phone number (10 digits, or +91… form).');
      return;
    }
    addContact({
      name: name.trim(),
      phone,
      tags: tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    });
    setName('');
    setPhone('');
    setTags('');
    setPhoneError(undefined);
  };

  const q = search.trim().toLowerCase();
  const filtered = audienceContacts.filter(
    (c) =>
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.phone.includes(q) ||
      c.tags.some((t) => t.toLowerCase().includes(q)),
  );

  return (
    <PageBody>
      <PageHeader
        eyebrow="WhatsApp"
        eyebrowIcon={<Users className="h-3.5 w-3.5" />}
        title="Audience"
        description="Contacts and segments that campaigns and auto-replies target. Numbers are stored in E.164 format."
        actions={
          <div className="flex rounded-xl border border-white/10 bg-surface p-0.5 shadow-soft">
            {(['contacts', 'lists'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition',
                  tab === t ? 'bg-brand-600 text-ink-50' : 'text-ink-600 hover:bg-night-800',
                )}
              >
                {t === 'contacts' ? `Contacts (${audienceContacts.length})` : `Lists (${audienceLists.length})`}
              </button>
            ))}
          </div>
        }
      />

      {tab === 'contacts' ? (
        <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
          <Panel
            title="Contacts"
            description="Every number is validated and normalised on save."
            actions={
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search contacts…"
                className="h-8 max-w-[220px] text-[13px]"
              />
            }
            bodyClassName="p-0"
          >
            {filtered.length === 0 ? (
              <div className="p-5">
                <Empty
                  title="No contacts yet"
                  description="Add your first buyer using the form on the right."
                  icon={<Users className="h-7 w-7" />}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-white/[0.08] text-sm">
                  <thead className="bg-surface-soft">
                    <tr>
                      <th className="px-4 py-2.5 text-left font-medium text-ink-500">Name</th>
                      <th className="px-4 py-2.5 text-left font-medium text-ink-500">Phone</th>
                      <th className="px-4 py-2.5 text-left font-medium text-ink-500">Tags</th>
                      <th className="px-4 py-2.5 text-center font-medium text-ink-500">Status</th>
                      <th className="px-4 py-2.5 text-center font-medium text-ink-500">Consent</th>
                      <th className="px-4 py-2.5 text-right font-medium text-ink-500">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.08]">
                    {filtered.map((c) => (
                      <tr key={c.id} className="hover:bg-surface-soft/60">
                        <td className="px-4 py-2.5 font-medium text-ink-900">
                          {c.name}
                          {c.notes ? (
                            <p className="mt-0.5 text-xs font-normal text-ink-500">{c.notes}</p>
                          ) : null}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs text-ink-600">
                          {formatDisplay(c.phone)}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {c.tags.map((t) => (
                              <Badge key={t} variant="muted" size="sm">
                                {t}
                              </Badge>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <button
                            type="button"
                            // The badge was the entire hit target: 24px tall, with
                            // no hover feedback and no focus ring, so it read as a
                            // static label. Pinned to `.btn-sm` height and given
                            // visible hover/focus states.
                            className="inline-flex h-7 items-center rounded-lg transition hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30"
                            onClick={() => updateContact(c.id, { blocked: !c.blocked })}
                            title={c.blocked ? 'Unblock' : 'Block'}
                          >
                            <Badge variant={c.blocked ? 'danger' : 'success'} size="sm">
                              {c.blocked ? 'Blocked' : 'Active'}
                            </Badge>
                          </button>
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <button
                            type="button"
                            className="inline-flex h-7 items-center rounded-lg transition hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30"
                            onClick={() => toggleContactOptIn(c.id, !c.optedIn)}
                            title={c.optedIn ? 'Opt out' : 'Opt in'}
                          >
                            <Badge variant={c.optedIn ? 'success' : 'muted'} size="sm">
                              {c.optedIn ? 'Opted in' : c.optedOutAt ? 'Opted out' : 'Not opted in'}
                            </Badge>
                          </button>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            className="btn-icon btn-icon-sm text-ink-600 hover:bg-rose-500/[0.12] hover:text-rose-300"
                            onClick={() => deleteContact(c.id)}
                            aria-label={`Delete ${c.name}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <Panel title="Add contact" description="Comma-separate tags to build segments.">
            <form onSubmit={submit} className="space-y-3">
              <Input
                label="Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Priya Sharma"
              />
              <Input
                label="Phone"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setPhoneError(undefined);
                }}
                placeholder="9876543210"
                error={phoneError}
                hint="Stored as +919876543210"
              />
              <Input
                label="Tags"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="wholesale, mumbai"
                hint="Used by campaign audiences and rule scopes."
              />
              <Button type="submit" className="w-full" leftIcon={<UserPlus className="h-4 w-4" />}>
                Add contact
              </Button>
            </form>
          </Panel>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
          <Panel title="Segments" description="Named groups of contacts." bodyClassName="p-0">
            {audienceLists.length === 0 ? (
              <div className="p-5">
                <Empty
                  title="No segments yet"
                  description="Create a segment to target a specific group of buyers."
                  icon={<ListChecks className="h-7 w-7" />}
                />
              </div>
            ) : (
              <ul className="divide-y divide-white/[0.08]">
                {audienceLists.map((l) => (
                  <li key={l.id} className="flex items-start gap-4 px-5 py-4">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-ink-900">{l.name}</p>
                      {l.description ? (
                        <p className="mt-0.5 text-sm text-ink-500">{l.description}</p>
                      ) : null}
                      <div className="mt-2 flex flex-wrap gap-1">
                        {l.tags.map((t) => (
                          <Badge key={t} variant="muted" size="sm">
                            <Tag className="h-2.5 w-2.5" />
                            {t}
                          </Badge>
                        ))}
                      </div>
                    </div>
                    <Badge variant="info" size="sm">
                      {l.contactIds.length} contacts
                    </Badge>
                    <button
                      type="button"
                      className="btn-icon btn-icon-sm text-ink-600 hover:bg-rose-500/[0.12] hover:text-rose-300"
                      onClick={() => deleteAudienceList(l.id)}
                      aria-label={`Delete ${l.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="New segment" description="Currently seeded empty; add members below.">
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                const n = (e.currentTarget.elements.namedItem('seg') as HTMLInputElement)?.value.trim();
                if (!n) return;
                addAudienceList({ name: n });
                e.currentTarget.reset();
              }}
            >
              <Input name="seg" label="Segment name" placeholder="Mumbai wholesale buyers" />
              <Button type="submit" className="w-full">
                Create segment
              </Button>
            </form>
            <p className="mt-4 text-xs text-ink-500">
              Members are assigned per campaign, or via the Contacts tab.
            </p>
          </Panel>
        </div>
      )}
    </PageBody>
  );
};
