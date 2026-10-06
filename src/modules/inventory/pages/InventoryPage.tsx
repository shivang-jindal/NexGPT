import * as React from 'react';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { cn } from '@/shared/utils/cn';

export const InventoryPage: React.FC = () => {
  const { stockItems, adjustStock, appSettings } = useWorkOSWholesalerStore();

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink-900">Inventory</h1>
          <p className="mt-1 text-sm text-ink-500">
            Textile wholesaler stock tracking with audit logging
          </p>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-white/10 bg-surface shadow-soft">
        <table className="min-w-full divide-y divide-white/[0.08] text-sm">
          <thead className="bg-surface-soft">
            <tr>
              <th className="px-4 py-3 text-left font-medium text-ink-500">Name</th>
              <th className="px-4 py-3 text-left font-medium text-ink-500">Code</th>
              <th className="px-4 py-3 text-left font-medium text-ink-500">Category</th>
              <th className="px-4 py-3 text-left font-medium text-ink-500">Type</th>
              <th className="px-4 py-3 text-left font-medium text-ink-500">Unit</th>
              <th className="px-4 py-3 text-right font-medium text-ink-500">Qty</th>
              <th className="px-4 py-3 text-right font-medium text-ink-500">Min Qty</th>
              <th className="px-4 py-3 text-center font-medium text-ink-500">Active</th>
              <th className="px-4 py-3 text-right font-medium text-ink-500">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.08]">
            {stockItems.map((item) => {
              const low = item.qty <= item.minQty;
              return (
                <tr key={item.id} className="hover:bg-surface-soft/60">
                  <td className="px-4 py-3 font-medium text-ink-900">{item.name}</td>
                  <td className="px-4 py-3 text-ink-600">{item.code || '-'}</td>
                  <td className="px-4 py-3 text-ink-600">{item.category}</td>
                  <td className="px-4 py-3 text-ink-600">{item.type}</td>
                  <td className="px-4 py-3 text-ink-600">{item.unit}</td>
                  <td
                    className={cn(
                      'px-4 py-3 text-right font-semibold',
                      low ? 'text-rose-300' : 'text-ink-900',
                    )}
                  >
                    {item.qty}
                  </td>
                  <td className="px-4 py-3 text-right text-ink-600">{item.minQty}</td>
                  <td className="px-4 py-3 text-center text-ink-600">
                    {item.active ? 'Yes' : 'No'}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex gap-2">
                      <button
                        className="rounded-md border border-white/10 h-7 px-2.5 text-xs hover:bg-surface-soft"
                        onClick={() =>
                          adjustStock(item.id, -1, 'Manual adjustment', 'manual')
                        }
                      >
                        -1
                      </button>
                      <button
                        className="rounded-md border border-white/10 h-7 px-2.5 text-xs hover:bg-surface-soft"
                        onClick={() =>
                          adjustStock(item.id, +1, 'Manual adjustment', 'manual')
                        }
                      >
                        +1
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
