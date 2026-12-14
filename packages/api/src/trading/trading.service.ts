import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class TradingService {
  private readonly logger = new Logger(TradingService.name);
  private autoTrade = true;
  private risk: 'high' | 'low' = 'high';
  private readonly tradingWallet = 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71';

  getStatus() {
    return {
      autoTrade: this.autoTrade,
      risk: this.risk,
      tradingWallet: this.tradingWallet,
      note: 'Balance and live progress are pulled from XRPL by the XRP Trading Desk bot',
    };
  }

  setAutoTrade(autoTrade: boolean) {
    this.autoTrade = autoTrade;
    this.logger.log(`Auto Trade set to ${autoTrade}`);
    return { autoTrade: this.autoTrade };
  }

  setRisk(risk: 'high' | 'low') {
    this.risk = risk;
    this.logger.log(`Risk set to ${risk}`);
    return { risk: this.risk };
  }

  prepareManual(body: { side: 'buy' | 'sell'; token?: string; amount?: string }) {
    this.logger.log(`Manual ${body.side} requested`);
    return {
      message: 'Manual order received. Unsigned tx will be prepared by the trading bot and can be submitted via /submit.',
      ...body,
    };
  }

  async signAndSubmit(tx: any) {
    // Restricted signer lives in xrpl-service and only knows the trading wallet seed.
    // This endpoint receives the unsigned JSON from the bot and forwards it for signing + submission.
    if (tx?.Account !== this.tradingWallet) {
      throw new Error('Transaction account does not match trading wallet');
    }
    this.logger.log('Received unsigned tx for restricted signing and submission');
    return {
      received: true,
      account: tx.Account,
      type: tx.TransactionType,
      note: 'Wire to xrpl-service restricted signer (TRADING_WALLET_SEED) for actual submission',
    };
  }
}
