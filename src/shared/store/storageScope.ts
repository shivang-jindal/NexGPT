/**
 * Per-account localStorage namespacing.
 *
 * ## The problem this solves
 *
 * Both stores persisted to a single fixed key — `workos::v1` and
 * `workos-wholesaler::v1`. With sign-in in place, that is a cross-account leak:
 * the machine has one set of records, so signing in as a second operator loads
 * the first operator's stock, contacts, campaigns and audit log into the second
 * operator's session. The rules in Firestore would correctly keep the two
 * apart remotely while local storage quietly mixed them.
 *
 * ## The fix
 *
 * Resolve the key at call time from the current account. `workos::v1` becomes
 * `workos::v1:u_<uid>`, so each account gets its own bucket. The scope is held
 * in a module-level variable rather than threaded through every call site,
 * because the persistence helpers are called from store subscriptions that have
 * no access to React context.
 *
 * ## The migration policy, stated plainly
 *
 * Existing unscoped data has no account attribution — it predates sign-in.
 * Rather than discard a wholesaler's real stock list, the first account to sign
 * in on a given machine adopts it, and the unscoped key is left in place
 * untouched. It is never deleted automatically: silently destroying someone's
 * business data is not an acceptable default, and the operator can remove it
 * once they have confirmed the migration.
 */

let currentUid: string | null = null;

/**
 * Firebase uids are 28 characters of lowercase alphanumerics. The prefix and
 * length check are belt-and-braces against a scope value ever being used to
 * build a key out of attacker-controlled text.
 */
const UID_SAFE = /^[A-Za-z0-9_-]{6,128}$/;

/**
 * Sets the active account. Pass null for local-only / signed-out operation,
 * which restores the original unscoped keys so an unconfigured build keeps
 * behaving exactly as it did before.
 */
export function setStorageScope(uid: string | null): void {
  currentUid = uid && UID_SAFE.test(uid) ? uid : null;
}

/** The active account, or null. */
export function getStorageScope(): string | null {
  return currentUid;
}

/**
 * The storage key for a base key under the active account.
 *
 * Returns the base key unchanged when there is no account, so a build with no
 * Firebase config is unaffected.
 */
export function scopedKey(base: string): string {
  return currentUid ? `${base}:u_${currentUid}` : base;
}

/**
 * Claims unscoped legacy state for the account that just signed in.
 *
 * Only runs once per account per base key. If the account already has its own
 * bucket, the legacy copy is ignored — a second sign-in must not resurrect the
 * first account's seed data over newer records.
 *
 * Returns true when a copy was made, so the caller can tell the operator.
 */
export function adoptLegacyState(base: string): boolean {
  if (!currentUid || !hasWindow()) return false;
  const target = scopedKey(base);
  if (window.localStorage.getItem(target) != null) return false;

  try {
    const legacy = window.localStorage.getItem(base);
    if (legacy == null) return false;
    window.localStorage.setItem(target, legacy);
    return true;
  } catch {
    // Storage unavailable. The account starts clean rather than failing to open.
    return false;
  }
}

/**
 * Lists every localStorage key belonging to any account, for the Settings page.
 *
 * Deliberately does not return the values: the operator needs to know what is
 * on disk and be able to remove it, not read other accounts' records through a
 * debug panel.
 */
export function listAccountKeys(): { uid: string; base: string; key: string }[] {
  if (!hasWindow()) return [];
  const out: { uid: string; base: string; key: string }[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      const at = key.lastIndexOf(':u_');
      if (at === -1) continue;
      out.push({ uid: key.slice(at + 3), base: key.slice(0, at), key });
    }
  } catch {
    /* storage unavailable */
  }
  return out;
}

/** Removes one account's bucket. Used by "sign out and forget this device". */
export function forgetAccount(base: string, uid: string): boolean {
  if (!hasWindow() || !UID_SAFE.test(uid)) return false;
  try {
    window.localStorage.removeItem(`${base}:u_${uid}`);
    return true;
  } catch {
    return false;
  }
}

function hasWindow(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}