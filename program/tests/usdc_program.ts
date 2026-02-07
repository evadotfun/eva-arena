import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { EvaArenaUsdc as EvaArenaUsdcProgram } from "../target/types/eva_arena_usdc";
import { EvaArenaUsdcSDK } from "../sdk-usdc";
import { PublicKey, Keypair } from "@solana/web3.js";
import { assert } from "chai";
import {
    createMint,
    getAccount,
    getOrCreateAssociatedTokenAccount,
    mintTo,
} from "@solana/spl-token";

describe("usdc_program", () => {
    const provider = anchor.AnchorProvider.env();
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArenaUsdc as Program<EvaArenaUsdcProgram>;
    const sdk = new EvaArenaUsdcSDK(program, provider);

    const TRENCH_ID = new BN(7);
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

    it("Initialize Program + USDC Config", async () => {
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

        try {
            await sdk.initialize(new BN(100), new BN(200), usdcMint, adminUsdcAccount);
        } catch (e) {
            await sdk.updateUsdcConfig(usdcMint, adminUsdcAccount);
        }
    });

    it("Create Trench + Finalize", async () => {
        await sdk.createTrench(TRENCH_ID, INITIAL_VIRTUAL_TOKEN_RESERVES);
        const depositIx = await sdk.deposit(TRENCH_ID, new BN(1_000_000_000), new BN(1));
        await provider.sendAndConfirm(new anchor.web3.Transaction().add(depositIx));
        const finalizeIx = await sdk.finalize(TRENCH_ID);
        await provider.sendAndConfirm(new anchor.web3.Transaction().add(finalizeIx));

        const trench = await program.account.trench.fetch(sdk.getTrenchPDA(TRENCH_ID));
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

        await provider.sendAndConfirm(new anchor.web3.Transaction().add(seedIx));
    });

    it("Buy and Sell with USDC", async () => {
        const payer = (provider.wallet as any).payer;
        const userProvider = new anchor.AnchorProvider(
            provider.connection,
            new anchor.Wallet(user)
        );
        const userSdk = new EvaArenaUsdcSDK(program, userProvider);

        const tokenMint = userSdk.getTokenMint(TRENCH_ID);
        trenchTokenVault = userSdk.getTrenchTokenVault(TRENCH_ID);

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

        await userProvider.sendAndConfirm(new anchor.web3.Transaction().add(buyIx), [user]);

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

        await userProvider.sendAndConfirm(new anchor.web3.Transaction().add(sellIx), [user]);

        const userTokenAfterSell = await getAccount(
            provider.connection,
            userTokenAccount
        );
        assert.equal(userTokenAfterSell.amount, BigInt(0));
    });
});
