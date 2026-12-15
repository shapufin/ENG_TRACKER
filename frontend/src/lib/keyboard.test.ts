import { describe, expect, it } from "vitest";
import { shouldIgnoreNavigationKey } from "./keyboard";

const keyOn = (target: EventTarget, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent("keydown", { key: "ArrowDown", cancelable: true, ...init });
  Object.defineProperty(e, "target", { value: target });
  return e;
};

describe("shouldIgnoreNavigationKey", () => {
  it("lets a plain arrow on ordinary content through", () => {
    expect(shouldIgnoreNavigationKey(keyOn(document.createElement("div")))).toBe(false);
  });

  it("ignores modified presses and keys a handler already consumed", () => {
    const div = document.createElement("div");
    expect(shouldIgnoreNavigationKey(keyOn(div, { metaKey: true }))).toBe(true);
    const consumed = keyOn(div);
    consumed.preventDefault();
    expect(shouldIgnoreNavigationKey(consumed)).toBe(true);
  });

  it("ignores editable targets and anything inside a menu", () => {
    const editable = document.createElement("div");
    editable.contentEditable = "true";
    // JSDOM does not compute isContentEditable from the attribute.
    Object.defineProperty(editable, "isContentEditable", { value: true });
    expect(shouldIgnoreNavigationKey(keyOn(editable))).toBe(true);

    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    const label = document.createElement("span");
    menu.append(label);
    expect(shouldIgnoreNavigationKey(keyOn(label))).toBe(true);
    expect(shouldIgnoreNavigationKey(keyOn(document.createElement("textarea")))).toBe(true);
  });
});
