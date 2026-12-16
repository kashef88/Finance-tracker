/** Pins "today" for date-dependent money logic, without faking timers or promises. */
export function setToday(isoLocal: string) {
  jest.useFakeTimers({
    now: new Date(isoLocal),
    doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'],
  });
}

export function restoreClock() {
  jest.useRealTimers();
}
