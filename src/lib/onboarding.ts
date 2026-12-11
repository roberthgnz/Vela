import { useSyncExternalStore } from "react";
import { storage, type KeyValueStorage } from "./storage";

export const ONBOARDING_KEY = "vela.onboarding.v1";
export const onboardingSteps = ["welcome", "profile", "sources", "demo"] as const;
export type OnboardingStep = (typeof onboardingSteps)[number];
export type OnboardingStatus = "active" | "paused" | "dismissed" | "complete";
export type OnboardingDemo = "untried" | "started" | "failed" | "confirmed";
export type OnboardingSnapshot = Readonly<{ status: OnboardingStatus; step: OnboardingStep; demo: OnboardingDemo }>;

const statuses: readonly OnboardingStatus[] = ["active", "paused", "dismissed", "complete"];
const demos: readonly OnboardingDemo[] = ["untried", "started", "failed", "confirmed"];
// Check before importing App: its stores may write defaults that look like an existing install.
const existingKeys = ["vela.preferences.v2", "vela.preferences.v1", "vela.profiles.v1", "vela.storage.migrated"];
const dismissed: OnboardingSnapshot = { status: "dismissed", step: "welcome", demo: "untried" };

function read(value: string): OnboardingSnapshot | undefined {
  try {
    const saved: unknown = JSON.parse(value);
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return;
    const item = saved as Record<string, unknown>;
    if (item.version !== 1
      || !statuses.includes(item.status as OnboardingStatus)
      || !onboardingSteps.includes(item.step as OnboardingStep)
      || !demos.includes(item.demo as OnboardingDemo)) return;
    return { status: item.status as OnboardingStatus, step: item.step as OnboardingStep, demo: item.demo as OnboardingDemo };
  } catch {
    // Damaged guide metadata must not reset or reinterpret the user's application data.
    return;
  }
}

/** Device-level guide state, independent of profiles and accounts. No application store is
 * imported here: init runs after storage loads and before those stores read/write defaults. */
export function createOnboarding(savedStorage: KeyValueStorage) {
  let snapshot: OnboardingSnapshot = dismissed;
  let initialized = false;
  const listeners = new Set<() => void>();

  const persist = () => {
    try {
      savedStorage.setItem(ONBOARDING_KEY, JSON.stringify({ version: 1, ...snapshot }));
    } catch {
      // The guide remains usable for this session when persistence is unavailable.
    }
  };

  const update = (next: OnboardingSnapshot) => {
    if (snapshot.status === next.status && snapshot.step === next.step && snapshot.demo === next.demo) return;
    snapshot = next;
    persist();
    for (const listener of [...listeners]) listener();
  };

  function init() {
    if (initialized) return;
    initialized = true;
    let next: OnboardingSnapshot;
    try {
      const value = savedStorage.getItem(ONBOARDING_KEY);
      // Any existing (even damaged) guide record prevents an unsolicited welcome after update.
      next = value !== null
        ? read(value) ?? dismissed
        : existingKeys.some((key) => savedStorage.getItem(key) !== null)
          ? dismissed
          : { status: "active", step: "welcome", demo: "untried" };
    } catch {
      // Do not overwrite an unreadable record with defaults. Manual opening remains possible.
      return;
    }
    if (snapshot.status === next.status && snapshot.step === next.step && snapshot.demo === next.demo) persist();
    else update(next);
  }

  return {
    init,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    go(step: OnboardingStep) {
      init();
      if (onboardingSteps.includes(step)) update({ ...snapshot, step });
    },
    pause() {
      init();
      if (snapshot.status === "active") update({ ...snapshot, status: "paused" });
    },
    resume() {
      init();
      if (snapshot.status === "paused") update({ ...snapshot, status: "active" });
    },
    dismiss() {
      init();
      update({ ...snapshot, status: "dismissed" });
    },
    finish(confirmed: boolean) {
      init();
      const verified = confirmed === true && (snapshot.demo === "started" || snapshot.demo === "confirmed");
      update({ ...snapshot, status: "complete", step: "demo", ...(verified ? { demo: "confirmed" } : {}) });
    },
    demoStarted() {
      init();
      // A later callback cannot alter a guide the user already finished or dismissed.
      if (snapshot.status === "complete" || snapshot.status === "dismissed") return;
      if (snapshot.demo !== "confirmed") update({ ...snapshot, demo: "started" });
    },
    demoFailed() {
      init();
      if (snapshot.status === "complete" || snapshot.status === "dismissed") return;
      update({ ...snapshot, demo: "failed" });
    },
    open() {
      init();
      update({ ...snapshot, status: "active", ...(snapshot.status === "complete" ? { step: "welcome" } : {}) });
    },
  };
}

export const onboarding = createOnboarding(storage);

export function useOnboarding(): OnboardingSnapshot {
  return useSyncExternalStore(onboarding.subscribe, onboarding.getSnapshot, onboarding.getSnapshot);
}
