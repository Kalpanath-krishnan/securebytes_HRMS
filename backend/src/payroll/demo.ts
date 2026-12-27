import { settings } from '../config';
import { hashPassword } from '../password';
import { PrismaService } from '../prisma.service';
import { dateValue, monthBounds } from './calculation';

async function seed() {
  if (process.env.NODE_ENV !== 'development') throw new Error();
  const { companyId } = settings();
  if (companyId !== 'd3000000-0000-4000-8000-000000000001') throw new Error();
  const password = process.env.DEMO_FINANCE_PASSWORD;
  if (!password || password.length < 16 || password.length > 256) throw new Error();
  const db = new PrismaService();
  try {
    const email = 'finance@northstar.example.invalid';
    const passwordHash = await hashPassword(password);
    await db.$transaction(async tx => {
      const admin = await tx.user.findUniqueOrThrow({
        where: { companyId_email: { companyId, email: 'admin@northstar.example.invalid' } },
        select: { id: true },
      });
      const structureFrom = dateValue('2025-01-01');
      const name = 'Synthetic monthly salary';
      const structure = await tx.salaryStructure.upsert({
        where: { companyId_name_effectiveFrom: { companyId, name, effectiveFrom: structureFrom } },
        create: { companyId, name, effectiveFrom: structureFrom, basic: 3_000_000, hra: 1_000_000,
          otherEarnings: 500_000, fixedDeductions: 150_000, employerContribution: 100_000 },
        update: {},
      });
      const employees = await tx.employee.findMany({
        where: { companyId, active: true, employeeNumber: { in: ['DEMO-1', 'DEMO-2', 'DEMO-3', 'DEMO-4'] } },
        select: { id: true },
      });
      if (employees.length !== 4) throw new Error();
      for (const employee of employees) {
        if (await tx.salaryAssignment.findFirst({ where: { companyId, employeeId: employee.id } })) continue;
        await tx.salaryAssignment.create({ data: { companyId, employeeId: employee.id, structureId: structure.id,
          from: structureFrom, assignedBy: admin.id } });
      }
      if (!await tx.user.findUnique({ where: { companyId_email: { companyId, email } } })) {
        const role = await tx.role.upsert({
          where: { companyId_name: { companyId, name: 'Finance' } }, create: { companyId, name: 'Finance' }, update: {},
        });
        await tx.user.create({ data: { companyId, email, roleId: role.id, passwordHash } });
      }
      const year = 2025, month = 2;
      if (!await tx.payrollPeriod.findUnique({ where: { companyId_year_month: { companyId, year, month } } })) {
        const period = await tx.payrollPeriod.create({ data: {
          companyId, year, month, ...monthBounds(year, month), basicBasis: false, createdBy: admin.id,
        } });
        await tx.payrollEvent.create({ data: { companyId, periodId: period.id, actorId: admin.id, action: 'CREATED' } });
      }
    }, { isolationLevel: 'Serializable' });
    console.log('Northstar payroll demo ready. Existing accounts and payroll data were preserved.');
  } finally {
    await db.$disconnect();
  }
}

seed().catch(() => {
  console.error('Payroll demo seed failed. Check development mode, Northstar configuration, directory seed, migrations, and demo Finance password.');
  process.exitCode = 1;
});
