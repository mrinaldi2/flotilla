import html from "../index.html?raw";
import { describe, expect, it } from "vitest";

describe("homepage", () => {
  it("publishes Flotilla instead of the old Gravity site", () => {
    expect(html).not.toContain("getgravity.build");
    expect(html).not.toContain("gravity_os");
    expect(html).toContain("https://mrinaldi2.github.io/flotilla/");
    expect(html).toContain("https://github.com/mrinaldi2/flotilla/releases/latest");
    expect(html).toContain("https://github.com/mrinaldi2/flotilla-ios");
    expect(html).toContain("Windows x64");
    expect(html).toContain("Codex CLI");
    expect(html).toContain("Needs you");
    expect(html).toContain("Save as draft");
    expect(html).toContain("Open source, in its own repository.");
    expect(html).not.toContain("Manuel");
    expect(html).not.toContain('https://github.com/mrinaldi2"');
    expect(html).not.toContain("flotilla-control-center.png");
    expect(html).not.toContain("Control center");
  });
});
