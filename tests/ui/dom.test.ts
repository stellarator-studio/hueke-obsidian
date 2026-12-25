import { describe, expect, it } from "vitest";
import { activatable, createDiv, createEl } from "../../srcs/ui/dom";
import { surface } from "../helpers";

describe("activatable", () => {
  /** A row that opens something, with a link and a button of its own on it. */
  function row() {
    const { el, html } = surface();
    const ran: string[] = [];
    const box = createDiv(html, { cls: "box" });
    activatable(box, () => ran.push("box"), "button");
    activatable(createDiv(box, { cls: "chip" }), () => ran.push("chip"), "link", { inside: true });
    createEl(box, "button", { cls: "mark" });
    return { ran, one: (cls: string) => el.one(cls) };
  }

  it("runs on a click, Enter, and for a button on Space", () => {
    const { ran, one } = row();
    one("box").click();
    one("box").fire("keydown", { key: "Enter" });
    one("box").fire("keydown", { key: " " });
    one("box").fire("keydown", { key: "a" });
    expect(ran).toEqual(["box", "box", "box"]);
    expect(one("box").getAttribute("tabindex")).toBe("0");
  });

  it("keeps what is inside from running what it is on", () => {
    const { ran, one } = row();
    one("chip").click();
    one("chip").fire("keydown", { key: "Enter" });
    one("mark").fire("keydown", { key: "Enter" });
    expect(ran).toEqual(["chip", "chip"]);
  });
});
