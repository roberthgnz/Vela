import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ error: undefined as string | undefined, pending: 0, restoring: false }));
const saved = vi.hoisted(() => ({ setItem: vi.fn(), flush: vi.fn() }));
vi.mock("./storage", () => ({
  storage: { getItem: () => null, setItem: saved.setItem },
  flushStorage: saved.flush,
  getStorageStatus: () => ({ backend: "desktop", ...state }),
}));

import { LANGUAGE_KEY, setLanguage } from "./i18n";

describe("language change with pending desktop writes", () => {
  const reload = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    state.error = undefined;
    state.pending = 0;
    state.restoring = false;
    saved.flush.mockResolvedValue(undefined);
    vi.stubGlobal("location", { reload });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("saves and flushes the language before reloading", async () => {
    let finish!: () => void;
    saved.flush.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    const changing = setLanguage("en");
    expect(saved.setItem).toHaveBeenCalledWith(LANGUAGE_KEY, "en");
    expect(reload).not.toHaveBeenCalled();
    finish();
    await changing;
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload away changes that failed to reach disk", async () => {
    state.error = "disk full";
    state.pending = 2;
    await expect(setLanguage("en")).rejects.toThrow("disk full");
    expect(reload).not.toHaveBeenCalled();
  });

  it.each(["pending", "restoring"] as const)("does not reload while %s", async (reason) => {
    if (reason === "pending") state.pending = 1;
    else state.restoring = true;
    await expect(setLanguage("es")).rejects.toThrow();
    expect(reload).not.toHaveBeenCalled();
  });
});
