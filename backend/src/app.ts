import { ValidationPipe } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import type { ServerResponse } from 'node:http';
import { AuthModule } from './auth.module';
import { Module } from '@nestjs/common';
import { OrganizationModule } from './directory/organization';
import { EmployeesModule } from './directory/employees';
import { AttendanceModule } from './attendance/attendance';
import { ShiftModule } from './attendance/shifts';
import { LeaveModule } from './leave/module';
import { PayrollModule } from './payroll/module';
import { ReportsModule } from './reports/module';
import { SelfServiceModule } from './self-service/module';
import { AccessOverviewModule } from './access-overview/module';
import { AnnouncementsModule } from './announcements/module';
import { InvalidInput, SafeErrors } from './api-errors';

@Module({ imports: [AuthModule, OrganizationModule, EmployeesModule, AttendanceModule, ShiftModule, LeaveModule,
  PayrollModule, ReportsModule, SelfServiceModule, AccessOverviewModule, AnnouncementsModule] })
class AppModule {}

export async function createApp() {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true, forbidNonWhitelisted: true, transform: true,
    validationError: { target: false, value: false },
    exceptionFactory: errors => new InvalidInput(errors),
  }));
  app.useGlobalFilters(new SafeErrors());
  app.use((_req: unknown, res: ServerResponse, next: () => void) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Request-ID', randomUUID());
    next();
  });
  return app;
}
