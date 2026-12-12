// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Snapshot = {
  status: "active" | "paused" | "dismissed" | "complete";
  step: "welcome" | "profile" | "sources" | "demo";
  demo: "untried" | "started" | "failed" | "confirmed";
};
const state = vi.hoisted(() => ({
  snapshot: { status: "active", step: "welcome", demo: "untried" } as Snapshot,
  listeners: new Set<() => void>(),
  profile: { active: "main", profiles: [{ id: "main", name: "Principal", color: "#d6ef91" }, { id: "other", name: "Otro", color: "#8ec5ff" }] },
  events: [] as string[],
}));
vi.mock("../lib/onboarding", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useOnboarding: () => useSyncExternalStore((listener) => { state.listeners.add(listener); return () => { state.listeners.delete(listener); }; }, () => state.snapshot),
    onboarding: { go: vi.fn(), dismiss: vi.fn(), resume: vi.fn(), finish: vi.fn(), open: vi.fn() },
  };
});
vi.mock("../lib/profiles", () => ({
  useProfiles: () => state.profile,
  profiles: { getSnapshot: () => state.profile, update: vi.fn() },
}));
vi.mock("../lib/i18n", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/i18n")>(),
  languageSetting: () => "system",
  setLanguage: vi.fn(),
}));

import { setLanguage } from "../lib/i18n";
import { onboarding } from "../lib/onboarding";
import { profiles } from "../lib/profiles";
import { GettingStarted, GettingStartedResume, GettingStartedSettings } from "./GettingStarted";

function setSnapshot(value: Partial<Snapshot>) {
  state.snapshot = { ...state.snapshot, ...value };
  for (const listener of [...state.listeners]) listener();
}
function mount() {
  const callbacks = { onAddons: vi.fn(), onAccount: vi.fn(), onDemo: vi.fn(async () => {}) };
  render(<GettingStarted {...callbacks} />);
  return callbacks;
}

describe("getting started guide", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.snapshot = { status: "active", step: "welcome", demo: "untried" };
    state.profile.active = "main";
    state.events = [];
    vi.mocked(onboarding.go).mockImplementation((step) => { state.events.push(`step:${step}`); setSnapshot({ step }); });
    vi.mocked(onboarding.dismiss).mockImplementation(() => setSnapshot({ status: "dismissed" }));
    vi.mocked(onboarding.resume).mockImplementation(() => setSnapshot({ status: "active" }));
    vi.mocked(onboarding.finish).mockImplementation(() => setSnapshot({ status: "complete" }));
    vi.mocked(profiles.update).mockImplementation(() => {});
    vi.mocked(setLanguage).mockImplementation(async () => { state.events.push(`language-at:${state.snapshot.step}`); });
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); } });
    Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute("open"); } });
  });
  afterEach(() => { cleanup(); state.listeners.clear(); });

  it("opens the welcome step without starting playback, contacting account flows or editing profiles", () => {
    const callbacks = mount();
    expect(screen.getByRole("dialog")).toHaveAccessibleName("Tu primera vez en Vela");
    expect(screen.getByText("Paso 1 de 4")).toBeInTheDocument();
    expect(callbacks.onDemo).not.toHaveBeenCalled();
    expect(callbacks.onAddons).not.toHaveBeenCalled();
    expect(callbacks.onAccount).not.toHaveBeenCalled();
    expect(profiles.update).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Continuar" }));
  });

  it("can be omitted with Escape and does not mark the setup completed", () => {
    mount();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onboarding.dismiss).toHaveBeenCalledTimes(1);
    expect(onboarding.finish).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("advances with the current language without reloading and focuses the profile field", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(onboarding.go).toHaveBeenCalledWith("profile");
    expect(setLanguage).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByLabelText("Nombre de este perfil"));
  });

  it("saves the next step before the language change reloads the page", async () => {
    mount();
    fireEvent.click(screen.getByRole("radio", { name: "English" }));
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    await waitFor(() => expect(setLanguage).toHaveBeenCalledWith("en"));
    expect(state.events).toEqual(["step:profile", "language-at:profile"]);
  });

  it("returns to the welcome step if changing the language fails", async () => {
    vi.mocked(setLanguage).mockRejectedValue(new Error("No se pudo guardar el idioma."));
    mount();
    fireEvent.click(screen.getByRole("radio", { name: "English" }));
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo guardar el idioma");
    expect(screen.getByRole("dialog")).toHaveAccessibleName("Tu primera vez en Vela");
    expect(profiles.update).not.toHaveBeenCalled();
  });

  it("does not allow the saved next step to edit profiles while the language reload is pending", async () => {
    let finish!: () => void;
    vi.mocked(setLanguage).mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    mount();
    fireEvent.click(screen.getByRole("radio", { name: "English" }));
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByLabelText("Nombre de este perfil")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Continuar" })).toBeDisabled();
    fireEvent.submit(screen.getByLabelText("Nombre de este perfil").closest("form")!);
    expect(profiles.update).not.toHaveBeenCalled();
    await act(async () => finish());
  });

  it("renames only the selected profile after submitting its name", () => {
    state.snapshot.step = "profile";
    mount();
    fireEvent.change(screen.getByLabelText("Nombre de este perfil"), { target: { value: "Ana" } });
    fireEvent.submit(screen.getByLabelText("Nombre de este perfil").closest("form")!);
    expect(profiles.update).toHaveBeenCalledWith("main", { name: "Ana" });
    expect(onboarding.go).toHaveBeenCalledWith("sources");
  });

  it("does not rename a stale profile after the selected profile changes", () => {
    state.snapshot.step = "profile";
    mount();
    state.profile.active = "other";
    fireEvent.submit(screen.getByLabelText("Nombre de este perfil").closest("form")!);
    expect(profiles.update).not.toHaveBeenCalled();
    expect(onboarding.go).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("El perfil ha cambiado");
  });

  it("hands off to existing addon and account flows only on request, or continues without either", () => {
    state.snapshot.step = "sources";
    const callbacks = mount();
    expect(screen.getByText(/Cinemeta incluye información/)).toHaveTextContent("no vídeos");
    expect(screen.getByText(/puedes usar Vela sin cuenta/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Explorar addons" }));
    expect(callbacks.onAddons).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Ver cuenta de Stremio" }));
    expect(callbacks.onAccount).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Seguir sin configurar" }));
    expect(onboarding.go).toHaveBeenCalledWith("demo");
    expect(callbacks.onDemo).not.toHaveBeenCalled();
  });

  it("does not autoplay or allow picture/sound confirmation before the player reports a start", () => {
    state.snapshot.step = "demo";
    const callbacks = mount();
    expect(screen.getByLabelText("Veo la imagen correctamente")).toBeDisabled();
    expect(screen.getByLabelText("Oigo el sonido correctamente")).toBeDisabled();
    expect(callbacks.onDemo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Terminar sin probar" }));
    expect(onboarding.finish).toHaveBeenCalledWith(false);
  });

  it("only requests the trailer on click and never treats requesting it as successful playback", async () => {
    state.snapshot.step = "demo";
    const callbacks = mount();
    fireEvent.click(screen.getByRole("button", { name: "Reproducir tráiler" }));
    await waitFor(() => expect(callbacks.onDemo).toHaveBeenCalledTimes(1));
    expect(onboarding.finish).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Veo la imagen correctamente")).toBeDisabled();
  });

  it("requires both user confirmations after playback starts to record a verified demonstration", () => {
    state.snapshot = { status: "active", step: "demo", demo: "started" };
    mount();
    fireEvent.click(screen.getByLabelText("Veo la imagen correctamente"));
    fireEvent.click(screen.getByLabelText("Oigo el sonido correctamente"));
    fireEvent.click(screen.getByRole("button", { name: "Finalizar" }));
    expect(onboarding.finish).toHaveBeenCalledWith(true);
  });

  it("can finish after starting a trailer without falsely confirming unchecked sound", () => {
    state.snapshot = { status: "active", step: "demo", demo: "started" };
    mount();
    fireEvent.click(screen.getByLabelText("Veo la imagen correctamente"));
    fireEvent.click(screen.getByRole("button", { name: "Terminar sin confirmar" }));
    expect(onboarding.finish).toHaveBeenCalledWith(false);
  });

  it("keeps a failed demonstration retryable and omittable without allowing confirmation", () => {
    state.snapshot = { status: "active", step: "demo", demo: "failed" };
    mount();
    expect(screen.getByRole("alert")).toHaveTextContent("La demostración no pudo reproducirse");
    expect(screen.getByRole("button", { name: "Reproducir tráiler" })).toBeEnabled();
    expect(screen.getByLabelText("Oigo el sonido correctamente")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Ahora no" }));
    expect(onboarding.dismiss).toHaveBeenCalled();
  });

  it("offers a resume banner only for a paused guide", () => {
    state.snapshot.status = "paused";
    render(<GettingStartedResume />);
    fireEvent.click(screen.getByRole("button", { name: "Retomar guía" }));
    expect(onboarding.resume).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Retomar guía" })).not.toBeInTheDocument();
    act(() => setSnapshot({ status: "dismissed" }));
    expect(screen.queryByText("Continúa tu configuración")).not.toBeInTheDocument();
  });

  it("reopens the guide from Settings without editing the profile or completing the guide", () => {
    state.snapshot.status = "complete";
    render(<GettingStartedSettings />);
    fireEvent.click(screen.getByRole("button", { name: "Ver guía de nuevo" }));
    expect(onboarding.open).toHaveBeenCalledTimes(1);
    expect(profiles.update).not.toHaveBeenCalled();
    expect(onboarding.finish).not.toHaveBeenCalled();
  });
});
