/**
 * Knowledge-base matching and wire-protocol inference tests.
 */

import { describe, expect, it } from 'vitest'
import { detectModelSignal } from '../src/detection.js'
import {
  GENERIC_OPENAI_EFFORTS,
  KNOWLEDGE_BASE,
  inferModalitiesFromName,
  inferProtocol,
  matchKnowledgeBase,
  suggestEfforts,
} from '../src/knowledge.js'

describe('matchKnowledgeBase', () => {
  it('matches DeepSeek models by id pattern', () => {
    expect(matchKnowledgeBase('deepseek-chat')?.id).toBe('deepseek-v3')
    expect(matchKnowledgeBase('deepseek-v3.2')?.id).toBe('deepseek-v3')
  })

  it('matches the V4 family, including spellings the catalog never lists', () => {
    // The official catalog ships v4-flash / v4-pro / v4-flash-vision-exp;
    // third-party gateways also serve free/discount spellings off the same
    // stem, which the shared pattern keys.
    expect(matchKnowledgeBase('deepseek-v4-flash')?.id).toBe('deepseek-v4')
    expect(matchKnowledgeBase('deepseek-v4-flash-free')?.id).toBe('deepseek-v4')
    expect(matchKnowledgeBase('deepseek-v4-pro')?.id).toBe('deepseek-v4')
    // The image-capable V4.1 generation keys its own strictly longer entry in
    // every spelling -- including the display name a relay hangs on an id it
    // invented, since the match runs over id + display name.
    expect(matchKnowledgeBase('deepseek-flash')?.id).toBe('deepseek-v4-1-flash')
    expect(matchKnowledgeBase('deepseek-v4.1-flash')?.id).toBe('deepseek-v4-1-flash')
    expect(matchKnowledgeBase('deepseek-v4-1-flash')?.id).toBe('deepseek-v4-1-flash')
    expect(matchKnowledgeBase('relay-invented-id', 'DeepSeek V4.1 Flash')?.id).toBe('deepseek-v4-1-flash')
    // The vision experiment keys its own (strictly longer) entry, so the
    // base stem never claims images for it -- and vice versa.
    expect(matchKnowledgeBase('deepseek-v4-flash-vision-exp')?.id).toBe('deepseek-v4-vision')
    const entry = KNOWLEDGE_BASE.find(candidate => candidate.id === 'deepseek-v4')
    // The off spelling is a non-null placeholder: it arms the deepseek
    // format's thinking:disabled branch (pi-ai sends nothing when null,
    // which would leave DeepSeek's default thinking on) -- and spells
    // 'none' so the same map is a legal reasoning.effort value on the
    // Responses API.
    expect(entry?.efforts).toEqual({ off: 'none', low: 'low', high: 'high', max: 'max' })
  })

  it('matches OpenAI reasoning models by generation', () => {
    expect(matchKnowledgeBase('o3-mini')?.id).toBe('openai-o')
    expect(matchKnowledgeBase('gpt-5.2')?.id).toBe('openai-gpt-5-2')
    expect(matchKnowledgeBase('gpt-5.6')?.id).toBe('openai-gpt-5-6')
    expect(matchKnowledgeBase('gpt-5.5')?.id).toBe('openai-gpt-5-5')
    expect(matchKnowledgeBase('claude-opus-4.7')?.id).toBe('anthropic-claude-opus-4-high')
    expect(matchKnowledgeBase('claude-sonnet-4.6')?.id).toBe('anthropic-claude-4-6')
    expect(matchKnowledgeBase('gpt-5.1-codex')?.id).toBe('openai-gpt-5-1-codex')
    expect(matchKnowledgeBase('gpt-5-mini')?.id).toBe('openai-gpt-5')
  })

  it('matches R1 by its API name (deepseek-reasoner)', () => {
    expect(matchKnowledgeBase('deepseek-reasoner')?.id).toBe('deepseek-r1')
  })

  it('matches Chinese families by substring', () => {
    expect(matchKnowledgeBase('qwen-max')?.id).toBe('qwen')
    expect(matchKnowledgeBase('glm-4-plus')?.id).toBe('glm')
    expect(matchKnowledgeBase('kimi-k2')?.id).toBe('kimi')
    expect(matchKnowledgeBase('doubao-seed-1.6')?.id).toBe('doubao')
  })

  it('matches the 2026-09 additions by their strictly longer patterns', () => {
    // Each new entry keys a pattern strictly longer than the family stem it
    // refines, so the family entry never overrides it (longest-boundary-hit
    // wins regardless of entry order).
    expect(matchKnowledgeBase('glm-5.3-flash')?.id).toBe('glm-5-3-flash')
    expect(matchKnowledgeBase('glm-5.3')?.id).toBe('glm-5-3')
    expect(matchKnowledgeBase('qwen3.8-27b')?.id).toBe('qwen-3-8-27b')
    // The org-qualified spelling (Qwen/Qwen3.8-Flash-Next) must still land
    // on the flash-next entry, not the family or flash stems.
    expect(matchKnowledgeBase('Qwen/Qwen3.8-Flash-Next')?.id).toBe('qwen-3-8-flash-next')
    expect(matchKnowledgeBase('qwen3.8-flash')?.id).toBe('qwen-3-8')
    expect(matchKnowledgeBase('qwen3.8-max')?.id).toBe('qwen-3-8')
    expect(matchKnowledgeBase('hy4-preview')?.id).toBe('hunyuan-hy4-preview')
    expect(matchKnowledgeBase('hy-4-preview')?.id).toBe('hunyuan-hy4-preview')
    expect(matchKnowledgeBase('hy3')?.id).toBe('hunyuan-hy3')
  })

  it('matches the 2026-09-10 knowledge refresh (DeepSeek V4.1, GPT-6, Claude 5.1)', () => {
    // DeepSeek's current official id is 'deepseek-flash' (V4.1-Flash), and the
    // image-capable V4.1 generation keys its own entry: the family stem carries
    // the text floor its pro/legacy siblings share, so pinning the official id
    // to the stem declared a model that takes images as text-only.
    expect(matchKnowledgeBase('deepseek-flash')?.id).toBe('deepseek-v4-1-flash')
    // The legacy deepseek-v4-flash spellings still resolve to the family entry.
    expect(matchKnowledgeBase('deepseek-v4-flash')?.id).toBe('deepseek-v4')
    expect(matchKnowledgeBase('deepseek-v4-flash-0731')?.id).toBe('deepseek-v4')
    // The retired vision-experiment id keeps the image claim; the plain family
    // must not gain it (deepseek-v4-pro lists no vision).
    expect(matchKnowledgeBase('deepseek-v4-flash-vision-exp')?.id).toBe('deepseek-v4-vision')
    expect(matchKnowledgeBase('deepseek-v4-flash-vision-exp')?.input).toEqual(['text', 'image'])
    expect(matchKnowledgeBase('deepseek-v4-pro')?.input).toEqual(['text'])
    expect(matchKnowledgeBase('deepseek-v4-pro-0813')?.id).toBe('deepseek-v4')
    // GPT-6 Astra: the full ladder minus none -- the official guide documents
    // an HTTP 400 for reasoning.effort 'none', so no off may be declared.
    const astra = matchKnowledgeBase('gpt-6-astra')
    expect(astra?.id).toBe('openai-gpt-6-astra')
    expect(astra?.efforts).toEqual({ low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' })
    expect(astra?.efforts).not.toHaveProperty('off')
    expect(astra?.input).toEqual(['text', 'image'])
    // gpt-5.6-cyber publishes no effort line: the family entry (which carries
    // none and max) must not answer for it.
    const cyber = matchKnowledgeBase('gpt-5.6-cyber')
    expect(cyber?.id).toBe('openai-gpt-5-6-cyber')
    expect(cyber?.efforts).toEqual({ low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' })
    expect(matchKnowledgeBase('gpt-5.6-sol')?.id).toBe('openai-gpt-5-6')
    expect(matchKnowledgeBase('gpt-5.6-luna')?.id).toBe('openai-gpt-5-6')
    // Claude 5.1: the claude-5 entry's patterns are prefixes of these ids, so
    // the dedicated entry has to win the tie.
    expect(matchKnowledgeBase('claude-fable-5-1')?.id).toBe('anthropic-claude-5-1')
    expect(matchKnowledgeBase('claude-mythos-5-1')?.id).toBe('anthropic-claude-5-1')
    expect(matchKnowledgeBase('claude-fable-5')?.id).toBe('anthropic-claude-5')
    expect(matchKnowledgeBase('claude-mythos-5')?.id).toBe('anthropic-claude-5')
  })

  it('matches the 2026-09 additions (Step 5, Grok 4.7, MiMo v2.6)', () => {
    // StepFun's only Step-5 id is step-5-preview: the same three-step ladder
    // as the 3.x line, thinking always on, and native image input.
    const step5 = matchKnowledgeBase('step-5-preview')
    expect(step5?.id).toBe('step-5-preview')
    expect(step5?.efforts).toEqual({ low: 'low', medium: 'medium', high: 'high' })
    expect(step5?.input).toEqual(['text', 'image'])
    // grok-4.7 supersedes the earlier "does not exist upstream (404)" reading,
    // and must not be swallowed by the generic `grok` entry.
    expect(matchKnowledgeBase('grok-4.7')?.id).toBe('xai-grok-4-7')
    expect(matchKnowledgeBase('grok-4.7')?.efforts).toEqual({ low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' })
    expect(matchKnowledgeBase('grok-4.6')?.id).toBe('xai-grok-high')
    // MiMo: one entry for the family, with v2.5-pro as the text-only exception.
    for (const id of ['mimo-v2.6-pro', 'mimo-v2.6-flash', 'mimo-v2.6-pro-ultraspeed', 'mimo-v2.5']) {
      expect(matchKnowledgeBase(id)?.id, id).toBe('mimo-v2-6')
    }
    expect(matchKnowledgeBase('mimo-v2.6-pro')?.input).toEqual(['text', 'image'])
    expect(matchKnowledgeBase('mimo-v2.5')?.input).toEqual(['text', 'image'])
    expect(matchKnowledgeBase('mimo-v2.5-pro')?.id).toBe('mimo-v2-5-pro')
    expect(matchKnowledgeBase('mimo-v2.5-pro')?.input).toEqual(['text'])
    // The accepted ladder: none closes reasoning, xhigh/max stay undeclared
    // because the endpoint only folds them into high.
    expect(matchKnowledgeBase('mimo-v2.6-pro')?.efforts).toEqual({ off: 'none', low: 'low', medium: 'medium', high: 'high' })
    // The new families must not capture MiniMax's ids.
    expect(matchKnowledgeBase('minimax-m3')?.id).toBe('minimax-m3')
  })

  it('matches the 2026-12-26 refresh (GPT-6.x, Claude 5.x, Gemini 4, Qwen4, GLM-5.4, K3.1, Hy4, Step 5, Doubao 2.x, MiniMax M4, Mistral 5, ERNIE 5.5)', () => {
    // OpenAI GPT-6 family: the 6.2/6.3 lines reject none; 6.1 Sol rejects
    // none/minimal; Terra, Luna and Sol keep none; all default to medium
    // where the docs publish a default.
    const astra63 = matchKnowledgeBase('gpt-6.3-astra')
    expect(astra63?.id).toBe('openai-gpt-6-3-astra')
    expect(astra63?.efforts).toEqual({ low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' })
    expect(astra63?.efforts).not.toHaveProperty('off')
    expect(astra63?.defaultEffort).toBe('medium')
    expect(matchKnowledgeBase('gpt-6.2-sol')?.id).toBe('openai-gpt-6-2-sol')
    expect(matchKnowledgeBase('gpt-6.2-sol')?.efforts).not.toHaveProperty('off')
    expect(matchKnowledgeBase('gpt-6.2-astra')?.id).toBe('openai-gpt-6-2-astra')
    expect(matchKnowledgeBase('gpt-6.1-terra')?.efforts).toEqual({ off: 'none', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' })
    expect(matchKnowledgeBase('gpt-6.1-sol')?.efforts).not.toHaveProperty('off')
    expect(matchKnowledgeBase('gpt-6.1-sol')?.defaultEffort).toBe('medium')
    expect(matchKnowledgeBase('gpt-6-luna')?.efforts).toHaveProperty('off')
    expect(matchKnowledgeBase('gpt-6-luna')?.defaultEffort).toBe('medium')
    expect(matchKnowledgeBase('gpt-6-sol')?.id).toBe('openai-gpt-6-sol')
    expect(matchKnowledgeBase('gpt-6-cyber')?.input).toEqual(['text', 'image'])
    expect(matchKnowledgeBase('gpt-6.2-cyber')?.input).toEqual(['text'])
    expect(matchKnowledgeBase('gpt-6.2-cyber')?.efforts).not.toHaveProperty('off')

    // Anthropic 5.5 / 5.6 / 5.2 generations.
    expect(matchKnowledgeBase('claude-fable-5-2')?.id).toBe('anthropic-claude-5-2')
    expect(matchKnowledgeBase('claude-mythos-5-2')?.id).toBe('anthropic-claude-5-2')
    expect(matchKnowledgeBase('claude-fable-5-2')?.defaultEffort).toBe('high')
    expect(matchKnowledgeBase('claude-opus-5-6')?.id).toBe('anthropic-claude-opus-5-6')
    expect(matchKnowledgeBase('claude-opus-5-6')?.defaultEffort).toBe('medium')
    expect(matchKnowledgeBase('claude-sonnet-5-6')?.defaultEffort).toBe('medium')
    expect(matchKnowledgeBase('claude-sonnet-5-5')?.defaultEffort).toBe('high')
    expect(matchKnowledgeBase('claude-haiku-5-5')?.id).toBe('anthropic-claude-haiku-5-5')
    expect(matchKnowledgeBase('claude-haiku-5-5')?.efforts).toEqual({ low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' })
    expect(matchKnowledgeBase('claude-opus-5-6')?.anthropicAdaptive).toBe(true)

    // Google Gemini 4 and the 3.x / 2.5 specifics.
    const carbon = matchKnowledgeBase('gemini-4-carbon')
    expect(carbon?.id).toBe('google-gemini-4-carbon')
    expect(carbon?.efforts).toEqual({ low: 'low', medium: 'medium', high: 'high' })
    expect(carbon?.defaultEffort).toBe('medium')
    expect(matchKnowledgeBase('gemini-4-neon')?.efforts).toEqual({ low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' })
    expect(matchKnowledgeBase('gemini-helium')?.id).toBe('google-gemini-helium')
    expect(matchKnowledgeBase('gemini-helium')?.efforts).toEqual({ minimal: 'minimal', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' })
    expect(matchKnowledgeBase('gemini-4-hydrogen')?.id).toBe('google-gemini-4-hydrogen')
    expect(matchKnowledgeBase('gemini-4-argon')?.id).toBe('google-gemini-4-argon')
    expect(matchKnowledgeBase('gemini-3.8-flash')?.efforts).not.toHaveProperty('minimal')
    expect(matchKnowledgeBase('gemini-3.6-flash')?.defaultEffort).toBe('medium')
    expect(matchKnowledgeBase('gemini-3.5-flash-lite')?.defaultEffort).toBe('minimal')
    expect(matchKnowledgeBase('gemini-2.5-flash-lite')?.efforts).toHaveProperty('off', 'none')
    expect(matchKnowledgeBase('gemini-2.5-flash-lite')?.defaultEffort).toBe('off')

    // xAI: the 4.7 page now confirms high as default.
    expect(matchKnowledgeBase('grok-4.7')?.defaultEffort).toBe('high')

    // Mistral 5 (Dec 17) and Large 4 (Oct 5).
    expect(matchKnowledgeBase('mistral-5-flash')?.id).toBe('mistral-5')
    expect(matchKnowledgeBase('mistral-5-nano')?.efforts).toEqual({ low: 'low', high: 'high', max: 'max' })
    expect(matchKnowledgeBase('mistral-5-nano')?.defaultEffort).toBe('high')
    expect(matchKnowledgeBase('mistral-large-4')?.efforts).toEqual({ low: 'low', medium: 'medium', high: 'high' })
    expect(matchKnowledgeBase('mistral-large-4')?.defaultEffort).toBe('high')

    // Qwen4 (Max + 35B-A3B) and GLM-5.4 / FlashX.
    expect(matchKnowledgeBase('qwen4-max')?.id).toBe('qwen-4')
    expect(matchKnowledgeBase('qwen4-max')?.efforts).toEqual({ off: null, low: 'low', high: 'high', xhigh: 'xhigh' })
    expect(matchKnowledgeBase('qwen4-max')?.defaultEffort).toBe('high')
    expect(matchKnowledgeBase('qwen4-35b-a3b')?.id).toBe('qwen-4')
    expect(matchKnowledgeBase('qwen3.7-plus')?.id).toBe('qwen-3-7')
    expect(matchKnowledgeBase('qwen3.6-plus')?.efforts).toEqual({ off: null, high: 'high' })
    expect(matchKnowledgeBase('glm-5.4')?.id).toBe('glm-5-4')
    expect(matchKnowledgeBase('glm-5.4')?.efforts).toEqual({ low: 'low', high: 'high', max: 'max' })
    expect(matchKnowledgeBase('glm-5.4')?.defaultEffort).toBe('max')
    expect(matchKnowledgeBase('glm-5.4')?.input).toEqual(['text', 'image'])
    expect(matchKnowledgeBase('glm-5.3-flashx')?.id).toBe('glm-5-3-flash')
    expect(matchKnowledgeBase('glm-5.3-flashx-legal')?.id).toBe('glm-5-3-flash')

    // Kimi K3.1 Pro shares the K3 contract.
    expect(matchKnowledgeBase('kimi-k3.1-pro')?.id).toBe('kimi-k3')
    expect(matchKnowledgeBase('kimi-k3.1-pro-highspeed')?.id).toBe('kimi-k3')
    expect(matchKnowledgeBase('kimi-k3.1-pro')?.defaultEffort).toBe('max')

    // Hunyuan Hy4 GA / Flash / 4.1 Flash and the text-only preview.
    expect(matchKnowledgeBase('hy4')?.id).toBe('hunyuan-hy4')
    expect(matchKnowledgeBase('hy4')?.input).toEqual(['text', 'image'])
    expect(matchKnowledgeBase('hy4-flash')?.id).toBe('hunyuan-hy4-flash')
    expect(matchKnowledgeBase('Hy4.1-flash')?.id).toBe('hunyuan-hy4-flash')
    expect(matchKnowledgeBase('hy4-preview')?.input).toEqual(['text'])
    expect(matchKnowledgeBase('hy4')?.efforts).toEqual({ off: 'no_think', high: 'high' })

    // StepFun Step 5 GA takes five levels; Preview stays at three.
    expect(matchKnowledgeBase('step-5')?.id).toBe('step-5')
    expect(matchKnowledgeBase('step-5')?.efforts).toEqual({ low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' })
    expect(matchKnowledgeBase('step-5-preview')?.id).toBe('step-5-preview')
    expect(matchKnowledgeBase('step-5-preview')?.efforts).toEqual({ low: 'low', medium: 'medium', high: 'high' })

    // Doubao Seed 2.x generations split by ladder and default.
    expect(matchKnowledgeBase('doubao-seed-2-2-turbo-261215')?.id).toBe('doubao-seed-2-2')
    expect(matchKnowledgeBase('doubao-seed-2-2-turbo-261215')?.efforts).toEqual({ off: 'none', low: 'low', high: 'high', max: 'max' })
    expect(matchKnowledgeBase('doubao-seed-2-2-turbo-261215')?.defaultEffort).toBe('high')
    expect(matchKnowledgeBase('doubao-seed-evolving')?.id).toBe('doubao-seed-2-2')
    expect(matchKnowledgeBase('doubao-seed-2-1-pro-260915')?.id).toBe('doubao-seed-2-1')
    expect(matchKnowledgeBase('doubao-seed-2-1-pro-260915')?.defaultEffort).toBe('high')
    expect(matchKnowledgeBase('doubao-seed-2-0-lite-260428')?.id).toBe('doubao-seed-2-0')
    expect(matchKnowledgeBase('doubao-seed-2-0-lite-260428')?.defaultEffort).toBe('medium')
    expect(matchKnowledgeBase('doubao-seed-1-6')?.id).toBe('doubao')

    // MiniMax M4 / M3.1-Flash: always thinking, five levels, default max.
    expect(matchKnowledgeBase('MiniMax-M4')?.id).toBe('minimax-m4')
    expect(matchKnowledgeBase('MiniMax-M4')?.efforts).toEqual({ low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' })
    expect(matchKnowledgeBase('MiniMax-M4')?.efforts).not.toHaveProperty('off')
    expect(matchKnowledgeBase('MiniMax-M4')?.defaultEffort).toBe('max')
    expect(matchKnowledgeBase('MiniMax-M3.1-Flash')?.id).toBe('minimax-m3-1-flash')

    // Baidu ERNIE 5.5 Flash Preview / 5.1 / Light-DT.
    expect(matchKnowledgeBase('ernie-5.5-flash-preview')?.id).toBe('baidu-ernie-5-5')
    expect(matchKnowledgeBase('ernie-5.5-flash-preview')?.efforts).toEqual({ off: null, low: 'low', medium: 'medium', high: 'high' })
    expect(matchKnowledgeBase('ernie-5.5-flash-preview')?.compat?.thinkingFormat).toBe('qwen')
    expect(matchKnowledgeBase('ernie-5.1')?.id).toBe('baidu-ernie-5-1')
    expect(matchKnowledgeBase('ernie-5.1')?.efforts).toEqual({ off: null, high: 'high' })
    expect(matchKnowledgeBase('ernie-light-dt-1.0')?.id).toBe('baidu-ernie-light-dt')
  })

  it('returns undefined for unknown models', () => {
    expect(matchKnowledgeBase('some-random-model')).toBeUndefined()
  })

  it('matches the 2026 families this update added', () => {
    expect(matchKnowledgeBase('gemini-3.7-flash')?.id).toBe('google-gemini')
    expect(matchKnowledgeBase('gemini-2.5-pro')?.id).toBe('google-gemini')
    // grok-4.7 shipped after that pass and now keys its own entry, so the
    // generic `grok` pattern no longer answers for it.
    expect(matchKnowledgeBase('grok-4.6')?.id).toBe('xai-grok-high')
    expect(matchKnowledgeBase('grok-4.5')?.id).toBe('xai-grok-4-5')
    expect(matchKnowledgeBase('grok-4.3')?.id).toBe('xai-grok-4-3')
    expect(matchKnowledgeBase('claude-fable-5')?.id).toBe('anthropic-claude-5')
    expect(matchKnowledgeBase('claude-opus-5')?.id).toBe('anthropic-claude-5')
    expect(matchKnowledgeBase('claude-sonnet-4.5')?.id).toBe('anthropic-claude')
    expect(matchKnowledgeBase('glm-5.3')?.id).toBe('glm-5-3')
    expect(matchKnowledgeBase('glm-5.2')?.id).toBe('glm-5-2')
    expect(matchKnowledgeBase('kimi-k3')?.id).toBe('kimi-k3')
    // kimi-k2.6 belongs to the vision-capable K2.5+ generation.
    expect(matchKnowledgeBase('kimi-k2.6')?.id).toBe('kimi-k2-vision')
    expect(matchKnowledgeBase('kimi-k2-thinking')?.id).toBe('kimi')
    expect(matchKnowledgeBase('hy3-preview')?.id).toBe('hunyuan-hy3')
    // The 3.6/3.7 vision generation keys its own entry.
    expect(matchKnowledgeBase('step-3.7-flash')?.id).toBe('step-3-7')
    expect(matchKnowledgeBase('step-3.5-flash')?.id).toBe('step-3-5')
    expect(matchKnowledgeBase('magistral-medium-1.2')?.id).toBe('mistral-magistral')
    expect(matchKnowledgeBase('mistral-medium-3.5')?.id).toBe('mistral-medium-3')
    // MiniMax-M3: official README declares a thinking parameter with
    // enabled/adaptive/disabled -- no effort ladder, but a REAL toggle that
    // the deepseek-shaped declaration expresses honestly.
    expect(matchKnowledgeBase('MiniMax-M3')?.id).toBe('minimax-m3')
    expect(matchKnowledgeBase('gpt-5.4-pro')?.id).toBe('openai-gpt-5-4')
    expect(matchKnowledgeBase('gpt-5.3-codex')?.id).toBe('openai-gpt-5-3')
    expect(matchKnowledgeBase('gpt-5.2-chat')?.id).toBe('openai-chat')
    expect(matchKnowledgeBase('gpt-chat-latest')?.id).toBe('openai-chat')
    expect(matchKnowledgeBase('gpt-oss-120b')?.id).toBe('openai-gpt-oss')
    expect(matchKnowledgeBase('kimi-k2.7-code')?.id).toBe('kimi-k27-code')
    expect(matchKnowledgeBase('kimi-k2.5')?.id).toBe('kimi-k2-vision')
  })

  it('keeps verified 2026-08 corrections and additions', () => {
    // gpt-5.2-codex: official page names low/medium/high/xhigh only -- no
    // none -- so it must NOT inherit the plain gpt-5.2 entry's off.
    const codex = matchKnowledgeBase('gpt-5.2-codex')
    expect(codex?.id).toBe('openai-gpt-5-2-codex')
    expect(codex?.efforts).toEqual({ low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' })
    expect(codex?.efforts).not.toHaveProperty('off')
    // The plain 5.2 keeps its none.
    expect(matchKnowledgeBase('gpt-5.2')?.id).toBe('openai-gpt-5-2')
    // gpt-4.1 (and every variant) is text+image, non-reasoning -- the old
    // "nano text-only" reading was wrong.
    const g41 = matchKnowledgeBase('gpt-4.1')
    expect(g41?.id).toBe('openai-gpt-4-1')
    expect(g41?.efforts).toBe(false)
    expect(g41?.input).toEqual(['text', 'image'])
    expect(matchKnowledgeBase('gpt-4.1-nano')?.id).toBe('openai-gpt-4-1')
    // gpt-4-turbo takes images; the preview snapshot stays text-only.
    expect(matchKnowledgeBase('gpt-4-turbo')?.id).toBe('openai-gpt-4-turbo')
    expect(matchKnowledgeBase('gpt-4-turbo-preview')?.id).toBe('openai-gpt-4-turbo-preview')
    expect(matchKnowledgeBase('gpt-4-turbo-preview')?.input).toEqual(['text'])
    // chat snapshots carry images per official model pages.
    expect(matchKnowledgeBase('gpt-5.2-chat-latest')?.id).toBe('openai-chat')
    expect(matchKnowledgeBase('gpt-5.2-chat-latest')?.input).toEqual(['text', 'image'])
    // claude: mythos-preview lacks xhigh; opus-4-5 tops at high; the rest of
    // the 3.x/4.5 line declares no effort control.
    expect(matchKnowledgeBase('claude-mythos-preview')?.id).toBe('anthropic-claude-mythos-preview')
    expect(matchKnowledgeBase('claude-mythos-preview')?.efforts).not.toHaveProperty('xhigh')
    expect(matchKnowledgeBase('claude-opus-4-5')?.id).toBe('anthropic-claude-opus-4-5')
    expect(matchKnowledgeBase('claude-sonnet-4-5')?.id).toBe('anthropic-claude')
    expect(matchKnowledgeBase('claude-sonnet-4-5')?.efforts).toBe(false)
    expect(matchKnowledgeBase('claude-sonnet-5')?.id).toBe('anthropic-claude-5')
    // grok-4.3 documents none/low/medium/high/xhigh per the official models
    // page JSON (xhigh joined after the 2026-08 pass; defaultEffort is low).
    expect(matchKnowledgeBase('grok-4.3')?.efforts).toEqual({ off: 'none', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' })
    expect(matchKnowledgeBase('grok-4.3')?.defaultEffort).toBe('low')
    // qwen3.8-max is multimodal per Alibaba's catalog; mistral-small-2603
    // (Mistral Small 4) is the reasoning_effort model; GLM-4.5V is a vision
    // line member; hy3's 256K is on the official README.
    expect(matchKnowledgeBase('qwen3.8-max')?.id).toBe('qwen-3-8')
    expect(matchKnowledgeBase('qwen3.8-max')?.input).toEqual(['text', 'image'])
    expect(matchKnowledgeBase('mistral-small-2603')?.id).toBe('mistral-medium-3')
    expect(matchKnowledgeBase('mistral-medium-3-5')?.id).toBe('mistral-medium-3')
    expect(matchKnowledgeBase('mistral-medium-3.1')?.id).toBeUndefined()
    expect(matchKnowledgeBase('glm-4.5v')?.id).toBe('glm-vision')
    expect(matchKnowledgeBase('hy3-preview')?.id).toBe('hunyuan-hy3')
    expect(KNOWLEDGE_BASE.find(c => c.id === 'hunyuan-hy3')?.contextWindow).toBe(262_144)
    // Baidu ERNIE: no reasoning_effort on the official surface.
    expect(matchKnowledgeBase('ernie-5.0-thinking-preview')?.id).toBe('baidu-ernie')
    expect(matchKnowledgeBase('ernie-4.5-turbo')?.efforts).toBe(false)
    // Moonshot V1 vision variants declare images (the generic 'moonshot'
    // pattern stays text-only for the plain V1 generation line).
    expect(matchKnowledgeBase('moonshot-v1-128k-vision-preview')?.id).toBe('kimi-moonshot-v1-vision')
    expect(matchKnowledgeBase('moonshot-v1-128k-vision-preview')?.input).toEqual(['text', 'image'])
    expect(matchKnowledgeBase('moonshot-v1-128k')?.id).toBe('kimi')
    // abstract 5.1-codex spin-offs split from the plain 5.1 entry.
    expect(matchKnowledgeBase('gpt-5.1-codex')?.id).toBe('openai-gpt-5-1-codex')
    expect(matchKnowledgeBase('gpt-5.1-codex-max')?.id).toBe('openai-gpt-5-1-codex')
    expect(matchKnowledgeBase('gpt-5.1-codex-mini')?.id).toBe('openai-gpt-5-1-codex')
  })
})

describe('inferProtocol', () => {
  it('prefers the configured api over the url', () => {
    expect(inferProtocol({ api: 'openai-responses', baseURL: 'https://api.openai.com' })).toBe('openai-responses')
  })

  it('falls back to the base URL', () => {
    expect(inferProtocol({ baseURL: 'https://api.deepseek.com' })).toBe('deepseek')
    expect(inferProtocol({ baseURL: 'https://api.anthropic.com' })).toBe('anthropic-messages')
  })

  it('matches the dialect on the registrable domain, not the URL text', () => {
    // An aggregator path naming a vendor must stay generic: only the host's
    // registrable domain speaks for the endpoint.
    expect(inferProtocol({ baseURL: 'https://gw.example.com/deepseek/v1' })).toBe('openai-completions')
    expect(inferProtocol({ baseURL: 'https://deepseek.fake-gateway.com/v1' })).toBe('openai-completions')
    expect(inferProtocol({ baseURL: 'https://api.deepseek.com/v1' })).toBe('deepseek')
    // 'deepseek.ai' resolves to a Vercel-hosted site (76.76.21.21), not
    // DeepSeek infrastructure -- nothing warrants the native dialect.
    expect(inferProtocol({ baseURL: 'https://deepseek.ai/v1' })).toBe('openai-completions')
  })

  it('defaults unknown endpoints to the OpenAI-compatible protocol', () => {
    expect(inferProtocol({ baseURL: 'https://gateway.example.com' })).toBe('openai-completions')
    // pi-ai has no gemini protocol; Gemini gateways speak openai-completions.
    expect(inferProtocol({ baseURL: 'https://generativelanguage.googleapis.com' })).toBe('openai-completions')
    expect(inferProtocol({})).toBe('openai-completions')
    // A malformed URL degrades to the generic ladder instead of throwing.
    expect(inferProtocol({ baseURL: 'not-a-url' })).toBe('openai-completions')
  })
})

describe('suggestEfforts', () => {
  it('returns the knowledge entry for a known model', () => {
    const suggestion = suggestEfforts('deepseek-chat', {})
    expect(suggestion.matched).toBe(true)
    expect(suggestion.entryId).toBe('deepseek-v3')
    expect(suggestion.efforts).toEqual({ off: 'none', high: 'high', max: 'max' })
    // No compat without a route protocol: compat is gated per protocol.
    expect(suggestion.compat).toBeUndefined()
  })

  it('gates knowledge-entry compat to the openai-completions protocol', () => {
    const completions = suggestEfforts('deepseek-chat', { api: 'openai-completions' })
    expect(completions.compat).toEqual({ thinkingFormat: 'deepseek', supportsReasoningEffort: true })
    // pi-ai's responses gate offers neither field — a model-level compat
    // there would be refused by assertServiceable at the write.
    const responses = suggestEfforts('deepseek-chat', { api: 'openai-responses' })
    expect(responses.compat).toBeUndefined()
    const anthropic = suggestEfforts('claude-3-5-sonnet', { api: 'anthropic-messages' })
    expect(anthropic.matched).toBe(true)
    expect(anthropic.compat).toBeUndefined()
  })

  it('gives a known aggregator its own dialect instead of the family one', () => {
    // OpenRouter normalizes reasoning for every provider it fronts -- pi-ai's
    // openrouter branch speaks `reasoning.effort` -- so a DeepSeek model behind
    // it must not go out with DeepSeek's own `thinking.type` dialect.
    const openrouter = suggestEfforts('deepseek-chat', { api: 'openai-completions', baseURL: 'https://openrouter.ai/api/v1' })
    expect(openrouter.compat?.thinkingFormat).toBe('openrouter')
    const together = suggestEfforts('deepseek-chat', { api: 'openai-completions', baseURL: 'https://api.together.xyz/v1' })
    expect(together.compat?.thinkingFormat).toBe('together')
    const baseten = suggestEfforts('qwen3.8-flash', { api: 'openai-completions', baseURL: 'https://model-abc123.baseten.co/v1' })
    expect(baseten.compat?.thinkingFormat).toBe('baseten')
  })

  it('keeps the family dialect on the vendor own endpoint', () => {
    // The gateway rule must not leak onto first-party bases.
    const official = suggestEfforts('deepseek-chat', { api: 'openai-completions', baseURL: 'https://api.deepseek.com/v1' })
    expect(official.compat).toEqual({ thinkingFormat: 'deepseek', supportsReasoningEffort: true })
  })

  it('pins supportsDeveloperRole:false on self-hosted relays (issue #2)', () => {
    // A self-hosted relay is not in pi-ai's provider/URL detection, so the
    // detected supportsDeveloperRole stays true and pi-ai rewrites the
    // system prompt to role:developer for every reasoning model -- upstreams
    // behind such relays reject it (\u89d2\u8272\u4fe1\u606f\u4e0d\u6b63\u786e).
    // Pinning false keeps system as system.
    const relay = suggestEfforts('glm-5.3-flash', { api: 'openai-completions', baseURL: 'https://api.suiyue.site/v1' })
    expect(relay.compat).toEqual({ thinkingFormat: 'zai', supportsReasoningEffort: true, supportsDeveloperRole: false })
    const qwen = suggestEfforts('qwen3.8-flash', { api: 'openai-completions', baseURL: 'https://api.suiyue.site/v1' })
    expect(qwen.compat).toEqual({ thinkingFormat: 'qwen', supportsReasoningEffort: true, supportsDeveloperRole: false })
  })

  it('keeps official endpoints on the pi-ai detection default (no role pin)', () => {
    // Official bases stay untouched: the pin is only for hosts pi-ai cannot
    // recognize (unknown/self-hosted relays).
    const zhipu = suggestEfforts('glm-5.3-flash', { api: 'openai-completions', baseURL: 'https://open.bigmodel.cn/api/paas/v4' })
    expect(zhipu.compat).toEqual({ thinkingFormat: 'zai', supportsReasoningEffort: true })
    const dashscope = suggestEfforts('qwen3.8-flash', { api: 'openai-completions', baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1' })
    expect(dashscope.compat).toEqual({ thinkingFormat: 'qwen', supportsReasoningEffort: true })
    // No baseURL at all: nothing to judge the host by, keep detection default.
    const noserver = suggestEfforts('glm-5.3-flash', { api: 'openai-completions' })
    expect(noserver.compat).toEqual({ thinkingFormat: 'zai', supportsReasoningEffort: true })
  })

  it('covers multi-level official roots and cloud-hosted relays (review follow-up)', () => {
    // Azure OpenAI speaks the OpenAI API (developer accepted): no pin.
    const azure = suggestEfforts('gpt-5.3', { api: 'openai-completions', baseURL: 'https://myres.openai.azure.com/openai/deployments/gpt-53' })
    expect(azure.compat).toEqual({ thinkingFormat: 'openai', supportsReasoningEffort: true })
    // pi-ai-parity roots: detected nonstandard upstream, the pin would be a
    // no-op -- listed so the detectors cannot drift apart silently.
    const chutes = suggestEfforts('glm-5.3-flash', { api: 'openai-completions', baseURL: 'https://api.chutes.ai/v1' })
    expect(chutes.compat).toEqual({ thinkingFormat: 'zai', supportsReasoningEffort: true })
    const antling = suggestEfforts('glm-5.3-flash', { api: 'openai-completions', baseURL: 'https://api.ant-ling.com/v1' })
    expect(antling.compat).toEqual({ thinkingFormat: 'zai', supportsReasoningEffort: true })
    // A relay merely hosted on Azure is still a relay: the suffix match
    // keeps the pin (a bare azure.com root would have misclassified it).
    const cloudhosted = suggestEfforts('glm-5.3-flash', { api: 'openai-completions', baseURL: 'https://myrelay.eastus.cloudapp.azure.com/v1' })
    expect(cloudhosted.compat).toEqual({ thinkingFormat: 'zai', supportsReasoningEffort: true, supportsDeveloperRole: false })
  })

  it('pins the role on inferred ladders for self-hosted relays', () => {
    // L2-miss path: the endpoint confirms reasoning, levels are inferred --
    // the model will still reason, so the developer rewrite still triggers.
    const inferred = suggestEfforts('zz-custom-think-9000', { api: 'openai-completions', baseURL: 'https://relay.example.com/v1' }, { reasoning: true, source: 'supported_features' })
    expect(inferred.matched).toBe(false)
    expect(inferred.compat).toEqual({ thinkingFormat: 'openai', supportsReasoningEffort: true, supportsDeveloperRole: false })
  })

  it('does not pin the role on protocols whose gate takes no such field', () => {
    const responses = suggestEfforts('glm-5.3-flash', { api: 'openai-responses', baseURL: 'https://api.suiyue.site/v1' })
    expect(responses.compat).toBeUndefined()
  })

  it('pins forceAdaptiveThinking on anthropic-messages routes for adaptive families only', () => {
    // Adaptive-thinking models declared on the anthropic-messages protocol
    // get the compat that makes pi-ai dispatch efforts as output_config.effort.
    const claude5 = suggestEfforts('claude-sonnet-5', { api: 'anthropic-messages' })
    expect(claude5.compat).toEqual({ forceAdaptiveThinking: true })
    // The same entry on openai-completions keeps its openai-shaped compat.
    const viaOpenai = suggestEfforts('claude-sonnet-5', { api: 'openai-completions' })
    expect(viaOpenai.compat).toEqual({ supportsReasoningEffort: true })
    // Extended-thinking-only families (no effort ladder entry) get nothing.
    const opus45 = suggestEfforts('claude-opus-4-5', { api: 'anthropic-messages' })
    expect(opus45.compat).toBeUndefined()
    // Non-ladder families carry no anthropicAdaptive and stay compat-free.
    const classic = suggestEfforts('claude-3-5-sonnet', { api: 'anthropic-messages' })
    expect(classic.compat).toBeUndefined()
  })

  it('never suggests a thinkingFormat outside pi-ai vocabulary', () => {
    for (const entry of KNOWLEDGE_BASE) {
      expect(entry.compat?.thinkingFormat).not.toBe('anthropic')
    }
  })

  it('fuses the endpoint signal by confidence (L1 over L2 over L4)', () => {
    // L1 explicit "does not reason" outranks even a knowledge-base hit.
    const disabled = suggestEfforts('deepseek-chat', { api: 'openai-completions' }, {
      reasoning: false,
      source: 'supports_reasoning',
    })
    expect(disabled.efforts).toBe(false)
    expect(disabled.confidence).toBe('high')
    expect(disabled.source).toBe('endpoint:supports_reasoning')

    // L2 knowledge base keeps its wire values; the endpoint only reinforces.
    const confirmed = suggestEfforts('qwen-max', {}, { reasoning: true, source: 'can_reason' })
    expect(confirmed.efforts).toEqual({ off: null, high: 'high' })
    expect(confirmed.matched).toBe(true)
    expect(confirmed.confidence).toBe('high')
    expect(confirmed.endpoint).toEqual({ reasoning: true, source: 'can_reason' })

    // Endpoint confirms reasoning but nothing names the levels: medium.
    const inferred = suggestEfforts('mystery-model', {}, { reasoning: true, source: 'reasoning' })
    expect(inferred.matched).toBe(false)
    expect(inferred.confidence).toBe('medium')
    expect(inferred.efforts).toEqual({ off: null, low: 'low', medium: 'medium', high: 'high' })

    // Unknown signal changes nothing and stays low without the knowledge base.
    const unknown = suggestEfforts('mystery-model', { api: 'openai-completions' }, {
      reasoning: 'unknown',
      source: null,
    })
    expect(unknown.confidence).toBe('low')
    expect(unknown.endpoint).toEqual({ reasoning: 'unknown', source: null })

    // Omitting the probe entirely keeps the pre-probe behavior and shape.
    const unprobed = suggestEfforts('qwen-max', {})
    expect(unprobed.confidence).toBe('high')
    expect(unprobed.endpoint).toBeUndefined()
  })

  it('matches by display name as well as id', () => {
    expect(matchKnowledgeBase('gateway-custom', 'DeepSeek V3')?.id).toBe('deepseek-v3')
  })

  it('matches short family tokens only on word boundaries', () => {
    expect(matchKnowledgeBase('o1-mini')?.id).toBe('openai-o')
    expect(matchKnowledgeBase('gpt-o1')?.id).toBe('openai-o')
    expect(matchKnowledgeBase('ko1-pro')).toBeUndefined()
    expect(matchKnowledgeBase('doubao-seed-1-6')?.id).toBe('doubao')
    expect(matchKnowledgeBase('seedling')).toBeUndefined()
  })

  it('infers OpenAI levels for an unknown model on an openai-completions route', () => {
    const suggestion = suggestEfforts('mystery-model', { api: 'openai-completions' })
    expect(suggestion.matched).toBe(false)
    expect(suggestion.efforts).toEqual(GENERIC_OPENAI_EFFORTS)
    expect(suggestion.compat?.thinkingFormat).toBe('openai')
  })

  it('infers deepseek levels on a deepseek route', () => {
    const suggestion = suggestEfforts('mystery-model', { baseURL: 'https://api.deepseek.com' })
    expect(suggestion.efforts).toEqual({ off: 'none', low: 'low', high: 'high', max: 'max' })
  })

  it('does not write a compat block for a route with no explicit protocol clues', () => {
    const suggestion = suggestEfforts('mystery-model', {})
    expect(suggestion.efforts).toEqual(GENERIC_OPENAI_EFFORTS)
    expect(suggestion.compat).toBeUndefined()
  })
})

describe('knowledge base hygiene', () => {
  it('never declares the same normalized pattern twice across entries', () => {
    const seen = new Map<string, string>()
    for (const entry of KNOWLEDGE_BASE) {
      for (const pattern of entry.patterns) {
        const key = normalizePattern(pattern)
        const prior = seen.get(key)
        expect(prior, `pattern "${pattern}" owned by both "${prior}" and "${entry.id}"`).toBeUndefined()
        seen.set(key, entry.id)
      }
    }
  })

  it('declares off only with a valid wire spelling (null or non-empty string)', () => {
    for (const entry of KNOWLEDGE_BASE) {
      if (entry.efforts === false) continue
      const off = entry.efforts.off
      if (off === undefined) continue
      if (off === null) continue
      expect(typeof off, `${entry.id} off spelling must be a string`).toBe('string')
      expect((off as string).length, `${entry.id} off spelling must not be empty`).toBeGreaterThan(0)
    }
  })

  it('wires anthropicAdaptive only on families that declare a real ladder', () => {
    for (const entry of KNOWLEDGE_BASE) {
      if (entry.anthropicAdaptive !== true) continue
      expect(entry.efforts, `${entry.id} declares adaptive thinking without an effort ladder`).not.toBe(false)
    }
  })
})

function normalizePattern(pattern: string): string {
  return pattern.toLowerCase().replace(/[^a-z0-9]+/g, ' ')
}

describe('modality + capacity fusion', () => {
  const silent = { reasoning: 'unknown' as const, source: null }

  it('carries knowledge-base modalities and reference capacities', () => {
    const s = suggestEfforts('deepseek-v4-flash', {})
    expect(s.input).toEqual(['text'])
    expect(s.inputSource).toBe('knowledge')
    expect(s.contextWindow).toBe(1048576)
    expect(s.maxTokens).toBe(384000)
    expect(s.confidence).toBe('high')
  })

  it('keys the vision experiment to image input', () => {
    expect(suggestEfforts('deepseek-v4-flash-vision-exp', {}).input).toEqual(['text', 'image'])
  })

  it('keys V4.1-Flash to image input in every spelling', () => {
    // Regression: normalizeLoose turns '.' and '-' into the same separator, so
    // `deepseek-v4.1-flash` reads as "deepseek v4 1 flash" and the base stem's
    // `deepseek-v4` found a word boundary in front of the "1" -- every V4.1
    // spelling was answered by the text-floor entry, so image attachments were
    // refused for a model that takes them. Strictly longer patterns route them
    // here instead.
    for (const id of ['deepseek-flash', 'DeepSeek-Flash', 'deepseek-v4.1-flash', 'deepseek-v4-1-flash', 'deepseek-flash-0731']) {
      const s = suggestEfforts(id, {})
      expect(s.entryId, id).toBe('deepseek-v4-1-flash')
      expect(s.input, id).toEqual(['text', 'image'])
      expect(s.inputSource, id).toBe('knowledge')
    }
    // A relay's own id lands here too, as long as its display name names the
    // model -- that is the case a gateway-side listing cannot help with.
    const renamed = suggestEfforts('my-relay-id', { displayName: 'DeepSeek V4.1 Flash' })
    expect(renamed.entryId).toBe('deepseek-v4-1-flash')
    expect(renamed.input).toEqual(['text', 'image'])
    // The base stem keeps its text floor for its own members: pro, and the
    // retired deepseek-v4-flash spelling this entry still owns.
    expect(suggestEfforts('deepseek-v4-pro', {}).input).toEqual(['text'])
    expect(suggestEfforts('deepseek-v4-flash', {}).input).toEqual(['text'])
  })

  it('an endpoint disclosure outranks the knowledge base and drops unmappable members', () => {
    const s = suggestEfforts('deepseek-v4-flash', {}, { ...silent, input: ['text', 'image', 'pdf'] })
    expect(s.input).toEqual(['text', 'image'])
    expect(s.inputSource).toBe('endpoint')
  })

  it('an explicit text-only listing strips an image claim', () => {
    const s = suggestEfforts('deepseek-v4-flash-vision-exp', {}, { ...silent, input: ['text'] })
    expect(s.input).toEqual(['text'])
    expect(s.inputSource).toBe('endpoint')
  })

  it('a disclosure outside the core vocabulary is silence, not text-only', () => {
    const s = suggestEfforts('mystery-model', {}, { ...silent, input: ['audio'] })
    expect(s.input).toBeUndefined()
    expect(s.inputSource).toBeUndefined()
  })

  it('an endpoint speaking only supports_images flips a text-only catalog entry', () => {
    // The regression this guards, end to end: a CodeBuddy-derived gateway
    // publishes `supports_images` and nothing else modality-shaped. While that
    // flag went unread the listing looked SILENT, the knowledge base's
    // text-only `deepseek-v4` entry won the modality part, and image
    // attachments were refused for a model that does accept them.
    const { signal } = detectModelSignal(
      [{ id: 'deepseek-v4-flash', supports_images: true }],
      'deepseek-v4-flash',
    )
    expect(signal.input).toEqual(['image'])
    const s = suggestEfforts('deepseek-v4-flash', {}, {
      reasoning: signal.reasoning,
      source: signal.source,
      input: signal.input,
    })
    expect(s.input).toEqual(['text', 'image'])
    expect(s.inputSource).toBe('endpoint')
  })

  it('an explicit supports_images refusal answers with the text floor', () => {
    const { signal } = detectModelSignal(
      [{ id: 'deepseek-v4-flash-vision-exp', supports_images: false }],
      'deepseek-v4-flash-vision-exp',
    )
    expect(signal.input).toEqual(['text'])
    const s = suggestEfforts('deepseek-v4-flash-vision-exp', {}, {
      reasoning: signal.reasoning,
      source: signal.source,
      input: signal.input,
    })
    expect(s.input).toEqual(['text'])
    expect(s.inputSource).toBe('endpoint')
  })

  it('a disclosed context length replaces the reference value', () => {
    const s = suggestEfforts('deepseek-v4-flash', {}, { ...silent, contextLength: 65536 })
    expect(s.contextWindow).toBe(65536)
    expect(s.maxTokens).toBe(384000)
  })

  it('keeps modality parts when the endpoint refuses reasoning', () => {
    const s = suggestEfforts('deepseek-v4-flash', {}, { reasoning: false, source: 'supports_reasoning' })
    expect(s.efforts).toBe(false)
    expect(s.input).toEqual(['text'])
    expect(s.inputSource).toBe('knowledge')
  })

  it('unknown ids fall back to the name heuristic at low confidence', () => {
    const s = suggestEfforts('mystery-vl-7b', {})
    expect(s.input).toEqual(['text', 'image'])
    expect(s.inputSource).toBe('heuristic')
    expect(s.confidence).toBe('low')
    // Capacities are knowledge-base-only: heuristics never invent numbers.
    expect(s.contextWindow).toBeUndefined()
    expect(s.maxTokens).toBeUndefined()
  })

  it('heuristic tokens respect word boundaries', () => {
    expect(inferModalitiesFromName('svelte-latest')).toBeUndefined()
    expect(inferModalitiesFromName('eval-pro')).toBeUndefined()
    expect(inferModalitiesFromName('qwen2.5-vl-72b')).toEqual(['text', 'image'])
  })
})
