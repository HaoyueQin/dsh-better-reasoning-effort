/**
 * A behavior-faithful stand-in for the official `ModelReasoningEfforts`
 * editor (`ui-settings-models/src/client/ModelReasoningEfforts.tsx` plus the
 * `Switch` primitive), rendered over a real React root so the plugin's
 * driving code is exercised against the real constraints it has to work with:
 * a controlled switch, rows keyed by POSITION (a row is reused for whatever
 * entry lands at its index), a level select that never offers a level another
 * row already holds, an API-value input React owns, and a draft the component
 * replaces whole on every change.
 *
 * Mirrored from dsh-v0.3.0-rc.5 (the off row's API value is read-only there)
 * and dsh-v0.4.0-alpha.1 (`offValueEditable`: the off row takes a value).
 * Only what the driver depends on is modeled; tooltips, icons and error copy
 * are left out. Deliberately NOT a spec file (see composer-fixture).
 */

import { Fragment, useCallback, createElement, useState } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'

/** A model row as the official card drafts it. */
export type Draft = Record<string, unknown>

/** Declared levels in stored order. */
type Entries = readonly (readonly [string, unknown])[]

/** pi-ai's thinking levels as its Config schema lists them, in escalation order. */
export const PI_AI_LEVELS: readonly string[] = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

/** What dsh-v0.3.0 turns the switch on with (0.2.1–0.3.0-rc.5 listed off too). */
const INITIAL_LEVELS: readonly string[] = ['low', 'medium', 'high']

function defaultValue(level: string): string | null {
  return level === 'off' ? null : level
}

function acceptedValue(level: string, wire: unknown): boolean {
  return typeof wire === 'string' ? wire.length > 0 : wire === null && level === 'off'
}

function readEfforts(model: Draft): Entries | undefined {
  const value = model['reasoningEfforts']
  if (value === null) return []
  if (typeof value !== 'object' || Array.isArray(value)) return undefined
  return Object.entries(value)
}

function withEfforts(model: Draft, entries: Entries | undefined): Draft {
  const next = { ...model }
  if (entries === undefined) {
    Reflect.deleteProperty(next, 'reasoningEfforts')
    return next
  }
  next['reasoningEfforts'] = Object.fromEntries(entries)
  return next
}

/** What the route's protocol lets the block declare. */
export interface ProtocolConstraints {
  /** Levels the route's protocol lets rows declare (defaults to pi-ai's seven). */
  levels?: readonly string[]
  /** Whether the protocol accepts only `levels`, each sent under its own name (pi-ai's Gemini route). */
  levelsOnly?: boolean
  /** dsh-v0.4.0-alpha.1: the off row's API value becomes editable. */
  offValueEditable?: boolean
}

/** Props of {@link OfficialBlock}: the effective row and its constraints. */
interface OfficialBlockProps extends ProtocolConstraints {
  model: Draft
  /** Read-only / saving. */
  disabled?: boolean
  /** Replace this row, preserving unrelated configuration. */
  onChange(model: Draft): void
}

function OfficialBlock(props: OfficialBlockProps): ReactNode {
  const { model, disabled = false, onChange } = props
  const levels = props.levels ?? PI_AI_LEVELS
  const levelsOnly = props.levelsOnly === true
  const offValueEditable = props.offValueEditable === true
  const entries = readEfforts(model)
  // Only the focused field keeps its own text.
  const [typing, setTyping] = useState<{ level: string; text: string } | undefined>(undefined)
  const label = 'Reasoning levels 1'
  const used = entries?.map(([level]) => level) ?? []

  const write = useCallback((next: Entries | undefined): void => { onChange(withEfforts(model, next)) }, [model, onChange])
  const replaceAt = (current: Entries, index: number, entry: readonly [string, unknown]): Entries =>
    current.map((existing, at) => at === index ? entry : existing)

  const changeLevel = (current: Entries, index: number, from: string, wire: unknown, to: string): void => {
    // Only a custom spelling between two thinking levels carries over.
    const carried = !levelsOnly && typeof wire === 'string' && wire.length > 0 && wire !== from && from !== 'off' && to !== 'off'
    write(replaceAt(current, index, [to, carried ? wire : defaultValue(to)]))
  }

  const addLevel = (current: Entries): void => {
    const highest = Math.max(-1, ...used.map(level => levels.indexOf(level)))
    const level = levels.find((candidate, index) => index > highest && !used.includes(candidate))
      ?? levels.find(candidate => !used.includes(candidate))
    if (level === undefined) return
    write([...current, [level, defaultValue(level)]])
  }

  const editValue = (current: Entries, index: number, level: string, text: string): void => {
    setTyping({ level, text })
    const trimmed = text.trim()
    write(replaceAt(current, index, [level, trimmed.length === 0 ? defaultValue(level) : trimmed]))
  }

  const leaveValue = (current: Entries, index: number, level: string, wire: unknown): void => {
    setTyping(undefined)
    if (!acceptedValue(level, wire)) write(replaceAt(current, index, [level, defaultValue(level)]))
  }

  // A stored key the offered levels do not name stays selectable in its own row.
  const choicesFor = (level: string): readonly string[] => [
    ...levels.includes(level) ? [] : [level],
    ...levels.filter(choice => choice === level || !used.includes(choice)),
  ]
  const initialEntries = INITIAL_LEVELS.filter(level => levels.includes(level)).map(level => [level, defaultValue(level)] as const)
  const onReasoningChange = useCallback((on: boolean): void => { write(on ? initialEntries : undefined) }, [initialEntries, write])

  let levelRows: ReactNode = null
  if (entries !== undefined) {
    levelRows = createElement(
      // The official rows are a fragment: the add button ends up a DIRECT
      // child of the group, which is how the driver tells it from the
      // per-row buttons and the heading's.
      Fragment,
      null,
      entries.length > 0
        ? createElement('div', { className: 'ModelsSection_modelReasoningRow__h', 'aria-hidden': 'true' },
          createElement('span', { className: 'ModelsSection_modelFieldLabel__h' }, 'Level'),
          createElement('span', { className: 'ModelsSection_modelFieldLabel__h' }, 'API value'))
        : null,
      ...entries.map(([level, wire], index) => createElement(
        // Keyed by position: the entry at this index is the row's identity.
        'div', { key: index, className: 'ModelsSection_modelReasoningRow__h' },
        createElement('select', {
          className: 'ModelsSection_input__h',
          value: level,
          'aria-label': `Level ${String(index + 1)}`,
          disabled,
          onChange: (event: { target: { value: string } }) => { changeLevel(entries, index, level, wire, event.target.value) },
        }, ...choicesFor(level).map(choice => createElement('option', { key: choice, value: choice }, choice))),
        createElement('input', {
          className: 'ModelsSection_modelReasoningValueInput__h',
          type: 'text',
          value: typing?.level === level ? typing.text : typeof wire === 'string' ? wire : '',
          placeholder: level === 'off' ? 'Optional' : level,
          'aria-label': `${level} API value`,
          'aria-invalid': !acceptedValue(level, wire),
          disabled: disabled || (!offValueEditable && level === 'off') || levelsOnly,
          onChange: (event: { target: { value: string } }) => { editValue(entries, index, level, event.target.value) },
          onBlur: () => { leaveValue(entries, index, level, wire) },
        }),
        createElement('button', {
          type: 'button',
          className: 'ModelsSection_iconButton__h',
          'aria-label': `Delete level ${level}`,
          disabled,
          onClick: () => { write(entries.filter((_entry, at) => at !== index)) },
        }, '×'),
      )),
      createElement('button', {
        type: 'button',
        className: 'ModelsSection_addModelButton__h',
        disabled: disabled || levels.every(level => used.includes(level)),
        onClick: () => { addLevel(entries) },
      }, 'Add level'),
    )
  }

  return createElement(
    'div',
    { className: 'ModelsSection_modelReasoning__h', role: 'group', 'aria-label': label },
    createElement('div', { className: 'ModelsSection_modelReasoningHead__h' },
      createElement('span', { className: 'ModelsSection_modelReasoningLabel__h' }, 'Reasoning levels',
        createElement('button', { type: 'button', className: 'ModelsSection_helpButton__h', 'aria-label': 'About reasoning levels' }, '?')),
      // The official Switch primitive: a button[role=switch] that flips itself.
      createElement('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': entries !== undefined,
        'aria-label': label,
        disabled,
        onClick: () => { onReasoningChange(entries === undefined) },
      }, createElement('span'))),
    levelRows,
  )
}

/** One mounted official block, with the drafts the card was asked for. */
export interface MountedOfficial {
  /** The per-row disclosure holding the block (the container the driver takes). */
  container: HTMLElement
  /** Every replacement the block asked the card for, in order. */
  drafts(): readonly Draft[]
  /** The draft as it stands (the last replacement, else the initial one). */
  current(): Draft
  /** Whether the block rendered at all. */
  unmount(): void
}

/** Options of {@link mountOfficialReasoning}. */
export interface MountOptions extends ProtocolConstraints {
  /** The row's starting draft. */
  initial?: Draft
  /** Read-only / saving. */
  disabled?: boolean
  /** False renders no block at all (older kernels, a route without levels). */
  present?: boolean
}

/** Let React commit what was just scheduled: two macrotasks see a root render through. */
export const settleRender = async (): Promise<void> => {
  await new Promise<void>(resolve => { setTimeout(resolve, 0) })
  await new Promise<void>(resolve => { setTimeout(resolve, 0) })
}

/**
 * Mount the official block inside a per-row disclosure, the way the Models
 * page does (the plugin's own editor slot is appended AFTER these controls).
 * @param options - the starting draft and the protocol constraints.
 * @returns the handle the tests read the card's draft through.
 */
export async function mountOfficialReasoning(options: MountOptions = {}): Promise<MountedOfficial> {
  const container = document.createElement('div')
  container.className = 'ModelsSection_modelAdvanced__h'
  container.innerHTML = '<label><span>Context window</span><input /></label>'
  document.body.appendChild(container)
  const initial: Draft = { id: 'test-model', ...options.initial }
  const drafts: Draft[] = []
  const onDraft = (next: Draft): void => { drafts.push(next) }
  const constraints: ProtocolConstraints = {
    levels: options.levels, levelsOnly: options.levelsOnly, offValueEditable: options.offValueEditable,
  }
  const render = (root: Root): void => {
    if (options.present === false) return
    root.render(createElement(OfficialCard, {
      initial, onDraft, ...constraints, disabled: options.disabled,
    }))
  }
  const host = document.createElement('div')
  container.appendChild(host)
  const root = createRoot(host)
  render(root)
  await settleRender()
  return {
    container,
    drafts: () => drafts,
    current: () => drafts.at(-1) ?? initial,
    unmount: () => { root.unmount() },
  }
}

/** The card: it owns the draft and hands the block a replacement action. */
function OfficialCard(props: { initial: Draft; onDraft(model: Draft): void } & ProtocolConstraints & { disabled?: boolean }): ReactNode {
  const [model, setModel] = useState<Draft>(props.initial)
  const { onDraft } = props
  const onChange = useCallback((next: Draft): void => {
    setModel(next)
    onDraft(next)
  }, [onDraft])
  return createElement('div', null, createElement(OfficialBlock, {
    ...props,
    model,
    onChange,
  }))
}
