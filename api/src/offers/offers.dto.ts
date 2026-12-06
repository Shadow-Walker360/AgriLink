import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const QTY = /^\d{1,11}(\.\d{1,3})?$/;
const PRICE = /^\d{1,12}(\.\d{1,2})?$/;

export class CreateOfferDto {
  @Matches(QTY, { message: 'quantityKg must be a positive number' }) quantityKg: string;
  @Matches(PRICE, { message: 'pricePerKg must be a positive amount in KES' }) pricePerKg: string;
  @IsIn(['COLLECT', 'DELIVER']) deliveryMode: 'COLLECT' | 'DELIVER';
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) deliveryLocation?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) note?: string;
  @IsOptional() @IsInt() @Min(1) @Max(168) expiresInHours?: number;
}

export class CounterOfferDto {
  @Matches(QTY) quantityKg: string;
  @Matches(PRICE) pricePerKg: string;
  @IsOptional() @IsIn(['COLLECT', 'DELIVER']) deliveryMode?: 'COLLECT' | 'DELIVER';
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) deliveryLocation?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) note?: string;
  @IsOptional() @IsInt() @Min(1) @Max(168) expiresInHours?: number;
}
