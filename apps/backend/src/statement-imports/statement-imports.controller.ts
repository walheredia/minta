import {
  Body,
  Controller,
  Delete,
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
import { z } from 'zod';
import { reviewImportSchema, type ReviewImportDto } from './review/review-import.schema.js';
import { StatementImportReviewService } from './review/statement-import-review.service.js';
import { AuthGuard } from '../auth/auth.guard.js';
import type { RequestWithUser } from '../auth/auth.guard.js';
import { StatementImportsService } from './statement-imports.service.js';
import {
  MAX_FILES_PER_UPLOAD,
  MAX_PDF_BYTES,
  type UploadedStatementFile,
} from './upload-groups.js';

const passwordSchema = z.object({ password: z.string().min(1).max(256) });

@Controller('statement-imports')
@UseGuards(AuthGuard)
export class StatementImportsController {
  constructor(
    private readonly statementImports: StatementImportsService,
    private readonly reviews: StatementImportReviewService,
  ) {}

  /** Multipart `files`: answers 202 at once; reading happens in the background. */
  @Post()
  @HttpCode(202)
  @UseInterceptors(
    // One file and one byte above the business limits, so too many or
    // oversize files get the service's 400 with a readable message instead
    // of Multer's generic one.
    FilesInterceptor('files', MAX_FILES_PER_UPLOAD + 1, {
      limits: { fileSize: MAX_PDF_BYTES + 1 },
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

  /** Undoes the import: its Expenses go, Card Accounts and Merchant Rules stay. */
  @Delete(':id')
  @HttpCode(204)
  async undo(@Param('id') id: string, @Req() request: RequestWithUser) {
    await this.statementImports.undo(request.user!.id, id);
  }

  /** Resumes an import waiting in NEEDS_PASSWORD; a wrong password answers 422. */
  @Post(':id/password')
  @HttpCode(202)
  submitPassword(
    @Param('id') id: string,
    @Body({ schema: passwordSchema }) body: z.infer<typeof passwordSchema>,
    @Req() request: RequestWithUser,
  ) {
    return this.statementImports.submitPassword(request.user!.id, id, body.password);
  }

  @Post(':id/review')
  @HttpCode(200)
  review(
    @Param('id') id: string,
    @Body({ schema: reviewImportSchema }) dto: ReviewImportDto,
    @Req() request: RequestWithUser,
  ) {
    return this.reviews.review(request.user!.id, id, dto);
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
