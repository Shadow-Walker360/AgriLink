import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { IsString, Length } from 'class-validator';
import { CurrentUser, Roles } from '../auth/auth.guard';
import { AuthUser } from '../auth/auth.types';
import { DisputesService } from './disputes.service';

class RaiseDisputeDto {
  @IsString() @Length(10, 1000, { message: 'Describe what went wrong in at least 10 characters' }) reason: string;
}

@Controller()
@Roles('FARMER', 'BUYER')
export class DisputesController {
  constructor(private readonly disputes: DisputesService) {}

  @Post('orders/:id/disputes')
  raise(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RaiseDisputeDto) {
    return this.disputes.raise(user.id, id, dto.reason);
  }

  @Get('disputes')
  mine(@CurrentUser() user: AuthUser) {
    return this.disputes.mine(user.id);
  }
}
