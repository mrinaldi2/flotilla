import { useLayoutEffect, useState } from "react";
import type { RefObject } from "react";
import type { Bot } from "../../protocol/entities";
import { moveBot, sameOrder, stepBot } from "./reorder";
import { useBotDrag } from "./useBotDrag";
import type { BotDragApi } from "./useBotDrag";

interface RowReorderOptions {
  readonly projectId: string;
  /** Every bot in the project, in roster order. */
  readonly bots: readonly Bot[];
  readonly canControl: boolean;
  readonly onReorderBots: (projectId: string, botIds: readonly string[]) => void;
  /** The grid the cards live in, so a moved card can take focus back. */
  readonly grid: RefObject<HTMLDivElement | null>;
}

export interface RowReorderApi {
  readonly drag: BotDragApi;
  /** The one-step move for a card, or null when it is already at that end. */
  readonly mover: (botId: string, delta: -1 | 1) => (() => void) | null;
}

/**
 * Every way of rearranging one project's cards — dragging, the keyboard and
 * the context menu — resolved to one new roster order for the daemon.
 *
 * Moving a card re-parents its focus target, which drops keyboard focus, so
 * a keyboard move hands focus back to the card once the new order renders.
 */
export function useRowReorder({
  projectId,
  bots,
  canControl,
  onReorderBots,
  grid,
}: RowReorderOptions): RowReorderApi {
  const order = bots.map((bot) => bot.id);
  // A fresh object per move, so stepping the same card twice refocuses twice.
  const [focusRequest, setFocusRequest] = useState<{ readonly botId: string } | null>(null);

  const commit = (next: readonly string[]): void => {
    if (!sameOrder(next, order)) {
      onReorderBots(projectId, next);
    }
  };

  const drag = useBotDrag(canControl && bots.length > 1, (botId, target) => {
    commit(moveBot(order, botId, target.botId, target.place));
  });

  useLayoutEffect(() => {
    if (focusRequest === null) {
      return;
    }
    grid.current
      ?.querySelector<HTMLElement>(`[data-bot-id="${CSS.escape(focusRequest.botId)}"]`)
      ?.focus();
  }, [focusRequest, grid]);

  const mover = (botId: string, delta: -1 | 1): (() => void) | null => {
    if (!canControl) {
      return null;
    }
    const next = stepBot(order, order, botId, delta);
    if (next === null) {
      return null;
    }
    return () => {
      setFocusRequest({ botId });
      commit(next);
    };
  };

  return { drag, mover };
}
