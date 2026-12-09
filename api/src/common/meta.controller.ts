import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/auth.guard';
import { COUNTIES, CROPS, GRADES, PLATFORM_FEE_RATE } from './catalog';

@Controller('meta')
export class MetaController {
  @Public()
  @Get()
  catalog() {
    return { crops: CROPS, grades: GRADES, counties: COUNTIES, currency: 'KES', platformFeeRate: PLATFORM_FEE_RATE };
  }
}
