# Third-party dependencies

`dsh-kentaur-flow` does not vendor third-party source code. It integrates with
the following separately installed components; their licenses and terms remain
their own:

- **DeepSeek Harness (DSH)** — host runtime and preset/tool plugin packages
  (`@deepseek-ai/dsh-*`). Install a compatible DSH release separately.
- **Playwright MCP** (`@playwright/mcp`, Apache-2.0, Microsoft) — optional
  external browser MCP server used by QA/EGM and Tester presets for
  local-app UI checks.
- **Kentaur AI Studio** (MIT, Kentaur Soft Inc.,
  https://github.com/kentaurch/kentaur-ai-studio) — companion external plugin
  for workspace-scoped live preview and screenshot evidence. Designer Mode
  requires its `kentaur_ai_studio_targets` and `kentaur_ai_studio_screenshot` tools.
- **Legacy Graphify / dsh-graphify** — not required by Kentaur Flow. The native
  built-in Flow Graph engine (`flow-graph/`) is original MIT-licensed code with
  no external runtime. A previously installed Graphify plugin/runtime is left
  untouched if present, and the optional `bin/graphify-code-only` compatibility
  wrapper still expects a separately installed `graphify` executable if used.

- **public-apis/public-apis catalog snapshot** (MIT,
  https://github.com/public-apis/public-apis) — `capabilities/public-apis-catalog.json` is a
  derived, pinned snapshot of the upstream README API table used by `kflow_public_api_lookup`.
  Snapshot provenance: commit `549fabe7ae8938968e2fe3786e621fd1a1ce77ff` (2026-12-27), README
  SHA-256 `39286a167b1c3ae2963631a9acdb191dc2c251fb37482c2015d37959782738ef`, generated
  2026-12-29 from the upstream MIT-licensed repository. Upstream license and attribution terms
  remain in effect; the snapshot is refreshed only through the reviewed sync script.

Refer to each component's own license for redistribution and modification
terms.


## Brand marks and logos used in documentation

The SVG/PNG logo files under `docs/assets/logos/` are reproductions of official upstream brand
marks used for identification and documentation only. They are not part of Kentaur Flow code,
are not endorsed by the upstream projects unless stated, and remain subject to their owners'
licenses and trademark policies. Retrieved 2026-12-28 from the upstream repositories:

| Asset | Upstream source | Upstream license |
|---|---|---|
| `deepseek-harness.svg` | `deepseek-ai/deepseek-harness` (`apps/desktop/resources/icon.svg`) | MIT |
| `opencode.svg` | `sst/opencode` (`services/site/public/brand/files/opencode-logo-light-square.svg`) | MIT |
| `openhands.svg` | `OpenHands/OpenHands` (`public/favicon.svg`) | MIT |
| `openharness.svg` / `openharness.png` | `HKUDS/OpenHarness` (`assets/logo.png`; PNG resized and wrapped as SVG to preserve the raster artwork) | MIT |
| `goose.svg` | `aaif-goose/goose` (`documentation/static/img/logo.svg`) | Apache-2.0 |
| `hermes-agent.svg` | `NousResearch/hermes-agent` (`assets/icon-master-dark.svg`) | Other (GitHub API reports `NOASSERTION`; see upstream `LICENSE`) |
| `openclaw.svg` | `openclaw/openclaw` (`apps/macos/Icon.icon/Assets/molty.svg`) | MIT |
| `cline.svg` | `cline/cline` (`assets/branding/logos/cline-icon-dark.svg`) | Apache-2.0 |
| `kentaur-ai-studio.svg` | `kentaurch/kentaur-ai-studio` (`icon.svg`) | MIT |

The Kentaur Flow wordmark and ocean-wave marks under `docs/assets/branding/` are original
MIT-licensed artwork for this repository.

### Model and vendor logos in the AI model routing docs

The SVG marks under `docs/assets/logos/models/` and the generated
`docs/assets/diagrams/ai-model-routing-flow-light.svg` / `ai-model-routing-flow-dark.svg` use those
marks for identification in `README.md` and `docs/interactive.html`. Generated monochrome copies
live under `docs/assets/logos/mono/` and are strict-grayscale reproductions of the official source
marks above; transparent light/dark diagram variants are generated at build time. They are not part of Kentaur Flow code, do not imply endorsement or partnership,
and remain subject to their owners' license and trademark policies. Model-specific standalone
marks are used only where verifiable; otherwise the official parent/provider mark is paired with
the exact model name. No AI-generated or invented logos are used. Where a vendor publishes only
raster artwork or a restricted official site blocks direct SVG access, the conversion or
fallback source is recorded below. Retrieved 2026-12-30; the machine-readable mapping and
per-model notes live in `docs/assets/logos/models/registry.json`. The generator inlines the SVG
files into the flowchart at generation time and performs no remote fetches when rendering. The
generated comparison charts under `docs/assets/charts/` are original monochrome visualizations of
local verification data, not third-party marks.

| Asset under `docs/assets/logos/models/` | Used for | Source | Notes / license |
|---|---|---|---|
| `opencode.svg` | Approved `opencode-go/beam-contributor` and `opencode-go/iceman-contributor-free` | `https://opencode.ai/brand` (`opencode-logo-light.svg`) | Official OpenCode brand asset. No standalone official Beam or Iceman model mark was found, so the provider mark is paired with the exact model names. Trademark owner: OpenCode. |
| `deepseek.svg` | Approved `opencode-go/deepseek-v4.1-flash` | `https://www.deepseek.com/favicon.ico` | Official DeepSeek favicon vectorized with Potrace; the official site favicon was the available icon asset. Trademark owner: DeepSeek. |
| `tencent-hunyuan.svg` | Approved `opencode-go/hy4-flash` | `https://cdn-front.hy.tencent.com/logo.svg` | Official Tencent Hunyuan mark used for the Tencent Hunyuan Hy4 route. Trademark owner: Tencent. |
| `zhipu-glm.svg` | Discovered free OpenRouter candidates from Z.ai / Zhipu GLM | `https://z-cdn.chatglm.cn/z-ai/static/logo.svg` | Official Z.ai logo. CSS classes were flattened into inline styles so the SVG can be embedded self-contained. Trademark owner: Z.ai / Zhipu. |
| `claude.svg` | Blocked western vendor group Anthropic / Claude | `https://claude.ai/favicon.svg` | Official Claude mark used to identify the Anthropic vendor group. Trademark owner: Anthropic. |
| `google.svg` | Blocked western vendor group Google / Gemini | `https://fonts.gstatic.com/s/i/productlogos/googleg/v6/24px.svg` | Official Google G product logo used to identify the Google / Gemini vendor group. Trademark owner: Google. |
| `openai.svg` | Blocked western vendor group OpenAI / ChatGPT / GPT | `https://openai.com/favicon.svg` | Official OpenAI favicon; CSS variables were normalized to static black/white for safe inline SVG use. Trademark owner: OpenAI. |
| `microsoft.svg` | Blocked western vendor group Microsoft / Copilot / Phi | `https://github.com/gilbarbara/logos/blob/main/logos/microsoft-icon.svg` | Four-square Microsoft mark from the CC0-1.0 `gilbarbara/logos` collection; direct official SVG download returned HTTP 403 during retrieval. Trademark owner: Microsoft. |
| `mistral.svg` | Blocked western vendor group Mistral | `https://mistral.ai/favicon.svg` | Official Mistral favicon. Trademark owner: Mistral AI. |
| `xai.svg` | Blocked western vendor group xAI / Grok | `https://docs.x.ai/` | Official xAI mark extracted from the inline SVG in the docs.x.ai header; `currentColor` was normalized to black. Trademark owner: xAI. |
| `meta.svg` | Blocked western vendor group Meta / Llama | `https://commons.wikimedia.org/wiki/File:Meta_Platforms_logo.svg` | Wikimedia Commons file marked public domain, credited to Meta Platforms (about.meta.com brand resources). Trademark owner: Meta. |
| `amazon.svg` | Blocked western vendor group Amazon / Nova | `https://commons.wikimedia.org/wiki/File:Amazon_logo.svg` | Wikimedia Commons file marked public domain, credited to Amazon.com, Inc. Trademark owner: Amazon. |
| `cohere.svg` | Blocked western vendor group Cohere | `https://cohere.com/logo.svg` | Official Cohere logo. Trademark owner: Cohere. |
| `ai21.svg` | Blocked western vendor group AI21 | `https://mintcdn.com/ai21-demo/ae4eOvPS_ZOlDCYT/images/AI21_Logo_black.png` | Official AI21 documentation logo raster from docs.ai21.com vectorized with Potrace because an official SVG was not published there. Trademark owner: AI21 Labs. |
| `perplexity.svg` | Blocked western vendor group Perplexity | `https://www.perplexity.ai/favicon.svg` | Official Perplexity favicon SVG. Trademark owner: Perplexity AI. |


### Recommended AI provider logos

The provider marks under `docs/assets/logos/providers/source/` and their generated neutral
monochrome copies under `docs/assets/logos/providers/mono/` are used only for identification in the
provider directory, model-routing flowchart and interactive dashboard. Trademarks remain their
owners'; inclusion is a documentation recommendation and does not imply endorsement or an automatic
model allowlist. Retrieved 2026-12-30:

| Provider | Source file / conversion | Official source | Notes / license |
|---|---|---|---|
| OpenCode | `providers/source/opencode.svg` | `https://opencode.ai/brand` | Official OpenCode brand asset; identification only. |
| Command Code | `providers/source/commandcode.svg` | `https://commandcode.ai/brand` | Official Command Code transparent logo SVG (`logo-bg-transparent-fg-dark.svg`); identification only. |
| QwenCloud | `providers/source/qwencloud.svg` | `https://qwencloud.com` | Official QwenCloud logo SVG asset from the official site; identification only. |
| Tencent Cloud | `providers/source/tencentcloud.svg` | `https://cloudcache.tencent-cloud.com/qcloud/portal/kit/images/slice/logo.23996906.svg` | Official Tencent Cloud site logo SVG from cloud.tencent.com; identification only. |
| Xiaomi MiMo | `providers/source/mimo.svg` | `https://mimo.mi.com` | Official Xiaomi MiMo inline SVG wordmark from the official homepage; identification only. |
| DeepSeek | `providers/source/deepseek.svg` | `https://www.deepseek.com` | Official DeepSeek homepage wordmark SVG; identification only. |
| Z.ai / Zhipu AI | `providers/source/zhipu.svg` | `https://z-cdn.chatglm.cn/z-ai/static/logo.svg` | Official Z.ai logo SVG; identification only. |
| OpenRouter | `providers/source/openrouter.svg` | `https://openrouter.ai/brand/v2/openrouter-light.svg` | Official OpenRouter brand SVG with class styles flattened; identification only. |
| Moonshot AI (Kimi) | `providers/source/kimi.svg` | `https://www.kimi.com/resources/kimi-brand` | Official Kimi logo asset from the official Kimi brand asset package (`Lockup_Main_Dark.svg`); identification only. |
| MiniMax | `providers/source/minimax.svg` | `https://www.minimax.io/assets/logo/minimax-horizontal-brand-black.webp` | Official MiniMax horizontal logo WebP vectorized with Potrace; identification only. |
| SiliconFlow | `providers/source/siliconflow.svg` | `https://www.siliconflow.cn/logo.png` | Official SiliconFlow logo PNG vectorized with Potrace; identification only. |

### Original role character artwork

The eleven role character SVG files under `docs/assets/roles/` (`leader`, `coordinator`,
`designer`, `deep-scan-editor`, `wide-scan-editor`, `pentester`, `qa-egm`, `tester`, `research`,
`keeper`, `teaching`, each with `-light.svg` and `-dark.svg` variants) are original MIT-licensed
Kentaur Flow illustrations created for this repository. They are not copies of third-party
characters or logos. The Elephant (QA/EGM) and Goldfish (Tester) identities are represented with
original line-art artwork. The generated role flowchart `docs/assets/diagrams/ai-agent-roles-flow-light.svg`
/ `ai-agent-roles-flow-dark.svg` inlines these original characters with transparent monochrome
styling.
