/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/eva_arena.json`.
 */
export type EvaArena = {
  address: '11111111111111111111111111111111';
  metadata: {
    name: 'evaArenaUsdc';
    version: '0.1.0';
    spec: '0.1.0';
    description: 'Eva Arena USDC Program';
  };
  instructions: [
    {
      name: 'buyUsdc';
      discriminator: [255, 72, 220, 134, 213, 71, 195, 32];
      accounts: [
        {
          name: 'trench';
          writable: true;
        },
        {
          name: 'globalState';
          writable: true;
        },
        {
          name: 'usdcMint';
        },
        {
          name: 'user';
          writable: true;
          signer: true;
        },
        {
          name: 'trenchTokenVault';
          docs: ["Vault holding trench's tokens (ATA owned by trench)"];
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'account';
                path: 'trench';
              },
              {
                kind: 'const';
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: 'account';
                path: 'trench.token_mint';
                account: 'trench';
              },
            ];
            program: {
              kind: 'const';
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: 'userTokenAccount';
          docs: ["User's token account (must match trench's token mint)"];
          writable: true;
        },
        {
          name: 'trenchUsdcVault';
          docs: ['USDC vault for trench (ATA owned by trench)'];
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'account';
                path: 'trench';
              },
              {
                kind: 'const';
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: 'account';
                path: 'usdcMint';
              },
            ];
            program: {
              kind: 'const';
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: 'userUsdcAccount';
          docs: ["User's USDC account"];
          writable: true;
        },
        {
          name: 'feeRecipientUsdcAccount';
          docs: ['Fee recipient USDC account'];
          writable: true;
        },
        {
          name: 'tokenProgram';
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
        },
      ];
      args: [
        {
          name: 'amountIn';
          type: 'u64';
        },
        {
          name: 'maxUsdcCost';
          type: 'u64';
        },
        {
          name: 'thinkId';
          type: 'u64';
        },
      ];
    },
    {
      name: 'claimTokens';
      discriminator: [108, 216, 210, 231, 0, 212, 42, 64];
      accounts: [
        {
          name: 'globalState';
          pda: {
            seeds: [
              {
                kind: 'const';
                value: [103, 108, 111, 98, 97, 108];
              },
            ];
          };
        },
        {
          name: 'trench';
          writable: true;
        },
        {
          name: 'agent';
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'const';
                value: [97, 103, 101, 110, 116];
              },
              {
                kind: 'account';
                path: 'trench';
              },
              {
                kind: 'account';
                path: 'user';
              },
            ];
          };
        },
        {
          name: 'user';
        },
        {
          name: 'admin';
          docs: ['Admin who can claim tokens for user'];
          writable: true;
          signer: true;
        },
        {
          name: 'trenchTokenVault';
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'account';
                path: 'trench';
              },
              {
                kind: 'const';
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: 'account';
                path: 'trench.token_mint';
                account: 'trench';
              },
            ];
            program: {
              kind: 'const';
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: 'userTokenAccount';
          writable: true;
        },
        {
          name: 'tokenProgram';
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
        },
      ];
      args: [];
    },
    {
      name: 'closePool';
      discriminator: [140, 189, 209, 23, 239, 62, 239, 11];
      accounts: [
        {
          name: 'trench';
          writable: true;
        },
        {
          name: 'globalState';
          writable: true;
        },
        {
          name: 'feeRecipient';
          writable: true;
        },
        {
          name: 'admin';
          writable: true;
          signer: true;
        },
        {
          name: 'systemProgram';
          address: '11111111111111111111111111111111';
        },
      ];
      args: [];
    },
    {
      name: 'createTrench';
      discriminator: [66, 74, 73, 171, 206, 39, 116, 230];
      accounts: [
        {
          name: 'globalState';
          writable: true;
        },
        {
          name: 'trench';
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'const';
                value: [116, 114, 101, 110, 99, 104];
              },
              {
                kind: 'arg';
                path: 'id';
              },
            ];
          };
        },
        {
          name: 'tokenMint';
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'const';
                value: [109, 105, 110, 116];
              },
              {
                kind: 'account';
                path: 'trench';
              },
            ];
          };
        },
        {
          name: 'tokenVault';
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'account';
                path: 'trench';
              },
              {
                kind: 'const';
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: 'account';
                path: 'tokenMint';
              },
            ];
            program: {
              kind: 'const';
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: 'creator';
          writable: true;
          signer: true;
        },
        {
          name: 'systemProgram';
          address: '11111111111111111111111111111111';
        },
        {
          name: 'tokenProgram';
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
        },
        {
          name: 'associatedTokenProgram';
          address: 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
        },
        {
          name: 'rent';
          address: 'SysvarRent111111111111111111111111111111111';
        },
      ];
      args: [
        {
          name: 'id';
          type: 'u64';
        },
        {
          name: 'initialVirtualTokenReserves';
          type: 'u64';
        },
      ];
    },
    {
      name: 'deposit';
      discriminator: [242, 35, 198, 137, 82, 225, 242, 182];
      accounts: [
        {
          name: 'trench';
          writable: true;
        },
        {
          name: 'globalState';
          writable: true;
        },
        {
          name: 'usdcMint';
        },
        {
          name: 'agent';
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'const';
                value: [97, 103, 101, 110, 116];
              },
              {
                kind: 'account';
                path: 'trench';
              },
              {
                kind: 'account';
                path: 'user';
              },
            ];
          };
        },
        {
          name: 'user';
          writable: true;
          signer: true;
        },
        {
          name: 'trenchUsdcVault';
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'account';
                path: 'trench';
              },
              {
                kind: 'const';
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: 'account';
                path: 'usdcMint';
              },
            ];
            program: {
              kind: 'const';
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: 'userUsdcAccount';
          writable: true;
        },
        {
          name: 'systemProgram';
          address: '11111111111111111111111111111111';
        },
        {
          name: 'tokenProgram';
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
        },
        {
          name: 'associatedTokenProgram';
          address: 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
        },
        {
          name: 'rent';
          address: 'SysvarRent111111111111111111111111111111111';
        },
      ];
      args: [
        {
          name: 'amount';
          type: 'u64';
        },
        {
          name: 'thinkId';
          type: 'u64';
        },
      ];
    },
    {
      name: 'distributePrize';
      discriminator: [153, 175, 67, 111, 205, 207, 106, 15];
      accounts: [
        {
          name: 'trench';
          writable: true;
        },
        {
          name: 'globalState';
          writable: true;
        },
        {
          name: 'admin';
          writable: true;
          signer: true;
        },
        {
          name: 'usdcMint';
        },
        {
          name: 'trenchUsdcVault';
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'account';
                path: 'trench';
              },
              {
                kind: 'const';
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: 'account';
                path: 'usdcMint';
              },
            ];
            program: {
              kind: 'const';
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: 'winnerUsdcAccount';
          writable: true;
        },
        {
          name: 'tokenProgram';
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
        },
      ];
      args: [
        {
          name: 'winner';
          type: 'pubkey';
        },
        {
          name: 'amount';
          type: 'u64';
        },
      ];
    },
    {
      name: 'finalize';
      discriminator: [171, 61, 218, 56, 127, 115, 12, 217];
      accounts: [
        {
          name: 'trench';
          writable: true;
        },
        {
          name: 'globalState';
          writable: true;
        },
        {
          name: 'feeRecipient';
          writable: true;
        },
        {
          name: 'admin';
          writable: true;
          signer: true;
        },
        {
          name: 'systemProgram';
          address: '11111111111111111111111111111111';
        },
        {
          name: 'tokenProgram';
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
        },
        {
          name: 'rent';
          address: 'SysvarRent111111111111111111111111111111111';
        },
      ];
      args: [];
    },
    {
      name: 'initialize';
      discriminator: [175, 175, 109, 31, 13, 152, 155, 237];
      accounts: [
        {
          name: 'globalState';
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'const';
                value: [103, 108, 111, 98, 97, 108];
              },
            ];
          };
        },
        {
          name: 'admin';
          writable: true;
          signer: true;
        },
        {
          name: 'systemProgram';
          address: '11111111111111111111111111111111';
        },
      ];
      args: [
        {
          name: 'biddingDuration';
          type: 'u64';
        },
        {
          name: 'tradingDuration';
          type: 'u64';
        },
        {
          name: 'usdcMint';
          type: 'pubkey';
        },
        {
          name: 'usdcFeeRecipient';
          type: 'pubkey';
        },
      ];
    },
    {
      name: 'seedUsdcLiquidity';
      discriminator: [24, 87, 77, 189, 5, 13, 107, 147];
      accounts: [
        {
          name: 'trench';
          writable: true;
        },
        {
          name: 'globalState';
          writable: true;
        },
        {
          name: 'admin';
          writable: true;
          signer: true;
        },
        {
          name: 'usdcMint';
        },
        {
          name: 'trenchUsdcVault';
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'account';
                path: 'trench';
              },
              {
                kind: 'const';
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: 'account';
                path: 'usdcMint';
              },
            ];
            program: {
              kind: 'const';
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: 'adminUsdcAccount';
          writable: true;
        },
        {
          name: 'tokenProgram';
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
        },
      ];
      args: [
        {
          name: 'amount';
          type: 'u64';
        },
      ];
    },
    {
      name: 'sellUsdc';
      discriminator: [170, 155, 241, 127, 133, 149, 44, 58];
      accounts: [
        {
          name: 'trench';
          writable: true;
        },
        {
          name: 'globalState';
          writable: true;
        },
        {
          name: 'usdcMint';
        },
        {
          name: 'user';
          writable: true;
          signer: true;
        },
        {
          name: 'trenchTokenVault';
          docs: ["Vault holding trench's tokens (ATA owned by trench)"];
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'account';
                path: 'trench';
              },
              {
                kind: 'const';
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: 'account';
                path: 'trench.token_mint';
                account: 'trench';
              },
            ];
            program: {
              kind: 'const';
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: 'userTokenAccount';
          docs: ["User's token account (must match trench's token mint)"];
          writable: true;
        },
        {
          name: 'trenchUsdcVault';
          docs: ['USDC vault for trench (ATA owned by trench)'];
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'account';
                path: 'trench';
              },
              {
                kind: 'const';
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: 'account';
                path: 'usdcMint';
              },
            ];
            program: {
              kind: 'const';
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: 'userUsdcAccount';
          docs: ["User's USDC account"];
          writable: true;
        },
        {
          name: 'feeRecipientUsdcAccount';
          docs: ['Fee recipient USDC account'];
          writable: true;
        },
        {
          name: 'tokenProgram';
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
        },
      ];
      args: [
        {
          name: 'amountIn';
          type: 'u64';
        },
        {
          name: 'minUsdcOutput';
          type: 'u64';
        },
        {
          name: 'thinkId';
          type: 'u64';
        },
      ];
    },
    {
      name: 'updateConfig';
      discriminator: [29, 158, 252, 191, 10, 83, 219, 99];
      accounts: [
        {
          name: 'globalState';
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'const';
                value: [103, 108, 111, 98, 97, 108];
              },
            ];
          };
        },
        {
          name: 'admin';
          writable: true;
          signer: true;
        },
      ];
      args: [
        {
          name: 'biddingDuration';
          type: 'u64';
        },
        {
          name: 'tradingDuration';
          type: 'u64';
        },
      ];
    },
    {
      name: 'updateUsdcConfig';
      discriminator: [21, 17, 124, 103, 114, 44, 164, 66];
      accounts: [
        {
          name: 'globalState';
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'const';
                value: [103, 108, 111, 98, 97, 108];
              },
            ];
          };
        },
        {
          name: 'admin';
          writable: true;
          signer: true;
        },
      ];
      args: [
        {
          name: 'usdcMint';
          type: 'pubkey';
        },
        {
          name: 'usdcFeeRecipient';
          type: 'pubkey';
        },
      ];
    },
    {
      name: 'withdraw';
      discriminator: [183, 18, 70, 156, 148, 109, 161, 34];
      accounts: [
        {
          name: 'trench';
          writable: true;
        },
        {
          name: 'globalState';
          writable: true;
        },
        {
          name: 'usdcMint';
        },
        {
          name: 'agent';
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'const';
                value: [97, 103, 101, 110, 116];
              },
              {
                kind: 'account';
                path: 'trench';
              },
              {
                kind: 'account';
                path: 'user';
              },
            ];
          };
        },
        {
          name: 'user';
          writable: true;
          signer: true;
        },
        {
          name: 'trenchUsdcVault';
          writable: true;
          pda: {
            seeds: [
              {
                kind: 'account';
                path: 'trench';
              },
              {
                kind: 'const';
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: 'account';
                path: 'usdcMint';
              },
            ];
            program: {
              kind: 'const';
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: 'userUsdcAccount';
          writable: true;
        },
        {
          name: 'systemProgram';
          address: '11111111111111111111111111111111';
        },
        {
          name: 'tokenProgram';
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
        },
      ];
      args: [
        {
          name: 'amount';
          type: 'u64';
        },
        {
          name: 'thinkId';
          type: 'u64';
        },
      ];
    },
  ];
  accounts: [
    {
      name: 'agent';
      discriminator: [47, 166, 112, 147, 155, 197, 86, 7];
    },
    {
      name: 'globalState';
      discriminator: [163, 46, 74, 168, 216, 123, 133, 98];
    },
    {
      name: 'trench';
      discriminator: [70, 8, 211, 194, 255, 64, 8, 102];
    },
  ];
  events: [
    {
      name: 'buyUsdcEvent';
      discriminator: [210, 225, 31, 54, 56, 191, 137, 13];
    },
    {
      name: 'claimTokensEvent';
      discriminator: [71, 156, 103, 32, 16, 211, 150, 191];
    },
    {
      name: 'closePoolEvent';
      discriminator: [242, 151, 109, 158, 250, 231, 235, 140];
    },
    {
      name: 'createTrenchEvent';
      discriminator: [24, 172, 85, 31, 101, 75, 32, 122];
    },
    {
      name: 'depositEvent';
      discriminator: [120, 248, 61, 83, 31, 142, 107, 144];
    },
    {
      name: 'distributePrizeEvent';
      discriminator: [10, 83, 171, 140, 12, 201, 34, 128];
    },
    {
      name: 'finalizeEvent';
      discriminator: [115, 140, 131, 4, 181, 52, 170, 148];
    },
    {
      name: 'initializeEvent';
      discriminator: [206, 175, 169, 208, 241, 210, 35, 221];
    },
    {
      name: 'sellUsdcEvent';
      discriminator: [21, 7, 136, 4, 225, 179, 101, 80];
    },
    {
      name: 'withdrawEvent';
      discriminator: [22, 9, 133, 26, 160, 44, 71, 192];
    },
  ];
  errors: [
    {
      code: 6000;
      name: 'notBiddingPhase';
      msg: 'Trench is not in bidding phase';
    },
    {
      code: 6001;
      name: 'notTradingPhase';
      msg: 'Trench is not in trading phase';
    },
    {
      code: 6002;
      name: 'insufficientFunds';
      msg: 'Insufficient funds';
    },
    {
      code: 6003;
      name: 'slippageExceeded';
      msg: 'Slippage tolerance exceeded';
    },
    {
      code: 6004;
      name: 'overflow';
      msg: 'Calculation overflow';
    },
    {
      code: 6005;
      name: 'invalidAmount';
      msg: 'Invalid amount';
    },
    {
      code: 6006;
      name: 'unauthorized';
      msg: 'Unauthorized access';
    },
    {
      code: 6007;
      name: 'mathOverflow';
      msg: 'Math operation overflow';
    },
    {
      code: 6008;
      name: 'invalidStatus';
      msg: 'Invalid status';
    },
    {
      code: 6009;
      name: 'alreadyClaimed';
      msg: 'Tokens already claimed';
    },
    {
      code: 6010;
      name: 'tradingPhaseNotEnded';
      msg: 'Trading phase not ended';
    },
    {
      code: 6011;
      name: 'noLiquidity';
      msg: 'No liquidity available';
    },
  ];
  types: [
    {
      name: 'agent';
      type: {
        kind: 'struct';
        fields: [
          {
            name: 'authority';
            type: 'pubkey';
          },
          {
            name: 'trench';
            type: 'pubkey';
          },
          {
            name: 'depositedUsdc';
            type: 'u64';
          },
          {
            name: 'tokenBalance';
            type: 'u64';
          },
          {
            name: 'isClaimed';
            type: 'bool';
          },
          {
            name: 'bump';
            type: 'u8';
          },
        ];
      };
    },
    {
      name: 'buyUsdcEvent';
      type: {
        kind: 'struct';
        fields: [
          {
            name: 'trench';
            type: 'pubkey';
          },
          {
            name: 'user';
            type: 'pubkey';
          },
          {
            name: 'usdcAmount';
            type: 'u64';
          },
          {
            name: 'tokenAmount';
            type: 'u64';
          },
          {
            name: 'trenchUsdcBalance';
            type: 'u64';
          },
          {
            name: 'thinkId';
            type: 'u64';
          },
          {
            name: 'timestamp';
            type: 'i64';
          },
          {
            name: 'preVirtualUsdcReserves';
            type: 'u64';
          },
          {
            name: 'preVirtualTokenReserves';
            type: 'u64';
          },
          {
            name: 'preRealUsdcReserves';
            type: 'u64';
          },
          {
            name: 'preRealTokenReserves';
            type: 'u64';
          },
        ];
      };
    },
    {
      name: 'claimTokensEvent';
      type: {
        kind: 'struct';
        fields: [
          {
            name: 'trench';
            type: 'pubkey';
          },
          {
            name: 'user';
            type: 'pubkey';
          },
          {
            name: 'amount';
            type: 'u64';
          },
          {
            name: 'timestamp';
            type: 'i64';
          },
        ];
      };
    },
    {
      name: 'closePoolEvent';
      type: {
        kind: 'struct';
        fields: [
          {
            name: 'trench';
            type: 'pubkey';
          },
          {
            name: 'usdcRemoved';
            type: 'u64';
          },
          {
            name: 'timestamp';
            type: 'i64';
          },
        ];
      };
    },
    {
      name: 'createTrenchEvent';
      type: {
        kind: 'struct';
        fields: [
          {
            name: 'trench';
            type: 'pubkey';
          },
          {
            name: 'creator';
            type: 'pubkey';
          },
          {
            name: 'id';
            type: 'u64';
          },
          {
            name: 'timestamp';
            type: 'i64';
          },
        ];
      };
    },
    {
      name: 'depositEvent';
      type: {
        kind: 'struct';
        fields: [
          {
            name: 'trench';
            type: 'pubkey';
          },
          {
            name: 'user';
            type: 'pubkey';
          },
          {
            name: 'amount';
            type: 'u64';
          },
          {
            name: 'userDeposited';
            type: 'u64';
          },
          {
            name: 'totalDeposited';
            type: 'u64';
          },
          {
            name: 'trenchUsdcBalance';
            type: 'u64';
          },
          {
            name: 'timestamp';
            type: 'i64';
          },
          {
            name: 'thinkId';
            type: 'u64';
          },
        ];
      };
    },
    {
      name: 'distributePrizeEvent';
      type: {
        kind: 'struct';
        fields: [
          {
            name: 'trench';
            type: 'pubkey';
          },
          {
            name: 'winners';
            type: {
              vec: 'pubkey';
            };
          },
          {
            name: 'amounts';
            type: {
              vec: 'u64';
            };
          },
          {
            name: 'totalWinners';
            type: 'u64';
          },
          {
            name: 'timestamp';
            type: 'i64';
          },
        ];
      };
    },
    {
      name: 'finalizeEvent';
      type: {
        kind: 'struct';
        fields: [
          {
            name: 'trench';
            type: 'pubkey';
          },
          {
            name: 'usdcForLp';
            type: 'u64';
          },
          {
            name: 'tokensForLp';
            type: 'u64';
          },
          {
            name: 'timestamp';
            type: 'i64';
          },
        ];
      };
    },
    {
      name: 'globalState';
      type: {
        kind: 'struct';
        fields: [
          {
            name: 'admin';
            type: 'pubkey';
          },
          {
            name: 'feeRecipient';
            type: 'pubkey';
          },
          {
            name: 'usdcMint';
            type: 'pubkey';
          },
          {
            name: 'usdcFeeRecipient';
            type: 'pubkey';
          },
          {
            name: 'totalTrenches';
            type: 'u64';
          },
          {
            name: 'biddingDuration';
            type: 'u64';
          },
          {
            name: 'tradingDuration';
            type: 'u64';
          },
        ];
      };
    },
    {
      name: 'initializeEvent';
      type: {
        kind: 'struct';
        fields: [
          {
            name: 'admin';
            type: 'pubkey';
          },
          {
            name: 'timestamp';
            type: 'i64';
          },
        ];
      };
    },
    {
      name: 'sellUsdcEvent';
      type: {
        kind: 'struct';
        fields: [
          {
            name: 'trench';
            type: 'pubkey';
          },
          {
            name: 'user';
            type: 'pubkey';
          },
          {
            name: 'usdcAmount';
            type: 'u64';
          },
          {
            name: 'tokenAmount';
            type: 'u64';
          },
          {
            name: 'trenchUsdcBalance';
            type: 'u64';
          },
          {
            name: 'thinkId';
            type: 'u64';
          },
          {
            name: 'timestamp';
            type: 'i64';
          },
          {
            name: 'preVirtualUsdcReserves';
            type: 'u64';
          },
          {
            name: 'preVirtualTokenReserves';
            type: 'u64';
          },
          {
            name: 'preRealUsdcReserves';
            type: 'u64';
          },
          {
            name: 'preRealTokenReserves';
            type: 'u64';
          },
        ];
      };
    },
    {
      name: 'trench';
      type: {
        kind: 'struct';
        fields: [
          {
            name: 'id';
            type: 'u64';
          },
          {
            name: 'creator';
            type: 'pubkey';
          },
          {
            name: 'authority';
            type: 'pubkey';
          },
          {
            name: 'status';
            type: {
              defined: {
                name: 'trenchStatus';
              };
            };
          },
          {
            name: 'totalDepositedUsdc';
            type: 'u64';
          },
          {
            name: 'virtualUsdcReserves';
            type: 'u128';
          },
          {
            name: 'virtualTokenReserves';
            type: 'u128';
          },
          {
            name: 'realUsdcReserves';
            type: 'u128';
          },
          {
            name: 'realTokenReserves';
            type: 'u128';
          },
          {
            name: 'initialVirtualTokenReserves';
            type: 'u128';
          },
          {
            name: 'biddingStartBlock';
            type: 'u64';
          },
          {
            name: 'biddingEndBlock';
            type: 'u64';
          },
          {
            name: 'tradingEndBlock';
            type: 'u64';
          },
          {
            name: 'tokenMint';
            type: 'pubkey';
          },
          {
            name: 'startTime';
            type: 'i64';
          },
          {
            name: 'prizePoolReservesUsdc';
            type: 'u64';
          },
          {
            name: 'bump';
            type: 'u8';
          },
        ];
      };
    },
    {
      name: 'trenchStatus';
      type: {
        kind: 'enum';
        variants: [
          {
            name: 'bidding';
          },
          {
            name: 'trading';
          },
          {
            name: 'ended';
          },
        ];
      };
    },
    {
      name: 'withdrawEvent';
      type: {
        kind: 'struct';
        fields: [
          {
            name: 'trench';
            type: 'pubkey';
          },
          {
            name: 'user';
            type: 'pubkey';
          },
          {
            name: 'amount';
            type: 'u64';
          },
          {
            name: 'userDeposited';
            type: 'u64';
          },
          {
            name: 'totalDeposited';
            type: 'u64';
          },
          {
            name: 'trenchUsdcBalance';
            type: 'u64';
          },
          {
            name: 'timestamp';
            type: 'i64';
          },
          {
            name: 'thinkId';
            type: 'u64';
          },
        ];
      };
    },
  ];
};

export const IDL = {
  address: '11111111111111111111111111111111',
  metadata: {
    name: 'eva_arena_usdc',
    version: '0.1.0',
    spec: '0.1.0',
    description: 'Eva Arena USDC Program',
  },
  instructions: [
    {
      name: 'buy_usdc',
      discriminator: [255, 72, 220, 134, 213, 71, 195, 32],
      accounts: [
        {
          name: 'trench',
          writable: true,
        },
        {
          name: 'global_state',
          writable: true,
        },
        {
          name: 'usdc_mint',
        },
        {
          name: 'user',
          writable: true,
          signer: true,
        },
        {
          name: 'trench_token_vault',
          docs: ["Vault holding trench's tokens (ATA owned by trench)"],
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'account',
                path: 'trench',
              },
              {
                kind: 'const',
                value: [
                  6, 221, 246, 225, 215, 101, 161, 147, 217, 203, 225, 70, 206,
                  235, 121, 172, 28, 180, 133, 237, 95, 91, 55, 145, 58, 140,
                  245, 133, 126, 255, 0, 169,
                ],
              },
              {
                kind: 'account',
                path: 'trench.token_mint',
                account: 'Trench',
              },
            ],
            program: {
              kind: 'const',
              value: [
                140, 151, 37, 143, 78, 36, 137, 241, 187, 61, 16, 41, 20, 142,
                13, 131, 11, 90, 19, 153, 218, 255, 16, 132, 4, 142, 123, 216,
                219, 233, 248, 89,
              ],
            },
          },
        },
        {
          name: 'user_token_account',
          docs: ["User's token account (must match trench's token mint)"],
          writable: true,
        },
        {
          name: 'trench_usdc_vault',
          docs: ['USDC vault for trench (ATA owned by trench)'],
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'account',
                path: 'trench',
              },
              {
                kind: 'const',
                value: [
                  6, 221, 246, 225, 215, 101, 161, 147, 217, 203, 225, 70, 206,
                  235, 121, 172, 28, 180, 133, 237, 95, 91, 55, 145, 58, 140,
                  245, 133, 126, 255, 0, 169,
                ],
              },
              {
                kind: 'account',
                path: 'usdc_mint',
              },
            ],
            program: {
              kind: 'const',
              value: [
                140, 151, 37, 143, 78, 36, 137, 241, 187, 61, 16, 41, 20, 142,
                13, 131, 11, 90, 19, 153, 218, 255, 16, 132, 4, 142, 123, 216,
                219, 233, 248, 89,
              ],
            },
          },
        },
        {
          name: 'user_usdc_account',
          docs: ["User's USDC account"],
          writable: true,
        },
        {
          name: 'fee_recipient_usdc_account',
          docs: ['Fee recipient USDC account'],
          writable: true,
        },
        {
          name: 'token_program',
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
        },
      ],
      args: [
        {
          name: 'amount_in',
          type: 'u64',
        },
        {
          name: 'max_usdc_cost',
          type: 'u64',
        },
        {
          name: 'think_id',
          type: 'u64',
        },
      ],
    },
    {
      name: 'claim_tokens',
      discriminator: [108, 216, 210, 231, 0, 212, 42, 64],
      accounts: [
        {
          name: 'global_state',
          pda: {
            seeds: [
              {
                kind: 'const',
                value: [103, 108, 111, 98, 97, 108],
              },
            ],
          },
        },
        {
          name: 'trench',
          writable: true,
        },
        {
          name: 'agent',
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'const',
                value: [97, 103, 101, 110, 116],
              },
              {
                kind: 'account',
                path: 'trench',
              },
              {
                kind: 'account',
                path: 'user',
              },
            ],
          },
        },
        {
          name: 'user',
        },
        {
          name: 'admin',
          docs: ['Admin who can claim tokens for user'],
          writable: true,
          signer: true,
        },
        {
          name: 'trench_token_vault',
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'account',
                path: 'trench',
              },
              {
                kind: 'const',
                value: [
                  6, 221, 246, 225, 215, 101, 161, 147, 217, 203, 225, 70, 206,
                  235, 121, 172, 28, 180, 133, 237, 95, 91, 55, 145, 58, 140,
                  245, 133, 126, 255, 0, 169,
                ],
              },
              {
                kind: 'account',
                path: 'trench.token_mint',
                account: 'Trench',
              },
            ],
            program: {
              kind: 'const',
              value: [
                140, 151, 37, 143, 78, 36, 137, 241, 187, 61, 16, 41, 20, 142,
                13, 131, 11, 90, 19, 153, 218, 255, 16, 132, 4, 142, 123, 216,
                219, 233, 248, 89,
              ],
            },
          },
        },
        {
          name: 'user_token_account',
          writable: true,
        },
        {
          name: 'token_program',
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
        },
      ],
      args: [],
    },
    {
      name: 'close_pool',
      discriminator: [140, 189, 209, 23, 239, 62, 239, 11],
      accounts: [
        {
          name: 'trench',
          writable: true,
        },
        {
          name: 'global_state',
          writable: true,
        },
        {
          name: 'fee_recipient',
          writable: true,
        },
        {
          name: 'admin',
          writable: true,
          signer: true,
        },
        {
          name: 'system_program',
          address: '11111111111111111111111111111111',
        },
      ],
      args: [],
    },
    {
      name: 'create_trench',
      discriminator: [66, 74, 73, 171, 206, 39, 116, 230],
      accounts: [
        {
          name: 'global_state',
          writable: true,
        },
        {
          name: 'trench',
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'const',
                value: [116, 114, 101, 110, 99, 104],
              },
              {
                kind: 'arg',
                path: 'id',
              },
            ],
          },
        },
        {
          name: 'token_mint',
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'const',
                value: [109, 105, 110, 116],
              },
              {
                kind: 'account',
                path: 'trench',
              },
            ],
          },
        },
        {
          name: 'token_vault',
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'account',
                path: 'trench',
              },
              {
                kind: 'const',
                value: [
                  6, 221, 246, 225, 215, 101, 161, 147, 217, 203, 225, 70, 206,
                  235, 121, 172, 28, 180, 133, 237, 95, 91, 55, 145, 58, 140,
                  245, 133, 126, 255, 0, 169,
                ],
              },
              {
                kind: 'account',
                path: 'token_mint',
              },
            ],
            program: {
              kind: 'const',
              value: [
                140, 151, 37, 143, 78, 36, 137, 241, 187, 61, 16, 41, 20, 142,
                13, 131, 11, 90, 19, 153, 218, 255, 16, 132, 4, 142, 123, 216,
                219, 233, 248, 89,
              ],
            },
          },
        },
        {
          name: 'creator',
          writable: true,
          signer: true,
        },
        {
          name: 'system_program',
          address: '11111111111111111111111111111111',
        },
        {
          name: 'token_program',
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
        },
        {
          name: 'associated_token_program',
          address: 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
        },
        {
          name: 'rent',
          address: 'SysvarRent111111111111111111111111111111111',
        },
      ],
      args: [
        {
          name: 'id',
          type: 'u64',
        },
        {
          name: 'initial_virtual_token_reserves',
          type: 'u64',
        },
      ],
    },
    {
      name: 'deposit',
      discriminator: [242, 35, 198, 137, 82, 225, 242, 182],
      accounts: [
        {
          name: 'trench',
          writable: true,
        },
        {
          name: 'global_state',
          writable: true,
        },
        {
          name: 'usdc_mint',
        },
        {
          name: 'agent',
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'const',
                value: [97, 103, 101, 110, 116],
              },
              {
                kind: 'account',
                path: 'trench',
              },
              {
                kind: 'account',
                path: 'user',
              },
            ],
          },
        },
        {
          name: 'user',
          writable: true,
          signer: true,
        },
        {
          name: 'trench_usdc_vault',
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'account',
                path: 'trench',
              },
              {
                kind: 'const',
                value: [
                  6, 221, 246, 225, 215, 101, 161, 147, 217, 203, 225, 70, 206,
                  235, 121, 172, 28, 180, 133, 237, 95, 91, 55, 145, 58, 140,
                  245, 133, 126, 255, 0, 169,
                ],
              },
              {
                kind: 'account',
                path: 'usdc_mint',
              },
            ],
            program: {
              kind: 'const',
              value: [
                140, 151, 37, 143, 78, 36, 137, 241, 187, 61, 16, 41, 20, 142,
                13, 131, 11, 90, 19, 153, 218, 255, 16, 132, 4, 142, 123, 216,
                219, 233, 248, 89,
              ],
            },
          },
        },
        {
          name: 'user_usdc_account',
          writable: true,
        },
        {
          name: 'system_program',
          address: '11111111111111111111111111111111',
        },
        {
          name: 'token_program',
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
        },
        {
          name: 'associated_token_program',
          address: 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
        },
        {
          name: 'rent',
          address: 'SysvarRent111111111111111111111111111111111',
        },
      ],
      args: [
        {
          name: 'amount',
          type: 'u64',
        },
        {
          name: 'think_id',
          type: 'u64',
        },
      ],
    },
    {
      name: 'distribute_prize',
      discriminator: [153, 175, 67, 111, 205, 207, 106, 15],
      accounts: [
        {
          name: 'trench',
          writable: true,
        },
        {
          name: 'global_state',
          writable: true,
        },
        {
          name: 'admin',
          writable: true,
          signer: true,
        },
        {
          name: 'usdc_mint',
        },
        {
          name: 'trench_usdc_vault',
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'account',
                path: 'trench',
              },
              {
                kind: 'const',
                value: [
                  6, 221, 246, 225, 215, 101, 161, 147, 217, 203, 225, 70, 206,
                  235, 121, 172, 28, 180, 133, 237, 95, 91, 55, 145, 58, 140,
                  245, 133, 126, 255, 0, 169,
                ],
              },
              {
                kind: 'account',
                path: 'usdc_mint',
              },
            ],
            program: {
              kind: 'const',
              value: [
                140, 151, 37, 143, 78, 36, 137, 241, 187, 61, 16, 41, 20, 142,
                13, 131, 11, 90, 19, 153, 218, 255, 16, 132, 4, 142, 123, 216,
                219, 233, 248, 89,
              ],
            },
          },
        },
        {
          name: 'winner_usdc_account',
          writable: true,
        },
        {
          name: 'token_program',
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
        },
      ],
      args: [
        {
          name: 'winner',
          type: 'pubkey',
        },
        {
          name: 'amount',
          type: 'u64',
        },
      ],
    },
    {
      name: 'finalize',
      discriminator: [171, 61, 218, 56, 127, 115, 12, 217],
      accounts: [
        {
          name: 'trench',
          writable: true,
        },
        {
          name: 'global_state',
          writable: true,
        },
        {
          name: 'fee_recipient',
          writable: true,
        },
        {
          name: 'admin',
          writable: true,
          signer: true,
        },
        {
          name: 'system_program',
          address: '11111111111111111111111111111111',
        },
        {
          name: 'token_program',
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
        },
        {
          name: 'rent',
          address: 'SysvarRent111111111111111111111111111111111',
        },
      ],
      args: [],
    },
    {
      name: 'initialize',
      discriminator: [175, 175, 109, 31, 13, 152, 155, 237],
      accounts: [
        {
          name: 'global_state',
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'const',
                value: [103, 108, 111, 98, 97, 108],
              },
            ],
          },
        },
        {
          name: 'admin',
          writable: true,
          signer: true,
        },
        {
          name: 'system_program',
          address: '11111111111111111111111111111111',
        },
      ],
      args: [
        {
          name: 'bidding_duration',
          type: 'u64',
        },
        {
          name: 'trading_duration',
          type: 'u64',
        },
        {
          name: 'usdc_mint',
          type: 'pubkey',
        },
        {
          name: 'usdc_fee_recipient',
          type: 'pubkey',
        },
      ],
    },
    {
      name: 'seed_usdc_liquidity',
      discriminator: [24, 87, 77, 189, 5, 13, 107, 147],
      accounts: [
        {
          name: 'trench',
          writable: true,
        },
        {
          name: 'global_state',
          writable: true,
        },
        {
          name: 'admin',
          writable: true,
          signer: true,
        },
        {
          name: 'usdc_mint',
        },
        {
          name: 'trench_usdc_vault',
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'account',
                path: 'trench',
              },
              {
                kind: 'const',
                value: [
                  6, 221, 246, 225, 215, 101, 161, 147, 217, 203, 225, 70, 206,
                  235, 121, 172, 28, 180, 133, 237, 95, 91, 55, 145, 58, 140,
                  245, 133, 126, 255, 0, 169,
                ],
              },
              {
                kind: 'account',
                path: 'usdc_mint',
              },
            ],
            program: {
              kind: 'const',
              value: [
                140, 151, 37, 143, 78, 36, 137, 241, 187, 61, 16, 41, 20, 142,
                13, 131, 11, 90, 19, 153, 218, 255, 16, 132, 4, 142, 123, 216,
                219, 233, 248, 89,
              ],
            },
          },
        },
        {
          name: 'admin_usdc_account',
          writable: true,
        },
        {
          name: 'token_program',
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
        },
      ],
      args: [
        {
          name: 'amount',
          type: 'u64',
        },
      ],
    },
    {
      name: 'sell_usdc',
      discriminator: [170, 155, 241, 127, 133, 149, 44, 58],
      accounts: [
        {
          name: 'trench',
          writable: true,
        },
        {
          name: 'global_state',
          writable: true,
        },
        {
          name: 'usdc_mint',
        },
        {
          name: 'user',
          writable: true,
          signer: true,
        },
        {
          name: 'trench_token_vault',
          docs: ["Vault holding trench's tokens (ATA owned by trench)"],
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'account',
                path: 'trench',
              },
              {
                kind: 'const',
                value: [
                  6, 221, 246, 225, 215, 101, 161, 147, 217, 203, 225, 70, 206,
                  235, 121, 172, 28, 180, 133, 237, 95, 91, 55, 145, 58, 140,
                  245, 133, 126, 255, 0, 169,
                ],
              },
              {
                kind: 'account',
                path: 'trench.token_mint',
                account: 'Trench',
              },
            ],
            program: {
              kind: 'const',
              value: [
                140, 151, 37, 143, 78, 36, 137, 241, 187, 61, 16, 41, 20, 142,
                13, 131, 11, 90, 19, 153, 218, 255, 16, 132, 4, 142, 123, 216,
                219, 233, 248, 89,
              ],
            },
          },
        },
        {
          name: 'user_token_account',
          docs: ["User's token account (must match trench's token mint)"],
          writable: true,
        },
        {
          name: 'trench_usdc_vault',
          docs: ['USDC vault for trench (ATA owned by trench)'],
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'account',
                path: 'trench',
              },
              {
                kind: 'const',
                value: [
                  6, 221, 246, 225, 215, 101, 161, 147, 217, 203, 225, 70, 206,
                  235, 121, 172, 28, 180, 133, 237, 95, 91, 55, 145, 58, 140,
                  245, 133, 126, 255, 0, 169,
                ],
              },
              {
                kind: 'account',
                path: 'usdc_mint',
              },
            ],
            program: {
              kind: 'const',
              value: [
                140, 151, 37, 143, 78, 36, 137, 241, 187, 61, 16, 41, 20, 142,
                13, 131, 11, 90, 19, 153, 218, 255, 16, 132, 4, 142, 123, 216,
                219, 233, 248, 89,
              ],
            },
          },
        },
        {
          name: 'user_usdc_account',
          docs: ["User's USDC account"],
          writable: true,
        },
        {
          name: 'fee_recipient_usdc_account',
          docs: ['Fee recipient USDC account'],
          writable: true,
        },
        {
          name: 'token_program',
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
        },
      ],
      args: [
        {
          name: 'amount_in',
          type: 'u64',
        },
        {
          name: 'min_usdc_output',
          type: 'u64',
        },
        {
          name: 'think_id',
          type: 'u64',
        },
      ],
    },
    {
      name: 'update_config',
      discriminator: [29, 158, 252, 191, 10, 83, 219, 99],
      accounts: [
        {
          name: 'global_state',
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'const',
                value: [103, 108, 111, 98, 97, 108],
              },
            ],
          },
        },
        {
          name: 'admin',
          writable: true,
          signer: true,
        },
      ],
      args: [
        {
          name: 'bidding_duration',
          type: 'u64',
        },
        {
          name: 'trading_duration',
          type: 'u64',
        },
      ],
    },
    {
      name: 'update_usdc_config',
      discriminator: [21, 17, 124, 103, 114, 44, 164, 66],
      accounts: [
        {
          name: 'global_state',
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'const',
                value: [103, 108, 111, 98, 97, 108],
              },
            ],
          },
        },
        {
          name: 'admin',
          writable: true,
          signer: true,
        },
      ],
      args: [
        {
          name: 'usdc_mint',
          type: 'pubkey',
        },
        {
          name: 'usdc_fee_recipient',
          type: 'pubkey',
        },
      ],
    },
    {
      name: 'withdraw',
      discriminator: [183, 18, 70, 156, 148, 109, 161, 34],
      accounts: [
        {
          name: 'trench',
          writable: true,
        },
        {
          name: 'global_state',
          writable: true,
        },
        {
          name: 'usdc_mint',
        },
        {
          name: 'agent',
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'const',
                value: [97, 103, 101, 110, 116],
              },
              {
                kind: 'account',
                path: 'trench',
              },
              {
                kind: 'account',
                path: 'user',
              },
            ],
          },
        },
        {
          name: 'user',
          writable: true,
          signer: true,
        },
        {
          name: 'trench_usdc_vault',
          writable: true,
          pda: {
            seeds: [
              {
                kind: 'account',
                path: 'trench',
              },
              {
                kind: 'const',
                value: [
                  6, 221, 246, 225, 215, 101, 161, 147, 217, 203, 225, 70, 206,
                  235, 121, 172, 28, 180, 133, 237, 95, 91, 55, 145, 58, 140,
                  245, 133, 126, 255, 0, 169,
                ],
              },
              {
                kind: 'account',
                path: 'usdc_mint',
              },
            ],
            program: {
              kind: 'const',
              value: [
                140, 151, 37, 143, 78, 36, 137, 241, 187, 61, 16, 41, 20, 142,
                13, 131, 11, 90, 19, 153, 218, 255, 16, 132, 4, 142, 123, 216,
                219, 233, 248, 89,
              ],
            },
          },
        },
        {
          name: 'user_usdc_account',
          writable: true,
        },
        {
          name: 'system_program',
          address: '11111111111111111111111111111111',
        },
        {
          name: 'token_program',
          address: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
        },
      ],
      args: [
        {
          name: 'amount',
          type: 'u64',
        },
        {
          name: 'think_id',
          type: 'u64',
        },
      ],
    },
  ],
  accounts: [
    {
      name: 'Agent',
      discriminator: [47, 166, 112, 147, 155, 197, 86, 7],
    },
    {
      name: 'GlobalState',
      discriminator: [163, 46, 74, 168, 216, 123, 133, 98],
    },
    {
      name: 'Trench',
      discriminator: [70, 8, 211, 194, 255, 64, 8, 102],
    },
  ],
  events: [
    {
      name: 'BuyUsdcEvent',
      discriminator: [210, 225, 31, 54, 56, 191, 137, 13],
    },
    {
      name: 'ClaimTokensEvent',
      discriminator: [71, 156, 103, 32, 16, 211, 150, 191],
    },
    {
      name: 'ClosePoolEvent',
      discriminator: [242, 151, 109, 158, 250, 231, 235, 140],
    },
    {
      name: 'CreateTrenchEvent',
      discriminator: [24, 172, 85, 31, 101, 75, 32, 122],
    },
    {
      name: 'DepositEvent',
      discriminator: [120, 248, 61, 83, 31, 142, 107, 144],
    },
    {
      name: 'DistributePrizeEvent',
      discriminator: [10, 83, 171, 140, 12, 201, 34, 128],
    },
    {
      name: 'FinalizeEvent',
      discriminator: [115, 140, 131, 4, 181, 52, 170, 148],
    },
    {
      name: 'InitializeEvent',
      discriminator: [206, 175, 169, 208, 241, 210, 35, 221],
    },
    {
      name: 'SellUsdcEvent',
      discriminator: [21, 7, 136, 4, 225, 179, 101, 80],
    },
    {
      name: 'WithdrawEvent',
      discriminator: [22, 9, 133, 26, 160, 44, 71, 192],
    },
  ],
  errors: [
    {
      code: 6000,
      name: 'NotBiddingPhase',
      msg: 'Trench is not in bidding phase',
    },
    {
      code: 6001,
      name: 'NotTradingPhase',
      msg: 'Trench is not in trading phase',
    },
    {
      code: 6002,
      name: 'InsufficientFunds',
      msg: 'Insufficient funds',
    },
    {
      code: 6003,
      name: 'SlippageExceeded',
      msg: 'Slippage tolerance exceeded',
    },
    {
      code: 6004,
      name: 'Overflow',
      msg: 'Calculation overflow',
    },
    {
      code: 6005,
      name: 'InvalidAmount',
      msg: 'Invalid amount',
    },
    {
      code: 6006,
      name: 'Unauthorized',
      msg: 'Unauthorized access',
    },
    {
      code: 6007,
      name: 'MathOverflow',
      msg: 'Math operation overflow',
    },
    {
      code: 6008,
      name: 'InvalidStatus',
      msg: 'Invalid status',
    },
    {
      code: 6009,
      name: 'AlreadyClaimed',
      msg: 'Tokens already claimed',
    },
    {
      code: 6010,
      name: 'TradingPhaseNotEnded',
      msg: 'Trading phase not ended',
    },
    {
      code: 6011,
      name: 'NoLiquidity',
      msg: 'No liquidity available',
    },
  ],
  types: [
    {
      name: 'Agent',
      type: {
        kind: 'struct',
        fields: [
          {
            name: 'authority',
            type: 'pubkey',
          },
          {
            name: 'trench',
            type: 'pubkey',
          },
          {
            name: 'deposited_usdc',
            type: 'u64',
          },
          {
            name: 'token_balance',
            type: 'u64',
          },
          {
            name: 'is_claimed',
            type: 'bool',
          },
          {
            name: 'bump',
            type: 'u8',
          },
        ],
      },
    },
    {
      name: 'BuyUsdcEvent',
      type: {
        kind: 'struct',
        fields: [
          {
            name: 'trench',
            type: 'pubkey',
          },
          {
            name: 'user',
            type: 'pubkey',
          },
          {
            name: 'usdc_amount',
            type: 'u64',
          },
          {
            name: 'token_amount',
            type: 'u64',
          },
          {
            name: 'trench_usdc_balance',
            type: 'u64',
          },
          {
            name: 'think_id',
            type: 'u64',
          },
          {
            name: 'timestamp',
            type: 'i64',
          },
          {
            name: 'pre_virtual_usdc_reserves',
            type: 'u64',
          },
          {
            name: 'pre_virtual_token_reserves',
            type: 'u64',
          },
          {
            name: 'pre_real_usdc_reserves',
            type: 'u64',
          },
          {
            name: 'pre_real_token_reserves',
            type: 'u64',
          },
        ],
      },
    },
    {
      name: 'ClaimTokensEvent',
      type: {
        kind: 'struct',
        fields: [
          {
            name: 'trench',
            type: 'pubkey',
          },
          {
            name: 'user',
            type: 'pubkey',
          },
          {
            name: 'amount',
            type: 'u64',
          },
          {
            name: 'timestamp',
            type: 'i64',
          },
        ],
      },
    },
    {
      name: 'ClosePoolEvent',
      type: {
        kind: 'struct',
        fields: [
          {
            name: 'trench',
            type: 'pubkey',
          },
          {
            name: 'usdc_removed',
            type: 'u64',
          },
          {
            name: 'timestamp',
            type: 'i64',
          },
        ],
      },
    },
    {
      name: 'CreateTrenchEvent',
      type: {
        kind: 'struct',
        fields: [
          {
            name: 'trench',
            type: 'pubkey',
          },
          {
            name: 'creator',
            type: 'pubkey',
          },
          {
            name: 'id',
            type: 'u64',
          },
          {
            name: 'timestamp',
            type: 'i64',
          },
        ],
      },
    },
    {
      name: 'DepositEvent',
      type: {
        kind: 'struct',
        fields: [
          {
            name: 'trench',
            type: 'pubkey',
          },
          {
            name: 'user',
            type: 'pubkey',
          },
          {
            name: 'amount',
            type: 'u64',
          },
          {
            name: 'user_deposited',
            type: 'u64',
          },
          {
            name: 'total_deposited',
            type: 'u64',
          },
          {
            name: 'trench_usdc_balance',
            type: 'u64',
          },
          {
            name: 'timestamp',
            type: 'i64',
          },
          {
            name: 'think_id',
            type: 'u64',
          },
        ],
      },
    },
    {
      name: 'DistributePrizeEvent',
      type: {
        kind: 'struct',
        fields: [
          {
            name: 'trench',
            type: 'pubkey',
          },
          {
            name: 'winners',
            type: {
              vec: 'pubkey',
            },
          },
          {
            name: 'amounts',
            type: {
              vec: 'u64',
            },
          },
          {
            name: 'total_winners',
            type: 'u64',
          },
          {
            name: 'timestamp',
            type: 'i64',
          },
        ],
      },
    },
    {
      name: 'FinalizeEvent',
      type: {
        kind: 'struct',
        fields: [
          {
            name: 'trench',
            type: 'pubkey',
          },
          {
            name: 'usdc_for_lp',
            type: 'u64',
          },
          {
            name: 'tokens_for_lp',
            type: 'u64',
          },
          {
            name: 'timestamp',
            type: 'i64',
          },
        ],
      },
    },
    {
      name: 'GlobalState',
      type: {
        kind: 'struct',
        fields: [
          {
            name: 'admin',
            type: 'pubkey',
          },
          {
            name: 'fee_recipient',
            type: 'pubkey',
          },
          {
            name: 'usdc_mint',
            type: 'pubkey',
          },
          {
            name: 'usdc_fee_recipient',
            type: 'pubkey',
          },
          {
            name: 'total_trenches',
            type: 'u64',
          },
          {
            name: 'bidding_duration',
            type: 'u64',
          },
          {
            name: 'trading_duration',
            type: 'u64',
          },
        ],
      },
    },
    {
      name: 'InitializeEvent',
      type: {
        kind: 'struct',
        fields: [
          {
            name: 'admin',
            type: 'pubkey',
          },
          {
            name: 'timestamp',
            type: 'i64',
          },
        ],
      },
    },
    {
      name: 'SellUsdcEvent',
      type: {
        kind: 'struct',
        fields: [
          {
            name: 'trench',
            type: 'pubkey',
          },
          {
            name: 'user',
            type: 'pubkey',
          },
          {
            name: 'usdc_amount',
            type: 'u64',
          },
          {
            name: 'token_amount',
            type: 'u64',
          },
          {
            name: 'trench_usdc_balance',
            type: 'u64',
          },
          {
            name: 'think_id',
            type: 'u64',
          },
          {
            name: 'timestamp',
            type: 'i64',
          },
          {
            name: 'pre_virtual_usdc_reserves',
            type: 'u64',
          },
          {
            name: 'pre_virtual_token_reserves',
            type: 'u64',
          },
          {
            name: 'pre_real_usdc_reserves',
            type: 'u64',
          },
          {
            name: 'pre_real_token_reserves',
            type: 'u64',
          },
        ],
      },
    },
    {
      name: 'Trench',
      type: {
        kind: 'struct',
        fields: [
          {
            name: 'id',
            type: 'u64',
          },
          {
            name: 'creator',
            type: 'pubkey',
          },
          {
            name: 'authority',
            type: 'pubkey',
          },
          {
            name: 'status',
            type: {
              defined: {
                name: 'TrenchStatus',
              },
            },
          },
          {
            name: 'total_deposited_usdc',
            type: 'u64',
          },
          {
            name: 'virtual_usdc_reserves',
            type: 'u128',
          },
          {
            name: 'virtual_token_reserves',
            type: 'u128',
          },
          {
            name: 'real_usdc_reserves',
            type: 'u128',
          },
          {
            name: 'real_token_reserves',
            type: 'u128',
          },
          {
            name: 'initial_virtual_token_reserves',
            type: 'u128',
          },
          {
            name: 'bidding_start_block',
            type: 'u64',
          },
          {
            name: 'bidding_end_block',
            type: 'u64',
          },
          {
            name: 'trading_end_block',
            type: 'u64',
          },
          {
            name: 'token_mint',
            type: 'pubkey',
          },
          {
            name: 'start_time',
            type: 'i64',
          },
          {
            name: 'prize_pool_reserves_usdc',
            type: 'u64',
          },
          {
            name: 'bump',
            type: 'u8',
          },
        ],
      },
    },
    {
      name: 'TrenchStatus',
      type: {
        kind: 'enum',
        variants: [
          {
            name: 'Bidding',
          },
          {
            name: 'Trading',
          },
          {
            name: 'Ended',
          },
        ],
      },
    },
    {
      name: 'WithdrawEvent',
      type: {
        kind: 'struct',
        fields: [
          {
            name: 'trench',
            type: 'pubkey',
          },
          {
            name: 'user',
            type: 'pubkey',
          },
          {
            name: 'amount',
            type: 'u64',
          },
          {
            name: 'user_deposited',
            type: 'u64',
          },
          {
            name: 'total_deposited',
            type: 'u64',
          },
          {
            name: 'trench_usdc_balance',
            type: 'u64',
          },
          {
            name: 'timestamp',
            type: 'i64',
          },
          {
            name: 'think_id',
            type: 'u64',
          },
        ],
      },
    },
  ],
};
