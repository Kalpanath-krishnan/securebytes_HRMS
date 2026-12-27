import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
const trim = Transform(({ value }) => typeof value === 'string' ? value.trim() : value);
const queryInt = Transform(({ value }) => typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value);
const day = /^\d{4}-\d{2}-\d{2}$/;
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const instant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

export class PageQuery {
  @queryInt @IsInt() @Min(1) @Max(21_474_836) page = 1;
  @queryInt @IsInt() @Min(1) @Max(100) pageSize = 25;
}
export class AttendanceQuery extends PageQuery {
  @IsOptional() @IsUUID() employeeId?: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(day) from?: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(day) to?: string;
}
export class CorrectionQuery extends AttendanceQuery {
  @IsOptional() @IsIn(['PENDING', 'APPROVED', 'REJECTED']) status?: 'PENDING' | 'APPROVED' | 'REJECTED';
}
export class ShiftInput {
  @trim @IsString() @IsNotEmpty() @MaxLength(120) name!: string;
  @Matches(clock) startTime!: string;
  @Matches(clock) endTime!: string;
  @IsString() @Matches(/^[A-Za-z][A-Za-z0-9_+/-]*$/) @MaxLength(70) timeZone!: string;
  @IsInt() @Min(0) @Max(1439) graceMinutes!: number;
  @IsInt() @Min(0) @Max(1439) breakMinutes!: number;
  @IsBoolean() allowRemote!: boolean;
  @IsBoolean() active!: boolean;
}
export class AssignmentInput {
  @IsUUID() shiftId!: string;
  @IsDateString({ strict: true }) @Matches(day) effectiveFrom!: string;
}
export class PunchInput {
  @IsOptional() @IsBoolean() remote?: boolean;
  @IsOptional() @trim @IsString() @MaxLength(500) notes?: string;
}
export class CorrectionInput {
  @IsDateString({ strict: true }) @Matches(day) date!: string;
  @IsDateString({ strict: true, strictSeparator: true }) @Matches(instant) checkIn!: string;
  @ValidateIf((_, value) => value !== null)
  @IsDateString({ strict: true, strictSeparator: true }) @Matches(instant) checkOut!: string | null;
  @trim @IsString() @IsNotEmpty() @MaxLength(500) reason!: string;
}
export class DecisionInput {
  @IsIn(['APPROVED', 'REJECTED']) decision!: 'APPROVED' | 'REJECTED';
  @trim @IsString() @IsNotEmpty() @MaxLength(500) reason!: string;
}
