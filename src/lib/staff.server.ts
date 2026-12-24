// Server-only: who a signed-in canteen worker is. The database checks the login, the account and the canteen.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

type Rows = { data: Record<string, unknown>[] | null; error: { message: string } | null };
const db = supabaseAdmin as unknown as { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<Rows> };

export async function workingStaff(userId: string, claims: unknown) {
  const { data } = await db.rpc("hz_working_staff", { p_user: userId, p_session: String((claims as { session_id?: string } | undefined)?.session_id ?? "") });
  const staff = data?.[0];
  return staff ? { name: String(staff["full_name"]), email: String(staff["email"] ?? ""), canteenId: String(staff["canteen_id"]) } : null;
}
