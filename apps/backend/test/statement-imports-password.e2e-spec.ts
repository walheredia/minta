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
import { encryptedFixturePdf } from './../src/statement-imports/extractor/fixtures/encrypted-fixture-pdf.js';
import { fixturePdf } from './../src/statement-imports/extractor/fixtures/fixture-pdf.js';
import { deleteTestUsers } from './cleanup.js';

type Agent = ReturnType<typeof request.agent>;

const FIXTURE = 'visa-galicia-2026-11';
const PDF_PASSWORD = '20123456';

describe('Password-protected PDF Statements (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let extractor: FakeStatementExtractor;
  const password = 'correct-horse-battery';

  beforeEach(async () => {
    extractor = new FakeStatementExtractor();
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(STATEMENT_EXTRACTOR)
      .useValue(extractor)
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.init();

    prisma = moduleFixture.get(PrismaService);
    await syncSystemCategories(prisma);
  });

  afterEach(async () => {
    await deleteTestUsers(prisma, 'si-password-e2e');
    await app.close();
  });

  async function registerAndLogin(email: string) {
    await request(app.getHttpServer()).post('/api/auth/register').send({ email, password }).expect(201);
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ email, password }).expect(200);
    return agent;
  }

  function upload(agent: Agent, pdf: Buffer) {
    return agent
      .post('/api/statement-imports')
      .attach('files', pdf, { filename: 'resumen.pdf', contentType: 'application/pdf' });
  }

  /** Polls the import until the background processing is over. */
  async function settled(agent: Agent, id: string) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const response = await agent.get(`/api/statement-imports/${id}`).expect(200);
      if (response.body.status !== 'PROCESSING') return response.body;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`Import ${id} never left PROCESSING`);
  }

  function extractedPdf(call = 0): Buffer {
    const source = extractor.calls[call]?.source;
    if (source?.kind !== 'PDF') throw new Error('The extractor received no PDF');
    return source.data;
  }

  it('opens a permissions-only encrypted PDF without asking, and sends it decrypted', async () => {
    const agent = await registerAndLogin('si-password-e2e-permissions@example.com');
    const pdf = await encryptedFixturePdf(FIXTURE, { ownerPassword: 'banco' });

    const created = await upload(agent, pdf).expect(202);
    expect(created.body).toEqual([{ id: expect.any(String), status: 'PROCESSING' }]);

    const result = await settled(agent, created.body[0].id as string);
    expect(result).toMatchObject({ status: 'COMPLETED', failureReason: null });
    expect(extractor.calls).toHaveLength(1);
    expect(extractedPdf().includes('/Encrypt')).toBe(false);
  });

  it('waits for the password of a PDF the empty password does not open, without calling the extractor', async () => {
    const agent = await registerAndLogin('si-password-e2e-waits@example.com');
    const pdf = await encryptedFixturePdf(FIXTURE, { userPassword: PDF_PASSWORD, ownerPassword: 'banco' });

    const created = await upload(agent, pdf).expect(202);

    expect(created.body).toEqual([{ id: expect.any(String), status: 'NEEDS_PASSWORD' }]);
    const id = created.body[0].id as string;
    const shown = await agent.get(`/api/statement-imports/${id}`).expect(200);
    expect(shown.body).toMatchObject({ status: 'NEEDS_PASSWORD', statement: null });
    const active = await agent.get('/api/statement-imports?active=true').expect(200);
    expect(active.body.map((item: { id: string }) => item.id)).toEqual([id]);
    expect(extractor.calls).toHaveLength(0);
  });

  it('keeps waiting after a wrong password, and resumes with the right one', async () => {
    const agent = await registerAndLogin('si-password-e2e-resume@example.com');
    const pdf = await encryptedFixturePdf(FIXTURE, { userPassword: PDF_PASSWORD, ownerPassword: 'banco' });
    const created = await upload(agent, pdf).expect(202);
    const id = created.body[0].id as string;

    const wrong = await agent
      .post(`/api/statement-imports/${id}/password`)
      .send({ password: 'otra-clave' })
      .expect(422);
    expect(wrong.body.message).toBe('La contraseña no es correcta. Probá otra vez.');
    const stillWaiting = await agent.get(`/api/statement-imports/${id}`).expect(200);
    expect(stillWaiting.body.status).toBe('NEEDS_PASSWORD');
    expect(extractor.calls).toHaveLength(0);

    const right = await agent
      .post(`/api/statement-imports/${id}/password`)
      .send({ password: PDF_PASSWORD })
      .expect(202);
    expect(right.body).toEqual({ id, status: 'PROCESSING' });

    const result = await settled(agent, id);
    expect(result).toMatchObject({
      status: 'COMPLETED',
      statement: { cardAccount: { displayName: 'Visa Galicia' }, closingDate: '2026-11-28' },
    });
    expect(extractor.calls).toHaveLength(1);
    expect(extractedPdf().includes('/Encrypt')).toBe(false);
  });

  it('refuses a password for an import that is not waiting for one', async () => {
    const agent = await registerAndLogin('si-password-e2e-not-waiting@example.com');
    const created = await upload(agent, fixturePdf(FIXTURE)).expect(202);
    const id = created.body[0].id as string;
    await settled(agent, id);

    await agent.post(`/api/statement-imports/${id}/password`).send({ password: PDF_PASSWORD }).expect(409);
  });

  it('requires a password in the body', async () => {
    const agent = await registerAndLogin('si-password-e2e-empty@example.com');
    const pdf = await encryptedFixturePdf(FIXTURE, { userPassword: PDF_PASSWORD, ownerPassword: 'banco' });
    const created = await upload(agent, pdf).expect(202);
    const id = created.body[0].id as string;

    await agent.post(`/api/statement-imports/${id}/password`).send({ password: '' }).expect(400);
    await agent.post(`/api/statement-imports/${id}/password`).send({}).expect(400);
  });

  it("does not open another Household's import", async () => {
    const owner = await registerAndLogin('si-password-e2e-owner@example.com');
    const stranger = await registerAndLogin('si-password-e2e-stranger@example.com');
    const pdf = await encryptedFixturePdf(FIXTURE, { userPassword: PDF_PASSWORD, ownerPassword: 'banco' });
    const created = await upload(owner, pdf).expect(202);
    const id = created.body[0].id as string;

    await stranger.post(`/api/statement-imports/${id}/password`).send({ password: PDF_PASSWORD }).expect(404);
    const shown = await owner.get(`/api/statement-imports/${id}`).expect(200);
    expect(shown.body.status).toBe('NEEDS_PASSWORD');
  });

  it('fails an import still waiting for its password when the backend restarts, since its PDF is gone', async () => {
    const agent = await registerAndLogin('si-password-e2e-restart@example.com');
    const pdf = await encryptedFixturePdf(FIXTURE, { userPassword: PDF_PASSWORD, ownerPassword: 'banco' });
    const created = await upload(agent, pdf).expect(202);
    const id = created.body[0].id as string;

    // A new backend process starts against the same database.
    const restarted = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(STATEMENT_EXTRACTOR)
      .useValue(new FakeStatementExtractor())
      .compile();
    const restartedApp = restarted.createNestApplication();
    await restartedApp.init();
    await restartedApp.close();

    const shown = await agent.get(`/api/statement-imports/${id}`).expect(200);
    expect(shown.body).toMatchObject({
      status: 'FAILED',
      failureReason: 'La importación se interrumpió. Volvé a subir el resumen.',
    });
    await agent.post(`/api/statement-imports/${id}/password`).send({ password: PDF_PASSWORD }).expect(409);
    expect(extractor.calls).toHaveLength(0);
  });

  it('never stores the password', async () => {
    const agent = await registerAndLogin('si-password-e2e-not-stored@example.com');
    const pdf = await encryptedFixturePdf(FIXTURE, { userPassword: PDF_PASSWORD, ownerPassword: 'banco' });
    const created = await upload(agent, pdf).expect(202);
    const id = created.body[0].id as string;
    await agent.post(`/api/statement-imports/${id}/password`).send({ password: PDF_PASSWORD }).expect(202);
    await settled(agent, id);

    const stored = await prisma.statementImport.findUniqueOrThrow({ where: { id } });
    expect(JSON.stringify(stored)).not.toContain(PDF_PASSWORD);
  });
});
