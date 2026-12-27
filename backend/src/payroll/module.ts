import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Post, Put, Req, SetMetadata, StreamableFile } from '@nestjs/common';
import { AuthModule, type SessionRequest } from '../auth.module';
import { ActiveInput, AdjustmentInput, AssignmentInput, PayrollReasonInput, PeriodInput, ReversalInput, StructureInput } from './dto';
import { payslipPdf } from './pdf';
import { PayrollService } from './service';
import { PrismaService } from '../prisma.service';

@Controller('payroll')
@SetMetadata('access', 'directory')
class PayrollController {
  constructor(private readonly service: PayrollService, private readonly db: PrismaService) {}

  @Get('structures')
  async structures(@Req() { user }: SessionRequest) { return { data: await this.service.structures(user) }; }
  @Post('structures')
  async structure(@Req() { user }: SessionRequest, @Body() body: StructureInput) {
    return { data: await this.service.structure(user, body) };
  }
  @Put('structures/:id/active')
  async active(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: ActiveInput) {
    return { data: await this.service.activate(user, id, body.active) };
  }
  @Get('assignments')
  async assignments(@Req() { user }: SessionRequest) { return { data: await this.service.assignments(user) }; }
  @Post('assignments')
  async assign(@Req() { user }: SessionRequest, @Body() body: AssignmentInput) {
    return { data: await this.service.assign(user, body) };
  }
  @Get('periods')
  async periods(@Req() { user }: SessionRequest) { return { data: await this.service.periods(user) }; }
  @Post('periods')
  async create(@Req() { user }: SessionRequest, @Body() body: PeriodInput) {
    return { data: await this.service.create(user, body) };
  }
  @Get('periods/:id')
  async register(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.service.register(user, id) };
  }
  @Get('periods/:id/bank-preparation.csv')
  async bankPreparation(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string) {
    const output = await this.service.bankPreparation(user, id);
    return new StreamableFile(Buffer.from(output.csv, 'utf8'), { type: 'text/csv; charset=utf-8',
      disposition: `attachment; filename="payroll-${output.month}-bank-preparation.csv"` });
  }
  @Post('periods/:id/generate')
  async generate(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.service.generate(user, id) };
  }
  @Get('periods/:id/preview')
  async preview(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.service.preview(user, id) };
  }
  @Post('periods/:id/review')
  async review(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.service.transition(user, id, 'REVIEWED') };
  }
  @Post('periods/:id/approve')
  async approve(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.service.transition(user, id, 'APPROVED') };
  }
  @Post('periods/:id/lock')
  async lock(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.service.transition(user, id, 'LOCKED') };
  }
  @Put('periods/:id/records/:recordId/adjustment')
  async adjust(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string,
    @Param('recordId', ParseUUIDPipe) recordId: string, @Body() body: AdjustmentInput) {
    return { data: await this.service.adjust(user, id, recordId, body) };
  }
  @Post('periods/:id/records/:recordId/adjustment-reversal')
  async reverse(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string,
    @Param('recordId', ParseUUIDPipe) recordId: string, @Body() body: ReversalInput) {
    return { data: await this.service.reverseAdjustment(user, id, recordId, body) };
  }
  @Post('periods/:id/records/:recordId/adjustment-reversal/cancel')
  async removeReversal(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string,
    @Param('recordId', ParseUUIDPipe) recordId: string, @Body() body: PayrollReasonInput) {
    return { data: await this.service.removeReversal(user, id, recordId, body.reason) };
  }
  @Get('payslips')
  async payslips(@Req() { user }: SessionRequest) { return { data: await this.service.payslips(user) }; }
  @Get('payslips/:id')
  async payslip(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.service.payslip(user, id) };
  }
  @Get('payslips/:id/pdf')
  async download(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string) {
    const slip = await this.service.payslip(user, id);
    const contents = payslipPdf(slip);
    await this.db.securityEvent.create({ data: { companyId: user.companyId, actorId: user.id,
      action: 'PAYSLIP_DOWNLOADED', resource: 'payslips', targetId: id } });
    return new StreamableFile(contents, { type: 'application/pdf', disposition: 'attachment; filename="payslip.pdf"' });
  }
}

@Module({ imports: [AuthModule], controllers: [PayrollController], providers: [PayrollService] })
export class PayrollModule {}
