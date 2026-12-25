import { useEffect, useMemo, useState } from "react";
import { loadSavedBills, mergeBills, type DeviceBill } from "@/lib/analytics-report-data";
import type { ReportBill } from "@/lib/analytics-report";

const REFRESH_MS = 60_000;

/**
 * Offline POS bills of a period from every device of the canteen, together with the bills of this device that were not sent yet.
 * `everywhere` is false while only this device's bills are known: at the start, and without internet.
 */
export function useOfflineBills(canteenId: string, start: Date, end: Date, device: DeviceBill[]) {
  const from = start.getTime(), to = end.getTime(), period = `${canteenId}:${from}:${to}`;
  const [saved, setSaved] = useState<{ period: string; bills: ReportBill[] } | null>(null);
  const waiting = device.filter((bill) => (bill as { syncStatus?: string }).syncStatus !== "synced").length;
  useEffect(() => {
    let active = true;
    const load = () => {
      if (document.visibilityState === "hidden" || !navigator.onLine) return;
      // A failed read keeps what is already shown.
      void loadSavedBills(canteenId, new Date(from), new Date(to)).then((bills) => { if (active) setSaved({ period, bills }); }, () => undefined);
    };
    load();
    const timer = window.setInterval(load, REFRESH_MS);
    window.addEventListener("online", load);
    document.addEventListener("visibilitychange", load);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("online", load); document.removeEventListener("visibilitychange", load); };
  }, [canteenId, from, to, period, waiting]);
  const known = saved?.period === period ? saved.bills : null;
  const bills = useMemo(() => mergeBills(known ?? [], device, new Date(from), new Date(to)), [known, device, from, to]);
  return { bills, everywhere: known !== null };
}
