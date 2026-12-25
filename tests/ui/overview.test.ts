import { describe, expect, it } from "vitest";
import { OverviewTab } from "../../srcs/ui/views/overview/tab";
import { hostOf } from "../helpers";

/** The view a state saved before opens on, as it is saved again. */
const reopened = (state: unknown): unknown => {
  const tab = new OverviewTab(hostOf());
  tab.restore(tab.parse(state));
  return tab.save();
};

describe("OverviewTab", () => {
  it("opens the cash flow among the account changes for a state saved when it was a view", () => {
    expect(reopened({ view: "cashFlow" })).toMatchObject({ view: "changes", cash: true });
  });

  it("keeps which account changes are shown", () => {
    expect(reopened({ view: "changes" })).toMatchObject({ view: "changes", cash: false });
    expect(reopened({ view: "chart", cash: true })).toMatchObject({ view: "chart", cash: true });
  });
});
