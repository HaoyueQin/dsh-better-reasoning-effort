/**
 * Driving the official Reasoning levels block: Auto-adapt's ladder has to
 * land IN the official editor on rows that own the declaration (issue #26),
 * against the real constraints of that control — a controlled switch, rows
 * keyed by position, level options that exclude the taken levels, a React-
 * owned API-value input, and protocols that fix or forbid values.
 */

// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { driveOfficialReasoningLevels } from '../src/client/injection/official-reasoning.js'
import { mountOfficialReasoning, type Draft, type MountedOfficial } from './support/official-reasoning-fixture.js'
import type { ReasoningEfforts } from '../src/knowledge.js'

/** pi-ai's Gemini route: five fixed levels, each sent under its own name. */
const GEMINI = { levels: ['minimal', 'low', 'medium', 'high', 'xhigh'], levelsOnly: true } as const

/** The ladder the official switch turns itself on with (0.2.1-alpha.4 … 0.3.0-rc.5 line). */
const PRESET: Draft = { reasoningEfforts: { off: null, low: 'low', medium: 'medium', high: 'high' } }

const mounted: MountedOfficial[] = []

async function mount(options: Parameters<typeof mountOfficialReasoning>[0] = {}): Promise<MountedOfficial> {
  const handle = await mountOfficialReasoning(options)
  mounted.push(handle)
  return handle
}

/** The declaration a draft carries: its `reasoningEfforts`, or '<absent>'. */
function ladderOf(draft: Draft): unknown {
  return Object.hasOwn(draft, 'reasoningEfforts') ? draft['reasoningEfforts'] : '<absent>'
}

afterEach(() => {
  for (const handle of mounted.splice(0)) handle.unmount()
  document.body.innerHTML = ''
})

describe('driveOfficialReasoningLevels', () => {
  it('turns the preset ladder into the suggested one', async () => {
    // The reported case: the switch hands out a generic ladder; the model
    // really takes high/max. Rows in the way are removed, kept ones stay.
    const page = await mount({ initial: PRESET })
    const result = await driveOfficialReasoningLevels(page.container, { high: 'high', max: 'max' })
    expect(result).toEqual({ status: 'driven', unmet: [] })
    expect(ladderOf(page.current())).toEqual({ high: 'high', max: 'max' })
  })

  it('opens a switched-off block straight onto the suggestion, in escalation order', async () => {
    const page = await mount({ initial: { id: 'test-model' } })
    const result = await driveOfficialReasoningLevels(page.container, { max: 'max', off: null, high: 'high' })
    expect(result).toEqual({ status: 'driven', unmet: [] })
    // Key order follows THINKING_LEVELS, whatever order the suggestion listed.
    expect(ladderOf(page.current())).toEqual({ off: null, high: 'high', max: 'max' })
  })

  it('turns the switch off for a model that does not reason', async () => {
    const page = await mount({ initial: PRESET })
    const result = await driveOfficialReasoningLevels(page.container, false)
    expect(result).toEqual({ status: 'driven', unmet: [] })
    expect(ladderOf(page.current())).toBe('<absent>')
  })

  it('touches nothing when the block already holds the suggestion', async () => {
    const page = await mount({ initial: PRESET })
    const result = await driveOfficialReasoningLevels(page.container, { off: null, low: 'low', medium: 'medium', high: 'high' })
    expect(result).toEqual({ status: 'driven', unmet: [] })
    expect(page.drafts()).toHaveLength(0)
  })

  it('keeps the rows that already match and only appends what is missing', async () => {
    // A narrower ladder grows in place: no row is ever deleted on the way.
    const page = await mount({ initial: { reasoningEfforts: { off: null, high: 'high' } } })
    const result = await driveOfficialReasoningLevels(page.container, { off: null, high: 'high', max: 'max' })
    expect(result).toEqual({ status: 'driven', unmet: [] })
    for (const draft of page.drafts()) {
      expect(ladderOf(draft)).toMatchObject({ off: null, high: 'high' })
    }
    expect(ladderOf(page.current())).toEqual({ off: null, high: 'high', max: 'max' })
  })

  it('renames a row in place when the level is free', async () => {
    // low → off is a rename, not a delete-and-add: the off row's read-only
    // input must not stand in the way of the row being reused.
    const page = await mount({ initial: { reasoningEfforts: { low: 'low', max: 'max' } } })
    const result = await driveOfficialReasoningLevels(page.container, { off: null, high: 'high', max: 'max' })
    expect(result).toEqual({ status: 'driven', unmet: [] })
    expect(ladderOf(page.current())).toEqual({ off: null, high: 'high', max: 'max' })
  })

  it('fills the off API value where the control takes one (0.4.0-alpha.1)', async () => {
    const page = await mount({ initial: PRESET, offValueEditable: true })
    const result = await driveOfficialReasoningLevels(page.container, { off: 'none', high: 'high', max: 'max' })
    expect(result).toEqual({ status: 'driven', unmet: [] })
    expect(ladderOf(page.current())).toEqual({ off: 'none', high: 'high', max: 'max' })
  })

  it("enters off without a value where the control won't take one, and says so", async () => {
    // Through 0.3.0-rc.5 the off row's API value is read-only. The row is
    // still declared (as the protocol's own off instruction), and the value
    // the suggestion wanted is reported rather than silently dropped.
    const page = await mount({ initial: PRESET })
    const result = await driveOfficialReasoningLevels(page.container, { off: 'none', high: 'high', max: 'max' })
    expect(result).toEqual({ status: 'driven', unmet: ['off=none'] })
    expect(ladderOf(page.current())).toEqual({ off: null, high: 'high', max: 'max' })
  })

  it('enters whatever API value a thinking level is given', async () => {
    // A level's NAME is one of pi-ai's seven; the VALUE sent for it is
    // whatever the vendor's API takes, and the suggestion's spelling is what
    // lands — in place, on rows that already carry the level's default.
    const page = await mount({ initial: PRESET })
    const result = await driveOfficialReasoningLevels(page.container, { low: 'think', high: 'think_hard' })
    expect(result).toEqual({ status: 'driven', unmet: [] })
    expect(ladderOf(page.current())).toEqual({ low: 'think', high: 'think_hard' })
  })

  it('empties an off API value the suggestion does not want', async () => {
    const page = await mount({ initial: { reasoningEfforts: { off: 'none', high: 'high' } }, offValueEditable: true })
    const result = await driveOfficialReasoningLevels(page.container, { off: null, high: 'high' })
    expect(result).toEqual({ status: 'driven', unmet: [] })
    expect(ladderOf(page.current())).toEqual({ off: null, high: 'high' })
  })

  it('skips the levels a protocol cannot declare and reports them', async () => {
    // pi-ai's Gemini route offers five fixed levels and no Off.
    const page = await mount({ ...GEMINI })
    const result = await driveOfficialReasoningLevels(page.container, { off: 'none', low: 'low', medium: 'medium', high: 'high', max: 'max' })
    expect(result).toEqual({ status: 'driven', unmet: ['off=none', 'max'] })
    expect(ladderOf(page.current())).toEqual({ low: 'low', medium: 'medium', high: 'high' })
  })

  it('reports a wire spelling a fixed-level protocol cannot send', async () => {
    const page = await mount({ ...GEMINI })
    const result = await driveOfficialReasoningLevels(page.container, { low: 'low-x', high: 'high' })
    expect(result).toEqual({ status: 'driven', unmet: ['low=low-x'] })
    expect(ladderOf(page.current())).toEqual({ low: 'low', high: 'high' })
  })

  it('falls back to the level name for a thinking level suggested without a value', async () => {
    // The control refuses an empty value on any level but Off.
    const page = await mount({ initial: { id: 'test-model' } })
    const result = await driveOfficialReasoningLevels(page.container, { high: null } as ReasoningEfforts)
    expect(result).toEqual({ status: 'driven', unmet: ['high'] })
    expect(ladderOf(page.current())).toEqual({ high: 'high' })
  })

  it('closes the switch again when no suggested level is declarable on the route', async () => {
    const page = await mount({ ...GEMINI })
    const result = await driveOfficialReasoningLevels(page.container, { off: null, max: 'max' })
    expect(result).toEqual({ status: 'unavailable' })
    // The block was opened to read the route's levels, then closed again:
    // that is two round trips, and the row ends as it was found.
    expect(page.drafts()).toHaveLength(2)
    expect(page.container.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('false')
    expect(ladderOf(page.current())).toBe('<absent>')
  })

  it('leaves an existing declaration alone when nothing in it can be declarable', async () => {
    const page = await mount({ ...GEMINI, initial: { reasoningEfforts: { low: 'low' } } })
    const result = await driveOfficialReasoningLevels(page.container, { max: 'max' })
    expect(result).toEqual({ status: 'unavailable' })
    expect(ladderOf(page.current())).toEqual({ low: 'low' })
    expect(page.drafts()).toHaveLength(0)
  })

  it('does nothing for an empty suggestion', async () => {
    const page = await mount({ initial: PRESET })
    const result = await driveOfficialReasoningLevels(page.container, {})
    expect(result).toEqual({ status: 'unavailable' })
    expect(page.drafts()).toHaveLength(0)
  })

  it('stands down when the row has no official block', async () => {
    const page = await mount({ initial: PRESET, present: false })
    const result = await driveOfficialReasoningLevels(page.container, { high: 'high' })
    expect(result).toEqual({ status: 'unavailable' })
  })

  it('stands down while the official card is read-only or saving', async () => {
    const page = await mount({ initial: PRESET, disabled: true })
    const result = await driveOfficialReasoningLevels(page.container, { high: 'high', max: 'max' })
    expect(result).toEqual({ status: 'unavailable' })
    expect(page.drafts()).toHaveLength(0)
  })

  it('gives up instead of re-flipping a switch that does not answer', async () => {
    // A control that takes the click but never re-renders (a structure the
    // plugin misread). Clicking again would flip it twice; the driver waits,
    // then reports the block as unavailable.
    const container = document.createElement('div')
    container.innerHTML = `
      <div class="ModelsSection_modelReasoning__h" role="group" aria-label="Reasoning levels 1">
        <div class="ModelsSection_modelReasoningHead__h">
          <span class="ModelsSection_modelReasoningLabel__h">Reasoning levels
            <button type="button" class="ModelsSection_helpButton__h">?</button>
          </span>
          <button type="button" role="switch" aria-checked="false" aria-label="Reasoning levels 1"></button>
        </div>
      </div>`
    document.body.appendChild(container)
    let clicks = 0
    container.querySelector('[role="switch"]')!.addEventListener('click', () => { clicks += 1 })
    const result = await driveOfficialReasoningLevels(container, { high: 'high' }, async () => {
      await new Promise<void>(resolve => { setTimeout(resolve, 0) })
    })
    expect(result).toEqual({ status: 'unavailable' })
    expect(clicks).toBe(1)
  })

  it('stops without throwing when the row disappears mid-drive', async () => {
    const page = await mount({ initial: PRESET })
    let waits = 0
    const result = await driveOfficialReasoningLevels(page.container, { high: 'high', max: 'max' }, async () => {
      // The card is closed after the first action lands.
      if (++waits === 1) page.unmount()
      await new Promise<void>(resolve => { setTimeout(resolve, 0) })
    })
    expect(result).toEqual({ status: 'unavailable' })
  })
})
