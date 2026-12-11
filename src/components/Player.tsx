import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  ArrowLeft,
  Captions,
  ChevronsLeft,
  ChevronsRight,
  Gauge,
  LoaderCircle,
  Maximize,
  Minimize,
  MonitorPlay,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { Episode, MediaItem } from "../lib/contracts";
import { episodeCode, nextEpisode } from "../lib/episodes";
import { externalPlayerName, playExternally } from "../lib/externalPlayback";
import { formatNumber, locale, t } from "../lib/i18n";
import { log } from "../lib/log";
import { readMkvChapters, type Chapter } from "../lib/mkvChapters";
import {
  activeSegment,
  skipMarks,
  skipSegments,
  useSeriesMarks,
} from "../lib/skipSegments";
import { storage } from "../lib/storage";
import { preferencesStore, usePreferences } from "../lib/store";
import {
  describeTorrent,
  prepareTorrent,
  removeTorrent,
  setTorrentProfile,
  suggestedProfile,
  torrentProfile,
  torrentProfiles,
  type TorrentProfile,
} from "../lib/streamingServer";
import { streamQuality } from "../lib/streams";
import { releaseVelaTorrent } from "../lib/torrentEngine";
import { useEmbeddedLibrary } from "../lib/embeddedMpv";
import { LibmpvInstall } from "./LibmpvInstall";
import { requestRange } from "../lib/transport";
import { clock, errorMessage, safeImage } from "../lib/utils";
import { Dialog } from "./Primitives";
import {
  native,
  setFullscreen,
  useWindowState,
  WindowControls,
} from "./WindowControls";
import { SpeedPanel, TrackPanel } from "./player/panels";
import {
  episodeText,
  mediaErrorMessage,
  sourceProblem,
  stepSpeed,
  volumeKey,
  type Playing,
  type Status,
} from "./player/shared";
import { handleShortcut, usePlayerShortcuts } from "./player/shortcuts";
import { useAudioTracks } from "./player/useAudioTracks";
import { useMediaSource } from "./player/useMediaSource";
import { useNextCountdown } from "./player/useNextCountdown";
import { useOverlay } from "./player/useOverlay";
import { useSubtitles } from "./player/useSubtitles";
import {
  fallsBehind,
  useSlowWait,
  useTorrentPace,
  useTorrentSwarm,
} from "./player/useWaiting";
import { useWatchProgress } from "./player/useWatchProgress";

export type { Playing } from "./player/shared";

/**
 * The title's art while a source loads: its backdrop, dimmed, with the logo (or the name) pulsing.
 * The same cover is shown while Vela prepares the source and until the video starts.
 */
function CoverArt({ meta }: { meta: MediaItem }) {
  const [logoFailed, setLogoFailed] = useState(false);
  const background = safeImage(meta.background) ?? safeImage(meta.poster);
  const logo = logoFailed ? undefined : safeImage(meta.logo);
  return (
    <>
      {background && (
        <img className="player-cover-art" src={background} alt="" />
      )}
      {logo ? (
        <img
          className="player-cover-logo"
          src={logo}
          alt={meta.name}
          onError={() => setLogoFailed(true)}
        />
      ) : (
        <strong className="player-cover-name">{meta.name}</strong>
      )}
    </>
  );
}

/** Whether the clock after the seek bar shows the time left or when the video will end. */
const timeModeKey = "vela.ui.player.timeMode";
type TimeMode = "remaining" | "end";

/**
 * Covers the video after a while paused and untouched: what is being watched, its logo or name,
 * the episode and its synopsis. Any movement or key brings the controls back.
 */
function PauseScreen({ playing }: { playing: Playing }) {
  const [logoFailed, setLogoFailed] = useState(false);
  const logo = logoFailed ? undefined : safeImage(playing.meta.logo);
  const synopsis = playing.episode?.overview || playing.meta.description;
  return (
    <div className="player-away" aria-hidden="true">
      <div className="player-away-text">
        <span className="player-away-label">{t("player.youreWatching")}</span>
        {logo ? (
          <img src={logo} alt="" onError={() => setLogoFailed(true)} />
        ) : (
          <strong>{playing.meta.name}</strong>
        )}
        {playing.episode && <span className="player-away-episode">{episodeText(playing.episode)}</span>}
        {synopsis && <p>{synopsis}</p>}
      </div>
    </div>
  );
}

/** The player while Vela resolves the source (torrent metadata, probing): only its cover. */
export function PreparingPlayer({
  meta,
  episode,
  onClose,
}: {
  meta: MediaItem;
  episode?: Episode;
  onClose: () => void;
}) {
  const { fullscreen } = useWindowState();
  return (
    <Dialog
      title={t("player.preparingTitle", { name: meta.name })}
      onClose={onClose}
      className="player-dialog preparing"
      hideClose
    >
      <div className="player" data-status="loading">
        <div className="player-loading cover" role="status">
          <CoverArt meta={meta} />
          <span>{t("player.preparingSource")}</span>
        </div>
        <div className="player-top" data-tauri-drag-region>
          <button
            className="player-icon"
            aria-label={t("common.back")}
            title={t("player.backTitle")}
            onClick={onClose}
          >
            <ArrowLeft size={20} />
          </button>
          <div className="player-title" data-tauri-drag-region>
            <strong data-tauri-drag-region>{meta.name}</strong>
            {episode && (
              <span data-tauri-drag-region>{episodeText(episode)}</span>
            )}
          </div>
          {!fullscreen && <WindowControls onError={() => undefined} />}
        </div>
      </div>
    </Dialog>
  );
}

/**
 * The integrated player. The pieces live in `./player`: the source and conversion
 * (`useMediaSource`), audio tracks (`useAudioTracks`), subtitles (`useSubtitles`), progress and
 * watched marks (`useWatchProgress`), waits and torrent swarm (`useWaiting`), the next-episode
 * countdown, transient feedback (`useOverlay`), the keyboard (`shortcuts`) and the popovers
 * (`panels`). This component wires them to the video element and draws the controls.
 */
export function Player({
  playing,
  onClose,
  onNext,
  onStarted,
  onFailed,
  onEmbedded,
}: {
  playing: Playing;
  onClose: () => void;
  /** Starts the next episode; resolves when it is playing or rejects with a reason. */
  onNext?: (episode: Episode) => void;
  /** The source played for the first time / could not be played. */
  onStarted?: () => void;
  onFailed?: (message: string) => void;
  /** Switch this source to mpv inside Vela's window, from the given position. */
  onEmbedded?: (time: number, subtitles?: boolean) => void;
}) {
  const prefs = usePreferences();
  const embeddedLibrary = useEmbeddedLibrary();
  const settings = prefs.player;
  const video = useRef<HTMLVideoElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const windowState = useWindowState();
  const [browserFullscreen, setBrowserFullscreen] = useState(false);
  const fullscreen = native ? windowState.fullscreen : browserFullscreen;
  const [status, setStatus] = useState<Status>("loading");
  const [waitingSince, setWaitingSince] = useState(Date.now());
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(() => {
    const saved = Number(storage.getItem(volumeKey));
    return Number.isFinite(saved) && saved > 0 && saved <= 1 ? saved : 1;
  });
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [playbackError, setError] = useState("");
  /** The source answered with an HTTP error or not at all: no other player would do better. */
  const [sourceDown, setSourceDown] = useState(false);
  /** Why the built-in player cannot decode this file, when there is no conversion (see below). */
  const [unsupported, setUnsupported] = useState<string[]>();
  /** A file that plays but not fully (its picture without sound): mpv is offered without stopping it. */
  const [mpvHint, setMpvHint] = useState("");
  const [notice, setNotice] = useState("");
  const [externalBusy, setExternalBusy] = useState(false);
  /** The open popover (audio and subtitles, or speed), aligned with the button that opened it. */
  const [popover, setPopover] = useState<{
    kind: "tracks" | "speed";
    right: number;
  } | null>(null);
  const openPopover = (kind: "tracks" | "speed", button: HTMLElement) =>
    setPopover((current) => {
      if (current?.kind === kind) return null;
      const box = surface.current?.getBoundingClientRect();
      const right = box
        ? Math.max(12, box.right - button.getBoundingClientRect().right)
        : 12;
      return { kind, right };
    });
  const [hover, setHover] = useState<{ x: number; time: number } | null>(null);
  const [resumed, setResumed] = useState(false);
  const [nextDismissed, setNextDismissed] = useState(false);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  /** The video played for the first time (the player is mounted again for every source). */
  const [begun, setBegun] = useState(false);
  // Inspection can finish before playback starts. Its compatibility warning must stop
  // blocking the picture as soon as the element proves it can play.
  const error = playbackError || (
    !begun && unsupported?.length && embeddedLibrary !== undefined &&
    !(embeddedLibrary && onEmbedded)
      ? t("player.needsMpv", { problems: unsupported.join(", ") })
      : ""
  );
  const seriesId = playing.meta.type === "series" ? playing.meta.id : "";
  const marks = useSeriesMarks(seriesId);
  const next = useMemo(
    () => nextEpisode(playing.meta, playing.videoId),
    [playing.meta, playing.videoId],
  );
  const episodeLine = episodeText(playing.episode);

  const { idle, setIdle, still, flash, showFlash, hud, showHud, pulse, showPulse, wake } =
    useOverlay(video);
  const [timeMode, setTimeMode] = useState<TimeMode>(() =>
    storage.getItem(timeModeKey) === "end" ? "end" : "remaining",
  );
  const toggleTimeMode = () =>
    setTimeMode((current) => {
      const nextMode = current === "end" ? "remaining" : "end";
      try {
        storage.setItem(timeModeKey, nextMode);
      } catch {
        /* Optional, like the volume. */
      }
      return nextMode;
    });
  const progress = useWatchProgress(playing, next, video);
  const media = useMediaSource({
    playing,
    video,
    save: progress.save,
    onError: setError,
    onSwitching: () => {
      setStatus("loading");
      setWaitingSince(Date.now());
      showFlash(t("player.switchingToConversion"));
    },
    onHlsAudioSwitched: (key) => audio.setAudioKey(key),
    onUnsupported: setUnsupported,
  });
  const {
    source,
    converting,
    convertedBecause,
    usingHls,
    probe,
    hls,
    pending,
    resumeAt,
    mount,
    hlsAudio,
    hlsSubtitles,
    switchToConversion,
  } = media;
  const audio = useAudioTracks({
    video,
    hls,
    source,
    usingHls,
    converting,
    transcodeUrl: playing.transcodeUrl,
    probe,
    hlsAudio,
    pending,
    settings,
    switchToConversion,
  });
  const { audioTracks, audioKey, chooseAudio } = audio;

  // Without a conversion, a file the built-in player cannot decode goes to embedded mpv, from where
  // it was, when the machine has a libmpv; otherwise the error panel offers to download one.
  const onEmbeddedRef = useRef(onEmbedded);
  onEmbeddedRef.current = onEmbedded;
  const handedToMpv = useRef(false);
  useEffect(() => {
    if (
      !unsupported?.length ||
      embeddedLibrary === undefined ||
      handedToMpv.current
    )
      return;
    const problems = unsupported.join(", ");
    if (embeddedLibrary && onEmbeddedRef.current) {
      handedToMpv.current = true;
      log.info(
        `player: built-in player cannot decode (${problems}), switching to embedded mpv`,
      );
      onEmbeddedRef.current(
        video.current && video.current.currentTime > 0
          ? video.current.currentTime
          : resumeAt.current,
      );
    } else if (started.current) setMpvHint(problems);
  }, [begun, embeddedLibrary, resumeAt, unsupported]);

  /** Where mpv starts when the user switches to it: the position, or the saved one before playing. */
  const mpvStart = () =>
    video.current && video.current.currentTime > 0
      ? video.current.currentTime
      : resumeAt.current;
  const subs = useSubtitles({
    video,
    hls,
    playing,
    probe,
    status,
    converting,
    hlsSubtitles,
    settings,
    audioTracks,
    audioKey,
    setNotice,
    showFlash,
  });
  const {
    subtitleTracks,
    subtitleKey,
    activeSubtitle,
    cues,
    shown,
    delay,
    subtitleBusy,
    chooseSubtitle,
    changeDelay,
    cycleSubtitles,
  } = subs;

  /* ---------- Intro and credits ---------- */

  // Chapters come from the original file (not the conversion); only Matroska files are read. Not
  // before the video plays: for a torrent, reading the Chapters element (often far into the file)
  // would compete with the first pieces.
  useEffect(() => {
    if (!begun) return;
    const controller = new AbortController();
    setChapters([]);
    readMkvChapters((start, length) =>
      requestRange(playing.url, start, length, controller.signal),
    )
      .then((list) => !controller.signal.aborted && setChapters(list))
      .catch(() => {
        /* No chapters: files that are not MKV, servers without ranges, the browser build. */
      });
    return () => controller.abort();
  }, [begun, playing.url]);

  /* ---------- Window, volume and waits ---------- */

  useEffect(() => {
    if (video.current) {
      video.current.volume = volume;
      video.current.muted = muted;
    }
    try {
      storage.setItem(volumeKey, String(volume));
    } catch {
      /* Volume persistence is optional. */
    }
  }, [volume, muted]);

  useEffect(() => {
    const update = () =>
      setBrowserFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", update);
    return () => {
      document.removeEventListener("fullscreenchange", update);
      if (native) void setFullscreen(null, false).catch(() => {});
    };
  }, []);

  // Reported once per message. The callback is read from a ref: the parent passes a new one on
  // every render, and recording the failure re-renders it (the storage status changes), so
  // depending on the callback reported again and again in a loop that froze the window.
  const onFailedRef = useRef(onFailed);
  onFailedRef.current = onFailed;
  useEffect(() => {
    if (error && !started.current) onFailedRef.current?.(error);
  }, [error]);

  const waiting = status === "loading" || status === "buffering";
  const slow = useSlowWait(waiting, waitingSince);
  const infoHash =
    playing.stream.infoHash && !playing.stream.url
      ? playing.stream.infoHash
      : undefined;
  const { swarm, starved } = useTorrentSwarm(
    infoHash,
    playing.serviceUrl,
    waiting,
    playing.torrentEngine,
  );
  // Vela's engine deletes a torrent once the player is done with it (after a grace period).
  useEffect(() => {
    if (!infoHash || playing.torrentEngine !== "vela") return;
    return () => releaseVelaTorrent(infoHash);
  }, [infoHash, playing.torrentEngine]);

  // On Stremio's engine, a file whose bitrate (its size over the duration the inspection found)
  // is above the download limit of the server's torrent profile stops to load again and again:
  // the faster profile is offered.
  const [profileHint, setProfileHint] = useState<{
    profile: TorrentProfile;
    current: TorrentProfile;
    rate: number;
  }>();
  const probedDuration = probe?.format.duration;
  useEffect(() => {
    if (
      !infoHash ||
      playing.torrentEngine !== "service" ||
      !playing.fileSize ||
      !probedDuration ||
      probedDuration <= 0
    )
      return;
    const rate = playing.fileSize / probedDuration;
    let active = true;
    void torrentProfile(playing.serviceUrl)
      .then((current) => {
        const profile = suggestedProfile(current, rate);
        if (active && current && profile)
          setProfileHint({ profile, current, rate });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [
    infoHash,
    playing.fileSize,
    playing.serviceUrl,
    playing.torrentEngine,
    probedDuration,
  ]);
  // On Vela's engine: how fast the torrent really downloads against what the video needs (its
  // size over its duration). A source slower than the video stops to load again and again, and
  // the wait says so instead of only "loading"; and what the engine has downloaded ahead of the
  // player (it keeps going while paused) shows in the seek bar.
  const pace = useTorrentPace(
    infoHash,
    status !== "ended" && !error,
    playing.torrentEngine,
  );
  const videoLength = probedDuration || duration;
  const needed =
    playing.fileSize && videoLength > 0
      ? playing.fileSize / videoLength
      : undefined;
  const behind = status === "buffering" && fallsBehind(pace.average, needed);
  const preloaded =
    needed && pace.ahead ? Math.max(buffered, time) + pace.ahead / needed : 0;
  const applyProfile = async (profile: TorrentProfile) => {
    setProfileHint(undefined);
    const name = torrentProfiles[profile].label;
    try {
      await setTorrentProfile(playing.serviceUrl, profile);
      // The server reads the limits when it creates a torrent: this one is created again, and the
      // video goes on from where it was. The conversion keeps reading the torrent it opened, so
      // there the profile applies to the next one.
      if (infoHash && !converting) {
        await removeTorrent(playing.serviceUrl, infoHash);
        await prepareTorrent(
          playing.serviceUrl,
          playing.stream,
          playing.episode,
        );
        media.reload();
        showFlash(t("player.profile.applied", { name }));
      } else setNotice(t("player.profile.nextTime", { name }));
    } catch (cause) {
      setNotice(errorMessage(cause));
    }
  };

  /* ---------- Next episode ---------- */

  const countdown = useNextCountdown({
    ended: status === "ended",
    available: Boolean(next && onNext),
    dismissed: nextDismissed,
    autoNext: settings.autoNext,
    seconds: settings.nextCountdown,
  });
  const close = useCallback(() => {
    progress.finishIfDone();
    onClose();
  }, [onClose, progress]);
  const playNext = useCallback(
    (episode: Episode) => {
      progress.finishIfDone();
      onNext?.(episode);
    },
    [onNext, progress],
  );
  useEffect(() => {
    if (countdown === 0 && next) playNext(next);
  }, [countdown, next, playNext]);

  /* ---------- Controls ---------- */

  const toggle = () => {
    const element = video.current;
    if (!element) return;
    const kind = element.paused || element.ended ? "play" : "pause";
    if (kind === "play")
      void element.play().catch(() => setNotice(t("player.pressPlay")));
    else element.pause();
    showPulse(kind);
  };
  const seekBy = (seconds: number) => {
    const element = video.current;
    if (!element || !Number.isFinite(element.duration)) return;
    element.currentTime = Math.max(
      0,
      Math.min(element.duration, element.currentTime + seconds),
    );
    showHud({ kind: "seek", seconds });
    wake();
  };
  const changeVolume = (value: number) => {
    const nextVolume = Math.max(0, Math.min(1, Math.round(value * 100) / 100));
    setVolume(nextVolume);
    setMuted(nextVolume === 0);
    showHud({ kind: "volume", value: nextVolume });
  };
  const toggleMute = () => {
    showHud({ kind: "volume", value: muted ? volume : 0 });
    setMuted((value) => !value);
  };
  const toggleFullscreen = () =>
    void setFullscreen(surface.current, !fullscreen).catch(() =>
      setNotice(t("player.fullscreenFailed")),
    );
  const external = async () => {
    setExternalBusy(true);
    try {
      const launch = await playExternally(playing.externalUrl, {
        meta: playing.meta,
        addonUrl: playing.addonUrl,
        videoId: playing.videoId,
        headers: playing.headers,
        title: [playing.meta.name, episodeLine].filter(Boolean).join(" · "),
        start: video.current?.currentTime,
        stream: playing.stream,
      });
      video.current?.pause();
      showFlash(
        launch.ipc
          ? t("player.openedIn", { player: externalPlayerName(launch) })
          : t("player.openedExternal"),
      );
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setExternalBusy(false);
    }
  };
  const changeRate = (value: number) => {
    setRate(value);
    if (video.current) video.current.playbackRate = value;
  };

  const percent = duration ? (time / duration) * 100 : 0;
  const quality = streamQuality(playing.stream);
  const VolumeIcon =
    muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const remaining = duration - time;
  const segments = useMemo(
    () => skipSegments(chapters, marks, duration),
    [chapters, duration, marks],
  );
  const segment = activeSegment(segments, time);
  const inCredits = segment?.kind === "credits";
  const showNext = Boolean(
    next &&
    onNext &&
    !nextDismissed &&
    !error &&
    (status === "ended" ||
      inCredits ||
      (duration > 120 && remaining <= 30 && remaining > 0)),
  );
  // With a next episode, its card is how credits are skipped; otherwise a button jumps past them.
  const skip =
    segment && !(inCredits && showNext) && !error ? segment : undefined;
  const skipSegment = () => {
    const element = video.current;
    if (!element || !skip) return;
    element.currentTime = Math.min(
      skip.end,
      Number.isFinite(element.duration) ? element.duration : skip.end,
    );
    showFlash(
      skip.kind === "intro"
        ? t("player.introSkipped")
        : t("player.creditsSkipped"),
    );
    wake();
  };

  usePlayerShortcuts((event) => {
    const element = video.current;
    const handled = handleShortcut(
      event,
      {
        seekShort: settings.seekShort,
        seekLong: settings.seekLong,
        paused: Boolean(element?.paused),
        hasDuration: Boolean(element && Number.isFinite(element.duration)),
        canCycleAudio: audioTracks.length > 1,
        canSkip: Boolean(skip),
        hasNext: Boolean(next && onNext),
      },
      {
        escape: () => {
          if (popover) setPopover(null);
          else if (fullscreen) toggleFullscreen();
          else close();
        },
        togglePlay: toggle,
        seekBy,
        volumeBy: (delta) => changeVolume((muted ? 0 : volume) + delta),
        toggleMute,
        toStart: () => {
          if (!element) return;
          element.currentTime = 0;
          showFlash(t("player.toStart"));
        },
        toEnd: () => {
          if (element) element.currentTime = Math.max(0, element.duration - 1);
        },
        // Frame by frame while paused (about 24 frames per second).
        frameStep: (direction) => {
          if (element)
            element.currentTime = Math.max(
              0,
              element.currentTime + direction / 24,
            );
        },
        speedStep: (direction) => {
          const nextRate = stepSpeed(rate, direction);
          changeRate(nextRate);
          showFlash(t("player.speedFlash", { rate: formatNumber(nextRate) }));
        },
        toggleFullscreen,
        cycleSubtitles,
        delayBy: (seconds) => changeDelay(delay + seconds),
        cycleAudio: () => {
          const index = audioTracks.findIndex(
            (track) => track.key === audioKey,
          );
          const nextTrack = audioTracks[(index + 1) % audioTracks.length];
          chooseAudio(nextTrack);
          showFlash(t("player.audioFlash", { track: nextTrack.label }));
        },
        nextEpisode: () => {
          if (next) playNext(next);
        },
        skipSegment,
        seekToTenth: (tenth) => {
          if (element) element.currentTime = (tenth / 10) * element.duration;
        },
      },
    );
    if (handled) wake();
  });

  const subtitleStyle = {
    "--subtitle-scale": settings.subtitleSize / 100,
    "--subtitle-opacity": settings.subtitleOpacity,
    "--subtitle-background": settings.subtitleBackground,
    "--subtitle-color": settings.subtitleColor,
  } as CSSProperties;
  const busy = status === "loading" || status === "buffering";
  const canConvert = Boolean(playing.transcodeUrl && !converting);
  // Paused for a while and untouched: the pause screen takes over (not over a panel, a card or
  // an error, which are waiting for the user).
  const away =
    still && status === "paused" && begun && !popover && !error && !showNext && !notice;
  const endsAt = new Intl.DateTimeFormat(locale(), {
    hour: "numeric",
    minute: "2-digit",
  }).format(Date.now() + (Math.max(0, remaining) / rate) * 1000);
  const hoverSegment = hover ? activeSegment(segments, hover.time) : undefined;
  const nextThumbnail = next ? safeImage(next.thumbnail) : undefined;
  const hudVolumeIcon =
    hud?.kind === "volume"
      ? hud.value === 0
        ? VolumeX
        : hud.value < 0.5
          ? Volume1
          : Volume2
      : undefined;
  const HudVolumeIcon = hudVolumeIcon ?? VolumeIcon;
  return (
    <Dialog
      title={t("player.playingTitle", { name: playing.meta.name })}
      onClose={close}
      className="player-dialog"
      hideClose
    >
      <div
        ref={surface}
        className={`player ${(idle && status === "playing" && !popover) || away ? "idle" : ""}${away ? " away" : ""}`}
        data-status={status}
        onMouseMove={wake}
        onMouseLeave={() => {
          // The pointer left the window: nothing to wait for before hiding the controls.
          if (status === "playing" && !popover) setIdle(true);
        }}
        onKeyDownCapture={() => wake()}
        onWheel={(event) => {
          // The wheel over the picture sets the volume; inside a panel it scrolls the panel.
          if ((event.target as HTMLElement).closest(".player-popover, .player-error, .player-next"))
            return;
          if (!event.deltaY) return;
          changeVolume((muted ? 0 : volume) + (event.deltaY < 0 ? 0.05 : -0.05));
          wake();
        }}
      >
        <video
          ref={mount}
          autoPlay
          playsInline
          preload="auto"
          aria-label={t("player.videoLabel", { name: playing.meta.name })}
          onLoadedMetadata={(event) => {
            const element = event.currentTarget;
            element.volume = volume;
            element.playbackRate = rate;
            setDuration(
              Number.isFinite(element.duration) ? element.duration : 0,
            );
            const resumeTo = resumeAt.current;
            if (
              resumeTo > 0 &&
              (!Number.isFinite(element.duration) ||
                resumeTo < element.duration - 10)
            ) {
              element.currentTime = resumeTo;
              if (resumeTo === playing.resume && !converting) {
                setResumed(true);
                setTimeout(() => setResumed(false), 6000);
              }
            }
          }}
          onDurationChange={(event) =>
            setDuration(
              Number.isFinite(event.currentTarget.duration)
                ? event.currentTarget.duration
                : 0,
            )
          }
          onProgress={(event) => {
            const element = event.currentTarget;
            const ranges = element.buffered;
            for (let index = 0; index < ranges.length; index++)
              if (
                ranges.start(index) <= element.currentTime &&
                ranges.end(index) >= element.currentTime
              )
                setBuffered(ranges.end(index));
          }}
          onTimeUpdate={(event) => {
            const element = event.currentTarget;
            setTime(element.currentTime);
            resumeAt.current = element.currentTime;
            progress.onTimeUpdate(element);
          }}
          onPlay={() => wake()}
          onPlaying={() => {
            if (!started.current) {
              started.current = true;
              setBegun(true);
              onStarted?.();
            }
            setStatus("playing");
            setNotice((value) =>
              value === t("player.pressPlay") ? "" : value,
            );
          }}
          onPause={(event) => {
            const element = event.currentTarget;
            if (element.ended) return;
            setStatus((value) =>
              value === "loading" && element.readyState < 3 ? value : "paused",
            );
            // Controls back, and the pause screen counts from now.
            wake();
            progress.save(element);
          }}
          onCanPlay={(event) => {
            // Ready is reported only when playback actually starts; a blocked autoplay stays paused.
            if (event.currentTarget.paused)
              setStatus((value) =>
                value === "loading" || value === "buffering" ? "paused" : value,
              );
          }}
          onWaiting={() => {
            setStatus((value) => (value === "loading" ? value : "buffering"));
            setWaitingSince(Date.now());
          }}
          onSeeking={(event) => progress.onSeeking(event.currentTarget)}
          onEnded={() => {
            setStatus("ended");
            setIdle(false);
            progress.finish();
          }}
          onError={(event) => {
            const mediaError = event.currentTarget.error;
            log.warn(
              `player: media error code ${mediaError?.code ?? "?"}`,
              mediaError?.message || undefined,
            );
            setError(mediaErrorMessage(mediaError));
            // "Not supported" and network errors are also what a dead link gives: ask the source,
            // so the panel does not offer other players for a file that is not there.
            const code = mediaError?.code;
            if ((code === 2 || code === 4) && !playing.headers && !converting)
              void sourceProblem(playing.url).then((message) => {
                if (!message) return;
                setSourceDown(true);
                setError(message);
              });
          }}
          onClick={() => (popover ? setPopover(null) : toggle())}
          onDoubleClick={toggleFullscreen}
        />
        {shown.length > 0 && (
          <div
            className="player-subtitles"
            style={subtitleStyle}
            aria-live="off"
          >
            {(["top", "bottom"] as const).map((place) => {
              const lines = shown.filter(
                (cue) => Boolean(cue.top) === (place === "top"),
              );
              return lines.length ? (
                <div className={`player-subtitle ${place}`} key={place}>
                  {lines
                    .flatMap((cue) => cue.text.split("\n"))
                    .map((line, index) => (
                      <span key={index}>{line}</span>
                    ))}
                </div>
              ) : null;
            })}
          </div>
        )}
        <div className="player-top" data-tauri-drag-region>
          <button
            className="player-icon"
            aria-label={t("common.back")}
            title={t("player.backTitle")}
            onClick={close}
          >
            <ArrowLeft size={20} />
          </button>
          <span className="player-spacer" data-tauri-drag-region />
          {!fullscreen && <WindowControls onError={setNotice} />}
        </div>
        {away && <PauseScreen playing={playing} />}
        {busy && !error && (
          <div
            className={`player-loading${status === "loading" ? " cover" : ""}`}
            role="status"
          >
            {status === "loading" ? (
              <CoverArt meta={playing.meta} />
            ) : (
              <LoaderCircle className="spin" size={34} strokeWidth={1.5} />
            )}
            <span>
              {status === "buffering"
                ? t("player.loadingMore")
                : converting
                  ? convertedBecause
                    ? t("lib.playback.converting", {
                        problems: convertedBecause.join(", "),
                      })
                    : t("player.converting")
                  : playing.note || t("player.loading")}
            </span>
            {swarm && (
              <span className="player-swarm" title={t("player.swarmHint")}>
                {describeTorrent(swarm.stats)}
              </span>
            )}
            {(slow || starved || behind) && (
              <div className="player-slow">
                <p>
                  {starved
                    ? t("player.torrentStarved", {
                        unchoked: swarm!.stats.unchoked,
                        peers: swarm!.stats.peers,
                      })
                    : behind
                      ? t("player.sourceBehind", {
                          speed: formatNumber(pace.average! / 1048576, {
                            maximumFractionDigits: 1,
                          }),
                          needed: formatNumber(needed! / 1048576, {
                            maximumFractionDigits: 1,
                          }),
                        })
                      : t("player.slowSource")}
                </p>
                <div>
                  {infoHash && (
                    <button className="button small subtle" onClick={onClose}>
                      {t("player.chooseOtherSource")}
                    </button>
                  )}
                  {playing.transcodeUrl && !converting && !infoHash && (
                    <button
                      className="button small subtle"
                      onClick={() => switchToConversion({})}
                    >
                      {t("player.tryService")}
                    </button>
                  )}
                  <button
                    className="button small subtle"
                    disabled={externalBusy}
                    onClick={() => void external()}
                  >
                    {t("player.openExternal")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {flash && (
          <div className="player-flash" aria-live="polite">
            {flash}
          </div>
        )}
        {hud?.kind === "volume" && (
          <div className="player-hud" aria-live="polite">
            <span className="sr-only">
              {hud.value === 0
                ? t("player.muted")
                : t("player.volumeFlash", { percent: Math.round(hud.value * 100) })}
            </span>
            <HudVolumeIcon size={18} aria-hidden="true" />
            <span className="player-hud-bar" aria-hidden="true">
              <span style={{ width: `${hud.value * 100}%` }} />
            </span>
            <span className="player-hud-value" aria-hidden="true">
              {Math.round(hud.value * 100)}
            </span>
          </div>
        )}
        {hud?.kind === "seek" && (
          <div
            className={`player-seek-hud ${hud.seconds < 0 ? "back" : "forward"}`}
            aria-hidden="true"
          >
            {hud.seconds < 0 ? <ChevronsLeft size={26} /> : <ChevronsRight size={26} />}
            <span key={hud.seconds}>
              {hud.seconds > 0 ? "+" : "−"}
              {Math.abs(hud.seconds)} s
            </span>
          </div>
        )}
        {pulse && (
          <div className="player-pulse" key={pulse.id} aria-hidden="true">
            {pulse.kind === "play" ? (
              <Play size={34} fill="currentColor" />
            ) : (
              <Pause size={34} fill="currentColor" />
            )}
          </div>
        )}
        {notice && !error && (
          <div className="player-notice" role="status">
            <span>{notice}</span>
            <button
              className="button small subtle"
              onClick={() => setNotice("")}
            >
              {t("common.close")}
            </button>
          </div>
        )}
        {mpvHint && !notice && !error && (
          <div className="player-notice" role="status">
            <span>{t("player.mpvHint", { problems: mpvHint })}</span>
            {embeddedLibrary === null && onEmbedded && (
              <LibmpvInstall play onDone={() => onEmbedded(mpvStart())} />
            )}
            <button
              className="button small subtle"
              onClick={() => setMpvHint("")}
            >
              {t("common.close")}
            </button>
          </div>
        )}
        {profileHint && !notice && !error && !mpvHint && (
          <div className="player-notice" role="status">
            <span>
              {t("player.profile.suggest", {
                needed: formatNumber(profileHint.rate / 1048576, {
                  maximumFractionDigits: 1,
                }),
                profile: torrentProfiles[profileHint.current].label,
                limit: formatNumber(
                  torrentProfiles[profileHint.current].values
                    .btDownloadSpeedHardLimit / 1048576,
                  {
                    maximumFractionDigits: 1,
                  },
                ),
              })}
            </span>
            <button
              className="button small"
              onClick={() => void applyProfile(profileHint.profile)}
            >
              {t("player.profile.use", {
                name: torrentProfiles[profileHint.profile].label,
              })}
            </button>
            <button
              className="button small subtle"
              onClick={() => setProfileHint(undefined)}
            >
              {t("common.close")}
            </button>
          </div>
        )}
        {resumed && !error && (
          <div className="player-resume">
            {t("player.resumedAt", { time: clock(playing.resume) })}
            <button
              className="button small subtle"
              onClick={() => {
                if (video.current) video.current.currentTime = 0;
                setResumed(false);
              }}
            >
              {t("player.startOver")}
            </button>
          </div>
        )}
        {skip && (
          <button
            className="player-skip"
            onClick={skipSegment}
            aria-keyshortcuts="S"
            style={
              {
                // How far into the intro or credits the video is: the button fills up as it goes.
                "--progress": `${Math.min(100, Math.max(0, ((time - skip.start) / Math.max(1, skip.end - skip.start)) * 100))}%`,
              } as CSSProperties
            }
          >
            <SkipForward size={15} />{" "}
            {skip.kind === "intro"
              ? t("player.skipIntro")
              : t("player.skipCredits")}
          </button>
        )}
        {showNext && next && (
          <section className="player-next" aria-label={t("player.nextEpisode")}>
            <button
              className="player-next-thumb"
              tabIndex={-1}
              aria-hidden="true"
              onClick={() => playNext(next)}
            >
              {nextThumbnail && <img src={nextThumbnail} alt="" />}
              <Play size={22} fill="currentColor" />
            </button>
            <div className="player-next-body">
            <span className="player-next-label">
              {countdown !== null
                ? t("player.nextEpisodeIn", { seconds: countdown })
                : t("player.nextEpisode")}
            </span>
            <strong>
              {episodeCode(next)}
              {next.title ? ` · ${next.title}` : ""}
            </strong>
            <div>
              <button
                className={`button primary small${countdown !== null ? " counting" : ""}`}
                data-autofocus
                onClick={() => playNext(next)}
                style={
                  countdown !== null
                    ? ({
                        "--progress": `${100 - (countdown / Math.max(1, settings.nextCountdown)) * 100}%`,
                      } as CSSProperties)
                    : undefined
                }
              >
                <SkipForward size={14} /> {t("player.watchNow")}
              </button>
              <button
                className="button small subtle"
                onClick={() => setNextDismissed(true)}
              >
                {countdown !== null ? t("common.cancel") : t("player.hide")}
              </button>
            </div>
            </div>
          </section>
        )}
        {error && (
          <div className="player-error" role="alert">
            <h2>{t("player.cannotPlay")}</h2>
            <p>{error}</p>
            {sourceDown ? (
              <div>
                <button className="button primary" onClick={onClose}>
                  {t("player.chooseOtherSource")}
                </button>
              </div>
            ) : (
              <div>
                {canConvert && (
                  <button
                    className="button primary"
                    onClick={() => switchToConversion({})}
                  >
                    <RefreshCw size={15} />
                    {t("player.convertWithService")}
                  </button>
                )}
                {embeddedLibrary && onEmbedded && (
                  <button
                    className={`button ${canConvert ? "secondary" : "primary"}`}
                    onClick={() => onEmbedded(mpvStart())}
                  >
                    <MonitorPlay size={15} />
                    {t("mpv.embedded.playWith")}
                  </button>
                )}
                {embeddedLibrary === null && onEmbedded && (
                  <LibmpvInstall
                    play
                    primary={!canConvert}
                    onDone={() => onEmbedded(mpvStart())}
                  />
                )}
                <button
                  className={`button ${canConvert || onEmbedded ? "secondary" : "primary"}`}
                  disabled={externalBusy}
                  onClick={() => void external()}
                >
                  <MonitorPlay size={15} />
                  {t("player.openExternal")}
                </button>
                <button className="button secondary" onClick={onClose}>
                  {t("player.chooseOtherSource")}
                </button>
              </div>
            )}
          </div>
        )}
        {popover?.kind === "tracks" && (
          <TrackPanel
            right={popover.right}
            embeddedAction={!playing.transcodeUrl && probe?.streams.some((track) => track.track === "subtitle") && onEmbedded ? (
              <div>
                <p>{t("player.subs.embeddedMpv")}</p>
                {embeddedLibrary ? (
                  <button className="button small" onClick={() => onEmbedded(mpvStart(), true)}>{t("player.subs.openMpv")}</button>
                ) : embeddedLibrary === null ? (
                  <LibmpvInstall play onDone={() => onEmbedded(mpvStart(), true)} />
                ) : null}
              </div>
            ) : undefined}
            audio={audioTracks}
            audioKey={audioKey}
            subtitles={subtitleTracks}
            subtitleKey={subtitleKey}
            preferred={[settings.subtitleLanguage, settings.subtitleSecondary]}
            delay={delay}
            cues={cues}
            time={time}
            onAudio={(track) => chooseAudio(track)}
            onSubtitle={(track) => void chooseSubtitle(track)}
            onDelay={changeDelay}
            look={settings}
            onLook={(value) => preferencesStore.setPlayer(value)}
          />
        )}
        {popover?.kind === "speed" && (
          <SpeedPanel
            right={popover.right}
            rate={rate}
            onChange={changeRate}
            marks={
              seriesId
                ? {
                    value: marks,
                    time,
                    duration,
                    fromChapters: segments
                      .filter((item) => item.source === "chapters")
                      .map((item) => item.kind),
                    onChange: (value) => skipMarks.set(seriesId, value),
                  }
                : undefined
            }
          />
        )}
        <div className="player-controls">
          <div className="player-heading" data-tauri-drag-region>
            <div className="player-title">
              <strong>{playing.meta.name}</strong>
              {episodeLine && <span>{episodeLine}</span>}
            </div>
            <div className="player-chips">
              {quality && <span className="player-chip strong">{quality}</span>}
              {playing.stream.addonName && (
                <span className="player-chip">{playing.stream.addonName}</span>
              )}
              {converting && (
                <span className="player-chip">{t("player.convertedByService")}</span>
              )}
            </div>
          </div>
          <div className="player-timeline">
          <span className="player-time">{clock(time)}</span>
          <div
            className="seek"
            onMouseMove={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              const ratio = Math.min(
                1,
                Math.max(0, (event.clientX - rect.left) / rect.width),
              );
              setHover({
                x: Math.min(rect.width - 28, Math.max(28, ratio * rect.width)),
                time: ratio * duration,
              });
            }}
            onMouseLeave={() => setHover(null)}
          >
            <div className="seek-track">
              <span
                className="seek-buffer"
                style={{
                  width: `${duration ? Math.min(100, (Math.max(buffered, preloaded) / duration) * 100) : 0}%`,
                }}
              />
              {duration > 0 &&
                segments.map((item) => (
                  <span
                    key={`${item.kind}-${item.start}`}
                    className="seek-segment"
                    aria-hidden="true"
                    style={{
                      left: `${(item.start / duration) * 100}%`,
                      width: `${((item.end - item.start) / duration) * 100}%`,
                    }}
                  />
                ))}
              {hover && duration > 0 && (
                <span
                  className="seek-hover"
                  aria-hidden="true"
                  style={{ width: `${(hover.time / duration) * 100}%` }}
                />
              )}
              <span className="seek-fill" style={{ width: `${percent}%` }} />
            </div>
            <input
              aria-label={t("player.seekPosition")}
              aria-valuetext={t("player.timeOf", {
                time: clock(time),
                duration: clock(duration),
              })}
              type="range"
              min="0"
              max={duration || 1}
              step="0.1"
              value={Math.min(time, duration || 1)}
              disabled={!duration}
              style={{ "--thumb": `${percent}%` } as CSSProperties}
              onChange={(event) => {
                if (video.current)
                  video.current.currentTime = Number(event.target.value);
              }}
            />
            {hover && duration > 0 && (
              <span className="seek-tooltip" style={{ left: hover.x }}>
                {hoverSegment && (
                  <small>
                    {hoverSegment.kind === "intro"
                      ? t("player.segment.intro")
                      : t("player.segment.credits")}
                  </small>
                )}
                {clock(hover.time)}
              </span>
            )}
          </div>
          <button
            className="player-time remaining"
            title={t("player.timeModeTitle")}
            onClick={toggleTimeMode}
          >
            {timeMode === "end"
              ? t("player.endsAt", { time: endsAt })
              : `−${clock(Math.max(0, remaining))}`}
          </button>
          </div>
          <div className="player-row">
            <div className="player-cluster start">
              <div className="volume">
                <button
                  className="player-icon"
                  aria-label={muted ? t("player.unmute") : t("player.mute")}
                  title={muted ? t("player.unmuteKey") : t("player.muteKey")}
                  onClick={toggleMute}
                >
                  <VolumeIcon size={19} />
                </button>
                <input
                  type="range"
                  aria-label={t("player.volume")}
                  min="0"
                  max="1"
                  step="0.05"
                  value={muted ? 0 : volume}
                  style={
                    {
                      "--thumb": `${(muted ? 0 : volume) * 100}%`,
                    } as CSSProperties
                  }
                  onChange={(event) => changeVolume(Number(event.target.value))}
                />
              </div>
            </div>
            <div className="player-cluster transport">
              <button
                className="player-icon"
                aria-label={t("player.rewindLabel", {
                  seconds: settings.seekLong,
                })}
                title={t("player.rewindTitle", { seconds: settings.seekLong })}
                onClick={() => seekBy(-settings.seekLong)}
              >
                <RotateCcw size={19} />
                <small className="player-icon-badge">{settings.seekLong}</small>
              </button>
              <button
                className="player-icon play"
                aria-label={
                  status === "playing" || status === "buffering"
                    ? t("player.pause")
                    : t("player.play")
                }
                title={
                  status === "playing"
                    ? t("player.pauseKey")
                    : t("player.playKey")
                }
                onClick={toggle}
              >
                {status === "playing" || status === "buffering" ? (
                  <Pause size={22} fill="currentColor" />
                ) : (
                  <Play size={22} fill="currentColor" />
                )}
              </button>
              <button
                className="player-icon"
                aria-label={t("player.forwardLabel", {
                  seconds: settings.seekLong,
                })}
                title={t("player.forwardTitle", { seconds: settings.seekLong })}
                onClick={() => seekBy(settings.seekLong)}
              >
                <RotateCw size={19} />
                <small className="player-icon-badge">{settings.seekLong}</small>
              </button>
              {next && onNext && (
                <button
                  className="player-icon"
                  aria-label={t("player.nextEpisodeLabel", {
                    code: episodeCode(next),
                  })}
                  title={t("player.nextEpisodeTitle", {
                    code: episodeCode(next),
                  })}
                  onClick={() => playNext(next)}
                >
                  <SkipForward size={19} />
                </button>
              )}
            </div>
            <div className="player-cluster end">
            <button
              className={`player-icon ${subtitleKey || audioTracks.length > 1 ? "active" : ""} ${popover?.kind === "tracks" ? "pressed" : ""}`}
              aria-label={t("player.audioAndSubtitles")}
              aria-expanded={popover?.kind === "tracks"}
              aria-haspopup="dialog"
              title={
                activeSubtitle
                  ? t("player.subtitlesTitle", { track: activeSubtitle.label })
                  : subtitleTracks.length || audioTracks.length > 1
                    ? t("player.audioAndSubtitlesKey")
                    : t("player.noExtraTracks")
              }
              onClick={(event) => openPopover("tracks", event.currentTarget)}
            >
              {subtitleBusy ? (
                <LoaderCircle className="spin" size={18} />
              ) : (
                <Captions size={19} />
              )}
            </button>
            <button
              className={`player-icon ${rate !== 1 ? "active" : ""} ${popover?.kind === "speed" ? "pressed" : ""}`}
              aria-label={t("player.playbackSpeed")}
              aria-haspopup="dialog"
              aria-expanded={popover?.kind === "speed"}
              title={t("player.speed")}
              onClick={(event) => openPopover("speed", event.currentTarget)}
            >
              {rate !== 1 ? (
                <span className="rate">{rate}×</span>
              ) : (
                <Gauge size={19} />
              )}
            </button>
            {native && (
              <button
                className="player-icon"
                aria-label={t("player.openExternal")}
                title={t("player.openExternal")}
                disabled={externalBusy}
                onClick={() => void external()}
              >
                <MonitorPlay size={19} />
              </button>
            )}
            <button
              className="player-icon"
              aria-label={
                fullscreen ? t("player.exitFullscreen") : t("player.fullscreen")
              }
              title={
                fullscreen
                  ? t("player.exitFullscreenKey")
                  : t("player.fullscreenKey")
              }
              onClick={toggleFullscreen}
            >
              {fullscreen ? <Minimize size={19} /> : <Maximize size={19} />}
            </button>
            </div>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
