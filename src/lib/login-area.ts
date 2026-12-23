// The admin dashboard keeps its own login. The rest of HUNGRY Z shares one login per browser, so signing in as a
// customer, canteen owner or staff member in another tab used to replace the admin's login, and the open admin page
// was then refused as "Forbidden". Which screens open is only a convenience: the server and database check every request.
const isAdminPath = (path: string) => /^\/admin(?:\/|$)/.test(path);
const here = () => typeof window !== "undefined" && isAdminPath(window.location.pathname);

/** Decided once per page load, because the Supabase client is made once per page load. */
const adminPage = here();

/** Where this page keeps its login. `undefined` is Supabase's normal place, used by every page except admin. */
export const loginStorageKey = (): string | undefined => adminPage ? "hungry-admin-login" : undefined;

/** True when a link moved between admin and the rest of the site without loading the page again. */
export const inWrongLoginArea = () => typeof window !== "undefined" && here() !== adminPage;
