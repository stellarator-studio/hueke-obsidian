// The state of a transaction or posting as an icon: cleared, not yet cleared, planned, cancelled.

import { t } from "../../i18n";
import type { StatusKind } from "../../ledger/status";
import { createSpan } from "../dom";
import { icon } from "../icons";

const ICONS: Readonly<Record<StatusKind, string>> = {
  cleared: "check",
  pending: "circle",
  planned: "clock",
  cancelled: "x",
};

export function statusIcon(el: HTMLElement, kind: StatusKind): HTMLElement {
  const s = createSpan(el, { cls: `hueke-status-icon hueke-status-${kind}` });
  icon(s, ICONS[kind]);
  s.setAttribute("aria-label", t(`status.${kind}`));
  s.setAttribute("title", t(`status.${kind}`));
  return s;
}
