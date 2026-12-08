"use client";

import { useSyncExternalStore } from "react";
import { getWallet } from "./api";

const WALLET_CHANGE_EVENT = "agentproof:wallet-change";

function subscribeWallet(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(WALLET_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(WALLET_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function getWalletSnapshot(): string | null {
  return getWallet();
}

function getServerWalletSnapshot(): null {
  return null;
}

declare global {
  interface Window {
    ethereum?: unknown;
  }
}

function subscribeInjectedWallet(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("ethereum#initialized", onChange);
  window.addEventListener("load", onChange);
  return () => {
    window.removeEventListener("ethereum#initialized", onChange);
    window.removeEventListener("load", onChange);
  };
}

function getInjectedWalletSnapshot(): boolean {
  return typeof window !== "undefined" && Boolean(window.ethereum);
}

function getServerInjectedWalletSnapshot(): boolean {
  return false;
}

/** Wallet address with a consistent server/hydration snapshot. */
export function useConnectedWallet(): string | null {
  return useSyncExternalStore(
    subscribeWallet,
    getWalletSnapshot,
    getServerWalletSnapshot,
  );
}

/** Detects injected wallets without causing a hydration mismatch. */
export function useInjectedWalletAvailable(): boolean {
  return useSyncExternalStore(
    subscribeInjectedWallet,
    getInjectedWalletSnapshot,
    getServerInjectedWalletSnapshot,
  );
}
