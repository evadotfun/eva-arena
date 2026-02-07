import { Module } from '@nestjs/common';

import { AirdropService } from './airdrop.service';

@Module({
  providers: [AirdropService],
  exports: [AirdropService],
})
export class AirdropModule {}
