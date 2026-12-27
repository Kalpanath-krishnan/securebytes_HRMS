import {
  BadRequestException, Body, CanActivate, Controller, ExecutionContext, Get, Header, Injectable,
  Module, Param, ParseUUIDPipe, Post, Query, Req, SetMetadata, StreamableFile, UploadedFile,
  UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthModule, type SessionRequest } from '../auth.module';
import { requireRole } from '../directory/scope';
import { DecisionInput, PhoneInput, PhoneQueue, ProfileChangeInput, ReasonInput, SelfQuery, UploadInput } from './dto';
import { documentExtension, documentLimit } from './files';
import { SelfService } from './service';
import { ProfileChanges } from './profile-changes';
import { ApprovalActivity } from './approval-activity';

@Injectable()
class UploadRole implements CanActivate {
  canActivate(context: ExecutionContext) {
    requireRole(context.switchToHttp().getRequest<SessionRequest>().user, 'HR', 'Company Admin');
    return true;
  }
}

@Controller('self-service')
@SetMetadata('access', 'directory')
class SelfServiceController {
  constructor(private readonly service: SelfService, private readonly profiles: ProfileChanges,
    private readonly activity: ApprovalActivity) {}

  @Get('documents')
  documents(@Req() { user }: SessionRequest, @Query() query: SelfQuery) {
    return this.service.documents(user, query);
  }

  @Post('employees/:id/documents')
  @UseGuards(UploadRole)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: documentLimit + 1, files: 1, fields: 2, parts: 4, fieldSize: 512 } }))
  async upload(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string,
    @Body() input: UploadInput, @UploadedFile() file?: { buffer?: Buffer }) {
    if (!file?.buffer) throw new BadRequestException();
    return { data: await this.service.upload(user, id, input, file.buffer) };
  }

  @Get('documents/:id/download')
  @Header('X-Content-Type-Options', 'nosniff')
  async download(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string) {
    const doc = await this.service.download(user, id);
    const extension = documentExtension[doc.mediaType] ?? 'bin';
    return new StreamableFile(doc.content, { type: 'application/octet-stream',
      disposition: `attachment; filename="employee-document.${extension}"` });
  }

  @Get('documents/:id/events')
  events(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string, @Query() query: SelfQuery) {
    return this.service.documentEvents(user, id, query);
  }

  @Post('documents/:id/archive')
  async archive(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string, @Body() input: ReasonInput) {
    return { data: await this.service.archive(user, id, input.reason) };
  }

  @Get('phone-changes')
  phones(@Req() { user }: SessionRequest, @Query() query: PhoneQueue) {
    return this.service.phones(user, query);
  }

  @Post('phone-changes')
  async phone(@Req() { user }: SessionRequest, @Body() input: PhoneInput) {
    return { data: await this.service.requestPhone(user, input) };
  }

  @Post('phone-changes/:id/decision')
  async review(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string, @Body() input: DecisionInput) {
    return { data: await this.service.reviewPhone(user, id, input) };
  }

  @Get('profile-changes')
  profileChanges(@Req() { user }: SessionRequest, @Query() query: PhoneQueue) {
    return this.profiles.list(user, query);
  }

  @Post('profile-changes')
  async requestProfile(@Req() { user }: SessionRequest, @Body() input: ProfileChangeInput) {
    return { data: await this.profiles.request(user, input) };
  }

  @Post('profile-changes/:id/decision')
  async decideProfile(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string,
    @Body() input: DecisionInput) {
    return { data: await this.profiles.review(user, id, input) };
  }

  @Get('approval-activity')
  async approvals(@Req() { user }: SessionRequest) {
    return { data: await this.activity.recent(user) };
  }
}

@Module({ imports: [AuthModule], controllers: [SelfServiceController], providers: [SelfService, UploadRole, ProfileChanges, ApprovalActivity] })
export class SelfServiceModule {}
