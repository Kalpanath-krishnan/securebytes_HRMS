import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
const day = /^\d{4}-\d{2}-\d{2}$/;
const trim = Transform(({ value }) => typeof value === 'string' ? value.trim() : value);

export class StructureInput {
  @trim @IsString() @IsNotEmpty() @MaxLength(120) name!: string;
  @IsDateString({ strict: true }) @Matches(day) effectiveFrom!: string;
  @IsInt() @Min(0) @Max(500_000_000) basic!: number;
  @IsInt() @Min(0) @Max(500_000_000) hra!: number;
  @IsInt() @Min(0) @Max(500_000_000) otherEarnings!: number;
  @IsInt() @Min(0) @Max(500_000_000) fixedDeductions!: number;
  @IsInt() @Min(0) @Max(500_000_000) employerContribution!: number;
}
export class ActiveInput { @IsBoolean() active!: boolean; }
export class AssignmentInput {
  @IsUUID() employeeId!: string;
  @IsUUID() structureId!: string;
  @IsDateString({ strict: true }) @Matches(day) from!: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(day) to?: string;
}
export class PeriodInput {
  @IsInt() @Min(2000) @Max(9998) year!: number;
  @IsInt() @Min(1) @Max(12) month!: number;
  @IsBoolean() basicBasis!: boolean;
}
export class PayrollReasonInput {
  @trim @IsString() @IsNotEmpty() @MaxLength(500) reason!: string;
}
export class AdjustmentInput extends PayrollReasonInput {
  @IsInt() @Min(-500_000_000) @Max(500_000_000) amount!: number;
  @IsOptional() @IsUUID() priorRecordId?: string;
}
export class ReversalInput extends PayrollReasonInput {
  @IsUUID() priorRecordId!: string;
}
