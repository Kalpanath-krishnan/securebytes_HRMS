import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthIdentity } from '../../../shared/api-contracts';
import { requireRole, write } from '../directory/scope';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import type { DecisionInput, PhoneInput, PhoneQueue, SelfQuery, UploadInput } from './dto';
import { documentMediaType } from './files';

const admins = ['HR', 'Company Admin'];
const person = { id: true, name: true, employeeNumber: true } as const;
const metadata = {
  id: true, title: true, mediaType: true, size: true, employeeVisible: true, createdAt: true,
  archivedAt: true, employee: { select: person },
} satisfies Prisma.EmployeeDocumentSelect;
const phoneFields = {
  id: true, previousPhone: true, requestedPhone: true, reason: true, status: true, requestedAt: true,
  decidedAt: true, decisionReason: true, employee: { select: person },
} satisfies Prisma.PhoneChangeRequestSelect;
function window(query: SelfQuery) {
  return { skip: (query.page - 1) * query.pageSize, take: query.pageSize };
}
function page<T>(data: T[], totalItems: number, { page, pageSize }: SelfQuery) {
  return { data, pagination: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) } };
}
function employeeScope(user: AuthIdentity, id?: string): Prisma.EmployeeWhereInput {
  requireRole(user, 'Employee', ...admins);
  return { companyId: user.companyId, id, ...(user.role.name === 'Employee' && { user: { id: user.id } }) };
}
function documentScope(user: AuthIdentity): Prisma.EmployeeDocumentWhereInput {
  return { companyId: user.companyId, employee: employeeScope(user),
    ...(user.role.name === 'Employee' && { employeeVisible: true, archivedAt: null }) };
}

@Injectable()
export class SelfService {
  constructor(private readonly db: PrismaService) {}

  async documents(user: AuthIdentity, query: SelfQuery) {
    const where = { ...documentScope(user), employee: employeeScope(user, query.employeeId) };
    const [items, total] = await this.db.$transaction([
      this.db.employeeDocument.findMany({ where, select: metadata, ...window(query),
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] }),
      this.db.employeeDocument.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return page(items, total, query);
  }

  upload(user: AuthIdentity, employeeId: string, input: UploadInput, content: Uint8Array) {
    requireRole(user, ...admins);
    const mediaType = documentMediaType(content);
    if (!mediaType) throw new BadRequestException();
    return write(this.db, async tx => {
      const companyId = user.companyId;
      if (!await tx.employee.findFirst({ where: employeeScope(user, employeeId), select: { id: true } }))
        throw new NotFoundException();
      const document = await tx.employeeDocument.create({
        data: { companyId, employeeId, title: input.title, mediaType, size: content.byteLength,
          content: new Uint8Array(content), employeeVisible: input.employeeVisible === 'true' }, select: metadata,
      });
      await tx.employeeDocumentEvent.create({
        data: { companyId, documentId: document.id, actorId: user.id, action: 'UPLOADED' },
      });
      return document;
    });
  }

  download(user: AuthIdentity, id: string) {
    return write(this.db, async tx => {
      const doc = await tx.employeeDocument.findFirst({
        where: { ...documentScope(user), id }, select: { content: true, mediaType: true },
      });
      if (!doc) throw new NotFoundException();
      await tx.employeeDocumentEvent.create({
        data: { companyId: user.companyId, documentId: id, actorId: user.id, action: 'DOWNLOADED' },
      });
      return doc;
    });
  }

  archive(user: AuthIdentity, id: string, reason: string) {
    requireRole(user, ...admins);
    return write(this.db, async tx => {
      const companyId = user.companyId;
      const where = { companyId_id: { companyId, id } };
      const record = await tx.employeeDocument.findUnique({ where, select: { archivedAt: true } });
      if (!record) throw new NotFoundException();
      if (record.archivedAt) throw new ConflictException();
      const archived = await tx.employeeDocument.update({ where: { ...where, archivedAt: null },
        data: { archivedAt: new Date() }, select: metadata });
      await tx.employeeDocumentEvent.create({ data: { companyId, documentId: id, actorId: user.id, action: 'ARCHIVED', reason } });
      return archived;
    });
  }

  async documentEvents(user: AuthIdentity, documentId: string, query: SelfQuery) {
    requireRole(user, ...admins);
    const companyId = user.companyId;
    if (!await this.db.employeeDocument.findUnique({ where: { companyId_id: { companyId, id: documentId } },
      select: { id: true } })) throw new NotFoundException();
    const where = { companyId, documentId };
    const [events, total] = await this.db.$transaction([
      this.db.employeeDocumentEvent.findMany({ where, ...window(query),
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: { id: true, actorId: true, action: true, reason: true, createdAt: true } }),
      this.db.employeeDocumentEvent.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    const actors = await this.db.user.findMany({ where: { companyId, id: { in: events.map(event => event.actorId) } },
      select: { id: true, email: true } });
    const names = new Map(actors.map(actor => [actor.id, actor.email]));
    return page(events.map(({ actorId, ...event }) => ({ ...event, actor: names.get(actorId) ?? null })), total, query);
  }

  async phones(user: AuthIdentity, query: PhoneQueue) {
    const where = { companyId: user.companyId, employee: employeeScope(user, query.employeeId), status: query.status };
    const [items, total] = await this.db.$transaction([
      this.db.phoneChangeRequest.findMany({ where, select: phoneFields, ...window(query),
        orderBy: [{ requestedAt: 'desc' }, { id: 'asc' }] }),
      this.db.phoneChangeRequest.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return page(items, total, query);
  }

  requestPhone(user: AuthIdentity, input: PhoneInput) {
    requireRole(user, 'Employee');
    return write(this.db, async tx => {
      const employee = await tx.employee.findFirst({ where: { ...employeeScope(user), active: true },
        select: { id: true, phone: true } });
      if (!employee) throw new NotFoundException();
      if (employee.phone === input.phone) throw new BadRequestException();
      return tx.phoneChangeRequest.create({ data: { companyId: user.companyId, employeeId: employee.id,
        previousPhone: employee.phone, requestedPhone: input.phone, reason: input.reason, requestedBy: user.id },
      select: phoneFields });
    });
  }

  reviewPhone(user: AuthIdentity, id: string, input: DecisionInput) {
    requireRole(user, ...admins);
    return write(this.db, async tx => {
      const companyId = user.companyId;
      const where = { id, companyId };
      const request = await tx.phoneChangeRequest.findFirst({ where,
        include: { employee: { select: { phone: true, active: true, user: { select: { id: true } } } } } });
      if (!request) throw new NotFoundException();
      if (request.requestedBy === user.id || request.employee.user?.id === user.id) throw new ForbiddenException();
      if (request.status !== 'PENDING') throw new ConflictException();
      if (input.decision === 'APPROVED') {
        if (!request.employee.active || request.previousPhone !== request.employee.phone) throw new ConflictException();
        const result = await tx.employee.updateMany({
          where: { companyId, id: request.employeeId, phone: request.previousPhone, active: true },
          data: { phone: request.requestedPhone },
        });
        if (result.count !== 1) throw new ConflictException();
      }
      return tx.phoneChangeRequest.update({ where: { ...where, status: 'PENDING' },
        data: { status: input.decision, pendingKey: null, decidedAt: new Date(), decidedBy: user.id, decisionReason: input.reason },
        select: phoneFields });
    });
  }
}
