import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { qrDetector, readPickupQr } from "@/lib/pickup-qr";

/** The camera, reading the QR on a customer's pickup card. Nothing is recorded or sent. */
export function PickupScanner({ onFound, onClose }: { onFound: (found: { orderId: string; pickupCode: string }) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState("");
  const [wrong, setWrong] = useState(false);
  const found = useRef(onFound);
  found.current = onFound;
  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    let stream: MediaStream | null = null;
    void (async () => {
      try {
        const detector = await qrDetector();
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        const screen = video.current;
        if (stopped || !detector || !screen) { stream.getTracks().forEach((track) => track.stop()); if (!stopped) setProblem("This phone can't scan. Type the pickup code instead."); return; }
        screen.srcObject = stream;
        await screen.play();
        const look = async () => {
          if (stopped) return;
          const codes = await detector.detect(screen).catch(() => []);
          if (stopped) return;
          const order = codes.map((code) => readPickupQr(code.rawValue)).find(Boolean);
          if (order) { stopped = true; found.current(order); return; }
          setWrong(codes.length > 0);
          timer = window.setTimeout(() => void look(), 250);
        };
        void look();
      } catch { if (!stopped) setProblem("The camera could not be opened. Allow the camera, or type the pickup code instead."); }
    })();
    const esc = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => { stopped = true; window.clearTimeout(timer); stream?.getTracks().forEach((track) => track.stop()); document.removeEventListener("keydown", esc); };
  }, [onClose]);
  return (
    <div className="co-modal" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="co-card co-staff-issued is-left" role="dialog" aria-modal="true" aria-label="Scan pickup QR">
        <header><h2>Scan pickup QR</h2><button type="button" className="co-round" aria-label="Close" onClick={onClose}><X aria-hidden="true" /></button></header>
        {problem ? <p role="alert">{problem}</p> : <>
          <video ref={video} className="co-scan" muted playsInline aria-label="Camera" />
          <p role="status">{wrong ? "This is not a HUNGRY Z pickup QR." : "Point the camera at the QR on the customer's phone."}</p>
        </>}
      </section>
    </div>
  );
}
