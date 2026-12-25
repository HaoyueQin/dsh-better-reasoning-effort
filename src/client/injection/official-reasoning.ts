/**
 * The official Reasoning levels block as Auto-adapt's writing surface.
 *
 * From 0.2.1-alpha.4 the Models page renders its own `ModelReasoningEfforts`
 * block in a model row's disclosure — on every pi-ai route from 0.3.0 on,
 * hand-declared and catalog alike. Its switch turns itself on with a generic
 * ladder that has nothing to do with the model, and the block is the single
 * ladder surface there: writing `reasoningEfforts` behind it would be
 * overwritten by the card's own draft, or overwrite what the user edits in it.
 * So Auto-adapt enters its suggestion the way a user would (issue #26): it
 * flips the switch, renames, fills, adds and deletes rows through the controls
 * themselves, and the official card's own Save carries the result.
 *
 * The block is read fresh before every single action and one action is taken
 * per round, because its rows are keyed by POSITION and its handlers close
 * over the entry they rendered with: two edits inside one render would each
 * compute from the same stale row and the second would undo the first. A
 * round whose action has not reached the DOM yet only waits — repeating an
 * action would click the switch a second time and flip it straight back.
 *
 * @module dsh-better-reasoning-effort/client/injection/official-reasoning
 */

import { THINKING_LEVELS, type ReasoningEfforts, type ThinkingLevel, type WireSpelling } from '../../knowledge.js'
import type { OfficialLevelsResult } from '../types.js'

/** One suggested level as it is to be declared. */
type Goal = readonly [level: ThinkingLevel, wire: WireSpelling]

/** One official level row as rendered. */
interface Row {
  /** The level picker (its options exclude the levels other rows hold). */
  select: HTMLSelectElement
  /** The API value; empty on Off means the protocol's own off instruction. */
  input: HTMLInputElement
  remove: HTMLButtonElement
  level: string
  /** The value the row sends: its text, or null for an empty Off. */
  wire: string | null
}

/** The block as rendered: everything the driver acts on. */
interface View {
  toggle: HTMLButtonElement
  on: boolean
  rows: Row[]
  /** Absent while the switch is off: the official block renders no rows then. */
  add: HTMLButtonElement | undefined
}

/** One declared ladder takes at most seven rows to rename, fill, add or delete: well under this. */
const MAX_STEPS = 64

/** Rounds an action may take to reach the DOM before the block is given up on. */
const STALL_LIMIT = 3

/** What every stand-down answers: nothing entered, the block as it was. */
const UNAVAILABLE: OfficialLevelsResult = { status: 'unavailable' }

/** One macrotask: React commits a discrete-event update before it runs. */
const nextTick = (): Promise<void> => new Promise<void>(resolve => { setTimeout(resolve, 0) })

/**
 * Read the block out of a row's disclosure, or undefined when it is not there
 * (or no longer is: the card closed), is shaped unlike the official one, or
 * has a switch that takes no input.
 */
function readView(container: HTMLElement): View | undefined {
  const group = container.querySelector<HTMLElement>('[role="group"][class*="modelReasoning"]')
  if (group === null || !group.isConnected) return undefined
  const toggle = group.querySelector<HTMLButtonElement>('button[role="switch"]')
  if (toggle === null) return undefined
  const rows: Row[] = []
  for (const element of group.querySelectorAll<HTMLElement>('[class*="modelReasoningRow"]')) {
    // The column-heading row is marked; the declared levels are not.
    if (element.getAttribute('aria-hidden') === 'true') continue
    const select = element.querySelector<HTMLSelectElement>('select')
    const input = element.querySelector<HTMLInputElement>('input[type="text"]')
    const remove = element.querySelector<HTMLButtonElement>('button')
    if (select === null || input === null || remove === null) return undefined
    rows.push({ select, input, remove, level: select.value, wire: input.value === '' ? null : input.value })
  }
  // The add button sits directly under the group; every other button is
  // nested in a row or in the heading.
  const add = Array.from(group.children).find((child): child is HTMLButtonElement => child.tagName === 'BUTTON')
  return { toggle, on: toggle.getAttribute('aria-checked') === 'true', rows, add }
}

/** What a round compares against: everything an action of this driver can move. */
function snapshot(view: View): string {
  return JSON.stringify([view.on, view.rows.map(row => [row.level, row.wire, row.input.disabled])])
}

const optionsOf = (select: HTMLSelectElement): string[] => Array.from(select.options, option => option.value)

// React owns both controls' values. Writing through the PROTOTYPE setters
// leaves its value trackers on the old value, so the event that follows reads
// as a real edit — the path a user's keystroke or pick takes.
function enterValue(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function pickLevel(select: HTMLSelectElement, level: string): void {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, level)
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

/** `level` when the value is the level's own, else `level=wire` — the suggestion line's spelling. */
function spelled(goal: Goal): string {
  const [level, wire] = goal
  return wire === null || wire === level ? level : `${level}=${wire}`
}

/**
 * The value a row ends up sending for a goal: the suggested one, or the
 * nearest the control accepts — which is reported, never dropped silently.
 * @param row - the row as rendered.
 * @param goal - the suggested level and value.
 * @param report - records a value the control could not take.
 * @returns the row's resulting value, null being an Off without one.
 */
function reachable(row: Row, goal: Goal, report: (goal: Goal) => void): string | null {
  const [level, wire] = goal
  if (row.input.disabled) {
    // Fixed here: a protocol that sends each level under its own name, or Off
    // on a kernel through 0.3.0-rc.5. The row keeps it.
    if (row.wire !== wire) report(goal)
    return row.wire
  }
  // The control refuses an empty value on every level but Off, so a thinking
  // level suggested without one is declared under its own name.
  if (wire === null && level !== 'off') {
    report(goal)
    return level
  }
  return wire
}

/** Whether a row already stands as the goal leaves it. */
function settled(row: Row, goal: Goal, report: (goal: Goal) => void): boolean {
  return row.level === goal[0] && row.wire === reachable(row, goal, report)
}

/**
 * Enter a suggested ladder into a row's official Reasoning levels block.
 *
 * Every round re-reads the block and takes one action. Rows that already
 * stand as the suggestion wants are kept in place (a matching prefix of it);
 * the first row that does not is renamed when the level is free, filled when
 * only its value differs, deleted when another row holds the level or the
 * suggestion has no use for it; missing levels are appended. `false` closes
 * the switch. Nothing is written when the block cannot be driven, and a
 * switch this function opened itself is closed again if not one suggested
 * level can be declared on the route.
 * @param container - the row's disclosure, where the official block lives.
 * @param efforts - the ladder Auto-adapt suggests.
 * @param wait - one round's pause for the official card to re-render.
 * @returns whether the block was driven, and which suggested values it could not take.
 */
export async function driveOfficialReasoningLevels(
  container: HTMLElement,
  efforts: ReasoningEfforts | false,
  wait: () => Promise<void> = nextTick,
): Promise<OfficialLevelsResult> {
  const goals: Goal[] = efforts === false ? [] : THINKING_LEVELS.flatMap((level): Goal[] => {
    const wire = efforts[level]
    return wire === undefined ? [] : [[level, wire]]
  })
  if (efforts !== false && goals.length === 0) return UNAVAILABLE
  const unmet = new Set<string>()
  const report = (goal: Goal): void => { unmet.add(spelled(goal)) }
  const driven = (): OfficialLevelsResult => ({ status: 'driven', unmet: goals.map(spelled).filter(item => unmet.has(item)) })
  // The block's state before the last action: an unchanged one means that
  // action has not landed yet.
  let before: string | undefined
  let stalled = 0
  // Whether the switch was off until this function turned it on, and whether
  // it is being turned off again.
  let opened = false
  let undoing = false

  for (let step = 0; step < MAX_STEPS; step++) {
    const view = readView(container)
    if (view === undefined || view.toggle.disabled) return UNAVAILABLE
    const mark = snapshot(view)
    if (mark === before) {
      if (++stalled >= STALL_LIMIT) return UNAVAILABLE
      await wait()
      continue
    }
    stalled = 0
    const { rows } = view
    const act = async (): Promise<void> => {
      before = mark
      await wait()
    }

    if (!view.on) {
      if (undoing) return UNAVAILABLE
      // A model that does not reason: nothing declared is exactly that.
      if (goals.length === 0) return driven()
      // Nothing is declared, so the route's levels are not on the page yet:
      // open the block to read them.
      view.toggle.click()
      opened = true
      await act()
      continue
    }
    if (goals.length === 0) {
      view.toggle.click()
      await act()
      continue
    }

    // The levels this route can declare: what the pickers offer plus what
    // the rows hold. A suggested level outside them is not this route's to
    // declare (pi-ai's Gemini route has no Off and no max).
    const offered = new Set<string>(rows.flatMap(row => [...optionsOf(row.select), row.level]))
    for (const goal of goals) if (!offered.has(goal[0])) report(goal)
    const declarable = goals.filter(([level]) => offered.has(level))
    if (declarable.length === 0) {
      // Leave the row as it was found: close the switch this function opened,
      // or stand down when the declaration was already there.
      if (!opened) return UNAVAILABLE
      view.toggle.click()
      undoing = true
      await act()
      continue
    }

    let index = 0
    while (index < rows.length && index < declarable.length && settled(rows[index]!, declarable[index]!, report)) index++
    if (index >= declarable.length && index >= rows.length) return driven()
    const row = rows[index]
    const goal = declarable[index]
    if (row === undefined) {
      // Every row stands; the rest of the ladder is appended.
      if (view.add === undefined || view.add.disabled) return UNAVAILABLE
      view.add.click()
    } else if (goal === undefined) {
      // The suggestion has no use for this row (or needs its level elsewhere).
      if (row.remove.disabled) return UNAVAILABLE
      row.remove.click()
    } else if (row.level === goal[0]) {
      // A row whose value is fixed already settled above, so this input takes one.
      enterValue(row.input, reachable(row, goal, report) ?? '')
    } else if (optionsOf(row.select).includes(goal[0])) {
      if (row.select.disabled) return UNAVAILABLE
      pickLevel(row.select, goal[0])
    } else {
      // Another row holds the level: it is still ahead, waiting to be
      // renamed or deleted, so this one goes first.
      if (row.remove.disabled) return UNAVAILABLE
      row.remove.click()
    }
    await act()
  }
  return UNAVAILABLE
}
