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
the transition table and received-quantity clamping. `npm run test:render`
mounts both pages and asserts the controls and empty states that ship.
