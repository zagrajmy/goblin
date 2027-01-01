# Team Kobold

Run one Node process for one private Discord channel and one Zagrajmy identity.
Operators can change event data. Everyone allowed in that channel can see the
answers. Use a dedicated channel whose membership matches the MCP data's
audience.

## Local checks

With [mise](https://mise.jdx.dev):

```sh
mise install
aube install
aube run typecheck
aube test
```

Tests start a local Rivet Engine on loopback port 16429. The Discord events,
model responses and organizer MCP server are fixtures. No credentials needed.

## Configure an instance

Each Kobold instance serves one sphere, in one channel, with its own memory and
ChatGPT login. The first is **Kobold Admin**, for the Zagrajmy team.

Install **Kobold** (1586547614994927872) in the team server with the bot scope.
Grant View Channel, Read Message History and Send Messages only in its channel.
No privileged Message Content intent is needed for mentions.

Inject these into the server process, never into a VM or browser:

- `KOBOLD_INSTANCE`: `admin`. Names the actors, so changing it starts a new
  Kobold with no memory or login.
- `KOBOLD_ACCESS_KEY`: a secret of 32 or more characters, such as
  `openssl rand -hex 32`. Every actor call must carry it.
- `DISCORD_TOKEN`: Kobold's bot token, not the public key.
- `DISCORD_GUILD_ID`, `DISCORD_CHANNEL_ID`, `DISCORD_OPERATOR_IDS`: server,
  channel and comma-separated user IDs. Only these users may prompt or pause it.
- `RIVET_NAMESPACE`, `RIVET_TOKEN`: a private Rivet Cloud namespace and its
  secret (`sk_`) token.
- `ZAGRAJMY_MCP_URL`: `https://<sphere-domain>/mcp/organizer/` for one sphere, or
  `/mcp/` for all of them. `ZAGRAJMY_MCP_TOKEN`: matching token. Rotate before
  its 30-day expiry. Start Kobold Admin with an organizer token.

Kobold gets every tool the token can reach, including writes and deletes, with
no approval step. An organizer token writes to one event and can create events
in its sphere. A maintainer token has superuser reach over every sphere: any
operator can then change any of them from Discord.

## Run on Rivet Cloud

Actors and their data live in Rivet Cloud. This Node process hosts them and the
Discord gateway over outbound connections, so it needs no public port. Run
exactly one per bot, or each mention is answered twice.

Rivet refuses a node whose pool doesn't exist. Create `default` once per
namespace:

```sh
curl -X PUT "https://api.rivet.dev/pools/default?namespace=$RIVET_NAMESPACE" \
  -H "Authorization: Bearer $RIVET_TOKEN" \
  -H "Content-Type: application/json" -d '{}'
```

`PUT` replaces an existing pool's settings. Then run `aube start` and wait for
`kobold.ready`.

## Continue with ChatGPT

With Kobold running, sign in from a computer with a browser. Use the same
`KOBOLD_INSTANCE`, `KOBOLD_ACCESS_KEY`, `RIVET_NAMESPACE` and `RIVET_TOKEN`:

```sh
aube run chatgpt:login
```

Open the printed URL and approve ChatGPT plan usage. The browser returns to
`127.0.0.1:1455` on that computer, and the login goes to the instance's
`chatgpt` actor. Nothing is written to disk locally. The link expires after ten
minutes.

The actor refreshes the login and gives Kobold only the access token. The
refresh token is stored unencrypted in the actor's database, so anyone with
access to the Rivet namespace can read it. Every operator's questions count
against the plan that signed in. OpenAI asks remotely hosted apps to
[request access](https://openai.com/form/sign-in-with-chatgpt-interest/).

`aube run chatgpt:logout` removes the login. Revoke the grant in ChatGPT settings
to disconnect completely.

Set `OPENAI_API_KEY` to use a metered key instead. It always wins over the
ChatGPT login. `kobold.ready` logs which one is in use.

## Run locally

`aube run start:local` uses a Rivet Engine on loopback port 16428 instead of
Rivet Cloud. Sign in with `aube run chatgpt:login --local`. Stop other Kobold
processes using the same bot.

## Talk to Kobold

Ask `@Kobold Jakie mamy wydarzenia?`. The actor keeps one conversation per
instance and channel. Do not reuse the pair for another sphere. The Discord tool
can read authorized mentions among the last 25 channel messages.

`@Kobold pause` stops new questions, not a running turn. `@Kobold status` checks
the switch. `@Kobold resume` reopens it. These don't call the model.

Pi deduplicates submissions by Discord message ID. Discord nonces suppress
recent duplicate replies. A gateway crash can still lose an outbound reply.
There is no durable Discord outbox or Executor access yet.

## Separate agentOS check

`aube run check:agentos` uses the Rivet credentials to create or wake `my-vm` and
run `echo hello`. It doesn't delete the VM or start Kobold.
