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
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        connection: {
          host: config.get('REDIS_HOST') || 'localhost',
          port: Number(config.get('REDIS_PORT')) || 6379,
          password: config.get('REDIS_PASSWORD'),
        },
      }),
      inject: [ConfigService],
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
