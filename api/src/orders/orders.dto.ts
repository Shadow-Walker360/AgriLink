import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class DeliveredDto {
  @Matches(/^\d{1,11}(\.\d{1,3})?$/, { message: 'deliveredKg must be a positive number' }) deliveredKg: string;
}

export class AcceptDeliveryDto {
  @IsOptional() @Matches(/^\d{1,11}(\.\d{1,3})?$/, { message: 'acceptedKg must be a positive number' }) acceptedKg?: string;
}

export class CancelOrderDto {
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}
