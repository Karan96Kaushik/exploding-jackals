import { Copy } from "lucide-react";
import { useState } from "react";
import { AboutDialog } from "./AboutDialog.tsx";
import { Logo } from "./Logo.tsx";
import { OriginNote } from "./OriginNote.tsx";
import { Button } from "./ui/button.tsx";
import type { PlayerView } from "@/lib/types.ts";

const COLORS = ["#e39b3a", "#6c4ce2", "#1f8f8a", "#d4532b", "#c9842a"];

export function Lobby({
  view,
  busy,
  error,
  onStart,
  onLeave,
}: {
  view: PlayerView;
  busy: boolean;
  error: string | null;
  onStart: () => void;
  onLeave: () => void;
}) {
  const [copied, setCopied] = useState("");
  const host = view.you.id === view.room.hostId;
  const link = `${window.location.origin}/room/${view.room.code}`;

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
    } catch {
      setCopied("Copy it from the screen");
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col px-4 py-5">
      <header className="flex items-center justify-between gap-3">
        <Logo compact />
        <AboutDialog />
      </header>
      <main className="mt-8 flex flex-1 flex-col">
        <p className="text-sm font-extrabold uppercase tracking-wide text-rust">The den</p>
        <h1 className="display mt-1 text-4xl">Waiting on the pack</h1>
        <p className="mt-2 max-w-xl text-ink/75">
          Share the code. Two jackals minimum, five at the most. The host deals when everyone is sitting.
        </p>
        <div className="table-cloth mt-6 flex flex-col items-center gap-4 px-4 py-8">
          <p className="text-sm font-extrabold">Room code</p>
          <p className="display text-6xl tracking-[0.2em]">{view.room.code}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button type="button" variant="sand" size="sm" onClick={() => void copy(view.room.code, "Code copied")}>
              <Copy className="size-4" /> Copy code
            </Button>
            <Button type="button" variant="sand" size="sm" onClick={() => void copy(link, "Link copied")}>
              <Copy className="size-4" /> Copy link
            </Button>
          </div>
          {copied ? <p className="text-sm font-bold">{copied}</p> : null}
        </div>
        <ul className="mt-6 grid gap-2">
          {view.room.seats.map((seat) => (
            <li key={seat.userId} className="flex items-center gap-3 rounded-2xl border-[3px] border-ink bg-white/70 px-3 py-2">
              <span
                className="grid size-10 place-items-center rounded-full border-[3px] border-ink font-extrabold"
                style={{ background: COLORS[seat.seat % COLORS.length] }}
              >
                {seat.displayName.slice(0, 1).toUpperCase()}
              </span>
              <span className="font-extrabold">
                {seat.displayName}
                {seat.userId === view.you.id ? " (you)" : ""}
                {seat.userId === view.room.hostId ? " · host" : ""}
              </span>
            </li>
          ))}
          {Array.from({ length: Math.max(0, 2 - view.room.seats.length) }).map((_, index) => (
            <li key={`empty-${index}`} className="rounded-2xl border-[3px] border-dashed border-ink/40 px-3 py-4 text-sm text-ink/60">
              Empty cushion
            </li>
          ))}
        </ul>
        {error ? <p className="mt-4 rounded-2xl bg-kitten px-3 py-2 text-sm font-bold">{error}</p> : null}
        <div className="mt-6 flex flex-wrap gap-2">
          {host ? (
            <Button type="button" size="lg" disabled={busy || view.room.seats.length < 2} onClick={onStart}>
              Deal the deck
            </Button>
          ) : (
            <p className="self-center text-sm font-bold">Waiting for the host to deal.</p>
          )}
          <Button type="button" variant="ghost" disabled={busy} onClick={onLeave}>
            Leave
          </Button>
        </div>
      </main>
      <footer className="mt-10 pb-4">
        <OriginNote />
      </footer>
    </div>
  );
}
