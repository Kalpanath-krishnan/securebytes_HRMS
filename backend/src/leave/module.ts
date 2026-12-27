import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Post, Put, Query, Req, SetMetadata } from '@nestjs/common';
import { AuthModule, type SessionRequest } from '../auth.module';
import { LeaveConfig } from './config';
import { ApplyInput, BranchPolicyInput, CreateType, DateQuery, DecisionInput, HolidayInput, LabelInput, LedgerInput,
  LedgerQuery, PageQuery, PolicyInput, PreviewInput, ReasonInput, RequestQuery, TypeQuery } from './dto';
import { LeaveService } from './service';

@Controller('leave')
@SetMetadata('access', 'directory')
class LeaveController {
  constructor(private readonly leave: LeaveService, private readonly config: LeaveConfig) {}

  @Get('types')
  types(@Req() { user }: SessionRequest, @Query() query: TypeQuery) { return this.config.types(user, query); }

  @Post('types')
  async createType(@Req() { user }: SessionRequest, @Body() input: CreateType) {
    return { data: await this.config.createType(user, input) };
  }

  @Put('types/:id')
  async editType(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string, @Body() input: LabelInput) {
    return { data: await this.config.editType(user, input, id) };
  }

  @Get('types/:id/policies')
  policies(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string, @Query() query: PageQuery) {
    return this.config.policies(user, id, query);
  }

  @Post('types/:id/policies')
  async addPolicy(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string, @Body() input: PolicyInput) {
    return { data: await this.config.addPolicy(user, id, input) };
  }

  @Get('types/:id/branch-policies')
  branchPolicies(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string, @Query() query: PageQuery) {
    return this.config.branchPolicies(user, id, query);
  }

  @Post('types/:id/branch-policies')
  async assignBranch(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string, @Body() input: BranchPolicyInput) {
    return { data: await this.config.assignBranch(user, id, input) };
  }

  @Get('balances/me')
  async ownBalances(@Req() { user }: SessionRequest) {
    return { data: await this.leave.balances(user) };
  }

  @Get('balances/me/ledger')
  ownLedger(@Req() { user }: SessionRequest, @Query() query: LedgerQuery) {
    return this.leave.ledger(user, query);
  }

  @Get('balances/:employeeId')
  async balances(@Req() { user }: SessionRequest, @Param('employeeId', ParseUUIDPipe) id: string) {
    return { data: await this.leave.balances(user, id) };
  }

  @Get('balances/:employeeId/ledger')
  ledger(@Req() { user }: SessionRequest, @Param('employeeId', ParseUUIDPipe) id: string, @Query() query: LedgerQuery) {
    return this.leave.ledger(user, query, id);
  }

  @Post('balances/:employeeId/ledger')
  async adjust(@Req() { user }: SessionRequest, @Param('employeeId', ParseUUIDPipe) id: string, @Body() input: LedgerInput) {
    return { data: await this.leave.adjust(user, id, input) };
  }

  @Get('applications')
  list(@Req() { user }: SessionRequest, @Query() query: RequestQuery) { return this.leave.list(user, query); }

  @Get('preview')
  async preview(@Req() { user }: SessionRequest, @Query() query: PreviewInput) {
    return { data: await this.leave.preview(user, query) };
  }

  @Get('calendar')
  async calendar(@Req() { user }: SessionRequest, @Query() query: DateQuery) {
    return { data: await this.leave.calendar(user, query) };
  }

  @Get('applications/pending')
  pending(@Req() { user }: SessionRequest, @Query() query: RequestQuery) {
    return this.leave.list(user, query, true);
  }

  @Get('applications/:id')
  async detail(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.leave.detail(user, id) };
  }

  @Post('applications')
  async apply(@Req() { user }: SessionRequest, @Body() input: ApplyInput) {
    return { data: await this.leave.apply(user, input) };
  }

  @Post('applications/:id/decision')
  async decide(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string, @Body() input: DecisionInput) {
    return { data: await this.leave.decide(user, id, input) };
  }

  @Post('applications/:id/cancel')
  async cancel(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string, @Body() input: ReasonInput) {
    return { data: await this.leave.cancel(user, id, input.reason) };
  }

  @Get('holidays')
  holidays(@Req() { user }: SessionRequest, @Query() query: DateQuery) { return this.config.holidays(user, query); }

  @Post('holidays')
  async createHoliday(@Req() { user }: SessionRequest, @Body() input: HolidayInput) {
    return { data: await this.config.saveHoliday(user, input) };
  }

  @Put('holidays/:id')
  async editHoliday(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string, @Body() input: HolidayInput) {
    return { data: await this.config.saveHoliday(user, input, id) };
  }

  @Get('handoff/unpaid')
  handoff(@Req() { user }: SessionRequest, @Query() query: DateQuery) { return this.leave.unpaid(user, query); }
}

@Module({ imports: [AuthModule], controllers: [LeaveController], providers: [LeaveConfig, LeaveService] })
export class LeaveModule {}
