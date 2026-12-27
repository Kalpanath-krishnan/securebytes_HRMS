import { Injectable, NotFoundException } from '@nestjs/common';
import type { AuthIdentity } from '../../../shared/api-contracts';
import { requireRole, write } from '../directory/scope';
import type { AttendanceImportResult } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import type { PageQuery } from './dto';
import { parseImport, type ImportedPunch } from './import-csv';
import { approvedPunches, dateLabel, effectivePunches, shiftDate, type Schedule } from './policy';

const batchSelect = { id: true, source: true, rowCount: true, rejected: true, createdAt: true } as const;
const detailSelect = { ...batchSelect, rows: { orderBy: { rowNumber: 'asc' as const },
  select: { employeeNumber: true, rowNumber: true, workDate: true, checkIn: true, checkOut: true, result: true },
} } as const;
const dayKey = (employeeId: string, workDate: Date) => employeeId + ':' + dateLabel(workDate);
const punchKey = (employeeId: string, row: Pick<ImportedPunch, 'workDate' | 'checkIn' | 'checkOut'>) =>
  dayKey(employeeId, row.workDate) + ':' + +row.checkIn + ':' + +row.checkOut;
const matches = (row: ImportedPunch, checkIn: Date | null, checkOut: Date | null) =>
  checkIn?.getTime() === +row.checkIn && checkOut?.getTime() === +row.checkOut;

@Injectable()
export class AttendanceImportService {
  constructor(private readonly db: PrismaService) {}

  stage(user: AuthIdentity, source: string, file: Uint8Array) {
    requireRole(user, 'Company Admin', 'HR');
    const parsed = parseImport(file, new Date());
    const companyId = user.companyId;
    return write(this.db, async tx => {
      const employees = await tx.employee.findMany({
        where: { companyId, employeeNumber: { in: [...new Set(parsed.rows.map(row => row.employeeNumber))] } },
        select: { id: true, employeeNumber: true, joiningDate: true },
      });
      const byNumber = new Map(employees.map(employee => [employee.employeeNumber, employee]));
      const latestDate = new Date(Math.max(0, ...parsed.rows.map(row => +row.workDate)));
      const assignments = await tx.shiftAssignment.findMany({
        where: { companyId, employeeId: { in: employees.map(employee => employee.id) }, effectiveFrom: { lte: latestDate } },
        orderBy: { effectiveFrom: 'desc' },
        select: { employeeId: true, effectiveFrom: true, schedule: true },
      });
      const valid: (ImportedPunch & { employeeId: string })[] = [];
      const used = new Set<string>();
      for (const row of parsed.rows) {
        const employee = byNumber.get(row.employeeNumber);
        if (!employee || (employee.joiningDate && employee.joiningDate > row.workDate)) {
          parsed.rejected.push({ rowNumber: row.rowNumber, code: 'EMPLOYEE_UNAVAILABLE' });
          continue;
        }
        const assignment = assignments.find(candidate => candidate.employeeId === employee.id && candidate.effectiveFrom <= row.workDate);
        if (!assignment || +shiftDate(row.checkIn, assignment.schedule as Schedule) !== +row.workDate) {
          parsed.rejected.push({ rowNumber: row.rowNumber, code: 'WORK_DATE_OR_SHIFT_MISMATCH' });
          continue;
        }
        const key = dayKey(employee.id, row.workDate);
        if (used.has(key)) {
          parsed.rejected.push({ rowNumber: row.rowNumber, code: 'DUPLICATE_EMPLOYEE_DATE' });
          continue;
        }
        used.add(key);
        valid.push({ ...row, employeeId: employee.id });
      }
      const existing = valid.length ? await tx.attendanceImportRow.findMany({
        where: { companyId, OR: valid.map(({ employeeId, workDate, checkIn, checkOut }) =>
          ({ employeeId, workDate, checkIn, checkOut })) },
        select: { employeeId: true, workDate: true, checkIn: true, checkOut: true },
      }) : [];
      const seen = new Set(existing.map(row => punchKey(row.employeeId, row)));
      const unstaged = valid.filter(row => {
        if (!seen.has(punchKey(row.employeeId, row))) return true;
        parsed.rejected.push({ rowNumber: row.rowNumber, code: 'ALREADY_STAGED' });
        return false;
      });
      const attendance = unstaged.length ? await tx.attendanceRecord.findMany({
        where: { companyId, OR: unstaged.map(row => ({ employeeId: row.employeeId, date: row.workDate })) },
        select: { employeeId: true, date: true, originalIn: true, originalOut: true,
          corrections: { ...approvedPunches, select: { requestedIn: true, requestedOut: true } } },
      }) : [];
      const authoritative = new Map(attendance.map(row => [dayKey(row.employeeId, row.date), row]));
      const staged = unstaged.map(row => {
        const observed = authoritative.get(dayKey(row.employeeId, row.workDate));
        let result: AttendanceImportResult = 'NO_RECORD';
        if (observed) {
          const effective = effectivePunches(observed);
          if (matches(row, observed.originalIn, observed.originalOut)) result = 'MATCHED_ORIGINAL';
          else if (matches(row, effective.checkIn, effective.checkOut)) result = 'MATCHED_EFFECTIVE';
          else if (effective.checkIn || effective.checkOut) result = 'CONFLICT';
        }
        return { ...row, result };
      });
      return tx.attendanceImportBatch.create({
        data: { companyId, source, createdBy: user.id, rowCount: parsed.rowCount,
          rejected: parsed.rejected.sort((a, b) => a.rowNumber - b.rowNumber),
          rows: { createMany: { data: staged } } },
        select: detailSelect,
      });
    });
  }

  async list(user: AuthIdentity, query: PageQuery) {
    requireRole(user, 'Company Admin', 'HR');
    const where = { companyId: user.companyId };
    const [data, totalItems] = await this.db.$transaction([
      this.db.attendanceImportBatch.findMany({
        where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize, take: query.pageSize,
        select: { id: true, source: true, rowCount: true, createdAt: true, _count: { select: { rows: true } } },
      }),
      this.db.attendanceImportBatch.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { data, pagination: { page: query.page, pageSize: query.pageSize, totalItems,
      totalPages: Math.ceil(totalItems / query.pageSize) } };
  }

  async detail(user: AuthIdentity, id: string) {
    requireRole(user, 'Company Admin', 'HR');
    const batch = await this.db.attendanceImportBatch.findUnique({
      where: { companyId_id: { companyId: user.companyId, id } },
      select: detailSelect,
    });
    if (!batch) throw new NotFoundException();
    return batch;
  }
}
