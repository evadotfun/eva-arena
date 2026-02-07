import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { EvaArenaUsdc as EvaArenaUsdcProgram } from "../target/types/eva_arena_usdc";
import { Keypair, Transaction, Connection } from "@solana/web3.js";
import accounts from "../accounts/accounts";
import { EvaArenaUsdcSDK } from "../sdk-usdc";
import { currentTrenchId, getEnvPubkey } from "./const";
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";

const amountToDeposit = new BN(50_000_000); // 50 USDC (6 decimals)

async function ensureUserUsdc(userKeypair: Keypair, mintAuthority: Keypair, usdcMint: anchor.web3.PublicKey) {
    const connection = new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet"));
    const userUsdcAccount = await getOrCreateAssociatedTokenAccount(
        connection,
        mintAuthority,
        usdcMint,
        userKeypair.publicKey,
        undefined,
        undefined,
        undefined,
        TOKEN_PROGRAM_ID,
        ASSOCIATED_TOKEN_PROGRAM_ID
    );

    if (process.env.MINT_TO_USERS === "1") {
        await mintTo(
            connection,
            mintAuthority,
            usdcMint,
            userUsdcAccount.address,
            mintAuthority.publicKey,
            BigInt(200_000_000),
            [],
            undefined,
            TOKEN_PROGRAM_ID
        );
    }
}

async function deposit(user: Keypair, trenchId: BN, usdcMint: anchor.web3.PublicKey) {
    const provider = new anchor.AnchorProvider(
        new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet")),
        new anchor.Wallet(user)
    );
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArenaUsdc as Program<EvaArenaUsdcProgram>;
    const sdk = new EvaArenaUsdcSDK(program, provider);

    const connection = new Connection(anchor.web3.clusterApiUrl("devnet"), "processed");
    const latestBlockhash = await connection.getLatestBlockhash();

    const dptx = await sdk.deposit(trenchId, amountToDeposit, new BN(1));
    const tx = new Transaction();
    tx.recentBlockhash = latestBlockhash.blockhash;
    tx.feePayer = user.publicKey;
    tx.add(dptx);
    tx.sign(user);

    const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 0 });
    console.log(`Deposit transaction sent: ${sig}`);
}

async function main() {
    const adminKeypair = Keypair.fromSecretKey(Uint8Array.from(accounts.Admin));
    const usdcMint = getEnvPubkey("USDC_MINT");
    const users = [accounts.User1, accounts.User2, accounts.User3];

    for (const user of users) {
        const userKeypair = Keypair.fromSecretKey(Uint8Array.from(user));
        await ensureUserUsdc(userKeypair, adminKeypair, usdcMint);
        await deposit(userKeypair, currentTrenchId, usdcMint);
    }
}

main().then(() => {
    console.log("USDC deposit done");
}).catch((error) => {
    console.error("Error depositing USDC", error);
});
