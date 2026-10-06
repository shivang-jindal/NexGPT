import type { ScreenshotCard } from '@/shared/types';

export function exportCSV(cards: ScreenshotCard[]): void {
  const headers = ['ID', 'Title', 'Body', 'Tags', 'Created At', 'Image URL'];
  const rows = cards.map((card) => [
    card.id ?? '',
    escapeCSV(card.title ?? ''),
    escapeCSV(card.body ?? ''),
    escapeCSV((card.tags ?? []).join(' | ')),
    card.createdAt ? new Date(card.createdAt).toISOString() : '',
    card.imageUrl ?? '',
  ]);

  const csvContent = [headers, ...rows]
    .map((row) => row.join(','))
    .join('\n');

  const blob = new Blob([`\uFEFF${csvContent}`], {
    type: 'text/csv;charset=utf-8;',
  });
  triggerDownload(blob, `screenshots-${timestamp()}.csv`);
}

export function exportJSON(cards: ScreenshotCard[]): void {
  const payload = {
    exportedAt: new Date().toISOString(),
    count: cards.length,
    screenshots: cards,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  triggerDownload(blob, `screenshots-${timestamp()}.json`);
}

export function cardsToCSVString(cards: ScreenshotCard[]): string {
  const headers = ['ID', 'Title', 'Body', 'Tags', 'Created At', 'Image URL'];
  const rows = cards.map((card) => [
    card.id ?? '',
    escapeCSV(card.title ?? ''),
    escapeCSV(card.body ?? ''),
    escapeCSV((card.tags ?? []).join(' | ')),
    card.createdAt ? new Date(card.createdAt).toISOString() : '',
    card.imageUrl ?? '',
  ]);
  return [headers, ...rows].map((row) => row.join(',')).join('\n');
}

function escapeCSV(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function timestamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}
