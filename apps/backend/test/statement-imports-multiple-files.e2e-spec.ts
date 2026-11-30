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

const EMAIL_FRAGMENT = 'statement-imports-multi-e2e';

describe('StatementImportsController: multiple files and screenshots (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let extractor: FakeStatementExtractor;
  const password = 'correct-horse-battery';
  const email = `${EMAIL_FRAGMENT}-ana@example.com`;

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
    await deleteTestUsers(prisma, EMAIL_FRAGMENT);
    await app.close();
  });

  async function registerAndLogin() {
    await request(app.getHttpServer()).post('/api/auth/register').send({ email, password }).expect(201);
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ email, password }).expect(200);
    return agent;
  }

  async function settled(agent: Agent, id: string) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const response = await agent.get(`/api/statement-imports/${id}`).expect(200);
      if (response.body.status !== 'PROCESSING') return response.body;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`Import ${id} never left PROCESSING`);
  }

  function pdf(fixture: string) {
    return [fixturePdf(fixture), { filename: `${fixture}.pdf`, contentType: 'application/pdf' }] as const;
  }

  function png(fixture: string, name: string, nonce = name) {
    return [fixtureImage(fixture, 'image/png', nonce), { filename: name, contentType: 'image/png' }] as const;
  }

  it('reads screenshots uploaded together as one Statement, sending them as images in order', async () => {
    const agent = await registerAndLogin();

    const created = await agent
      .post('/api/statement-imports')
      .attach('files', ...png('visa-galicia-2026-11', 'captura-1.png'))
      .attach('files', fixtureImage('visa-galicia-2026-11', 'image/jpeg', '2'), {
        filename: 'captura-2.jpg',
        contentType: 'image/jpeg',
      })
      .expect(202);

    expect(created.body).toEqual([{ id: expect.any(String), status: 'PROCESSING' }]);
    const result = await settled(agent, created.body[0].id as string);
    expect(result).toMatchObject({
      status: 'COMPLETED',
      kind: 'IMAGES',
      imageCount: 2,
      fileName: 'captura-1.png',
      statement: { closingDate: '2026-11-28' },
      summary: { expenseCount: 6 },
    });

    expect(extractor.calls).toHaveLength(1);
    const { source } = extractor.calls[0];
    expect(source.kind).toBe('IMAGES');
    if (source.kind !== 'IMAGES') return;
    expect(source.images.map((image) => image.mediaType)).toEqual(['image/png', 'image/jpeg']);
  });

  it('makes each PDF its own import, plus one for the screenshots, processed in parallel', async () => {
    const agent = await registerAndLogin();

    const created = await agent
      .post('/api/statement-imports')
      .attach('files', ...pdf('visa-galicia-2026-11'))
      .attach('files', ...png('not-a-statement', 'captura.png'))
      .attach('files', ...pdf('not-a-statement'))
      .expect(202);

    expect(created.body).toHaveLength(3);
    const results = await Promise.all(
      (created.body as { id: string }[]).map((entry) => settled(agent, entry.id)),
    );
    expect(results.map((result) => [result.kind, result.fileName, result.status])).toEqual([
      ['PDF', 'visa-galicia-2026-11.pdf', 'COMPLETED'],
      ['IMAGES', 'captura.png', 'FAILED'],
      ['PDF', 'not-a-statement.pdf', 'FAILED'],
    ]);

    const active = await agent.get('/api/statement-imports?active=true').expect(200);
    expect(active.body).toHaveLength(3);
  });

  it('fails screenshots of different Statements without spending quota', async () => {
    const agent = await registerAndLogin();

    const created = await agent
      .post('/api/statement-imports')
      .attach('files', ...png('mixed-screenshots', 'a.png'))
      .attach('files', ...png('mixed-screenshots', 'b.png'))
      .expect(202);

    const id = created.body[0].id as string;
    const result = await settled(agent, id);
    expect(result).toMatchObject({
      status: 'FAILED',
      failureReason: 'Estas capturas son de resúmenes distintos: importalas por separado.',
      statement: null,
    });
    // The quota endpoint arrives with ticket 10; the stored flag is what it counts.
    const stored = await prisma.statementImport.findUniqueOrThrow({ where: { id } });
    expect(stored.failureCountsAgainstQuota).toBe(false);
  });

  it('rejects more than 5 files, unsupported types and oversize files, starting nothing', async () => {
    const agent = await registerAndLogin();

    let tooMany = agent.post('/api/statement-imports');
    for (let index = 0; index < 6; index++) {
      tooMany = tooMany.attach('files', ...png('visa-galicia-2026-11', `c${index}.png`));
    }
    const tooManyResponse = await tooMany.expect(400);
    expect(tooManyResponse.body.message).toBe('Podés importar hasta 5 archivos a la vez.');

    const unsupported = await agent
      .post('/api/statement-imports')
      .attach('files', ...pdf('visa-galicia-2026-11'))
      .attach('files', Buffer.from('hola'), { filename: 'notas.txt', contentType: 'text/plain' })
      .expect(400);
    expect(unsupported.body.message).toBe('«notas.txt» no es un PDF ni una imagen. Subí el resumen en PDF o capturas.');

    const bigImage = Buffer.concat([fixtureImage('visa-galicia-2026-11'), Buffer.alloc(5 * 1024 * 1024)]);
    const oversize = await agent
      .post('/api/statement-imports')
      .attach('files', bigImage, { filename: 'enorme.png', contentType: 'image/png' })
      .expect(400);
    expect(oversize.body.message).toBe('«enorme.png» pesa más de 5 MB.');

    expect(extractor.calls).toEqual([]);
    expect(await prisma.statementImport.count({ where: { startedBy: { email } } })).toBe(0);
  });
});
