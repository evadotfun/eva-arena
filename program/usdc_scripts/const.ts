import { BN } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";

export const currentTrenchId = new BN(2001);

export function getEnvPubkey(name: string): PublicKey {
    const value = process.env[name];
    if (!value) {
        throw new Error(`Missing ${name}. Example: ${name}=<pubkey>`);
    }
    return new PublicKey(value);
}
