export function formatFacultyEventSerial(serial: number | string): string {
  const value = String(serial).padStart(3, "0");
  return `EVENT #${value}`;
}

/** Event dates are plain calendar days: 14 Jan 2027. */
export function formatEventDate(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
