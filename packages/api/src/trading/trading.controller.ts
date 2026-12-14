import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { AdminGuard } from '../auth/admin.guard';
import { TradingService } from './trading.service';

@Controller('v1/trading')
@UseGuards(AdminGuard)
export class TradingController {
  constructor(private readonly tradingService: TradingService) {}

  @Get('status')
  status() {
    return this.tradingService.getStatus();
  }

  @Post('mode')
  setMode(@Body() body: { autoTrade: boolean }) {
    return this.tradingService.setAutoTrade(body.autoTrade);
  }

  @Post('risk')
  setRisk(@Body() body: { risk: 'high' | 'low' }) {
    return this.tradingService.setRisk(body.risk);
  }

  @Post('manual')
  manual(@Body() body: { side: 'buy' | 'sell'; token?: string; amount?: string }) {
    return this.tradingService.prepareManual(body);
  }

  @Post('submit')
  submit(@Body() body: { tx: any }) {
    return this.tradingService.signAndSubmit(body.tx);
  }
}
