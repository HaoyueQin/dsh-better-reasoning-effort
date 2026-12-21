/**
 * The composer model menu injection: the reasoning-effort slider mounted
 * inside the OFFICIAL model menu opened from the bottom-right seat. The seat's
 * trigger is never touched — the official "model · effort" display stays.
 *
 * This module owns two decisions: where the slider's foreign body sits, and
 * whether the official pane currently showing is a drill-in. The model list
 * and the effort list both render `[role="menuitemradio"]` rows and both
 * replace the root cells, so the replica retires while either is open and the
 * official pane is the only content. DSH 0.3.0 also renders detail panes
 * with a group role and no radio rows.
 *
 * @module dsh-better-reasoning-effort/client/injection/composer-menu
 */

import { createElement } from 'react'
import { flushSync } from 'react-dom'
import type { ReactNode } from 'react'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots'
import { PLUGIN_ID } from '../../constants.js'
import { ComposerSlider } from '../ComposerSlider.js'
import type { ModelDirectoryLike } from '../types.js'
import { EffortBoundary, mountReact, unmountReact, type ForeignMount } from './mount.js'

/** Only the Model and Effort cells are replicated. Pane launchers such as Agent Teams stay native. */
function isReplicatedCell(element: Element): element is HTMLButtonElement {
  return element instanceof HTMLButtonElement
    && element.getAttribute('role') === 'menuitem'
    && !element.hasAttribute('data-model-menu-pane')
}

function isDrillIn(menu: HTMLElement): boolean {
  return menu.getAttribute('role') === 'group' || menu.querySelector('[role="menuitemradio"]') !== null
}

/** Everything the composer injection needs from its host. */
export interface ComposerMenuDeps {
  /** The official menu element, or undefined while it is closed. */
  menuOf: () => HTMLElement | undefined
  /** The plugin's locale-bound translator. */
  t: Translate
  /** Wrap a subtree so it re-translates on a language switch. */
  refreshed: (children: () => ReactNode) => ReactNode
  /** Whether the composer slider preference is on. */
  sliderEnabled: () => boolean
  /** The current session's model directory, or undefined in the boot window. */
  directory: () => ModelDirectoryLike | undefined
}

/** The composer injection's face: one reconcile per scan, one dispose per fiber. */
export interface ComposerMenuInjection {
  /** Mount/reposition/retire the foreign root (idempotent, mutation-cheap). */
  reconcile: () => void
  /** Unmount the root; the fiber is going away. */
  dispose: () => void
}

/**
 * Re-run the official placement inside the CURRENT frame.
 *
 * The card anchors itself in a layout effect (ModelSelect.tsx:163-188) that
 * runs BEFORE this module's MutationObserver injection, so its `top` is
 * computed from the PRE-injection height: the slider replica is still shown,
 * which floated the card ~56px above the trigger. The edit is done
 * synchronously by the caller (the injected root commits inside `flushSync`,
 * the replica is hidden inline), so this flushSync-wrapped `resize` lets the
 * official `place()` re-measure and commit BEFORE the browser paints — no
 * intermediate frame is ever shown. Waiting for a later frame (the previous
 * implementation) is exactly what made the menu visibly jump.
 *
 * Only the official effect ever writes the card's position: this module still
 * adds no class and no inline style of its own.
 *
 * COUPLING (deliberate, and the reason there is no geometry code here): this
 * works only because the official card re-runs its `place()` on a window
 * `resize` and commits the result through React state. A kernel that switches
 * to `requestAnimationFrame` placement or writes the position outside React
 * would leave this a no-op — the menu would keep the pre-injection `top`
 * instead of jumping, i.e. it would degrade back to the mis-anchored (not
 * broken) state the earlier fixes describe, never to a crash.
 */
const rePlaceInFrame = (): void => {
  flushSync(() => { window.dispatchEvent(new Event('resize')) })
}

/**
 * Build the composer menu injection.
 * @param deps - menu lookup, copy, locale refresh, preference and directory.
 * @returns the injection's {@link ComposerMenuInjection} face.
 */
export function createComposerMenu(deps: ComposerMenuDeps): ComposerMenuInjection {
  const { menuOf, t, refreshed, sliderEnabled, directory } = deps
  let sliderMount: ForeignMount | undefined
  let lastDrillIn: boolean | undefined
  // Reconcile temporarily hides the official root cells and adds a sizing
  // class to the host menu. Keep the pre-injection values so a fiber dispose
  // (or a menu replacement) leaves the official DOM exactly as it was.
  let hostedMenu: HTMLElement | undefined
  let hostClassWasPresent = false
  const hiddenCellDisplays = new Map<HTMLButtonElement, string>()

  const restoreOfficialMenu = (): void => {
    if (hostedMenu !== undefined) {
      if (!hostClassWasPresent) hostedMenu.classList.remove('bre-model-menu-host')
      for (const [cell, display] of hiddenCellDisplays) cell.style.display = display
    }
    hiddenCellDisplays.clear()
    hostedMenu = undefined
    hostClassWasPresent = false
  }

  const unmount = (): void => {
    restoreOfficialMenu()
    unmountReact(sliderMount)
    sliderMount = undefined
  }

  /** Reconcile the slider into the official model menu (idempotent). */
  const reconcileSliderInto = (menu: HTMLElement): void => {
    if (!sliderEnabled()) {
      // The preference flipped off while the menu stayed open: restore the
      // exact class/style values captured before the active branch hid them.
      unmount()
      return
    }
    const resolved = directory()
    if (resolved === undefined) {
      // Transient boot window only: the seat itself cannot mount before the
      // directory service resolves, so a menu open here is momentary. The
      // next DOM mutation re-enters (the mounted slider keeps its face).
      return
    }
    // React re-renders the menu around a foreign node; keep our wrapper as the
    // menu's FIRST child by re-inserting it whenever a re-render displaced it.
    // The React root survives DOM moves (the fiber tree is position-independent),
    // so a displaced slider is re-attached, never re-created.
    if (sliderMount === undefined) {
      const wrapper = document.createElement('div')
      wrapper.dataset['plugin'] = PLUGIN_ID
      wrapper.dataset['breSlider'] = '1'
      menu.insertBefore(wrapper, menu.firstChild)
      sliderMount = mountReact(wrapper,
        createElement(EffortBoundary, {
          fallbackText: t('renderFailed'),
          children: refreshed(() => createElement(ComposerSlider, {
            directory: resolved,
            t,
            // Our model row replicates upstream's: clicking it opens the
            // OFFICIAL model list. The official cells are the menu's DIRECT
            // children (role=menuitem); this replicated row is nested inside
            // the wrapper, so a document-order querySelector would find our
            // OWN row first and recurse — the direct-child scope is what
            // keeps the click on the official "Model" cell. The drill-in
            // lists use menuitemradio and are never matched.
            pickModel: () => {
              const official = Array.from(menu.children).find(isReplicatedCell)
              official?.click()
            },
          })),
        }),
        // Sync: the replica changes the menu's height, so it must be committed
        // before rePlaceInFrame re-measures (same-frame, no visible jump).
        { sync: true },
      )
    } else if (sliderMount.wrapper.parentElement !== menu || menu.firstChild !== sliderMount.wrapper) {
      menu.insertBefore(sliderMount.wrapper, menu.firstChild)
    }
    if (hostedMenu !== menu) {
      restoreOfficialMenu()
      hostedMenu = menu
      hostClassWasPresent = menu.classList.contains('bre-model-menu-host')
    }
    // The replicated popover body takes the upstream .re-model-menu box.
    menu.classList.add('bre-model-menu-host')
    // Popover replication rules, mirroring upstream's pane behaviour:
    //  - ROOT pane: our body (slider + separator + model row) IS the content;
    //    the official menu's root cells (role=menuitem direct children —
    //    "Model" and "Effort") are duplicated and hidden. A pane switch
    //    re-creates them and the next scan re-applies.
    //  - Drill-in: the official model, effort or detail pane takes over.
    // Known tradeoff (a11y): the official shell's Arrow-key roving focus walks
    // the hidden cells — focus() on a display:none node is a no-op — so
    // keyboard users reach the replica via Tab; the replica row's Enter opens
    // the official model list, keeping model switching keyboard-reachable.
    if (isDrillIn(menu)) {
      // Focus handoff BEFORE hiding: the replica row (possibly focused) is
      // about to become display:none. Without moving focus first the browser
      // drops it to <body>, the official shell's onBlur reads that as "focus
      // left the seat" and closes the menu instantly — the flash-out that
      // made the model list unusable. The menu itself sits inside the seat
      // root, so focusing it keeps the blur inside (tabindex -1: no Tab
      // stop, no focus ring for programmatic focus).
      if (sliderMount.wrapper.contains(document.activeElement)) {
        menu.tabIndex = -1
        menu.focus({ preventScroll: true })
      }
      sliderMount.wrapper.style.display = 'none'
    } else {
      sliderMount.wrapper.style.display = ''
      const cells = Array.from(menu.children).filter(isReplicatedCell)
      // Returning from a drill-in leaves the official shell's focus on the
      // freshly rendered Model/Effort cell. Hide it only after handing focus
      // to the visible replica: a focused node becoming display:none drops
      // focus to <body>, which the shell's onBlur treats as leaving the seat
      // and closes the menu. This mirrors the drill-in handoff above.
      if (cells.some(cell => cell === document.activeElement || cell.contains(document.activeElement))) {
        const replica = sliderMount.wrapper.querySelector<HTMLButtonElement>('.bre-model-row')
        if (replica !== null && !replica.disabled) replica.focus({ preventScroll: true })
        if (document.activeElement !== replica) {
          menu.tabIndex = -1
          menu.focus({ preventScroll: true })
        }
      }
      for (const cell of cells) {
        if (!hiddenCellDisplays.has(cell)) hiddenCellDisplays.set(cell, cell.style.display)
        cell.style.display = 'none'
      }
    }
  }

  const reconcile = (): void => {
    const menu = menuOf()
    if (menu === undefined) {
      unmount()
      lastDrillIn = undefined
      return
    }

    reconcileSliderInto(menu)

    // A drill-in pane is exactly when this module rewrites the menu's contents
    // (the slider replica hides, or comes back), so the card's
    // already-computed `top` is stale. That edit is synchronous (the replica
    // toggles inline), so the official placement can be re-run in THIS frame —
    // no jump is ever painted. A menu whose slider is off writes nothing, so
    // it needs no re-place.
    const drillIn = isDrillIn(menu)
    if (drillIn !== lastDrillIn) {
      lastDrillIn = drillIn
      if (sliderEnabled()) rePlaceInFrame()
    }
  }

  const dispose = (): void => {
    unmount()
    lastDrillIn = undefined
  }

  return { reconcile, dispose }
}
