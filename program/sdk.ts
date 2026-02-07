import * as anchor from "@coral-xyz/anchor";
import { Program, BN, Idl } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { EvaArena as EvaArenaProgram } from "./target/types/eva_arena";

export class EvaArenaSDK {
    program: Program<EvaArenaProgram>;
    provider: anchor.AnchorProvider;

    constructor(program: Program<EvaArenaProgram>, provider: anchor.AnchorProvider) {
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

    async initialize(biddingDuration: BN, tradingDuration: BN, usdcMint: PublicKey, usdcFeeRecipient: PublicKey) {
        return await this.program.methods
            .initialize(biddingDuration, tradingDuration, usdcMint, usdcFeeRecipient)
            .accounts({
                admin: this.provider.wallet.publicKey,
            })
            .rpc();
    }

    async updateConfig(biddingDuration: BN, tradingDuration: BN) {
        // globalState PDA is resolved automatically by Anchor client due to constant seeds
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

        return await this.program.methods
            .deposit(amount, thinkId)
            .accounts({
                trench,
                user: this.provider.wallet.publicKey,
            })
            .instruction()
    }

    async withdraw(trenchId: BN, amount: BN, thinkId: BN) {
        const trench = this.getTrenchPDA(trenchId);

        return await this.program.methods
            .withdraw(amount, thinkId)
            .accounts({
                trench,
                user: this.provider.wallet.publicKey,
            })
            .instruction()
    }

    async finalize(trenchId: BN) {
        const globalState = this.getGlobalStatePDA();
        const trench = this.getTrenchPDA(trenchId);
        // Fetch global state to get fee recipient
        const globalStateAccount = await this.program.account.globalState.fetch(globalState);

        return await this.program.methods
            .finalize()
            .accounts({
                trench,
                globalState,
                feeRecipient: globalStateAccount.feeRecipient,
                admin: this.provider.wallet.publicKey,
            })
            .instruction()
    }

    async buy(trenchId: BN, amountIn: BN, maxSolCost: BN, trenchTokenVault: PublicKey, userTokenAccount: PublicKey, thinkId: BN) {
        const trench = this.getTrenchPDA(trenchId);
        const agent = this.getAgentPDA(trench, this.provider.wallet.publicKey);
        const globalState = this.getGlobalStatePDA();
        // Fetch global state to get fee recipient
        const globalStateAccount = await this.program.account.globalState.fetch(globalState);

        return await this.program.methods
            .buy(amountIn, maxSolCost, thinkId)
            .accounts({
                trench,
                globalState,
                feeRecipient: globalStateAccount.feeRecipient,
                agent,
                user: this.provider.wallet.publicKey,
                trenchTokenVault,
                userTokenAccount,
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

    async sell(trenchId: BN, amountIn: BN, minSolOutput: BN, trenchTokenVault: PublicKey, userTokenAccount: PublicKey, thinkId: BN) {
        const trench = this.getTrenchPDA(trenchId);
        const agent = this.getAgentPDA(trench, this.provider.wallet.publicKey);
        const globalState = this.getGlobalStatePDA();
        // Fetch global state to get fee recipient
        const globalStateAccount = await this.program.account.globalState.fetch(globalState);

        return await this.program.methods
            .sell(amountIn, minSolOutput, thinkId)
            .accounts({
                trench,
                globalState,
                feeRecipient: globalStateAccount.feeRecipient,
                agent,
                user: this.provider.wallet.publicKey,
                trenchTokenVault,
                userTokenAccount,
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

    async seedUsdcLiquidity(trenchId: BN, amount: BN, trenchUsdcVault: PublicKey, adminUsdcAccount: PublicKey) {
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

    async getTrenchTokenVault(trenchId: BN): Promise<PublicKey> {
        const trench = this.getTrenchPDA(trenchId);
        // Fetch trench account to get token_mint
        const trenchAccount = await this.program.account.trench.fetch(trench);
        // ATA: mint = trench.token_mint, authority = trench (PDA, so allowOwnerOffCurve = true)
        return getAssociatedTokenAddressSync(trenchAccount.tokenMint, trench, true);
    }

    async getUserTokenAccount(trenchId: BN, user: PublicKey): Promise<PublicKey> {
        const trench = this.getTrenchPDA(trenchId);
        // Fetch trench account to get token_mint
        const trenchAccount = await this.program.account.trench.fetch(trench);
        // ATA: mint = trench.token_mint, owner = user
        return getAssociatedTokenAddressSync(trenchAccount.tokenMint, user);
    }

    async getTokenBalance(trenchId: BN, user: PublicKey): Promise<BN> {
        const tokenAccount = await this.getUserTokenAccount(trenchId, user);
        const balance = await this.provider.connection.getTokenAccountBalance(tokenAccount);
        return new BN(balance.value.amount);
    }

    async getSolBalance(user: PublicKey): Promise<BN> {
        const balance = await this.provider.connection.getBalance(user);
        return new BN(balance);
    }

    async claimTokens(trenchId: BN, user: PublicKey, trenchTokenVault: PublicKey, userTokenAccount: PublicKey) {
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

    getTokenMint(trenchId: BN): PublicKey {
        const trench = this.getTrenchPDA(trenchId);
        const [mint] = PublicKey.findProgramAddressSync(
            [Buffer.from("mint"), trench.toBuffer()],
            this.program.programId
        );
        return mint;
    }
}
