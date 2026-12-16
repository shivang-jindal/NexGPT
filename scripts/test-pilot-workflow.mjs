/**
 * Synthetic pilot acceptance checks.
 *
 * This follows the supervised pilot checklist without using a real account,
 * provider credential, network transport or customer data. It exercises the
 * actual stores together so a green unit suite cannot hide a broken primary
 * workflow boundary.
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const outDir = mkdtempSync(path.join(root, 'node_modules', '.pilottest-'));
const entry = path.join(outDir, 'entry.ts');
const bundle = path.join(outDir, 'bundle.cjs');

writeFileSync(
  entry,
  `
import { emptyPersistedState, loadWorkOS, restoreWorkOS } from '@/shared/store/persistence';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';
import { restoreWholesalerSnapshot, useWorkOSWholesalerStore } from '@/store/workosStore';

const values = new Map();
const localStorage = {
  get length() { return values.size; },
  getItem(key) { return values.has(key) ? values.get(key) : null; },
  setItem(key, value) { values.set(String(key), String(value)); },
  removeItem(key) { values.delete(String(key)); },
  key(index) { return [...values.keys()][index] ?? null; },
};
globalThis.window = { localStorage };

(async () => {
const report = {};
const projectStore = useWorkOSStore;
const wholesalerStore = useWorkOSWholesalerStore;

projectStore.getState().resetDemo();

const project = projectStore.getState().createProject({
  id: 'pilot-project',
  name: 'Synthetic wholesale pilot',
  description: 'Controlled acceptance workflow',
});
const capture = projectStore.getState().addCapture({
  id: 'pilot-capture',
  projectId: project.id,
  title: 'Incoming stock request',
  sourceText: 'Customer needs 20 rolls of blue cotton by Friday.',
});
const task = projectStore.getState().addTask({
  id: 'pilot-task',
  projectId: project.id,
  title: 'Confirm blue cotton stock',
  assignee: 'Operator',
});
projectStore.getState().markTaskDone(task.id);
const snapshot = projectStore.getState().takeSnapshot(project.id, 'Before customer reply');

const item = wholesalerStore.getState().addStockItem({
  name: 'Blue cotton',
  unit: 'rolls',
  qty: 30,
  minQty: 5,
});
wholesalerStore.getState().adjustStock(item.id, -20, 'Reserve for pilot customer');
const contact = wholesalerStore.getState().addContact({ name: 'Synthetic Buyer', phone: '+919876543210' });
wholesalerStore.getState().toggleContactOptIn(contact.id, true);
const template = wholesalerStore.getState().addTemplate({
  name: 'Pilot follow-up',
  content: 'Hello {{name}}, your stock request is ready for review.',
  category: 'followup',
});
const campaign = wholesalerStore.getState().addCampaign({
  name: 'Pilot draft only',
  projectId: project.id,
  recipientIds: [contact.id],
  templateId: template.id,
  dryRun: true,
});
const campaignResult = await wholesalerStore.getState().runCampaign(campaign.id);

// Delivery-status plumbing: record an official send, then apply a Meta event.
const officialLog = wholesalerStore.getState().addMessageLog({
  phone: contact.phone,
  body: 'Official template send',
  direction: 'outbound',
  status: 'sent',
  messageId: 'wamid.pilot',
});
wholesalerStore.getState().updateMessageLog(officialLog.id, { status: 'delivered' });

const projectState = projectStore.getState();
const projectBackup = {
  ...emptyPersistedState(),
  projects: projectState.projects,
  captures: projectState.captures,
  tasks: projectState.tasks,
  timelineEvents: projectState.timelineEvents,
  snapshots: projectState.snapshots,
};
const wholesalerState = wholesalerStore.getState();
const wholesalerBackup = {
  whatsappSession: wholesalerState.whatsappSession,
  stockItems: wholesalerState.stockItems,
  stockChangeLogs: wholesalerState.stockChangeLogs,
  audienceContacts: wholesalerState.audienceContacts,
  audienceLists: wholesalerState.audienceLists,
  whatsappCampaigns: wholesalerState.whatsappCampaigns,
  whatsappMessageLogs: wholesalerState.whatsappMessageLogs,
  messageTemplates: wholesalerState.messageTemplates,
  aiProviders: wholesalerState.aiProviders,
  aiChatSessions: wholesalerState.aiChatSessions,
  activeAiChatId: wholesalerState.activeAiChatId,
  automationRules: wholesalerState.automationRules,
  automationLogs: wholesalerState.automationLogs,
  outOfStockPrompts: wholesalerState.outOfStockPrompts,
  appSettings: wholesalerState.appSettings,
  localAuditLogs: wholesalerState.localAuditLogs,
};

report.projectCreated = projectStore.getState().getProject(project.id)?.name === 'Synthetic wholesale pilot';
report.captureRecorded = projectStore.getState().captures.some((c) => c.id === capture.id);
report.taskCompleted = projectStore.getState().tasks.some((t) => t.id === task.id && t.status === 'done');
report.snapshotCreated = snapshot.projectId === project.id;
report.timelineHasTrace = projectStore.getState().timelineEvents.filter((e) => e.projectId === project.id).length >= 3;
report.inventoryAdjustmentLogged = wholesalerStore.getState().stockItems.some((s) => s.id === item.id && s.qty === 10) &&
  wholesalerStore.getState().stockChangeLogs.some((l) => l.stockItemId === item.id && l.delta === -20);
report.consentRecorded = wholesalerStore.getState().audienceContacts.some((c) => c.id === contact.id && c.optedIn === true);
report.draftRendered = wholesalerStore.getState().renderTemplate(template.id, { name: contact.name }).includes(contact.name);
report.dryRunNeverSends = campaignResult.sent === 0 && campaignResult.skipped === 1 &&
  campaignResult.recipients[0]?.error === 'Dry run — nothing was sent';
report.dryRunLogged = wholesalerStore.getState().whatsappMessageLogs.some((m) => m.campaignId === campaign.id && m.status === 'received');
report.messageLogAdded = wholesalerStore.getState().whatsappMessageLogs.some((m) => m.id === officialLog.id && m.messageId === 'wamid.pilot');
report.messageLogStatusUpdated = wholesalerStore.getState().whatsappMessageLogs.some((m) => m.id === officialLog.id && m.status === 'delivered');
report.messageLogDefaults = officialLog.mediaType === 'none' && typeof officialLog.createdAt === 'string';

report.projectBackupRestored = restoreWorkOS(projectBackup) === true;
projectStore.getState().hydrate();
report.projectDataSurvivesRestore = loadWorkOS().captures.some((c) => c.id === capture.id) &&
  projectStore.getState().tasks.some((t) => t.id === task.id && t.status === 'done');
report.wholesalerBackupRestored = restoreWholesalerSnapshot(wholesalerBackup) === true;
report.wholesalerDataSurvivesRestore = wholesalerStore.getState().stockItems.some((s) => s.id === item.id && s.qty === 10) &&
  wholesalerStore.getState().whatsappCampaigns.some((c) => c.id === campaign.id && c.dryRun === true);

process.stdout.write(JSON.stringify(report));
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
`,
  'utf8',
);

await build({
  entryPoints: [entry],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  outfile: bundle,
  jsx: 'automatic',
  logLevel: 'error',
  alias: { '@': path.join(root, 'src') },
});

const run = spawnSync(process.execPath, [bundle], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
rmSync(outDir, { recursive: true, force: true });
if (run.status !== 0) {
  console.error(run.stderr || run.stdout);
  process.exit(1);
}

const result = JSON.parse(run.stdout);
let pass = 0;
let fail = 0;
for (const [name, value] of Object.entries(result)) {
  if (value) {
    pass++;
    console.log(`  ok    ${name}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name}`);
  }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
