"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DecisionRecord, Transcript } from "@/lib/engine/types";
import { deriveState, stepDelay, totalSteps } from "@/lib/replay";
import {
  countLabel,
  healthLabel,
  decisionShortcut,
  inspect,
  inspectorDwell,
  provenanceSummary,
  thinkingSeat,
} from "@/lib/inspector";
import { ROLE_META, cn, modelLabel, plural } from "@/lib/ui";
import { playCue, SoundCue } from "@/lib/sound";
import { GameEvent } from "@/lib/engine/types";
import dynamic from "next/dynamic";
import GameTable from "./GameTable";
import EventFeed from "./EventFeed";
import MindInspector, { useRevealOnOpen } from "./MindInspector";

// The 3D stage is heavy and WebGL-only, so load it lazily on the client.
const Scene3D = dynamic(() => import("./Scene3D"), {
  ssr: false,
  loading: () => (
    <div className="grid place-items-center h-full min-h-[440px] text-[var(--muted)] text-sm">
      Summoning the village…
    </div>
  ),
});

const SPEEDS = [1, 2, 4] as const;

// Stage and side column height on large screens: up to 600px, but never so tall that
// the controls bar drops below the fold. 312px is the rest of the page around the
// stage (header, main padding, title block, both gaps, controls bar), so the player
// fits a 1440x900 viewport exactly. The Classic table still fits at that height.
const STAGE_HEIGHT = "lg:min-h-[clamp(440px,calc(100dvh-312px),600px)]";
// With Minds open the inspector card (76% of the column) needs about 445px, or the
// provenance chips scroll out of it, so the floor rises and short viewports scroll.
const STAGE_HEIGHT_MINDS = "lg:min-h-[clamp(588px,calc(100dvh-312px),600px)]";

// Stable identity, so a legacy transcript does not defeat the inspector memo.
const NO_DECISIONS: DecisionRecord[] = [];

function cueFor(ev: GameEvent): SoundCue | null {
  switch (ev.kind) {
    case "phase":
      return ev.phase === "night" ? "night" : "day";
    case "seer_check":
      return "seer";
    case "saved":
      return "save";
    case "accusation":
      return "accuse";
    case "vote":
      return "vote";
    case "hunter_shot":
      return "kill";
    case "death":
      return ev.cause === "vote" ? "gavel" : "kill";
    case "game_over":
      return ev.winner === "good" ? "win_village" : ev.winner === "evil" ? "win_wolves" : "win_jester";
    default:
      return null;
  }
}

export default function ReplayPlayer({ transcript }: { transcript: Transcript }) {
  const total = totalSteps(transcript);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [godView, setGodView] = useState(false);
  const [copied, setCopied] = useState(false);
  const [view, setView] = useState<"classic" | "cinema">("classic");
  const [can3d, setCan3d] = useState(false);

  const decisions = transcript.decisions ?? NO_DECISIONS;
  const canInspect = decisions.length > 0;
  const [minds, setMinds] = useState(false);
  const [focusSeq, setFocusSeq] = useState<number | null>(null);
  const inspectorRef = useRevealOnOpen(minds);
  const mindsBtnRef = useRef<HTMLButtonElement>(null);
  // Private reasoning gives the roles away, so Minds implies god view.
  const spoil = godView || minds;
  const model = useMemo(() => inspect(decisions, step, focusSeq), [decisions, step, focusSeq]);
  const thinkingId = thinkingSeat(model, minds);
  const current = model.current;

  const state = useMemo(
    () => deriveState(transcript, step, { revealPrivate: spoil || step >= total }),
    [transcript, step, spoil, total]
  );

  useEffect(() => {
    if (!playing) return;
    if (step >= total) {
      setPlaying(false);
      return;
    }
    const base = stepDelay(transcript, step, speed);
    const delay = minds ? inspectorDwell(base, current, speed) : base;
    const t = setTimeout(() => setStep((s) => Math.min(s + 1, total)), delay);
    return () => clearTimeout(t);
  }, [playing, step, speed, total, transcript, minds, current]);

  // Drive the cinematic scene palette (moonlit night / lantern day) from the
  // current phase, and fire a synthesized sound cue for the current event.
  useEffect(() => {
    const p = state.phase;
    document.documentElement.dataset.phase = p === "day" ? "day" : p === "over" ? "over" : "night";
  }, [state.phase]);

  useEffect(() => {
    return () => {
      document.documentElement.dataset.phase = "night";
    };
  }, []);

  useEffect(() => {
    const ev = transcript.events[step];
    if (ev) {
      const cue = cueFor(ev);
      if (cue) playCue(cue);
    }
  }, [step, transcript]);

  // Prefer the 3D cinematic stage when WebGL is available and motion is allowed;
  // otherwise fall back to the Classic 2D table.
  useEffect(() => {
    try {
      const c = document.createElement("canvas");
      const gl = c.getContext("webgl2") || c.getContext("webgl");
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      const ok = !!gl && !reduced;
      setCan3d(ok);
      if (ok) setView("cinema");
    } catch {
      setCan3d(false);
    }
  }, []);

  const seek = useCallback(
    (next: number) => {
      setPlaying(false);
      setFocusSeq(null);
      setStep(Math.max(0, Math.min(next, total)));
    },
    [total]
  );

  const restart = useCallback(() => {
    setFocusSeq(null);
    setStep(0);
    setPlaying(true);
  }, []);

  const jump = useCallback((rec: DecisionRecord) => {
    setPlaying(false);
    setStep(rec.step);
    setFocusSeq(rec.seq);
  }, []);

  const prevDecision = model.prev;
  const nextDecision = model.next;
  useEffect(() => {
    if (!minds) return;
    const onKey = (e: KeyboardEvent) => {
      const dir = decisionShortcut(e);
      if (dir === "prev" && prevDecision) jump(prevDecision);
      else if (dir === "next" && nextDecision) jump(nextDecision);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [minds, prevDecision, nextDecision, jump]);

  const health = useMemo(
    () => (canInspect ? provenanceSummary(decisions, transcript.players) : []),
    [canInspect, decisions, transcript.players]
  );

  const togglePlay = useCallback(() => {
    if (step >= total) {
      restart();
    } else {
      setPlaying((p) => !p);
    }
  }, [step, total, restart]);

  const share = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard unavailable */
    }
  }, []);

  const tableModels = Array.from(new Set(transcript.players.map((p) => p.model)));
  const stageHeight = minds ? STAGE_HEIGHT_MINDS : STAGE_HEIGHT;

  return (
    // While the game plays out the player is the whole page: globals.css drops the site
    // footer on large screens so the page fits the viewport without a scrollbar.
    <div className="space-y-5" data-fit-viewport={state.finished ? undefined : ""}>
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="display text-3xl sm:text-4xl">
            Match <span className="text-[var(--muted)]">#{transcript.id.slice(0, 6)}</span>
          </h1>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {tableModels.map((m) => (
              <span key={m} className="chip tag-gold">
                {modelLabel(m)}
              </span>
            ))}
            <span className="chip">{plural(transcript.config.numPlayers, "player")}</span>
            <span className="chip">seed {transcript.config.seed}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn btn-ghost" onClick={share}>
            {copied ? "Link copied ✓" : "🔗 Share"}
          </button>
          <Link href="/" className="btn btn-primary">
            New match
          </Link>
        </div>
      </div>

      {/* result banner */}
      {state.finished && state.winner && (
        <div
          className={cn(
            "card px-5 py-4 flex flex-wrap items-center justify-between gap-3 border-2",
            state.winner === "good"
              ? "!border-[color-mix(in_srgb,var(--good)_55%,transparent)]"
              : state.winner === "evil"
              ? "!border-[color-mix(in_srgb,var(--evil)_55%,transparent)]"
              : "!border-[color-mix(in_srgb,var(--gold)_55%,transparent)]"
          )}
        >
          <div>
            <div className="display text-2xl">
              {state.winner === "good"
                ? "🏡 The Village prevails"
                : state.winner === "evil"
                ? "🐺 The Werewolves win"
                : "🃏 The Jester wins alone"}
            </div>
            <div className="text-sm text-[var(--muted)]">{state.reason}</div>
          </div>
          <button className="btn btn-ghost" onClick={restart}>
            ↻ Replay
          </button>
        </div>
      )}

      {/* main grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-5">
        <div className={cn("glass overflow-hidden relative min-h-[440px]", stageHeight)}>
          {view === "cinema" && can3d ? (
            <>
              <Scene3D
                seats={state.seats}
                highlight={state.highlight}
                phase={state.phase}
                finished={state.finished}
                showRole={spoil || state.finished}
                playing={playing}
                thinkingId={thinkingId}
                event={transcript.events[step]?.kind}
              />
              {state.banner && (
                <div className="absolute top-3 left-1/2 -translate-x-1/2 text-center pointer-events-none px-4">
                  <div className="display text-2xl text-[var(--text)] drop-shadow-lg">
                    {state.banner.label}
                  </div>
                  {state.banner.sublabel && (
                    <div className="text-[11px] text-[var(--muted)]">{state.banner.sublabel}</div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="p-4 sm:p-6">
              <GameTable
                seats={state.seats}
                highlight={state.highlight}
                banner={state.banner}
                phase={state.phase}
                day={state.day}
                showRole={spoil || state.finished}
                thinkingId={thinkingId}
              />
            </div>
          )}
        </div>
        <div className={cn("lg:relative", stageHeight)}>
          <div className="flex flex-col gap-5 lg:absolute lg:inset-0">
            {minds && (
              // Fixed height, not a cap: a content-sized card resizes on every step
              // and drags the feed (and, on phones, the controls) up and down with it.
              <div ref={inspectorRef} className="shrink-0 h-[400px] lg:h-[76%] flex scroll-mt-20">
                <MindInspector
                  model={model}
                  players={transcript.players}
                  event={model.current ? transcript.events[model.current.step] : undefined}
                  onJump={jump}
                  onClose={() => {
                    setMinds(false);
                    mindsBtnRef.current?.focus();
                  }}
                />
              </div>
            )}
            <div className="h-[460px] lg:h-auto lg:flex-1 lg:min-h-0">
              <EventFeed log={state.log} seats={state.seats} endClearance={0} />
            </div>
          </div>
        </div>
      </div>

      {/* controls */}
      <div className="card px-4 py-3 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5">
          <button className="btn btn-ghost px-3" onClick={restart} title="Restart">
            ⏮
          </button>
          <button className="btn btn-ghost px-3" onClick={() => seek(step - 1)} disabled={step <= 0} title="Back">
            ◀
          </button>
          <button className="btn btn-primary px-4 min-w-[52px]" onClick={togglePlay}>
            {step >= total ? "↻" : playing ? "⏸" : "▶"}
          </button>
          <button className="btn btn-ghost px-3" onClick={() => seek(step + 1)} disabled={step >= total} title="Forward">
            ▶
          </button>
        </div>

        <input
          type="range"
          min={0}
          max={total}
          value={step}
          onChange={(e) => seek(Number(e.target.value))}
          className="flex-1 min-w-[140px] accent-[var(--gold)] cursor-pointer"
        />
        <span className="text-xs text-[var(--muted)] tabular-nums w-[64px] text-right">
          {step} / {total}
        </span>

        <button
          className="btn btn-ghost px-3"
          onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}
          title="Playback speed"
        >
          {speed}×
        </button>
        {can3d && (
          <button
            className={cn("btn btn-ghost px-3", view === "cinema" && "!text-[var(--gold)]")}
            onClick={() => setView((v) => (v === "cinema" ? "classic" : "cinema"))}
            title="Toggle the 3D cinematic stage"
          >
            {view === "cinema" ? "🎬 Cinematic" : "🎞 Classic"}
          </button>
        )}
        <button
          className={cn("btn btn-ghost px-3", spoil && "!text-[var(--gold)]")}
          onClick={() => setGodView((g) => !g)}
          disabled={minds}
          aria-pressed={spoil}
          title={minds ? "Minds reveals all roles" : spoil ? "Hide roles" : "Reveal all roles"}
        >
          {spoil ? "👁 Roles shown" : "🙈 Roles hidden"}
        </button>
        <button
          ref={mindsBtnRef}
          className={cn("btn btn-ghost px-3", minds && "!text-[var(--mind)]")}
          onClick={() => setMinds((m) => !m)}
          disabled={!canInspect}
          aria-pressed={minds}
          title={
            canInspect
              ? "Show each player's private reasoning (spoilers: reveals all roles)"
              : "Recorded before reasoning capture"
          }
        >
          🧠 Minds
        </button>
      </div>

      {/* reveal panel after the game */}
      {state.finished && (
        <div className="card p-5">
          <div className="display text-xl mb-3">The reveal</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
            {transcript.outcomes.map((o) => {
              const player = transcript.players[o.seatId];
              const meta = ROLE_META[o.role];
              return (
                <div
                  key={o.seatId}
                  className={cn(
                    "rounded-xl border px-3 py-2.5 flex items-center gap-2.5",
                    o.won
                      ? "border-[color-mix(in_srgb,var(--good)_40%,transparent)] bg-[color-mix(in_srgb,var(--good)_8%,transparent)]"
                      : "border-[var(--border)] bg-[var(--panel-2)]"
                  )}
                >
                  <span className="text-2xl">{player.avatar}</span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{player.name}</div>
                    <div className="text-[11px] text-[var(--muted)] truncate">
                      {meta.emoji} {meta.label} · {modelLabel(o.model)}
                    </div>
                  </div>
                  <span className={cn("ml-auto text-[11px] font-bold", o.won ? "text-[var(--good)]" : "text-[var(--muted)]")}>
                    {o.won ? "WON" : "LOST"}
                  </span>
                </div>
              );
            })}
          </div>

          {canInspect && (
            <div className="mt-5 pt-4 border-t border-[var(--border)]">
              <div className="display text-lg mb-2.5">Decision health</div>
              <div className="space-y-2">
                {health.map((h) => {
                  const reasons = Object.entries(h.byReason)
                    .map(([reason, n]) => `${reason} × ${n}`)
                    .join(" · ");
                  return (
                    <div
                      key={h.model}
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-[var(--muted)] tabular-nums"
                    >
                      <span className="chip tag-gold">{modelLabel(h.model)}</span>
                      <span>{countLabel(h.decisions, "decision")}</span>
                      <span>{healthLabel(h)}</span>
                      <span className={cn(h.fallbacks > 0 && "text-[var(--gold)] font-semibold")}>
                        {countLabel(h.fallbacks, "fallback")}
                        {reasons && <span className="font-normal"> ({reasons})</span>}
                      </span>
                      <span>{countLabel(h.overridden, "engine override")}</span>
                      {h.avgLatencyMs !== null && <span>avg {(h.avgLatencyMs / 1000).toFixed(1)}s</span>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
