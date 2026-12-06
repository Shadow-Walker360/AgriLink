import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { CROPS, GRADES } from '../common/catalog';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const QTY = /^\d{1,11}(\.\d{1,3})?$/;
const PRICE = /^\d{1,12}(\.\d{1,2})?$/;

export class CreateListingDto {
  @IsIn(CROPS as unknown as string[]) crop: string;
  @IsIn(GRADES as unknown as string[]) grade: string;
  @Matches(QTY, { message: 'quantityKg must be a positive number with up to 3 decimals' }) quantityKg: string;
  @Matches(PRICE, { message: 'pricePerKg must be a positive amount in KES' }) pricePerKg: string;
  @Transform(trim) @IsString() @Length(2, 60) county: string;
  @Transform(trim) @IsString() @Length(2, 60) subCounty: string;
  @IsOptional() @IsUUID() farmId?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'harvestDate must be YYYY-MM-DD' }) harvestDate?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) description?: string;
}

export class UpdateListingDto {
  @IsInt() @Min(1) version: number;
  @IsOptional() @Matches(QTY) quantityKg?: string;
  @IsOptional() @Matches(PRICE) pricePerKg?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) description?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) harvestDate?: string;
}

export class SearchListingsDto {
  @IsOptional() @IsIn(CROPS as unknown as string[]) crop?: string;
  @IsOptional() @IsIn(GRADES as unknown as string[]) grade?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) county?: string;
  @IsOptional() @Matches(PRICE) maxPrice?: string;
  @IsOptional() @Matches(QTY) minQuantityKg?: string;
  @IsOptional() @IsIn(['newest', 'price_asc', 'price_desc']) sort?: 'newest' | 'price_asc' | 'price_desc';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) offset?: number;
}
