// A project's Team tab (UX-024, H-133 U2): its bots as cards, in place of the
// old sidebar list. Each says its state in a glyph and a word, what it is
// doing, the last thing it sent the owner, and what is new; opening one shows
// its page, on Reports. ⋯ holds what the sidebar row's menu did.

import { useRef, type ReactElement } from "react";
import type { Bot, BotActivity, BotState, TeamStatus } from "../../protocol/entities";
import type { OwnerThread, ProjectRow } from "../../protocol/gen/flotilla/home/v1/home_pb";
import { fromTheBot } from "../../protocol/home";
import { canSleep, resting } from "../../protocol/team";
import BotAvatar from "../BotAvatar";
import { BOT_STATE_LABEL } from "../bot/botStates";
import { clock } from "../home/homeText";
import { useRowMenu } from "../sidebar/useRowMenu";
import { moveKey } from "./moveKey";
import TeamQueue from "./TeamQueue";
import { useRowReorder } from "./useRowReorder";
import type { BotDragApi } from "./useBotDrag";
import type { DropAt } from "./reorder";

type Tone = "acc" | "ok" | "you" | "bad" | "off" | "wait";

/** The app's state colours: Working in the accent, Idle in green (UX-027). */
const STATE_GLYPH: Readonly<Record<BotState, readonly [string, Tone]>> = {
  starting: ["◌", "wait"],
  ready: ["○", "ok"],
  working: ["◑", "acc"],
  waiting_for_user: ["▲", "you"],
  waiting_for_approval: ["▲", "you"],
  rate_limited: ["⏸", "wait"],
  auth_failed: ["✗", "bad"],
  crashed: ["✗", "bad"],
  stopping: ["◌", "off"],
  stopped: ["○", "off"],
  asleep: ["◌", "off"],
  queued: ["◌", "wait"],
};

/** "◑ Working", in the state's tone. */
function StatePill({ state }: { readonly state: BotState }): ReactElement {
  const [glyph, tone] = STATE_GLYPH[state] ?? ["•", "wait"];
  return (
    <span className={`release-pill release-tone-${tone}`}>
      {glyph} {BOT_STATE_LABEL[state] ?? "Unknown"}
    </span>
  );
}

/** What changed for a bot since the owner last looked. */
interface Signals {
  readonly unread: number;
  readonly failed: number;
  /** Its last word anywhere, shown when it sent the owner nothing. */
  readonly activity: BotActivity | undefined;
}

interface TeamViewProps {
  readonly bots: readonly Bot[];
  readonly row: ProjectRow | null;
  /** The owner's threads, for each bot's last word to the owner. */
  readonly threads: readonly OwnerThread[];
  readonly unread: Readonly<Record<string, number>>;
  readonly failed: Readonly<Record<string, number>>;
  readonly activity: Readonly<Record<string, BotActivity>>;
  readonly leadBotId: string | null | undefined;
  readonly now: number;
  readonly canControl: boolean;
  readonly onOpenBot: (botId: string) => void;
  readonly onCreateBot: () => void;
  readonly onDeleteBot: (botId: string) => void;
  /** Puts this project's bots in this order. Only offered with control. */
  readonly onReorderBots: (projectId: string, botIds: readonly string[]) => void;
  /** This computer's running count and queue (0.23.0); none hides the counter. */
  readonly team?: TeamStatus | null;
  /** Every bot this app knows, to name a queued bot from another project. */
  readonly allBots?: readonly Bot[];
  /** Wake an asleep or queued bot (0.23.0); none hides Wake now. */
  readonly onWake?: (botId: string) => void;
  /** Send an on-demand bot to sleep (0.23.0); none hides Sleep now. */
  readonly onSleep?: (botId: string) => void;
}

/** ⋯ on a card; deleting is confirmed first. */
function CardMenu(props: {
  readonly name: string;
  readonly canControl: boolean;
  readonly menu: ReturnType<typeof useRowMenu>;
}): ReactElement | null {
  if (!props.canControl) {
    return null;
  }
  return (
    <button
      type="button"
      className="team-menu"
      aria-label={`More for ${props.name}`}
      onClick={props.menu.onOpenFrom}
    >
      ⋯
    </button>
  );
}

function cardMenuItems(props: {
  readonly bot: Bot;
  readonly onSleep?: () => void;
  readonly onMoveUp: (() => void) | null;
  readonly onMoveDown: (() => void) | null;
}): { readonly label: string; readonly onSelect: () => void }[] {
  const { onSleep } = props;
  return [
    ...(props.onMoveUp === null ? [] : [{ label: "Move up", onSelect: props.onMoveUp }]),
    ...(props.onMoveDown === null ? [] : [{ label: "Move down", onSelect: props.onMoveDown }]),
    ...(onSleep !== undefined && canSleep(props.bot)
      ? [{ label: "Sleep now", onSelect: onSleep }]
      : []),
  ];
}

function cardClass(dragging: boolean, drop: DropAt | null): string {
  const names = ["team-card"];
  if (dragging) {
    names.push("team-card-dragging");
  }
  if (drop !== null) {
    names.push(`team-card-drop-${drop.axis}`, `team-card-drop-${drop.place}`);
  }
  return names.join(" ");
}

/** What the bot is doing: its board item, else its description. */
function doingLine(bot: Bot, row: ProjectRow | null, lead: boolean): string {
  const items = row?.doing.filter((d) => d.assigneeBotId === bot.id) ?? [];
  const doing = items.map((d) => `${d.itemId} ${d.title}`).join(" · ");
  const role = lead ? "Lead" : "";
  return [role, doing.length > 0 ? doing : bot.description].filter((s) => s.length > 0).join(" · ");
}

/** "1 new", "⚠ 2 failed deliveries": badges in words. */
function Badges({ signals }: { readonly signals: Signals }): ReactElement {
  const { unread, failed } = signals;
  return (
    <>
      {unread > 0 ? (
        <span
          className="team-badge team-new"
          aria-label={`${unread} new ${unread === 1 ? "message" : "messages"}`}
        >
          {unread} new
        </span>
      ) : null}
      {failed > 0 ? (
        <span
          className="team-badge team-failed"
          title={`${failed} failed ${failed === 1 ? "delivery" : "deliveries"}`}
        >
          ⚠ {failed}
        </span>
      ) : null}
    </>
  );
}

/** The last thing the bot sent the owner, else the last thing it said at all. */
function LastWord(props: {
  readonly thread: OwnerThread | undefined;
  readonly activity: BotActivity | undefined;
  readonly now: number;
}): ReactElement | null {
  const last = props.thread?.last;
  if (last !== undefined && fromTheBot(last)) {
    const asked = last.asks && props.thread?.openQuestion === true;
    return (
      <blockquote className="home-quote">
        <b>
          {asked ? "Asked you" : "Sent you"}
          {last.at === undefined ? "" : ` · ${clock(last.at, props.now)}`}:{" "}
        </b>
        “{last.text}”
      </blockquote>
    );
  }
  const said = props.activity;
  return said === undefined ? null : (
    <p className="team-line team-activity" title={said.at}>
      {said.text}
    </p>
  );
}

function BotCard(props: {
  readonly bot: Bot;
  readonly line: string;
  readonly thread: OwnerThread | undefined;
  readonly signals: Signals;
  readonly now: number;
  readonly canControl: boolean;
  readonly onOpen: () => void;
  readonly onDelete: () => void;
  readonly onWake?: () => void;
  readonly onSleep?: () => void;
  readonly onMoveUp: (() => void) | null;
  readonly onMoveDown: (() => void) | null;
  readonly drag: BotDragApi;
  readonly dragging?: boolean;
  readonly drop?: DropAt | null;
}): ReactElement {
  const { bot, onWake, onMoveUp, onMoveDown } = props;
  const menu = useRowMenu({
    items: cardMenuItems({ bot, onSleep: props.onSleep, onMoveUp, onMoveDown }),
    deletion: props.canControl
      ? {
          label: "Delete bot",
          title: `Delete ${bot.name}?`,
          body: "Its session is stopped and the bot is archived along with its conversations.",
          confirmLabel: "Delete bot",
          onConfirm: props.onDelete,
        }
      : null,
  });
  const { drag } = props;
  return (
    // The card is the reorder surface. Open stays the control that selects the bot.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <article
      className={cardClass(props.dragging === true, props.drop ?? null)}
      aria-label={bot.name}
      data-testid="team-card"
      data-bot-id={bot.id}
      tabIndex={-1}
      aria-keyshortcuts={props.canControl ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
      onContextMenu={props.canControl ? menu.onContextMenu : undefined}
      onKeyDown={(event) => {
        moveKey(event, onMoveUp, onMoveDown);
      }}
      onPointerDown={(event) => {
        drag.pointerDown(bot.id, event);
      }}
      onPointerMove={(event) => {
        drag.pointerMove(bot.id, event);
      }}
      onClickCapture={drag.clickCapture}
    >
      <header className="team-card-head">
        <BotAvatar avatar={bot.avatar} name={bot.name} id={bot.id} size="sm" />
        <h3>{bot.name}</h3>
        <Badges signals={props.signals} />
        <StatePill state={bot.state} />
        <CardMenu name={bot.name} canControl={props.canControl} menu={menu} />
      </header>
      {menu.overlays}
      <p className="team-line">{props.line.length > 0 ? props.line : "No current item"}</p>
      {onWake !== undefined && props.canControl && resting(bot) ? (
        <button type="button" className="btn btn-small team-wake" onClick={onWake}>
          Wake now
        </button>
      ) : null}
      <LastWord thread={props.thread} activity={props.signals.activity} now={props.now} />
      <button type="button" className="btn btn-small home-open" onClick={props.onOpen}>
        Open {bot.name}
      </button>
    </article>
  );
}

/** Wake now and Sleep now for one bot, when the view offers them. */
function teamActions(
  props: TeamViewProps,
  botId: string,
): { readonly onWake?: () => void; readonly onSleep?: () => void } {
  const { onWake, onSleep } = props;
  return {
    onWake: onWake === undefined ? undefined : () => onWake(botId),
    onSleep: onSleep === undefined ? undefined : () => onSleep(botId),
  };
}

export default function TeamView(props: TeamViewProps): ReactElement {
  const working = props.bots.filter((b) => b.state === "working").length;
  const grid = useRef<HTMLDivElement>(null);
  const reorder = useRowReorder({
    projectId: props.bots[0]?.project_id ?? "",
    bots: props.bots,
    canControl: props.canControl,
    onReorderBots: props.onReorderBots,
    grid,
  });
  const dragging = reorder.drag.draggingId !== null;
  return (
    <div className="home">
      <div className="home-scroll">
        <p className="team-summary">
          {props.bots.length === 1 ? "1 bot" : `${props.bots.length} bots`}
          {working > 0 ? ` · ${working} working` : ""}
          {props.canControl ? (
            <button type="button" className="btn btn-small" onClick={props.onCreateBot}>
              ＋ New bot
            </button>
          ) : null}
        </p>
        {props.team == null ? null : (
          <TeamQueue team={props.team} bots={props.allBots ?? props.bots} now={props.now} />
        )}
        {props.bots.length === 0 ? (
          <p className="dash-empty">No bots in this project yet.</p>
        ) : (
          <div ref={grid} className={dragging ? "home-grid team-grid-dragging" : "home-grid"}>
            {props.bots.map((bot) => (
              <BotCard
                key={bot.id}
                bot={bot}
                line={doingLine(bot, props.row, bot.id === props.leadBotId)}
                thread={props.threads.find((t) => t.bot?.botId === bot.id)}
                signals={{
                  unread: props.unread[bot.id] ?? 0,
                  failed: props.failed[bot.id] ?? 0,
                  activity: props.activity[bot.id],
                }}
                now={props.now}
                canControl={props.canControl}
                onOpen={() => {
                  props.onOpenBot(bot.id);
                }}
                onDelete={() => {
                  props.onDeleteBot(bot.id);
                }}
                onMoveUp={reorder.mover(bot.id, -1)}
                onMoveDown={reorder.mover(bot.id, 1)}
                drag={reorder.drag}
                dragging={reorder.drag.draggingId === bot.id}
                drop={reorder.drag.target?.botId === bot.id ? reorder.drag.target : null}
                {...teamActions(props, bot.id)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
