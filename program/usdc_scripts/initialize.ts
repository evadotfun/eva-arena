import { EvaArenaUsdcSDK } from "../sdk-usdc";
import { Program, BN } from "@coral-xyz/anchor";
import { EvaArenaUsdc as EvaArenaUsdcProgram } from "../target/types/eva_arena_usdc";
import * as anchor from "@coral-xyz/anchor";
import accounts from "../accounts/accounts";
import { Keypair, PublicKey } from "@solana/web3.js";

async function main() {
    const adminKeypair = Keypair.fromSecretKey(Uint8Array.from(accounts.Admin));

    const provider = new anchor.AnchorProvider(
        new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet")),
        new anchor.Wallet(adminKeypair)
    );
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArenaUsdc as Program<EvaArenaUsdcProgram>;
    const sdk = new EvaArenaUsdcSDK(program, provider);

    const usdcMint = new PublicKey("CXnvcQFS7t9XBc4nZ8c5MifNKapW8qRz7HYS9xN6knJG");
    const usdcFeeRecipient = new PublicKey("BogCi83ZCZCqKrniLR5kZHq1PwQBtzA8U8W9jLFhWbpU");

    await sdk.initialize(new BN(150), new BN(1350), usdcMint, usdcFeeRecipient);
    console.log("USDC program initialized");
}

async function getGlobalState() {
    const adminKeypair = Keypair.fromSecretKey(Uint8Array.from(accounts.Admin));

    const provider = new anchor.AnchorProvider(
        new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet")),
        new anchor.Wallet(adminKeypair)
    );
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArenaUsdc as Program<EvaArenaUsdcProgram>;
    const sdk = new EvaArenaUsdcSDK(program, provider);

    const globalStatePDA = sdk.getGlobalStatePDA();
    const globalState = await sdk.program.account.globalState.fetch(globalStatePDA);
    console.log("Global state PDA:", globalStatePDA.toBase58());
    console.log("Global state admin:", globalState.admin.toBase58());
    console.log("Global state feeRecipient:", globalState.feeRecipient.toBase58());
    console.log("Global state usdcMint:", globalState.usdcMint.toBase58());
    console.log("Global state usdcFeeRecipient:", globalState.usdcFeeRecipient.toBase58());
    console.log("Global state totalTrenches:", globalState.totalTrenches.toString());
    console.log("Global state biddingDuration:", globalState.biddingDuration.toString());
    console.log("Global state tradingDuration:", globalState.tradingDuration.toString());
}

getGlobalState().catch((error) => {
    console.error("Error initializing USDC program", error);
    process.exit(1);
});
