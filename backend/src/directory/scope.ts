import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { AuthIdentity } from '../../../shared/api-contracts';
import { Prisma } from '../generated/prisma/client';
import type { PrismaService } from '../prisma.service';

export function requireRole(user: AuthIdentity, ...roles: string[]) {
  if (!roles.includes(user.role.name)) throw new ForbiddenException();
}

export async function write<T>(db: PrismaService, operation: (tx: Prisma.TransactionClient) => Promise<T>) {
  try {
    return await db.$transaction(operation, { isolationLevel: 'Serializable' });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') throw new NotFoundException();
      if (['P2002', 'P2003', 'P2034'].includes(error.code)) throw new ConflictException();
    }
    throw error;
  }
}
