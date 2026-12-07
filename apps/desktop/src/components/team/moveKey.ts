import type { KeyboardEvent } from "react";

/** Alt/Option+Up and Alt/Option+Down move the focused card one step. */
export function moveKey(
  event: KeyboardEvent<HTMLElement>,
  onMoveUp: (() => void) | null,
  onMoveDown: (() => void) | null,
): void {
  if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) {
    return;
  }
  let move: (() => void) | null = null;
  if (event.key === "ArrowUp") {
    move = onMoveUp;
  } else if (event.key === "ArrowDown") {
    move = onMoveDown;
  }
  if (move === null) {
    return;
  }
  event.preventDefault();
  move();
}
