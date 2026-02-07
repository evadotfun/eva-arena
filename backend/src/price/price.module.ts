import { CacheModule } from '@nestjs/cache-manager';
import { Module } from '@nestjs/common';

import { PriceController } from './price.controller';
import { PriceService } from './price.service';

@Module({
  imports: [CacheModule.register()],
  controllers: [PriceController],
  providers: [PriceService],
  exports: [PriceService],
})
export class PriceModule {}
