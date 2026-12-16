/** Keeps typed-in form values across a page update (claude.hot). */
type Hot = { snapshot(fn: () => unknown): void; ready?(fn: (d: unknown) => void): void; data?: unknown };
const hot = (globalThis as unknown as { claude?: { hot?: Hot } }).claude?.hot;

export const hotState: Record<string, unknown> = ((hot?.data as Record<string, unknown>) ?? {}) as Record<string, unknown>;
hot?.snapshot(() => hotState);

export function startWhenReady(start: () => void) {
  if (hot?.ready) {
    hot.ready((d) => {
      if (d && typeof d === 'object') Object.assign(hotState, d);
      start();
    });
  } else start();
}
