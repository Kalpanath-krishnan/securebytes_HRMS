import { BadRequestException, Body, CanActivate, Controller, ExecutionContext, Get, Injectable,
  Param, ParseUUIDPipe, Post, Query, Req, SetMetadata, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import type { SessionRequest } from '../auth.module';
import { requireRole } from '../directory/scope';
import { PageQuery } from './dto';
import { csvLimit } from './import-csv';
import { AttendanceImportService } from './import-service';

class ImportInput {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @IsNotEmpty() @MaxLength(100) source!: string;
}

@Injectable()
export class AttendanceImportGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    requireRole(context.switchToHttp().getRequest<SessionRequest>().user, 'Company Admin', 'HR');
    return true;
  }
}

@Controller('attendance/imports')
@SetMetadata('access', 'directory')
@UseGuards(AttendanceImportGuard)
export class AttendanceImportController {
  constructor(private readonly imports: AttendanceImportService) {}

  @Get()
  list(@Req() { user }: SessionRequest, @Query() query: PageQuery) {
    return this.imports.list(user, query);
  }

  @Get(':id')
  async detail(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.imports.detail(user, id) };
  }

  @Post()
  @UseInterceptors(FileInterceptor('file', {
    limits: { fileSize: csvLimit + 1, files: 1, fields: 1, parts: 3, fieldSize: 400 },
  }))
  async stage(@Req() { user }: SessionRequest, @Body() input: ImportInput,
    @UploadedFile() file?: { buffer?: Buffer }) {
    if (!file?.buffer) throw new BadRequestException();
    return { data: await this.imports.stage(user, input.source, file.buffer) };
  }
}
