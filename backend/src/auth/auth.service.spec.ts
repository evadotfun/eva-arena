import { Test, TestingModule } from '@nestjs/testing';
import { Keypair } from '@solana/web3.js';
import { ChainType } from '@/common/types/enum';
import { DatabaseService } from '@/database/database.service';
import * as tweetnacl from 'tweetnacl';

import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;

  const solanaKeyPair = Keypair.generate();

  beforeEach(async () => {
    const mockDatabaseService = {
      user: {
        findFirst: jest.fn(),
        create: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: DatabaseService,
          useValue: mockDatabaseService,
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('verifySignature', () => {
    it('should verify Solana signature correctly with valid timestamp and base64 message', async () => {
      // Arrange
      const message = JSON.stringify({
        message: 'I am logging in to Solana',
        timestamp: Date.now(),
      });
      const base64Message = Buffer.from(message).toString('base64');
      const messageBytes = Buffer.from(base64Message, 'base64');
      const signature = tweetnacl.sign.detached(
        messageBytes,
        solanaKeyPair.secretKey,
      );
      const base64Signature = Buffer.from(signature).toString('base64');
      const walletType = ChainType.SOLANA;
      const publicKey = solanaKeyPair.publicKey.toString();

      // Act
      const result = await service.verifySignature(
        publicKey,
        base64Message,
        base64Signature,
        walletType,
      );

      // Assert
      expect(result).toBe(true);
    });

    it('should return false if Solana signature is invalid', async () => {
      // Arrange
      const message = JSON.stringify({
        message: 'I am logging in to Solana',
        timestamp: Date.now(),
      });
      const base64Message = Buffer.from(message).toString('base64');
      const invalidMessageBytes = Buffer.from('invalid message', 'base64');
      const invalidSignature = tweetnacl.sign.detached(
        invalidMessageBytes,
        solanaKeyPair.secretKey,
      );
      const base64Signature = Buffer.from(invalidSignature).toString('base64');
      const walletType = ChainType.SOLANA;
      const publicKey = solanaKeyPair.publicKey.toString();

      // Act & Assert
      const result = service.verifySignature(
        publicKey,
        base64Message,
        base64Signature,
        walletType,
      );

      await expect(result).resolves.toBe(false);
    });

    it('should throw UnauthorizedException if timestamp is too old for Solana signature', async () => {
      // Arrange
      const message = JSON.stringify({
        message: 'I am logging in to Solana',
        timestamp: Date.now() - 25 * 60 * 60 * 1000, // 25 hours old (exceeds 24 hour window)
      });
      const base64Message = Buffer.from(message).toString('base64');
      const messageBytes = Buffer.from(base64Message, 'base64');
      const signature = tweetnacl.sign.detached(
        messageBytes,
        solanaKeyPair.secretKey,
      );
      const base64Signature = Buffer.from(signature).toString('base64');
      const walletType = ChainType.SOLANA;
      const publicKey = solanaKeyPair.publicKey.toString();

      // Act & Assert
      await expect(
        service.verifySignature(
          publicKey,
          base64Message,
          base64Signature,
          walletType,
        ),
      ).rejects.toThrow();
    });
  });
});
