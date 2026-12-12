import { useEffect, useState } from "react";
import { torrentStats, type TorrentStats } from "../../lib/streamingServer";
import { velaTorrentStats } from "../../lib/torrentEngine";

/** A wait longer than this gets an explanation and alternatives instead of an endless spinner. */
const SLOW_AFTER = 15_000;
/** A torrent without new data for this long is reported as starved. */
const STARVED_AFTER = 20_000;
const SWARM_EVERY = 2000;

/** Whether the current wait (loading or buffering, restarted by `since`) has been going on too long. */
export function useSlowWait(waiting: boolean, since: number): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER);
    return () => clearTimeout(timer);
  }, [waiting, since]);
  return slow;
}

export type Swarm = { stats: TorrentStats; stalledSince?: number };

/** Polls the torrent's swarm while waiting, and says when no data arrives. */
export function useTorrentSwarm(infoHash: string | undefined, serviceUrl: string, waiting: boolean, engine: "vela" | "service" = "service") {
  const [swarm, setSwarm] = useState<Swarm | null>(null);
  useEffect(() => {
    if (!infoHash || !waiting) return;
    let active = true;
    const read = () =>
      void (engine === "vela" ? velaTorrentStats(infoHash) : torrentStats(serviceUrl, infoHash))
        .then((stats) => {
          if (!active) return;
          setSwarm((previous) => {
            const moving = stats.speed > 0 || stats.downloaded > (previous?.stats.downloaded ?? 0);
            return { stats, stalledSince: moving ? undefined : (previous?.stalledSince ?? Date.now()) };
          });
        })
        .catch(() => {});
    read();
    const timer = setInterval(read, SWARM_EVERY);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [engine, infoHash, serviceUrl, waiting]);
  const starved = Boolean(swarm?.stalledSince && Date.now() - swarm.stalledSince > STARVED_AFTER);
  return { swarm, starved };
}

const PACE_EVERY = 3000;
/** The average download speed covers this long... */
const PACE_SPAN = 60_000;
/** ...and says nothing until it covers this much. */
const PACE_MIN = 20_000;
/**
 * A video whose source downloads at less than this many times its bitrate (size over duration)
 * stops to load: a constant bitrate is only the average, and busy scenes need more.
 */
const PACE_MARGIN = 1.2;

export type PaceSample = { at: number; downloaded: number };

/** Average download speed in bytes per second over the samples, once they cover `PACE_MIN`. */
export function averageSpeed(samples: PaceSample[]): number | undefined {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last || last.at - first.at < PACE_MIN) return undefined;
  return ((last.downloaded - first.downloaded) * 1000) / (last.at - first.at);
}

/** Whether a source downloading at `average` bytes per second falls short of a video that needs `needed`. */
export function fallsBehind(average: number | undefined, needed: number | undefined): boolean {
  return average !== undefined && needed !== undefined && needed > 0 && average < needed * PACE_MARGIN;
}

export type Pace = { average?: number; ahead?: number };

/**
 * While a torrent plays on Vela's engine: its average download speed over the last minute, to
 * compare with what the video needs, and the bytes downloaded ahead of the player (which keep
 * growing while it is paused).
 */
export function useTorrentPace(infoHash: string | undefined, active: boolean, engine: "vela" | "service" = "service"): Pace {
  const [pace, setPace] = useState<Pace>({});
  useEffect(() => {
    setPace({});
    if (!infoHash || !active || engine !== "vela") return;
    let alive = true;
    let samples: PaceSample[] = [];
    const read = () =>
      void velaTorrentStats(infoHash)
        .then((stats) => {
          if (!alive) return;
          const at = Date.now();
          // Opened again meanwhile: the count started over.
          const last = samples[samples.length - 1];
          if (last && stats.downloaded < last.downloaded) samples = [];
          samples = [...samples.filter((sample) => at - sample.at <= PACE_SPAN), { at, downloaded: stats.downloaded }];
          setPace({ average: averageSpeed(samples), ahead: stats.ahead });
        })
        .catch(() => {});
    read();
    const timer = setInterval(read, PACE_EVERY);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [active, engine, infoHash]);
  return pace;
}
