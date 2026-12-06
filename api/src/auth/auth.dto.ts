import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsString, Length, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class RegisterDto {
  @Transform(trim) @IsString() @Length(2, 80) fullName: string;
  @Transform(trim) @IsString() @MaxLength(20) phone: string;
  @IsOptional() @Transform(trim) @IsEmail() @MaxLength(120) email?: string;
  @IsString() @MinLength(8) @MaxLength(128) password: string;
  @IsIn(['FARMER', 'BUYER']) role: 'FARMER' | 'BUYER';
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) county?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) subCounty?: string;
}

export class LoginDto {
  @Transform(trim) @IsString() @MaxLength(120) identifier: string;
  @IsString() @MaxLength(128) password: string;
}

export class RefreshDto {
  @IsString() @MaxLength(200) refreshToken: string;
}
