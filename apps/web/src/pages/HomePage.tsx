import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AboutDialog } from "@/components/AboutDialog.tsx";
import { JackalMark, Logo } from "@/components/Logo.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { api } from "@/lib/api.ts";
import { useAuth } from "@/lib/auth.tsx";
import { devAuthEnabled, supabase } from "@/lib/supabase.ts";

export function HomePage() {
  const navigate = useNavigate();
  const auth = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setMessage(null);
    try {
      await work();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  }

  const ready = auth.session.status === "ready" ? auth.session : null;

  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col px-4 py-6">
      <header className="flex items-center justify-between">
        <Logo />
        <AboutDialog />
      </header>
      <main className="mt-8 grid flex-1 gap-6 md:grid-cols-[1.2fr_0.8fr] md:items-center">
        <section>
          <p className="text-sm font-extrabold uppercase tracking-wide text-rust">Pub rules. Real cards.</p>
          <h1 className="display mt-2 text-5xl leading-none md:text-6xl">Don’t draw the kitten.</h1>
          <p className="mt-4 max-w-md text-lg text-ink/80">
            Exploding Jackals is a table for the Exploding Kittens base game. Make a den, send the code, and hope the
            next card is not the loud one.
          </p>
          <div className="mt-6 hidden md:block">
            <JackalMark className="size-28" />
          </div>
        </section>
        <section className="table-cloth space-y-4 p-5">
          {auth.session.status === "loading" ? <p className="font-bold">Sniffing around…</p> : null}
          {!ready ? (
            <>
              <label className="block text-sm font-extrabold" htmlFor="name">
                What should the pack call you?
              </label>
              <Input id="name" value={name} maxLength={20} placeholder="Karan" onChange={(event) => setName(event.target.value)} />
              <Button type="button" className="w-full" disabled={busy || name.trim().length === 0} onClick={() => void run(() => auth.guest(name.trim()))}>
                Sit down
              </Button>
              {supabase ? (
                <form
                  className="space-y-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void run(async () => {
                      await auth.sendMagicLink(email.trim());
                      setMessage("Check your email for the sign-in link. Local Supabase drops it in Inbucket at http://127.0.0.1:54324.");
                    });
                  }}
                >
                  <label className="block text-sm font-extrabold" htmlFor="email">
                    Or email a magic link
                  </label>
                  <Input id="email" type="email" required value={email} placeholder="you@example.com" onChange={(event) => setEmail(event.target.value)} />
                  <Button type="submit" variant="sand" className="w-full" disabled={busy}>
                    Send the link
                  </Button>
                </form>
              ) : null}
            </>
          ) : (
            <>
              <p className="font-extrabold">You’re in as {ready.user.displayName}.</p>
              <Button
                type="button"
                className="w-full"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const { view } = await api.createRoom(ready.token);
                    navigate(`/room/${view.room.code}`);
                  })
                }
              >
                Open a den
              </Button>
              <Button type="button" variant="sand" className="w-full" disabled={busy} onClick={() => navigate("/computer")}>
                Play with computer
              </Button>
              <form
                className="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    const { view } = await api.join(ready.token, code);
                    navigate(`/room/${view.room.code}`);
                  });
                }}
              >
                <Input value={code} placeholder="Code" aria-label="Room code" maxLength={4} onChange={(event) => setCode(event.target.value.toUpperCase())} />
                <Button type="submit" variant="sand" disabled={busy || code.trim().length < 4}>
                  Join
                </Button>
              </form>
              <Button type="button" variant="ghost" onClick={() => void auth.signOut()}>
                Step away
              </Button>
            </>
          )}
          {devAuthEnabled ? (
            <div className="flex flex-col gap-2 border-t-2 border-dashed border-ink/30 pt-3">
              <p className="text-xs font-extrabold uppercase tracking-wide text-ink/60">Local demo</p>
              <Button
                type="button"
                variant="sand"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const seeded = await api.seed("lobby");
                    const host = seeded.seats[0];
                    if (!host) return;
                    sessionStorage.setItem(`jackals.demo.${seeded.code}`, JSON.stringify(seeded.seats));
                    auth.adopt(host.token, { id: host.userId, displayName: host.displayName });
                    navigate(`/room/${seeded.code}`);
                  })
                }
              >
                Open a demo lobby
              </Button>
              <Button
                type="button"
                variant="sand"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const seeded = await api.seed("game");
                    const host = seeded.seats[0];
                    if (!host) return;
                    sessionStorage.setItem(`jackals.demo.${seeded.code}`, JSON.stringify(seeded.seats));
                    auth.adopt(host.token, { id: host.userId, displayName: host.displayName });
                    navigate(`/room/${seeded.code}`);
                  })
                }
              >
                Open a demo game
              </Button>
            </div>
          ) : null}
          {message ? <p className="text-sm font-bold">{message}</p> : null}
        </section>
      </main>
    </div>
  );
}
