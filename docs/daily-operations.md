# The daily operations desk: follow-ups and the digest

Two screens that answer the owner's two recurring questions: **who is waiting
for me**, and **what needs attention today**. Both are derived from records
that already exist. Neither stores a second copy of anything.

---

## Customer follow-ups (`/whatsapp/followups`)

### What puts a customer in the queue

The message log, read in one direction: a number is waiting when its **latest
inbound message is newer than its latest outbound one**. A reply of any kind
closes it; a new customer message reopens it. Group chats are skipped because
they are not one customer.

The page also merges recent inbound messages from the **local sidecar's
inbound log** (`GET /inbound`) when the bridge is running, deduplicated by
number, timestamp and body. Without that, a customer who wrote while the app
was closed would simply not exist in the queue. If the backend is not running,
the merge is empty and nothing else changes.

### How it is ranked

1. Reachable before unreachable (a blocked or opted-out contact cannot be
   answered, but is still shown).
2. Longest wait first.
3. More unanswered messages first.
4. Name, for a stable order.

There is **no customer-value ranking**. The app has no sales ledger, so an
"overdue value" sort would be invented. Waiting time and message count are
what is actually known.

### The reply target

Adjustable per view: 12 / 24 / 48 / 72 hours. Past it, an entry is marked
**overdue** with the overage. It is a display threshold, not a stored setting.

### Drafts

`draftReply()` picks the operator's own active template that best fits the
message's intent (price / stock / order), fills `{{name}}`, and leaves every
placeholder it cannot know visible. Those are listed under the editor as
*"Fill in before sending: item, price"*. With no matching template it writes a
short neutral acknowledgement that quotes the customer's own message.

A draft is never sent automatically.

### Consent

- A customer who has **opted out** or is **blocked** can be read but not
  messaged: the send and log controls are replaced with the reason and a link
  to Audience.
- An inbound message does not silently clear an opt-out.
- The deep-link send passes the same consent flag the rest of the transport
  uses, so this page cannot bypass a gate the campaign runner honours.

### Sending and logging

- **Open in WhatsApp** opens a `wa.me` link with the number and draft
  pre-filled. WhatsApp itself sends it; the app cannot see that.
- **Log as replied** records the outbound message in the log, which is what
  removes the row. It is deliberately a separate action: the app does not
  claim a message was sent when all it did was open a link.
- **Copy** puts the draft on the clipboard.

---

## Daily digest (dashboard)

`buildDailyDigest()` composes six sections from live stores:

| Section | Reads | Counts |
| --- | --- | --- |
| Stock | active items at or below `minQty` | out + low |
| Run-out forecast | the stockout forecast with the lead time | out + critical + soon |
| Purchase queue | restock entries | needed + ordered |
| Customer replies | the follow-up queue | waiting conversations |
| Message health | message log + campaigns | failed sends, running, drafts |
| Operator decisions | out-of-stock prompt events | pending |

The headline sums what needs a person: out of stock, low stock, running out
inside the lead time, overdue replies, pending decisions and failed sends. A
quiet day says **"Nothing needs attention today."** rather than padding the
list.

### Exporting

- **Copy** / **Download .md** produce the same Markdown: every section, the
  items, and a closing list of what the digest **cannot** see (no sales ledger,
  run-out dates are estimates, messages are only what was logged here).
- **Save to disk** writes `{ markdown, digest }` through the sidecar's
  `/api/storage/:key` as `daily-digest-<date>.json`. It is listed in Settings →
  disk storage and survives a cache clear. With no backend running it reports
  that plainly instead of pretending to save.

Sections link to the screen that can act on them.

---

## Tests

| Suite | Covers |
| --- | --- |
| `npm run test:followup` | pending detection, rank order, waiting/overdue maths, draft template choice, placeholder honesty, consent gates, number-format matching, summary, waiting labels |
| `npm run test:digest` | each section's records and counts, headline arithmetic, quiet-day honesty, Markdown export, limits, determinism |
| `npm run test:render` | the follow-up page and the digest panel mount and render their honest empty states and controls |

Both pure suites assert in both directions: the right record is included
**and** the wrong one is excluded, and each ends with cases that would fail if
the check were decoration.
