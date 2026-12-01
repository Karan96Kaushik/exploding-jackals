# Exploding Jackals

A browser table for the Exploding Kittens base game. Friends sign in, share a four-character code, and play with the real card names and the base-game rules. The product name is Exploding Jackals. The deck is still Exploding Kittens.

At a pub quiz night, Karan named the pub quiz team ~~Kitten and the Jackal~~… and then, “Kitten and the Ananya”.

## Architecture

```text
apps/web        React + Vite. Amplify Hosting serves the static build.
apps/api        One Lambda behind API Gateway HTTP API (AWS SAM).
packages/engine Pure rules. No I/O. Unit-tested.
supabase/       Postgres schema, RLS, and Realtime publication.
```

The Lambda is the only writer. It keeps the full deck order and every hand in `game_states`, which clients cannot select. Each browser reads:

- `game_public` for the table (counts, discard, whose turn, the Nope window)
- its own row in `game_private` for the hand and a See the Future peek

Row Level Security enforces that split. Realtime wakes the client, which refetches an authorized view. Hidden cards never ride along in another player’s payload.

Locally, without Docker, the API keeps the same state in memory and the page polls. That path exists so you can click through a game before Supabase is running. Set `DATA_STORE=supabase` when you want the real database.

## Rules the engine plays

Setup follows the base game. Exploding Kittens and Defuses come out first. Each player is dealt one Defuse, then seven more cards. With two or three players only two extra Defuses go back into the deck; the rest leave the game. With four or five, every extra Defuse goes back. Then `players - 1` Exploding Kittens are shuffled in. A random player starts.

- **Attack** on an ordinary turn makes the next player take 2 turns. If you are already working through Attack turns, the next player takes every turn you still owe, plus 2. Immediate re-attacks go 2, then 4, then 6. An Attack on the last of those turns passes that 1 remaining turn plus 2.
- **Skip** ends one turn. Two Skips end both turns of an Attack.
- **Defuse** secretly puts the kitten back anywhere. Index 0 is the top. That finishes the turn you just drew. Extra Attack turns still have to be taken. You may refuse the Defuse and explode.
- **Nope** stops any played card or combo, including another Nope. It cannot stop an Exploding Kitten or a Defuse. An odd number of Nopes cancels the action. Noped cards are discarded. The window is `NOPE_WINDOW_MS` (8 seconds unless you change it).
- **Favor** makes another player give you a card they choose.
- **Shuffle** shuffles the draw pile. **See the Future** shows the top three cards only to the player who played it.
- Matching **cat** pairs steal a random card. Three matching cats name a card. Five cards with different names let you take one card from the discard pile (not an Exploding Kitten).
- The last player who has not exploded wins. The host can rematch or return everyone to the den.

## Local demo (no Docker)

```bash
npm install
npm test
npm run dev
```

Open http://127.0.0.1:4177. Use **Open a demo lobby** or **Open a demo game**. The demo bar switches which seat you are looking through. The API listens on http://127.0.0.1:8787 with `DATA_STORE=memory` and `ALLOW_DEV_AUTH=true`.

`npm run seed` prints a demo payload if the API is already running (`--lobby` for a lobby).

## Local Supabase and Lambda

Install the [Supabase CLI](https://supabase.com/docs/guides/cli) and Docker, plus the [SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) when you want the Lambda runtime itself.

```bash
supabase start
supabase db reset
```

Inbucket (magic links) is http://127.0.0.1:54324. Copy the service role key from `supabase status` into `.env` (see `.env.example`):

```bash
DATA_STORE=supabase
ALLOW_DEV_AUTH=true
SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_SERVICE_ROLE_KEY=...
```

In `apps/web/.env.development`, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from `supabase status`. Anonymous sign-in and email magic links are enabled in `supabase/config.toml`.

Run the handlers in Node (same code SAM deploys):

```bash
npm run dev
```

Or build and invoke them through SAM, from `infra/`, after copying `env.json.example` to `env.json`:

```bash
npm run build -w @jackals/api
sam local start-api -p 8787 --env-vars env.json
```

Point `VITE_API_URL` at that port. With Supabase configured, the page subscribes to Realtime instead of polling.

## Deploy

Do this once per environment. No real secrets belong in the repo.

### 1. Supabase

Create a project. In Authentication, turn on anonymous sign-ins and email. Set the site URL to the Amplify URL and add it under redirect URLs.

Apply the schema:

```bash
supabase link --project-ref YOUR_REF
supabase db push
```

Or paste `supabase/migrations/20261130120000_init.sql` into the SQL editor.

You need the project URL and the anon key (browser). Store the service role key in SSM Parameter Store. The Lambda reads that parameter at runtime. Do not put the key in this template, a `VITE_` variable, or the repo.

### 2. Lambda

```bash
npm ci
npm run build -w @jackals/api
cd infra
sam deploy --guided
```

Parameters:

The function runtime is `nodejs22.x`. `supabase-js` 2.x needs the native WebSocket that Node 20 does not provide.

| Parameter | Value |
| --- | --- |
| `SupabaseUrl` | `https://YOUR_REF.supabase.co` |
| `SupabaseServiceRoleKeySsm` | SSM parameter name, default `/amplify/shared/d39wubvkwqyv0x/SupabaseServiceRoleKey`. This is the name, not the key. |
| `AllowedOrigin` | your Amplify origin, for example `https://main.xxxx.amplifyapp.com` |
| `NopeWindowMs` | `8000` |
| `AllowDevAuth` | `false` |

Note the `ApiUrl` output.

`sam local` is optional and needs Docker. The Node dev server is the same handler.

### 3. Amplify Hosting

Connect this repository. The Amplify app root is the **repository root**, not `apps/web`, because the build is an npm workspace. `amplify.yml` is already at the root.

Build environment variables (they are baked into the static bundle):

| Name | Value |
| --- | --- |
| `VITE_API_URL` | the SAM `ApiUrl` |
| `VITE_SUPABASE_URL` | Supabase URL |
| `VITE_SUPABASE_ANON_KEY` | anon key |
| `VITE_DEV_AUTH` | `false` |
| `VITE_CARD_ART` | unused. Full faces in the repo show on their own |

Add this rewrite so `/room/CODE` survives a refresh. Amplify console → Hosting → Rewrites and redirects:

```json
[
  {
    "source": "</^[^.]+$|\\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json|webp)$)([^.]+$)/>",
    "target": "/index.html",
    "status": "200",
    "condition": null
  }
]
```

Set `AllowedOrigin` on the Lambda to that exact Amplify origin and redeploy if you had used `*`.

## Environment variables

| Name | Where | Secret | Purpose |
| --- | --- | --- | --- |
| `VITE_API_URL` | Amplify / `apps/web/.env.development` | no | Lambda or local API |
| `VITE_SUPABASE_URL` | Amplify / web env | no | Supabase project |
| `VITE_SUPABASE_ANON_KEY` | Amplify / web env | public client key | Browser auth and Realtime |
| `VITE_DEV_AUTH` | Amplify / web env | no | `true` only for the local demo buttons |
| `VITE_CARD_ART` | Amplify / web env | no | Unused. `/cards/full` shows when the file loads; the placeholder SVG is the fallback |
| `DATA_STORE` | Lambda / API `.env` | no | `supabase` in production, `memory` for the demo |
| `SUPABASE_URL` | Lambda | no | Same project URL |
| `SUPABASE_SERVICE_ROLE_KEY_SSM` | Lambda | no | SSM parameter name. The function calls `ssm:GetParameter` with decryption. Production name is `/amplify/shared/d39wubvkwqyv0x/SupabaseServiceRoleKey`. |
| `SUPABASE_SERVICE_ROLE_KEY` | local API, or Lambda only when set | **yes** | Direct key. Wins over the SSM name. Never a CloudFormation parameter, a `VITE_` variable, or a committed value. |
| `ALLOWED_ORIGIN` | Lambda | no | CORS origin |
| `NOPE_WINDOW_MS` | Lambda | no | How long a Nope can be played |
| `ALLOW_DEV_AUTH` | Lambda | no | Must be `false` in production |
| `PORT` | local API | no | Default `8787` |

## Card art

Placeholder drawings are original stand-ins, not the printed card art.

```text
apps/web/public/cards/placeholder/{card-type}.svg
apps/web/public/cards/full/{card-type}.webp
```

Regenerate the placeholders with `node apps/web/scripts/placeholder-cards.mjs`. To use licensed files, add a webp per card type under `full/` and set `VITE_CARD_ART=full`. Names are listed in `apps/web/public/cards/REPLACE.txt`.

## Scripts

```bash
npm test          # engine rules + API flow
npm run typecheck
npm run lint
npm run build
npm run dev
```
