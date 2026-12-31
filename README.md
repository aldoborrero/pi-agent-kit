<div align="center">
  <img src="assets/banner.svg" alt="pi-agent-kit — extensions, themes, agents and prompt templates for the Pi coding agent" width="100%">

  [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
  [![npm publish](https://github.com/aldoborrero/pi-agent-kit/actions/workflows/npm-publish.yml/badge.svg)](https://github.com/aldoborrero/pi-agent-kit/actions/workflows/npm-publish.yml)
  [![Built for Pi](https://img.shields.io/badge/built%20for-pi%20coding%20agent-8b5cf6.svg)](https://github.com/badlogic/pi-mono)

</div>

A toolkit of **extensions, themes, agents, and prompt templates** for the [Pi coding agent](https://github.com/badlogic/pi-mono). It ships as a Bun workspace of 15 local `pi-*` packages — code intelligence, safety, session context, automation, voice, and UI — wired together by a single aggregator package, so **one install gets you everything**.

## Installation

Use Pi 1.10.0 or newer. The Codex provider requires Node.js 22.19+ when running under Node.

```bash
# From a git repository
pi install git:github.com/aldoborrero/agent-kit

# From npm (once published)
pi install npm:@aldoborrero/pi-agent-kit

# From a local clone
pi install ./agent-kit
```

Restart Pi afterwards. The aggregator (`pi-agent-kit`) activates every local extension plus the pinned external packages listed below — you don't need to install any of them separately.

Content search uses Pi's built-in `grep`, which is off by default. Enable it in `~/.pi/agent/settings.json`:

```json
{ "defaultTools": ["+grep"] }
```

## What you get

- **18 extensions** loaded through the aggregator: 11 maintained here + 7 curated external packages (side conversations, web access, notifications, structured questions, rewind points, voice dictation, background processes on Linux and macOS)
- **Rust-native under the hood**: the `bash` tool runs on an embedded brush-core shell session by default (persistent state, ~15–38× less spawn overhead, opt-out in settings), `ast_grep`/`pdf` are native, token counts are exact per model family (Claude, Qwen, GLM, DeepSeek — beyond tiktoken), and mic capture needs no external binaries. Integration ledger: [docs/natives-shortlist.md](docs/natives-shortlist.md)
- **5 extensions** loaded separately: [`@nicknisi/pi-artifacts`](https://www.npmjs.com/package/@nicknisi/pi-artifacts) (local previews), [`pi-claude-artifacts`](https://www.npmjs.com/package/pi-claude-artifacts) (Claude imports), [`@howaboua/pi-codex-provider`](https://www.npmjs.com/package/@howaboua/pi-codex-provider) (OpenAI Codex provider), [`pi-subagents`](https://github.com/nicobailon/pi-subagents) (task delegation) and [`@quintinshaw/pi-dynamic-workflows`](https://www.npmjs.com/package/@quintinshaw/pi-dynamic-workflows) (deterministic workflow orchestration)
- **6 agents** (`agents/`): explore, plan, build, review, debug, brainstorm — lean markdown system prompts that inherit the session model
- **5 prompt templates** (`prompts/`): brainstorm, debug, explore, full-cycle, review — loaded as slash commands
- **2 themes**: `lavender` (shipped by pi-themes) plus [`@xynogen/pix-themes`](https://www.npmjs.com/package/@xynogen/pix-themes)

### Examples

Once installed, you get commands like:

```text
/until tests              # repeat the last request until tests pass
/loop 5m /until tests     # run a prompt on a recurring timer
/websearch "pi changelog" # open the search curator
/voice                    # toggle local dictation (default shortcut: Ctrl+Alt+Z)
/voice-settings           # download a model and choose a microphone
/diff                     # view uncommitted changes
/ps                       # inspect background processes and logs
/btw "quick question"     # parallel side conversation in a sub-session
```

## Extension catalog

Tables below distinguish extensions **maintained in this repo** (`Mine`, developed by Aldo Borrero) from **third-party packages** the kit pulls in (`External`).

### Bundle

| Package | Source | Description |
|---------|--------|-------------|
| [`pi-agent-kit`](extensions/pi-agent-kit) | Mine | Meta-package — installs all pi-* extensions below |

### Code Intelligence

| Extension | Source | Description |
|-----------|--------|-------------|
| [`pi-natives`](extensions/pi-natives) | Mine | Rust-accelerated tools via `@oh-my-pi/pi-natives` — `ast_grep` (pattern mode + CLI fallback), `pdf`; exports the shared loader, the native bash backend, and the `scheme://` VFS registry for other extensions |
| [`pi-edit`](extensions/pi-edit) | Mine | Enhanced `edit` tool — single, batch (`multi`), and Codex-style patch modes; AST semantic rewrites, native edit engine, and an opt-in `hashline` line-anchored mode |
| [`pi-diff`](extensions/pi-diff) | Mine | Structured diff rendering |
| [`pi-tuicr`](extensions/pi-tuicr) | Mine | Interactive code review launcher |

### Safety

| Extension | Source | Description |
|-----------|--------|-------------|
| [`pi-sandbox`](extensions/pi-sandbox) | Mine | Owns the `bash` tool — embedded Rust shell by default (persistent session), OS-level sandboxing opt-in, local-bash fallback |
| [`pi-rewind-hook`](https://github.com/nicobailon/pi-rewind-hook) | External | File-state rewind points, restorable from `/fork` and `/tree` |

### Session & Context

| Extension | Source | Description |
|-----------|--------|-------------|
| [`pi-context`](extensions/pi-context) | Mine | `/context` TUI — token usage (native exact counts per model family), extensions, skills, session cost |
| [`pi-suggest`](extensions/pi-suggest) | Mine | Next-prompt prediction — ghost text suggestions after each turn, context-aware (VCS state can prime a commit message first) |
| [`pi-btw`](https://github.com/dbachelder/pi-btw) | External | Parallel `/btw` side conversations in a real sub-session with tool access |

### Workflow & Automation

| Extension | Source | Description |
|-----------|--------|-------------|
| [`pi-subagents`](https://github.com/nicobailon/pi-subagents) | External | Delegate tasks, inspect runs with `/subagents`, and resume or stop background work |
| [`@quintinshaw/pi-dynamic-workflows`](https://github.com/QuintinShaw/pi-dynamic-workflows) | External | Scripted workflows, checkpoints and resumable runs |
| [`pi-loop`](extensions/pi-loop) | Mine | Schedule, list, or delete recurring prompts on a timer |
| [`@aliou/pi-processes`](https://github.com/aliou/pi-processes) | External | Run builds, tests, and watchers in the background with the `process` tool; inspect them with `/ps`, `/ps:logs`, and `/ps:dock` (Linux and macOS) |
| [`pi-until`](extensions/pi-until) | Mine | Repeat until a condition is met |
| [`@juicesharp/rpiv-ask-user-question`](https://github.com/juicesharp/rpiv-mono/tree/main/packages/rpiv-ask-user-question) | External | Structured questions with multi-select, previews, and notes |

Background processes stop when Pi shuts down. With `pi-sandbox` enabled, new jobs run under the same OS sandbox as `bash`; if the sandbox is unavailable, launch is refused. Existing jobs are not retroactively sandboxed or stopped. While sandboxing is requested, stdin is only available to jobs started under the current sandbox policy. Use `/ps` to inspect or stop older jobs.

### Search & Web

| Extension | Source | Description |
|-----------|--------|-------------|
| [`pi-web-access`](https://github.com/nicobailon/pi-web-access) | External | Web search, page/PDF extraction, repository and video access |

### Artifacts

| Extension | Source | Description |
|---|---|---|
| [`@nicknisi/pi-artifacts`](https://www.npmjs.com/package/@nicknisi/pi-artifacts) | External | Create and update local HTML or Markdown previews with `artifact`; browse them with `/artifacts`. |
| [`pi-claude-artifacts`](https://github.com/KevinSleegers/pi-claude-artifacts) | External | List and fetch Claude Designs and single pages with `claude_artifact_list` and `claude_artifact_fetch`. Includes the `claude-design` skill. |

Local previews do not require Claude. Keep sensitive content local: sharing as a GitHub gist uploads it, even when the gist is secret.

For Claude imports, use Claude Code 2.1.312+ and Node.js 22.19+. Run `/claude-artifacts-login` for instructions, then `/claude-artifacts-status` to verify the account. The default login directory is `~/.claude-artifacts`, separate from `~/.claude`. Listing and fetching use Haiku against your Claude quota even if Pi uses another model. Fetch writes local files but does not modify the remote artifact. Content read by Pi can be sent to its active provider.

### Environment & Integration

| Extension | Source | Description |
|-----------|--------|-------------|
| [`pi-direnv`](extensions/pi-direnv) | Mine | Auto-load direnv environment variables |
| [`@howaboua/pi-codex-provider`](https://www.npmjs.com/package/@howaboua/pi-codex-provider) | External | `/codex-provider` settings and usage; `/persistent` for GPT-6.3 Astra |
| [`@bacnh85/pi-notify`](https://github.com/bacnh85/pi-extensions/tree/main/pi-notify) | External | Desktop notifications for completion, errors, and questions |

### Input & Voice

| Extension | Source | Description |
|-----------|--------|-------------|
| [`@earendil-works/pi-voice`](https://github.com/earendil-works/pi-voice) | External | Local dictation via `/voice` or `Ctrl+Alt+Z`; `/voice-settings` selects the model and microphone. `transcribe_file` requires FFmpeg. |

The kit no longer loads the [previous `pi-voice`](extensions/pi-voice) by default. Don't load both extensions together: they both register `/voice`.

### UI

| Extension | Source | Description |
|-----------|--------|-------------|
| [`pi-footer`](extensions/pi-footer) | Mine | Custom footer with git branch, tokens, status |
| [`pi-themes`](extensions/pi-themes) | Mine | Ships the `lavender` theme |

### Utility

| Extension | Source | Description |
|-----------|--------|-------------|
| [`pi-common`](extensions/pi-common) | Mine | Shared `createUiColors` and color utilities |

## Configuration

### OpenAI Codex

The provider uses Pi's existing OpenAI Codex login, not the Codex CLI. It replaces the old `/codex` command; CLI review and rescue jobs are no longer included. Select `openai-codex/gpt-6.3-astra` and use `/persistent on` or `/persistent off`. Persistent mode is opt-in, requires Pi to stay running, and can use substantially more quota. Check `/codex-provider usage` to monitor consumption.


Most integrations work out of the box; API-backed ones need keys. Copy `.envrc.local-template` to `.envrc.local` and fill in what you use:

```bash
cp .envrc.local-template .envrc.local
direnv allow
```

| Variable | Extension | Source | Description |
|----------|-----------|--------|-------------|
| `EXA_API_KEY`, `BRAVE_API_KEY`, `TAVILY_API_KEY`, `SERPER_API_KEY`, `PERPLEXITY_API_KEY`, `FIRECRAWL_API_KEY`, `SEARXNG_BASE_URL` | pi-web-access | External | Search providers — any one of them |
| `PI_SUGGEST_MODEL` | pi-suggest | Mine | Override the next-prompt suggestion model |
| `PI_UNTIL_MAX_ITERATIONS` | pi-until | Mine | Cap iterations for the `/until` loop |
| `PI_SHELL_NATIVE` | pi-sandbox | Mine | Force the bash backend on/off (`1`/`0`) — otherwise `nativeShell.enabled` settings key or default-on |

Migrating from older versions (renamed tools, notification requirements on Linux/Nix)? See the [migration notes](docs/plugin-migration.md).

## Subagents

The Git package exposes `agents/` through `pi.subagents.agents`. User and project definitions take priority. Do not load `@bacnh85/pi-subagent` alongside `pi-subagents`: both register `subagent`.

To keep `chain`, `tasks` and `{previous}` while leaving JavaScript workflows to Dynamic Workflows, merge these options into `~/.pi/agent/extensions/subagent/config.json` and restart Pi:

```json
{
  "disabledFeatures": ["workflow-scripts"],
  "toolActivation": "eager",
  "orcaProgressTabs": { "enabled": true }
}
```

The last setting is optional. It mirrors progress to an Orca tab on supported hosts; Pi still owns the job. Omit it if you do not want output in terminal scrollback. Without the chain option, `/debug` and `/full-cycle` request sequential calls instead. Use `async: true` for detached runs and `action: "stop"` or `action: "resume"` with the run `id` for control.

Native foreground children do not inherit the parent's shell. When `pi-sandbox` is requested, the kit blocks `bash` and `process` in newly launched `pi-subagents` children; run their shell commands in the parent instead. External runners that cannot load this guard are refused. This does not sandbox other tools or retroactively restrict running jobs.

## Development

```bash
bun install    # Install workspace dependencies
bun test       # Run the workspace test suite
nix develop    # Enter the Nix dev shell
nix fmt        # Format code
```

Each extension lives in `extensions/` as its own `@aldoborrero/pi-*` workspace package with a `README.md` and `package.json`. Python packages with Nix build wrappers live in `packages/`.

Dynamic Workflows also reads user agents directly. To expose the same definitions there without overwriting existing files, run from the repo root:

```bash
mkdir -p ~/.pi/agent/agents
cp -n agents/*.md ~/.pi/agent/agents/
```

These copies override package definitions; update them manually if the kit changes.

## Publishing

Monorepo publishing is idempotent and package-version based:

```bash
bun run publish:dry    # Show packages whose name@version is not on npm
bun run publish:all    # Publish unpublished workspace package versions
```

The GitHub workflow (`npm-publish.yml`) runs on `release-YYYYMMDD-HHMM` tags.

## License

[MIT](LICENSE) © Aldo Borrero
