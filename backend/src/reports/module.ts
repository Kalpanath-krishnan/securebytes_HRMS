import { Controller, Get, Module, NotFoundException, Param, Query, Req, SetMetadata, StreamableFile } from '@nestjs/common';
import { AuthModule, type SessionRequest } from '../auth.module';
import { catalog, type ReportId } from './catalog';
import { csv } from './metrics';
import { ReportQuery } from './query';
import { ReportsService } from './service';
import { PrismaService } from '../prisma.service';

function reportId(value: string): ReportId {
  if (!Object.hasOwn(catalog, value)) throw new NotFoundException();
  return value as ReportId;
}

@Controller('reports')
@SetMetadata('access', 'directory')
class ReportsController {
  constructor(private readonly reports: ReportsService, private readonly db: PrismaService) {}

  @Get('options')
  async options(@Req() { user }: SessionRequest) {
    return { data: await this.reports.options(user) };
  }

  @Get('dashboard')
  async dashboard(@Req() { user }: SessionRequest, @Query() query: ReportQuery) {
    return { data: await this.reports.dashboard(user, query) };
  }

  @Get(':id/export')
  export(@Req() { user }: SessionRequest, @Param('id') value: string, @Query() query: ReportQuery) {
    return this.exportFile(user, value, query, false);
  }

  @Get(':id/export/excel')
  exportExcel(@Req() { user }: SessionRequest, @Param('id') value: string, @Query() query: ReportQuery) {
    return this.exportFile(user, value, query, true);
  }

  private async exportFile(user: SessionRequest['user'], value: string, query: ReportQuery, excel: boolean) {
    const id = reportId(value);
    const { columns, data } = await this.reports.report(user, id, query, true);
    const contents = Buffer.from((excel ? '\uFEFF' : '') + csv(columns, data));
    await this.db.securityEvent.create({ data: { companyId: user.companyId, actorId: user.id,
      action: 'REPORT_EXPORTED', resource: id } });
    return new StreamableFile(contents, {
      type: 'text/csv; charset=utf-8', disposition: `attachment; filename="${id}${excel ? '-excel' : ''}.csv"`,
    });
  }

  @Get(':id')
  report(@Req() { user }: SessionRequest, @Param('id') id: string, @Query() query: ReportQuery) {
    return this.reports.report(user, reportId(id), query);
  }
}

@Module({ imports: [AuthModule], providers: [ReportsService], controllers: [ReportsController] })
export class ReportsModule {}
