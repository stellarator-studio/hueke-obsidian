// The window the tests run in: Node's own globals, which have the timers the code asks of one.

Object.assign(globalThis, { window: globalThis });
