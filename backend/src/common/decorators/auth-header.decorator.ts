import { ApiHeader } from '@nestjs/swagger';

import { ChainType } from '../types/enum';

export function ApiAuthHeaders() {
  return function (
    target: any,
    key: string | symbol,
    descriptor: PropertyDescriptor,
  ) {
    ApiHeader({
      name: 'publicKey',
      description: 'The public key of the user used for signature verification',
      required: true,
    })(target, key, descriptor);

    ApiHeader({
      name: 'message',
      description:
        'The message (base64 encoded) to be signed by the user. Message content is is json format: {timestamp: number, message: string}',
      example: 'eyJ0aW1lc3RhbXAiOiAxMjM0NTY3ODkwMTMsIG1lc3NhZ2U6ICJ0ZXN0In0=',
      required: true,
    })(target, key, descriptor);

    ApiHeader({
      name: 'signature',
      description: 'The digital signature provided by the user',
      required: true,
    })(target, key, descriptor);

    ApiHeader({
      name: 'walletType',
      description: 'The type of wallet being used (e.g., default: SOLANA)',
      enum: ChainType,
      required: true,
    })(target, key, descriptor);
  };
}
