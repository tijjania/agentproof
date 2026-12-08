// Wallet connection: MetaMask / injected window.ethereum via ethers v6,
// with a "Demo wallet" fallback that generates a local ephemeral wallet.
// The demo wallet's private key lives only in memory for this session —
// it is never sent anywhere and never stored server-side. Never ask the
// user for a seed phrase.

import { BrowserProvider, HDNodeWallet, Wallet, ethers } from "ethers";
import { api, getWallet, setToken, setWallet } from "./api";

declare global {
  interface Window {
    ethereum?: unknown;
  }
}

export interface ConnectedWallet {
  address: string;
  demo: boolean;
}

/** In-memory demo wallet (ephemeral, session-only). */
let demoWallet: HDNodeWallet | null = null;

export function hasInjectedWallet(): boolean {
  return typeof window !== "undefined" && !!window.ethereum;
}

async function authenticate(address: string, sign: (msg: string) => Promise<string>): Promise<ConnectedWallet> {
  const { message } = await api.nonce(address);
  const signature = await sign(message);
  const { access_token } = await api.verify(address, message, signature);
  setToken(access_token);
  setWallet(address);
  return { address, demo: false };
}

/** Sign an approval message with the exact wallet authenticated in AgentProof. */
export async function signWalletMessage(
  message: string,
): Promise<{ address: string; signature: string }> {
  const expectedAddress = getWallet();
  if (!expectedAddress) {
    throw new Error("Connect an owner wallet before voting.");
  }

  // A demo wallet can sign only while its ephemeral private key remains in memory.
  if (demoWallet) {
    const demoAddress = await demoWallet.getAddress();
    if (demoAddress.toLowerCase() === expectedAddress.toLowerCase()) {
      return { address: demoAddress, signature: await demoWallet.signMessage(message) };
    }
  }

  if (!hasInjectedWallet()) {
    throw new Error("The connected demo wallet cannot sign after its session key is lost. Reconnect an owner wallet to vote.");
  }

  const provider = new BrowserProvider(window.ethereum as never);
  const signer = await provider.getSigner();
  const address = await signer.getAddress();
  if (address.toLowerCase() !== expectedAddress.toLowerCase()) {
    throw new Error("The selected wallet does not match your authenticated AgentProof wallet. Disconnect, select the owner account, and reconnect.");
  }

  return { address, signature: await signer.signMessage(message) };
}

export async function connectInjectedWallet(): Promise<ConnectedWallet> {
  if (!window.ethereum) throw new Error("No injected wallet found. Install MetaMask or use the Demo wallet.");
  const provider = new BrowserProvider(window.ethereum as never);
  const signer = await provider.getSigner();
  const address = await signer.getAddress();
  return authenticate(address, (msg) => signer.signMessage(msg));
}

export async function connectDemoWallet(): Promise<ConnectedWallet> {
  if (!demoWallet) demoWallet = Wallet.createRandom();
  const address = await demoWallet.getAddress();
  try {
    const result = await authenticate(address, (msg) => demoWallet!.signMessage(msg));
    return { ...result, demo: true };
  } catch {
    // Backend offline: demo mode without a JWT. Wallet still shown as connected.
    setWallet(address);
    return { address, demo: true };
  }
}

export function disconnectWallet() {
  setToken(null);
  setWallet(null);
  demoWallet = null;
}

export function formatEtherAddress(a: string): string {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

export { ethers };
