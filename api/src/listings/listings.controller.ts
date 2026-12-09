import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser, Public, Roles } from '../auth/auth.guard';
import { AuthUser } from '../auth/auth.types';
import { CreateListingDto, SearchListingsDto, UpdateListingDto } from './listings.dto';
import { ListingsService } from './listings.service';

@Controller('listings')
export class ListingsController {
  constructor(private readonly listings: ListingsService) {}

  @Public()
  @Get()
  search(@Query() query: SearchListingsDto) {
    return this.listings.search(query);
  }

  @Roles('FARMER')
  @Get('mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.listings.mine(user.id);
  }

  @Public()
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.listings.get(id);
  }

  @Roles('FARMER')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateListingDto) {
    return this.listings.create(user.id, dto);
  }

  @Roles('FARMER')
  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateListingDto) {
    return this.listings.update(user.id, id, dto);
  }

  @Roles('FARMER')
  @HttpCode(200)
  @Post(':id/pause')
  pause(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.listings.setStatus(user.id, id, 'PAUSED');
  }

  @Roles('FARMER')
  @HttpCode(200)
  @Post(':id/resume')
  resume(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.listings.setStatus(user.id, id, 'ACTIVE');
  }

  @Roles('FARMER')
  @HttpCode(200)
  @Post(':id/withdraw')
  withdraw(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.listings.setStatus(user.id, id, 'WITHDRAWN');
  }
}
