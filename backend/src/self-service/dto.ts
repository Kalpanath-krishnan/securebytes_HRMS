import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';

const trim = Transform(({ value }) => typeof value === 'string' ? value.trim() : value);
const numeric = Transform(({ value }) => typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value);

export class SelfQuery {
  @IsOptional() @IsUUID() employeeId?: string;
  @numeric @IsInt() @Min(1) @Max(1_000_000) page = 1;
  @numeric @IsInt() @Min(1) @Max(100) pageSize = 25;
}
export class PhoneQueue extends SelfQuery {
  @IsOptional() @IsIn(['PENDING', 'APPROVED', 'REJECTED']) status?: 'PENDING' | 'APPROVED' | 'REJECTED';
}
export class UploadInput {
  @trim @IsString() @IsNotEmpty() @MaxLength(120) title!: string;
  @IsIn(['true', 'false']) employeeVisible!: 'true' | 'false';
}
export class ReasonInput {
  @trim @IsString() @IsNotEmpty() @MaxLength(500) reason!: string;
}
export class PhoneInput extends ReasonInput {
  @trim @IsString() @Matches(/^\+?[0-9][0-9 ()-]{4,29}$/) phone!: string;
}
export class DecisionInput extends ReasonInput {
  @IsIn(['APPROVED', 'REJECTED']) decision!: 'APPROVED' | 'REJECTED';
}
export class ProfileChangeInput extends ReasonInput {
  @IsIn(['NAME', 'WORK_EMAIL']) field!: 'NAME' | 'WORK_EMAIL';
  @ValidateIf(input => input.field === 'NAME') @trim @IsString() @IsNotEmpty() @MaxLength(100) firstName!: string;
  @ValidateIf(input => input.field === 'NAME') @trim @IsString() @IsNotEmpty() @MaxLength(100) lastName!: string;
  @ValidateIf(input => input.field === 'WORK_EMAIL') @trim @IsEmail() @MaxLength(254) workEmail!: string;
}
