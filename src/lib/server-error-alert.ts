const visitorLeft = (error: unknown): boolean => error instanceof Error
  && (error.name === "AbortError" || error.message === "aborted" || visitorLeft(error.cause));

/** A page or request that crashed on the server. The address never includes the query, which can hold private codes. */
export async function alertServerError(request?: Request, error?: unknown) {
  // Someone closed the page or lost their signal before the answer was ready. Nothing crashed.
  if (request?.signal?.aborted || visitorLeft(error)) return;
  try {
    const { raiseAlert } = await import("./alerts.server");
    await raiseAlert({ key: "server-error", category: "system", title: "HUNGRY Z pages are crashing", detail: `Latest: ${request ? new URL(request.url).pathname.slice(0, 120) : "unknown page"}. The full error is in Vercel > Logs.`, emailAfter: 3 });
  } catch { /* The visitor still gets the error page. */ }
}
