import { Controller, Get, Query } from '@nestjs/common';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { Public } from '../auth/auth.guard';
import { CROPS } from '../common/catalog';
import { MarketService } from './market.service';

class PricesQuery {
  @IsOptional() @IsIn(CROPS as unknown as string[]) crop?: string;
  @IsOptional() @IsString() @MaxLength(60) county?: string;
}

@Controller('market')
export class MarketController {
  constructor(private readonly market: MarketService) {}

  /** Completed-sale prices and current asking prices, kept apart because they mean different things. */
  @Public()
  @Get('prices')
  prices(@Query() q: PricesQuery) {
    return this.market.prices(q);
  }
}
