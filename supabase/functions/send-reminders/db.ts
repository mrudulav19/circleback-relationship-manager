// SchedulerDb on top of a service-role supabase-js client. Only `rpc` is used, so any client
// (Deno npm: import or the app's node_modules copy in tests) fits.

import type { Digest, EmailResult, SchedulerDb } from './types.ts';

export interface RpcClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

async function call<T>(client: RpcClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

export function createSchedulerDb(client: RpcClient): SchedulerDb {
  return {
    generateNotifications: () => call<number>(client, 'generate_notifications', {}),
    expirePendingEmails: (now) => call<number>(client, 'expire_pending_emails', { p_now: now.toISOString() }),
    async emailDigests(now, maxUsers, claim) {
      const rows = await call<Digest[] | null>(client, 'email_digests', {
        p_now: now.toISOString(),
        p_max_users: maxUsers,
        p_claim: claim,
      });
      return rows ?? [];
    },
    recordEmailResult: (r: EmailResult) =>
      call<number>(client, 'record_email_result', {
        p_user: r.user_id,
        p_ids: r.ids,
        p_outcome: r.outcome,
        p_local_date: r.local_date,
        p_message_id: r.message_id ?? null,
        p_error: r.error ?? null,
      }),
  };
}
