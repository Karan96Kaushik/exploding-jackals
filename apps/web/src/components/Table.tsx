import {
  CARD_INFO,
  CARD_TYPES,
  cardName,
  describeSelection,
  type Card,
  type CardType,
} from "@jackals/engine";
import { useEffect, useMemo, useState } from "react";
import type { ClientAction } from "@/lib/api.ts";
import type { PlayerView } from "@/lib/types.ts";
import { AboutDialog } from "./AboutDialog.tsx";
import { CardFace } from "./CardFace.tsx";
import { Logo } from "./Logo.tsx";
import { Button } from "./ui/button.tsx";
import { Dialog, DialogContent } from "./ui/dialog.tsx";

const COLORS = ["#e39b3a", "#6c4ce2", "#1f8f8a", "#d4532b", "#c9842a"];

function sortHand(hand: Card[]): Card[] {
  return hand.slice().sort((a, b) => CARD_TYPES.indexOf(a.type) - CARD_TYPES.indexOf(b.type) || a.id.localeCompare(b.id));
}

export function Table({
  view,
  busy,
  error,
  onAct,
  onRematch,
  onLobby,
  note,
}: {
  view: PlayerView;
  busy: boolean;
  error: string | null;
  onAct: (action: ClientAction) => void;
  onRematch: () => void;
  onLobby: () => void;
  note?: string;
}) {
  const game = view.game;
  const [selected, setSelected] = useState<string[]>([]);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [insertAt, setInsertAt] = useState(0);
  const [defuseId, setDefuseId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [discardOpen, setDiscardOpen] = useState(false);

  const hand = useMemo(() => sortHand(game?.private.hand ?? []), [game?.private.hand]);
  const selectedCards = hand.filter((card) => selected.includes(card.id));
  const reading = describeSelection(selectedCards.map((card) => card.type));

  useEffect(() => {
    setSelected((current) => current.filter((id) => hand.some((card) => card.id === id)));
  }, [hand]);

  const phase = game?.public.phase;
  const deadline = phase?.type === "nope" ? phase.deadlineMs : null;
  useEffect(() => {
    if (deadline === null) return;
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [deadline]);

  const offset = view.serverNow - Date.now();
  const nopeLeft = deadline === null ? 0 : Math.max(0, deadline - (now + offset));

  useEffect(() => {
    if (deadline === null) return;
    const wait = Math.max(0, deadline - (Date.now() + (view.serverNow - Date.now()))) + 50;
    const id = window.setTimeout(() => onAct({ type: "resolve" }), wait);
    return () => window.clearTimeout(id);
  }, [deadline, onAct, view.serverNow]);

  if (!game) return null;
  const pub = game.public;
  const you = pub.players.find((player) => player.id === view.you.id);
  const current = pub.players.find((player) => player.id === pub.currentPlayerId);
  const yourTurn = pub.currentPlayerId === view.you.id && you?.alive;
  const host = view.you.id === view.room.hostId;
  const topDiscard = pub.discard.at(-1);
  const peek = game.private.peek;

  function toggle(id: string) {
    setSelected((currentIds) => (currentIds.includes(id) ? currentIds.filter((cardId) => cardId !== id) : [...currentIds, id]));
    setTargetId(null);
  }

  function play(namedCard?: CardType) {
    if (!reading.valid) return;
    onAct({
      type: "play",
      cardIds: selected,
      targetId: targetId ?? undefined,
      namedCard,
    });
    setSelected([]);
    setTargetId(null);
  }

  const others = pub.players.filter((player) => player.alive && player.id !== view.you.id);
  const canPlay = yourTurn && pub.phase.type === "play" && reading.valid && (!reading.needsTarget || targetId);
  const nopeCard = hand.find((card) => card.type === "nope");

  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-3 py-3 md:px-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Logo compact />
        <div className="flex items-center gap-4">
          <span className="display text-xl tracking-[0.18em]">{view.room.code}</span>
          <AboutDialog />
        </div>
      </header>
      {note ? <p className="mt-2 text-center text-sm font-extrabold">{note}</p> : null}

      <div className="mt-3 grid flex-1 gap-3 md:grid-cols-[220px_minmax(0,1fr)_250px]">
        <aside className="flex gap-2 overflow-x-auto md:flex-col md:overflow-visible">
          {pub.players.map((player, index) => (
            <div
              key={player.id}
              className={`min-w-40 rounded-2xl border-[3px] border-ink px-3 py-2 ${player.id === pub.currentPlayerId && player.alive ? "bg-sand" : "bg-white/70"} ${player.alive ? "" : "opacity-50"}`}
            >
              <div className="flex items-center gap-2">
                <span
                  className="grid size-8 place-items-center rounded-full border-2 border-ink text-sm font-extrabold"
                  style={{ background: COLORS[index % COLORS.length] }}
                >
                  {player.name.slice(0, 1)}
                </span>
                <span className="font-extrabold">
                  {player.name}
                  {player.id === view.you.id ? " (you)" : ""}
                </span>
              </div>
              <p className="mt-1 text-xs font-bold text-ink/70">
                {player.alive ? `${player.handCount} cards` : "Out"}
                {player.id === pub.currentPlayerId && player.alive
                  ? pub.turnsRemaining > 1
                    ? ` · ${pub.turnsRemaining} turns`
                    : player.id === view.you.id
                      ? " · your turn"
                      : " · their turn"
                  : ""}
              </p>
            </div>
          ))}
        </aside>

        <section className="table-cloth flex flex-col items-center justify-center gap-4 px-3 py-6">
          <Prompt
            view={view}
            nopeLeft={nopeLeft}
            yourTurn={Boolean(yourTurn)}
            currentName={current?.name ?? "Someone"}
          />
          <div className="flex items-end gap-6">
            <DrawPile
              count={pub.deckCount}
              disabled={!yourTurn || pub.phase.type !== "play" || busy}
              onClick={() => onAct({ type: "draw" })}
            />
            {topDiscard ? (
              <button type="button" onClick={() => setDiscardOpen(true)} aria-label="Open the discard pile">
                <CardFace type={topDiscard.type} />
              </button>
            ) : (
              <div className="grid h-[9.4rem] w-[6.7rem] place-items-center rounded-[0.95rem] border-[3px] border-dashed border-ink/40 text-sm font-bold text-ink/50">
                Discard
              </div>
            )}
          </div>
          {pub.phase.type === "nope" ? (
            <div className="flex flex-wrap justify-center gap-2">
              {pub.phase.cards.map((card) => (
                <CardFace key={card.id} type={card.type} compact />
              ))}
            </div>
          ) : null}
          {peek && peek.length > 0 ? (
            <div className="rounded-2xl bg-white/80 px-3 py-2 text-center">
              <p className="text-xs font-extrabold uppercase tracking-wide text-sea">Only you can see this</p>
              <div className="mt-2 flex justify-center gap-2">
                {peek.map((card) => (
                  <CardFace key={card.id} type={card.type} compact />
                ))}
              </div>
            </div>
          ) : null}
          {pub.phase.type === "pick_discard" && pub.phase.playerId === view.you.id ? (
            <div className="w-full">
              <p className="mb-2 text-center text-sm font-extrabold">Take one card from the discard pile.</p>
              <div className="flex flex-wrap justify-center gap-2">
                {pub.discard
                  .filter((card) => card.type !== "exploding_kitten")
                  .map((card) => (
                    <CardFace key={card.id} type={card.type} compact disabled={busy} onClick={() => onAct({ type: "pick_discard", cardId: card.id })} />
                  ))}
              </div>
            </div>
          ) : null}
          {pub.phase.type === "defuse" && pub.phase.playerId === view.you.id ? (
            <DefusePanel
              hand={hand}
              deckCount={pub.deckCount}
              insertAt={insertAt}
              defuseId={defuseId ?? hand.find((card) => card.type === "defuse")?.id ?? null}
              busy={busy}
              onInsert={setInsertAt}
              onDefuse={setDefuseId}
              onConfirm={(cardId, index) => onAct({ type: "defuse", cardId, insertIndex: index })}
              onDecline={() => onAct({ type: "decline_defuse" })}
            />
          ) : null}
        </section>

        <aside className="hidden rounded-3xl border-[3px] border-ink bg-white/75 p-3 md:block">
          <Log entries={pub.log} />
        </aside>
      </div>

      <div className="mt-3 md:hidden">
        <details className="rounded-2xl border-[3px] border-ink bg-white/80 px-3 py-2">
          <summary className="cursor-pointer font-extrabold">Table talk</summary>
          <Log entries={pub.log} />
        </details>
      </div>

      {error ? <p className="mt-3 rounded-2xl bg-kitten px-3 py-2 text-sm font-bold">{error}</p> : null}

      <section className="sticky bottom-0 mt-3 rounded-3xl border-[3px] border-ink bg-paper/95 p-3 backdrop-blur">
        <p className="mb-2 text-sm font-bold" aria-live="polite">
          {pub.phase.type === "play" && yourTurn ? reading.label : you?.alive ? "Your hand" : "You exploded. Watch the rest of the pack."}
        </p>
        <div className="flex gap-2 overflow-x-auto px-1 pb-2 pt-5">
          {hand.length === 0 ? <p className="text-sm text-ink/60">No cards in hand.</p> : null}
          {hand.map((card) => (
            <CardFace
              key={card.id}
              type={card.type}
              selected={selected.includes(card.id)}
              disabled={
                busy ||
                !(
                  (pub.phase.type === "play" && yourTurn) ||
                  (pub.phase.type === "favor" && pub.phase.targetId === view.you.id)
                )
              }
              onClick={() => {
                if (pub.phase.type === "favor" && pub.phase.targetId === view.you.id) {
                  onAct({ type: "give", cardId: card.id });
                  return;
                }
                toggle(card.id);
              }}
            />
          ))}
        </div>
        {yourTurn && pub.phase.type === "play" && reading.needsTarget ? (
          <div className="mb-2 flex flex-wrap gap-2">
            {others.map((player) => (
              <Button key={player.id} type="button" size="sm" variant={targetId === player.id ? "default" : "sand"} onClick={() => setTargetId(player.id)}>
                {player.name}
              </Button>
            ))}
          </div>
        ) : null}
        {yourTurn && pub.phase.type === "play" && reading.needsNamedCard && targetId ? (
          <div className="mb-2 flex flex-wrap gap-2">
            {CARD_TYPES.filter((type) => type !== "exploding_kitten").map((type) => (
              <Button key={type} type="button" size="sm" variant="sand" disabled={busy} onClick={() => play(type)}>
                {cardName(type)}
              </Button>
            ))}
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {yourTurn && pub.phase.type === "play" && !reading.needsNamedCard ? (
            <Button type="button" disabled={!canPlay || busy} onClick={() => play()}>
              Play
            </Button>
          ) : null}
          {yourTurn && pub.phase.type === "play" ? (
            <Button type="button" variant="rust" disabled={busy} onClick={() => onAct({ type: "draw" })}>
              Draw
            </Button>
          ) : null}
          {pub.phase.type === "nope" && you?.alive && nopeCard ? (
            <Button type="button" variant="nope" size="lg" disabled={busy} onClick={() => onAct({ type: "nope", cardId: nopeCard.id })}>
              Nope
            </Button>
          ) : null}
          {pub.phase.type === "game_over" && host ? (
            <>
              <Button type="button" disabled={busy} onClick={onRematch}>
                Rematch
              </Button>
              <Button type="button" variant="sand" disabled={busy} onClick={onLobby}>
                Back to the den
              </Button>
            </>
          ) : null}
          {pub.phase.type === "game_over" && !host ? <p className="self-center text-sm font-bold">Waiting for the host.</p> : null}
        </div>
      </section>

      <Dialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <DialogContent title="Discard pile">
          {pub.discard.length === 0 ? <p>Nothing has been played yet.</p> : null}
          <div className="flex flex-wrap gap-2">
            {pub.discard.slice().reverse().map((card) => (
              <CardFace key={card.id} type={card.type} compact />
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DrawPile({ count, disabled, onClick }: { count: number; disabled: boolean; onClick: () => void }) {
  const [art, setArt] = useState(true);
  return (
    <button
      type="button"
      className="card-back"
      disabled={disabled}
      onClick={onClick}
      aria-label={`Draw pile, ${count} cards`}
    >
      {art ? <img src="/cards/full/back.webp" alt="" onError={() => setArt(false)} /> : null}
      <span className="card-back-count display text-center text-sm leading-tight">
        {count}
        <br />
        left
      </span>
    </button>
  );
}

function Prompt({
  view,
  nopeLeft,
  yourTurn,
  currentName,
}: {
  view: PlayerView;
  nopeLeft: number;
  yourTurn: boolean;
  currentName: string;
}) {
  const phase = view.game?.public.phase;
  if (!phase) return null;
  if (phase.type === "game_over") {
    const winner = view.game?.public.players.find((player) => player.id === phase.winnerId);
    const youWon = phase.winnerId === view.you.id;
    return (
      <div className="text-center">
        <p className="display stamp text-4xl text-rust">{youWon ? "Last jackal standing" : "The pack thins"}</p>
        <p className="mt-1 font-extrabold">{winner?.name ?? "Someone"} wins.</p>
      </div>
    );
  }
  if (phase.type === "nope") {
    return (
      <div className="text-center">
        <p className="stamp display inline-block -rotate-6 rounded-xl border-[3px] border-ink bg-kitten px-3 py-1 text-3xl">Nope?</p>
        <p className="mt-2 font-bold">{phase.summary}</p>
        <p className="text-sm font-extrabold">{Math.ceil(nopeLeft / 1000)}s to answer</p>
      </div>
    );
  }
  if (phase.type === "favor") {
    const actor = view.game?.public.players.find((player) => player.id === phase.actorId);
    const target = view.game?.public.players.find((player) => player.id === phase.targetId);
    return (
      <p className="text-center font-extrabold">
        {phase.targetId === view.you.id
          ? `Give ${actor?.name ?? "them"} a card from your hand.`
          : `${target?.name ?? "Someone"} is choosing a card for ${actor?.name ?? "someone"}.`}
      </p>
    );
  }
  if (phase.type === "defuse") {
    const player = view.game?.public.players.find((entry) => entry.id === phase.playerId);
    return (
      <p className="text-center font-extrabold">
        {phase.playerId === view.you.id ? "Hide the kitten. Nobody else sees where." : `${player?.name ?? "Someone"} is hiding a kitten.`}
      </p>
    );
  }
  if (phase.type === "pick_discard") {
    return <p className="text-center font-extrabold">{phase.playerId === view.you.id ? "Pick a card from the discard." : "A card is coming back from the discard."}</p>;
  }
  return (
    <p className="text-center font-extrabold">
      {yourTurn
        ? view.game && view.game.public.turnsRemaining > 1
          ? `Your turn. ${view.game.public.turnsRemaining} draws still owed.`
          : "Your turn. Play cards, or draw."
        : `${currentName} is thinking.`}
    </p>
  );
}

function DefusePanel({
  hand,
  deckCount,
  insertAt,
  defuseId,
  busy,
  onInsert,
  onDefuse,
  onConfirm,
  onDecline,
}: {
  hand: Card[];
  deckCount: number;
  insertAt: number;
  defuseId: string | null;
  busy: boolean;
  onInsert: (index: number) => void;
  onDefuse: (id: string) => void;
  onConfirm: (cardId: string, index: number) => void;
  onDecline: () => void;
}) {
  const defuses = hand.filter((card) => card.type === "defuse");
  const spot = insertAt <= 0 ? "On top, the next draw" : insertAt >= deckCount ? "On the bottom" : `With ${insertAt} card${insertAt === 1 ? "" : "s"} above it`;
  return (
    <div className="w-full max-w-md rounded-2xl bg-white/80 p-3 text-center">
      <p className="text-sm font-bold">{spot}</p>
      <input
        className="mt-2 w-full accent-rust"
        type="range"
        min={0}
        max={deckCount}
        value={Math.min(insertAt, deckCount)}
        aria-label="Where to hide the kitten"
        onChange={(event) => onInsert(Number(event.target.value))}
      />
      {defuses.length > 1 ? (
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          {defuses.map((card) => (
            <Button key={card.id} type="button" size="sm" variant={defuseId === card.id ? "default" : "sand"} onClick={() => onDefuse(card.id)}>
              {CARD_INFO.defuse.name}
            </Button>
          ))}
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <Button type="button" disabled={busy || !defuseId} onClick={() => defuseId && onConfirm(defuseId, Math.min(insertAt, deckCount))}>
          Defuse
        </Button>
        <Button type="button" variant="rust" disabled={busy} onClick={onDecline}>
          Explode anyway
        </Button>
      </div>
    </div>
  );
}

function Log({ entries }: { entries: { id: string; text: string }[] }) {
  const lines = entries.slice(-12);
  return (
    <ol className="mt-2 space-y-2 text-sm" aria-live="polite">
      {lines.map((entry) => (
        <li key={entry.id}>{entry.text}</li>
      ))}
    </ol>
  );
}
