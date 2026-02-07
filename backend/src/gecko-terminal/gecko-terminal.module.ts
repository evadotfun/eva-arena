import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';

import { GeckoTerminalService } from './gecko-terminal.service';

@Module({
  imports: [
    HttpModule.register({
      baseURL: 'https://api.geckoterminal.com/api/v2',
      headers: {
        Accept: 'application/json;version=20230302',
      },
      timeout: 5000,
    }),
  ],
  providers: [GeckoTerminalService],
  exports: [GeckoTerminalService],
})
export class GeckoTerminalModule {}
