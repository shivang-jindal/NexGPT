/**
 * Supabase integration surface.
 *
 * Import from `@/shared/services/supabase` rather than the individual files,
 * so the internal layout can move without touching call sites — the same
 * convention the rest of `@/shared` follows.
 *
 * ## Current scope
 *
 * Connection architecture only: environment validation, a typed browser
 * client, a key-free connection probe, and a home for generated database types.
 * There is no schema and no query helper yet, by design.
 *
 * ## Where the other storage services will go
 *
 * The intended split is Supabase for relational data, Firebase RTDB for
 * rapidly changing realtime state, Firestore for selected documents, and
 * Cloudflare R2 for large binaries. None of the latter three are implemented.
 * When they arrive they belong as sibling modules under
 * `src/shared/services/`, each owning its own client and error handling, with
 * feature code depending on this barrel rather than on a vendor directly. That
 * is the whole reason this barrel exists now, while there is still only one
 * implementation behind it.
 */

export {
  getSupabaseConfig,
  isSupabaseConfigured,
  isProbeEnabled,
  type SupabaseConfigResult,
  type SupabasePublicConfig,
} from './env';

export {
  getSupabaseClient,
  requireSupabaseClient,
  resetSupabaseClient,
} from './client';

export {
  probeSupabaseConnection,
  type ProbeOutcome,
  type ProbeResult,
  type ProbeStep,
} from './health';

export type { Database, Insert, Row, UntypedRow, Update } from './types';
