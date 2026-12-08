// useMounted uses React's external-store hydration contract.
// The server snapshot is false; the browser snapshot is true. React switches
// after hydration without a synchronous setState call inside an effect.
"use client";
import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
const getSnapshot = () => true;
const getServerSnapshot = () => false;

export function useMounted(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
