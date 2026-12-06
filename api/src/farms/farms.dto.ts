import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length, Matches } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateFarmDto {
  @Transform(trim) @IsString() @Length(2, 80) name: string;
  @Transform(trim) @IsString() @Length(2, 60) county: string;
  @Transform(trim) @IsString() @Length(2, 60) subCounty: string;
  @IsOptional() @Matches(/^\d{1,8}(\.\d{1,2})?$/, { message: 'areaAcres must be a positive number' }) areaAcres?: string;
}
