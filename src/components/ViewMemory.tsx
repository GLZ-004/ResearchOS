import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

// 只在本次打开的数据库中保留浏览状态。弹窗、错误与编辑草稿仍随页面卸载。
const Memory = createContext<Map<string, unknown> | null>(null);

export function ViewMemory({ children }: { children: ReactNode }) {
  const [memory] = useState(() => new Map<string, unknown>());
  return <Memory.Provider value={memory}>{children}</Memory.Provider>;
}

export function useViewState<T>(key: string, initial: T | (() => T)) {
  const memory = useContext(Memory);
  const state = useState<T>(() => {
    if (memory?.has(key)) return memory.get(key) as T;
    return typeof initial === 'function' ? (initial as () => T)() : initial;
  });
  const [value] = state;
  useLayoutEffect(() => { memory?.set(key, value); }, [memory, key, value]);
  return state;
}

export function useScrollMemory(key: string) {
  const ref = useRef<HTMLDivElement>(null);
  const memory = useContext(Memory);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !memory) return;
    const position = memory.get(key) as [number, number] | undefined;
    el.scrollLeft = position?.[0] ?? 0;
    el.scrollTop = position?.[1] ?? 0;
    return () => { memory.set(key, [el.scrollLeft, el.scrollTop]); };
  }, [key, memory]);
  return ref;
}
