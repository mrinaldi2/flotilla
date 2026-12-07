import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import * as fx from "../../test/fixtures";
import TeamView from "./TeamView";

const threeBots = [
  fx.bot({ id: "b1", name: "ann", sort_order: 0 }),
  fx.bot({ id: "b2", name: "bob", sort_order: 1 }),
  fx.bot({ id: "b3", name: "cat", sort_order: 2 }),
];

function renderRoster(canControl = true) {
  const onReorderBots = vi.fn<(projectId: string, botIds: readonly string[]) => void>();
  const onOpenBot = vi.fn<(botId: string) => void>();
  renderTeam(onReorderBots, onOpenBot, canControl);
  return { onReorderBots, onOpenBot };
}

function renderTeam(
  onReorderBots: (projectId: string, botIds: readonly string[]) => void,
  onOpenBot: (botId: string) => void,
  canControl: boolean,
): void {
  render(
    <TeamView
      bots={threeBots}
      row={null}
      threads={[]}
      unread={{}}
      failed={{}}
      activity={{}}
      leadBotId={null}
      now={Date.parse("2024-05-01T09:00:00.000Z")}
      canControl={canControl}
      onOpenBot={onOpenBot}
      onCreateBot={vi.fn<() => void>()}
      onDeleteBot={vi.fn<(botId: string) => void>()}
      onReorderBots={onReorderBots}
    />,
  );
}

function card(name: string): HTMLElement {
  return screen.getByRole("article", { name });
}

describe("Team bot order", () => {
  it("offers only the moves that exist from the context menu", async () => {
    renderRoster();

    await userEvent.setup().pointer({ keys: "[MouseRight]", target: card("ann") });
    expect(screen.queryByRole("menuitem", { name: "Move up" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Move down" })).toBeInTheDocument();
    await userEvent.setup().keyboard("{Escape}");

    await userEvent.setup().pointer({ keys: "[MouseRight]", target: card("cat") });
    expect(screen.getByRole("menuitem", { name: "Move up" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Move down" })).not.toBeInTheDocument();
  });

  it("moves a bot up from the context menu", async () => {
    const user = userEvent.setup();
    const { onReorderBots } = renderRoster();

    await user.pointer({ keys: "[MouseRight]", target: card("cat") });
    await user.click(screen.getByRole("menuitem", { name: "Move up" }));

    expect(onReorderBots).toHaveBeenCalledWith("p1", ["b1", "b3", "b2"]);
  });

  it("offers no moves without the control grant", async () => {
    renderRoster(false);
    await userEvent.setup().pointer({ keys: "[MouseRight]", target: card("bob") });
    expect(screen.queryByRole("menuitem", { name: "Move up" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Move down" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More for bob" })).not.toBeInTheDocument();
  });

  it("moves the focused card with Alt+Arrow keys", async () => {
    const user = userEvent.setup();
    const { onReorderBots } = renderRoster();

    card("ann").focus();
    await user.keyboard("{Alt>}{ArrowUp}{/Alt}");
    expect(onReorderBots).not.toHaveBeenCalled();

    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(onReorderBots).toHaveBeenCalledWith("p1", ["b2", "b1", "b3"]);
  });

  it("ignores plain arrow keys", async () => {
    const user = userEvent.setup();
    const { onReorderBots } = renderRoster();
    card("ann").focus();
    await user.keyboard("{ArrowDown}");
    expect(onReorderBots).not.toHaveBeenCalled();
  });

  it("drags a card below another", () => {
    const { onReorderBots } = renderRoster();

    fireEvent.pointerDown(card("ann"), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(window, { clientX: 0, clientY: 30 });
    fireEvent.pointerMove(card("cat"), { clientX: 0, clientY: 30 });
    expect(card("cat")).toHaveClass("team-card-drop-after");
    expect(card("ann")).toHaveClass("team-card-dragging");
    fireEvent.pointerUp(window);

    expect(onReorderBots).toHaveBeenCalledWith("p1", ["b2", "b3", "b1"]);
    expect(card("cat")).not.toHaveClass("team-card-drop-after");
  });

  it("treats a press without movement as a click", () => {
    const { onReorderBots, onOpenBot } = renderRoster();

    fireEvent.pointerDown(card("bob"), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(window, { clientX: 0, clientY: 2 });
    fireEvent.pointerUp(window);
    fireEvent.click(screen.getByRole("button", { name: "Open bob" }));

    expect(onReorderBots).not.toHaveBeenCalled();
    expect(onOpenBot).toHaveBeenCalledWith("b2");
  });

  it("swallows the click that ends a drag", () => {
    const { onReorderBots, onOpenBot } = renderRoster();

    fireEvent.pointerDown(card("ann"), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(window, { clientX: 0, clientY: 30 });
    fireEvent.pointerUp(window);
    fireEvent.click(screen.getByRole("button", { name: "Open ann" }));

    expect(onOpenBot).not.toHaveBeenCalled();
    expect(onReorderBots).not.toHaveBeenCalled();
  });

  it("cancels a drag with Escape", () => {
    const { onReorderBots } = renderRoster();

    fireEvent.pointerDown(card("ann"), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(window, { clientX: 0, clientY: 30 });
    fireEvent.pointerMove(card("cat"), { clientX: 0, clientY: 30 });
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerUp(window);

    expect(onReorderBots).not.toHaveBeenCalled();
  });

  it("does not drag without the control grant", () => {
    const { onReorderBots } = renderRoster(false);

    fireEvent.pointerDown(card("ann"), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(window, { clientX: 0, clientY: 30 });
    fireEvent.pointerMove(card("cat"), { clientX: 0, clientY: 30 });
    fireEvent.pointerUp(window);

    expect(onReorderBots).not.toHaveBeenCalled();
  });
});
