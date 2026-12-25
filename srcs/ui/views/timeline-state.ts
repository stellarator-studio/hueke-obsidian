// What a tab with a timeline keeps of it: its conditions, its order of dates, and how many of its
// days are drawn.

import {
  filtersFrom,
  NO_FILTERS,
  onlyConditions,
  type Condition,
  type Filters,
} from "../../ledger/filters";
import { savedCount } from "../../ledger/saved";
import type { Order, TabConditions, TabOrder } from "./context";
import type { Steps } from "./steps";

/** An order of dates held on its own, starting at `initial`; `changed` runs after each change. */
export function orderCell(initial: Order, changed?: () => void): TabOrder {
  let order = initial;
  return {
    get: () => order,
    set: (value) => {
      order = value;
      changed?.();
    },
  };
}

/** An order read back from saved state; anything else is the default. */
export function orderFrom(value: unknown, fallback: Order): Order {
  return value === "asc" || value === "desc" ? value : fallback;
}

/** What a tab with a timeline saves of it: its conditions, order of dates, and days drawn. */
export interface TimelineSaved {
  readonly filters: Filters;
  readonly order: Order;
  /** Days of the timeline drawn, kept so a redraw or a step back shows as much again. */
  readonly shown: number;
}

/**
 * The conditions, the order of dates and the days drawn of a tab's timeline. Setting other
 * conditions or another order starts the timeline again from its first step.
 */
export class TimelineState {
  #filters: Filters = NO_FILTERS;
  readonly #defaultOrder: Order;
  #shown = 0;

  readonly conditions: TabConditions;
  readonly order: TabOrder;

  constructor(offered: readonly Condition[], defaultOrder: Order = "desc") {
    this.#defaultOrder = defaultOrder;
    this.conditions = {
      offered,
      get: () => this.#filters,
      set: (filters) => {
        this.#filters = filters;
        this.#shown = 0;
      },
    };
    this.order = orderCell(defaultOrder, () => {
      this.#shown = 0;
    });
  }

  get filters(): Filters {
    return this.#filters;
  }

  /** The days to draw, and keeping how many are drawn, for `lazyDays`. */
  get lazy(): Steps {
    return {
      shown: this.#shown,
      onShown: (count) => {
        this.#shown = count;
      },
    };
  }

  /** Starts the timeline again from its first step, such as for another account. */
  restart(): void {
    this.#shown = 0;
  }

  /** Reads the saved fields back from a tab's saved state; the conditions offered only. */
  parse(s: Readonly<Record<string, unknown>>): TimelineSaved {
    return {
      filters: onlyConditions(filtersFrom(s.filters), this.conditions.offered),
      order: orderFrom(s.order, this.#defaultOrder),
      shown: savedCount(s, "shown"),
    };
  }

  save(): TimelineSaved {
    return { filters: this.#filters, order: this.order.get(), shown: this.#shown };
  }

  restore(state: TimelineSaved): void {
    this.#filters = state.filters;
    this.order.set(state.order);
    this.#shown = state.shown;
  }
}
