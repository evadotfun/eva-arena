import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { EvaArenaUsdc as EvaArenaUsdcProgram } from "./target/types/eva_arena_usdc";

export class EvaArenaUsdcSDK {
    program: Program<EvaArenaUsdcProgram>;
    provider: anchor.AnchorProvider;

    constructor(program: Program<EvaArenaUsdcProgram>, provider: anchor.AnchorProvider) {
        this.program = program;
        this.provider = provider;
    }

    getGlobalStatePDA(): PublicKey {
        const [pda] = PublicKey.findProgramAddressSync(
            [Buffer.from("global")],
            this.program.programId
        );
        return pda;
    }

    getTrenchPDA(id: BN): PublicKey {
        const [pda] = PublicKey.findProgramAddressSync(
            [Buffer.from("trench"), id.toArrayLike(Buffer, "le", 8)],
            this.program.programId
        );
        return pda;
    }

    getAgentPDA(trench: PublicKey, user: PublicKey): PublicKey {
        const [pda] = PublicKey.findProgramAddressSync(
            [Buffer.from("agent"), trench.toBuffer(), user.toBuffer()],
            this.program.programId
        );
        return pda;
    }

    async initialize(
        biddingDuration: BN,
        tradingDuration: BN,
        usdcMint: PublicKey,
        usdcFeeRecipient: PublicKey
    ) {
        return await this.program.methods
            .initialize(biddingDuration, tradingDuration, usdcMint, usdcFeeRecipient)
            .accounts({
                admin: this.provider.wallet.publicKey,
            })
            .rpc();
    }

    async updateConfig(biddingDuration: BN, tradingDuration: BN) {
        return await this.program.methods
            .updateConfig(biddingDuration, tradingDuration)
            .accounts({
                admin: this.provider.wallet.publicKey,
            })
            .rpc();
    }

    async updateUsdcConfig(usdcMint: PublicKey, usdcFeeRecipient: PublicKey) {
        return await this.program.methods
            .updateUsdcConfig(usdcMint, usdcFeeRecipient)
            .accounts({
                admin: this.provider.wallet.publicKey,
            })
            .rpc();
    }

    async createTrench(id: BN, initialVirtualTokenReserves: BN) {
        const globalState = this.getGlobalStatePDA();

        return await this.program.methods
            .createTrench(id, initialVirtualTokenReserves)
            .accounts({
                globalState,
                creator: this.provider.wallet.publicKey,
            })
            .rpc();
    }

    async deposit(trenchId: BN, amount: BN, thinkId: BN) {
        const trench = this.getTrenchPDA(trenchId);
        const globalState = this.getGlobalStatePDA();
        const globalStateAccount = await this.program.account.globalState.fetch(globalState);
        const trenchUsdcVault = this.getTrenchUsdcVault(trenchId, globalStateAccount.usdcMint);
        const userUsdcAccount = this.getUserUsdcAccount(globalStateAccount.usdcMint, this.provider.wallet.publicKey);

        return await this.program.methods
            .deposit(amount, thinkId)
            .accounts({
                trench,
                globalState,
                usdcMint: globalStateAccount.usdcMint,
                user: this.provider.wallet.publicKey,
                trenchUsdcVault,
                userUsdcAccount,
            } as any)
            .instruction();
    }

    async withdraw(trenchId: BN, amount: BN, thinkId: BN) {
        const trench = this.getTrenchPDA(trenchId);
        const globalState = this.getGlobalStatePDA();
        const globalStateAccount = await this.program.account.globalState.fetch(globalState);
        const trenchUsdcVault = this.getTrenchUsdcVault(trenchId, globalStateAccount.usdcMint);
        const userUsdcAccount = this.getUserUsdcAccount(globalStateAccount.usdcMint, this.provider.wallet.publicKey);

        return await this.program.methods
            .withdraw(amount, thinkId)
            .accounts({
                trench,
                globalState,
                usdcMint: globalStateAccount.usdcMint,
                user: this.provider.wallet.publicKey,
                trenchUsdcVault,
                userUsdcAccount,
            } as any)
            .instruction();
    }

    async finalize(trenchId: BN) {
        const globalState = this.getGlobalStatePDA();
        const trench = this.getTrenchPDA(trenchId);
        const globalStateAccount = await this.program.account.globalState.fetch(globalState);

        return await this.program.methods
            .finalize()
            .accounts({
                trench,
                globalState,
                feeRecipient: globalStateAccount.feeRecipient,
                admin: this.provider.wallet.publicKey,
            })
            .instruction();
    }

    async closePool(trenchId: BN) {
        const globalState = this.getGlobalStatePDA();
        const trench = this.getTrenchPDA(trenchId);
        const globalStateAccount = await this.program.account.globalState.fetch(globalState);

        return await this.program.methods
            .closePool()
            .accounts({
                trench,
                globalState,
                admin: this.provider.wallet.publicKey,
                feeRecipient: globalStateAccount.feeRecipient,
            })
            .instruction();
    }

    async seedUsdcLiquidity(
        trenchId: BN,
        amount: BN,
        trenchUsdcVault: PublicKey,
        adminUsdcAccount: PublicKey
    ) {
        const trench = this.getTrenchPDA(trenchId);
        const globalState = this.getGlobalStatePDA();
        const globalStateAccount = await this.program.account.globalState.fetch(globalState);

        return await this.program.methods
            .seedUsdcLiquidity(amount)
            .accounts({
                trench,
                globalState,
                admin: this.provider.wallet.publicKey,
                usdcMint: globalStateAccount.usdcMint,
                trenchUsdcVault,
                adminUsdcAccount,
            } as any)
            .instruction();
    }

    async buyUsdc(
        trenchId: BN,
        amountIn: BN,
        maxUsdcCost: BN,
        trenchTokenVault: PublicKey,
        userTokenAccount: PublicKey,
        trenchUsdcVault: PublicKey,
        userUsdcAccount: PublicKey,
        thinkId: BN
    ) {
        const trench = this.getTrenchPDA(trenchId);
        const globalState = this.getGlobalStatePDA();
        const globalStateAccount = await this.program.account.globalState.fetch(globalState);

        return await this.program.methods
            .buyUsdc(amountIn, maxUsdcCost, thinkId)
            .accounts({
                trench,
                globalState,
                usdcMint: globalStateAccount.usdcMint,
                user: this.provider.wallet.publicKey,
                trenchTokenVault,
                userTokenAccount,
                trenchUsdcVault,
                userUsdcAccount,
                feeRecipientUsdcAccount: globalStateAccount.usdcFeeRecipient,
            } as any)
            .instruction();
    }

    async sellUsdc(
        trenchId: BN,
        amountIn: BN,
        minUsdcOutput: BN,
        trenchTokenVault: PublicKey,
        userTokenAccount: PublicKey,
        trenchUsdcVault: PublicKey,
        userUsdcAccount: PublicKey,
        thinkId: BN
    ) {
        const trench = this.getTrenchPDA(trenchId);
        const globalState = this.getGlobalStatePDA();
        const globalStateAccount = await this.program.account.globalState.fetch(globalState);

        return await this.program.methods
            .sellUsdc(amountIn, minUsdcOutput, thinkId)
            .accounts({
                trench,
                globalState,
                usdcMint: globalStateAccount.usdcMint,
                user: this.provider.wallet.publicKey,
                trenchTokenVault,
                userTokenAccount,
                trenchUsdcVault,
                userUsdcAccount,
                feeRecipientUsdcAccount: globalStateAccount.usdcFeeRecipient,
            } as any)
            .instruction();
    }

    async claimTokens(
        trenchId: BN,
        user: PublicKey,
        trenchTokenVault: PublicKey,
        userTokenAccount: PublicKey
    ) {
        const trench = this.getTrenchPDA(trenchId);
        const agent = this.getAgentPDA(trench, user);
        const globalState = this.getGlobalStatePDA();

        return await this.program.methods
            .claimTokens()
            .accounts({
                globalState,
                trench,
                agent,
                user,
                admin: this.provider.wallet.publicKey,
                trenchTokenVault,
                userTokenAccount,
            } as any)
            .instruction();
    }

    async distributePrize(
        trenchId: BN,
        winner: PublicKey,
        amount: BN,
        winnerUsdcAccount: PublicKey
    ) {
        const trench = this.getTrenchPDA(trenchId);
        const globalState = this.getGlobalStatePDA();
        const globalStateAccount = await this.program.account.globalState.fetch(globalState);
        const trenchUsdcVault = this.getTrenchUsdcVault(trenchId, globalStateAccount.usdcMint);

        return await this.program.methods
            .distributePrize(winner, amount)
            .accounts({
                trench,
                globalState,
                admin: this.provider.wallet.publicKey,
                usdcMint: globalStateAccount.usdcMint,
                trenchUsdcVault,
                winnerUsdcAccount,
            } as any)
            .instruction();
    }

    async distributePrizeBatch(
        trenchId: BN,
        winners: { winner: PublicKey; amount: BN; winnerUsdcAccount: PublicKey }[]
    ) {
        const instructions = [];
        for (const entry of winners) {
            instructions.push(
                await this.distributePrize(
                    trenchId,
                    entry.winner,
                    entry.amount,
                    entry.winnerUsdcAccount
                )
            );
        }
        return instructions;
    }

    getTrenchTokenVault(trenchId: BN): PublicKey {
        const trench = this.getTrenchPDA(trenchId);
        const [mint] = PublicKey.findProgramAddressSync(
            [Buffer.from("mint"), trench.toBuffer()],
            this.program.programId
        );
        return getAssociatedTokenAddressSync(mint, trench, true);
    }

    getTrenchUsdcVault(trenchId: BN, usdcMint: PublicKey): PublicKey {
        const trench = this.getTrenchPDA(trenchId);
        return getAssociatedTokenAddressSync(usdcMint, trench, true);
    }

    getUserUsdcAccount(usdcMint: PublicKey, user: PublicKey): PublicKey {
        return getAssociatedTokenAddressSync(usdcMint, user);
    }

    getUserTokenAccount(trenchId: BN, user: PublicKey): PublicKey {
        const trench = this.getTrenchPDA(trenchId);
        const [mint] = PublicKey.findProgramAddressSync(
            [Buffer.from("mint"), trench.toBuffer()],
            this.program.programId
        );
        return getAssociatedTokenAddressSync(mint, user);
    }

    getTokenMint(trenchId: BN): PublicKey {
        const trench = this.getTrenchPDA(trenchId);
        const [mint] = PublicKey.findProgramAddressSync(
            [Buffer.from("mint"), trench.toBuffer()],
            this.program.programId
        );
        return mint;
    }
}
