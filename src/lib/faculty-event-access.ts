/** Students, faculty and guests take part in published events. The database checks this again before it gives out a token. */
export function isPublishedEventViewerRole(role: string | null | undefined): boolean {
  return role === "student" || role === "faculty" || role === "guest";
}

/** Only faculty plan events. The server and the database both check this again. */
export function canCreateFacultyEvent(role: string | null | undefined): boolean {
  return role === "faculty";
}

export function canViewPublishedEventsInCanteen(
  role: string | null | undefined,
  currentCanteenId: string | null | undefined,
  requestedCanteenId: string,
): boolean {
  return isPublishedEventViewerRole(role) && currentCanteenId === requestedCanteenId;
}

/** A faculty request can change until its quotation is sent. An event the canteen holds can change while it is published. */
export function canEditFacultyEvent(event: { organizer: string; status: string }): boolean {
  return (event.organizer === "canteen" ? ["published"] : ["requested", "accepted", "changes_requested"]).includes(event.status);
}
