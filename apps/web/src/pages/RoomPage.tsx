import { Link, useNavigate, useParams } from "react-router-dom";
import { Lobby } from "@/components/Lobby.tsx";
import { Table } from "@/components/Table.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useAuth } from "@/lib/auth.tsx";
import { devAuthEnabled } from "@/lib/supabase.ts";
import { useRoom } from "@/lib/useRoom.ts";
import type { DemoSeat } from "@/lib/types.ts";

export function RoomPage() {
  const { code = "" } = useParams();
  const navigate = useNavigate();
  const auth = useAuth();
  const token = auth.session.status === "ready" ? auth.session.token : null;
  const room = useRoom(code, token);
  const roster = demoRoster(code);

  if (auth.session.status === "loading" || (token && room.loading)) {
    return <p className="display p-8 text-3xl">Shuffling the den…</p>;
  }
  if (!token) {
    return (
      <div className="mx-auto max-w-md p-8">
        <p className="font-extrabold">Sit down before you join this den.</p>
        <Link className="mt-3 inline-block font-extrabold text-rust underline" to="/">
          Back to the door
        </Link>
      </div>
    );
  }
  if (!room.view) {
    return (
      <div className="mx-auto max-w-md p-8">
        <p className="font-extrabold">{room.error ?? "That den is not here."}</p>
        <Button type="button" className="mt-4" onClick={() => void room.refresh()}>
          Try again
        </Button>
      </div>
    );
  }

  const demoBar =
    devAuthEnabled && roster ? (
      <div className="flex flex-wrap items-center gap-2 border-b-[3px] border-ink bg-sand/80 px-3 py-2 text-sm">
        <span className="font-extrabold">Demo seat</span>
        {roster.map((seat) => (
          <Button
            key={seat.userId}
            type="button"
            size="sm"
            variant={seat.userId === room.view?.you.id ? "default" : "sand"}
            onClick={() => auth.adopt(seat.token, { id: seat.userId, displayName: seat.displayName })}
          >
            {seat.displayName}
          </Button>
        ))}
      </div>
    ) : null;

  if (room.view.room.status === "lobby" || !room.view.game) {
    return (
      <>
        {demoBar}
        <Lobby
          view={room.view}
          busy={room.busy}
          error={room.error}
          onStart={() => void room.start()}
          onLeave={() =>
            void room.leave().then(() => {
              navigate("/");
            })
          }
        />
      </>
    );
  }

  return (
    <>
      {demoBar}
      <Table
        view={room.view}
        busy={room.busy}
        error={room.error}
        onAct={(action) => void room.act(action)}
        onRematch={() => void room.rematch()}
        onLobby={() => void room.backToLobby()}
      />
    </>
  );
}

function demoRoster(code: string): DemoSeat[] | null {
  const raw = sessionStorage.getItem(`jackals.demo.${code}`);
  if (!raw) return null;
  try {
    const seats = JSON.parse(raw) as DemoSeat[];
    return Array.isArray(seats) ? seats : null;
  } catch {
    return null;
  }
}
