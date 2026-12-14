import { Injectable } from '@nestjs/common';

@Injectable()
export class TradingService {
  private autoTrade = true;
  private risk: 'high' | 'low' = 'high';

  getStatus() {
    return {
      autoTrade: this.autoTrade,
      risk: this.risk,
      tradingWallet: 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71',
      // balance and progress would be fetched from XRPL service
    };
  }

  setAutoTrade(autoTrade: boolean) {
    this.autoTrade = autoTrade;
    return { autoTrade: this.autoTrade };
  }

  setRisk(risk: 'high' | 'low') {
    this.risk = risk;
    return { risk: this.risk };
  }

  prepareManual(body: { side: 'buy' | 'sell'; token?: string; amount?: string }) {
    // In production this would call the bot or build the unsigned tx
    return { message: 'Manual order prepared', ...body };
  }

  async signAndSubmit(tx: any) {
    // Restricted signer would live here or in xrpl-service
    // For now return the tx for external signing
    return { received: true, tx };
  }
}
