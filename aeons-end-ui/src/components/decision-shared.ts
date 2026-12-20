export interface DecisionSharedAction {
  key: string
  label: string
  /** Shared semantic action key (confirm, skip, accept, yes, no, option id). */
  dataAction?: string
  answerKind?: string
  primary?: boolean
  disabled?: boolean
  selected?: boolean
  ariaLabel?: string
  title?: string
  className?: string
}

export function isDecisionSpaceEvent(event: KeyboardEvent): boolean {
  return event.code === 'Space' && !event.isComposing &&
    !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
}

export function isDecisionInputTarget(event: Event): boolean {
  return event.target instanceof HTMLElement &&
    !!event.target.closest('input, textarea, select, [contenteditable="true"]')
}

export function decisionButtonByAction(
  scope: ParentNode | null | undefined,
  action: string,
): HTMLButtonElement | undefined {
  if (!scope) return undefined
  return Array.from(scope.querySelectorAll<HTMLButtonElement>('button'))
    .find(button => button.dataset.decisionAction === action)
}

export function decisionAvailableButtons(scope: ParentNode | null | undefined): HTMLButtonElement[] {
  if (!scope) return []
  return Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).filter(button =>
    !button.disabled
    && button.getClientRects().length > 0
    && !button.classList.contains('modal-close-button')
    // Cancel is never a shortcut target: Space must not abandon a voluntary Power payment.
    && button.dataset.decisionAction !== 'cancel')
}

export function decisionVisibleButtons(scope: ParentNode | null | undefined): HTMLButtonElement[] {
  if (!scope) return []
  return Array.from(scope.querySelectorAll<HTMLButtonElement>('button'))
    .filter(button => button.getClientRects().length > 0 && !button.classList.contains('modal-close-button'))
}

export function activeDecisionDialog(
  modalEl: HTMLElement | null | undefined,
  fallbackSelector = '.decision-overlay [role="dialog"]',
): HTMLElement | null {
  if (modalEl?.isConnected) return modalEl
  return Array.from(document.querySelectorAll<HTMLElement>(fallbackSelector))
    .find(element => element.getClientRects().length > 0) ?? null
}
