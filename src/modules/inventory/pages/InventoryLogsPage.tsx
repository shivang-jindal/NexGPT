import * as React from 'react';
import { useWorkOSWholesalerStore } from '@/store/workosStore';

export const InventoryLogsPage: React.FC = () => {
  const { stockChangeLogs } = useWorkOSWholesalerStore();

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-ink-900">Inventory Change Logs</h1>
        <p className="mt-1 text-sm text-ink-500">
          Append-only audit trail. Every stock change is logged locally.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-white/10 bg-surface shadow-soft">
        <table className="min-w-full divide-y divide-white/[0.08] text-sm">
          <thead className="bg-surface-soft">
            <tr>
              <th className="px-4 py-3 text-left font-medium text-ink-500">Timestamp</th>
              <th className="px-4 py-3 text-left font-medium text-ink-500">Item</th>
              <th className="px-4 py-3 text-left font-medium text-ink-500">Action</th>
              <th className="px-4 py-3 text-left font-medium text-ink-500">Field</th>
              <th className="px-4 py-3 text-left font-medium text-ink-500">Old → New</th>
              <th className="px-4 py-3 text-right font-medium text-ink-500">Delta</th>
              <th className="px-4 py-3 text-left font-medium text-ink-500">Reason</th>
              <th className="px-4 py-3 text-left font-medium text-ink-500">Changed By</th>
              <th className="px-4 py-3 text-left font-medium text-ink-500">Source</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.08]">
            {stockChangeLogs
              .slice()
              .reverse()
              .map((log) => (
                <tr key={log.id} className="hover:bg-surface-soft/60">
                  <td className="px-4 py-3 text-ink-600">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-medium text-ink-900">{log.stockItemName}</td>
                  <td className="px-4 py-3 text-ink-600">{log.action}</td>
                  <td className="px-4 py-3 text-ink-600">{log.field}</td>
                  <td className="px-4 py-3 text-ink-600">
                    {log.oldValue ?? '-'} → {log.newValue ?? '-'}
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-ink-900">{log.delta}</td>
                  <td className="px-4 py-3 text-ink-600">{log.reason || '-'}</td>
                  <td className="px-4 py-3 text-ink-600">{log.changedBy}</td>
                  <td className="px-4 py-3 text-ink-600">{log.source}</td>
                </tr>
              ))}
          </tbody>
        </table>
        {stockChangeLogs.length === 0 && (
          <div className="p-6 text-center text-sm text-ink-500">
            No change logs yet. Changes will appear here automatically.
          </div>
        )}
      </div>
    </div>
  );
};
