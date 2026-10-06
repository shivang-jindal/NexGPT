/**
 * Public type surface for the WORKOS domain.
 *
 * NOTE: this file (`src/shared/types.ts`) intentionally shadows the sibling
 * directory `src/shared/types/`. Module resolution prefers `types.ts` over
 * `types/index.ts`, so this is the barrel that `@/shared/types` resolves to.
 * Do NOT re-introduce a `types/index.ts` barrel — it would silently become
 * dead code.
 */
export * from './types/domain';
export * from './types/autopsy';
export * from './types/inventory';
export * from './types/whatsapp';
export * from './types/ai';
export * from './types/automation';
export * from './types/settings';
