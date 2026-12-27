import { Injectable } from '@nestjs/common';
import type { AuthIdentity } from '../../../shared/api-contracts';
import { requireRole } from '../directory/scope';
import { PrismaService } from '../prisma.service';

const limit = 25;

@Injectable()
export class ApprovalActivity {
  constructor(private readonly db: PrismaService) {}

  async recent(user: AuthIdentity) {
    requireRole(user, 'Employee');
    const companyId = user.companyId;
    const employee = { companyId, user: { id: user.id } };
    const terminal = { in: ['APPROVED', 'REJECTED'] as ('APPROVED' | 'REJECTED')[] };
    const select = { id: true, status: true, decidedAt: true } as const;
    const orderBy = [{ decidedAt: 'desc' as const }, { id: 'desc' as const }];
    const [leave, corrections, phones, profiles] = await Promise.all([
      this.db.leaveEvent.findMany({
        where: { companyId, request: { companyId, employee }, toStatus: { in: ['PENDING_HR', 'APPROVED', 'REJECTED', 'CANCELLED'] } },
        select: { id: true, requestId: true, toStatus: true, createdAt: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit,
      }),
      this.db.attendanceCorrection.findMany({
        where: { companyId, record: { companyId, employee }, status: terminal, decidedAt: { not: null } },
        select, orderBy, take: limit,
      }),
      this.db.phoneChangeRequest.findMany({ where: { companyId, employee, status: terminal, decidedAt: { not: null } },
        select, orderBy, take: limit }),
      this.db.profileChangeRequest.findMany({ where: { companyId, employee, status: terminal, decidedAt: { not: null } },
        select, orderBy, take: limit }),
    ]);
    function decisions(kind: 'ATTENDANCE' | 'PHONE' | 'PROFILE', rows: typeof phones) {
      return rows.flatMap(row => row.decidedAt ? [{
        id: row.id, kind, status: row.status, at: row.decidedAt, requestId: row.id,
      }] : []);
    }
    return [
      ...leave.map(row => ({ id: row.id, kind: 'LEAVE' as const, status: row.toStatus, at: row.createdAt, requestId: row.requestId })),
      ...decisions('ATTENDANCE', corrections), ...decisions('PHONE', phones), ...decisions('PROFILE', profiles),
    ].sort((a, b) => +b.at - +a.at || b.id.localeCompare(a.id)).slice(0, limit);
  }
}
