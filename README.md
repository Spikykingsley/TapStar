# TapStar

TapStar is a Telegram mini app built with TanStack Start, React, TypeScript, and Supabase.

## Supabase

The project is configured for the separate TapStar Supabase project:

- Project ref: `ynyseditkbosctgfkkwe`
- URL: `https://ynyseditkbosctgfkkwe.supabase.co`

The database schema migrations are in `supabase/migrations/`. Never put the Supabase service-role key or Telegram bot token in a `VITE_*` variable or commit them to Git.

## Local development

Requires Node.js 22 or later and a package manager that supports `bun.lock`.

```sh
npm install
npm run dev
```

For a production build, set `VITE_APP_URL` to the real public HTTPS app URL, then run:

```sh
npm run build
```

## Cloudflare deployment

This app uses the Nitro Cloudflare target supplied by `@lovable.dev/vite-tanstack-config`. Deploy it as a Cloudflare Workers app using the generated Nitro output, not as a plain static-only Pages upload. Connect the GitHub repository to Cloudflare Workers Builds and use the build command `npm run build`. Confirm the generated output directory in the build log before setting a custom output path.

Configure these variables/secrets in the Cloudflare Worker settings:

| Variable | Type | Purpose |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | variable | Browser Supabase URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | variable | Browser Supabase publishable key |
| `SUPABASE_URL` | variable | Server Supabase URL |
| `SUPABASE_PUBLISHABLE_KEY` | variable | Server auth key |
| `VITE_APP_URL` | variable | Real public HTTPS app URL |
| `VITE_TONCONNECT_MANIFEST_URL` | variable | TON Connect manifest URL |
| `APP_URL` | variable | Real public HTTPS app URL |
| `PUBLIC_APP_URL` | variable | Real public HTTPS app URL |
| `SUPABASE_SERVICE_ROLE_KEY` | secret | Server-only Supabase service role key |
| `TELEGRAM_BOT_TOKEN` | secret | Server-only Telegram bot token |

After Cloudflare assigns the production URL, update the URL variables and redeploy so the TON Connect manifest points to the real app domain. The AI admin route also depends on the Lovable AI Gateway package and may need its provider credentials configured for non-Lovable hosting.


## Deploy to Cloudflare Workers

1. In Cloudflare, open **Workers & Pages** and create a Worker using **Connect to Git**.
2. Select the GitHub repository `Spikykingsley/Fofoe` and branch `main`.
3. Use the following build settings:
   - Build command: `bun run build`
   - Deploy command: `npx nitro deploy --prebuilt`.
   - Root directory: `/`
4. Add the variables listed in `.env.example` and the server-only secrets listed in this README. Do not expose `SUPABASE_SERVICE_ROLE_KEY` or `TELEGRAM_BOT_TOKEN) as `VITE_*` variables.
5. Deploy once to receive the Worker URL. Then set `APP_URL`, `PUBLIC_APP_URL`, `VITE_APP_URL`, and `VITE_TONCONNECT_MANIFEST_URL` to that exact HTTPS URL (the manifest URL ends in `/tonconnect-manifest.json`) and redeploy.

The repository includes a GitHub Actions build check. A successful extraction job only confirms the archive was unpacked; the build check must also pass before treating the app as production-ready. The AI admin feature may require separate Lovable AI Gateway credentials on Cloudflare.

## TapStar Casino (`/casino`)

TapStar Casino is a second space like Perfect Spin, opened by its own Telegram bot. It has its own players, coin balance, TON top-ups (Buy coins) and TON withdrawals, managed in **Admin → Casino**. Games: Roulette, Slots, Hi-Lo, Casino Dice and Card Pick.

1. Run `supabase/migrations/20261229150000_casino.sql` once in Supabase → SQL Editor.
2. Create a bot in BotFather and set its Mini App URL to `https://<your-app>/casino` (Admin → Casino shows the exact link).
3. In Admin → Casino, enter the bot ID (the number before ":" in its token) and its username, the TON wallet for top-ups, and the coin rates.
4. Optional server secret `CASINO_BOT_TOKEN`: lets the Casino bot check channel tasks, message players and post payout proofs. `TONCENTER_API_KEY` is shared with Spin.

Player invite links: `https://t.me/<CasinoBotUsername>?startapp=ref_<player id>`.

## TapStar Arcade (`/arcade`)

TapStar Arcade is a third space like Perfect Spin and Casino, opened by its own Telegram bot, with its own players, coins, TON top-ups (Buy coins) and TON withdrawals, managed in **Admin → Arcade**. Games are skill games: Stack Tower, Fruit Slice, Flappy Ninja, 2048 and Snake. Coins come from the score (coins per point, capped per game). Challenge lets players put in coins and win them times the multiplier by reaching a target score. Each game has a weekly leaderboard (Monday–Sunday) with coin prizes the admin pays from Admin → Arcade.

1. Run `supabase/migrations/20261229190000_arcade.sql` once in Supabase → SQL Editor.
2. Create a bot in BotFather and set its Mini App URL to `https://<your-app>/arcade` (Admin → Arcade shows the exact link).
3. In Admin → Arcade, enter the bot ID and username, the TON wallet for top-ups, and the coin rates.
4. Optional server secret `ARCADE_BOT_TOKEN`: lets the Arcade bot check channel tasks, message players and post payout proofs.

Scores are played on the phone and checked by the server (one game at a time, highest believable score, fastest believable scoring speed). A skilled cheater could still send a fake score below those limits, so keep the per-game coin cap and prizes sensible.

Player invite links: `https://t.me/<ArcadeBotUsername>?startapp=ref_<player id>`.

## Lucky Pilot (`/aviator`)

Lucky Pilot is an Aviator-style crash game space like Perfect Spin, Casino and Arcade, opened by its own Telegram bot, with its own players, coins, TON top-ups and TON withdrawals, managed in **Admin → Aviator**. Rounds run on their own: a betting countdown, then the plane takes off and the multiplier climbs until it crashes. Players can place two bets per round, cash out by hand or automatically, and check each round's crash point (provably fair: HMAC-SHA256 of the round seed).

1. Run `supabase/migrations/20261231010000_aviator.sql` once in the Supabase SQL Editor.
2. Create a bot in BotFather and set its Mini App URL to `https://<your-app>/aviator` (Admin → Aviator shows the exact link).
3. In Admin → Aviator, enter the bot ID and username, the TON wallet for top-ups, and the coin rates.
4. Optional: set `AVIATOR_BOT_ID` as a server variable instead of entering the bot ID in Admin.


## Lucky Pilot Predictor (admins only)

An admin-only Mini App at `/predictor` that shows the stop point of the round in the air and of the next 5 or 10 rounds.
Rounds are made ahead of time in `aviator_round_queue`, so the numbers are exact. Only Telegram accounts in the `admins` table can open it.

1. Run `supabase/migrations/20261231100000_aviator_predictor.sql` after the Lucky Pilot migration.
2. Create a bot in @BotFather, set its menu button URL to `https://<app>/predictor`.
3. Put the number before the ":" of its token in **Admin → Aviator → Predictor bot ID** (or the `PREDICTOR_BOT_ID` env var). No token is needed.

Don't share the predictions or use them to bet: that cheats your players.
