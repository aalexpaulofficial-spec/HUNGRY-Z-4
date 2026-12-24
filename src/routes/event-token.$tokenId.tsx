import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Ticket } from "lucide-react";
import { GlobalLoadingScreen } from "@/components/foodexa/GlobalLoadingScreen";
import { EventLogoImage } from "@/components/foodexa/FacultyEventLogo";
import { SocialIconLinks } from "@/components/foodexa/SocialIconLinks";
import { getPublicFacultyEventTokenDetails } from "@/lib/hungry.functions";
import { EventFacts, EventTicket } from "@/components/foodexa/EventTicket";
import { EventPicture } from "@/components/events/EventArt";
import "@/components/events/events.css";
import { formatFacultyEventSerial } from "@/lib/faculty-event-serial";

type PublicTokenDetails = {
  token_id: string;
  token_number: string;
  token_status: string;
  event_name: string;
  event_serial_number: number;
  event_description: string;
  event_category: string;
  event_open: boolean;
  event_date: string | null;
  event_time: string | null;
  venue: string;
  canteen_name: string;
  event_logo_url: string | null;
};

const tokenState = ({ token_status, event_open }: PublicTokenDetails) => token_status === "collected" ? "Served" : token_status === "cancelled" ? "Cancelled" : event_open ? "Ready to use" : "Event ended";

export const Route = createFileRoute("/event-token/$tokenId")({
  head: () => ({ meta: [{ title: "Event Token — HUNGRY Z" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: PublicEventTokenPage,
});

function PublicEventTokenPage() {
  const { tokenId } = Route.useParams();
  const getToken = useServerFn(getPublicFacultyEventTokenDetails);
  const [token, setToken] = useState<PublicTokenDetails | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void getToken({ data: { tokenId } }).then((result) => {
      if (active) setToken(result);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "This event token could not be loaded.");
    });
    return () => { active = false; };
  }, [getToken, tokenId]);

  if (!token && !error) return <GlobalLoadingScreen tone="student" />;

  return <main className="hz-rd oz-page oz-token-page">
    <section className="fx-token ev-dialog w-full max-w-md">
      <header className="ev-head">
        {token?.event_logo_url
          ? <EventLogoImage src={token.event_logo_url} alt={`${token.event_name} event logo`} className="ev-head-image" />
          : token ? <EventPicture src={null} category={token.event_category} alt="" /> : <a href="/" className="ev-brand"><img src="/hungryz-logo-h.webp" alt="" /><span className="oz-display">HUNGRY Z</span></a>}
      </header>
      {error && <div role="alert" className="ev-body text-center"><Ticket className="mx-auto h-9 w-9 text-primary" /><h1 className="ev-title mt-3">Token unavailable</h1><p className="ev-desc">{error}</p></div>}
      {token && <div className="ev-body">
        <p className="ev-serial">{formatFacultyEventSerial(token.event_serial_number)}</p>
        <h1 data-no-translate className="ev-title">{token.event_name}</h1>
        {token.event_description && <p data-no-translate className="ev-desc">{token.event_description}</p>}
        <EventFacts date={token.event_date} time={token.event_time} venue={token.venue} canteen={token.canteen_name} />
        <EventTicket serial={formatFacultyEventSerial(token.event_serial_number)} number={token.token_number} canteen={token.canteen_name} status={tokenState(token)} numberLabel="Event token number" usable={tokenState(token) === "Ready to use"} />
        <a href="/" className="rd-btn mt-5 w-full">Open HUNGRY Z</a>
        <div className="ev-follow"><p>Subscribe on YouTube</p><SocialIconLinks className="gap-3" /></div>
      </div>}
    </section>
  </main>;
}
