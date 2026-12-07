import { useEffect, useRef, useState } from "react";
import type { MouseEvent, PointerEvent } from "react";
import { useLatestRef } from "../../app/useLatestRef";
import { dropAt } from "./reorder";
import type { DropAt } from "./reorder";

/** How far the pointer must travel before a press becomes a drag. */
const DRAG_THRESHOLD_PX = 4;

interface Press {
  readonly botId: string;
  readonly startX: number;
  readonly startY: number;
  readonly active: boolean;
}

export interface DropTarget extends DropAt {
  readonly botId: string;
}

export interface BotDragApi {
  /** The bot being dragged, once the pointer has moved far enough. */
  readonly draggingId: string | null;
  readonly target: DropTarget | null;
  readonly pointerDown: (botId: string, event: PointerEvent<HTMLElement>) => void;
  readonly pointerMove: (botId: string, event: PointerEvent<HTMLElement>) => void;
  readonly clickCapture: (event: MouseEvent<HTMLElement>) => void;
}

/**
 * Pointer-driven dragging of the bot cards in one project.
 *
 * Built on pointer events rather than HTML5 drag and drop: the Tauri webview
 * claims native drops for files on Windows, and pointer events behave the
 * same in every webview and in tests. Cards only report which of them the
 * pointer is over; press, release and cancel are watched on the window so a
 * drag released outside the grid ends cleanly.
 */
export function useBotDrag(
  enabled: boolean,
  onDrop: (botId: string, target: DropTarget) => void,
): BotDragApi {
  const [press, setPress] = useState<Press | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  // A drag ends with a click on the card it was released over; that click
  // must not also open the bot.
  const swallowClick = useRef(false);
  const targetRef = useLatestRef(target);
  const onDropRef = useLatestRef(onDrop);

  useEffect(() => {
    if (press === null) {
      return undefined;
    }
    const end = (): void => {
      setPress(null);
      setTarget(null);
    };
    const onMove = (event: globalThis.PointerEvent): void => {
      const dx = event.clientX - press.startX;
      const dy = event.clientY - press.startY;
      if (!press.active && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
        setPress({ ...press, active: true });
      }
    };
    const onUp = (): void => {
      const dropOn = targetRef.current;
      if (press.active) {
        swallowClick.current = true;
        if (dropOn !== null) {
          onDropRef.current(press.botId, dropOn);
        }
      }
      end();
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        end();
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", end);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", onKey);
    };
  }, [onDropRef, press, targetRef]);

  const pointerDown = (botId: string, event: PointerEvent<HTMLElement>): void => {
    swallowClick.current = false;
    if (enabled && event.button === 0) {
      setPress({ botId, startX: event.clientX, startY: event.clientY, active: false });
    }
  };
  const pointerMove = (botId: string, event: PointerEvent<HTMLElement>): void => {
    if (press === null || !press.active) {
      return;
    }
    if (botId === press.botId) {
      setTarget(null);
      return;
    }
    const place = dropAt(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY);
    if (target?.botId !== botId || target.place !== place.place || target.axis !== place.axis) {
      setTarget({ botId, ...place });
    }
  };
  const clickCapture = (event: MouseEvent<HTMLElement>): void => {
    if (swallowClick.current) {
      swallowClick.current = false;
      event.stopPropagation();
      event.preventDefault();
    }
  };

  return {
    draggingId: press?.active === true ? press.botId : null,
    target,
    pointerDown,
    pointerMove,
    clickCapture,
  };
}
