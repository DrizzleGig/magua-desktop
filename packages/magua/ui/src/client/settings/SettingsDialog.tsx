/** Magua settings overlay: modal ownership, focus return, and the retained settings content. */
import { useId, useLayoutEffect, useRef, type ReactElement } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SettingsFace } from '../SettingsPage.tsx'
import { SettingsContent } from '../SettingsPage.tsx'
import type { SettingsDestinationId } from './destinations.ts'
import type { SettingsDialogSource } from './settings-dialog-store.ts'
import css from '../SettingsPage.module.css'

/** Injected face of the settings overlay; adds dialog closure and destination selection to the retained settings reads. */
export interface SettingsDialogInjected extends SettingsFace {
  /** Close the overlay and restore focus to the trigger. */
  closeSettings(): void
  /** @param destination - destination selected from the shared navigation. */
  selectSettingsDestination(destination: SettingsDestinationId): void
  /** Plugin-created dialog observable bound by the renderer to `useSettingsDialog`. */
  readonly hooks: { readonly settingsDialog: SettingsDialogSource }
}

/** Composed props of the `shell.overlay` settings entry. */
export type SettingsDialogProps =
  PropsRuntime<'shell.overlay'>
  & PropsLocale<'magua.home'>
  & InjectFace<SettingsDialogInjected>

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Render the settings overlay only while its store is open.
 *
 * Escape closes the overlay after the retained search has had its capture turn
 * (a non-empty search clears first; an empty search closes). Tab cycles inside
 * the dialog, the backdrop closes it, and the trigger receives focus again on
 * close. The surrounding main panel and its drafts stay mounted underneath.
 * @param props - overlay runtime props, locale, settings face, and dialog store hook.
 * @returns the dialog tree while open, otherwise null.
 */
export function SettingsDialog(props: SettingsDialogProps): ReactElement | null {
  const { useSettingsDialog, closeSettings, selectSettingsDestination } = props
  const state = useSettingsDialog(snapshot => snapshot)
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const closeRef = useRef(closeSettings)
  closeRef.current = closeSettings

  useLayoutEffect(() => {
    if (!state.open) return
    const dialog = dialogRef.current
    if (dialog === null) return
    const document = dialog.ownerDocument
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const initial = dialog.querySelector<HTMLElement>('[data-settings-autofocus]') ?? dialog
    initial.focus({ preventScroll: true })

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (!event.repeat) closeRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)]
        .filter(item => item.closest('[inert], [hidden]') === null)
      if (items.length === 0) {
        event.preventDefault()
        dialog.focus({ preventScroll: true })
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      if (first === undefined || last === undefined) return
      const focused = document.activeElement
      if (!dialog.contains(focused)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus({ preventScroll: true })
        return
      }
      if (event.shiftKey && (focused === first || focused === dialog)) {
        event.preventDefault()
        last.focus({ preventScroll: true })
      } else if (!event.shiftKey && focused === last) {
        event.preventDefault()
        first.focus({ preventScroll: true })
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      if (trigger?.isConnected === true) trigger.focus({ preventScroll: true })
    }
  }, [state.open])

  if (!state.open) return null

  return (
    <div className={css.overlay} role="presentation">
      <div
        className={css.backdrop}
        aria-hidden="true"
        data-settings-backdrop=""
        onClick={() => { closeSettings() }}
      />
      <div
        ref={dialogRef}
        className={css.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-shortcut-modal="settings"
        tabIndex={-1}
      >
        <SettingsContent
          {...props}
          destination={state.destination}
          community={state.community === true}
          market={state.market === true}
          onDestinationChange={selectSettingsDestination}
          onRequestClose={closeSettings}
          titleId={titleId}
        />
      </div>
    </div>
  )
}
