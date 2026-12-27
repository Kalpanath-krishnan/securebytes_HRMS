import { BadRequestException } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { dateLabel, dateValue } from '../attendance/policy';

const day = /^\d{4}-\d{2}-\d{2}$/;
const integer = Transform(({ value }) => typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value);
export class ReportQuery {
  @IsOptional() @IsDateString({ strict: true }) @Matches(day) from?: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(day) to?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() departmentId?: string;
  @IsOptional() @IsUUID() designationId?: string;
  @IsOptional() @IsUUID() employeeId?: string;
  @IsOptional() @IsString() @MaxLength(40) employeeNumber?: string;
  @IsOptional() @IsUUID() periodId?: string;
  @IsOptional() @IsIn(['active', 'inactive']) status?: 'active' | 'inactive';
  @IsOptional() @IsIn(['PRESENT', 'LATE', 'PENDING_CORRECTION']) attendanceView?: 'PRESENT' | 'LATE' | 'PENDING_CORRECTION';
  @IsOptional() @IsIn(['APPROVED', 'PENDING']) leaveView?: 'APPROVED' | 'PENDING';
  @integer @IsInt() @Min(1) @Max(1_000_000) page = 1;
  @integer @IsInt() @Min(1) @Max(100) pageSize = 25;
}
export function bounds(query: ReportQuery, now = new Date()) {
  const from = dateValue(query.from ?? dateLabel(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))));
  const to = dateValue(query.to ?? dateLabel(now));
  const until = new Date(+to + 86_400_000);
  if (from > to || +to - +from > 365 * 86_400_000) throw new BadRequestException();
  return { from, to, until };
}
export type Bounds = ReturnType<typeof bounds>;
