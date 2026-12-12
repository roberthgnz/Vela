// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type PlayerProps = {
  playing: { guidedDemo?: boolean; videoId: string; stream: { url?: string } };
  onStarted?: () => void;
  onFailed?: (message: string) => void;
  onClose: () => void;
};
type Guide = {
  getSnapshot: () => { status: string; step: string; demo: string };
  subscribe: (notify: () => void) => () => void;
  resume: () => void;
  open: () => void;
};
const state = vi.hoisted(() => ({
  profile: { chosen: true, active: "main", profiles: [{ id: "main", name: "Principal", color: "#d6ef91" }] },
  profileListeners: new Set<() => void>(),
  resolve: vi.fn(),
  started: vi.fn(),
  lastPlayer: undefined as PlayerProps | undefined,
  link: undefined as undefined | ((url: string) => void),
  guide: undefined as Guide | undefined,
}));

// The root and its onboarding model are real. UI surfaces and network/native collaborators
// are isolated so these tests exercise navigation and playback callbacks without opening media.
vi.mock("./components/GettingStarted", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    GettingStarted: ({ onAddons, onAccount, onDemo }: { onAddons: () => void; onAccount: () => void; onDemo: () => Promise<void> }) => {
      const guide = useSyncExternalStore((notify) => state.guide!.subscribe(notify), () => state.guide!.getSnapshot());
      return <dialog open aria-label="Guía de prueba">
        <span>Paso: {guide.step}</span>
        <span>Demo: {guide.demo}</span>
        <button onClick={onAddons}>Abrir addons de prueba</button>
        <button onClick={onAccount}>Abrir cuenta de prueba</button>
        <button onClick={() => void onDemo().catch(() => {})}>Probar demo de prueba</button>
      </dialog>;
    },
    GettingStartedResume: () => <button onClick={() => state.guide!.resume()}>Retomar guía de prueba</button>,
    GettingStartedSettings: () => <button onClick={() => state.guide!.open()}>Abrir guía de prueba</button>,
  };
});
vi.mock("./components/Player", () => ({
  Player: (props: PlayerProps) => {
    state.lastPlayer = props;
    return <section aria-label="Reproductor simulado">
      <button onClick={props.onStarted}>Emitir inicio de demo</button>
      <button onClick={() => props.onFailed?.("Fallo de reproducción de prueba.")}>Emitir fallo de demo</button>
      <button onClick={props.onClose}>Cerrar demo de prueba</button>
    </section>;
  },
  PreparingPlayer: ({ onClose }: { onClose: () => void }) => <section aria-label="Preparación simulada"><button onClick={onClose}>Cancelar preparación de prueba</button></section>,
}));
vi.mock("./components/EmbeddedPlayer", () => ({ EmbeddedPlayer: () => <div>Reproductor mpv simulado</div> }));
vi.mock("./components/HomeView", () => ({ HomeView: () => <div>Inicio de prueba</div> }));
vi.mock("./components/BrowseView", () => ({ BrowseView: () => <div>Catálogo de prueba</div> }));
vi.mock("./components/DetailView", () => ({ DetailView: () => <div>Detalle de prueba</div> }));
vi.mock("./components/LibraryView", () => ({ LibraryView: () => <div>Biblioteca de prueba</div> }));
vi.mock("./components/DownloadsView", () => ({ DownloadsView: () => <div>Descargas de prueba</div> }));
vi.mock("./components/CalendarView", () => ({ CalendarView: () => <div>Calendario de prueba</div> }));
vi.mock("./components/AddonsView", () => ({ AddonsView: () => <div>Addons de prueba</div> }));
vi.mock("./components/SettingsView", () => ({
  SettingsView: () => <div><section id="settings-account">Ajustes de cuenta de prueba</section><section id="settings-profiles">Ajustes de perfiles de prueba</section></div>,
  ShortcutTable: () => null,
}));
vi.mock("./components/SearchPalette", () => ({ SearchPalette: () => null }));
vi.mock("./components/UpdateNotice", () => ({ UpdateNotice: () => null }));
vi.mock("./components/Collections", () => ({ CollectionPickerHost: () => null }));
vi.mock("./components/WindowControls", () => ({ native: false, WindowControls: () => null }));
vi.mock("./components/Profiles", () => ({
  ProfileAvatar: () => <span>Avatar</span>,
  ProfilePicker: () => <section className="profile-picker" aria-label="Selector de prueba"><button onClick={() => {
    state.profile = { ...state.profile, chosen: true };
    for (const notify of [...state.profileListeners]) notify();
  }}>Elegir perfil de prueba</button></section>,
  openProfile: vi.fn(),
  usePinGate: () => ({ element: null, ask: vi.fn() }),
}));
vi.mock("./lib/profiles", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    profiles: {},
    useProfiles: () => useSyncExternalStore((notify) => {
      state.profileListeners.add(notify);
      return () => { state.profileListeners.delete(notify); };
    }, () => state.profile),
  };
});
vi.mock("./lib/account", () => ({
  account: { init: vi.fn(async () => {}), sync: vi.fn(async () => {}) },
  useAccount: () => ({ status: "signed-out", syncing: false }),
}));
vi.mock("./lib/playback", () => ({ resolvePlayback: state.resolve, containerProblems: () => [] }));
vi.mock("./lib/embeddedMpv", () => ({ prefersEmbedded: vi.fn(async () => false) }));
vi.mock("./lib/externalPlayback", () => ({
  externalPlayerName: () => "mpv",
  onExternalClosed: () => () => {},
  playExternally: vi.fn(),
}));
vi.mock("./lib/torrentEngine", () => ({ useTorrentEngine: () => "vela", warmVelaEngine: vi.fn(async () => {}), releaseVelaTorrent: vi.fn() }));
vi.mock("./lib/desktop", () => ({
  trayIcon: { restore: () => () => {} },
  useLinks: (callback: (url: string) => void) => { state.link = callback; },
}));
vi.mock("./lib/gamepad", () => ({ interfaceScale: { restore: vi.fn() }, startGamepad: vi.fn() }));
vi.mock("./lib/sourceHistory", () => ({ sourceHistory: { mark: state.started, last: vi.fn() } }));
vi.mock("./lib/updates", () => ({ updates: { supported: () => false, automatic: () => false, check: vi.fn() } }));
vi.mock("./lib/addonHealth", () => ({ addonHealth: { check: vi.fn(async () => {}) } }));

const clients: QueryClient[] = [];
async function mount(step: "welcome" | "profile" | "sources" | "demo" = "sources") {
  const { onboarding } = await import("./lib/onboarding");
  state.guide = onboarding;
  onboarding.init();
  onboarding.open();
  onboarding.go(step);
  const { default: App } = await import("./App");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(<QueryClientProvider client={client}><App /></QueryClientProvider>);
  return onboarding;
}

describe("onboarding integrated with App", () => {
  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
    Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: vi.fn() });
  });
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    state.profile = { chosen: true, active: "main", profiles: [{ id: "main", name: "Principal", color: "#d6ef91" }] };
    state.profileListeners.clear();
    state.lastPlayer = undefined;
    state.started.mockClear();
    state.resolve.mockReset().mockImplementation(async (_meta, stream: { url: string }) => ({ url: stream.url, externalUrl: stream.url }));
  });
  afterEach(() => {
    cleanup();
    for (const client of clients.splice(0)) client.clear();
  });

  it("pauses the guide for addon management and resumes at the same step", async () => {
    const guide = await mount();
    fireEvent.click(screen.getByRole("button", { name: "Abrir addons de prueba" }));
    expect(await screen.findByText("Addons de prueba")).toBeInTheDocument();
    expect(guide.getSnapshot()).toMatchObject({ status: "paused", step: "sources" });
    expect(screen.queryByRole("dialog", { name: "Guía de prueba" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retomar guía de prueba" }));
    expect(await screen.findByRole("dialog", { name: "Guía de prueba" })).toHaveTextContent("Paso: sources");
  });

  it("opens the optional account settings without completing or dismissing the guide", async () => {
    const guide = await mount();
    fireEvent.click(screen.getByRole("button", { name: "Abrir cuenta de prueba" }));
    expect(await screen.findByText("Ajustes de cuenta de prueba")).toBeInTheDocument();
    expect(guide.getSnapshot()).toMatchObject({ status: "paused", step: "sources", demo: "untried" });
  });

  it("pauses an active guide when an addon link opens its installation view", async () => {
    const guide = await mount("welcome");
    const { preferencesStore } = await import("./lib/store");
    const before = preferencesStore.getSnapshot().addons;
    act(() => state.link?.("https://example.test/manifest.json"));
    expect(await screen.findByText("Addons de prueba")).toBeInTheDocument();
    expect(guide.getSnapshot()).toMatchObject({ status: "paused", step: "welcome" });
    expect(preferencesStore.getSnapshot().addons).toBe(before);
    expect(state.resolve).not.toHaveBeenCalled();
  });

  it("waits for the profile picker before showing the guide", async () => {
    state.profile = { ...state.profile, chosen: false };
    await mount();
    expect(screen.getByRole("region", { name: "Selector de prueba" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Guía de prueba" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Elegir perfil de prueba" }));
    expect(await screen.findByRole("dialog", { name: "Guía de prueba" })).toBeInTheDocument();
  });

  it("uses the normal playback path and only records start after the player's actual callback", async () => {
    const guide = await mount("demo");
    fireEvent.click(screen.getByRole("button", { name: "Probar demo de prueba" }));
    await screen.findByRole("region", { name: "Reproductor simulado" });
    expect(state.resolve).toHaveBeenCalledTimes(1);
    expect(state.lastPlayer?.playing).toMatchObject({ guidedDemo: true, videoId: "vela:big-buck-bunny" });
    expect(state.lastPlayer?.playing.stream.url).toBe("https://media.w3.org/2010/05/bunny/trailer.mp4");
    expect(guide.getSnapshot()).toMatchObject({ status: "paused", demo: "untried" });
    fireEvent.click(screen.getByRole("button", { name: "Emitir inicio de demo" }));
    expect(guide.getSnapshot()).toMatchObject({ status: "paused", demo: "started" });
    fireEvent.click(screen.getByRole("button", { name: "Cerrar demo de prueba" }));
    expect(screen.queryByRole("region", { name: "Reproductor simulado" })).not.toBeInTheDocument();
    expect(guide.getSnapshot()).toMatchObject({ status: "paused", demo: "started" });
    fireEvent.click(screen.getByRole("button", { name: "Retomar guía de prueba" }));
    expect(await screen.findByRole("dialog", { name: "Guía de prueba" })).toHaveTextContent("Demo: started");
  });

  it("lets the guide recover when preparing the demo fails", async () => {
    state.resolve.mockRejectedValueOnce(new Error("La demostración no está disponible."));
    const guide = await mount("demo");
    fireEvent.click(screen.getByRole("button", { name: "Probar demo de prueba" }));
    await waitFor(() => expect(guide.getSnapshot()).toMatchObject({ status: "active", step: "demo", demo: "failed" }));
    expect(await screen.findByRole("dialog", { name: "Guía de prueba" })).toHaveTextContent("Demo: failed");
    expect(screen.queryByRole("region", { name: "Reproductor simulado" })).not.toBeInTheDocument();
  });

  it("records playback failures without claiming image or sound was verified", async () => {
    const guide = await mount("demo");
    fireEvent.click(screen.getByRole("button", { name: "Probar demo de prueba" }));
    await screen.findByRole("region", { name: "Reproductor simulado" });
    fireEvent.click(screen.getByRole("button", { name: "Emitir fallo de demo" }));
    expect(guide.getSnapshot()).toMatchObject({ status: "paused", demo: "failed" });
    fireEvent.click(screen.getByRole("button", { name: "Cerrar demo de prueba" }));
    fireEvent.click(screen.getByRole("button", { name: "Retomar guía de prueba" }));
    expect(await screen.findByRole("dialog", { name: "Guía de prueba" })).toHaveTextContent("Demo: failed");
  });

  it("cancels a pending demo preparation without marking a successful playback", async () => {
    let resolve!: (target: { url: string; externalUrl: string }) => void;
    state.resolve.mockReturnValueOnce(new Promise((finish) => { resolve = finish; }));
    const guide = await mount("demo");
    fireEvent.click(screen.getByRole("button", { name: "Probar demo de prueba" }));
    await screen.findByRole("region", { name: "Preparación simulada" });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar preparación de prueba" }));
    await act(async () => resolve({ url: "https://media.w3.org/2010/05/bunny/trailer.mp4", externalUrl: "https://media.w3.org/2010/05/bunny/trailer.mp4" }));
    expect(guide.getSnapshot().demo).toBe("untried");
    expect(screen.queryByRole("region", { name: "Reproductor simulado" })).not.toBeInTheDocument();
  });

  it("does not start the old profile's demo after the active profile changes during preparation", async () => {
    let resolve!: (target: { url: string; externalUrl: string }) => void;
    state.resolve.mockReturnValueOnce(new Promise((finish) => { resolve = finish; }));
    const guide = await mount("demo");
    fireEvent.click(screen.getByRole("button", { name: "Probar demo de prueba" }));
    await screen.findByRole("region", { name: "Preparación simulada" });
    act(() => {
      state.profile = { ...state.profile, active: "other", profiles: [...state.profile.profiles, { id: "other", name: "Otro", color: "#8ec5ff" }] };
      for (const notify of [...state.profileListeners]) notify();
    });
    await act(async () => resolve({ url: "https://media.w3.org/2010/05/bunny/trailer.mp4", externalUrl: "https://media.w3.org/2010/05/bunny/trailer.mp4" }));
    expect(guide.getSnapshot().demo).toBe("untried");
    expect(screen.queryByRole("region", { name: "Reproductor simulado" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Preparación simulada" })).not.toBeInTheDocument();
  });

  it("does not write a late preparation failure into the new profile's source history", async () => {
    let reject!: (error: Error) => void;
    state.resolve.mockReturnValueOnce(new Promise((_finish, fail) => { reject = fail; }));
    const guide = await mount("demo");
    fireEvent.click(screen.getByRole("button", { name: "Probar demo de prueba" }));
    await screen.findByRole("region", { name: "Preparación simulada" });
    act(() => {
      state.profile = { ...state.profile, active: "other", profiles: [...state.profile.profiles, { id: "other", name: "Otro", color: "#8ec5ff" }] };
      for (const notify of [...state.profileListeners]) notify();
    });
    state.started.mockClear();
    await act(async () => reject(new Error("Old profile request failed.")));
    expect(state.started).not.toHaveBeenCalled();
    expect(guide.getSnapshot()).toMatchObject({ status: "paused", demo: "untried" });
    expect(screen.queryByRole("region", { name: "Reproductor simulado" })).not.toBeInTheDocument();
  });
});
