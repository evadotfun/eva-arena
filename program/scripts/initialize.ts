import { EvaArenaSDK } from "../sdk";
import { Program, BN } from "@coral-xyz/anchor";
import { EvaArena as EvaArenaProgram } from "../target/types/eva_arena";
import * as anchor from "@coral-xyz/anchor";
import accounts from "../accounts/accounts";
import { Keypair, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";

async function main() {
    const admin = accounts.Admin;
    const adminKeypair = Keypair.fromSecretKey(Uint8Array.from(admin));

    const provider = new anchor.AnchorProvider(new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet")), new anchor.Wallet(adminKeypair));
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArena as Program<EvaArenaProgram>;
    const sdk = new EvaArenaSDK(program, provider);

    await sdk.initialize(new BN(150), new BN(1350), PublicKey.default, PublicKey.default);
}

async function getGlobalState() {
    const admin = accounts.Admin;
    const adminKeypair = Keypair.fromSecretKey(Uint8Array.from(admin));
    console.log('admin private key:', bs58.encode(adminKeypair.secretKey));

    const provider = new anchor.AnchorProvider(new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet")), new anchor.Wallet(adminKeypair));
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArena as Program<EvaArenaProgram>;
    const sdk = new EvaArenaSDK(program, provider);

    const globalAccount = sdk.getGlobalStatePDA();
    console.log('Global state PDA:', globalAccount.toBase58());

    return await sdk.program.account.globalState.fetch(sdk.getGlobalStatePDA());
}

async function main2() {
    const globalState = await getGlobalState();
    console.log(globalState);
    console.log('totalTrenches: ', globalState.totalTrenches.toNumber());
    console.log('biddingDuration: ', globalState.biddingDuration.toNumber());
    console.log('tradingDuration: ', globalState.tradingDuration.toNumber());
}

async function getTrenchInfo() {
    const admin = accounts.Admin;
    const adminKeypair = Keypair.fromSecretKey(Uint8Array.from(admin));
    console.log('admin private key:', bs58.encode(adminKeypair.secretKey));

    const provider = new anchor.AnchorProvider(new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet")), new anchor.Wallet(adminKeypair));
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArena as Program<EvaArenaProgram>;
    const sdk = new EvaArenaSDK(program, provider);

    const result = await sdk.program.account.trench.fetch(new PublicKey("6DeTqJFVV5nA83dJ1CaxskAZWsxCSfC6F7uFCEH7rCr8"));
    console.log(result);
    console.log('prizePoolReserves:', result.prizePoolReserves.toNumber());
}

main().then(() => {
    console.log("Program initialized");
}).catch((error) => {
    console.error("Error initializing program", error);
});