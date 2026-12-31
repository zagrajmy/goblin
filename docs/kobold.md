# Team Kobold

Run one Node process for one private Discord channel and one Zagrajmy identity.
Operators can change event data. Everyone allowed in that channel can see the
answers. Use a dedicated channel whose membership matches the MCP data's
audience.

## Local checks

With Node 22.19+:

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
```

Tests start a local Rivet Engine on loopback port 16429. The Discord events,
model responses and organizer MCP server are fixtures. No credentials needed.

## Personal mode: Continue with ChatGPT

Run this on your own machine with one Discord operator and a private channel.
Don't share a personal plan with a team. For remotely hosted apps,
[request access from OpenAI](https://openai.com/form/sign-in-with-chatgpt-interest/).
This mode uses Pi on a local Rivet Engine, not an agentOS VM.

Configure Discord and the organizer MCP as below. Use your own Discord user ID,
not the bot ID. Stop other Kobold instances using the same bot.

```sh
export DISCORD_OPERATOR_IDS=your_numeric_discord_user_id
unset OPENAI_API_KEY RIVET_ENDPOINT RIVET_NAMESPACE RIVET_TOKEN
npm run chatgpt:login
npm run start:personal
```

Open the printed URL in a browser on the same host and approve ChatGPT plan
usage. Pi handles the callback at `127.0.0.1:1455`. For a headless self-hosted
machine, forward that port over SSH before login. Never post the callback URL or
any token in Discord. The link expires after ten minutes.

The local engine listens on loopback port 16428. Keep the host ID and operator
credentials in `~/.config/zagrajmy/kobold/` private. Pi refreshes tokens
automatically; only the access token reaches the model client. Run
`npm run chatgpt:logout` with the same operator ID to remove the local login.
Revoke the grant in ChatGPT settings to disconnect completely.

## Team mode: metered API key

Install **Kobold** (1586547614994927872) in the team server with the bot scope.
Grant View Channel, Read Message History and Send Messages only in its channel.
No privileged Message Content intent is needed for mentions.

Inject these into the server process, never into a VM or browser:

- `DISCORD_TOKEN`: Kobold's bot token, not the public key.
- `DISCORD_GUILD_ID`, `DISCORD_CHANNEL_ID`, `DISCORD_OPERATOR_IDS`: server,
  channel and comma-separated user IDs. Only these users may prompt or pause it.
- `RIVET_NAMESPACE`, `RIVET_TOKEN`: a private Rivet Cloud namespace and server
  token. Configure one external actor node for the namespace. The Discord
  gateway and actor node run together and share a process-local access key.
- `OPENAI_API_KEY`: a dedicated metered project key. Configure spend limits
  before launch. This does not use a personal ChatGPT subscription.
- `ZAGRAJMY_MCP_URL`: HTTPS endpoint. Use `/mcp/organizer/` for one sphere, or
  `/mcp/` for all of them. `ZAGRAJMY_MCP_TOKEN`: matching token. Rotate before
  its 30-day expiry.

Kobold gets every tool the token can reach, including writes and deletes, with
no approval step. An organizer token writes to one event and can create events
in its sphere. A maintainer token has superuser reach over every sphere: any
operator can then change any of them from Discord.

Run `npm start` on an always-on server. Wait for `kobold.ready`, then ask
`@Kobold Jakie mamy wydarzenia?`. The actor keeps one conversation per
server/channel pair. Do not reuse the pair for another sphere. The Discord tool
can read authorized mentions among the last 25 channel messages.

`@Kobold pause` stops new questions, not a running turn. `@Kobold status` checks
the switch. `@Kobold resume` reopens it. These don't call the model.

Pi deduplicates submissions by Discord message ID. Discord nonces suppress
recent duplicate replies. A gateway crash can still lose an outbound reply.
There is no durable Discord outbox or Executor access yet.

## Separate agentOS check

`npm run check:agentos` uses the Rivet credentials to create or wake `my-vm` and
run `echo hello`. It doesn't delete the VM or start Kobold.
