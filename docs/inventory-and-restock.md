# Inventory and the restock queue

Two screens, one rule: the stock table is the only record of quantity. The
restock queue records what was *decided*, and receiving writes through the same
audited stock action as a manual adjustment.

## Stock (`/inventory`)

| Capability | Where |
| --- | --- |
| Create, edit, delete an item (all model fields) | `StockItemForm.tsx` |
| Search across name, code, category, tags, location, HSN | `inventoryQuery.ts` → `matchesSearch` |
| Category / low-stock / active filters | `filterStockItems` |
| Valuation at cost and retail, with an unpriced count | `stockValuation` |
| CSV export of the rows currently shown | `stockCsv` (shared `toCsv`) |
| Quick ±1 adjustment | row actions, logged with reason `Manual adjustment` |

Deleting asks for a typed confirmation and keeps every past change in the
audit log. The item is removed; its history is not.

**Valuation is not revenue.** Units × cost is what the stock is worth, and
units × selling price is what it would bring if all of it sold. The difference
is labelled *potential margin* because nothing has been sold. Items with no
cost price are counted in `unpriced` rather than priced at zero silently.

## Restock queue (`/inventory/restock`)

```
needed ──► ordered ──► received
   └────────┴────────► cancelled
```

- **needed** — on the purchase list. Quantity editable.
- **ordered** — supplier recorded, waiting for delivery.
- **received** — terminal. `receiveRestock` adds `receivedQty` to stock in the
  same store update, with source `purchase` in the audit log. Receiving into a
  deleted item is refused rather than losing the units.
- **cancelled** — terminal. Never touches stock.

Terminal entries are history and can only be removed. They cannot be reopened,
which is what keeps the queue from becoming a second editable copy of stock.

The suggested quantity is `maxQty − qty` when the item defines a maximum (the
operator's own shelf capacity), otherwise `2 × minQty − qty`, never below one.

## Stockout forecast

Above the queue, the Restock page ranks items by **when they will run out**,
projected from the stock change log rather than guessed.

| Step | Rule (`modules/inventory/forecast.ts`) |
| --- | --- |
| Outflow | Negative `qty` deltas in the last 30 days. Deletions and resets are excluded — the record went away, the goods did not leave through trade. Receipts are positive, so they never reduce the rate. |
| Denominator | Days from the earliest quantity record for the item inside the window to now, clamped to 1…30. Not a flat 30: three units out in three days is 1/day, not 0.1/day. |
| Rate | `unitsOut ÷ observedDays` |
| Days of cover | `qty ÷ rate` |
| Projected date | Now + days of cover |
| Suggested purchase | `ceil(rate × (leadTime + 14)) − qty`, at least 1, capped by `maxQty` when set |

Confidence is about evidence, not alarm:

- **high** — 8+ movements over 14+ observed days
- **medium** — 3+ movements over 7+ days
- **low** — anything less
- **none** — no outflow recorded

An item with no movement is not forecast at all; if it is low, the low-stock
list already says so, and inventing a rate would be worse than silence. Items
more than 30 days from running out are also dropped as not actionable. The
lead time is adjustable on the page and feeds both the urgency buckets and the
suggested quantity.

This is an estimate from recorded movement, not a demand model. It cannot see
sales that were never recorded, and the UI says so next to the confidence
label.

## Change history (`/inventory/logs`)

The audit log rendered as sentences instead of raw snapshots:

- **Readable diffs** (`modules/inventory/changeLog.ts`) — an edit names each
  changed field (`Qty 120 → 118 · Cost ₹850 → ₹900`); a movement reads
  `Stock out 10 → 7 (−3)`; a create or delete says what was created or lost.
  Values that cannot be parsed are shown raw rather than guessed.
- **Filters** — free text across item, reason, operator and the rendered
  summary, plus exact action / source / field selects.
- **Summary strip** — entries, entries today, distinct items, distinct
  operators.
- **CSV export** of exactly the filtered rows, with both the readable summary
  and the raw before/after columns.

The log is append-only. This page never edits or deletes an entry.


## What is deliberately not here

- No purchase order is sent to a supplier. "Mark ordered" records a decision;
  messaging stays in the WhatsApp module, where consent and transport apply.
- No sales or revenue figure. There is no sales ledger in this app, and the
  business overview says so rather than deriving revenue from stock value.
- No automatic reordering. Queueing is always an operator action.

## Where it persists

`restockEntries` is part of the wholesaler store: it is saved to
`workos-wholesaler::v1:<uid>` in localStorage, included in the Settings
backup/restore document, and synced per account under `users/{uid}/restockEntries`
(Firestore rules already cover the recursive subcollection). It is not stored in
the sidecar's JSON store.

## Tests

`npm run test:inventory` covers filtering, valuation (including unpriced items),
CSV escaping, reorder suggestions, candidate selection, summary arithmetic,
the transition table and received-quantity clamping. It also covers the
stockout forecast (outflow only, the observed-span denominator, confidence,
ranking, the `maxQty` cap) and the change-history renderer (readable diffs,
filters, stats, CSV). `npm run test:render` mounts both pages and asserts the
controls and empty states that ship.
