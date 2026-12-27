import type { Prisma } from '../generated/prisma/client';

export async function holidayDates(tx: Prisma.TransactionClient, companyId: string, branches: string[], start: Date, end: Date) {
  const date = { gte: start, lte: end };
  const company = await tx.holiday.findMany({
    where: { companyId, date, active: true }, select: { date: true, name: true },
  });
  const branch = await tx.branchWorkDate.findMany({
    where: { companyId, branchId: { in: branches }, date },
    orderBy: [{ revision: 'desc' }, { id: 'asc' }], distinct: ['branchId', 'date'],
    select: { date: true, reason: true, kind: true, branchId: true },
  });
  return [...company.map(item => ({ date: item.date, name: item.name, branchId: null })),
    ...branch.filter(item => item.kind === 'HOLIDAY').map(item => ({ date: item.date, name: item.reason, branchId: item.branchId }))];
}
