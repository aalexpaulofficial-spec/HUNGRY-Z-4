export function GlobalLoadingScreen({ overlay = false, visible = true, tone = "website" }: { overlay?: boolean; visible?: boolean; tone?: "website" | "canteen" | "student" }) {
  if (!visible) return null;

  return (
    <div className={`hz-global-loading${overlay ? " is-overlay" : ""} is-${tone}`} role="status" aria-label="Loading HUNGRY Z" aria-busy="true">
      <div className="hz-global-loading-mark" aria-hidden="true">
        <svg className="hz-global-loading-ring" viewBox="0 0 204 204" fill="none">
          <circle className="hz-global-loading-track" cx="102" cy="102" r="99" />
          <circle className="hz-global-loading-progress" cx="102" cy="102" r="99" />
        </svg>
        <img className="hz-global-loading-logo" src={tone === "canteen" ? "/HUNGRY%20Z%20CANTEEN%20DAHSBOARD%20LOGO.png" : tone === "student" ? "/hungryz-splash-logo.webp" : "/HUNGRY%20Z%20Q%20LOGO.png"} alt="" />
      </div>
      {tone === "canteen" && <p className="hz-global-loading-brand" aria-hidden="true"><strong>HUNGRY Z</strong><small>Canteen Dashboard</small></p>}
    </div>
  );
}
