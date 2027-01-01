# Kobold

One process serves several private Discord channels. Each channel is its own
Kobold, with its own people, Zagrajmy token, tools and memory. Everyone who can
see a channel can read the answers, so match its membership to what the token
can reach.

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
Stop a local Kobold first: Rivet Engines on one machine share storage, and the
second one hangs.

## Configure channels

Install **Kobold** (1586547614994927872) in the server with the bot scope. Grant
View Channel, Read Message History, Send Messages and Attach Files only in its channels. No
privileged intent is needed.

Who may talk to Kobold lives in `kobold.json`. Git ignores it and tracks
`kobold.json.age`, encrypted to the SSH keys in `kobold.recipients`:

```sh
mise run config:decrypt # overwrites kobold.json
mise run config:encrypt # after editing it, then commit kobold.json.age
```

Decrypting uses `~/.ssh/id_ed25519`, or the key `KOBOLD_SSH_KEY` points to. To
add someone, add their public key and encrypt again. Removing a key doesn't hide
versions already in Git history, so never put tokens in this file. A server gets
the decrypted file through `KOBOLD_CONFIG`.

`kobold.example.json` shows the format:

- `guild`: the Discord server.
- `team`: user IDs that Kobold obeys in every channel.
- `channels[].id`: names the Kobold, so `admin` is Kobold Admin. Changing it
  starts a new one with no memory.
- `channels[].channel`: the Discord channel.
- `channels[].mcp`: `https://<sphere-domain>/mcp/organizer/` for one sphere, or
  `/mcp/` for all of them.
- `channels[].roles`, `channels[].users`: role and user IDs to obey here besides
  the team.

Use a role for convention organizers. Discord sends the author's roles with each
message, so adding or removing the role applies to their next message. Anyone
who can assign that role can grant access. Don't use the `discord_username` from
a Zagrajmy profile as proof: people type it in themselves.

Inject these into the server process, never into a VM or browser:

- `KOBOLD_ACCESS_KEY`: a secret of 32 or more characters, such as
  `openssl rand -hex 32`. Every actor call must carry it.
- `DISCORD_TOKEN`: Kobold's bot token, not the public key.
- `RIVET_NAMESPACE`, `RIVET_TOKEN`: a private Rivet Cloud namespace and its
  secret (`sk_`) token.
- `ZAGRAJMY_MCP_TOKEN_<ID>`: one token per channel, such as
  `ZAGRAJMY_MCP_TOKEN_ADMIN`. Dashes in the ID become underscores. Tokens expire
  after 30 days. Restart Kobold after replacing one.

An organizer token writes to one event, can create events and can change its
sphere's settings. Kobold posts each of those changes with its exact arguments
and waits up to ten minutes for someone it obeys there to press Approve, as one
manager can save a change in the panel. Long changes come as an attached file.
Only `get_` and `list_` tools skip this. Arguments can hold bare IDs, so check
what an ID points to before approving. A restart drops waiting changes.
Organizer tokens can't delete events. That takes the managers' vote in the event
settings.

A maintainer token has superuser reach over every sphere and its changes run
without approval. Kobold refuses to start if a `/mcp/` channel lists `roles` or
`users`.

If Zagrajmy is unreachable at startup, that channel still answers `status`,
`pause` and `resume`, but takes no questions until a restart.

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

One login serves every channel. With Kobold running, sign in from a computer
with a browser. Use the same `KOBOLD_ACCESS_KEY`, `RIVET_NAMESPACE` and
`RIVET_TOKEN`:

```sh
aube run chatgpt:login
```

Open the printed URL and approve ChatGPT plan usage. The browser returns to
`127.0.0.1:1455` on that computer, and the login goes to the
`chatgpt` actor. Nothing is written to disk locally. The link expires after ten
minutes.

The actor refreshes the login and gives Kobold only the access token. The
refresh token is stored unencrypted in the actor's database, so anyone with
access to the Rivet namespace can read it. Every channel's questions, organizers'
included, count against the plan that signed in. OpenAI asks remotely hosted apps to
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

Ask `@kobold Jakie mamy wydarzenia?`. Each channel keeps one conversation. While
Kobold works on a request, it turns others in that channel away. It can read the
requests addressed to it among the last 25 channel messages.

`@kobold pause` stops new questions in that channel, not a
running turn. `@kobold status` checks
the switch. `@kobold resume` reopens it. These don't call the model.

Pi deduplicates submissions by Discord message ID. Discord nonces suppress
recent duplicate replies. A gateway crash can still lose an outbound reply.
There is no durable Discord outbox or Executor access yet.

## Separate agentOS check

`aube run check:agentos` uses the Rivet credentials to create or wake `my-vm` and
run `echo hello`. It doesn't delete the VM or start Kobold.
