import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AdminController } from './admin/admin.controller';
import { AdminService } from './admin/admin.service';
import { DisputesController } from './disputes/disputes.controller';
import { DisputesService } from './disputes/disputes.service';
import { RefundsService } from './refunds/refunds.service';
import { SettlementsService } from './settlements/settlements.service';
import { MarketController } from './market/market.controller';
import { MarketService } from './market/market.service';
import { UssdController } from './ussd/ussd.controller';
import { UssdService } from './ussd/ussd.service';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { HealthController } from './common/health.controller';
import { MetaController } from './common/meta.controller';
import { ConfigModule } from './config/config.module';
import { Env, ENV } from './config/env';
import { DbModule } from './db/db.module';
import { FarmsController } from './farms/farms.controller';
import { ListingsController } from './listings/listings.controller';
import { ListingsService } from './listings/listings.service';
import { LedgerModule } from './ledger/ledger.module';
import { MpesaClient } from './mpesa/mpesa.client';
import { PaymentsController } from './payments/payments.controller';
import { MpesaWebhookController } from './payments/mpesa-webhook.controller';
import { PaymentsReconciler } from './payments/payments.reconciler';
import { PaymentsService } from './payments/payments.service';
import { OffersController } from './offers/offers.controller';
import { OffersService } from './offers/offers.service';
import { OrdersController } from './orders/orders.controller';
import { OrdersService } from './orders/orders.service';

@Module({
  imports: [
    ConfigModule,
    DbModule,
    AuditModule,
    LedgerModule,
    AuthModule,
    ThrottlerModule.forRootAsync({
      inject: [ENV],
      useFactory: (env: Env) => ({ throttlers: [{ ttl: 60_000, limit: 120 }], skipIf: () => env.rateLimitDisabled }),
    }),
  ],
  controllers: [
    HealthController,
    MetaController,
    FarmsController,
    ListingsController,
    OffersController,
    OrdersController,
    PaymentsController,
    MpesaWebhookController,
    DisputesController,
    AdminController,
    MarketController,
    UssdController,
  ],
  providers: [
    MarketService,
    UssdService,
    ListingsService,
    OffersService,
    OrdersService,
    SettlementsService,
    RefundsService,
    DisputesService,
    AdminService,
    MpesaClient,
    PaymentsService,
    PaymentsReconciler,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
