import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Fetches ALL rows from a PostgREST query using pagination (page size 1000),
 * eliminating the silent 1,000-row / 2,000-row truncation bug.
 */
export async function fetchAllRows<T>(
  buildQuery: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string; code?: string } | null }>,
  pageSize = 1000,
  maxPages = 25,
): Promise<{ data: T[]; error: { message: string; code?: string } | null }> {
  const all: T[] = [];
  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await buildQuery(from, to);
    if (error) {
      return { data: all, error };
    }
    const chunk = (data ?? []) as T[];
    all.push(...chunk);
    if (chunk.length < pageSize) break;
  }
  return { data: all, error: null };
}

/**
 * Checks whether a Supabase error indicates a missing column/table/view/function
 * (i.e., migration 005/006 has not yet been applied to the connected database).
 */
export function isSchemaUpgradeMissingError(err: { message?: string; code?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = err.code ?? '';
  const msg = (err.message ?? '').toLowerCase();
  return (
    code === '42703' || // undefined_column
    code === '42P01' || // undefined_table
    code === 'PGRST202' || // function not found
    code === 'PGRST204' || // column not in schema cache
    code === 'PGRST205' || // table not in schema cache
    msg.includes('does not exist') ||
    msg.includes('could not find the')
  );
}

/**
 * Uploads an attachment (PDF invoice, damage photo, disposal BA) to Supabase Storage.
 */
export async function uploadInventoryDoc(
  supabase: SupabaseClient,
  unitCode: string,
  folder: 'invoices' | 'maintenance' | 'disposals',
  file: File,
): Promise<{ path: string | null; error: string | null }> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `${unitCode}/${folder}/${Date.now()}_${safeName}`;
  const { error } = await supabase.storage.from('inventory-docs').upload(path, file, {
    upsert: false,
    cacheControl: '3600',
  });
  if (error) return { path: null, error: error.message };
  return { path, error: null };
}

export async function getInventoryDocSignedUrl(
  supabase: SupabaseClient,
  path: string,
): Promise<string | null> {
  const { data, error } = await supabase.storage.from('inventory-docs').createSignedUrl(path, 300);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}
