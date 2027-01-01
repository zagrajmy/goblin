# Agent employees: Kobold and Goblin

Decision record for the always-on agent employees. The living plan (richer,
continuously updated, RPG-flavored) is a shared Claude artifact; this file is
the engineering summary the repo can hold us to. The first [team Kobold](kobold.md) implements a subset of this plan.

## Decisions

**Platform: Pi Durable on Rivet Actors.** Each agent instance is one Rivet
Actor running Pi through [Pi Durable](https://rivet.dev/agents/docs/pi/)
(`pi()` from `@rivet-dev/pi`, over
`@earendil-works/pi-durable`). Every step — model call, tool call, task
phase — is checkpointed to the actor's SQLite before the next begins, so a
crash, an OOM or a deploy resumes the run instead of losing it. Idle actors
sleep. Coding tools (read, write, edit, bash) run in a sandbox attached to
the actor; Rivet Containers stay disposable tools, never residences. Chosen
over Cloudflare's agent stack and over managed agents for ownership: we own
the harness, the state, and the exit path, and we coast on free tiers while
Zagrajmy makes no money.

**Two agents.** *Kobold* does everything except coding and is the one that
may someday be exposed to event organizers (through organizer-scoped MCP
tokens). *Goblin* codes, is team-only, and is effectively a superset of
Kobold. Neither acts as a human: Goblin acts on GitHub as a GitHub App, not
a user account (a previous bot user got banned; Apps are the sanctioned
identity), and on Zagrajmy as its own service superuser, not as a person's
account.

**Harness: Pi, both agents.** The only Zagrajmy tool surface is the Zagrajmy
MCP server
([mcp.md](https://github.com/zagrajmy/ludamus/blob/main/docs/agents/mcp.md))
consumed through a thin discovery-based client — one Pi tool per MCP tool,
registered at startup (`extensions/goblin-zagrajmy/`). No native-tool
mirrors, no codemode layer: one surface, growth happens server-side. What
Pi Durable on Rivet changes about that:

- Extensions are `defineExtension` registries of `defineTool`s, not Pi CLI
  extension files. The Zagrajmy bridge uses Pi Durable's registry.
- Every tool declares whether it is safe to replay after a crash. A
  Zagrajmy MCP tool is replay-unsafe unless the server marks it read-only or
  idempotent, so a crash mid-write reports "interrupted" instead of writing
  twice.
- Pi Durable loads no skills and no `AGENTS.md`, so house context —
  `CLAUDE.md`, the glimpse rules, the Polish glossary — is supplied to the
  agent explicitly.
- It is beta and roll-forward only: versions are pinned, and an actor's
  SQLite is backed up before any upgrade.

**Access.** Each Discord channel is a separate Kobold with its own actor, tools
and Zagrajmy token. The team is obeyed everywhere. A channel can also obey
Discord roles, such as a convention's organizers, but only with an organizer
token. Zagrajmy checks the token on every call. The bridge exposes every tool
that token can reach. With an organizer token, a person approves each write in
Discord first. No separate authorization actor. Each
actor owns its pause switch. Keep credentials out of prompts and guest VMs.

Connect third-party services through Executor when Goblin needs them.
Verify connection isolation before granting access. Never share Goblin's
credentials with Kobold or proxy Zagrajmy's per-event tokens through Executor.

**Humans as MCP.** *Divine Intervention* (Fleshling): a real Discord DM to
Piotr or Radek, reserved for blocking-and-important calls, with GitHub
@mention as fallback. *Simulacrum*: distilled personas demoted to
disagreement skills (`/where-would-piotr-disagree`) with an apprenticeship
path — a persona graduates per-domain when its predicted disagreements match
the human's actual ones ≥95% over 20+ samples.

**Verification tiers.**

- *Trial I* — in-sandbox fail-fast checks (not load-bearing).
- *Trial II* — the pre-review gauntlet: `mise run verify` (hk lint, pytest
  on SQLite, Playwright e2e), runnable anywhere via ludamus's
  `docker/verification.Dockerfile`.
- *Trial III* — the real CI on GitHub.
- *Torment Nexus* — repeated `/thermo-nuclear-code-quality-review` rounds by
  a fresh-context reviewer until approval; round cap 5; frontier models
  only (a weak reviewer's approval is worse than none); final round adds an
  outsider lens; at spend cap it stops rather than degrades. The review
  lands as one PR comment with expandable `<details>` sections per round.
- CodeRabbit stays installed as the outer gate; PostHog watches after
  deploy.

**Merge tiers.** Routine PRs (Nexus-approved, CI green, migration-free, no
guarded paths) auto-merge with a Discord notice, a post-deploy PostHog
watch, and auto-revert. *Important* PRs — migrations, auth/authz (MCP
tokens included), consent/privacy, settings/CSP, CI/deploy, dependency
changes, or anything that took the Nexus >2 rounds — wait for a human.
Default is important.

**Staging remote.** Agents iterate against a staging git remote; GitHub
sees conclusions, not process.

**Battlemap: the operator surface.** A successor to Zagrajmy's Django Admin,
where operators run the platform and its agents. A Bun and Vite app built
with the Cloudflare Vite plugin, explicitly not Django.

**Memory: not OptChat.** OptChat's compressed-tree chat memory was
considered and is not used for either agent.

**Auth & spend.** Kobold runs on a ChatGPT plan through *Continue with
ChatGPT*. One `chatgpt` actor owns the login and its refresh token. A metered API key is the alternative. Limit spend before using one.

## Where things live

This repository, `zagrajmy/goblin`, holds the agents' own code and policy:

- `extensions/goblin-zagrajmy/` — Zagrajmy MCP bridge.
- `server/` — Discord gateway, Kobold actor and hosted agentOS check.

[zagrajmy/ludamus](https://github.com/zagrajmy/ludamus) keeps everything
that describes or verifies ludamus itself:

- `docker/verification.Dockerfile` + `mise run verify` — Trial II.
- PostHog Prologue: consent-gated analytics (`src/prologue.ts`), masked
  session replay (`data-ph-mask`), guarded source-map upload in the deploy.
- The Zagrajmy MCP server and its docs.

## Still open

- **pgbot.** A direct read-only database connection goes around the
  only-through-MCP rule. Either ratify a diagnostics exception, or expose
  its findings through a maintainer MCP tool.
- **Simulacrum graduation.** Graduating a persona needs an auditor
  exception, because the auditor refuses any action justified by simulated
  opinion alone.
- **Effect and Alchemy.** Alchemy now deploys Parley (ludamus #1481), with
  Effect confined to its stack file. Alchemy has no Rivet provider, so for
  the agents it can manage only what surrounds them: secrets, DNS, GitHub
  configuration. Whether the agents' own TypeScript adopts Effect is
  undecided. Alchemy's Vite resource replaces the Cloudflare Vite plugin,
  so deploying the Battlemap with it means either giving up that plugin or
  handing Alchemy a prebuilt bundle.
