# DSH Better Reasoning Effort

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/banner-dark.svg">
    <img src="docs/banner.svg" alt="DSH Better Reasoning Effort" width="720">
  </picture>
</p>

[![License](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![npm version](https://img.shields.io/npm/v/dsh-better-reasoning-effort)](https://www.npmjs.com/package/dsh-better-reasoning-effort)
[![npm downloads](https://img.shields.io/npm/dw/dsh-better-reasoning-effort)](https://www.npmjs.com/package/dsh-better-reasoning-effort)
![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-plugin-4d6bfe)
[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

**English** | [中文](README.zh.md)

Reasoning levels **and input types** for **third-party models** in DeepSeek Harness, entered into the official Models-page controls in one click from a built-in model knowledge base — plus a quick reasoning-effort slider inside the official composer model menu (adapted from [HanaAyane's dsh-reasoning-effort](https://github.com/HanaAyane/dsh-reasoning-effort), see [Acknowledgements](#acknowledgements)).

<p align="center">
  <img src="docs/demo.svg" alt="demo" width="640">
</p>

<p align="center">
  <img src="assets/models-page-effort-editor.png" alt="A model row on the official Models page after Auto-adapt: the official Reasoning levels rows carry off, low, high and xhigh, Image is ticked under Input types, and the plugin's block reports what was entered" width="620">
</p>

## Why

The `llm-pi-ai` adapter takes per-model `reasoningEfforts` and `input` declarations, but nothing tells you what a third-party model actually takes. On current kernels the official Models page has a **Reasoning levels** switch and an **Input types** box, and the switch hands out a generic ladder when it is first turned on — `low` / `medium` / `high`, plus `off` on the 0.2.1 line — that has nothing to do with the model. Before those controls arrived (Input types in `0.1.6-alpha.2`, Reasoning levels in `0.2.1-alpha.4`), the fields were out of reach altogether. Either way an undeclared third-party model gets **no thinking-level picker** in the composer and a hand-declared one is treated as **text-only**, and declaring them meant reading the vendor's docs and typing every row by hand, or hand-writing `settings.yaml` blocks. This plugin does the reading: a built-in knowledge base names the levels, their wire spellings and the modalities, and **Auto-adapt enters them through the official controls themselves**, so the official card's own Save is what commits them.

## Features

- **In-page editor** — a block under each model row's **Model options** disclosure on the official Models page. Where the row ships the official **Reasoning levels** and **Input types** controls, Auto-adapt drives those and the block keeps the per-model default level and endpoint compatibility; on kernels without them the block carries the level grid and the modality toggle itself. Every change commits with the card's own **Save**; **Cancel** discards it with the card's fields.
- **Auto-adapt** — one click enters the recommended levels, their wire spellings and the input types **into the official controls**, the way a user would: the switch turns on, rows are renamed, filled, added or removed, and the **Image** box is ticked. Sources are a built-in knowledge base (108 entries across 15 vendors — see [Supported models](docs/supported-models.md)), wire-protocol inference and a same-origin probe of the provider's raw `/models` listing, every suggestion labeled by confidence. A value the control cannot take is reported, never dropped; reference capacities show as read-only hints you copy yourself.
- **Auto-fill** — models with a curated official knowledge-base match are filled at boot and when added mid-session (opt out via `autofill: false` / `modalityAutofill: false`); unknown models stay unchanged until you click Auto-adapt on their row.
- **Three intents on kernels without the official block** — in the plugin's own level grid, all levels off = unset (back to inheritance); only `off` = disable reasoning; levels armed = write the declaration. Where the official block exists, its switch and rows are the surface: turn it off and Save to inherit again.
- **Catalog-safe writes** — routes using DSH's official `modelOverrides` keep their installed catalog; only the edited model override is written.
- **Composer slider** — the official model menu's body is replaced by an upstream-style effort slider (drag / keyboard, optimistic commit with rollback), with one model row opening the official model list; the official trigger stays untouched, and model switches keep your level through a per-session memory chain (issue #4's per-model default effort outranks it across sessions).
- **Per-model default effort** — a "Default effort" picker on each model row, stored in the settings document; every new session starts the model there. Its choices are the levels the row declares — the ones Auto-adapt just entered, before the card is even saved.
- **Request headers & `user-agent`** — a provider-card section edits the official `headers` field (masked, path-merged, Save-gated), and the plugin performs the `user-agent` override at the fetch layer per origin, because the official adapter reserves that name; same-origin `/models` probes are covered, conflicts are reported rather than guessed.
- **Defensive injection** — everything keys off the official page's DOM; if an official upgrade changes the structure, injection simply pauses and the official page is unaffected. The same holds for the reasoning-levels driver: a block it cannot drive is left exactly as it was, and the suggestion is shown as text instead.
- Bilingual copy (中文 / English).

## Supported models

The auto-adapt knowledge base carries **108 curated entries across 15 vendors** (DeepSeek, OpenAI, Anthropic Claude, Gemini, Grok, Qwen, GLM, Kimi, Mistral, MiniMax, MiMo, Doubao, Hunyuan, Step, ERNIE — re-verified against official docs 2026-08/09 and again 2026-12-26, including vision-capable variants and no-effort-control families). The full table — match patterns, level → wire-spelling ladders, defaults, modalities, reference capacities — lives in **[docs/supported-models.md](docs/supported-models.md)** (generated from [`src/knowledge.ts`](src/knowledge.ts), the authoritative source). Unlisted models are left unchanged by automatic fill; Auto-adapt still offers them a low-confidence ladder inferred from the route's protocol (`off` / `low` / `medium` / `high`; `low` / `medium` / `high` when even the protocol is unknown), to be checked before it is saved.

## Install

Requires DeepSeek Harness **`0.1.5-alpha.1` or later** on a [supported release line](docs/compatibility-notes.md), including the desktop `0.3.0` RC line. For the `0.1.2-rc` / `0.1.3-alpha` lines, use plugin `0.3.7`.

From npm, under the dsh web profile:

```bash
dsh plugin --profile web add dsh-better-reasoning-effort
```

DSH bundles pnpm 11.7.0, whose default `minimum-release-age` is 24 hours: an install started within a day of a release resolves to the newest version old enough and installs that one, while the plugin manager may still display the newer release. Name the version to install it without waiting — pnpm accepts a named version and records it as an exemption:

```bash
dsh plugin --profile web add dsh-better-reasoning-effort@0.5.2
```

The release page also carries the packed tarball, which skips both the registry and the release-age wait. It is prebuilt, so pnpm executes nothing and asks for no build approval. The URL names one version, so an update replaces it:

```bash
dsh plugin --profile web add \
  https://github.com/HaoyueQin/dsh-better-reasoning-effort/releases/download/v<version>/dsh-better-reasoning-effort-<version>.tgz
```

From GitHub source, for development and review rather than normal installs. pnpm runs the `prepare` hook to build `lib/`, and allows that only once an `allowBuilds` entry exists. The installer prints the exact key, which names the resolved commit: add it to the profile's `pnpm-workspace.yaml` and repeat the add. A new commit changes that key, so every release needs re-approval, and the commit-free key form needs a newer pnpm than the bundled 11.7.0:

```bash
dsh plugin --profile web add github:HaoyueQin/dsh-better-reasoning-effort
```

Or link a local checkout for development:

```bash
npm install && npm run build
dsh plugin --profile web add link:D:/Project/dsh-better-reasoning-effort
```

Restart `dsh web` and hard-refresh the browser.

## Usage

1. Configure a third-party provider (API key etc.) on the official Models page and press its **Edit**.
2. Expand a model row with its chevron (**Model options**):
   - Click **Auto-adapt** in the **Reasoning effort** block. The official **Reasoning levels** switch turns on and its rows take the model's levels and API values (say `off` / `low` / `high` / `xhigh`), and **Image** is ticked under **Input types** when the model takes images. Reference capacities show up as read-only hints you copy into the official fields yourself;
   - Adjust by hand in the official controls — the level pickers, their **API value** fields, **Add level** and the delete buttons — and pick a **Default effort** for new sessions;
   - Any change is **pending** and lands when you press the card's own **Save**; **Cancel** (or a reload) discards it with the card's fields.
3. On a compatible protocol, the *Endpoint compatibility* section appears — thinking budget field / vLLM priority on `openai-completions`, `max_output_tokens` handling on `openai-responses`.
4. To drop the ladder again, turn the official **Reasoning levels** switch off and Save: the model inherits again. On kernels without the official block, the plugin's own level grid applies instead — all levels off + Save = unset the declaration; only `off` checked + Save = disable reasoning (`false`); *Clear declaration* + Save = back to inheriting the provider default.

Saved levels are immediately selectable for reasoning effort in the composer, and image-declared models accept attachments end to end.

## Configuration

Optional on the plugin's profile row (values shown are the defaults):

```yaml
- insert:
    - id: dsh-better-reasoning-effort
      name: dsh-better-reasoning-effort
      config:
        autofill: true          # auto-fill undeclared models at boot
        modalityAutofill: true  # whether the boot fill also covers modalities
        probeTimeoutMs: 15000   # /models probe fetch timeout
        bootRetryDelaysMs: [1000, 2000, 4000, 8000, 16000, 30000]
        defaultGuard: true      # map effort-less calls on forced-thinking
                                # ladders to the vendor default
```

## How it works

```
Browser (lib/client.js)                  Host (lib/index.js)
├─ DOM injector                          └─ Auto-fill
│   MutationObserver on the models page      settings/document-updated →
│   → mounts EffortEditor in each            invalidates the host cache;
│     model row's disclosure                 browser idle pass fills models
│   → sniffs the official Input-types     (knowledge base + inference)
│     and Reasoning-levels controls
├─ Composer injection
│   MutationObserver on the document
│   → ComposerSlider (root pane)
├─ EffortEditor (React component)
│   default effort / endpoint compatibility /
│   auto-adapt (zoned suggestions) / committed with the card's Save
│   └─ drives the official controls on rows that ship them:
│       Input-types checkboxes · Reasoning-levels switch and rows
│   └─ level checkboxes / wire values / modality toggle on older kernels
│   └─ writes settings.mutate (llm-pi-ai)
```

- `suggestEfforts()` in `src/knowledge.ts` is the knowledge base + inference engine — a pure function shared by host and browser.
- `reconcile()` in `src/client/injection/models-page-editor.ts` locates model rows and mounts the editor; `src/client/index.ts` assembles the browser half, one module per seam in `src/client/injection/`.
- `driveOfficialReasoningLevels()` in `src/client/injection/official-reasoning.ts` enters a suggested ladder into the official Reasoning levels block — one action per round, the block re-read before each, because its rows are keyed by position.
- `createEditorApi()` in `src/client/ops.ts` writes the declarations via `settings.mutate`, preserving every other row field and retrying once on a revision conflict.

## Development

```bash
npm run typecheck   # tsc strict check on src
npm test            # vitest: knowledge / inference / autofill / DOM injection / writing
npm run build       # lib/*.js + lib/client.js (module-loader bundle)
```

The lockfile targets `0.3.0-rc.2`. The `0.3.0-rc.1`, `rc.2` and `rc.4` package sets passed type checking, the test suite and the build; an isolated `rc.4` and an isolated `rc.5` web profile also passed a live check. See [compatibility notes](docs/compatibility-notes.md) for details.

## Known limitations

- Injection depends on the official Models page's DOM (aria-label/class); an official upgrade may pause injection until adapted — the official page is unaffected meanwhile.
- The auto-adapt probe route answers **loopback and IP-literal hosts only** (the core `/api` Host-allowlist discipline without `trustedHosts`), and **never follows redirects** — a gateway listing its models only behind a 30x simply yields no endpoint evidence; Auto-adapt falls back to the knowledge base and protocol inference.
- `reasoningEfforts` declarations are suggestions — what an endpoint actually accepts is up to its docs; tweak in the UI. The knowledge base is not exhaustive; families without an effort ladder carry no entry at all. Levels come from the knowledge base rather than the endpoint's listing, which says whether a model reasons but not which levels it takes.
- What the official **Reasoning levels** control accepts is read off the page as a capability, never from a version number. On kernels through `0.3.0-rc.5` the Off row takes no API value, so a spelled Off (DeepSeek's `none`; 25 of the knowledge base's 98 ladders) is entered without it and named in the report; pi-ai's Gemini route offers five fixed levels sent under their own names, with neither Off nor max. The nearest value is entered and the miss is reported — see [compatibility notes](docs/compatibility-notes.md).
- Endpoint-compatibility switches are never auto-filled by design: they describe a gateway, not a model.
- The modality vocabulary follows pi-ai's core (`text` / `image` today); wider gateway support (PDF, audio, video) is recorded per family until the core vocabulary grows.
- Name-heuristic modality advice (vision-flavored ids) is deliberately low-confidence and labeled as such.
- Self-hosted relays: auto-fill pins `supportsDeveloperRole: false` on routes no official host claims (some upstreams reject the `developer` role); explicit values are never overwritten.
- Forced-thinking models (ladders without `off`, e.g. GLM-5.3): effort-less calls map to the vendor default instead of sending `thinking: disabled` — set `defaultGuard: false` to restore raw behavior. A route-level `reasoning` default covers the same calls without the guard: the adapter resolves `options.reasoningEffort ?? profile.reasoning`, so a route that names one never reaches the off-equivalent (and the guard steps aside for it).
- The guard's activity is reported inside the request-header section (`N` effort-less calls rewritten, and the model of the most recent one), so an installed-but-idle fallback is distinguishable from one that is working; the same report is served at `/dsh-better-reasoning-effort/headers-config`.
- **Credentials inside `headers` are not redacted on disk**: the read-only view masks them, but the settings document still holds them in clear text — treat it like an API key.
- **The request-header section's edit-state detection reads an unofficial signal** (the official row exposes no data attribute for its editor state); if an official build renames that class root, the section stops appearing — never breaking the page.
- **Only one `user-agent` rewrite should be active**: sibling header plugins land on the same layer; the plugin detects and reports known ones, but the last writer on the wire wins.
- The request-layer takeover relies on the official adapter creating a fresh SDK client per request — guarded by an end-to-end test that fails loudly if that changes.

## Acknowledgements

The composer slider is **adapted from [dsh-reasoning-effort](https://github.com/HanaAyane/dsh-reasoning-effort) by [HanaAyane](https://github.com/HanaAyane)** (MIT) — thank you for the original work and the codex-style effort control idea. This integration keeps the upstream session-selection contract and slider interaction, with deliberate changes: a white round thumb only (no chibi-runner knob), the official model seat never replaced, and placement on the `0.1.5-alpha`+ line as a reduced re-implementation over the harness wire contract. If you used the upstream plugin, remove it to avoid two effort controls on the same seat:

```bash
dsh plugin --profile web remove dsh-reasoning-effort
```

## Activity

[![HaoyueQin/dsh-better-reasoning-effort GitStock K-Line Chart](https://gitstock.org/HaoyueQin/dsh-better-reasoning-effort/stock.svg)](https://gitstock.org/HaoyueQin/dsh-better-reasoning-effort/stock.svg)

## License

MIT
