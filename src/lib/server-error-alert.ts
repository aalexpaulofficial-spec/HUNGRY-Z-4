/** A page or request that crashed on the server. The address never includes the query, which can hold private codes. */
export async function alertServerError(request?: Request) {
  try {
    const { raiseAlert } = await import("./alerts.server");
    await raiseAlert({ key: "server-error", category: "system", title: "HUNGRY Z pages are crashing", detail: `Latest: ${request ? new URL(request.url).pathname.slice(0, 120) : "unknown page"}. The full error is in Vercel > Logs.`, emailAfter: 3 });
  } catch { /* The visitor still gets the error page. */ }
}
