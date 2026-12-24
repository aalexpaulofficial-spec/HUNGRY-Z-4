import { useEffect } from "react";
import { EventCapacityPanel } from "@/components/foodexa/EventCapacityPanel";
import { PublishedEventsTab } from "@/components/foodexa/PublishedEventsTab";

/** The events faculty can take part in come first, then the ones they organize themselves. */
export function FacultyEventSections({ canteenId, canteenName, userId, focusEventId }: { canteenId: string; canteenName: string; userId: string; focusEventId?: string }) {
  // Opened from a notification: show that event as soon as it has loaded.
  useEffect(() => {
    if (!focusEventId) return;
    let tries = 0;
    const look = window.setInterval(() => {
      const card = document.getElementById(`event-${focusEventId}`) ?? document.getElementById(`published-${focusEventId}`);
      if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
      if (card || ++tries > 40) window.clearInterval(look);
    }, 200);
    return () => window.clearInterval(look);
  }, [focusEventId]);

  return (
    <div className="hz-faculty-workspace">
      <PublishedEventsTab canteenId={canteenId} canteenName={canteenName} />
      <EventCapacityPanel mode="faculty" canteenId={canteenId} canteenName={canteenName} userId={userId} />
    </div>
  );
}
