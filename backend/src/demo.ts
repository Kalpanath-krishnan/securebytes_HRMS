import { PrismaService } from './prisma.service';
import { settings } from './config';
import { hashPassword } from './password';

async function provision() {
  if (process.env.NODE_ENV !== 'development') throw new Error();
  const { companyId } = settings();
  const password = process.env.DEMO_PASSWORD;
  const role = process.env.DEMO_ROLE ?? 'Employee';
  if (!password || password.length < 16 || password.length > 256) throw new Error();
  if (role !== 'Employee' && role !== 'Company Admin') throw new Error();
  const db = new PrismaService();
  try {
    // Nested create only: never add an account to an existing company.
    await db.company.create({ data: {
      id: companyId, name: 'Demo Company',
      roles: { create: { name: role, users: { create: {
        email: 'employee@example.invalid', passwordHash: await hashPassword(password)
      } } } }
    } });
  } finally { await db.$disconnect(); }
}
provision().catch((error) => {
  console.error('Demo creation failed:', error);
  process.exitCode = 1;
});
