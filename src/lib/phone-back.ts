import { useEffect, useRef } from "react";
import { useBackStep } from "@/lib/back-nav";

/**
 * Makes the phone's own Back (swipe or button) close the screen on top instead of leaving the app.
 * Every open screen owns one browser history entry, numbered by depth, so the entries always
 * match what is on screen however a screen was closed.
 */
type Screen = { close: () => void };
let screens: Screen[] = [];
let settled: (() => void)[] = [];
let timer = 0;
let going = 0;
let listening = false;

const depth = () => Number(window.history.state?.__hzDepth) || 0;
/** A payment must not disappear behind a Back swipe. */
const paymentOpen = () => !!document.querySelector(".razorpay-container, .rd-paywatch");

function plan(wait = 0) {
  window.clearTimeout(timer);
  timer = window.setTimeout(match, wait);
}

/** Adds or removes entries until there is one for each open screen. */
function match() {
  if (going) return;
  const extra = depth() - screens.length;
  if (extra > 0) {
    // Continues in onPop. The timer covers a browser that ignores the request.
    going = window.setTimeout(() => { going = 0; done(); }, 600);
    window.history.go(-extra);
    return;
  }
  for (let next = depth() + 1; next <= screens.length; next++) {
    // Straight to the browser: the page itself has not changed, so the router has nothing to do.
    History.prototype.pushState.call(window.history, { ...(window.history.state ?? {}), __hzDepth: next }, "", window.location.href);
  }
  done();
}

function done() {
  const waiting = settled;
  settled = [];
  waiting.forEach((run) => run());
}

function onPop(event: PopStateEvent) {
  if (going) {
    window.clearTimeout(going);
    going = 0;
    event.stopImmediatePropagation();
    return plan();
  }
  const closing = screens.slice(depth());
  if (closing.length) {
    event.stopImmediatePropagation();
    if (!paymentOpen()) closing.reverse().forEach((screen) => screen.close());
  }
  // A screen that stayed open gets its entry back.
  plan(60);
}

function listen() {
  if (listening) return;
  listening = true;
  window.addEventListener("popstate", onPop, { capture: true });
}

/** Runs once the history entries match the screen, so the address can be changed safely. */
export function afterScreensClose(run: () => void) {
  settled.push(run);
  plan(30);
}

export function useScreenBack(open: boolean, onBack: () => void) {
  const latest = useRef(onBack);
  latest.current = onBack;
  useBackStep(open, onBack);
  useEffect(() => {
    listen();
    plan(); // Also tidies entries left behind by a reload.
    if (!open) return;
    const screen: Screen = { close: () => latest.current() };
    screens = [...screens, screen];
    return () => { screens = screens.filter((s) => s !== screen); plan(); };
  }, [open]);
}
