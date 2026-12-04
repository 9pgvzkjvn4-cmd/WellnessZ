"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, formatMinutes } from "./ui";
import { postJson, track } from "./client";

interface Chapter { index: number; title: string; sanskrit: string | null; startSec: number; endSec: number; poseKey: string | null }
interface Pose { key: string; name: string; sanskrit: string; cautions: string; tags: string[]; image: string }

const SPEEDS = [0.75, 1, 1.25, 1.5];
const SAVE_EVERY_SEC = 10;

export function Player(props: {
  workspace: string;
  userId: string;
  packageId: string;
  episode: { slug: string; title: string; durationSec: number; video: string; poster?: string; captions?: string; chaptersVtt?: string };
  chapters: Chapter[];
  poses: Pose[];
  startAt: number;
  disclaimer: string;
  next: { href: string; title: string } | null;
}) {
  const { workspace, episode, chapters, poses } = props;
  const video = useRef<HTMLVideoElement>(null);
  const lastSaved = useRef(0);
  const played = useRef(false);
  const [current, setCurrent] = useState(0);
  const [time, setTime] = useState(props.startAt);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [ack, setAck] = useState(true);
  const [completed, setCompleted] = useState(false);
  const discKey = `yn-disclaimer-${props.userId}-${props.packageId}`;

  useEffect(() => {
    setAck(localStorage.getItem(discKey) === "1");
  }, [discKey]);

  const chapterAt = useCallback(
    (t: number) => {
      let i = 0;
      for (let k = 0; k < chapters.length; k++) if (t >= chapters[k].startSec - 0.05) i = k;
      return i;
    },
    [chapters],
  );

  const save = useCallback(
    (force = false) => {
      const v = video.current;
      if (!v) return;
      const pos = v.currentTime;
      if (!force && Math.abs(pos - lastSaved.current) < SAVE_EVERY_SEC) return;
      lastSaved.current = pos;
      postJson<{ completed: boolean }>("/api/progress", {
        workspace, episode: episode.slug, positionSec: Math.round(pos * 10) / 10, durationSec: v.duration || episode.durationSec,
      }).then((r) => {
        if (r.ok && r.data.completed) setCompleted(true);
      });
    },
    [workspace, episode.slug, episode.durationSec],
  );

  const seek = useCallback(
    (i: number) => {
      const v = video.current;
      if (!v || i < 0 || i >= chapters.length) return;
      v.currentTime = chapters[i].startSec;
      setCurrent(i);
      setTime(chapters[i].startSec);
      track(workspace, "chapter", `${episode.slug}#${i}`);
    },
    [chapters, workspace, episode.slug],
  );

  // Captions on by default; toggle switches the text track mode.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const apply = () => {
      for (const t of Array.from(v.textTracks)) {
        if (t.kind === "captions" || t.kind === "subtitles") t.mode = captionsOn ? "showing" : "hidden";
        if (t.kind === "chapters") t.mode = "hidden";
      }
    };
    apply();
    v.textTracks.addEventListener?.("addtrack", apply);
    return () => v.textTracks.removeEventListener?.("addtrack", apply);
  }, [captionsOn]);

  useEffect(() => {
    if (video.current) video.current.playbackRate = speed;
  }, [speed]);

  // Keyboard shortcuts: space, arrows, N and P.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, dialog, [contenteditable]")) return;
      const v = video.current;
      if (!v || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === " " && el.tagName !== "BUTTON" && el.tagName !== "VIDEO") {
        e.preventDefault();
        if (v.paused) v.play(); else v.pause();
      } else if (k === "arrowright") {
        e.preventDefault(); v.currentTime = Math.min(v.duration || Infinity, v.currentTime + 10);
      } else if (k === "arrowleft") {
        e.preventDefault(); v.currentTime = Math.max(0, v.currentTime - 10);
      } else if (k === "n") {
        seek(chapterAt(v.currentTime) + 1);
      } else if (k === "p") {
        const i = chapterAt(v.currentTime);
        seek(v.currentTime - chapters[i].startSec > 3 ? i : i - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [seek, chapterAt, chapters]);

  useEffect(() => {
    const onHide = () => save(true);
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, [save]);

  const ch = chapters[current];
  const pose = poses.find((p) => p.key === ch?.poseKey);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="min-w-0">
        <div className="relative overflow-hidden rounded-2xl bg-black">
          <video
            ref={video}
            data-testid="player"
            className="aspect-video w-full"
            controls
            playsInline
            preload="metadata"
            poster={episode.poster}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (props.startAt > 0 && props.startAt < (v.duration || Infinity) - 2) v.currentTime = props.startAt;
              lastSaved.current = v.currentTime;
              setCurrent(chapterAt(v.currentTime));
            }}
            onTimeUpdate={(e) => {
              const t = e.currentTarget.currentTime;
              setTime(t);
              const i = chapterAt(t);
              if (i !== current) setCurrent(i);
              if (!e.currentTarget.paused) save();
            }}
            onPlay={() => {
              if (!played.current) {
                played.current = true;
                track(workspace, "play", episode.slug);
              }
            }}
            onPause={() => save(true)}
            onSeeked={(e) => { if (e.currentTarget.paused) save(true); }}
            onEnded={() => save(true)}
          >
            <source src={episode.video} type="video/mp4" />
            {episode.captions ? <track kind="captions" src={episode.captions} srcLang="en" label="English" default /> : null}
            {episode.chaptersVtt ? <track kind="chapters" src={episode.chaptersVtt} srcLang="en" label="Chapters" /> : null}
          </video>
          {!ack ? (
            <div className="absolute inset-0 flex items-center justify-center overflow-auto bg-[rgba(27,18,13,0.92)] p-4" data-testid="disclaimer-card">
              <div className="max-w-lg rounded-2xl bg-surface p-5 text-ink">
                <h2 className="text-2xl">Before you play</h2>
                <p className="mt-2 text-sm sm:text-base">{props.disclaimer}</p>
                <Button
                  className="mt-4"
                  onClick={() => {
                    localStorage.setItem(discKey, "1");
                    setAck(true);
                    video.current?.play().catch(() => {});
                  }}
                >
                  I understand, play episode
                </Button>
              </div>
            </div>
          ) : null}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => seek(current - 1)} disabled={current === 0} aria-label="Previous pose">← Previous pose</Button>
          <Button variant="secondary" onClick={() => seek(current + 1)} disabled={current >= chapters.length - 1} aria-label="Next pose">Next pose →</Button>
          <Button variant="ghost" onClick={() => setCaptionsOn(!captionsOn)} aria-pressed={captionsOn} data-testid="captions-toggle">
            Captions {captionsOn ? "on" : "off"}
          </Button>
          <label className="flex items-center gap-2">
            <span className="text-sm text-muted">Speed</span>
            <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="min-h-11 rounded-full border border-line bg-surface px-3">
              {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
            </select>
          </label>
          <span className="ml-auto text-sm text-muted" aria-live="off">{formatMinutes(time)} / {formatMinutes(episode.durationSec)}</span>
        </div>
        <p className="mt-2 text-sm text-muted">Keys: Space play or pause · ← → 10 seconds · N next pose · P previous pose</p>
        {completed ? (
          <Card className="mt-4" data-testid="completed-card">
            <p className="font-serif text-xl text-maroon">Episode completed. Well done.</p>
            {props.next ? <Link className="underline" href={props.next.href}>Up next: {props.next.title}</Link> : null}
          </Card>
        ) : null}

        {pose ? (
          <Card className="mt-5 flex flex-col gap-4 sm:flex-row" data-testid="pose-card">
            <img src={pose.image} alt={`Illustration of ${pose.name}`} className="w-full rounded-xl sm:w-64" />
            <div>
              <p className="text-sm text-muted">Now practising</p>
              <h2 className="text-2xl">{pose.name}</h2>
              <p className="font-serif text-xl italic text-muted">{pose.sanskrit}</p>
              <p className="mt-2"><strong>Caution:</strong> {pose.cautions}</p>
            </div>
          </Card>
        ) : null}
      </div>

      <aside aria-labelledby="chapters-h" className="min-w-0">
        <h2 id="chapters-h" className="mb-3 text-2xl">Chapters</h2>
        <ol className="space-y-2" data-testid="chapter-list">
          {chapters.map((c, i) => (
            <li key={c.index}>
              <button
                onClick={() => seek(i)}
                aria-current={i === current ? "step" : undefined}
                className={`flex min-h-11 w-full items-start gap-3 rounded-xl border px-3 py-2 text-left ${i === current ? "border-brand bg-surface shadow" : "border-line hover:bg-surface"}`}
              >
                <span className="w-12 shrink-0 text-sm tabular-nums text-muted">{formatMinutes(c.startSec)}</span>
                <span>
                  <span className="block font-medium">{c.title}</span>
                  {c.sanskrit ? <span className="block font-serif italic text-muted">{c.sanskrit}</span> : null}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}
