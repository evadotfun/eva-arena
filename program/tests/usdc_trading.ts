import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { EvaArena as EvaArenaProgram } from "../target/types/eva_arena";
import { EvaArenaSDK } from "../sdk";
import { PublicKey, Keypair } from "@solana/web3.js";
import { assert } from "chai";
import {
    createMint,
    getAccount,
    getOrCreateAssociatedTokenAccount,
    mintTo,
} from "@solana/spl-token";

describe("usdc_trading", () => {
    const provider = anchor.AnchorProvider.env();
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArena as Program<EvaArenaProgram>;
    const sdk = new EvaArenaSDK(program, provider);

    const TRENCH_ID = new BN(3);
    const INITIAL_VIRTUAL_TOKEN_RESERVES = new BN(1_000_000_000_000);

    let user: Keypair;
    let usdcMint: PublicKey;
    let adminUsdcAccount: PublicKey;
    let userUsdcAccount: PublicKey;
    let trenchUsdcVault: PublicKey;
    let trenchTokenVault: PublicKey;
    let userTokenAccount: PublicKey;

    before(async () => {
        user = Keypair.generate();
        await provider.connection.requestAirdrop(user.publicKey, 10 * anchor.web3.LAMPORTS_PER_SOL);
        await new Promise((resolve) => setTimeout(resolve, 1000));
    });

    it("Initialize Program", async () => {
        try {
            await sdk.initialize(new BN(100), new BN(200), PublicKey.default, PublicKey.default);
        } catch (e) {
            // Ignore if already initialized
        }
    });

    it("Setup USDC Config", async () => {
        const payer = (provider.wallet as any).payer;
        usdcMint = await createMint(
            provider.connection,
            payer,
            provider.wallet.publicKey,
            null,
            6
        );

        const adminUsdc = await getOrCreateAssociatedTokenAccount(
            provider.connection,
            payer,
            usdcMint,
            provider.wallet.publicKey
        );
        adminUsdcAccount = adminUsdc.address;

        await mintTo(
            provider.connection,
            payer,
            usdcMint,
            adminUsdcAccount,
            provider.wallet.publicKey,
            BigInt(1_000_000_000)
        );

        await sdk.updateUsdcConfig(usdcMint, adminUsdcAccount);
    });

    it("Create Trench and Finalize", async () => {
        await sdk.createTrench(TRENCH_ID, INITIAL_VIRTUAL_TOKEN_RESERVES);
        await sdk.deposit(TRENCH_ID, new BN(1_000_000_000), new BN(1));
        await sdk.finalize(TRENCH_ID);

        const trench = await program.account.trench.fetch(
            sdk.getTrenchPDA(TRENCH_ID)
        );
        assert.deepEqual(trench.status, { trading: {} });
    });

    it("Seed USDC Liquidity", async () => {
        const payer = (provider.wallet as any).payer;
        const trenchPDA = sdk.getTrenchPDA(TRENCH_ID);

        const trenchUsdc = await getOrCreateAssociatedTokenAccount(
            provider.connection,
            payer,
            usdcMint,
            trenchPDA,
            true
        );
        trenchUsdcVault = trenchUsdc.address;

        const seedIx = await sdk.seedUsdcLiquidity(
            TRENCH_ID,
            new BN(500_000_000),
            trenchUsdcVault,
            adminUsdcAccount
        );

        const tx = new anchor.web3.Transaction().add(seedIx);
        await provider.sendAndConfirm(tx);
    });

    it("Buy and Sell with USDC", async () => {
        const payer = (provider.wallet as any).payer;
        const userProvider = new anchor.AnchorProvider(
            provider.connection,
            new anchor.Wallet(user)
        );
        const userSdk = new EvaArenaSDK(program, userProvider);

        const tokenMint = userSdk.getTokenMint(TRENCH_ID);
        trenchTokenVault = await userSdk.getTrenchTokenVault(TRENCH_ID);

        const userToken = await getOrCreateAssociatedTokenAccount(
            provider.connection,
            payer,
            tokenMint,
            user.publicKey
        );
        userTokenAccount = userToken.address;

        const userUsdc = await getOrCreateAssociatedTokenAccount(
            provider.connection,
            payer,
            usdcMint,
            user.publicKey
        );
        userUsdcAccount = userUsdc.address;

        await mintTo(
            provider.connection,
            payer,
            usdcMint,
            userUsdcAccount,
            provider.wallet.publicKey,
            BigInt(200_000_000)
        );

        const buyIx = await userSdk.buyUsdc(
            TRENCH_ID,
            new BN(50_000_000),
            new BN(150_000_000),
            trenchTokenVault,
            userTokenAccount,
            trenchUsdcVault,
            userUsdcAccount,
            new BN(1)
        );

        const buyTx = new anchor.web3.Transaction().add(buyIx);
        await provider.sendAndConfirm(buyTx, [user]);

        const userTokenAfterBuy = await getAccount(
            provider.connection,
            userTokenAccount
        );
        assert.ok(userTokenAfterBuy.amount > BigInt(0));

        const sellIx = await userSdk.sellUsdc(
            TRENCH_ID,
            new BN(userTokenAfterBuy.amount.toString()),
            new BN(0),
            trenchTokenVault,
            userTokenAccount,
            trenchUsdcVault,
            userUsdcAccount,
            new BN(1)
        );

        const sellTx = new anchor.web3.Transaction().add(sellIx);
        await provider.sendAndConfirm(sellTx, [user]);

        const userTokenAfterSell = await getAccount(
            provider.connection,
            userTokenAccount
        );
        assert.equal(userTokenAfterSell.amount, BigInt(0));
    });
});
