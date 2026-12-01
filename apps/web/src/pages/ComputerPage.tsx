import {
  applyCommand,
  chooseBotAction,
  COMPUTER_ID,
  COMPUTER_NAME,
  createGame,
  mulberry32,
  projectPrivate,
  projectPublic,
  RuleError,
  type EngineCommand,
  type GameState,
} from "@jackals/engine";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Table } from "@/components/Table.tsx";
import type { ClientAction } from "@/lib/api.ts";
import { useAuth } from "@/lib/auth.tsx";
import type { PlayerView } from "@/lib/types.ts";

const NOPE_MS = 8_000;

export function ComputerPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const ready = auth.session.status === "ready" ? auth.session : null;
  const humanId = ready?.user.id ?? "";
  const humanName = ready?.user.displayName || "You";
  const rngRef = useRef(mulberry32(1));
  const stateRef = useRef<GameState | null>(null);
  const [state, setState] = useState<GameState | null>(null);
  const [anchor, setAnchor] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!humanId) return;
    const rng = mulberry32(Date.now() % 2147483647);
    rngRef.current = rng;
    const next = createGame(
      [
        { id: humanId, name: humanName },
        { id: COMPUTER_ID, name: COMPUTER_NAME },
      ],
      rng,
    );
    stateRef.current = next;
    setAnchor(Date.now());
    setError(null);
    setState(next);
  }, [humanId, humanName]);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const hook = window as Window & { __jackalsForce?: (change: (state: GameState) => void) => void };
    hook.__jackalsForce = (change) => {
      const current = stateRef.current;
      if (!current) return;
      const next = structuredClone(current);
      change(next);
      stateRef.current = next;
      setAnchor(Date.now());
      setState(next);
    };
    return () => {
      delete hook.__jackalsForce;
    };
  }, []);

  const nopeDeadline = state?.phase.type === "nope" ? state.phase.deadlineMs : null;
  useEffect(() => {
    if (nopeDeadline === null) return;
    const id = window.setInterval(() => setAnchor(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [nopeDeadline]);

  useEffect(() => {
    if (!state) return;
    const preview = chooseBotAction(state, COMPUTER_ID, {
      nowMs: Date.now(),
      nopeWindowMs: NOPE_MS,
      rng: () => 0.9,
      answerNope: state.phase.type === "nope",
    });
    if (!preview) return;
    const delay = preview.type === "nope" ? 700 : 450;
    const id = window.setTimeout(() => {
      const current = stateRef.current;
      if (!current) return;
      const command = chooseBotAction(current, COMPUTER_ID, {
        nowMs: Date.now(),
        nopeWindowMs: NOPE_MS,
        rng: rngRef.current,
        answerNope: current.phase.type === "nope",
      });
      if (!command) return;
      try {
        const next = applyCommand(current, command, rngRef.current);
        stateRef.current = next;
        setAnchor(Date.now());
        setError(null);
        setState(next);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "The computer got stuck.");
      }
    }, delay);
    return () => window.clearTimeout(id);
  }, [state]);

  const onAct = useCallback(
    (action: ClientAction) => {
      const current = stateRef.current;
      if (!current || !humanId) return;
      try {
        const next = applyCommand(current, toEngine(humanId, action, Date.now()), rngRef.current);
        stateRef.current = next;
        setAnchor(Date.now());
        setError(null);
        setState(next);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "That move is not allowed.");
      }
    },
    [humanId],
  );

  const view = useMemo(
    () => (state && humanId ? toView(state, humanId, humanName, anchor) : null),
    [anchor, humanId, humanName, state],
  );

  if (auth.session.status === "loading" || (ready && !view)) {
    return <p className="display p-8 text-3xl">Shuffling the den…</p>;
  }
  if (!ready || !view) {
    return (
      <div className="mx-auto max-w-md p-8">
        <p className="font-extrabold">Sit down, then play the computer.</p>
        <Link className="mt-3 inline-block font-extrabold text-rust underline" to="/">
          Back to the door
        </Link>
      </div>
    );
  }

  return (
    <Table
      view={view}
      busy={false}
      error={error}
      note="You and the computer. This game stays in the browser."
      onAct={onAct}
      onRematch={() => {
        const rng = mulberry32(Date.now() % 2147483647);
        rngRef.current = rng;
        const next = createGame(
          [
            { id: humanId, name: humanName },
            { id: COMPUTER_ID, name: COMPUTER_NAME },
          ],
          rng,
        );
        stateRef.current = next;
        setAnchor(Date.now());
        setError(null);
        setState(next);
      }}
      onLobby={() => navigate("/")}
    />
  );
}

function toView(state: GameState, humanId: string, humanName: string, serverNow: number): PlayerView {
  return {
    you: { id: humanId, displayName: humanName },
    room: {
      id: "computer",
      code: "CPU",
      status: state.phase.type === "game_over" ? "finished" : "playing",
      hostId: humanId,
      version: state.seq,
      seats: state.players.map((player, index) => ({
        userId: player.id,
        displayName: player.name,
        seat: index,
      })),
    },
    game: {
      public: projectPublic(state),
      private: projectPrivate(state, humanId),
    },
    serverNow,
  };
}

function toEngine(playerId: string, action: ClientAction, nowMs: number): EngineCommand {
  switch (action.type) {
    case "play":
      return {
        type: "play",
        playerId,
        cardIds: action.cardIds ?? [],
        targetId: action.targetId,
        namedCard: action.namedCard,
        nowMs,
        nopeWindowMs: NOPE_MS,
      };
    case "draw":
      return { type: "draw", playerId };
    case "nope":
      if (!action.cardId) throw new RuleError("Choose a Nope.");
      return { type: "nope", playerId, cardId: action.cardId, nowMs, nopeWindowMs: NOPE_MS };
    case "pass_nope":
      return { type: "pass_nope", playerId, nowMs };
    case "resolve":
      return { type: "resolve_nope", nowMs };
    case "give":
      if (!action.cardId) throw new RuleError("Choose a card to give.");
      return { type: "give", playerId, cardId: action.cardId };
    case "defuse":
      if (!action.cardId || action.insertIndex === undefined) throw new RuleError("Choose a Defuse and where the kitten goes.");
      return { type: "defuse", playerId, defuseCardId: action.cardId, insertIndex: action.insertIndex };
    case "decline_defuse":
      return { type: "decline_defuse", playerId };
    case "pick_discard":
      if (!action.cardId) throw new RuleError("Choose a card from the discard pile.");
      return { type: "pick_discard", playerId, cardId: action.cardId };
    default: {
      const unreachable: never = action.type;
      throw new RuleError(`Unknown action: ${String(unreachable)}`);
    }
  }
}
