import { describe, expect, it } from "vitest";
import { dropAt, moveBot, sameOrder, stepBot } from "./reorder";

function rect(width: number, height: number): DOMRect {
  return new DOMRect(0, 0, width, height);
}

describe("dropAt", () => {
  it("uses the vertical midpoint of a row", () => {
    const box = rect(200, 40);
    expect(dropAt(box, 100, 10)).toEqual({ place: "before", axis: "y" });
    expect(dropAt(box, 100, 30)).toEqual({ place: "after", axis: "y" });
  });

  it("uses the horizontal midpoint of a card beside another", () => {
    const box = rect(100, 100);
    expect(dropAt(box, 10, 50)).toEqual({ place: "before", axis: "x" });
    expect(dropAt(box, 90, 50)).toEqual({ place: "after", axis: "x" });
  });
});

describe("moveBot", () => {
  it("drops a bot before or after another", () => {
    expect(moveBot(["a", "b", "c"], "a", "c", "after")).toEqual(["b", "c", "a"]);
    expect(moveBot(["a", "b", "c"], "c", "a", "before")).toEqual(["c", "a", "b"]);
    expect(moveBot(["a", "b", "c"], "a", "c", "before")).toEqual(["b", "a", "c"]);
  });

  it("ignores a drop on itself or on an unknown bot", () => {
    const order = ["a", "b"];
    expect(moveBot(order, "a", "a", "after")).toBe(order);
    expect(moveBot(order, "a", "zz", "after")).toBe(order);
    expect(moveBot(order, "zz", "a", "after")).toBe(order);
  });
});

describe("stepBot", () => {
  it("moves one step among the visible cards", () => {
    expect(stepBot(["a", "b", "c"], ["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(stepBot(["a", "b", "c"], ["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
  });

  // `b` is omitted from the visible list, so stepping `a` down passes `c`.
  it("steps past the next card rather than a bot left out of the list", () => {
    expect(stepBot(["a", "b", "c"], ["a", "c"], "a", 1)).toEqual(["b", "c", "a"]);
  });

  it("has nothing to do at either end, or for a bot that is not a card", () => {
    expect(stepBot(["a", "b"], ["a", "b"], "a", -1)).toBeNull();
    expect(stepBot(["a", "b"], ["a", "b"], "b", 1)).toBeNull();
    expect(stepBot(["a", "b"], ["b"], "a", 1)).toBeNull();
  });
});

describe("sameOrder", () => {
  it("compares element by element", () => {
    expect(sameOrder(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameOrder(["a", "b"], ["b", "a"])).toBe(false);
    expect(sameOrder(["a"], ["a", "b"])).toBe(false);
  });
});
