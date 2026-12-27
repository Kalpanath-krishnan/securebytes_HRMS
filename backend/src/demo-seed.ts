import { PrismaService } from './prisma.service';
import { settings } from './config';
import { hashPassword } from './password';

const companies = [
  { id: 'd3000000-0000-4000-8000-000000000001', name: 'Northstar Demo', slug: 'northstar' },
  { id: 'd3000000-0000-4000-8000-000000000002', name: 'Harbor Demo', slug: 'harbor' },
] as const;

async function seed() {
  if (process.env.NODE_ENV !== 'development') throw new Error('Development only');
  settings();
  const password = process.env.DEMO_PASSWORD;
  if (!password || password.length < 16 || password.length > 256)
    throw new Error('Invalid demo password');

  const db = new PrismaService();
  try {
    for (const { id: companyId, name, slug } of companies) {
      const created = await db.$transaction(async tx => {
        if (await tx.company.findUnique({ where: { id: companyId }, select: { id: true } })) return false;
        await tx.company.create({ data: { id: companyId, name } });
        const main = await tx.branch.create({ data: { companyId, name: 'Main office' } });
        const regional = await tx.branch.create({ data: { companyId, name: 'Regional office' } });
        const people = await tx.department.create({ data: { companyId, name: 'People' } });
        const operations = await tx.department.create({ data: { companyId, name: 'Operations' } });
        const lead = await tx.designation.create({ data: { companyId, name: 'Team Lead' } });
        const associate = await tx.designation.create({ data: { companyId, name: 'Associate' } });
        const entries = [
          { login: 'admin', role: 'Company Admin', firstName: 'Avery', lastName: 'Demo' },
          { login: 'hr', role: 'HR', firstName: 'Casey', lastName: 'Demo' },
          { login: 'manager', role: 'Manager', firstName: 'Jordan', lastName: 'Demo' },
          { login: 'employee', role: 'Employee', firstName: 'Riley', lastName: 'Demo' },
          { login: 'former', role: null, firstName: 'Morgan', lastName: 'Demo' },
        ];
        let managerId: string | undefined;
        let actorId: string | undefined;
        for (const [index, entry] of entries.entries()) {
          const email = entry.login + '@' + slug + '.example.invalid';
          const assignment = {
            branchId: index % 2 ? regional.id : main.id,
            departmentId: index < 2 ? people.id : operations.id,
            designationId: index === 2 ? lead.id : associate.id,
            managerId: index > 2 ? managerId ?? null : null,
            active: entry.role !== null,
            employmentType: index === 4 ? 'Contract' : 'Full time',
          };
          const employee = await tx.employee.create({ data: {
            companyId, employeeNumber: 'DEMO-' + (index + 1),
            firstName: entry.firstName, lastName: entry.lastName,
            name: entry.firstName + ' ' + entry.lastName,
            workEmail: email, joiningDate: new Date('2025-01-06'), ...assignment,
          } });
          if (entry.role) {
            const role = await tx.role.create({ data: { companyId, name: entry.role } });
            const account = await tx.user.create({ data: {
              companyId, email, roleId: role.id, employeeId: employee.id,
              passwordHash: await hashPassword(password),
            } });
            actorId ??= account.id;
          }
          if (index === 2) managerId = employee.id;
          if (actorId) await tx.employeeAssignmentHistory.create({ data: {
            companyId, employeeId: employee.id, actorId, current: assignment,
          } });
        }
        return true;
      }, { timeout: 20_000 });
      console.log(name + (created ? ': created' : ': already exists; unchanged'));
    }
  } finally {
    await db.$disconnect();
  }
}

seed().catch(() => {
  console.error('Demo seed failed. Check development mode, demo password and database migrations.');
  process.exitCode = 1;
});
