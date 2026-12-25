import { useEffect, useState } from "react";

const TEXT: Record<string, string> = {
  en: "No internet. This page may be out of date.",
  hi: "इंटरनेट नहीं है। यह पेज पुराना हो सकता है।",
  kn: "ಇಂಟರ್ನೆಟ್ ಇಲ್ಲ. ಈ ಪುಟ ಹಳೆಯದಾಗಿರಬಹುದು.",
  ta: "இணையம் இல்லை. இந்தப் பக்கம் பழையதாக இருக்கலாம்.",
  ml: "ഇന്റർനെറ്റ് ഇല്ല. ഈ പേജ് പഴയതായിരിക്കാം.",
};

/** Shown while the internet is gone, so an old order status is not taken for a live one. Taps pass through it. */
export function OfflineNotice() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const check = () => setOffline(navigator.onLine === false);
    check();
    window.addEventListener("online", check);
    window.addEventListener("offline", check);
    return () => { window.removeEventListener("online", check); window.removeEventListener("offline", check); };
  }, []);
  return (
    <div role="status" data-no-translate className="pointer-events-none fixed inset-x-0 z-[2000] flex justify-center px-4" style={{ top: "calc(env(safe-area-inset-top, 0px) + 8px)" }}>
      {offline && <span className="rounded-full px-4 py-2 text-center text-sm font-semibold shadow-lg" style={{ background: "#1c1917", color: "#fff", border: "1px solid rgba(255,255,255,.25)" }}>{TEXT[document.documentElement.lang] ?? TEXT.en}</span>}
    </div>
  );
}
