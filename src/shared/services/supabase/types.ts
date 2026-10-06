/**
 * Supabase database types.
 *
 * ## There are deliberately no tables here yet
 *
 * No schema has been designed, so this file must not invent one. Every table
 * in this map is empty, which means `supabase.from('anything')` will **not**
 * type-check. That is the intended behaviour, not a bug: it makes it
 * impossible to ship a query against a table that does not exist, and it
 * means the first real query cannot be written until RLS has been considered.
 *
 * ## How to add types later
 *
 * 1. Design the schema and apply it as SQL migrations in the Supabase SQL
 *    editor (or via the CLI). Enable RLS on every table.
 * 2. Generate types:
 *
 *    ```bash
 *    npx supabase init
 *    npx supabase login
 *    npx supabase link --project-ref <your-project-ref>
 *    npx supabase gen types typescript --linked > src/shared/services/supabase/database.types.ts
 *    ```
 *
 * 3. Re-export the generated `Database` from this file and delete the empty
 *    stub below. `createClient<Database>()` already threads the type through,
 *    so no other file needs to change.
 *
 * The hand-written shape below only exists so the client can be constructed
 * with a valid (empty) schema type before generation happens.
 */

/** A row that has not been typed yet. Used only for pass-through helpers. */
export type UntypedRow = Record<string, unknown>;

/**
 * Empty schema, structurally compatible with supabase-js's `Database` generic.
 *
 * The `Relationships` array on each table is required by the generic; with no
 * tables it is simply absent.
 */
export interface Database {
  public: {
    Tables: Record<string, never>;
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

/** Convenience alias for a typed row of `T` once real tables exist. */
export type Row<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T] extends { Row: infer R } ? R : UntypedRow;

/** Convenience alias for an INSERT payload of `T` once real tables exist. */
export type Insert<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T] extends { Insert: infer I } ? I : UntypedRow;

/** Convenience alias for an UPDATE payload of `T` once real tables exist. */
export type Update<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T] extends { Update: infer U } ? U : UntypedRow;
