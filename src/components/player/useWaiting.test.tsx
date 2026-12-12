// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/streamingServer", () => ({ torrentStats: vi.fn() }));
vi.mock("../../lib/torrentEngine", () => ({ velaTorrentStats: vi.fn() }));

import { torrentStats } from "../../lib/streamingServer";
import { velaTorrentStats } from "../../lib/torrentEngine";
import { averageSpeed, fallsBehind, useSlowWait, useTorrentPace, useTorrentSwarm } from "./useWaiting";

const stats = (downloaded: number, speed: number) => ({ downloaded, speed, peers: 4, unchoked: 1, uploaded: 0, uploadSpeed: 0 });

describe("useSlowWait", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("reports a long wait and resets when the wait restarts or ends", () => {
    const { result, rerender } = renderHook(({ waiting, since }: { waiting: boolean; since: number }) => useSlowWait(waiting, since), {
      initialProps: { waiting: true, since: 1 },
    });
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(15_000));
    expect(result.current).toBe(true);
    rerender({ waiting: true, since: 2 });
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(14_000));
    expect(result.current).toBe(false);
    rerender({ waiting: false, since: 2 });
    act(() => vi.advanceTimersByTime(20_000));
    expect(result.current).toBe(false);
  });
});

describe("useTorrentSwarm", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(torrentStats).mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it("polls while waiting and flags a swarm that stops sending data", async () => {
    vi.mocked(torrentStats).mockResolvedValue(stats(100, 0) as never);
    const { result } = renderHook(() => useTorrentSwarm("abc", "http://127.0.0.1:11470", true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    // First reading: data arrived (downloaded grew from nothing), so not stalled.
    expect(result.current.swarm?.stats.downloaded).toBe(100);
    expect(result.current.starved).toBe(false);
    // The same total again and again: stalled, and after 20 s starved.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(result.current.swarm?.stalledSince).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_100);
    });
    expect(result.current.starved).toBe(true);
    // Data again: no longer stalled.
    vi.mocked(torrentStats).mockResolvedValue(stats(900, 5000) as never);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(result.current.starved).toBe(false);
    expect(vi.mocked(torrentStats).mock.calls.length).toBeGreaterThan(5);
  });

  it("does nothing without a torrent or once the video plays", () => {
    const { rerender } = renderHook(
      ({ hash, waiting }: { hash?: string; waiting: boolean }) => useTorrentSwarm(hash, "http://127.0.0.1:11470", waiting),
      { initialProps: { hash: undefined as string | undefined, waiting: true } },
    );
    act(() => vi.advanceTimersByTime(5000));
    rerender({ hash: "abc", waiting: false });
    act(() => vi.advanceTimersByTime(5000));
    expect(torrentStats).not.toHaveBeenCalled();
  });
});

describe("torrent pace", () => {
  it("averages the download over the samples once they cover 20 s", () => {
    expect(averageSpeed([])).toBeUndefined();
    expect(averageSpeed([{ at: 0, downloaded: 0 }, { at: 19_000, downloaded: 1e6 }])).toBeUndefined();
    expect(averageSpeed([{ at: 0, downloaded: 0 }, { at: 10_000, downloaded: 9e6 }, { at: 30_000, downloaded: 45e6 }])).toBe(1.5e6);
  });

  it("says a source falls behind when it is not clearly faster than the video", () => {
    // A 17 GB film of 2 h 50 min needs 1.67 MB/s; the swarm gave 1.44 on average.
    const needed = 17_075_041_158 / 10_221.856;
    expect(fallsBehind(1.44e6, needed)).toBe(true);
    // Barely above the average bitrate: busy scenes still stop it.
    expect(fallsBehind(1.9e6, needed)).toBe(true);
    expect(fallsBehind(2.5e6, needed)).toBe(false);
    expect(fallsBehind(undefined, needed)).toBe(false);
    expect(fallsBehind(1e6, undefined)).toBe(false);
    expect(fallsBehind(1e6, 0)).toBe(false);
  });
});

describe("useTorrentPace", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(velaTorrentStats).mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it("measures the last minute of Vela's engine and reports what is downloaded ahead", async () => {
    let downloaded = 0;
    vi.mocked(velaTorrentStats).mockImplementation(async () => {
      downloaded += 3e6;
      return { ...stats(downloaded, 1e6), found: 79, searching: false, ahead: 40e6 } as never;
    });
    const { result } = renderHook(() => useTorrentPace("abc", true, "vela"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(result.current.ahead).toBe(40e6);
    expect(result.current.average).toBeUndefined();
    // 3 MB every 3 s: 1 MB/s, once 20 s are covered...
    await act(async () => {
      await vi.advanceTimersByTimeAsync(21_000);
    });
    expect(result.current.average).toBeCloseTo(1e6, -3);
    // ...and over the last minute only: the torrent slows down to 0.5 MB/s.
    vi.mocked(velaTorrentStats).mockImplementation(async () => {
      downloaded += 1.5e6;
      return { ...stats(downloaded, 5e5), found: 79, searching: false, ahead: 40e6 } as never;
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(90_000);
    });
    expect(result.current.average).toBeCloseTo(5e5, -3);
  });

  it("starts over when the torrent is opened again", async () => {
    let downloaded = 50e6;
    vi.mocked(velaTorrentStats).mockImplementation(async () => {
      downloaded += 3e6;
      return { ...stats(downloaded, 1e6), found: 9, searching: false } as never;
    });
    const { result } = renderHook(() => useTorrentPace("abc", true, "vela"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(result.current.average).toBeDefined();
    downloaded = 0;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(result.current.average).toBeUndefined();
  });

  it("does nothing on Stremio's engine, without a torrent or once inactive", () => {
    const { rerender } = renderHook(
      ({ hash, active, engine }: { hash?: string; active: boolean; engine: "vela" | "service" }) => useTorrentPace(hash, active, engine),
      { initialProps: { hash: "abc" as string | undefined, active: true, engine: "service" as "vela" | "service" } },
    );
    act(() => vi.advanceTimersByTime(5000));
    rerender({ hash: undefined, active: true, engine: "vela" });
    act(() => vi.advanceTimersByTime(5000));
    rerender({ hash: "abc", active: false, engine: "vela" });
    act(() => vi.advanceTimersByTime(5000));
    expect(velaTorrentStats).not.toHaveBeenCalled();
  });
});
