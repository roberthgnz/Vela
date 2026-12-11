import { describe, expect, it, vi } from "vitest";
import { createOnboarding, ONBOARDING_KEY, type OnboardingSnapshot } from "./onboarding";

function memory(entries: Record<string, string> = {}) {
  const values = new Map(Object.entries(entries));
  return {
    values,
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
    removeItem: vi.fn((key: string) => { values.delete(key); }),
  };
}

function saved(value: OnboardingSnapshot) {
  return JSON.stringify({ version: 1, ...value });
}

describe("first-run guide state", () => {
  it("opens only a new installation and records that decision before app defaults are written", () => {
    const storage = memory();
    const guide = createOnboarding(storage);
    guide.init();
    expect(guide.getSnapshot()).toEqual({ status: "active", step: "welcome", demo: "untried" });
    storage.setItem("vela.preferences.v2", '{"version":2,"library":{}}');
    const reloaded = createOnboarding(storage);
    reloaded.init();
    expect(reloaded.getSnapshot().status).toBe("active");
  });

  it.each(["vela.preferences.v2", "vela.preferences.v1", "vela.profiles.v1", "vela.storage.migrated"])(
    "does not impose the guide when upgrading an installation with %s", (key) => {
      const storage = memory({ [key]: "existing data" });
      const guide = createOnboarding(storage);
      guide.init();
      expect(guide.getSnapshot().status).toBe("dismissed");
      expect(storage.values.get(key)).toBe("existing data");
    },
  );

  it("initializes once even when called again after the app has written defaults", () => {
    const storage = memory();
    const guide = createOnboarding(storage);
    const observed = vi.fn();
    guide.subscribe(observed);
    guide.init();
    const snapshot = guide.getSnapshot();
    const reads = storage.getItem.mock.calls.length;
    const writes = storage.setItem.mock.calls.length;
    storage.values.set("vela.preferences.v2", "new default");
    guide.init();
    expect(guide.getSnapshot()).toBe(snapshot);
    expect(storage.getItem).toHaveBeenCalledTimes(reads);
    expect(storage.setItem).toHaveBeenCalledTimes(writes);
    expect(observed).toHaveBeenCalledTimes(1);
  });

  it("resumes its saved step on reload and keeps handoffs paused until explicitly resumed", () => {
    const storage = memory();
    const guide = createOnboarding(storage);
    guide.go("sources");
    guide.pause();
    const reloaded = createOnboarding(storage);
    reloaded.init();
    expect(reloaded.getSnapshot()).toEqual({ status: "paused", step: "sources", demo: "untried" });
    reloaded.resume();
    expect(reloaded.getSnapshot()).toEqual({ status: "active", step: "sources", demo: "untried" });
  });

  it("does not reopen a dismissed guide on reload, late step changes or playback callbacks", () => {
    const storage = memory();
    const guide = createOnboarding(storage);
    guide.go("demo");
    guide.dismiss();
    guide.demoStarted();
    guide.go("sources");
    const reloaded = createOnboarding(storage);
    reloaded.init();
    expect(reloaded.getSnapshot()).toEqual({ status: "dismissed", step: "sources", demo: "untried" });
    reloaded.resume();
    expect(reloaded.getSnapshot().status).toBe("dismissed");
    reloaded.open();
    expect(reloaded.getSnapshot().status).toBe("active");
    expect(reloaded.getSnapshot().step).toBe("sources");
  });

  it("opens a completed guide from welcome while keeping existing demo evidence", () => {
    const storage = memory();
    const guide = createOnboarding(storage);
    guide.go("demo");
    guide.demoStarted();
    guide.finish(true);
    const reloaded = createOnboarding(storage);
    reloaded.init();
    expect(reloaded.getSnapshot()).toEqual({ status: "complete", step: "demo", demo: "confirmed" });
    reloaded.demoFailed();
    reloaded.demoStarted();
    reloaded.pause();
    expect(reloaded.getSnapshot()).toEqual({ status: "complete", step: "demo", demo: "confirmed" });
    reloaded.open();
    expect(reloaded.getSnapshot()).toEqual({ status: "active", step: "welcome", demo: "confirmed" });
  });

  it("only confirms picture and sound after a playback-start callback", () => {
    const guide = createOnboarding(memory());
    guide.finish(true);
    expect(guide.getSnapshot()).toMatchObject({ status: "complete", demo: "untried" });
    guide.open();
    guide.go("demo");
    guide.demoFailed();
    guide.finish(true);
    expect(guide.getSnapshot().demo).toBe("failed");
    guide.open();
    guide.demoStarted();
    guide.finish(true);
    expect(guide.getSnapshot().demo).toBe("confirmed");
  });

  it("can finish without claiming the demo was verified, or retain a real failed result", () => {
    const guide = createOnboarding(memory());
    guide.finish(false);
    expect(guide.getSnapshot()).toEqual({ status: "complete", step: "demo", demo: "untried" });
    guide.open();
    guide.demoFailed();
    guide.finish(false);
    expect(guide.getSnapshot().demo).toBe("failed");
  });

  it("keeps status paused when playback starts or fails while another view is open", () => {
    const guide = createOnboarding(memory());
    guide.go("demo");
    guide.pause();
    guide.demoStarted();
    expect(guide.getSnapshot()).toEqual({ status: "paused", step: "demo", demo: "started" });
    guide.demoFailed();
    expect(guide.getSnapshot()).toEqual({ status: "paused", step: "demo", demo: "failed" });
  });

  it.each([
    "broken JSON", "null", "[]",
    JSON.stringify({ version: 2, status: "active", step: "welcome", demo: "untried" }),
    JSON.stringify({ version: 1, status: "active", step: "unknown", demo: "untried" }),
    JSON.stringify({ version: 1, status: "active", step: "welcome", demo: "unknown" }),
    JSON.stringify({ version: 1, status: "unknown", step: "welcome", demo: "untried" }),
  ])("does not unexpectedly reopen or reset data for damaged guide metadata: %s", (raw) => {
    const storage = memory({ [ONBOARDING_KEY]: raw, "vela.preferences.v2": "preserve library", "vela.account.v1": "preserve account" });
    const guide = createOnboarding(storage);
    guide.init();
    expect(guide.getSnapshot()).toEqual({ status: "dismissed", step: "welcome", demo: "untried" });
    expect(storage.values.get("vela.preferences.v2")).toBe("preserve library");
    expect(storage.values.get("vela.account.v1")).toBe("preserve account");
    expect(storage.removeItem).not.toHaveBeenCalled();
    expect(storage.setItem.mock.calls.every(([key]) => key === ONBOARDING_KEY)).toBe(true);
  });

  it("does not leak unknown saved fields into the snapshot or rewrite unrelated data", () => {
    const raw = JSON.stringify({ version: 1, status: "active", step: "profile", demo: "untried", token: "do not retain" });
    const storage = memory({ [ONBOARDING_KEY]: raw });
    const guide = createOnboarding(storage);
    guide.init();
    expect(guide.getSnapshot()).toEqual({ status: "active", step: "profile", demo: "untried" });
    expect(storage.values.get(ONBOARDING_KEY)).not.toContain("token");
  });

  it("keeps snapshots stable, skips no-op notifications and unsubscribes correctly", () => {
    const guide = createOnboarding(memory({ [ONBOARDING_KEY]: saved({ status: "active", step: "sources", demo: "untried" }) }));
    guide.init();
    const first = guide.getSnapshot();
    const listener = vi.fn();
    const unsubscribe = guide.subscribe(listener);
    guide.go("sources");
    guide.open();
    expect(guide.getSnapshot()).toBe(first);
    expect(listener).not.toHaveBeenCalled();
    guide.go("demo");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(guide.getSnapshot()).not.toBe(first);
    unsubscribe();
    guide.pause();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("ignores invalid runtime steps without writing them", () => {
    const guide = createOnboarding(memory());
    guide.init();
    const before = guide.getSnapshot();
    guide.go("bad" as never);
    expect(guide.getSnapshot()).toBe(before);
  });

  it("does not fail startup when storage reads or writes throw", () => {
    const storage = memory();
    storage.getItem.mockImplementation(() => { throw new Error("unavailable"); });
    const guide = createOnboarding(storage);
    expect(() => guide.init()).not.toThrow();
    expect(guide.getSnapshot().status).toBe("dismissed");
    expect(storage.setItem).not.toHaveBeenCalled();
    storage.setItem.mockImplementation(() => { throw new Error("quota full"); });
    expect(() => guide.open()).not.toThrow();
    expect(guide.getSnapshot().status).toBe("active");
    expect(() => guide.go("demo")).not.toThrow();
    expect(guide.getSnapshot().step).toBe("demo");
  });
});
