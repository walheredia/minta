import 'dotenv/config';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { syncSystemCategories } from './../src/expense-categories/system-categories.sync.js';
import { STATEMENT_EXTRACTOR } from './../src/statement-imports/extractor/statement-extractor.js';
import { FakeStatementExtractor } from './../src/statement-imports/extractor/fake-statement-extractor.js';
import { fixtureImage, fixturePdf } from './../src/statement-imports/extractor/fixtures/fixture-pdf.js';
import { deleteTestUsers } from './cleanup.js';

type Agent = ReturnType<typeof request.agent>;

const EMAIL_FRAGMENT = 'statement-import-quota-e2e';

/** "YYYY-MM-01" of the month after today in Argentina (UTC-3, no DST). */
function firstOfNextMonthInArgentina(): string {
  const argentinaNow = new Date(Date.now() - 3 * 60 * 60 * 1000);
  const year = argentinaNow.getUTCFullYear();
  const month = argentinaNow.getUTCMonth() + 1; // 1-based current month
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
}

async function bootApp(extractor: FakeStatementExtractor) {
  const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(STATEMENT_EXTRACTOR)
    .useValue(extractor)
    .compile();

  const app = moduleFixture.createNestApplication<INestApplication<App>>();
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  await app.init();
  return { app, prisma: moduleFixture.get(PrismaService) };
}

describe('Statement Import quota and interrupted imports (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const password = 'correct-horse-battery';

  beforeEach(async () => {
    ({ app, prisma } = await bootApp(new FakeStatementExtractor()));
    await syncSystemCategories(prisma);
  });

  afterEach(async () => {
    await deleteTestUsers(prisma, EMAIL_FRAGMENT);
    await app.close();
  });

  async function registerAndLogin(name: string) {
    const email = `${EMAIL_FRAGMENT}-${name}@example.com`;
    await request(app.getHttpServer()).post('/api/auth/register').send({ email, password }).expect(201);
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ email, password }).expect(200);
    const member = await prisma.householdMember.findFirstOrThrow({ where: { user: { email } } });
    return { agent, householdId: member.householdId, userId: member.userId };
  }

  function upload(agent: Agent, fixture: string, fileName = `${fixture}.pdf`) {
    return agent
      .post('/api/statement-imports')
      .attach('files', fixturePdf(fixture), { filename: fileName, contentType: 'application/pdf' });
  }

  async function settled(agent: Agent, id: string) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const response = await agent.get(`/api/statement-imports/${id}`).expect(200);
      if (response.body.status !== 'PROCESSING') return response.body;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`Import ${id} never left PROCESSING`);
  }

  async function importStatement(agent: Agent, fixture: string) {
    const created = await upload(agent, fixture).expect(202);
    return settled(agent, created.body[0].id as string);
  }

  /**
   * Arranges imports the Household made earlier this month, without running
   * them through the pipeline (reaching the limit that way would take 10
   * uploads per test).
   */
  async function pastImports(
    householdId: string,
    userId: string,
    count: number,
    data: Partial<{ kind: 'PDF' | 'IMAGES'; imageCount: number; status: 'COMPLETED' | 'FAILED' | 'PROCESSING'; failureCountsAgainstQuota: boolean; undoneAt: Date; createdAt: Date }> = {},
  ) {
    for (let index = 0; index < count; index++) {
      await prisma.statementImport.create({
        data: {
          householdId,
          startedByUserId: userId,
          kind: 'PDF',
          fileName: `past-${index}.pdf`,
          fileHash: `${index}`.padStart(64, '0'),
          status: 'COMPLETED',
          ...data,
        },
      });
    }
  }

  describe('GET /api/statement-imports/quota', () => {
    it('starts the month with 10 PDFs and 50 images available, renewing on the 1st', async () => {
      const { agent } = await registerAndLogin('fresh');

      const response = await agent.get('/api/statement-imports/quota').expect(200);

      expect(response.body).toEqual({
        pdf: { used: 0, limit: 10 },
        images: { used: 0, limit: 50 },
        resetsOn: firstOfNextMonthInArgentina(),
      });
    });

    it('counts each PDF import, and each image of an image import', async () => {
      const { agent, householdId, userId } = await registerAndLogin('counting');
      await importStatement(agent, 'visa-galicia-2026-11');
      await pastImports(householdId, userId, 1, { kind: 'IMAGES', imageCount: 3 });

      const response = await agent.get('/api/statement-imports/quota').expect(200);

      expect(response.body).toMatchObject({ pdf: { used: 1, limit: 10 }, images: { used: 3, limit: 50 } });
    });

    it("doesn't count failures on Minta's or the API's side, nor files that aren't Statements", async () => {
      const { agent } = await registerAndLogin('failures');
      await importStatement(agent, 'extractor-error');
      await importStatement(agent, 'not-a-statement');

      const response = await agent.get('/api/statement-imports/quota').expect(200);

      expect(response.body.pdf).toEqual({ used: 0, limit: 10 });
    });

    it('counts undone imports and failures that spend quota', async () => {
      const { agent, householdId, userId } = await registerAndLogin('undone');
      await pastImports(householdId, userId, 1, { undoneAt: new Date() });
      await pastImports(householdId, userId, 1, { status: 'FAILED', failureCountsAgainstQuota: true });

      const response = await agent.get('/api/statement-imports/quota').expect(200);

      expect(response.body.pdf).toEqual({ used: 2, limit: 10 });
    });

    it("doesn't count imports from previous months", async () => {
      const { agent, householdId, userId } = await registerAndLogin('last-month');
      await pastImports(householdId, userId, 4, { createdAt: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000) });

      const response = await agent.get('/api/statement-imports/quota').expect(200);

      expect(response.body.pdf).toEqual({ used: 0, limit: 10 });
    });

    it("only counts the requester's Household", async () => {
      const ana = await registerAndLogin('ana');
      const beto = await registerAndLogin('beto');
      await pastImports(beto.householdId, beto.userId, 5);

      const response = await ana.agent.get('/api/statement-imports/quota').expect(200);

      expect(response.body.pdf).toEqual({ used: 0, limit: 10 });
    });
  });

  describe('uploading over the limit', () => {
    it('refuses with 429, the remaining quota and the reset date', async () => {
      const { agent, householdId, userId } = await registerAndLogin('at-limit');
      await pastImports(householdId, userId, 10);
      const resetsOn = firstOfNextMonthInArgentina();
      const [, month] = resetsOn.split('-');

      const response = await upload(agent, 'visa-galicia-2026-11').expect(429);

      expect(response.body).toMatchObject({
        message: `Llegaste al límite de este mes. Se renueva el 1/${month}.`,
        quota: { pdf: { used: 10, limit: 10 }, images: { used: 0, limit: 50 }, resetsOn },
      });
      const imports = await agent.get('/api/statement-imports').expect(200);
      expect(imports.body).toHaveLength(10);
    });

    it('refuses an upload of more PDFs than remain, saying how many are left', async () => {
      const { agent, householdId, userId } = await registerAndLogin('almost');
      await pastImports(householdId, userId, 9);

      const response = await agent
        .post('/api/statement-imports')
        .attach('files', fixturePdf('visa-galicia-2026-11'), { filename: 'a.pdf', contentType: 'application/pdf' })
        .attach('files', fixturePdf('naranja-x-unified-2026-10'), { filename: 'b.pdf', contentType: 'application/pdf' })
        .expect(429);

      expect(response.body.message).toBe('Este mes te queda 1 importación de PDF: elegí un solo resumen.');
      expect(response.body.quota.pdf).toEqual({ used: 9, limit: 10 });
    });

    it('accepts the last PDF of the month', async () => {
      const { agent, householdId, userId } = await registerAndLogin('last-one');
      await pastImports(householdId, userId, 9);

      const created = await upload(agent, 'visa-galicia-2026-11').expect(202);
      await settled(agent, created.body[0].id as string);

      const quota = await agent.get('/api/statement-imports/quota').expect(200);
      expect(quota.body.pdf).toEqual({ used: 10, limit: 10 });
    });
  });

  describe('uploading a batch of PDFs and screenshots', () => {
    function png(name: string) {
      return [
        fixtureImage('visa-galicia-2026-11', 'image/png', name),
        { filename: name, contentType: 'image/png' },
      ] as const;
    }

    it('spends one image of quota per screenshot of an image import', async () => {
      const { agent } = await registerAndLogin('image-batch');

      const created = await agent
        .post('/api/statement-imports')
        .attach('files', ...png('captura-1.png'))
        .attach('files', ...png('captura-2.png'))
        .attach('files', ...png('captura-3.png'))
        .attach('files', fixturePdf('naranja-x-unified-2026-10'), { filename: 'b.pdf', contentType: 'application/pdf' })
        .expect(202);
      for (const item of created.body as { id: string }[]) await settled(agent, item.id);

      const quota = await agent.get('/api/statement-imports/quota').expect(200);
      expect(quota.body).toMatchObject({ pdf: { used: 1, limit: 10 }, images: { used: 3, limit: 50 } });
    });

    it('refuses the whole batch when its screenshots exceed the images left', async () => {
      const { agent, householdId, userId } = await registerAndLogin('image-over');
      await pastImports(householdId, userId, 1, { kind: 'IMAGES', imageCount: 48 });

      const response = await agent
        .post('/api/statement-imports')
        .attach('files', fixturePdf('visa-galicia-2026-11'), { filename: 'a.pdf', contentType: 'application/pdf' })
        .attach('files', ...png('captura-1.png'))
        .attach('files', ...png('captura-2.png'))
        .attach('files', ...png('captura-3.png'))
        .expect(429);

      expect(response.body.message).toBe('Este mes te quedan 2 capturas para importar: elegí hasta 2.');
      expect(response.body.quota.images).toEqual({ used: 48, limit: 50 });
      // Nothing of the batch started, not even its PDF.
      const imports = await agent.get('/api/statement-imports').expect(200);
      expect(imports.body).toHaveLength(1);
    });
  });

  describe('imports interrupted by a backend restart', () => {
    it('are marked failed at startup, without counting, and cannot be resumed', async () => {
      const { agent, householdId, userId } = await registerAndLogin('restart');
      await pastImports(householdId, userId, 1, { status: 'PROCESSING' });
      const [interrupted] = await prisma.statementImport.findMany({ where: { householdId }, select: { id: true } });

      // A new backend process starts against the same database.
      const restarted = await bootApp(new FakeStatementExtractor());
      await restarted.app.close();

      const response = await agent.get(`/api/statement-imports/${interrupted.id}`).expect(200);
      expect(response.body).toMatchObject({
        status: 'FAILED',
        failureReason: 'La importación se interrumpió. Volvé a subir el resumen.',
      });
      const quota = await agent.get('/api/statement-imports/quota').expect(200);
      expect(quota.body.pdf).toEqual({ used: 0, limit: 10 });

      // Retrying needs the file again: the original is never kept.
      const retry = await agent.post(`/api/statement-imports/${interrupted.id}/retry`).expect(409);
      expect(retry.body.message).toBe('No guardamos el archivo: volvé a subir el resumen.');
    });

    it("doesn't retry another Household's import", async () => {
      const ana = await registerAndLogin('retry-ana');
      const beto = await registerAndLogin('retry-beto');
      await pastImports(beto.householdId, beto.userId, 1, { status: 'FAILED' });
      const [betoImport] = await prisma.statementImport.findMany({
        where: { householdId: beto.householdId },
        select: { id: true },
      });

      await ana.agent.post(`/api/statement-imports/${betoImport.id}/retry`).expect(404);
    });
  });
});
