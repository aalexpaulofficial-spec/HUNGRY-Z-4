import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearSessionState, useSessionState } from "@/lib/session-state";

describe("mobile dashboard state persistence", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => cleanup());

  it("keeps navigation state across a closed and reopened app", () => {
    const firstApp = renderHook(() => useSessionState("hungry-test-tab", "home"));
    act(() => firstApp.result.current[1]("orders"));
    expect(localStorage.getItem("hungry-test-tab")).toBe('"orders"');
    firstApp.unmount();

    const reopenedApp = renderHook(() => useSessionState("hungry-test-tab", "home"));
    expect(reopenedApp.result.current[0]).toBe("orders");
    reopenedApp.unmount();
  });

  it("migrates older tab state and clears durable and tab state on logout", () => {
    sessionStorage.setItem("hungry-test-tab", '"menu"');
    const app = renderHook(() => useSessionState("hungry-test-tab", "home"));
    expect(app.result.current[0]).toBe("menu");
    expect(localStorage.getItem("hungry-test-tab")).toBe('"menu"');

    clearSessionState("hungry-test-tab");
    expect(localStorage.getItem("hungry-test-tab")).toBeNull();
    expect(sessionStorage.getItem("hungry-test-tab")).toBeNull();
  });
});
