import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import type { Portion } from './duration';

const day = /^\d{4}-\d{2}-\d{2}$/;
const trim = Transform(({ value }) => typeof value === 'string' ? value.trim() : value);
const integer = Transform(({ value }) => typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value);
export const statuses = ['PENDING_MANAGER', 'PENDING_HR', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;

export class PageQuery {
  @integer @IsInt() @Min(1) @Max(21_474_836) page = 1;
  @integer @IsInt() @Min(1) @Max(100) pageSize = 25;
}
export class DateQuery extends PageQuery {
  @IsOptional() @IsDateString({ strict: true }) @Matches(day) from?: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(day) to?: string;
}
export class RequestQuery extends DateQuery {
  @IsOptional() @IsUUID() employeeId?: string;
  @IsOptional() @IsIn(statuses) status?: typeof statuses[number];
}
export class TypeQuery extends PageQuery {
  @IsOptional() @IsDateString({ strict: true }) @Matches(day) date?: string;
}
export class LabelInput {
  @trim @IsString() @IsNotEmpty() @MaxLength(120) name!: string;
  @IsOptional() @trim @IsString() @MaxLength(500) description?: string | null;
  @IsBoolean() active!: boolean;
}
export class CreateType extends LabelInput {
  @IsBoolean() paid!: boolean;
}
export class PolicyInput {
  @IsDateString({ strict: true }) @Matches(day) effectiveFrom!: string;
  @IsOptional() @trim @IsString() @IsNotEmpty() @MaxLength(80) employmentType?: string | null;
  @IsIn(['MANAGER', 'MANAGER_THEN_HR']) approval!: 'MANAGER' | 'MANAGER_THEN_HR';
  @IsBoolean() allowCarryForward!: boolean;
  @IsOptional() @IsBoolean() allowHalfDay?: boolean;
  @IsOptional() @IsBoolean() excludeHolidays?: boolean;
}
export class BranchPolicyInput {
  @IsUUID() branchId!: string;
  @IsUUID() policyId!: string;
  @IsDateString({ strict: true }) @Matches(day) effectiveFrom!: string;
}
export class ReasonInput {
  @trim @IsString() @IsNotEmpty() @MaxLength(500) reason!: string;
}
export class DecisionInput extends ReasonInput {
  @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
}
export class PreviewInput {
  @IsUUID() typeId!: string;
  @IsDateString({ strict: true }) @Matches(day) startDate!: string;
  @IsDateString({ strict: true }) @Matches(day) endDate!: string;
  @IsOptional() @IsIn(['FULL', 'AM', 'PM']) portion?: Portion;
}
export class ApplyInput extends PreviewInput {
  @trim @IsString() @IsNotEmpty() @MaxLength(500) reason!: string;
}
export class LedgerQuery extends PageQuery {
  @IsOptional() @IsUUID() typeId?: string;
}
export class LedgerInput extends ReasonInput {
  @IsUUID() typeId!: string;
  @IsIn(['OPENING', 'ALLOCATION', 'ACCRUAL', 'CARRY_FORWARD', 'ADJUSTMENT'])
  kind!: 'OPENING' | 'ALLOCATION' | 'ACCRUAL' | 'CARRY_FORWARD' | 'ADJUSTMENT';
  @IsNumber({ maxDecimalPlaces: 1 }) @Min(-2147483647) @Max(2147483647) days!: number;
}
export class HolidayInput extends LabelInput {
  @IsDateString({ strict: true }) @Matches(day) date!: string;
}
