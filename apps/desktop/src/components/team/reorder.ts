/** Where a dragged bot lands relative to the card it is dropped on. */
export type DropPlace = "before" | "after";

/** Which edge of the card the insertion line sits on. */
type DropAxis = "x" | "y";

export interface DropAt {
  readonly place: DropPlace;
  readonly axis: DropAxis;
}

/**
 * Before or after the card, on the axis the pointer is furthest along.
 * A wide row uses the vertical midpoint; a card beside another uses the
 * horizontal one. A zero-size box (jsdom) falls back to vertical, matching
 * a list of rows.
 */
export function dropAt(rect: DOMRect, clientX: number, clientY: number): DropAt {
  const dx = clientX - (rect.left + rect.width / 2);
  const dy = clientY - (rect.top + rect.height / 2);
  const horizontal = Math.abs(dx) * rect.height > Math.abs(dy) * rect.width;
  if (horizontal) {
    return { place: dx < 0 ? "before" : "after", axis: "x" };
  }
  return { place: dy < 0 ? "before" : "after", axis: "y" };
}

/**
 * Moves `botId` next to `targetId` in a project's full order. Returns the
 * order unchanged when either bot is missing or they are the same bot.
 */
export function moveBot(
  order: readonly string[],
  botId: string,
  targetId: string,
  place: DropPlace,
): readonly string[] {
  if (botId === targetId || !order.includes(botId)) {
    return order;
  }
  const without = order.filter((id) => id !== botId);
  const at = without.indexOf(targetId);
  if (at === -1) {
    return order;
  }
  const index = place === "before" ? at : at + 1;
  return [...without.slice(0, index), botId, ...without.slice(index)];
}

/**
 * Moves a bot one step past its neighbour in the cards the user can see.
 *
 * `visible` is that list. A bot left out of it (the old pinned strip) is
 * skipped, so "down" passes the next card rather than a hidden neighbour.
 * Flotilla shows every live bot, so `visible` is the full roster. Returns
 * null when there is no neighbour in that direction.
 */
export function stepBot(
  order: readonly string[],
  visible: readonly string[],
  botId: string,
  delta: -1 | 1,
): readonly string[] | null {
  const at = visible.indexOf(botId);
  if (at === -1) {
    return null;
  }
  const neighbour = visible[at + delta];
  if (neighbour === undefined) {
    return null;
  }
  return moveBot(order, botId, neighbour, delta < 0 ? "before" : "after");
}

export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}
