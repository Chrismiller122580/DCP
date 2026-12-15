import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { MerchantsModule } from './merchants/merchants.module';
import { InvoicesModule } from './invoices/invoices.module';
import { XrplModule } from './xrpl/xrpl.module';
import { WebhooksModule } from './webhooks/webhooks.module';
import { ReconciliationModule } from './reconciliation/reconciliation.module';
import { BalancesModule } from './balances/balances.module';
import { RatesModule } from './rates/rates.module';
import { PayoutsModule } from './payouts/payouts.module';
import { TradingModule } from './trading/trading.module';
import { EvmModule } from './evm/evm.module';
import { SolanaModule } from './solana/solana.module';
import { DevModule } from './dev/dev.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const raw =
          config.get<string>('REDIS_PRIVATE_URL') ||
          config.get<string>('REDIS_URL') ||
          'redis://localhost:6379';
        const u = new URL(raw);
        return {
          connection: {
            host: u.hostname,
            port: Number(u.port) || 6379,
            username: u.username ? decodeURIComponent(u.username) : undefined,
            password: u.password ? decodeURIComponent(u.password) : undefined,
            maxRetriesPerRequest: null,
          },
        };
      },
    }),
    PrismaModule,
    AuthModule,
    MerchantsModule,
    InvoicesModule,
    XrplModule,
    WebhooksModule,
    ReconciliationModule,
    BalancesModule,
    RatesModule,
    PayoutsModule,
    TradingModule,
    EvmModule,
    SolanaModule,
    DevModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
