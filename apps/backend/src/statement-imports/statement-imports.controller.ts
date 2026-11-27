import {
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { AuthGuard } from '../auth/auth.guard.js';
import type { RequestWithUser } from '../auth/auth.guard.js';
import {
  MAX_FILE_BYTES,
  MAX_FILES_PER_UPLOAD,
  StatementImportsService,
  type UploadedStatementFile,
} from './statement-imports.service.js';

@Controller('statement-imports')
@UseGuards(AuthGuard)
export class StatementImportsController {
  constructor(private readonly statementImports: StatementImportsService) {}

  /** Multipart `files`: answers 202 at once; reading happens in the background. */
  @Post()
  @HttpCode(202)
  @UseInterceptors(
    FilesInterceptor('files', MAX_FILES_PER_UPLOAD, {
      // Slightly above the business limit, so oversize files get the
      // service's 400 with a readable message instead of Multer's 413.
      limits: { fileSize: MAX_FILE_BYTES + 1 },
    }),
  )
  create(@UploadedFiles() files: UploadedStatementFile[] | undefined, @Req() request: RequestWithUser) {
    return this.statementImports.create(request.user!.id, files);
  }

  @Get()
  findAll(@Query('active') active: string | undefined, @Req() request: RequestWithUser) {
    return active === 'true'
      ? this.statementImports.findActive(request.user!.id)
      : this.statementImports.findRecent(request.user!.id);
  }

  @Get('quota')
  quota(@Req() request: RequestWithUser) {
    return this.statementImports.quotaUsage(request.user!.id);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Req() request: RequestWithUser) {
    return this.statementImports.findOne(request.user!.id, id);
  }

  @Post(':id/retry')
  retry(@Param('id') id: string, @Req() request: RequestWithUser) {
    return this.statementImports.retry(request.user!.id, id);
  }

  @Post(':id/dismiss')
  @HttpCode(204)
  async dismiss(@Param('id') id: string, @Req() request: RequestWithUser) {
    await this.statementImports.dismiss(request.user!.id, id);
  }
}
