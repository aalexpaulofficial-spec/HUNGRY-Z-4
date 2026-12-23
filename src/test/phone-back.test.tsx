import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/back-nav", () => ({ useBackStep: () => undefined }));
import { afterScreensClose, useScreenBack } from "@/lib/phone-back";

const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 150)));
const depth = () => window.history.state?.__hzDepth ?? 0;
const swipeBack = async () => { window.history.back(); await settle(); };

function Screens({ page, popup, onPage, onPopup }: { page: boolean; popup: boolean; onPage: () => void; onPopup: () => void }) {
  useScreenBack(page, onPage);
  useScreenBack(popup, onPopup);
  return null;
}

/** Closes screens the way the app does: the callback changes what is open. */
function open(page: boolean, popup: boolean) {
  const closed: string[] = [];
  const now = { page, popup };
  const el = () => <Screens {...now} onPage={() => { closed.push("page"); now.page = false; view.rerender(el()); }} onPopup={() => { closed.push("popup"); now.popup = false; view.rerender(el()); }} />;
  const view = render(el());
  return { closed, show: (next: Partial<typeof now>) => { Object.assign(now, next); view.rerender(el()); } };
}

describe("the phone's Back", () => {
  afterEach(async () => { cleanup(); document.body.innerHTML = ""; await settle(); });

  it("closes the screens one at a time, newest first, without leaving the app", async () => {
    const { closed } = open(true, true);
    await settle();
    expect(depth()).toBe(2);
    await swipeBack();
    expect(closed).toEqual(["popup"]);
    await swipeBack();
    expect(closed).toEqual(["popup", "page"]);
    expect(depth()).toBe(0);
  });

  it("leaves no extra step behind when a screen is closed with its own button", async () => {
    const { closed, show } = open(true, false);
    await settle();
    show({ page: false });
    await settle();
    expect(depth()).toBe(0);
    expect(closed).toEqual([]);
  });

  it("keeps the step when one screen replaces another", async () => {
    const { closed, show } = open(true, false);
    await settle();
    show({ page: false, popup: true });
    await settle();
    expect(depth()).toBe(1);
    await swipeBack();
    expect(closed).toEqual(["popup"]);
  });

  it("never hides a payment that is still open", async () => {
    const { closed } = open(true, false);
    await settle();
    document.body.insertAdjacentHTML("beforeend", '<div class="razorpay-container"></div>');
    await swipeBack();
    expect(closed).toEqual([]);
    expect(depth()).toBe(1);
    document.querySelector(".razorpay-container")!.remove();
    await swipeBack();
    expect(closed).toEqual(["page"]);
  });

  it("changes the address only after the screen's own step is gone", async () => {
    const { show } = open(true, false);
    await settle();
    show({ page: false });
    const at: number[] = [];
    afterScreensClose(() => at.push(depth()));
    await settle();
    expect(at).toEqual([0]);
  });
});
