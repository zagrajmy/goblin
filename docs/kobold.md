# Team Kobold

Run one Node process for one private Discord channel and one organizer
identity. Everyone allowed in that channel can see the answers. Use a
dedicated channel whose membership matches the MCP data's audience.

## Local checks

With Node 22.19+:

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
```

Tests start a local Rivet Engine on loopback port 16429. The Discord events,
model responses and organizer MCP server are fixtures. No credentials needed.

## Run

Install **Kobold** (1586547614994927872) in the team server with the bot
scope. Grant View Channel, Read Message History and Send Messages only in
its channel. No privileged Message Content intent is needed for mentions.

Inject these into the server process, never into a VM or browser:

- `DISCORD_TOKEN`: Kobold's bot token, not the public key.
- `DISCORD_GUILD_ID`, `DISCORD_CHANNEL_ID`, `DISCORD_OPERATOR_IDS`: server,
  channel and comma-separated user IDs. Only these users may prompt or pause it.
- `RIVET_NAMESPACE`, `RIVET_TOKEN`: a private Rivet Cloud namespace and server
  token. Configure one external actor node for the namespace. The Discord
  gateway and actor node run together and share a process-local access key.
- `OPENAI_API_KEY`: a dedicated metered project key. Configure spend limits
  before launch. This does not use a personal ChatGPT subscription.
- `ZAGRAJMY_MCP_URL`: HTTPS organizer endpoint ending in `/mcp/organizer/`.
  `ZAGRAJMY_MCP_TOKEN`: organizer token for the selected sphere. Rotate before
  its 30-day expiry. Never use a maintainer token. The underlying token may
  permit writes; the bridge offers only explicitly selected reads.

Run `npm start` on an always-on server. Wait for `kobold.ready`, then ask
`@Kobold Jakie mamy wydarzenia?`. The actor keeps one conversation per
server/channel pair. Do not reuse the pair for another sphere. The Discord
tool can read authorized mentions among the last 25 channel messages.

`@Kobold pause` stops new questions, not a running turn. `@Kobold status`
checks the switch. `@Kobold resume` reopens it. These don't call the model.

Pi deduplicates submissions by Discord message ID. Discord nonces suppress
recent duplicate replies. A gateway crash can still lose an outbound reply.
There is no durable Discord outbox, subscription login or Executor access yet.

## Separate agentOS check

`npm run check:agentos` uses the Rivet credentials to create or wake
`my-vm` and run `echo hello`. It doesn't delete the VM or start Kobold.
