import {
  CARD_INFO,
  CARD_TYPES,
  cardName,
  describeSelection,
  isCat,
  type Card,
  type CardType,
} from "@jackals/engine";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ClientAction } from "@/lib/api.ts";
import type { PlayerView } from "@/lib/types.ts";
import { useCardMotion, type CardTransfer } from "@/lib/card-motion.ts";
import { buzz, DRAW_PULL_PX, gestureFromMove, LONG_PRESS_MS, resolveDrop, TABLET_MEDIA, type DropSpot } from "@/lib/touch-gestures.ts";
import { AboutDialog } from "./AboutDialog.tsx";
import { CardFace } from "./CardFace.tsx";
import { Logo } from "./Logo.tsx";
import { Button } from "./ui/button.tsx";
import { Dialog, DialogContent } from "./ui/dialog.tsx";

const COLORS = ["#e39b3a", "#6c4ce2", "#1f8f8a", "#d4532b", "#c9842a"];

function fanStyle(index: number, count: number): { "--fan": string; "--fan-overlap": string; zIndex: number } {
  const step = count <= 4 ? 5 : 10 / Math.max(count - 1, 1);
  const angle = (index - (count - 1) / 2) * step;
  const overlap = count <= 3 ? "0.35rem" : count <= 5 ? "0.8rem" : "1.15rem";
  return { "--fan": `${angle}deg`, "--fan-overlap": overlap, zIndex: index + 1 };
}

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
  const [zoomCard, setZoomCard] = useState<Card | null>(null);
  const [drag, setDrag] = useState<CardDrag | null>(null);
  const [narrow, setNarrow] = useState(() => window.matchMedia("(max-width: 700px)").matches);
  const [tablet, setTablet] = useState(() => window.matchMedia(TABLET_MEDIA).matches);
  const suppressClick = useRef(false);
  const press = useRef<CardPress | null>(null);
  const longTimer = useRef<number | null>(null);
  const snapTimer = useRef<number | null>(null);

  const motion = useCardMotion(view);
  const hand = useMemo(() => sortHand(game?.private.hand ?? []), [game?.private.hand]);
  const [leaving, setLeaving] = useState<Card[]>([]);
  const handSeen = useRef(hand);
  const kittenSeen = useRef<string | undefined>(undefined);
  useEffect(() => {
    const gone = handSeen.current.filter((card) => !hand.some((item) => item.id === card.id));
    handSeen.current = hand;
    if (gone.length === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setLeaving(gone);
    const id = window.setTimeout(() => setLeaving([]), 340);
    return () => window.clearTimeout(id);
  }, [hand]);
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

  useEffect(() => {
    const media = window.matchMedia("(max-width: 700px)");
    const apply = () => setNarrow(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    const media = window.matchMedia(TABLET_MEDIA);
    const apply = () => setTablet(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  useEffect(() => () => {
    if (longTimer.current !== null) window.clearTimeout(longTimer.current);
    if (snapTimer.current !== null) window.clearTimeout(snapTimer.current);
    press.current?.detach?.();
  }, []);

  if (!game) return null;
  const pub = game.public;
  const you = pub.players.find((player) => player.id === view.you.id);
  const current = pub.players.find((player) => player.id === pub.currentPlayerId);
  const yourTurn = pub.currentPlayerId === view.you.id && you?.alive;
  const host = view.you.id === view.room.hostId;
  const topDiscard = pub.discard.at(-1);
  const peek = game.private.peek;
  const liveKittenId = pub.phase.type === "defuse" ? pub.phase.kitten.id : topDiscard?.type === "exploding_kitten" ? topDiscard.id : undefined;
  if (liveKittenId) kittenSeen.current = liveKittenId;
  const kittenFaceId = liveKittenId ?? kittenSeen.current;

  function toggle(id: string) {
    setSelected((currentIds) => (currentIds.includes(id) ? currentIds.filter((cardId) => cardId !== id) : [...currentIds, id]));
    setTargetId(null);
  }

  function clearLongPress() {
    if (longTimer.current !== null) {
      window.clearTimeout(longTimer.current);
      longTimer.current = null;
    }
  }

  function dropUnder(x: number, y: number, card: Card): DropSpot {
    const hit = document.elementFromPoint(x, y);
    if (hit?.closest("[data-drop='play']")) return { kind: "play" };
    const seat = hit?.closest("[data-seat]");
    const seatId = seat instanceof HTMLElement ? seat.dataset.seat : undefined;
    if (seatId) {
      const player = pub.players.find((item) => item.id === seatId);
      if (player?.alive && player.id !== view.you.id) return { kind: "seat", playerId: player.id };
    }
    const cardEl = hit?.closest("[data-card]");
    const cardId = cardEl instanceof HTMLElement ? cardEl.dataset.card : undefined;
    if (cardId && cardId !== card.id) {
      const other = hand.find((item) => item.id === cardId);
      if (other) return { kind: "card", cardId: other.id, sameCat: isCat(card.type) && other.type === card.type };
    }
    return null;
  }

  function onCardPointerDown(event: React.PointerEvent<HTMLButtonElement>, card: Card) {
    if (event.button !== 0 || busy) return;
    if (pub.phase.type === "favor" && pub.phase.targetId === view.you.id) return;
    if (!(pub.phase.type === "play" && yourTurn)) return;
    clearLongPress();
    const element = event.currentTarget;
    press.current = { pointerId: event.pointerId, card, x: event.clientX, y: event.clientY, dragged: false, zoomed: false, overPlay: false, overSeat: null, overCard: null, element };
    longTimer.current = window.setTimeout(() => {
      const active = press.current;
      if (!active || active.dragged) return;
      active.zoomed = true;
      suppressClick.current = true;
      setZoomCard(active.card);
      buzz();
    }, LONG_PRESS_MS);
    const move = (native: PointerEvent) => trackCardPointer(native, element);
    const up = (native: PointerEvent) => finishCardPointer(native, element);
    const cancel = (native: PointerEvent) => cancelCardPointer(native);
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", cancel);
    press.current.detach = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", cancel);
    };
  }

  function trackCardPointer(event: PointerEvent, element: HTMLButtonElement) {
    const active = press.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const dx = event.clientX - active.x;
    const dy = event.clientY - active.y;
    if (!active.dragged) {
      const intent = gestureFromMove(dx, dy);
      if (intent === "scroll") {
        clearLongPress();
        suppressClick.current = true;
        setDrag(null);
        active.detach?.();
        press.current = null;
        return;
      }
      if (intent !== "drag") return;
      clearLongPress();
      active.dragged = true;
      suppressClick.current = true;
      try {
        element.setPointerCapture(event.pointerId);
      } catch {
        // The pointer can already be outside the card. Document listeners keep the drag.
      }
      buzz();
    }
    const spot = dropUnder(event.clientX, event.clientY, active.card);
    const action = resolveDrop(active.card.type, spot);
    active.overPlay = action === "play";
    active.overSeat = action === "seat" && spot?.kind === "seat" ? spot.playerId : null;
    active.overCard = action === "pair" && spot?.kind === "card" ? spot.cardId : null;
    setDrag({ card: active.card, x: event.clientX, y: event.clientY, overPlay: active.overPlay, overSeat: active.overSeat, overCard: active.overCard });
  }

  function finishCardPointer(event: PointerEvent, element: HTMLButtonElement) {
    const active = press.current;
    active?.detach?.();
    if (!active || active.pointerId !== event.pointerId) return;
    clearLongPress();
    press.current = null;
    if (active.dragged && active.overPlay) {
      onAct({ type: "play", cardIds: [active.card.id] });
      setSelected((current) => current.filter((id) => id !== active.card.id));
      setDrag(null);
      return;
    }
    if (active.dragged && active.overSeat) {
      onAct({ type: "play", cardIds: [active.card.id], targetId: active.overSeat });
      setSelected((current) => current.filter((id) => id !== active.card.id));
      setTargetId(null);
      setDrag(null);
      return;
    }
    if (active.dragged && active.overCard) {
      setSelected([active.card.id, active.overCard]);
      setTargetId(null);
      buzz();
      setDrag(null);
      return;
    }
    if (active.dragged) {
      const origin = element.getBoundingClientRect();
      const back = { x: origin.left + origin.width / 2, y: origin.top + origin.height / 2 };
      setDrag({ card: active.card, x: event.clientX, y: event.clientY, overPlay: false, overSeat: null, overCard: null, snapping: true });
      if (snapTimer.current !== null) window.clearTimeout(snapTimer.current);
      requestAnimationFrame(() => {
        setDrag({ card: active.card, ...back, overPlay: false, overSeat: null, overCard: null, snapping: true });
      });
      snapTimer.current = window.setTimeout(() => {
        snapTimer.current = null;
        setDrag((current) => (current?.snapping ? null : current));
      }, 220);
      return;
    }
    setDrag(null);
  }

  function cancelCardPointer(event: PointerEvent) {
    const active = press.current;
    active?.detach?.();
    if (!active || active.pointerId !== event.pointerId) return;
    clearLongPress();
    suppressClick.current = true;
    press.current = null;
    setDrag(null);
  }

  function onCardClick(card: Card) {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (pub.phase.type === "favor" && pub.phase.targetId === view.you.id) {
      onAct({ type: "give", cardId: card.id });
      return;
    }
    toggle(card.id);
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
  const youPassed = pub.phase.type === "nope" && pub.phase.passedIds.includes(view.you.id);
  const pop = (id: string) => (motion.popIds.has(id) ? "thwack" : undefined);

  const showCode = view.room.id !== "computer" && view.room.code.length > 0;

  return (
    <div className={`table-screen${narrow && pub.phase.type === "nope" && you?.alive ? " has-reaction" : ""}`}>
      <header className="table-header">
        <span className="table-logo">
          <Logo compact />
        </span>
        <div className="table-header-actions">
          {showCode ? <span className="room-code display">{view.room.code}</span> : null}
          <AboutDialog />
        </div>
      </header>
      {note ? <p className="table-note">{note}</p> : null}

      <div className="table-body">
        <aside className="table-seats">
          {pub.players.map((player, index) => (
            <div
              key={player.id}
              data-seat={player.id}
              className={`seat-chip rounded-2xl border-[3px] border-ink px-3 py-2 ${player.id === pub.currentPlayerId && player.alive ? "bg-sand" : "bg-white/70"} ${player.alive ? "" : "opacity-50"} ${drag?.card.type === "favor" && player.alive && player.id !== view.you.id ? "is-aim" : ""} ${drag?.overSeat === player.id ? "is-hot" : ""} ${motion.punchId === player.id ? "seat-hit" : ""} ${motion.whooshId === player.id ? "seat-whoosh" : ""} ${motion.transfer?.fromName === player.name ? "seat-give" : ""} ${motion.transfer?.toName === player.name ? "seat-take" : ""}`}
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

        <section className="table-cloth table-felt">
          <div className="table-prompt">
            <Prompt view={view} yourTurn={Boolean(yourTurn)} currentName={current?.name ?? "Someone"} slam={motion.nope} />
          </div>
          {!tablet && pub.phase.type === "nope" && you?.alive ? (
            <ReactionBar
              narrow={narrow}
              seconds={Math.ceil(nopeLeft / 1000)}
              nopeCardId={nopeCard?.id ?? null}
              passed={youPassed}
              busy={busy}
              onNope={(cardId) => onAct({ type: "nope", cardId })}
              onPass={() => onAct({ type: "pass_nope" })}
            />
          ) : null}
          <div className="table-piles">
            {motion.kitten ? <KittenDrama mode={motion.kitten} cardId={kittenFaceId} /> : null}
            <DrawPile
              count={pub.deckCount}
              disabled={!yourTurn || pub.phase.type !== "play" || busy}
              shuffling={motion.shuffle}
              onClick={() => onAct({ type: "draw" })}
            />
            <div className={`discard-drop${drag?.overPlay ? " is-hot" : ""}`} data-drop="play">
              {topDiscard ? (
                <button type="button" onClick={() => setDiscardOpen(true)} aria-label="Open the discard pile">
                  <CardFace id={topDiscard.id} type={topDiscard.type} motion={pop(topDiscard.id)} />
                </button>
              ) : (
                <div className="discard-slot">Discard</div>
              )}
            </div>
          </div>
          {pub.phase.type === "nope" ? (
            <div className="table-nope-cards">
              {pub.phase.cards.map((card) => (
                <CardFace key={card.id} id={card.id} type={card.type} compact motion={pop(card.id)} />
              ))}
              {pub.phase.nopes.map((entry) => (
                <CardFace key={entry.card.id} id={entry.card.id} type={entry.card.type} compact motion={motion.nope ? "thwack" : pop(entry.card.id)} />
              ))}
            </div>
          ) : null}
          {peek && peek.length > 0 ? (
            <div className="rounded-2xl bg-white/80 px-3 py-2 text-center">
              <p className="text-xs font-extrabold uppercase tracking-wide text-sea">Only you can see this</p>
              <div className="mt-2 flex justify-center gap-2">
                {peek.map((card) => (
                  <CardFace key={card.id} id={card.id} type={card.type} compact motion={motion.peek ? "peek-pop" : undefined} />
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
                    <CardFace key={card.id} id={card.id} type={card.type} compact disabled={busy} onClick={() => onAct({ type: "pick_discard", cardId: card.id })} />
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

        {tablet && pub.phase.type === "nope" && you?.alive ? (
          <div className="reaction-dock">
            <ReactionBar
              narrow={false}
              seconds={Math.ceil(nopeLeft / 1000)}
              nopeCardId={nopeCard?.id ?? null}
              passed={youPassed}
              busy={busy}
              onNope={(cardId) => onAct({ type: "nope", cardId })}
              onPass={() => onAct({ type: "pass_nope" })}
            />
          </div>
        ) : null}

        <aside className="table-log">
          <h2>Table talk</h2>
          <Log entries={pub.log} />
        </aside>

        {error ? <p className="table-error rounded-2xl bg-kitten px-3 py-2 text-sm font-bold">{error}</p> : null}

        <section className="table-hand">
          <div className="hand-toolbar">
            <p className="hand-label" aria-live="polite">
              {pub.phase.type === "play" && yourTurn ? reading.label : you?.alive ? "Your hand" : "You exploded. Watch the rest of the pack."}
            </p>
            <div className="hand-actions">
              {yourTurn && pub.phase.type === "play" && reading.needsTarget
                ? others.map((player) => (
                    <Button key={player.id} type="button" size="sm" variant={targetId === player.id ? "default" : "sand"} onClick={() => setTargetId(player.id)}>
                      {player.name}
                    </Button>
                  ))
                : null}
              {yourTurn && pub.phase.type === "play" && reading.needsNamedCard && targetId
                ? CARD_TYPES.filter((type) => type !== "exploding_kitten").map((type) => (
                    <Button key={type} type="button" size="sm" variant="sand" disabled={busy} onClick={() => play(type)}>
                      {cardName(type)}
                    </Button>
                  ))
                : null}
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
          </div>
          <div className="hand-row">
            {hand.length === 0 && leaving.length === 0 ? <p className="text-sm text-ink/60">No cards in hand.</p> : null}
            {hand.map((card, index) => (
              <span
                key={card.id}
                className={`fan-slot${pop(card.id) ? " is-new" : ""}${selected.includes(card.id) ? " is-up" : ""}${drag?.overCard === card.id ? " is-pair" : ""}`}
                style={fanStyle(index, hand.length)}
              >
                <CardFace
                  id={card.id}
                  type={card.type}
                  motion={pop(card.id)}
                  selected={selected.includes(card.id)}
                  disabled={
                    busy ||
                    !(
                      (pub.phase.type === "play" && yourTurn) ||
                      (pub.phase.type === "favor" && pub.phase.targetId === view.you.id)
                    )
                  }
                  onPointerDown={(event) => onCardPointerDown(event, card)}
                  onClick={() => onCardClick(card)}
                />
              </span>
            ))}
            {leaving.map((card) => (
              <span key={`leave-${card.id}`} className="fan-slot is-leaving" style={fanStyle(0, hand.length + 1)}>
                <CardFace id={card.id} type={card.type} disabled />
              </span>
            ))}
          </div>
        </section>
      </div>

      {zoomCard ? (
        <div className="card-zoom" role="dialog" aria-label={`${cardName(zoomCard.type)} up close`}>
          <button type="button" className="zoom-dismiss" aria-label="Close the close-up" onClick={() => setZoomCard(null)} />
          <figure className="card-zoom-card">
            <CardFace id={zoomCard.id} type={zoomCard.type} />
            <figcaption>
              <strong>{cardName(zoomCard.type)}</strong>
              <span>{CARD_INFO[zoomCard.type].hint}</span>
            </figcaption>
          </figure>
        </div>
      ) : null}
      {drag ? (
        <div className={`drag-float${drag.snapping ? " is-snapping" : ""}`} style={{ left: drag.x, top: drag.y }}>
          <CardFace id={drag.card.id} type={drag.card.type} />
        </div>
      ) : null}

      {motion.transfer ? <CardFlight transfer={motion.transfer} /> : null}

      <Dialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <DialogContent title="Discard pile">
          {pub.discard.length === 0 ? <p>Nothing has been played yet.</p> : null}
          <div className="flex flex-wrap gap-2">
            {pub.discard.slice().reverse().map((card) => (
              <CardFace key={card.id} id={card.id} type={card.type} compact />
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function KittenDrama({ mode, cardId }: { mode: "heat" | "cool" | "boom"; cardId?: string }) {
  return (
    <div className={`kitten-drama kitten-${mode}`} aria-hidden="true">
      <CardFace id={cardId} type="exploding_kitten" />
      {mode === "boom" ? <span className="kitten-pow">POW</span> : null}
      {mode === "heat" ? <span className="kitten-heat-label">Hot</span> : null}
    </div>
  );
}

function CardFlight({ transfer }: { transfer: CardTransfer }) {
  return (
    <div
      className="card-flight"
      style={{
        left: `${transfer.from.x}px`,
        top: `${transfer.from.y}px`,
        ["--dx" as string]: `${transfer.to.x - transfer.from.x}px`,
        ["--dy" as string]: `${transfer.to.y - transfer.from.y}px`,
      }}
    >
      <p className="card-flight-label">
        {transfer.kind === "favor" ? "Favor" : "Steal"} · {transfer.fromName} → {transfer.toName}
      </p>
      {transfer.card ? <CardFace id={transfer.card.id} type={transfer.card.type} compact /> : <span className="card-flight-back" />}
    </div>
  );
}

function DrawPile({
  count,
  disabled,
  shuffling,
  onClick,
}: {
  count: number;
  disabled: boolean;
  shuffling: boolean;
  onClick: () => void;
}) {
  const [art, setArt] = useState(true);
  const pullRef = useRef(0);
  const startY = useRef<number | null>(null);
  const skipClick = useRef(false);
  function place(element: HTMLButtonElement, distance: number) {
    element.style.transform = distance > 0 ? `translateY(${distance}px)` : "";
  }
  return (
    <button
      type="button"
      data-pile="draw"
      className={`card-back${shuffling ? " pile-riffle" : ""}`}
      disabled={disabled}
      aria-label={`Draw pile, ${count} cards`}
      onPointerDown={(event) => {
        if (event.button !== 0 || disabled) return;
        startY.current = event.clientY;
        pullRef.current = 0;
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // The pull still follows the pointer while it stays on the deck.
        }
      }}
      onPointerMove={(event) => {
        if (startY.current === null) return;
        const next = Math.max(0, Math.min(56, event.clientY - startY.current));
        pullRef.current = next;
        place(event.currentTarget, next);
      }}
      onPointerUp={(event) => {
        if (pullRef.current >= DRAW_PULL_PX) {
          skipClick.current = true;
          buzz();
          onClick();
        }
        startY.current = null;
        pullRef.current = 0;
        place(event.currentTarget, 0);
      }}
      onPointerCancel={(event) => {
        startY.current = null;
        pullRef.current = 0;
        place(event.currentTarget, 0);
      }}
      onClick={() => {
        if (skipClick.current) {
          skipClick.current = false;
          return;
        }
        onClick();
      }}
    >
      {art ? <img src="/cards/full/back.webp" alt="" draggable={false} onError={() => setArt(false)} /> : null}
      <span className="card-back-count display text-center text-sm leading-tight">
        {count}
        <br />
        left
      </span>
    </button>
  );
}

function ReactionBar({
  narrow,
  seconds,
  nopeCardId,
  passed,
  busy,
  onNope,
  onPass,
}: {
  narrow: boolean;
  seconds: number;
  nopeCardId: string | null;
  passed: boolean;
  busy: boolean;
  onNope: (cardId: string) => void;
  onPass: () => void;
}) {
  const bar = (
    <div className="reaction-bar">
      <p className="reaction-time">{seconds}s to answer</p>
      {nopeCardId ? (
        <Button type="button" variant="nope" size="lg" disabled={busy} onClick={() => onNope(nopeCardId)}>
          Nope
        </Button>
      ) : null}
      {passed ? <p className="text-sm font-bold">You passed. Waiting on the others.</p> : (
        <Button type="button" variant="sand" disabled={busy} onClick={onPass}>
          End wait
        </Button>
      )}
    </div>
  );
  if (narrow) return createPortal(bar, document.body);
  return bar;
}

interface CardPress {
  pointerId: number;
  card: Card;
  x: number;
  y: number;
  dragged: boolean;
  zoomed: boolean;
  overPlay: boolean;
  overSeat: string | null;
  overCard: string | null;
  element: HTMLButtonElement;
  detach?: () => void;
}

interface CardDrag {
  card: Card;
  x: number;
  y: number;
  overPlay: boolean;
  overSeat: string | null;
  overCard: string | null;
  snapping?: boolean;
}

function Prompt({
  view,
  yourTurn,
  currentName,
  slam,
}: {
  view: PlayerView;
  yourTurn: boolean;
  currentName: string;
  slam: boolean;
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
        <p className={`nope-stamp stamp display inline-block -rotate-6 rounded-xl border-[3px] border-ink bg-kitten px-3 py-1${slam ? " nope-slam" : ""}`}>Nope?</p>
        <p className="mt-2 font-bold">{phase.summary}</p>
        {phase.passedIds.includes(view.you.id) ? <p className="text-sm font-bold">You passed. Waiting on the others.</p> : null}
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
        className="defuse-range"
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
