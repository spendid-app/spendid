/** Calls a function with arguments its signature rejects, to exercise its validation against untyped callers. */
export function callUnchecked(target: (...args: never[]) => unknown, ...args: readonly unknown[]): unknown {
  return Reflect.apply(target, undefined, args);
}
