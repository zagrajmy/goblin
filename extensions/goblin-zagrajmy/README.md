# Zagrajmy for Pi Durable

The organizer bridge discovers tools at startup and exposes only the event
reads listed in `src/bridge.ts`. New MCP tools stay unavailable until reviewed.
Credentials are read per call. Interrupted calls are not replayed.

Run `npm test` from the repository root.
