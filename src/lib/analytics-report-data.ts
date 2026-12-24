// Reads the exact period of a report from Supabase at the moment it is downloaded.
import { supabase } from "@/integrations/supabase/client";
import type { ReportBill, ReportOrder, ReportRefund } from "@/lib/analytics-report";
import { offlineBillNumber } from "@/components/canteen/BillReceipt";

const PAGE = 1000;
async function everyRow<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    const part = (data ?? []) as T[];
    rows.push(...part);
    if (part.length < PAGE) return rows;
  }
}

export async function loadOnlineReportData(canteenId: string, start: Date, end: Date) {
  const from = start.toISOString(), to = end.toISOString();
  const [orders, refunds, menu] = await Promise.all([
    everyRow<ReportOrder>((a, b) => supabase.from("orders").select("id,order_number,created_at,total,discount,subtotal,parcel_charge,status,payment_status,payment_method,lines,completion_workflow,food_received_confirmed_at").eq("canteen_id", canteenId).gte("created_at", from).lt("created_at", to).order("created_at").order("id").range(a, b)),
    everyRow<ReportRefund>((a, b) => supabase.from("refunds").select("order_id,amount,status,razorpay_refund_id,processed_at,created_at,orders!inner(canteen_id,created_at)").eq("orders.canteen_id", canteenId).gte("orders.created_at", from).lt("orders.created_at", to).order("created_at").order("id").range(a, b)),
    everyRow<{ id: string; category: string }>((a, b) => supabase.from("menu_items").select("id,category").eq("canteen_id", canteenId).order("id").range(a, b)),
  ]);
  return { orders, refunds, menu };
}

type DeviceBill = Omit<ReportBill, "number">;
/** Bills from every device, plus the ones on this device that have not been sent yet. */
export async function loadOfflineReportBills(canteenId: string, start: Date, end: Date, device: DeviceBill[]) {
  const local = device.map((bill): ReportBill => ({ ...bill, number: offlineBillNumber(bill.id) }));
  try {
    const saved = await everyRow<{ transaction_id: string; client_created_at: string; lines: unknown; subtotal: number; total: number; payment_method: string; payment_status: string }>((a, b) =>
      supabase.from("offline_pos_transactions").select("transaction_id,client_created_at,lines,subtotal,total,payment_method,payment_status").eq("canteen_id", canteenId).gte("client_created_at", start.toISOString()).lt("client_created_at", end.toISOString()).order("client_created_at").order("transaction_id").range(a, b));
    const bills = new Map(local.map((bill) => [bill.id, bill]));
    for (const row of saved) bills.set(row.transaction_id, {
      id: row.transaction_id, number: offlineBillNumber(row.transaction_id), createdAt: row.client_created_at, subtotal: Number(row.subtotal), total: Number(row.total), paymentMethod: row.payment_method, paymentStatus: row.payment_status,
      lines: (Array.isArray(row.lines) ? row.lines as { name: string; qty: number; unit_price: number }[] : []).map((line) => ({ name: line.name, qty: Number(line.qty), price: Number(line.unit_price) })),
    });
    return { bills: [...bills.values()], source: "all" as const };
  } catch {
    return { bills: local, source: "device" as const };
  }
}
