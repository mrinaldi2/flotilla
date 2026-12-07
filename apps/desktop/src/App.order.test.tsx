import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { openTeam, waitForHome } from "./test/appNav";
import { FakeDaemon } from "./test/fakeDaemon";
import * as fx from "./test/fixtures";

let daemon: FakeDaemon;

vi.mock("./components/TerminalPane", () => ({
  default: (): React.ReactElement => <div data-testid="terminal" />,
}));
vi.mock("./protocol/client", () => ({
  DaemonClient: function DaemonClientDouble(): FakeDaemon {
    return daemon;
  },
}));
vi.mock("./token", () => ({ readClientToken: () => Promise.resolve("token") }));

const ann = fx.bot({ id: "b1", name: "ann", sort_order: 0 });
const bob = fx.bot({ id: "b2", name: "bob", sort_order: 1 });

function seedDaemon(): FakeDaemon {
  return new FakeDaemon()
    .onRequest("list_projects", () => ({ type: "projects", req_id: "1", projects: [fx.project()] }))
    .onRequest("list_bots", () => ({ type: "bots", req_id: "1", bots: [ann, bob] }))
    .onRequest("list_conversations", () => ({
      type: "conversations",
      req_id: "1",
      conversations: [fx.conversation()],
    }))
    .onRequest("list_deliveries", () => ({ type: "deliveries", req_id: "1", deliveries: [] }))
    .onRequest("list_routines", () => ({ type: "routines", req_id: "1", routines: [] }))
    .onRequest("list_messages", () => ({ type: "messages", req_id: "1", messages: [] }));
}

function cardNames(): string[] {
  return screen.getAllByTestId("team-card").map((node) => {
    return within(node).getByRole("heading").textContent ?? "";
  });
}

async function renderTeam(): Promise<void> {
  render(<App />);
  daemon.setStatus("connected");
  await waitForHome();
  await openTeam();
}

describe("bot order", () => {
  beforeEach(() => {
    daemon = seedDaemon();
    daemon.status = "disconnected";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("moves a bot at once and asks the daemon to keep it", async () => {
    const user = userEvent.setup();
    daemon.onRequest("reorder_bots", () => ({
      type: "bots",
      req_id: "1",
      bots: [
        { ...bob, sort_order: 0 },
        { ...ann, sort_order: 1 },
      ],
    }));
    await renderTeam();
    expect(cardNames()).toEqual(["ann", "bob"]);

    await user.click(screen.getByRole("button", { name: "More for ann" }));
    await user.click(screen.getByRole("menuitem", { name: "Move down" }));

    expect(cardNames()).toEqual(["bob", "ann"]);
    const request = daemon.requests.find((entry) => entry.body.type === "reorder_bots");
    expect(request?.body).toEqual({
      type: "reorder_bots",
      project_id: "p1",
      bot_ids: ["b2", "b1"],
    });
  });

  it("follows a reorder made by another client", async () => {
    await renderTeam();
    act(() => {
      daemon.emit("bots_reordered", {
        type: "bots_reordered",
        project_id: "p1",
        bot_ids: ["b2", "b1"],
      });
    });
    expect(cardNames()).toEqual(["bob", "ann"]);
  });

  it("puts the daemon's order back when a reorder is refused", async () => {
    const user = userEvent.setup();
    daemon.onRequest("reorder_bots", () => {
      throw new Error("bot not found");
    });
    await renderTeam();

    await user.click(screen.getByRole("button", { name: "More for ann" }));
    await user.click(screen.getByRole("menuitem", { name: "Move down" }));

    await waitFor(() => {
      expect(screen.getByText("Reorder bots failed")).toBeInTheDocument();
    });
    expect(cardNames()).toEqual(["ann", "bob"]);
  });
});
