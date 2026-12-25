/**
 * The reasoning-effort + input-modality knowledge base + wire-protocol
 * inference engine.
 *
 * Every model a third-party provider route serves must declare its
 * 'reasoningEfforts' (which DSH thinking levels it accepts, and the exact
 * string to send on the wire for each) before the composer's model picker
 * offers any reasoning control for it. This module answers "what should this
 * model's declaration be?" from three sources, in order:
 *
 *   1. An endpoint listing signal (when the route was probed): an explicit
 *      "does not reason", a modality disclosure, or a context length.
 *   2. A curated knowledge base keyed by model id/name patterns, carrying the
 *      exact level set, wire spellings, request modalities, and reference
 *      capacities known to work against that family of endpoints.
 *   3. Wire-protocol inference from the route's 'api' / 'baseURL', plus a
 *      conservative name heuristic for modalities, for families nothing else
 *      names.
 *
 * All outputs stay on the adapter's own vocabulary (THINKING_LEVELS,
 * INPUT_MODALITIES, the reasoningEfforts/input dict shapes) so a suggested
 * declaration can be written to llm-pi-ai settings with no translation step.
 * A suggestion is a *preset*: the user can accept it, tune it, or ignore it.
 * The plugin never silently overwrites a declaration the user already made.
 *
 * @module dsh-better-reasoning-effort/knowledge
 */

/** The canonical pi-ai escalation order accepted by llm-pi-ai. */
export const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const

export type ThinkingLevel = (typeof THINKING_LEVELS)[number]

/**
 * The request-modality vocabulary llm-pi-ai accepts on a model entry -- a
 * local mirror of pi-ai's MODALITY_GATE (text/image today). The core schema
 * refuses anything else at write time, and its drift gate forces the
 * vocabulary to grow exactly when pi-ai's Model['input'] does; the vocabulary
 * spec pins this mirror against upstream so the UI follows.
 */
export const INPUT_MODALITIES = ['text', 'image'] as const

export type InputModality = (typeof INPUT_MODALITIES)[number]

/** One level's wire spelling; null means "send nothing for this level". */
export type WireSpelling = string | null

/** A full reasoning-effort declaration value: level -> wire spelling. */
export type ReasoningEfforts = Partial<Record<ThinkingLevel, WireSpelling>>

/** A full input-modality declaration value: the modalities a model accepts. */
export type InputModalities = readonly InputModality[]

/** Reasoning-budget request-field spellings pi-ai accepts (older kernels reject them). */
export const THINKING_TOKEN_BUDGET_FIELDS = ['thinking_token_budget', 'thinking_budget', 'thinking_budget_tokens'] as const
export type ThinkingTokenBudgetField = (typeof THINKING_TOKEN_BUDGET_FIELDS)[number]

/** The compat fields this plugin may suggest (a subset of the profile schema). */
export interface CompatSuggestion {
  /** Wire format the endpoint speaks; omitted when unknown. */
  thinkingFormat?: string
  /** Whether the endpoint accepts a reasoning-effort-style parameter. */
  supportsReasoningEffort?: boolean
  /**
   * Whether pi-ai may rewrite the system prompt to the developer role for
   * reasoning models. Self-hosted relays get an explicit false (their
   * upstreams reject role:developer); official endpoints keep pi-ai's own
   * detection default by omitting the field.
   */
  supportsDeveloperRole?: boolean
  /**
   * Anthropic-messages protocol only: force adaptive thinking so the
   * declared efforts dispatch as `output_config.effort` instead of falling
   * into the older budget-based thinking path. pi-ai offers this field on
   * exactly the anthropic-messages compat gate, and the oracle models that
   * take an effort ladder all have adaptive thinking.
   */
  forceAdaptiveThinking?: boolean
  thinkingTokenBudgetField?: ThinkingTokenBudgetField
  supportsThinkingTokenBudget?: boolean
  vllmPriority?: number
  supportsMaxOutputTokens?: boolean
}

export const NEW_COMPAT_KEYS = ['thinkingTokenBudgetField', 'vllmPriority', 'supportsMaxOutputTokens'] as const

/** One knowledge-base entry: which model families it matches and what to declare. */
export interface KnowledgeEntry {
  /** Stable id (also used to de-duplicate user overrides). */
  id: string
  /** Model id/name patterns (lowercase substring match). */
  patterns: readonly string[]
  /**
   * Level set + wire spellings to declare. `false` marks a family the
   * official catalog serves WITHOUT any reasoning control (GPT-4o / GPT-4
   * generations): suggesting a ladder there would have the composer send
   * reasoning_effort and get a 400 from the real endpoint.
   */
  efforts: ReasoningEfforts | false
  /** Optional compat block to declare alongside the efforts. */
  compat?: CompatSuggestion
  /**
   * The model family takes an effort ladder on the anthropic-messages
   * protocol too: pi-ai only routes declared efforts to `output_config.effort`
   * when `forceAdaptiveThinking` is set, so this pin adds that compat block
   * on anthropic-messages routes (and nothing on any other protocol).
   */
  anthropicAdaptive?: boolean
  /**
   * Request modalities to declare, in core vocabulary. Absent = no modality
   * suggestion for this family. Wider support a gateway may serve (pdf,
   * audio, video) is recorded in 'note' until the core vocabulary grows.
   */
  input?: InputModalities
  /**
   * Reference context window in tokens (display-only advice; the official
   * capacity inputs are never auto-filled).
   */
  contextWindow?: number
  /** Reference max output tokens in tokens (display-only advice). */
  maxTokens?: number
  /**
   * The vendor's own default level for the family, when its docs name one
   * (the same research pass that recorded the ladders). Consumed by the
   * client's effort memory as the model-switch fallback: a switch to a model
   * with no remembered level re-applies the vendor default instead of leaving
   * the session on the host's "Default" (no-effort) state. Never guessed --
   * entries whose docs publish no default simply carry none.
   */
  defaultEffort?: ThinkingLevel
  /** Human note shown next to the suggestion (localized by the caller). */
  note?: string
}

/** What a provider route names about itself that inference can use. */
export interface RouteFacts {
  /** Wire protocol as configured ('api'), if any. */
  api?: string
  /** Endpoint URL, if any. */
  baseURL?: string
  /** Display name, if any. */
  displayName?: string
}

/** The endpoint facts a suggestion fuses, as the probe route reports them. */
export interface EndpointFacts {
  /** Tri-state reasoning signal: true / false / 'unknown' (listing silent). */
  reasoning: boolean | 'unknown'
  /** The listing field that produced the reasoning signal, null when none did. */
  source: string | null
  /**
   * The listing's input-modality disclosure, normalized to lowercase strings,
   * when the listing named such a field at all. Present-but-empty means the
   * field existed with no usable members; absent means the listing never
   * spoke about modalities (or the probe never ran) -- the tri-state
   * discipline: silence is not refusal.
   */
  input?: readonly string[]
  /** Context length the listing disclosed, when it carries one. */
  contextLength?: number
}

/** How a suggestion's input-modality part was derived. */
export type InputSource = 'knowledge' | 'endpoint' | 'heuristic'

/** A resolved suggestion for one model on one route. */
export interface EffortSuggestion {
  /**
   * The reasoning-effort declaration to write, if one is derivable. False
   * arrives when the endpoint explicitly reports the model does not reason.
   */
  efforts?: ReasoningEfforts | false
  /**
   * The vendor's own default level for the model, when the knowledge base
   * names one and the suggested ladder carries it. The effort memory uses it
   * as the model-switch fallback (see {@link KnowledgeEntry.defaultEffort}).
   */
  defaultEffort?: ThinkingLevel
  /** The compat block to write alongside, if any. */
  compat?: CompatSuggestion
  /** Request modalities to declare, when derivable. */
  input?: InputModalities
  /** Where the modality part came from -- its confidence rides this. */
  inputSource?: InputSource
  /** Reference context window (display-only; never auto-filled anywhere). */
  contextWindow?: number
  /** Reference max output tokens (display-only). */
  maxTokens?: number
  /** Whether a knowledge-base entry matched (vs protocol inference). */
  matched: boolean
  /** The knowledge entry id when one matched. */
  entryId?: string
  /** Human-readable source of the suggestion. */
  source: string
  /**
   * Overall confidence for the UI: high = knowledge base (wire values) and/or
   * an explicit endpoint signal; medium = endpoint confirmed reasoning but the
   * level ladder is inferred; low = protocol inference alone.
   */
  confidence: 'high' | 'medium' | 'low'
  /** The endpoint signal behind this suggestion, when one was supplied. */
  endpoint?: { reasoning: boolean | 'unknown'; source: string | null }
}

/**
 * The curated knowledge base. Patterns are lowercase substring matches against
 * the model id (and display name). First match wins, longest pattern wins.
 *
 * Sources of truth (per family; DeepSeek / OpenAI / Anthropic re-checked
 * 2026-12-26 against their current official docs, the rest 2026-08, then a
 * full 2026-12-26 refresh pass over every vendor's official pages): official
 * API docs --
 * api-docs.deepseek.com (news/pricing/thinking/vision/API reference),
 * developers.openai.com model pages + guides (platform.openai.com blocked;
 * Azure learn mirror cross-checked), platform.claude.com (effort page,
 * models overview, OpenAI-SDK compatibility page), ai.google.dev (thinking +
 * OpenAI-compat pages), docs.grok.com (model pages + reasoning capability;
 * docs.x.ai now redirects there), docs.mistral.ai (models + reasoning),
 * help.aliyun.com (Qwen model pages + deep-thinking + third-party model
 * pages for StepFun/MiniMax/GLM), docs.bigmodel.cn (thinking + model pages),
 * platform.kimi.com (models / use-thinking-models / use-reasoning-effort),
 * platform.stepfun.com (model pages + reasoning), volcengine.com/ark
 * (deep-thinking + model list), cloud.baidu.com (Qianfan deep-thinking),
 * cloud.tencent.com (TokenHub), plus first-party GitHub/HuggingFace cards
 * (openai/gpt-oss, mistralai/Mistral-5 + NemoChonk cards, Qwen/Qwen3.8-27B
 * + Qwen4-35B-A3B, Tencent-Hunyuan/Hy4 + Hy4-flash + Hy4.1-flash,
 * MiniMaxAI/MiniMax-M3.1-Flash, baidu/ERNIE-5.5-Flash-Preview) --
 * cross-checked against the public OpenRouter catalog (input_modalities,
 * supported_parameters) where noted. Capacities are REFERENCE values:
 * aggregators disagree, so the note says so where the spread is wide, and
 * families whose numbers stay contested simply carry none.
 */
export const KNOWLEDGE_BASE: readonly KnowledgeEntry[] = [
  {
    id: 'deepseek-v4-vision',
    // Must precede deepseek-v4 semantically -- guaranteed anyway by the
    // longest-boundary-hit rule, since these patterns are strictly longer.
    patterns: ['deepseek-v4-flash-vision', 'deepseek-v4-vision'],
    efforts: { off: 'none', low: 'low', high: 'high', max: 'max' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'deepseek', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 384_000,
    note: 'DeepSeek 视觉实验版 id（deepseek-v4-flash-vision-exp）。官方目录已标注该模型退役，名字仍被接受、由现行 deepseek-flash 提供服务——图片输入现已由 deepseek-flash 原生提供。',
  },
  {
    id: 'deepseek-v4-1-flash',
    // V4.1-Flash is DeepSeek's CURRENT flagship and it takes image input, which
    // the shared `deepseek-v4` stem cannot express: that entry carries the text
    // floor its pro/legacy siblings share, and one modal answer cannot be both.
    // This entry keys every V4.1 spelling, and it must stay ahead of the base
    // stem -- the longest-hit rule guarantees that, these patterns are strictly
    // longer -- so an id, or a display name, that says "V4.1 Flash" declares
    // images even when the relay invented the id itself.
    // 'deepseek-flash' is the CURRENT official id (2026-09-10) and belongs
    // here, not to the stem: the pricing page serves it as V4.1-Flash, and a
    // third-party reseller exposing DeepSeek's own model under that name means
    // the same model.
    patterns: ['deepseek-v4.1-flash', 'deepseek-flash'],
    efforts: { off: 'none', low: 'low', high: 'high', max: 'max' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'deepseek', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 384_000,
    note: 'DeepSeek-V4.1-Flash（2026-09-10 发布的现行官方模型，官方 id 为 deepseek-flash；2026-10-17 迭代为 V4.1-Flash-1017、2026-12-14 迭代为 V4.1-Flash-1214，API 与价格不变；25 万并发、**原生图片输入**）。V4.1 的各写法（deepseek-flash、deepseek-v4.1-flash、deepseek-v4-1-flash，以及带日期后缀的第三方变体）都归此条——纯文本的 deepseek-v4 主干不再吞掉它们。官方枚举同 V4 系：Off（thinking:"disabled"）/ Low / High / Max，默认 High；容量 1,048,576 上下文 / 最大输出 384K。来源：api-docs.deepseek.com 模型&价格、更新日志（2026-12-14）。',
  },
  {
    id: 'deepseek-v4',
    // One pattern covers the family's TEXT-floor members: every serving
    // suffixes the base id (deepseek-v4-flash, deepseek-v4-pro,
    // deepseek-v4-flash-free ...), so the shared stem keys them all --
    // including free/aggregator spellings the official catalog never lists.
    // Closing thinking is the 'thinking: disabled' object, so the off spelling
    // is a non-null placeholder that arms the deepseek format's disabled
    // branch. The placeholder must stay 'none': pi-ai's deepseek completions
    // branch only checks non-null (any string arms thinking:disabled), while
    // the same map rides the Responses API as reasoning.effort, whose official
    // DeepSeek values are none/low/high/max -- 'off' would be a 400 there.
    // The stem deliberately stops at 'deepseek-v4': the image-capable V4.1
    // generation keys its own strictly longer entry above, while this entry
    // keeps the retired deepseek-v4-flash spelling and the text-only
    // deepseek-v4-pro, whose declarations agree with its text floor.
    patterns: ['deepseek-v4'],
    efforts: { off: 'none', low: 'low', high: 'high', max: 'max' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'deepseek', supportsReasoningEffort: true },
    input: ['text'],
    contextWindow: 1_048_576,
    maxTokens: 384_000,
    note: 'DeepSeek 官方枚举 Low / High / Max（默认 High；minimal、medium、xhigh 兼容映射，ultra→max），Off 即 thinking:"disabled"（Responses API 下 off 以 reasoning.effort:"none" 表示）。本条目是 V4 家族的**纯文本**成员：deepseek-v4-pro（= DeepSeek-V4-Pro-0813，官方不支持图片）与已退役模型的兼容别名 deepseek-v4-flash（deepseek-v4-flash-vision-exp 另有视觉条目）。**收图的 V4.1-Flash（官方 id deepseek-flash）另有专门条目**，其 input 含 image。容量：1,048,576 上下文 / 最大输出 384K（393,216；默认非思考 8K、思考 64K、effort=max 时 128K）。',
  },
  {
    id: 'deepseek-v3',
    // deepseek-reasoner belongs to the R1 entry: it is the reasoning model's
    // API name and must not match here. The old alias pair
    // (deepseek-chat / deepseek-reasoner) was retired upstream in 2026-07;
    // the id patterns stay for third-party gateways still serving V3.x.
    patterns: ['deepseek-v3', 'deepseek-chat'],
    efforts: { off: 'none', high: 'high', max: 'max' },
    compat: { thinkingFormat: 'deepseek', supportsReasoningEffort: true },
    input: ['text'],
    contextWindow: 163_840,
    maxTokens: 65_536,
    note: 'DeepSeek V3 档位：Off / High / Max。官方已停售 V3 代（定价页仅剩 V4 三型），容量取目录现役值。',
  },
  {
    id: 'deepseek-r1',
    patterns: ['deepseek-r1', 'deepseek-reasoner'],
    // R1's reasoning cannot be switched off at the API level; the harness
    // treats it as a thinking model whose only declared level is the default.
    efforts: { high: 'high' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'deepseek', supportsReasoningEffort: true },
    input: ['text'],
    contextWindow: 163_840,
    maxTokens: 32_768,
    note: 'DeepSeek-R1 为推理模型，仅提供 High。官方已下架 R1 代，容量取目录 r1-0528 值。',
  },
  {
    id: 'openai-gpt-6-3-astra',
    patterns: ['gpt-6.3-astra', 'gpt-6.3'],
    // Official reasoning guide (2026-12): low/medium/high/xhigh/max, none
    // returns HTTP 400; omitting effort defaults to medium. Chat Completions
    // may reject max with HTTP 400 (unsupported_value) -- use xhigh there.
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_050_000,
    maxTokens: 128_000,
    note: 'GPT-6.3 Astra（2026-12 现行旗舰，2026-12-26 复核）：档位 Low / Medium(默认) / High / XHigh / Max——**没有 None 档**（官方原文：设为 none 返回 HTTP 400），默认 Medium。带图输入（官方另收音频、视频理解；核心词表仅含图），1,050,000 上下文 / 128,000 输出；新增 persistent reasoning（可工作至 24h）、音频理解与视频理解；不支持 Pro mode 与 Ultrafast mode；Chat Completions 下 max 可能 400，请改用 xhigh。来源：developers.openai.com 模型页与推理指南。',
  },
  {
    id: 'openai-gpt-6-2-astra',
    patterns: ['gpt-6.2-astra'],
    // Official model page: rejects none; the reasoning guide documents the
    // GPT-6 ladder as low/medium/high/xhigh/max. No default effort published
    // for the 6.2 pair (the guide only says to start integrations at medium).
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_050_000,
    maxTokens: 128_000,
    note: 'GPT-6.2 Astra：档位 Low / Medium / High / XHigh / Max——**没有 None 档**（官方模型页：设置 none 的请求被拒绝），官方未公布默认档（指南仅建议新接入从 medium 起步）。带图输入、1,050,000 上下文 / 128,000 输出；支持 Pro mode 与 Multi-agent beta。来源：developers.openai.com 模型页与 GPT-6.2 指南。',
  },
  {
    id: 'openai-gpt-6-2-sol',
    patterns: ['gpt-6.2-sol'],
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_050_000,
    maxTokens: 128_000,
    note: 'GPT-6.2 Sol：档位 Low / Medium / High / XHigh / Max——**没有 None 档**（官方模型页：设置 none 的请求被拒绝），官方未公布默认档。带图输入、1,050,000 上下文 / 128,000 输出；官方定位为日常与 agent 负载的性价比主力。来源：developers.openai.com 模型页。',
  },
  {
    id: 'openai-gpt-6-1-terra',
    patterns: ['gpt-6.1-terra'],
    efforts: { off: 'none', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_050_000,
    maxTokens: 128_000,
    note: 'GPT-6.1 Terra（2026-12 官方旗舰四型之一）：档位 None / Low / Medium(默认) / High / XHigh / Max（官方模型页原文）；带图输入、1,050,000 上下文 / 128,000 输出；视觉推理与 computer use 定位。来源：developers.openai.com 模型页。',
  },
  {
    id: 'openai-gpt-6-1-sol',
    patterns: ['gpt-6.1-sol'],
    // Official page: low/medium/high/xhigh/max, medium default; guide adds
    // that GPT-6.1 Sol does not support none or minimal.
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_050_000,
    maxTokens: 128_000,
    note: 'GPT-6.1 Sol：档位 Low / Medium(默认) / High / XHigh / Max——**没有 None 与 Minimal**（官方推理指南明言）；带图输入、1,050,000 上下文 / 128,000 输出；官方定位为接近 Astra 性能、成本更低的复杂任务模型。来源：developers.openai.com 模型页与推理指南。',
  },
  {
    id: 'openai-gpt-6-luna',
    patterns: ['gpt-6-luna'],
    efforts: { off: 'none', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_050_000,
    maxTokens: 128_000,
    note: 'GPT-6 Luna（2026-12 现行最高性价比型）：档位 None / Low / Medium(默认) / High / XHigh / Max（官方模型页原文）；带图输入、1,050,000 上下文 / 128,000 输出；Chat Completions 仅在 reasoning_effort=none 时支持函数调用。来源：developers.openai.com 模型页。',
  },
  {
    id: 'openai-gpt-6-sol',
    patterns: ['gpt-6-sol'],
    efforts: { off: 'none', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_050_000,
    maxTokens: 128_000,
    note: 'GPT-6 Sol：档位 None / Low / Medium(默认) / High / XHigh / Max（官方模型页原文）；带图输入、1,050,000 上下文 / 128,000 输出；面向复杂编程与 agent 工作流，已被 GPT-6.1 Sol 接替但仍在售。来源：developers.openai.com 模型页。',
  },
  {
    id: 'openai-gpt-6-2-cyber',
    patterns: ['gpt-6.2-cyber'],
    // Daybreak Red security model; its page publishes no effort line and the
    // input is TEXT ONLY (unlike GPT-6 Cyber). Conservative intersection of
    // the GPT-6 ladder: low/medium/high/xhigh (no none, max withheld).
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' },
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text'],
    contextWindow: 1_050_000,
    maxTokens: 128_000,
    note: 'GPT-6.2 Cyber（Daybreak Red 授权安全模型）：官方模型页未单列 effort 值域，按 GPT-6 同代保守档 Low / Medium / High / XHigh；**纯文本输入**（官方页 Input modalities: text）、1,050,000 上下文 / 128,000 输出；仅 Responses API。来源：developers.openai.com 模型页。',
  },
  {
    id: 'openai-gpt-6-cyber',
    patterns: ['gpt-6-cyber'],
    // Daybreak Red security model; page publishes no effort line. Ladder is
    // the conservative GPT-6 intersection; text+image input per model page.
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' },
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_050_000,
    maxTokens: 128_000,
    note: 'GPT-6 Cyber（Daybreak Red 授权安全模型）：官方模型页未单列 effort 值域，按 GPT-6 同代保守档 Low / Medium / High / XHigh；带图输入、1,050,000 上下文 / 128,000 输出；仅 Responses API。来源：developers.openai.com 模型页。',
  },
  {
    id: 'openai-gpt-5-2',
    patterns: ['gpt-5.2'],
    // gpt-5.2 (2025-12) took 'none' as the explicit no-thinking value
    // (replacing gpt-5's 'minimal') and added xhigh; its default is none.
    efforts: { off: 'none', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' },
    defaultEffort: 'off',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 400_000,
    maxTokens: 128_000,
    note: 'GPT-5.2 档位：None / Low / Medium / High / XHigh（默认 None）。官方另支持 PDF 输入（核心词表暂不含）。gpt-5.2-pro 官方页未单列档位行，按本条目同档处理；gpt-5.2-codex 见单独条目。',
  },
  {
    id: 'openai-gpt-5-2-codex',
    // The codex variant's official model page names low/medium/high/xhigh
    // only -- NO none -- so the shared gpt-5.2 entry must not claim an off
    // for it (a 'none' request would 400). Longer pattern wins over 'gpt-5.2'.
    patterns: ['gpt-5.2-codex'],
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' },
    // OpenAI's API default for the codex line is medium (Inspect AI's
    // per-model default table, aligned with developers.openai.com).
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 400_000,
    maxTokens: 128_000,
    note: 'GPT-5.2-Codex 档位：Low / Medium / High / XHigh（无 None 档，勿勾 Off），带图输入、400K。官方已于 2026-07-23 关停（保留模式供网关残留）。',
  },
  {
    id: 'openai-gpt-5-6',
    patterns: ['gpt-5.6'],
    // gpt-5.6 spans the full modern ladder including max; the sol/luna/terra
    // variants share it (official reasoning guide: values "can include none
    // minimal low medium high xhigh, and max").
    efforts: { off: 'none', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_050_000,
    maxTokens: 128_000,
    note: 'GPT-5.6（别名即 sol）档位：None / Low / Medium(默认) / High / XHigh / Max；sol/luna/terra 同档，带图输入。',
  },
  {
    id: 'openai-gpt-5-5',
    patterns: ['gpt-5.5'],
    // gpt-5.5 defaults to medium (official reasoning guide) and tops out at
    // xhigh; the -pro variant drops none/low (medium/high/xhigh only).
    efforts: { off: 'none', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_050_000,
    maxTokens: 128_000,
    note: 'GPT-5.5 档位：None / Low / Medium(默认) / High / XHigh，带图输入。pro 变体仅 Medium / High(默认) / XHigh 且仅 Responses API。',
  },
  {
    id: 'openai-gpt-5-4',
    patterns: ['gpt-5.4'],
    // Official model page: none (default) / low / medium / high / xhigh;
    // pro drops none+low and is Responses-only; mini/nano sit on 400K.
    efforts: { off: 'none', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' },
    defaultEffort: 'off',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_050_000,
    maxTokens: 128_000,
    note: 'GPT-5.4 档位：None(默认) / Low / Medium / High / XHigh，带图输入。pro 变体仅 Medium(默认)/High/XHigh；mini/nano 为 400K 上下文；nano 已于 2026-10-01 弃用、2027-04-01 关停（推荐 gpt-6-luna）。',
  },
  {
    id: 'openai-gpt-5-3',
    patterns: ['gpt-5.3'],
    // Official model page: low / medium / high / xhigh only -- no none.
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 400_000,
    maxTokens: 128_000,
    note: 'GPT-5.3-Codex 档位：Low / Medium / High / XHigh（无 None 档），带图输入、400K；官方 2026-10-01 宣布弃用、2027-04-01 关停，推荐迁移 gpt-6.2-sol；gpt-5.3-chat 已关停（见 chat 条目）。',
  },
  {
    id: 'openai-gpt-5-1',
    patterns: ['gpt-5.1'],
    // gpt-5.1 (2025-11): none replaces minimal; no xhigh outside codex-max.
    // The codex variants split into their own entry: their official pages
    // publish no effort line, and the codex line's 5.2/5.3 successors take
    // no none -- so the conservative declaration there drops both none and
    // xhigh (see openai-gpt-5-1-codex).
    efforts: { off: 'none', low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'off',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 400_000,
    maxTokens: 128_000,
    note: 'GPT-5.1 档位：None / Low / Medium / High（默认 None）。官方 2026-10-01 宣布弃用、2027-04-01 关停，推荐迁移 gpt-6.2-sol（保留模式供网关残留）。',
  },
  {
    id: 'openai-gpt-5-1-codex',
    // Official model pages for 5.1-codex / -codex-max / -codex-mini publish no
    // reasoning-effort line (unlike gpt-5.1 itself); the codex successors
    // 5.2/5.3 are low/medium/high/xhigh without none, so none is NOT declared
    // here either. xhigh is likewise unproven for 5.1-codex (the 5.1 page's
    // own ladder stops at high) and is withheld.
    patterns: ['gpt-5.1-codex'],
    efforts: { low: 'low', medium: 'medium', high: 'high' },
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 400_000,
    maxTokens: 128_000,
    note: 'GPT-5.1-Codex 系列：官方模型页未单列 effort 值域，按同代保守档 Low / Medium / High（无 None；xhigh 未证实）。如端点支持 xhigh/none 可手调。',
  },
  {
    id: 'openai-gpt-5',
    patterns: ['gpt-5'],
    // The 2025-08 first generation: minimal is the floor, there is no none,
    // and the default (medium) thinks -- so no off level is offered.
    efforts: { minimal: 'minimal', low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 400_000,
    maxTokens: 128_000,
    note: 'GPT-5 初代档位：Minimal / Low / Medium / High，无关闭档。官方已于 2026-12-11 关停 GPT-5 / mini / nano / pro（保留模式供网关残留）。',
  },
  {
    id: 'openai-chat',
    // Non-reasoning chat lines across generations: they take no
    // reasoning_effort at all (official model pages list no "Reasoning").
    // Official ids are the *-chat-latest snapshots; the bare -chat spellings
    // stay for gateways serving them. gpt-5-chat-latest was removed upstream
    // on 2026-07-23 and gpt-chat-latest has no model page anymore -- the
    // patterns persist for compatibility only.
    patterns: [
      'gpt-5.1-chat-latest', 'gpt-5.2-chat-latest', 'gpt-5.3-chat-latest', 'gpt-5-chat-latest',
      'gpt-chat-latest', 'gpt-5-chat', 'gpt-5.1-chat', 'gpt-5.2-chat', 'gpt-5.3-chat',
    ],
    efforts: false,
    input: ['text', 'image'],
    contextWindow: 128_000,
    maxTokens: 16_384,
    note: '-chat 系列（官方 id 为 gpt-5.x-chat-latest）为非推理聊天模型，不支持 effort 参数（勿勾思考档）；官方支持图片输入，128K / 16,384 输出。该系列已全部关停（5.1/5.0 chat 于 2026-07-23、5.2/5.3 chat 于 2026-08-10），现役 ChatGPT Instant 模型为 chat-latest（400K / 128K，见官方目录），本条仅保留供网关残留匹配。',
  },
  {
    id: 'openai-o',
    // The o-series scheduled-removal notice (2026-06-11): o1/o1-pro/o3-mini/
    // o4-mini are removed 2026-10-23 and o3/o3-pro on 2026-12-11, with
    // gpt-5.6-sol / gpt-5.6-terra replacing them; the tokens stay for
    // gateways and local deployments still serving them, and match only on
    // word boundaries (see matchKnowledgeBase), so 'o1' hits 'o1-mini' but
    // not 'ko1'.
    patterns: ['o1', 'o3', 'o4'],
    // o-series had no none: not sending the parameter meant medium (think
    // on), so no off level is offered.
    efforts: { low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 200_000,
    maxTokens: 100_000,
    note: 'OpenAI o 系档位：Low / Medium / High。官方已全部关停（o1/o1-pro/o3-mini/o4-mini 于 2026-10-23 移除、o3/o3-pro 于 2026-12-11 移除），网关残留仍可命中；多数 o 系端点收图（o3-mini 例外）。',
  },
  {
    id: 'openai-gpt-oss',
    // Official README: configurable reasoning effort low / medium / high
    // (CLI default: low); official model page: 131,072 context and exactly
    // the same 131,072 max output tokens, text input only.
    patterns: ['gpt-oss'],
    efforts: { low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'low',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text'],
    contextWindow: 131_072,
    maxTokens: 131_072,
    note: 'GPT-OSS 开源权重（Ollama/vLLM 常见）：reasoning effort Low / Medium / High，纯文本，131K 上下文 / 131K 输出。2026-09 复核：官方模型页现在写 Chat Completions = Not supported、无图片输入（默认 Low 来自官方 CLI，不是 API 页），因此这里不再声明 Off。',
  },
  {
    id: 'openai-gpt-6-astra',
    // Longest-pattern-wins keeps this ahead of the 5.x entries; 'astra' is the
    // only stable token an aggregator is likely to expose.
    patterns: ['gpt-6-astra', 'gpt-6'],
    // Official reasoning guide: none returns HTTP 400 on this model, and the
    // model page lists low/medium/high/xhigh/max. Official docs publish no
    // default effort for it, so none is recorded rather than guessed.
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_050_000,
    maxTokens: 128_000,
    note: 'GPT-6 Astra（GPT-6 初代，2026-12 已被 GPT-6.3 Astra 接替、仍在售）：档位 Low / Medium / High / XHigh / Max——**没有 None 档**（官方原文：设为 none 返回 HTTP 400），因此本条目不声明 Off。带图输入，1,050,000 上下文 / 128,000 输出；AI 官方默认档位未公布，故不填。工具调用需走 Responses API。来源：developers.openai.com 模型页与推理指南。',
  },
  {
    id: 'openai-gpt-5-6-cyber',
    // Before the family entry: cyber's model page publishes NO effort line and
    // limits Chat Completions, so the family ladder (which includes none/max)
    // must not be offered for it.
    patterns: ['gpt-5.6-cyber'],
    // Conservative: the codex-style successors publish no none, and cyber's
    // page publishes nothing at all -- declare the intersection the other 5.6
    // variants agree on, plus xhigh (every published 5.6 ladder carries it).
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' },
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 400_000,
    maxTokens: 128_000,
    note: 'GPT-5.6-Cyber：官方模型页未单列 effort 值域（不等于不支持），故按同代保守档 Low / Medium / High / XHigh；该型号仅 Responses API，带图输入、400K 上下文。官方支持的其他档位可手调后应用。',
  },
  {
    id: 'openai-gpt-4o',
    // Boundary matching keeps 'gpt-4' from hitting 'gpt-4o', so the vision
    // generation needs its own entry. gpt-4.1 keeps its own entry below
    // (1M context, larger output cap).
    patterns: ['gpt-4o'],
    // GPT-4o is not a reasoning model (official catalog lists no reasoning,
    // the API refuses reasoning_effort): suggest `false` so the editor
    // marks the row "does not reason" instead of wiring a rejected ladder.
    efforts: false,
    input: ['text', 'image'],
    contextWindow: 128_000,
    maxTokens: 16_384,
    note: 'GPT-4o 代际：非推理模型，不支持 effort 参数（勿勾思考档）；图片输入全系标配，128K / 16,384 输出。官方 2026-10-14 宣布弃用、2027-01-14 关停，推荐迁移 gpt-6-luna。',
  },
  {
    id: 'openai-gpt-4-1',
    // Official model page: 1,047,576 context / 32,768 max output, text+image
    // on every variant (4.1 / mini / nano alike -- the old "nano is
    // text-only" claim was wrong). No reasoning step at all.
    patterns: ['gpt-4.1'],
    efforts: false,
    input: ['text', 'image'],
    contextWindow: 1_047_576,
    maxTokens: 32_768,
    note: 'GPT-4.1 全系（含 mini/nano）：非推理模型，不支持 effort 参数；官方 1,047,576 上下文 / 32,768 输出，全系带图输入。官方 2026-10-14 宣布弃用 4.1 / 4.1-mini（2027-01-14 关停），4.1-nano 已于 2026-10-23 关停。',
  },
  {
    id: 'openai-gpt-4-turbo-preview',
    // The preview snapshot is text-only (later turbo snapshots take images;
    // the shared preview spelling must not claim them). Longest-boundary-hit
    // keeps it ahead of 'gpt-4-turbo'.
    patterns: ['gpt-4-turbo-preview'],
    efforts: false,
    input: ['text'],
    contextWindow: 128_000,
    maxTokens: 4_096,
    note: 'GPT-4 Turbo Preview：非推理模型，纯文本输入（正式 turbo 快照支持图片，见下条），128K。官方已于 2026-03-26 关停。',
  },
  {
    id: 'openai-gpt-4-turbo',
    patterns: ['gpt-4-turbo'],
    efforts: false,
    input: ['text', 'image'],
    contextWindow: 128_000,
    maxTokens: 4_096,
    note: 'GPT-4 Turbo：非推理模型，官方支持图片输入，128K / 4,096 输出。官方已于 2026-10-23 关停。',
  },
  {
    id: 'openai-gpt',
    patterns: ['gpt-4', 'gpt-3.5'],
    // Same reasoning as gpt-4o above: the GPT-4/3.5 generations take no
    // reasoning_effort -- suggest `false` rather than a rejected ladder.
    // gpt-4 remains text-only (8K window); the vision-bearing 4o/4.1/turbo
    // lines have their own entries.
    efforts: false,
    input: ['text'],
    note: 'GPT-4/3.5 代际：非推理模型，不支持 effort 参数（勿勾思考档）。gpt-4-turbo/4.1 起支持图片，见单独条目；官方已于 2026-10-23 关停 gpt-4 与 gpt-3.5-turbo（保留模式供网关残留），新代请用 GPT-6 系（见 openai-gpt-6-* 条目）。',
  },
  {
    id: 'anthropic-claude-5-2',
    // 2026-12 official lineup: Fable 5.2 / Mythos 5.2 take all five effort
    // levels (low/medium/high/xhigh/max), adaptive thinking always on, and
    // default to high. Longer patterns than the 5.0 entry, so they win.
    patterns: ['claude-fable-5-2', 'claude-mythos-5-2'],
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'high',
    compat: { supportsReasoningEffort: true },
    anthropicAdaptive: true,
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxTokens: 128_000,
    note: 'Claude Fable 5.2 / Mythos 5.2（2026-12 现行最新，Fable 5.2 面向高难度推理与长程 agent）：档位 Low / Medium / High(默认) / XHigh / Max，自适应思考常开（不接受 enabled/disabled），1M 上下文 / 128K 输出；支持会话中途改档（per-message output_config）。来源：platform.claude.com 模型总览、Fable 5.2 / Mythos 5.2 模型页与 effort 页。',
  },
  {
    id: 'anthropic-claude-opus-5-6',
    patterns: ['claude-opus-5-6'],
    // Official effort page: Opus 5.6 defaults to medium (one of the four
    // models that do); adaptive thinking always on, full five-level ladder.
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'medium',
    compat: { supportsReasoningEffort: true },
    anthropicAdaptive: true,
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxTokens: 128_000,
    note: 'Claude Opus 5.6（2026-12 官方推荐默认模型）：档位 Low / Medium(默认) / High / XHigh / Max，自适应思考常开，1M 上下文 / 128K 输出；$4/$20 每百万 token，知识截止 Oct 2026。来源：platform.claude.com 模型总览、Opus 5.6 模型页与 effort 页。',
  },
  {
    id: 'anthropic-claude-opus-5-5',
    patterns: ['claude-opus-5-5'],
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'medium',
    compat: { supportsReasoningEffort: true },
    anthropicAdaptive: true,
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxTokens: 128_000,
    note: 'Claude Opus 5.5：档位 Low / Medium(默认) / High / XHigh / Max，自适应思考常开，1M 上下文 / 128K 输出；$4/$20，知识截止 Jun 2026；Opus 4.5 的官方推荐迁移目标之一。来源：platform.claude.com Opus 5.5 模型页与 effort 页。',
  },
  {
    id: 'anthropic-claude-sonnet-5-6',
    patterns: ['claude-sonnet-5-6'],
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'medium',
    compat: { supportsReasoningEffort: true },
    anthropicAdaptive: true,
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxTokens: 128_000,
    note: 'Claude Sonnet 5.6（2026-12 现行 Sonnet）：档位 Low / Medium(默认) / High / XHigh / Max，自适应思考常开（disabled/between_tools 返回 400），1M 上下文 / 128K 输出；$2/$10。来源：platform.claude.com Sonnet 5.6 模型页与 effort 页。',
  },
  {
    id: 'anthropic-claude-sonnet-5-5',
    patterns: ['claude-sonnet-5-5'],
    // Sonnet 5.5: adaptive only, thinking cannot be disabled (disabled → 400),
    // defaults to high, and is the only model accepting "between_tools".
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'high',
    compat: { supportsReasoningEffort: true },
    anthropicAdaptive: true,
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxTokens: 128_000,
    note: 'Claude Sonnet 5.5：档位 Low / Medium / High(默认) / XHigh / Max，自适应思考（disabled 返回 400；官方唯一接受 between_tools 的模型，可在 high 及以下关闭前置思考），1M 上下文 / 128K 输出。来源：platform.claude.com Sonnet 5.5 模型页与 thinking 配置表。',
  },
  {
    id: 'anthropic-claude-haiku-5-5',
    patterns: ['claude-haiku-5-5'],
    // First Haiku with an effort ladder: all five levels, default medium;
    // adaptive thinking, "disabled" allowed only at high or lower.
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'medium',
    compat: { supportsReasoningEffort: true },
    anthropicAdaptive: true,
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxTokens: 128_000,
    note: 'Claude Haiku 5.5（Haiku 线首个支持 effort 的模型）：档位 Low / Medium(默认) / High / XHigh / Max，自适应思考（thinking.type=disabled 仅在 high 及以下可用，xhigh/max 下禁用会 400），1M 上下文 / 128K 输出。来源：platform.claude.com Haiku 5.5 模型页、effort 页与 thinking 配置表。',
  },
  {
    id: 'anthropic-claude-5',
    // Claude 5th generation (fable/mythos/opus-5/sonnet-5, 2026): adaptive
    // thinking with an effort ladder that adds xhigh and max; the fable and
    // mythos entries think always-on, so no off level. Mythos Preview is
    // split into its own entry: it takes max but NOT xhigh (official effort
    // matrix), so the shared ladder's xhigh would be a 400.
    patterns: ['claude-fable-5', 'claude-mythos-5', 'claude-opus-5', 'claude-sonnet-5'],
    // Ladder per the official effort matrix (platform.claude.com
    // docs/build-with-claude/effort). NOTE: Anthropic's own OpenAI-SDK
    // compatibility layer IGNORES reasoning_effort (thinking is driven by
    // its own param, on by default for Claude 5) -- the declaration bites
    // on third-party gateways that map it; on the native
    // anthropic-messages protocol, anthropicAdaptive pins the compat that
    // makes pi-ai dispatch these as output_config.effort.
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'high',
    // No thinkingFormat: pi-ai has no 'anthropic' member, and the
    // openai-completions compat gate that takes thinkingFormat is not the
    // protocol an Anthropic endpoint speaks.
    compat: { supportsReasoningEffort: true },
    anthropicAdaptive: true,
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxTokens: 128_000,
    note: 'Claude 5 代（Fable 5 / Mythos 5 / Opus 5 / Sonnet 5）档位：Low / Medium / High(默认) / XHigh / Max；Fable 5.1 与 Mythos 5.1 见单独条目，Mythos Preview 仅至 Max。1M 上下文 / 128K 输出（Batch 300K）。官方支持 PDF 输入。注意：Anthropic 官方 OpenAI 兼容层会忽略 effort 参数，声明在第三方网关映射时生效。',
  },
  {
    id: 'anthropic-claude-5-1',
    // Ahead of the claude-5 entry, whose 'claude-fable-5' / 'claude-mythos-5'
    // patterns are prefixes of these ids and would win the equal-length tie.
    // Same ladder and default as the 5.0 generation per the official effort
    // page; the meaningful difference is behavioural (these two are the
    // models allowed to change effort mid-conversation), which this plugin
    // does not declare per model.
    patterns: ['claude-fable-5-1', 'claude-mythos-5-1'],
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'high',
    compat: { supportsReasoningEffort: true },
    anthropicAdaptive: true,
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxTokens: 128_000,
    note: 'Claude Fable 5.1 / Mythos 5.1：官方档位 Low / Medium / High(默认) / XHigh / Max，自适应思考常开（不接受 enabled/disabled）。1M 上下文 / 128K 输出；这两型也是官方唯一允许会话中途改档的（需 beta header，本插件不涉及）。',
  },
  {
    id: 'anthropic-claude-mythos-preview',
    // Official effort matrix: max is available, xhigh is NOT (the matrix's
    // xhigh list covers Fable 5 / Mythos 5 / Opus 5 / Opus 4.8 / Opus 4.7 /
    // Sonnet 5 only).
    patterns: ['claude-mythos-preview'],
    efforts: { low: 'low', medium: 'medium', high: 'high', max: 'max' },
    // Anthropic's effort page: the API default is HIGH across the whole
    // supported list (omitting effort behaves exactly as high).
    defaultEffort: 'high',
    compat: { supportsReasoningEffort: true },
    anthropicAdaptive: true,
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxTokens: 128_000,
    note: 'Claude Mythos Preview：官方档位 Low / Medium / High / Max（无 XHigh），1M 上下文。',
  },
  {
    id: 'anthropic-claude-opus-4-high',
    patterns: ['claude-opus-4-8', 'claude-opus-4-7'],
    // Official effort page: Opus 4.7/4.8 take the full ladder including
    // xhigh and max (xhigh is the recommended coding start on 4.7).
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'high',
    compat: { supportsReasoningEffort: true },
    anthropicAdaptive: true,
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxTokens: 128_000,
    note: 'Claude Opus 4.7/4.8 档位：Low / Medium / High(默认) / XHigh / Max；xhigh 为官方推荐的编码起步档。1M 上下文。',
  },
  {
    id: 'anthropic-claude-4-6',
    patterns: ['claude-opus-4-6', 'claude-sonnet-4-6'],
    // Official effort page: the 4.6 generation supports max but NOT xhigh
    // ("some models that support max don't support xhigh").
    efforts: { low: 'low', medium: 'medium', high: 'high', max: 'max' },
    defaultEffort: 'high',
    compat: { supportsReasoningEffort: true },
    anthropicAdaptive: true,
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxTokens: 128_000,
    note: 'Claude 4.6 代档位：Low / Medium / High / Max（无 XHigh——官方明言「支持 max 的部分型号不支持 xhigh」）。1M 上下文。',
  },
  {
    id: 'anthropic-claude-opus-4-5',
    // The only extended-thinking-only model in Anthropic's official effort
    // support list (claude-opus-4-5-20251101): effort works alongside
    // budget_tokens, and the max/xhigh columns of the official matrix do not
    // name it -- so the ladder tops out at high.
    patterns: ['claude-opus-4-5'],
    efforts: { low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'high',
    compat: { supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 200_000,
    maxTokens: 64_000,
    note: 'Claude Opus 4.5：官方 effort 支持列表（20251101 快照），档位 Low / Medium / High（无 XHigh/Max），可与 budget_tokens 并用；200K / 64K。官方 2026-11-23 宣布弃用、2027-01-22 退休，推荐迁移 Opus 5.6 或 Opus 5.5。',
  },
  {
    id: 'anthropic-claude',
    // Everything else in the Claude line: 3.x and the 4.5-generation
    // Sonnet/Haiku. Anthropic's official effort support list names exactly
    // fable-5 / mythos-5 / mythos-preview / opus-5 / opus-4-8 / opus-4-7 /
    // opus-4-6 / sonnet-5 / sonnet-4-6 / opus-4-5-20251101 -- none of the
    // models matching this entry take the effort parameter (their thinking
    // rides thinking.type), so a ladder here would be refused. `false` is
    // the honest "no effort control" declaration, matching the openai-chat
    // convention.
    patterns: ['claude'],
    efforts: false,
    input: ['text', 'image'],
    contextWindow: 200_000,
    maxTokens: 64_000,
    note: 'Claude 3.x 与 Haiku 4.5 等：官方 effort 参数不支持（官方支持清单现为 Fable/Mythos 5.x、Opus 5.6/5.5/5/4.7/4.8/4.6/4.5、Sonnet 5.6/5.5/5/4.6、Haiku 5.5），思考由 thinking.type 控制——勿勾思考档。参考容量 200K / 64K。Sonnet 4.5 已于 2026-11-30 退休，Opus 4 / 4.1 已于 2026-06-15 / 08-05 退休；Haiku 4.5 仍可用。',
  },
  {
    id: 'google-gemini-4-carbon',
    // Gemini 4 (2026-12): thinking_level low/medium/high only (minimal is
    // NOT supported on carbon; xhigh is not either), default medium, thinking
    // cannot be turned off. OpenAI-compat maps reasoning_effort 1:1.
    patterns: ['gemini-4-carbon'],
    efforts: { low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 65_536,
    note: 'Gemini 4 Carbon（2026-12 现行最强推理型）：thinking_level 档位 Low / Medium(默认) / High（**无 minimal、无 xhigh**，传 minimal 返回 400 INVALID_ARGUMENT），思考不可关闭；输入文本/图像/音频/视频/文档（核心词表仅含图）；1M 上下文，默认同步输出上限 64K（background 模式可至 1M）。来源：ai.google.dev Gemini 模型页、thinking 页与 OpenAI 兼容页。',
  },
  {
    id: 'google-gemini-4-neon',
    patterns: ['gemini-4-neon'],
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 65_536,
    note: 'Gemini 4 Neon：thinking_level 档位 Low / Medium / High(默认) / XHigh（无 minimal，传 minimal 返回 400），思考不可关闭；1M 上下文、默认同步输出 64K（background 可至 1M）；多模态输入（文本/图像/音频/视频/文档）。来源：ai.google.dev Gemini 模型页、thinking 页与 OpenAI 兼容页。',
  },
  {
    id: 'google-gemini-helium',
    patterns: ['gemini-helium'],
    // Helium is the ONLY Gemini 4 model accepting minimal.
    efforts: { minimal: 'minimal', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 65_536,
    note: 'Gemini Helium（官方 id 为 gemini-helium，不带 4 前缀）：thinking_level 档位 Minimal / Low / Medium / High(默认) / XHigh——**Gemini 4 中唯一支持 minimal 的型号**（其余 4 系传 minimal 返回 400）；思考不可关闭；1M 上下文、默认同步输出 64K；多模态输入。来源：ai.google.dev Gemini 模型页、thinking 页与 OpenAI 兼容页。',
  },
  {
    id: 'google-gemini-4-hydrogen',
    patterns: ['gemini-4-hydrogen'],
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 65_536,
    note: 'Gemini 4 Hydrogen：thinking_level 档位 Low / Medium / High(默认) / XHigh（无 minimal），思考不可关闭；1M 上下文、默认同步输出 64K；多模态输入。来源：ai.google.dev Gemini 模型页与 thinking 页。',
  },
  {
    id: 'google-gemini-4-argon',
    // Deprecated: since 2026-12-15 API requests route to gemini-4-carbon at
    // Carbon rates; new projects cannot call it. Kept with Carbon's ladder.
    patterns: ['gemini-4-argon'],
    efforts: { low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 65_536,
    note: 'Gemini 4 Argon：**已弃用**——AI Studio 不可选，2026-12-15 起现有项目的请求自动路由至 gemini-4-carbon（按 Carbon 费率），新项目不可调用；档位按 Carbon 的 Low / Medium / High。来源：ai.google.dev Gemini 模型页。',
  },
  {
    id: 'google-gemini-3-8-flash',
    patterns: ['gemini-3.8-flash'],
    efforts: { low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 65_536,
    note: 'Gemini 3.8 Flash（上一代 Flash）：thinking_level 档位 Low / Medium(默认) / High——**不支持 minimal**（官方明言 minimal 不适用于 gemini-3.8-flash），思考不可关闭。来源：ai.google.dev thinking 页。',
  },
  {
    id: 'google-gemini-3-6-flash',
    patterns: ['gemini-3.6-flash'],
    efforts: { minimal: 'minimal', low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 65_536,
    note: 'Gemini 3.6 Flash：thinking_level 档位 Minimal / Low / Medium(默认) / High，思考不可关闭。来源：ai.google.dev thinking 页。',
  },
  {
    id: 'google-gemini-3-5-flash-lite',
    patterns: ['gemini-3.5-flash-lite'],
    efforts: { minimal: 'minimal', low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'minimal',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 65_536,
    note: 'Gemini 3.5 Flash-Lite（2.5 代 Flash 的官方替代目标）：thinking_level 档位 Minimal(默认) / Low / Medium / High，思考不可关闭。来源：ai.google.dev thinking 页与模型页。',
  },
  {
    id: 'google-gemini-3-1-flash-lite',
    patterns: ['gemini-3.1-flash-lite'],
    efforts: { minimal: 'minimal', low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'minimal',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 65_536,
    note: 'Gemini 3.1 Flash-Lite：thinking_level 档位 Minimal(默认) / Low / Medium / High，思考不可关闭。来源：ai.google.dev thinking 页。',
  },
  {
    id: 'google-gemini-3-1-pro',
    patterns: ['gemini-3.1-pro'],
    efforts: { low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 65_536,
    note: 'Gemini 3.1 Pro（官方 id gemini-3.1-pro-preview）：thinking_level 档位 Low / Medium / High(默认)，思考不可关闭。来源：ai.google.dev thinking 页。',
  },
  {
    id: 'google-gemini-3-flash',
    patterns: ['gemini-3-flash'],
    efforts: { minimal: 'minimal', low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 65_536,
    note: 'Gemini 3 Flash（官方 id gemini-3-flash-preview）：thinking_level 档位 Minimal / Low / Medium / High(默认)，思考不可关闭。来源：ai.google.dev thinking 页。',
  },
  {
    id: 'google-gemini-2-5-flash-lite',
    // The only current Gemini with thinking OFF by default, and the only
    // family that can turn thinking off at all (2.5 non-Pro via "none").
    patterns: ['gemini-2.5-flash-lite'],
    efforts: { off: 'none', low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'off',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 65_536,
    note: 'Gemini 2.5 Flash-Lite：thinking 默认**关闭**，可用 reasoning_effort=none 关闭；档位 Low / Medium / High。2.5 系列现已限制访问（仅此前活跃用户可用）；gemini-2.5-pro / gemini-2.5-flash 已弃用并分别路由至 gemini-3.8-flash / gemini-3.5-flash-lite。来源：ai.google.dev 模型页、thinking 页与 OpenAI 兼容页。',
  },
  {
    id: 'google-gemini',
    patterns: ['gemini'],
    // Gemini over the OpenAI-compat layer maps reasoning_effort per family
    // (3.1+/3.x -> thinking_level, 2.5 -> thinking_budget). The official
    // compatibility sheet is a full grid (minimal / low / medium / high x
    // family), but the declared ladder stays low/medium/high: the safest
    // universal set, since minimal lands on a non-native value on Gemini
    // 3.1 Pro and none is reserved for 2.5 non-Pro. Users wanting the finer
    // grid tune by hand.
    efforts: { low: 'low', medium: 'medium', high: 'high' },
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 65_536,
    note: 'Gemini 通用安全档（未命中具体型号条目时的兜底）：Low / Medium / High。官方 OpenAI 兼容映射另收 minimal（2.5 系映射 1,024 预算、3.1 Flash-Lite/3 Flash 原生 minimal、3.1 Pro 落 low）；none 仅能关 2.5 非 Pro，2.5 Pro 与 3/4 代不可关。具体型号（Gemini 4 系、3.8/3.6 Flash、Flash-Lite、3.1 Pro 等）另有专门条目；官方另收音频/视频/PDF。',
  },
  {
    id: 'xai-grok-4-7',
    // Re-checked 2026-12-26 against the first-party model page (docs.x.ai now
    // redirects to docs.grok.com): grok-4.7 supports low/medium/high/xhigh,
    // defaults to high, and cannot be disabled (none returns 400). 500K
    // context, text+image input.
    patterns: ['grok-4.7'],
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 500_000,
    note: 'Grok 4.7（官方现行旗舰，2026-12-26 复核官方模型页）：档位 Low / Medium / High(默认) / XHigh，思考**不可关闭**（none 返回 400）；带图输入、500K 上下文、知识截止 2026-05；官方未公布最大输出，不写。来源：docs.grok.com 模型页与 reasoning 指南。',
  },
  {
    id: 'xai-grok-high',
    patterns: ['grok-4.6'],
    // grok-4.6 adds xhigh on top of low/medium/high (default) and cannot
    // close thinking (docs.x.ai model page + reasoning capability page).
    // (An earlier pass read grok-4.7 as 404 upstream; it shipped later --
    // see the entry above.)
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 500_000,
    note: 'Grok 4.6 档位：Low / Medium / High(默认) / XHigh，思考不可关闭；带图输入、500K 上下文。Grok 4.7 见上一条（此前记为"不存在"，已随发布作废）。',
  },
  {
    id: 'xai-grok-4-5',
    // grok-4.5 keeps the three-step ladder (default high) with image input
    // and a 500K context window; an xhigh request is silently treated as
    // high (official reasoning page), so it is not declared here.
    patterns: ['grok-4.5'],
    efforts: { low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 500_000,
    note: 'Grok 4.5 档位：Low / Medium / High(默认)，思考不可关闭；带图输入。官方模型页现把 xhigh 列入 supported，但 reasoning 指南明言 4.5 上 xhigh 会被静默按 High 处理，故不单独声明。',
  },
  {
    id: 'xai-grok-4-3',
    // Official reasoning-capability pages: grok-4.3 documents FOUR effort
    // levels (none / low / medium / high) with a 1M context window; the
    // deprecated grok-4-fast/grok-4-1-fast/grok-4-0709 slugs redirect to
    // grok-4.3 at low/none. The old "no none for 4.3" reading of the docs
    // was wrong and is fixed here.
    patterns: ['grok-4.3'],
    // Official models page (docs.x.ai model JSON): supportedEfforts now
    // spans none/low/medium/high/XHIGH with defaultEffort "low" -- xhigh
    // joined the ladder after the 2026-08 pass, and low is the default.
    efforts: { off: 'none', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' },
    defaultEffort: 'low',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    note: 'Grok 4.3：官方五级 reasoning effort（None / Low(默认) / Medium / High / XHigh），仅本型号接受 none 关闭思考；1M 上下文、带图输入；grok-4-fast 等旧 slug 2026-05-15 起自动重定向到本型号。来源：docs.grok.com 模型页与 reasoning 指南。',
  },
  {
    id: 'xai-grok',
    // grok-4.5 (and 4.1-fast etc.) take the standard three-step ladder;
    // grok-4 and older reject reasoning_effort outright -- gateways serving
    // them will refuse the value and the user can clear it by hand. Grok
    // 4/4.1 and grok-3 retired 2026-05-15 (redirected to grok-4.3), and
    // grok-build-0.1 (early-access coding model) publishes no effort
    // contract.
    patterns: ['grok'],
    efforts: { low: 'low', medium: 'medium', high: 'high' },
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text'],
    note: 'Grok 通用档位：Low / Medium / High。初代 grok-4、grok-4.20 与 grok-build-0.1 不接受该参数（grok-4 系与 grok-3 已于 2026-05-15 退役并重定向至 4.3）；grok-4.20-multi-agent 的四档控制的是 agent 数量而非思考深度。新旧代际请优先选 4.5/4.6/4.3；多模态变体按需勾选图片。',
  },
  {
    id: 'mistral-5',
    // Mistral 5 Flash / Nano (NemoChonk family), released 2026-12-17 in
    // public preview. Official model pages + HF cards: 1M context, 256K max
    // output, text+image input, reasoning_effort Low / High / Max (default
    // High). No "none": the models always reason.
    patterns: ['mistral-5-flash', 'mistral-5-nano', 'mistral-5-0-flash', 'mistral-5-0-nano', 'mistral-5'],
    efforts: { low: 'low', high: 'high', max: 'max' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxTokens: 262_144,
    note: 'Mistral 5 Flash（422B-A24B）/ 5 Nano（95B-A7B，官方 id mistral-5-flash / mistral-5-nano，别名 -5-0-*），2026-12-17 发布（Public Preview，与 NVIDIA Nemotron Coalition 联合预训练）：档位 Low / High(默认) / Max，始终推理、无 none 档；带图输入、1M 上下文 / 256K 最大输出。来源：docs.mistral.ai 模型页与 HuggingFace 官方模型卡（NemoChonk-Flash / Nano）。',
  },
  {
    id: 'mistral-large-4',
    // Mistral Large 4 (v26.10, released 2026-10-05): 1M context, text+image.
    // Official reasoning page: low/medium/high only, default high; none,
    // minimal, xhigh and max are rejected (not aliases).
    patterns: ['mistral-large-4', 'mistral-large-latest'],
    efforts: { low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    note: 'Mistral Large 4（v26.10，2026-10-05 发布，1.05T-A52B 开源权重）：档位 Low / Medium / High(默认，官方明言省略时用 high)——**不接受 none / minimal / xhigh / max**；始终推理（最低 low）。带图输入、1M 上下文。Mistral Large 3 已于 2026-10-31 弃用（2027-04-30 退役）。来源：docs.mistral.ai 模型页与 reasoning 文档。',
  },
  {
    id: 'mistral-magistral',
    // The native magistral line is a run-together thinking family with no
    // reasoning_effort control of its own (its thinking is driven by
    // prompt_mode / always-on), and Mistral marked the whole line
    // deprecated on 2026-07-28 (phased out through mid-2026; reasoning now
    // rides the generalist models). `false` is the honest "no effort
    // control" declaration; gateways that happen to map an effort
    // parameter onto magistral ids can be tuned by hand.
    patterns: ['magistral'],
    efforts: false,
    input: ['text'],
    contextWindow: 32_768,
    maxTokens: 32_768,
    note: 'Magistral 原生思考线（无 effort 参数，为 prompt_mode 语义），官方已于 2026-07-28 声明弃用、逐步撤出；现役推理走 mistral-small-2603 / mistral-medium-3-5 的 reasoning_effort（见下条）。',
  },
  {
    id: 'mistral-medium-3',
    // Official reasoning page + mistral-common request.py (the first-party
    // protocol enum) name the reasoning_effort models: values are exactly
    // none/high. The API ids today are mistral-medium-3-5 (Medium 3.5's
    // model page names the dotted spelling too) and mistral-small-2603
    // (Mistral Small 4); mistral-small-latest is its alias. The dated
    // "small-2506" builds are retiring and are NOT matched; the bare
    // 'mistral-medium-3' stem was dropped so the 3.1 generation (no
    // reasoning_effort) does not get the ladder.
    // Normalization folds '.' and '-' to the same space, so the one dotted
    // spelling also keys the API id (mistral-medium-3-5).
    patterns: ['mistral-medium-3.5', 'mistral-small-latest', 'mistral-small-2603'],
    efforts: { off: 'none', high: 'high' },
    // mistral-common's ModelSettings defaults reasoning_effort to None --
    // the endpoint's no-parameter behaviour IS the none/off level.
    defaultEffort: 'off',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    note: 'Mistral 现役推理档：None / High——官方 reasoning 文档对 Small 4（mistral-small-2603，256K 上下文、带图）与 Medium 3.5（mistral-medium-3-5）给出 none / high 两档。Medium 3.5 已于 2026-10-31 弃用（2027-04-30 退役，推荐迁移 Large 4）；Mistral 5 / Large 4 另有专门条目。',
  },
  {
    id: 'qwen-4',
    // Qwen4 (2026-12): qwen4-max (flagship, 2.4T-A71B) and qwen4-35b-a3b
    // (open-weight, 35B-A3B). Official DashScope API page: reasoning_effort
    // low / high / xhigh, default high; minimal->low, medium->high,
    // max->xhigh; none / enable_thinking=false closes thinking. Both take
    // text/image/video input and 1M context.
    patterns: ['qwen4', 'qwen-4'],
    efforts: { off: null, low: 'low', high: 'high', xhigh: 'xhigh' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'qwen', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxTokens: 262_144,
    note: 'Qwen4 系（2026-12 现行旗舰）：qwen4-max（2.4T-A71B）与开源款 qwen4-35b-a3b（35B-A3B）。官方 reasoning_effort 档位 Low / High(默认) / XHigh——minimal→low、medium→high、max→xhigh，none 或 enable_thinking=false 关闭思考；混合思考模式默认开启。输入文本/图像/视频（核心词表仅含图），1M 上下文；最大输出 qwen4-max 为 131,072（非思考）/ 262,144（思考+输出），35B-A3B 为 128K / 256K。来源：help.aliyun.com qwen4-max 模型页、qwen4-35b-a3b 模型页、DashScope API 参考与 Qwen4-35B-A3B HF 模型卡。',
  },
  {
    id: 'qwen-3-7',
    // Qwen3.7 / 3.6 / 3.5 (2026-05 .. 2026-02): official deep-thinking doc
    // lists them as hybrid thinking models defaulting ON, controlled by
    // enable_thinking + thinking_budget; no reasoning_effort ladder is
    // documented for these generations. Plus/Max/Flash take text/image/video.
    patterns: ['qwen3.7', 'qwen3.6', 'qwen3.5'],
    efforts: { off: null, high: 'high' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'qwen' },
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    note: 'Qwen3.7 / 3.6 / 3.5（2026 上半年各代；Qwen3.7-Plus/Max/Flash、3.6-Plus/Flash、3.5-Plus/Flash 等）：混合思考、默认开启，用 enable_thinking 开关 + thinking_budget 控制（无 reasoning_effort 档位，开=High）；原生图像/视频输入（核心词表仅含图）；1M 上下文（开源 3.5 小尺寸为 256K）。来源：help.aliyun.com 深度思考文档与各模型页。',
  },
  {
    id: 'qwen-vision',
    // The DashScope vision lines: -vl suffixes and QvQ. Normalization folds
    // 'qwen2.5-vl' to 'qwen2 5 vl', hence the spelled-out middle pattern.
    // Note the modern generations (3.8-max / 3.7-plus / 3.7-flash and the
    // 3.5-omni line) are multimodal too -- see the qwen-3-8 entry and the
    // plain qwen entry note.
    patterns: ['qwen-vl', 'qwen2-vl', 'qwen2-5-vl', 'qwen3-vl', 'qvq'],
    // DashScope takes NO reasoning_effort: thinking is the enable_thinking
    // boolean -- pi-ai's 'qwen' format dispatches exactly that switch.
    // Commercial Model Studio deployments default enable_thinking to TRUE
    // (help.aliyun.com) -- the on state, which is High here.
    efforts: { off: null, high: 'high' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'qwen' },
    input: ['text', 'image'],
    contextWindow: 131_072,
    maxTokens: 8_192,
    note: '通义视觉线（Qwen-VL/QvQ）：enable_thinking 开关（开=High），收图。qwen3-vl 容量更大，按需上调。',
  },
  {
    id: 'qwen-3-8',
    // The 3.8 generation moved from the bare enable_thinking switch to an
    // official reasoning_effort ladder: the Qwen3.8 README ("Flexible
    // Thinking Control"), the Qwen3.8-27B model card, the Qwen3.8-Flash-Next
    // card and the qwen.ai Flash-Next blog all document reasoning_effort
    // with xhigh as the DEFAULT (xhigh/medium/low), alongside the
    // per-request enable_thinking toggle (chat_template_kwargs on
    // open-weight serving). qwen3.8-max stays the current flagship (1M
    // context; Model Studio lists it under image/video understanding), so
    // the plain qwen entry's text-only declaration must not claim it.
    patterns: ['qwen3.8'],
    efforts: { off: null, low: 'low', medium: 'medium', xhigh: 'xhigh' },
    defaultEffort: 'xhigh',
    compat: { thinkingFormat: 'qwen', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    note: 'Qwen 3.8 系（qwen3.8-max 已列为旧版模型但仍可用；含 qwen3.8-flash / qwen3.8-omni-flash / 开源 qwen3.8-27b、qwen3.8-2.4t-a95b）：官方 reasoning_effort 档位 XHigh(默认) / Medium / Low（max→xhigh、high→xhigh、minimal→low，none 映射 enable_thinking=false）；原生多模态（图像/视频理解，视频未入核心词表）。1M 上下文 / 128K 最大输出（max/flash）。27B 与 Flash-Next 开源款见单独条目。来源：help.aliyun.com DashScope API 参考、模型页与 HF 模型卡。',
  },
  {
    id: 'qwen-3-8-27b',
    // Open-weight dense release (2026-08-14, HF Qwen/Qwen3.8-27B model
    // card): "native vision-language model", 262,144 context natively
    // "extensible up to 1,000,000 tokens", reasoning_effort xhigh (default)
    // / medium / low with per-request thinking disable. Longer than the
    // bare 'qwen3.8' pattern, so it wins for -27B ids.
    patterns: ['qwen3.8-27b'],
    efforts: { off: null, low: 'low', medium: 'medium', xhigh: 'xhigh' },
    defaultEffort: 'xhigh',
    compat: { thinkingFormat: 'qwen', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 262_144,
    note: 'Qwen3.8-27B（dense，2026-08-14 开源）：官方 reasoning_effort 档位 XHigh(默认) / Medium / Low，thinking 默认开、可按请求关；原生图像+视频理解（视频未入核心词表）。262,144 原生上下文、官方声明可扩至 1M。来源：HF Qwen/Qwen3.8-27B 模型卡。',
  },
  {
    id: 'qwen-3-8-flash-next',
    // Open-weight experimental architecture preview (HF
    // Qwen/Qwen3.8-Flash-Next card + the qwen.ai blog): the
    // Qwen4-underpinning hybrid (QSA, n-gram embedding; 125B with 6B
    // activated), native vision encoder, 262,144 context natively
    // extensible to 1M. Thinking control identical to the 3.8 generation:
    // enable_thinking toggle plus reasoning_effort xhigh (default) /
    // medium / low. Longest pattern, so it wins for -flash-next ids.
    patterns: ['qwen3.8-flash-next'],
    efforts: { off: null, low: 'low', medium: 'medium', xhigh: 'xhigh' },
    defaultEffort: 'xhigh',
    compat: { thinkingFormat: 'qwen', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 262_144,
    note: 'Qwen3.8-Flash-Next（125B-A6B 实验架构，Qwen4 前身）：官方 reasoning_effort 档位 XHigh(默认) / Medium / Low + enable_thinking 开关；原生视觉（Vision Encoder）。262,144 原生上下文、可扩至 1M。来源：HF 模型卡与 qwen.ai 官方博客。',
  },
  {
    id: 'qwen',
    patterns: ['qwen', 'qwq'],
    // DashScope takes NO reasoning_effort: thinking is the enable_thinking
    // boolean (plus thinking_budget) -- pi-ai's 'qwen' format dispatches
    // exactly that switch, so the ladder is honestly open/close with one
    // nominal thinking level. QwQ is think-always; clearing the off level
    // there is one click. Commercial DashScope defaults enable_thinking to
    // TRUE (open-weight serving defaults to false) -- the on state is High.
    efforts: { off: null, high: 'high' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'qwen' },
    input: ['text'],
    contextWindow: 1_000_000,
    maxTokens: 65_536,
    note: '通义千问通用条目（Qwen3.7 / 3.6 / 3.5 及更早）：enable_thinking 开关 + thinking_budget（无 reasoning_effort 档），开=High；3.6/3.7 代的 Plus/Flash 亦原生多模态（图像/视频），如接入请按需勾选图片。现役旗舰 Qwen4 与 Qwen3.8 系另有专门条目（见 qwen-4 / qwen-3-8）；视觉线见 qwen-vision 条目。',
  },
  {
    id: 'glm-vision',
    // Zhipu's vision lines: glm-4v / glm-4.6v / glm-4.5v / glm-5v. Longer
    // than the plain 'glm' patterns, so they win for those ids.
    // 'glm-4-6v' (not 'glm-46v'): normalization folds 'glm-4.6v' to
    // 'glm 4 6v', so the pattern must carry the same inner separator; the
    // same fold gives 'glm-4.5v' -> 'glm 4 5v'.
    patterns: ['glm-4v', 'glm-4-6v', 'glm-4-5v', 'glm-4-1v', 'glm-5v'],
    efforts: { off: null, high: 'high' },
    // GLM-4.5V is forced-thinking and the 4.x line defaults to enabled
    // (docs.bigmodel.cn thinking page) -- the on state is High.
    defaultEffort: 'high',
    compat: { thinkingFormat: 'zai' },
    input: ['text', 'image'],
    contextWindow: 131_072,
    maxTokens: 32_768,
    note: '智谱视觉线（GLM-4V/4.1V-Thinking/4.5V/4.6V/5V-Turbo）：thinking 开关（开=High），收图。GLM-4.5V 为强制思考（传 disabled 报错，请手动删 Off 档）；GLM-4.6V 128K 上下文、GLM-5V-Turbo 200K 上下文。来源：docs.bigmodel.cn 模型概览。',
  },
  {
    id: 'glm-5-4',
    // GLM-5.4 (2026-12 flagship, Loop Transformer): official thinking page
    // says GLM-5.4 / 5.3 / 5.3-Flash(X) accept ONLY low/high/max for
    // reasoning_effort (anything else errors), thinking.type only enabled
    // (disabled errors), default & recommended max. 1M ctx / 128K out,
    // video/image/text/file input.
    patterns: ['glm-5.4'],
    efforts: { low: 'low', high: 'high', max: 'max' },
    defaultEffort: 'max',
    compat: { thinkingFormat: 'zai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 131_072,
    note: 'GLM-5.4（2026-12 现行旗舰，首款 Loop Transformer 架构，750B 基座）：**强制思考**（thinking.type 仅 enabled，传 disabled 报错）；reasoning_effort 档位 Low / High / Max（其余值报错），默认与推荐 Max。输入视频/图像/文本/文件（视频/文件未入核心词表，图片可勾），1M 上下文 / 128K 最大输出。来源：docs.bigmodel.cn GLM-5.4 模型页与深度思考文档。',
  },
  {
    id: 'glm-5-3-flash',
    // Official model page (docs.bigmodel.cn/cn/guide/models/vlm/glm-5.3-flash,
    // page dated 2026-08-28): input modalities "视频、图像、文本、文件", 1M
    // context / 128K max output, and "thinking.type 仅支持 enabled" — forced
    // thinking, no off switch. "文本参数与 GLM-5.3 保持一致" gives the flash
    // variant the 5.3 ladder (low/high/max). Native multimodal (320B), which
    // the text-only glm-5.3 entry must NOT claim — hence this separate entry;
    // the longer pattern wins over plain 'glm-5.3'. FlashX / FlashX-Legal are
    // listed under the same VLM page (FlashX ~200 tok/s).
    patterns: ['glm-5.3-flash', 'glm-5.3-flashx', 'glm-5.3-flashx-legal'],
    efforts: { low: 'low', high: 'high', max: 'max' },
    defaultEffort: 'max',
    compat: { thinkingFormat: 'zai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 131_072,
    note: 'GLM-5.3-Flash / FlashX / FlashX-Legal（320B，官方文档 vlm 分类）：强制思考（thinking.type 仅 enabled，不支持关闭），文本参数与 GLM-5.3 一致——档位 Low / High / Max（默认 Max）。输入模态：视频、图像、文本、文件（视频/文件未入核心词表，图片可勾）。官方 1M 上下文 / 128K 最大输出。来源：docs.bigmodel.cn 模型页与深度思考文档。',
  },
  {
    id: 'glm-5-3',
    patterns: ['glm-5.3'],
    // glm-5.3 accepts exactly max/high/low; anything else (including the
    // 5.2 ladder's minimal/none) errors, and thinking cannot be disabled.
    // The API reference names reasoning_effort's default as max.
    efforts: { low: 'low', high: 'high', max: 'max' },
    defaultEffort: 'max',
    compat: { thinkingFormat: 'zai', supportsReasoningEffort: true },
    input: ['text'],
    contextWindow: 1_048_576,
    maxTokens: 131_072,
    note: 'GLM-5.3 档位：Low / High / Max（强制思考，其余值报错）。官方容量 1M / 128K。',
  },
  {
    id: 'glm-5-2',
    patterns: ['glm-5.2'],
    // glm-5.2 takes the widest ladder in the wild: none/minimal/low/medium/
    // high/xhigh/max (default max). The zai format arms thinking:disabled
    // for off and sends the effort for the rest.
    efforts: { off: 'none', minimal: 'minimal', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'max',
    compat: { thinkingFormat: 'zai', supportsReasoningEffort: true },
    input: ['text'],
    contextWindow: 1_048_576,
    maxTokens: 131_072,
    // Official capability page: none/minimal stop thinking, low/medium map
    // to high, xhigh maps to max -- all seven spellings are accepted.
    note: 'GLM-5.2 档位：None / Minimal / Low / Medium / High / XHigh / Max（官方映射：Low·Medium→High、XHigh→Max、None·Minimal=停止思考）。视觉线见 glm-vision 条目。',
  },
  {
    id: 'glm',
    patterns: ['glm', 'zhipu', 'chatglm'],
    // GLM 4.x: thinking.type enabled/disabled only, no effort ladder --
    // the zai format sends exactly that switch (and no effort value,
    // because supportsReasoningEffort is not declared). GLM-4.5/4.6
    // default to enabled (hybrid reasoning: the model decides per
    // request) -- the on state is High.
    efforts: { off: null, high: 'high' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'zai' },
    input: ['text'],
    note: 'GLM 通用（GLM-5.1 / GLM-5 / GLM-5-Turbo / GLM-4.7 / GLM-4.6 / GLM-4.5 等）：thinking 开关（无 effort 档），开=High；effort 阶梯仅 GLM-5.2 及以上支持（见 GLM-5.4 / 5.3 / 5.3-Flash / 5.2 条目）。注意 GLM-5.4 / 5.3 / 5.3-Flash 已**不再支持关闭思考**（传 disabled 报错），GLM-4.7 与 GLM-4.5V 同样强制思考（请手动删 Off 档）。视觉线见 glm-vision 条目。来源：docs.bigmodel.cn 深度思考文档。',
  },
  {
    id: 'kimi-k3',
    patterns: ['kimi-k3', 'kimi-k3.1'],
    // kimi-k3 / kimi-k3.1-pro: top-level reasoning_effort low/high/max
    // (default max), always thinking -- the thinking object is not supported
    // at all (platform.kimi.com 2026-12). K3.1 Pro is the current flagship.
    efforts: { low: 'low', high: 'high', max: 'max' },
    defaultEffort: 'max',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    note: 'Kimi K3 / K3.1 Pro（kimi-k3.1-pro 与 -highspeed 为 2026-12 现行旗舰，3T 级参数；kimi-k3 为上一代 2.8T 旗舰）：档位 Low / High / Max(默认 Max)，走顶层 reasoning_effort；始终推理、不支持 thinking 参数，Preserved Thinking 常开。原生视觉理解，1M 上下文（Kimi 官方未单列最大输出，不提供）。来源：platform.kimi.com 模型列表、思考模型与推理强度文档。',
  },
  {
    id: 'kimi-k2-vision',
    // K2.5/K2.6 are multimodal thinking models with a toggleable
    // thinking.type switch (official use-thinking-models table); K2.5 was
    // re-verified as MULTIMODAL on 2026-08-24 (the old "text-only" note was
    // wrong). Longer patterns beat the plain 'kimi' stem below.
    patterns: ['kimi-k2.6', 'kimi-k2.5'],
    efforts: { off: null, high: 'high' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'deepseek' },
    input: ['text', 'image'],
    contextWindow: 262_144,
    note: 'Kimi K2.5/K2.6 视觉代：thinking.type 开关（默认开、可关），开=High；带视觉，256K。K2.5 已下线；K2.6 已停止向新注册用户提供、预计 2026-12 月底全面下线（保留模式供网关残留）。K2.7 Code 始终思考，见单独条目。',
  },
  {
    id: 'kimi-k27-code',
    // K2.7 Code (and its highspeed twin) ALWAYS think: thinking.type only
    // accepts "enabled", sending "disabled" errors -- so no Off level.
    patterns: ['kimi-k2.7'],
    efforts: { high: 'high' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'deepseek' },
    input: ['text', 'image'],
    contextWindow: 262_144,
    note: 'Kimi K2.7 Code（含高速版）：始终思考——thinking.type 仅接受 enabled（传 disabled 报错），无 Off 档；带视觉，256K。已停止向新注册用户提供（2026-11-01 前注册仍可用），预计 2026-12 月底全面下线。',
  },
  {
    id: 'kimi-moonshot-v1-vision',
    // Legacy Moonshot V1 vision variants (official model list): plain
    // generation models with no thinking control, but they DO accept images
    // -- the generic 'moonshot' pattern must not declare text-only for them.
    patterns: ['moonshot-v1-8k-vision', 'moonshot-v1-32k-vision', 'moonshot-v1-128k-vision'],
    efforts: false,
    input: ['text', 'image'],
    note: 'Moonshot V1 视觉旧代（8k/32k/128k 各一）：无思考控件（生成模型）、支持图片输入；该线已停止对新用户开放（2026-08-31 全量下线，网关残留仍可命中）。',
  },
  {
    id: 'kimi',
    // k2.5/2.6 use the DeepSeek-shaped thinking.type enabled/disabled
    // switch, which the 'deepseek' format dispatches; the old k2 preview
    // ids and moonshot-v1 names are retired upstream (2026-05/08) but live
    // on gateways. Effort ladders are not part of their contract.
    patterns: ['kimi', 'moonshot'],
    efforts: { off: null, high: 'high' },
    compat: { thinkingFormat: 'deepseek' },
    input: ['text'],
    contextWindow: 262_144,
    note: 'Kimi 通用：thinking 开关（无 effort 档），开=High。k2 系列 2026-05-25 下线、kimi-latest 2026-01-28 下线、moonshot-v1 系 2026-08-31 全量下线；kimi-k2.5 已下线，k2.6 / k2.7-code 预计 2026-12 月底全面下线（网关残留仍可命中；moonshot-v1 本身非思考模型）。K3 / K3.1 Pro 见 kimi-k3 条目，视觉代与 K2.7 Code 见单独条目。来源：platform.kimi.com 模型列表。',
  },
  {
    id: 'hunyuan-hy3',
    // Open-weight contract (Tencent-Hunyuan/Hy3 README): reasoning_effort
    // travels inside chat_template_kwargs as "no_think" (default) / "low" /
    // "high"; the same README's spec table states a 256K context length.
    patterns: ['hy3'],
    efforts: { low: 'low', high: 'high' },
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text'],
    contextWindow: 262_144,
    note: '混元 hy3：开源契约经 chat_template_kwargs.reasoning_effort = no_think(默认)/low/high；官方模型卡 256K 上下文（295B MoE，2026 开源）。',
  },
  {
    id: 'hunyuan-hy4-preview',
    // Open-weight contract (Tencent-Hunyuan/Hy4-preview README): reasoning
    // defaults to "high" (deep chain-of-thought) and is disabled with
    // extra_body={"chat_template_kwargs": {"reasoning_effort": "no_think"}}
    // — the same chat-template channel as hy3, with the default flipped to
    // high. The spec table states a 1M context length; the model is a
    // 770B-A49B MoE with Gated DSA attention. Preview is text-only
    // (pipeline_tag text-generation); the GA Hy4 added vision.
    patterns: ['hy4-preview', 'hy-4-preview'],
    efforts: { off: 'no_think', high: 'high' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text'],
    contextWindow: 1_000_000,
    note: '混元 Hy4 preview（2026-08 预览版，纯文本）：官方 README——reasoning 默认 high（深度思考），关闭经 chat_template_kwargs.reasoning_effort=no_think；官方规格表 1M 上下文（770B-A49B MoE，Gated DSA）。low 档官方未列，不声明。来源：tencent/Hy4-preview 官方模型卡。',
  },
  {
    id: 'hunyuan-hy4',
    // Hy4 GA (2026-11-04): 770B-A49B MoE, text+image input, 1M context.
    // Official HF card: reasoning_effort accepts "no_think" and "high",
    // defaults to high. Same contract as preview plus vision.
    patterns: ['hy4'],
    efforts: { off: 'no_think', high: 'high' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    note: '混元 Hy4 正式版（2026-11-04 发布）：770B-A49B MoE，首次引入视觉理解（文本+图像输入）、computer use，1M 上下文；官方模型卡——reasoning_effort 接受 no_think / high，默认 high；无 low 等其他档。来源：tencent/Hy4 官方模型卡与腾讯官方发布。',
  },
  {
    id: 'hunyuan-hy4-flash',
    // Hy4 Flash (2026-11-16, 220B total incl. 64B Engram / 12B active) and
    // Hy4.1 Flash (2026-12-24): text+image, 1M context, reasoning_effort
    // "high" (default) and "no_think" per their official HF cards.
    patterns: ['hy4-flash', 'hy4.1-flash', 'hy-4-1-flash'],
    efforts: { off: 'no_think', high: 'high' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    note: '混元 Hy4 Flash / Hy4.1 Flash（2026-11-16 发布 Flash、2026-12-24 开源迭代 4.1 Flash；220B 总参含 64B Engram、12B 激活）：原生文本+图像输入、1M 上下文；官方模型卡——reasoning_effort 接受 no_think / high，默认 high；无 low 等其他档。来源：tencent/Hy4-flash 与 tencent/Hy4.1-flash 官方模型卡。',
  },
  {
    id: 'step-5',
    // Step 5 GA (2026-12-01, 600B-A27B sparse MoE): official model page lists
    // reasoning_effort low/medium/high/xhigh/max (no off, thinking always
    // on), 1M context, 64K max output, text+image+video input. The docs
    // recommend high for daily use and xhigh for harder tasks; no explicit
    // default is published, so defaultEffort stays unset.
    patterns: ['step-5'],
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxTokens: 65_536,
    note: '阶跃 Step 5 正式版（官方 id step-5，2026-12-01 发布，600B-A27B）：档位 Low / Medium / High / XHigh / Max（官方推荐日常 high、复杂任务 xhigh；未公布默认档，不写），思考不可关闭；原生文本/图片/视频输入（视频未入核心词表）；1M 上下文、64K 最大输出；支持 Chat Completions / Messages / Responses 三种 API。来源：platform.stepfun.com Step 5 模型页与推理模型指南。',
  },
  {
    id: 'step-5-preview',
    // Step 5 Preview (2026-09-20): official page lists low/medium/high only
    // (no xhigh/max), 1M context, 64K output, text+image+video, thinking
    // cannot be disabled. Kept for gateways still serving the preview id.
    patterns: ['step-5-preview'],
    efforts: { low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxTokens: 65_536,
    note: '阶跃 Step 5 Preview（官方 id step-5-preview，2026-09-20 预览发布，已被正式版 step-5 接替）：档位 Low / Medium / High（官方页仅列三档），思考不可关闭；原生图片 + 视频输入；1M 上下文、64K 最大输出。来源：platform.stepfun.com Step 5 Preview 模型页与推理模型指南。',
  },
  {
    id: 'step-3-7',
    // StepFun step-3.7 is the vision-capable generation; 3.5 stayed
    // text-only on the official serving plan.
    patterns: ['step-3.7', 'step-3.6'],
    efforts: { low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 262_144,
    note: '阶跃 Step 3.7 Flash（198B-A11B）/ 3.6 档位：Low / Medium(默认推荐) / High，思考不可关闭；原生图片+视频理解；256K 上下文（输入+输出总和上限）。来源：platform.stepfun.com Step 3.7 Flash 模型页与推理模型指南。',
  },
  {
    id: 'step-3-5',
    // step-3.5-flash (official listing): only low/high, text-only.
    patterns: ['step-3.5'],
    efforts: { low: 'low', high: 'high' },
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text'],
    contextWindow: 262_144,
    note: '阶跃 Step-3.5 Flash 档位：Low / High（纯文本推理旗舰）。上下文为输入+输出总和上限。',
  },
  {
    id: 'step',
    // StepFun step-3.x: reasoning_effort low/medium/high (default medium);
    // thinking cannot be turned off, only tuned.
    patterns: ['step-3', 'step-2'],
    efforts: { low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text'],
    note: '阶跃 Step 档位：Low / Medium / High（默认 Medium，不可关闭）。3.6/3.7 视觉代见单独条目。',
  },
  {
    id: 'doubao-seed-2-2',
    // Volcengine Ark deep-thinking doc (re-checked 2026-12-26): seed-2-2
    // turbo / coze-2-2-turbo / seed-evolving share default high; minimal
    // closes thinking, medium maps to high, xhigh maps to max. Ark model list:
    // 1024K context, 256K max output, multimodal understanding.
    patterns: ['doubao-seed-2-2', 'coze-2-2', 'doubao-seed-evolving'],
    efforts: { off: 'none', low: 'low', high: 'high', max: 'max' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 262_144,
    note: '豆包 Seed 2.2 Turbo（doubao-seed-2-2-turbo-261215）/ coze-2-2-turbo / doubao-seed-evolving：官方 reasoning.effort 档位 Low / High(默认) / Max——minimal 与 none 关闭思考，medium→high、xhigh→max；thinking.type 支持 enabled(默认)/disabled。1024K 上下文 / 256K 最大输出，多模态理解（文本+图像）。来源：volcengine.com 火山方舟深度思考文档与模型列表。',
  },
  {
    id: 'doubao-seed-2-1',
    // Ark doc: 2.1 pro/lite (260915) and 2.1 turbo (260628) default high;
    // minimal closes thinking, none maps to minimal, xhigh/max map to high.
    patterns: ['doubao-seed-2-1'],
    efforts: { off: 'none', low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 262_144,
    note: '豆包 Seed 2.1（Pro / Lite 260915、Turbo 260628）：官方 reasoning.effort 档位 Low / Medium / High(默认)——minimal 与 none 关闭思考，xhigh/max 映射为 high；thinking.type 支持 enabled(默认)/disabled。Pro/Lite 1024K 上下文、Turbo 256K，最大输出均 256K；多模态理解（文本+图像）。来源：volcengine.com 火山方舟深度思考文档与模型列表。',
  },
  {
    id: 'doubao-seed-2-0',
    // Ark doc: 2.0 lite/mini/pro (260428/260215) + character (260628) default
    // medium; same mapping as 2.1. Ark model list: 256K ctx, 128K output.
    patterns: ['doubao-seed-2-0', 'doubao-seed-character'],
    efforts: { off: 'none', low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'medium',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 262_144,
    maxTokens: 131_072,
    note: '豆包 Seed 2.0（Lite / Mini 260428、Pro 260215）与 doubao-seed-character-260628：官方 reasoning.effort 档位 Low / Medium(默认) / High——minimal 与 none 关闭思考，xhigh/max 映射为 high；256K 上下文 / 128K 最大输出；多模态理解（文本+图像）。来源：volcengine.com 火山方舟深度思考文档与模型列表。',
  },
  {
    id: 'doubao',
    // Volcengine Ark: the official deep-thinking doc now documents the
    // reasoning.effort ladder for 2.x (split into entries above). This
    // generic entry keeps 1.x spellings and gateways: 1.6 documents
    // minimal/low/medium/high with minimal = no thinking. 'doubao' covers
    // every doubao-* spelling; the bare 'seed' token (boundary-checked)
    // catches seed-first ids some gateways serve. Seed generations are
    // vision-capable; doubao-1.5-pro stays text-only.
    patterns: ['doubao', 'seed'],
    efforts: { off: 'minimal', low: 'low', medium: 'medium', high: 'high' },
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    note: '豆包通用条目（Seed 1.x 及未命中 2.x 具体型号的写法）：档位 Off(→minimal，官方 1.6 页：minimal 为不思考) / Low / Medium / High；thinking.type 支持 enabled/disabled。官方 2.x（2.2 / 2.1 / 2.0）另有专门条目；seed 代收图（1.5-pro 例外）。来源：volcengine.com 火山方舟深度思考文档与 Doubao-Seed-1.6 模型页。',
  },
  {
    id: 'minimax-m4',
    // MiniMax-M4 (released 2026-12-03, 2.74T-A66B, 1M context, natively
    // multimodal): always thinking, cannot be disabled (thinking disabled /
    // effort none -> 400). reasoning_effort low/medium/high/xhigh/max,
    // default max (platform.minimax.io + help.aliyun.com official docs).
    patterns: ['minimax-m4', 'minimax-m4-highspeed'],
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'max',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    note: 'MiniMax-M4 / M4-Highspeed（2026-12-03 发布，2.74T-A66B，原生多模态）：**始终思考、不可关闭**（thinking disabled 或 effort none 返回 400）；reasoning_effort 档位 Low / Medium / High / XHigh / Max，默认 Max。1M 上下文；输入文本/图像/视频/音频（核心词表仅含图）。来源：platform.minimax.io 文本生成文档与 help.aliyun.com 深度思考文档。',
  },
  {
    id: 'minimax-m3-1-flash',
    // MiniMax-M3.1-Flash (HF card, 2026-10): 1M context, text/image/video in,
    // reasoning_effort low/medium/high/xhigh/max; always thinking, default
    // max (platform.minimax.io + help.aliyun.com).
    patterns: ['minimax-m3.1-flash'],
    efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    defaultEffort: 'max',
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    note: 'MiniMax-M3.1-Flash（2026-10 开源多模态编码模型）：**始终思考、不可关闭**；reasoning_effort 档位 Low / Medium / High / XHigh / Max，默认 Max。输入文本/图像/视频（核心词表仅含图），1M 上下文。来源：MiniMaxAI/MiniMax-M3.1-Flash 官方模型卡、platform.minimax.io 与 help.aliyun.com 深度思考文档。',
  },
  {
    id: 'minimax-m3',
    // Official M3 README: a thinking parameter with enabled / adaptive /
    // disabled -- NO reasoning_effort ladder. That is exactly the
    // deepseek-shaped toggle, so the kimi-style declaration fits; "adaptive"
    // is not expressible in the level vocabulary and defaults apply.
    patterns: ['minimax-m3'],
    efforts: { off: null, high: 'high' },
    compat: { thinkingFormat: 'deepseek' },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    note: 'MiniMax-M3：官方 thinking 参数 enabled/adaptive/disabled（无 effort 档），开=High、关=disabled；原生多模态（图/视频，核心词表仅含图），1M 上下文。M4 / M3.1-Flash 另有专门条目（始终思考 + reasoning_effort 五档）。来源：platform.minimax.io 文本生成文档。',
  },
  {
    id: 'mimo-v2-6',
    // Xiaomi MiMo v2.6 (and the v2.5 generation it supersedes) takes a required
    // thinking.type toggle (enabled/disabled, default enabled) plus a required
    // reasoning.effort. The official page lists the accepted effort values as
    // none/minimal/low/medium/high/xhigh/max/ultra and normalizes minimal to
    // low and xhigh/max/ultra to high -- but says outright that reasoning
    // strength is not differentiated yet, so the ladder below is what the
    // endpoint ACCEPTS, not a set of levels that behave differently today.
    // xhigh/max are deliberately absent: the endpoint folds them into high.
    // One entry covers both generations: the same models are documented under
    // one contract, and the family's only text-only member (v2.5-pro) keys its
    // own entry with a strictly longer pattern.
    patterns: ['mimo-v2.6', 'mimo-v2.5'],
    efforts: { off: 'none', low: 'low', medium: 'medium', high: 'high' },
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text', 'image'],
    contextWindow: 1_048_576,
    maxTokens: 131_072,
    note: '小米 MiMo v2.6 系列（mimo-v2.6-pro / -flash / -pro-ultraspeed；1M 上下文 / 128K 最大输出、原生全模态）与其前代 mimo-v2.5。官方文档：thinking.type（enabled/disabled，默认 enabled）+ reasoning.effort（none 关闭；其余合法值均开启，且**现阶段暂未区分推理强度**——minimal 归一为 low、xhigh/max/ultra 归一为 high），因此这里声明的是端点**接受**的档位 Off / Low / Medium / High（xhigh、max 不声明，端点只会折叠为 high）。思考模式下 temperature / top_p 不可自定义（强制 1.0 / 0.95）；带工具调用的历史轮必须完整回传 reasoning_content，否则 400。mimo-v2.5 与 v2.5-pro 官方定于 2026-10-21 下线。',
  },
  {
    id: 'mimo-v2-5-pro',
    // The v2.5 flagship is the family's only text-only member -- the official
    // capability table lists no multimodal understanding for it (models.dev
    // agrees, attachment=false), while every v2.6 model and mimo-v2.5 do.
    // Strictly longer pattern than the family entry's 'mimo-v2.5', so the
    // longest-hit rule routes it here.
    patterns: ['mimo-v2.5-pro'],
    efforts: { off: 'none', low: 'low', medium: 'medium', high: 'high' },
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true },
    input: ['text'],
    contextWindow: 1_048_576,
    maxTokens: 131_072,
    note: '小米 MiMo v2.5-Pro：该家族唯一的**纯文本**成员（官方能力表未列全模态理解），1M 上下文 / 128K 最大输出，推理契约与 v2.6 系列相同（thinking.type + reasoning.effort，none 关闭、其余档位暂不区分强度）。官方定于 2026-10-21 下线。',
  },
  {
    id: 'baidu-ernie-5-5',
    // ERNIE 5.5 Flash Preview (2026-11-11, 280B-A14B, open-sourced 2026-11-24):
    // official HF card + Qianfan deep-thinking doc: 1,048,576 context, text
    // input, thinking on by default (enable_thinking:false turns it off),
    // reasoning_effort low/medium/high default high.
    patterns: ['ernie-5.5-flash-preview', 'ernie-5.5'],
    efforts: { off: null, low: 'low', medium: 'medium', high: 'high' },
    defaultEffort: 'high',
    compat: { thinkingFormat: 'qwen', supportsReasoningEffort: true },
    input: ['text'],
    contextWindow: 1_048_576,
    note: '百度 ERNIE 5.5 Flash Preview（2026-11-11 发布，280B-A14B MoE，2026-11-24 以 Apache 2.0 开源）：思考默认开启（enable_thinking:false 可关），reasoning_effort 档位 Low / Medium / High(默认)；1,048,576 上下文；纯文本输入（模型卡 pipeline_tag=text-generation）。来源：baidu/ERNIE-5.5-Flash-Preview 官方模型卡与千帆深度思考文档。',
  },
  {
    id: 'baidu-ernie-5-1',
    // ERNIE 5.1: Qianfan deep-thinking doc documents enable_thinking (default
    // false) + thinking_budget, no reasoning_effort; effort is an on/off
    // toggle, so the ladder is open/close with one nominal thinking level.
    patterns: ['ernie-5.1'],
    efforts: { off: null, high: 'high' },
    defaultEffort: 'off',
    compat: { thinkingFormat: 'qwen' },
    input: ['text'],
    note: '百度 ERNIE 5.1：千帆深度思考文档——混合思考，用 enable_thinking（默认 false）开关 + thinking_budget 限制思维链长度，**无 reasoning_effort 档位**；开=High、关=Off。容量官方页未单列，不提供。来源：cloud.baidu.com 千帆深度思考文档。',
  },
  {
    id: 'baidu-ernie-light-dt',
    // ERNIE-Light-DT-1.0: Qianfan deep-thinking doc: reasoning_effort default
    // max, range low/high/max; thinking param toggle supported.
    patterns: ['ernie-light-dt'],
    efforts: { off: null, low: 'low', high: 'high', max: 'max' },
    defaultEffort: 'max',
    compat: { thinkingFormat: 'qwen', supportsReasoningEffort: true },
    input: ['text'],
    note: '百度 ERNIE-Light-DT-1.0（长上下文经济型）：千帆深度思考文档——reasoning_effort 档位 Low / High / Max，默认 Max；支持 thinking 开关（enable_thinking）；容量官方页未单列，不提供。来源：cloud.baidu.com 千帆深度思考文档与千帆模型中心。',
  },
  {
    id: 'baidu-ernie',
    // Baidu Qianfan's OpenAI-compatible surface accepts no reasoning_effort
    // parameter (the v2 API parameter tables carry none); thinking is a
    // per-variant property: the -Thinking / ERNIE 5.0-Thinking-* family is
    // always-on thinking, the plain ERNIE 4.5/5.0/5.1 generations are not
    // thinking models at all. The official pricing page (2026-08) lists
    // ERNIE 5.1 / 5.0 / 5.0-Thinking-Preview|Latest|Exp / 4.5-Turbo(-VL).
    patterns: ['ernie'],
    efforts: false,
    input: ['text'],
    contextWindow: 131_072,
    note: '百度千帆 ERNIE 通用条目（ERNIE 4.5 / 5.0 及 -Thinking 系列等）：官方 OpenAI 兼容接口无 reasoning_effort 参数——思考由模型变体决定（-Thinking 系列始终思考、普通系列不思考），勿勾思考档。ERNIE 5.5 Flash Preview / 5.1 / Light-DT 1.0 另有专门条目；ERNIE 4.5 Turbo VL 支持图片，按需手勾；参考容量取 Turbo 128K 档。来源：cloud.baidu.com 千帆深度思考文档。',
  },
]

/**
 * The generic OpenAI-compatible ladder -- the single source for every
 * OpenAI-shaped protocol row below and the fallback when nothing matches.
 */
export const GENERIC_OPENAI_EFFORTS: ReasoningEfforts = {
  off: null,
  low: 'low',
  medium: 'medium',
  high: 'high',
}

/**
 * Level sets keyed by pi-ai's REAL wire protocols -- the only values a
 * route's 'api' may take are 'openai-completions' | 'openai-responses' |
 * 'anthropic-messages' (llm-pi-ai provider.ts PROTOCOLS) -- plus the
 * 'deepseek' URL dialect for routes that name no api but point at DeepSeek's
 * own endpoint, which takes its native off/high/max ladder.
 *
 * 'off: null' is only offered where a no-thinking mode is plausible; the
 * conservative choice elsewhere is to omit it so the picker never promises an
 * Off the endpoint would reject. Exported for the vocabulary grid tests that
 * pin these ladders against pi-ai's resolution rules.
 */
export const PROTOCOL_INFERENCE: Readonly<Record<string, ReasoningEfforts>> = {
  'openai-completions': GENERIC_OPENAI_EFFORTS,
  'openai-responses': GENERIC_OPENAI_EFFORTS,
  'anthropic-messages': GENERIC_OPENAI_EFFORTS,
  // The live V4 contract: low/high/max (+ thinking toggle for off, spelled
  // 'none' so an off selection also maps to the official Responses-API value
  // reasoning.effort: none).
  deepseek: { off: 'none', low: 'low', high: 'high', max: 'max' },
}

/** A best-effort generic declaration when even the protocol is unknown. */
const GENERIC_FALLBACK: ReasoningEfforts = { low: 'low', medium: 'medium', high: 'high' }

/** Normalize one route fact for matching/inference. */
function normalize(value: string | undefined): string {
  return (value ?? '').toLowerCase().trim()
}

/** Whether a character is a lowercase letter or digit (word-boundary test). */
function isAlnum(ch: string | undefined): boolean {
  return ch !== undefined && /[a-z0-9]/.test(ch)
}

/**
 * Lowercase and collapse every non-alphanumeric run to one space, so id /
 * display-name / pattern separators ('-', '_', '.', spaces) compare equal:
 * pattern 'deepseek-v3' matches display name "DeepSeek V3".
 */
function normalizeLoose(value: string): string {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, ' ')
}

/**
 * Whether the occurrence of a pattern at index 'at' sits on a word boundary
 * in the haystack: neither neighbor may be a letter/digit. Keeps short family
 * tokens from false-hitting ('o1' must hit 'o1 mini' but not 'ko1 pro';
 * 'seed' hits 'doubao seed 1 6' but not 'seedling').
 */
function onBoundary(haystack: string, at: number, length: number): boolean {
  const before = at === 0 ? undefined : haystack[at - 1]
  const after = haystack[at + length]
  return !isAlnum(before) && !isAlnum(after)
}

/** Match the knowledge base: first match wins, longest boundary hit wins. */
export function matchKnowledgeBase(modelId: string, displayName?: string): KnowledgeEntry | undefined {
  const haystack = normalizeLoose(modelId) + ' ' + normalizeLoose(displayName ?? '')
  let best: { entry: KnowledgeEntry; length: number } | undefined
  for (const entry of KNOWLEDGE_BASE) {
    for (const pattern of entry.patterns) {
      const needle = normalizeLoose(pattern)
      let at = haystack.indexOf(needle)
      while (at >= 0) {
        if (onBoundary(haystack, at, needle.length)) {
          if (best === undefined || needle.length > best.length) {
            best = { entry, length: needle.length }
          }
          break
        }
        at = haystack.indexOf(needle, at + 1)
      }
    }
  }
  return best?.entry
}

/**
 * Infer which PROTOCOL_INFERENCE key applies to a route. A configured 'api'
 * is already a pi-ai protocol name and wins as-is; otherwise the endpoint's
 * HOST names the dialect -- matched on the registrable domain so an aggregator
 * path like https://gw.example.com/deepseek/v1 stays generic -- and anything
 * unrecognized resolves to the OpenAI-compatible ladder (the overwhelming
 * majority of gateways).
 */
const NATIVE_DIALECT_DOMAINS: Readonly<Record<string, string>> = {
  // api.deepseek.com is the official endpoint (api-docs.deepseek.com). The
  // 'deepseek.ai' form was dropped: it resolves to a Vercel-hosted site
  // (76.76.21.21), not DeepSeek infrastructure, so nothing warrants assuming
  // the native dialect for it.
  'deepseek.com': 'deepseek',
  'anthropic.com': 'anthropic-messages',
}

export function inferProtocol(route: RouteFacts): string {
  const api = normalize(route.api)
  if (api.length > 0) return api
  const baseURL = route.baseURL
  if (baseURL !== undefined && baseURL.length > 0) {
    try {
      const host = new URL(baseURL).hostname.toLowerCase()
      const parts = host.split('.')
      if (parts.length >= 2) {
        const dialect = NATIVE_DIALECT_DOMAINS[parts.slice(-2).join('.')]
        if (dialect !== undefined) return dialect
      }
    } catch {
      // Malformed URL: fall through to the generic ladder.
    }
  }
  // Former 'gemini' guessing removed: pi-ai has no gemini protocol, and
  // Gemini gateways speak the OpenAI-compatible dialect.
  return 'openai-completions'
}

/**
 * The one wire protocol whose compat gate offers thinkingFormat /
 * supportsReasoningEffort (llm-pi-ai COMPLETIONS_COMPAT_GATE). pi-ai refuses
 * a model-level compat field its resolved protocol does not take
 * (assertServiceable throws at the write), so compat suggestions are gated to
 * this protocol only -- with one exception: the anthropic-messages gate
 * offers forceAdaptiveThinking, which is what makes declared efforts reach
 * the wire as output_config.effort (see {@link KnowledgeEntry.anthropicAdaptive}).
 */
const COMPAT_CAPABLE_PROTOCOL = 'openai-completions'
const ANTHROPIC_PROTOCOL = 'anthropic-messages'

/** Whether a baseURL names a self-hosted endpoint (loopback, private LAN, .local, custom port). */
export function isSelfHostedEndpoint(baseURL: string | undefined): boolean {
  if (baseURL === undefined || baseURL.length === 0) return false
  let host = ''
  try {
    host = new URL(baseURL).hostname.toLowerCase()
  } catch {
    return false
  }
  if (host === 'localhost' || host === '::1' || host.endsWith('.local') || host.endsWith('.internal')) return true
  if (/^(127\.|10\.|192\.168\.)/.test(host)) return true
  if (/^172\.(1[6-9]|2[0-9]|3[01])\./.test(host)) return true
  return host.includes(':')
}

/** Drop catalog-withheld keys pi-ai never accepts from a profile (defensive). */
export function sanitizeCompatForProtocol(compat: CompatSuggestion, api: string): CompatSuggestion | undefined {
  const norm = normalize(api)
  const copy: Record<string, unknown> = { ...compat }
  delete copy['supportsMidConvoEffort']
  delete copy['allowedFallbackModels']
  if (norm === ANTHROPIC_PROTOCOL) {
    for (const key of ['thinkingFormat', 'supportsReasoningEffort', 'thinkingTokenBudgetField', 'supportsThinkingTokenBudget', 'vllmPriority', 'supportsMaxOutputTokens'] as const) delete copy[key]
    if (copy['forceAdaptiveThinking'] === undefined) return undefined
    return { forceAdaptiveThinking: copy['forceAdaptiveThinking'] as boolean }
  }
  if (norm === 'openai-responses') {
    for (const key of ['thinkingFormat', 'supportsReasoningEffort', 'thinkingTokenBudgetField', 'supportsThinkingTokenBudget', 'vllmPriority'] as const) delete copy[key]
    if (copy['supportsMaxOutputTokens'] === undefined) return undefined
    return { supportsMaxOutputTokens: copy['supportsMaxOutputTokens'] as boolean }
  }
  if (norm !== COMPAT_CAPABLE_PROTOCOL) return undefined
  delete copy['forceAdaptiveThinking']
  delete copy['supportsMaxOutputTokens']
  return Object.keys(copy).length === 0 ? undefined : (copy as CompatSuggestion)
}

/**
 * Aggregators that normalize reasoning for every provider they front, matched
 * on the registrable domain like {@link NATIVE_DIALECT_DOMAINS}. Their dialect
 * outranks the model family's: pi-ai implements one dispatch branch per
 * format, and a DeepSeek model behind OpenRouter answers `reasoning.effort`,
 * not DeepSeek's own `thinking.type`. Both supported kernel lines carry the
 * gate entry and the pi-ai branch for these formats (0.2.0-rc.2 and
 * 0.2.1-alpha.2 alike), so the suggestion is valid on either.
 */
const GATEWAY_THINKING_FORMATS: Readonly<Record<string, string>> = {
  'openrouter.ai': 'openrouter',
  'together.ai': 'together',
  'together.xyz': 'together',
  'baseten.co': 'baseten',
}

/** The thinkingFormat a known aggregator requires, or undefined for other hosts. */
function gatewayThinkingFormat(baseURL: string | undefined): string | undefined {
  if (baseURL === undefined || baseURL.length === 0) return undefined
  let host = ''
  try {
    host = new URL(baseURL).hostname.toLowerCase()
  } catch {
    return undefined
  }
  const parts = host.split('.')
  if (parts.length < 2) return undefined
  return GATEWAY_THINKING_FORMATS[parts.slice(-2).join('.')]
}

/** Gate a compat block against the route's real protocol. */
function compatForRoute(entry: KnowledgeEntry, route: RouteFacts): CompatSuggestion | undefined {
  const api = normalize(route.api)
  if (api === COMPAT_CAPABLE_PROTOCOL) {
    // The aggregator's own dialect outranks the family's: it is what the
    // gateway reads, whatever vendor the model came from. Every other
    // compat key the entry declares still rides along.
    const gateway = gatewayThinkingFormat(route.baseURL)
    let compat = gateway === undefined
      ? entry.compat
      : { ...(entry.compat ?? {}), thinkingFormat: gateway }
    if (compat !== undefined) compat = sanitizeCompatForProtocol(compat, api) ?? undefined
    if (compat === undefined && !isSelfHostedEndpoint(route.baseURL)) return undefined
    if (compat === undefined) return { thinkingTokenBudgetField: 'thinking_token_budget' }
    if (compat.thinkingTokenBudgetField === undefined && compat.supportsThinkingTokenBudget !== true && isSelfHostedEndpoint(route.baseURL)) {
      return { ...compat, thinkingTokenBudgetField: 'thinking_token_budget' }
    }
    return compat
  }
  if (api === ANTHROPIC_PROTOCOL && entry.anthropicAdaptive === true) {
    return { forceAdaptiveThinking: true }
  }
  return undefined
}

/**
 * Official endpoint roots where pi-ai may send role:developer, so no pin is
 * needed. Matching is a DNS-suffix match, so multi-level roots (e.g.
 * openai.azure.com) work while a relay merely hosted on the same cloud
 * (e.g. *.cloudapp.azure.com) still counts as self-hosted.
 *
 * Deliberately fail-safe: hosts outside this set get the pin. `system` is
 * accepted everywhere, `developer` is not, so an unknown host keeps the
 * universally accepted role -- the pin is harmless on official endpoints
 * too. Only add a root after verifying its endpoints accept
 * role:developer (vendor docs or a wire capture); when in doubt, leave it
 * out. The pi-ai-parity entries change no bytes (pi-ai already detects
 * those hosts as nonstandard, i.e. supportsDeveloperRole false); they are
 * listed so the two detectors cannot drift apart silently.
 */
const OFFICIAL_RELAY_DOMAINS: readonly string[] = [
  // First-party OpenAI-compatible endpoints (developer accepted).
  'openai.com',
  'openai.azure.com',
  'deepseek.com',
  'openrouter.ai',
  'z.ai',
  'bigmodel.cn',
  'moonshot.ai',
  'moonshot.cn',
  'aliyuncs.com',
  'anthropic.com',
  'x.ai',
  'together.ai',
  'together.xyz',
  'nvidia.com',
  'cerebras.ai',
  'cloudflare.com',
  // pi-ai-parity: detected nonstandard upstream (pin would be a no-op).
  'chutes.ai',
  'opencode.ai',
  'ant-ling.com',
]

/**
 * Whether a route is a self-hosted relay whose upstreams cannot be assumed
 * to accept role:developer: openai-completions protocol on a baseURL whose
 * host no official root claims. Absent or malformed URLs answer false --
 * with nothing to judge the host by, pi-ai's detection default stands.
 */
export function isSelfHostedRelay(route: RouteFacts): boolean {
  if (normalize(route.api) !== COMPAT_CAPABLE_PROTOCOL) return false
  const baseURL = route.baseURL
  if (baseURL === undefined || baseURL.length === 0) return false
  try {
    const host = new URL(baseURL).hostname.toLowerCase()
    if (!host.includes('.')) return false
    return !OFFICIAL_RELAY_DOMAINS.some((root) => host === root || host.endsWith('.' + root))
  } catch {
    return false
  }
}

/**
 * Pin the system role on self-hosted relays: merge
 * `supportsDeveloperRole: false` into a compat block that would otherwise
 * let pi-ai rewrite the system prompt to role:developer (issue #2 -- the
 * upstream answers 角色信息不正确). An explicitly declared value always
 * wins; non-reasoning suggestions (efforts === false) never carry compat.
 */
function withRolePin(
  compat: CompatSuggestion | undefined,
  route: RouteFacts,
  reasons: boolean,
): CompatSuggestion | undefined {
  if (compat === undefined || !reasons) return compat
  if (compat.supportsDeveloperRole !== undefined) return compat
  if (!isSelfHostedRelay(route)) return compat
  return { ...compat, supportsDeveloperRole: false }
}

/** Conservative ladder offered when the endpoint confirms reasoning but nothing names the levels. */
const ENDPOINT_CONFIRMED_LADDER: ReasoningEfforts = { off: null, low: 'low', medium: 'medium', high: 'high' }

/**
 * Name-heuristic modality tokens -- the last-resort tier (the practice
 * one-api/new-api bake into code): vision-flavored tokens that appear in
 * vendor ids often enough to suggest image input at LOW confidence. Boundary
 * matching keeps 'vl' from hitting 'eval' or 'svelte'.
 */
const VISION_NAME_TOKENS: readonly string[] = [
  'vl',
  'vision',
  'omni',
  '4o',
  'pixtral',
  'internvl',
]

/** Lowest-confidence modality guess from the model id alone, or undefined. */
export function inferModalitiesFromName(modelId: string): InputModalities | undefined {
  const haystack = normalizeLoose(modelId)
  for (const token of VISION_NAME_TOKENS) {
    const needle = normalizeLoose(token)
    let at = haystack.indexOf(needle)
    while (at >= 0) {
      if (onBoundary(haystack, at, needle.length)) return ['text', 'image']
      at = haystack.indexOf(needle, at + 1)
    }
  }
  return undefined
}

/**
 * Intersect a raw listing disclosure with the core vocabulary. Returns
 * undefined when the listing never named a modality field OR named one whose
 * members all fall outside the core vocabulary (an audio-only declaration
 * must NOT read as "text only"). A present disclosure always yields at least
 * text-only when image is absent -- so an explicit text-only listing can
 * strip an image claim.
 */
function declaredCoreInput(raw: readonly string[] | undefined): InputModalities | undefined {
  if (raw === undefined) return undefined
  const lowered = raw.map(value => value.toLowerCase())
  if (!lowered.some(value => (INPUT_MODALITIES as readonly string[]).includes(value))) return undefined
  return lowered.includes('image') ? ['text', 'image'] : ['text']
}

/**
 * Resolve the suggestion for one model on one route, fusing the available
 * signals by confidence:
 *
 *   L1  endpoint listing signal (when supplied) -- answers "does it reason at
 *       all" and, independently, "what does it accept": an explicit false
 *       wins the effort ladder outright (suggest false, high); a modality
 *       disclosure or a context length feeds those parts regardless;
 *   L2  knowledge base -- the ONLY source of wire spellings and compat, plus
 *       modality/capacity references when the endpoint stays silent;
 *   L3  name heuristic -- a low-confidence image guess for vision-flavored
 *       ids when both sources above are silent;
 *   L4  protocol inference -- level-ladder skeleton when nothing better exists.
 *
 * @param modelId - the model id (or display name) to match.
 * @param route - route facts used when the knowledge base misses; its
 *   displayName participates in knowledge-base matching.
 * @param endpoint - optional raw-listing facts for this model (from the
 *   host's same-origin probe route); omit when the endpoint was not asked.
 * @returns a suggestion (always derivable -- protocol inference has a fallback).
 */
export function suggestEfforts(
  modelId: string,
  route: RouteFacts,
  endpoint?: EndpointFacts,
): EffortSuggestion {
  const entry = matchKnowledgeBase(modelId, route.displayName)

  // ---- Modality + capacity parts (orthogonal to the effort ladder) ----
  let input: InputModalities | undefined
  let inputSource: InputSource | undefined
  let contextWindow: number | undefined
  let maxTokens: number | undefined

  if (entry?.input !== undefined) {
    input = entry.input
    inputSource = 'knowledge'
  }
  if (entry?.contextWindow !== undefined) contextWindow = entry.contextWindow
  if (entry?.maxTokens !== undefined) maxTokens = entry.maxTokens

  // An endpoint disclosure outranks the knowledge base; a disclosed context
  // length likewise replaces the reference value. Silence changes nothing.
  const listedInput = declaredCoreInput(endpoint?.input)
  if (listedInput !== undefined) {
    input = listedInput
    inputSource = 'endpoint'
  }
  if (endpoint?.contextLength !== undefined && Number.isFinite(endpoint.contextLength) && endpoint.contextLength > 0) {
    contextWindow = endpoint.contextLength
  }

  // L3: nothing named the modalities -- fall back to the name heuristic.
  if (input === undefined) {
    const guessed = inferModalitiesFromName(modelId)
    if (guessed !== undefined) {
      input = guessed
      inputSource = 'heuristic'
    }
  }

  const modalityParts = {
    ...(input === undefined ? {} : { input }),
    ...(inputSource === undefined ? {} : { inputSource }),
    ...(contextWindow === undefined ? {} : { contextWindow }),
    ...(maxTokens === undefined ? {} : { maxTokens }),
  }

  const endpointPart = endpoint === undefined
    ? {}
    : { endpoint: { reasoning: endpoint.reasoning, source: endpoint.source } }

  // L1: an explicit "does not reason" from the endpoint outranks everything.
  if (endpoint?.reasoning === false) {
    return {
      efforts: false,
      matched: false,
      source: 'endpoint:' + (endpoint.source ?? 'listing'),
      confidence: 'high',
      ...endpointPart,
      ...modalityParts,
    }
  }

  if (entry !== undefined) {
    const compat = withRolePin(compatForRoute(entry, route), route, entry.efforts !== false)
    return {
      efforts: entry.efforts,
      // The vendor default rides along only when the suggested ladder
      // actually carries it (a declaration may deliberately drop a level).
      ...(entry.efforts !== false
        && entry.defaultEffort !== undefined
        && entry.efforts[entry.defaultEffort] !== undefined
        ? { defaultEffort: entry.defaultEffort }
        : {}),
      ...(compat === undefined ? {} : { compat }),
      matched: true,
      entryId: entry.id,
      source: entry.id,
      // Knowledge base carries the wire values; an agreeing endpoint signal
      // only reinforces it. A DISAGREEING signal (endpoint says no reasoning)
      // was handled above; unknown changes nothing.
      confidence: 'high',
      ...endpointPart,
      ...modalityParts,
    }
  }

  // L2 missed: the ladder comes from protocol inference. An explicit endpoint
  // "reasons" upgrades confidence to medium -- support is confirmed, but the
  // level set and spellings are inferred, so the user should double-check.
  const protocol = inferProtocol(route)
  const efforts = PROTOCOL_INFERENCE[protocol] ?? GENERIC_FALLBACK
  const compatBase: CompatSuggestion | undefined = normalize(route.api) === COMPAT_CAPABLE_PROTOCOL
    ? { thinkingFormat: 'openai', supportsReasoningEffort: true }
    : undefined
  const compatWithBudget = compatBase !== undefined && isSelfHostedEndpoint(route.baseURL)
    ? { ...compatBase, thinkingTokenBudgetField: 'thinking_token_budget' as const }
    : compatBase
  const compat = withRolePin(compatWithBudget, route, true)
  if (endpoint?.reasoning === true) {
    return {
      efforts: { ...ENDPOINT_CONFIRMED_LADDER },
      ...(ENDPOINT_CONFIRMED_LADDER['medium'] !== undefined ? { defaultEffort: 'medium' as const } : {}),
      // compat was already gated to the protocol above; no second gate.
      ...(compat === undefined ? {} : { compat }),
      matched: false,
      source: 'endpoint:' + (endpoint.source ?? 'listing'),
      confidence: 'medium',
      ...endpointPart,
      ...modalityParts,
    }
  }
  return {
    efforts,
    // Inferred ladders default to medium (the convention codex/OpenAI set for
    // their own ladders) whenever the inferred set carries it.
    ...(efforts['medium'] !== undefined ? { defaultEffort: 'medium' as const } : {}),
    ...(compat === undefined ? {} : { compat }),
    matched: false,
    source: 'protocol:' + protocol,
    confidence: 'low',
    ...endpointPart,
    ...modalityParts,
  }
}
