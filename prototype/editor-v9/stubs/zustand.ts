// A tiny stand-in for zustand's `create` (no React): getState / setState / subscribe.
type Api<T> = { getState: () => T; setState: (p: Partial<T> | ((s: T) => Partial<T>)) => void; subscribe: (f: (s: T, p: T) => void) => () => void };
function make<T>(init: (set: Api<T>['setState'], get: () => T, api: Api<T>) => T) {
  let s: T;
  const ls = new Set<(s: T, p: T) => void>();
  const api: Api<T> = {
    getState: () => s,
    setState: (p) => { const prev = s; s = { ...s, ...(typeof p === 'function' ? (p as any)(s) : p) }; ls.forEach((f) => f(s, prev)); },
    subscribe: (f) => (ls.add(f), () => ls.delete(f)),
  };
  s = init(api.setState, api.getState, api);
  const hook: any = (sel?: (s: T) => unknown) => (sel ? sel(s) : s);
  return Object.assign(hook, api);
}
export function create<T>(init?: any): any {
  return init ? make<T>(init) : (i: any) => make<T>(i);
}
