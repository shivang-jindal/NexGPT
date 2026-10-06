import type { StockChangeLog, StockItem, WhatsAppMessageLog } from '@/shared/types';

export function toCsv(rows: any[], headers: string[]): string {
  const h = headers;
  const body = rows.map((r) =>
    h
      .map((k) => {
        const v = r[k] ?? '';
        const s = String(v).replace(/"/g, '""');
        return `"${s}"`;
      })
      .join(','),
  );
  return [h.join(','), ...body].join('\n');
}

export function exportJson(data: any): string {
  return JSON.stringify(data, null, 2);
}

export function buildStockExport(items: StockItem[], logs: StockChangeLog[]) {
  return {
    exportedAt: new Date().toISOString(),
    version: '1.0',
    stockItems: items,
    stockChangeLogs: logs,
  };
}

export function buildMessagesExport(logs: WhatsAppMessageLog[]) {
  return {
    exportedAt: new Date().toISOString(),
    version: '1.0',
    whatsappMessageLogs: logs,
  };
}
