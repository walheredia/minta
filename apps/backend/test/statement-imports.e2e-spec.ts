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
import { fixturePdf } from './../src/statement-imports/extractor/fixtures/fixture-pdf.js';
import { deleteTestUsers } from './cleanup.js';

type Agent = ReturnType<typeof request.agent>;

interface ExpenseBody {
  id: string;
  amount: string;
  currency: 'ARS' | 'USD';
  detail: string | null;
  occurredAt: string;
  category: { id: string; name: string; source: string };
  cardholder: { id: string; name: string } | null;
  merchant: { key: string | null; name: string } | null;
  statementImportId: string | null;
  pendingReview: boolean;
  installment: { number: number; count: number } | null;
}

describe('StatementImportsController (e2e)', () => {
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
    await deleteTestUsers(prisma, 'statement-imports-e2e');
    await app.close();
  });

  async function registerAndLogin(email: string) {
    await request(app.getHttpServer()).post('/api/auth/register').send({ email, password }).expect(201);
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ email, password }).expect(200);
    return agent;
  }

  /** Moves `memberEmail` into the Household of `ownerEmail` (no invitations yet). */
  async function joinHousehold(memberEmail: string, ownerEmail: string) {
    const owner = await prisma.householdMember.findFirstOrThrow({ where: { user: { email: ownerEmail } } });
    const member = await prisma.householdMember.findFirstOrThrow({ where: { user: { email: memberEmail } } });
    await prisma.householdMember.update({ where: { id: member.id }, data: { householdId: owner.householdId } });
    await prisma.household.delete({ where: { id: member.householdId } });
  }

  function upload(agent: Agent, fixture: string, fileName = `${fixture}.pdf`) {
    return agent
      .post('/api/statement-imports')
      .attach('files', fixturePdf(fixture), { filename: fileName, contentType: 'application/pdf' });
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

  async function importStatement(agent: Agent, fixture: string) {
    const created = await upload(agent, fixture).expect(202);
    return settled(agent, created.body[0].id as string);
  }

  async function expensesOf(agent: Agent): Promise<ExpenseBody[]> {
    const response = await agent.get('/api/expenses').expect(200);
    return response.body.items as ExpenseBody[];
  }

  describe('importing a PDF Statement', () => {
    const email = 'statement-imports-e2e-ana@example.com';

    it('accepts the upload at once and reads the Statement in the background', async () => {
      const agent = await registerAndLogin(email);

      const created = await upload(agent, 'visa-galicia-2026-11').expect(202);

      expect(created.body).toEqual([{ id: expect.any(String), status: 'PROCESSING' }]);
      const id = created.body[0].id as string;

      const result = await settled(agent, id);
      expect(result).toMatchObject({
        id,
        status: 'COMPLETED',
        fileName: 'visa-galicia-2026-11.pdf',
        failureReason: null,
        statement: {
          cardAccount: { issuer: 'Galicia', displayName: 'Visa Galicia' },
          closingDate: '2026-11-28',
          dueDate: '2026-12-10',
        },
        summary: {
          expenseCount: 6,
          pendingReviewCount: 0,
          totals: { ARS: '99800.50', USD: '1.99' },
        },
      });
    });

    it('records purchases, taxes, interest and fees as Expenses, in their own Currency', async () => {
      const agent = await registerAndLogin(email);
      const result = await importStatement(agent, 'visa-galicia-2026-11');

      expect(result.statement.currencies).toEqual(['ARS', 'USD']);
      const expenses = await expensesOf(agent);
      const byDetail = new Map(expenses.map((expense) => [expense.detail, expense]));

      expect([...byDetail.keys()].sort((a, b) => a!.localeCompare(b!))).toEqual([
        'Comisión cuenta',
        'Coto',
        'Google One',
        'Impuesto de sellos',
        'Intereses de financiación',
        'Zapatería Luis',
      ]);
      expect(byDetail.get('Zapatería Luis')).toMatchObject({
        amount: '38000',
        currency: 'ARS',
        occurredAt: '2026-11-08T00:00:00.000Z',
        category: { name: 'Calzado', source: 'SYSTEM' },
        cardholder: { name: 'Ana Perez' },
        merchant: { key: 'ZAPATERIALUIS', name: 'Zapatería Luis' },
        statementImportId: result.id,
        pendingReview: false,
        installment: null,
      });
      expect(byDetail.get('Google One')).toMatchObject({ amount: '1.99', currency: 'USD' });
      expect(byDetail.get('Impuesto de sellos')).toMatchObject({
        category: { name: 'Impuestos y percepciones' },
        // A tax line without its own date is dated at the closing date.
        occurredAt: '2026-11-28T00:00:00.000Z',
      });
      expect(byDetail.get('Intereses de financiación')).toMatchObject({
        category: { name: 'Intereses de tarjeta' },
      });
      expect(byDetail.get('Comisión cuenta')).toMatchObject({
        category: { name: 'Comisiones bancarias' },
      });
    });

    it('ignores payments and lists refunds in the result without recording them', async () => {
      const agent = await registerAndLogin(email);
      const result = await importStatement(agent, 'visa-galicia-2026-11');

      const details = (await expensesOf(agent)).map((expense) => expense.detail);
      expect(details).not.toContain('Pago');
      expect(details).not.toContain('Crédito promoción');
      expect(result.summary.refunds).toEqual([
        { merchantName: 'Crédito promoción', date: '2026-11-15', amount: '3000', currency: 'ARS' },
      ]);
    });

    it('creates the Card Account, Card and Cardholder and announces them', async () => {
      const agent = await registerAndLogin(email);
      const result = await importStatement(agent, 'visa-galicia-2026-11');

      expect(result.created).toEqual({
        cardAccounts: [{ id: expect.any(String), issuer: 'Galicia', displayName: 'Visa Galicia' }],
        cards: [
          { id: expect.any(String), label: 'Visa Gold', lastFour: '1234', cardholderName: 'Ana Perez', additional: false },
        ],
        cardholders: [{ id: expect.any(String), name: 'Ana Perez' }],
        upcomingInstallments: [],
      });
    });

    it('lists the import among the active ones for the status cards', async () => {
      const agent = await registerAndLogin(email);
      const result = await importStatement(agent, 'visa-galicia-2026-11');

      const active = await agent.get('/api/statement-imports?active=true').expect(200);
      expect(active.body).toEqual([expect.objectContaining({ id: result.id, status: 'COMPLETED' })]);
    });

    it('hides a finished import from the status cards once dismissed', async () => {
      const agent = await registerAndLogin(email);
      const result = await importStatement(agent, 'visa-galicia-2026-11');

      await agent.post(`/api/statement-imports/${result.id}/dismiss`).expect(204);

      const active = await agent.get('/api/statement-imports?active=true').expect(200);
      expect(active.body).toEqual([]);
    });

    it('sends the PDF and the Household category catalog to the extractor', async () => {
      const agent = await registerAndLogin(email);
      await agent
        .post('/api/expenses')
        .send({
          amount: 100,
          currency: 'ARS',
          category: { source: 'NEW', name: 'Clases de canto' },
          occurredAt: '2026-11-01',
        })
        .expect(201);

      await importStatement(agent, 'visa-galicia-2026-11');

      const [call] = extractor.calls;
      expect(call.source.kind).toBe('PDF');
      const names = call.catalog.map((category) => `${category.source}:${category.name}`);
      expect(names).toContain('SYSTEM:Impuestos y percepciones');
      expect(names).toContain('HOUSEHOLD:Clases de canto');
    });
  });

  describe('Cards and Cardholders', () => {
    it("makes a unified Statement with two Cards one Card Account, without an account number", async () => {
      const agent = await registerAndLogin('statement-imports-e2e-juan@example.com');

      const result = await importStatement(agent, 'naranja-x-unified-2026-10');

      expect(result.status).toBe('COMPLETED');
      expect(result.created.cardAccounts).toEqual([
        { id: expect.any(String), issuer: 'Naranja X', displayName: 'Naranja X' },
      ]);
      expect(result.created.cards).toEqual([
        { id: expect.any(String), label: 'Naranja X', lastFour: null, cardholderName: 'Juan Gomez', additional: false },
        { id: expect.any(String), label: 'NX Visa', lastFour: null, cardholderName: 'Juan Gomez', additional: false },
      ]);
      expect(result.created.cardholders).toEqual([{ id: expect.any(String), name: 'Juan Gomez' }]);
    });

    it("attributes each line to the Cardholder of its Statement section and ignores adjustments", async () => {
      const agent = await registerAndLogin('statement-imports-e2e-maria@example.com');

      const result = await importStatement(agent, 'bbva-two-cardholders-2026-10');

      // The Statement prints no dollar figures at all.
      expect(result.statement.currencies).toEqual(['ARS']);

      expect(result.created.cardholders.map((holder: { name: string }) => holder.name)).toEqual([
        'Maria Lopez',
        'Pedro Lopez',
      ]);
      expect(result.created.cards).toHaveLength(2);
      const expenses = await expensesOf(agent);
      expect(
        expenses
          .map((expense) => [expense.detail ?? '', expense.cardholder?.name ?? ''])
          .sort(([a], [b]) => a.localeCompare(b)),
      ).toEqual([
        ['Farmacity', 'Maria Lopez'],
        ['YPF', 'Pedro Lopez'],
      ]);
    });
  });

  describe('failures', () => {
    const email = 'statement-imports-e2e-fail@example.com';

    it('fails a file that is not a card Statement, with a clear reason', async () => {
      const agent = await registerAndLogin(email);

      const result = await importStatement(agent, 'not-a-statement');

      expect(result).toMatchObject({
        status: 'FAILED',
        failureReason: 'Este archivo no parece un resumen de tarjeta. Subí el PDF del resumen que te manda el banco.',
        statement: null,
        summary: null,
      });
      expect(await expensesOf(agent)).toEqual([]);
    });

    it('fails when the Statement could not be read, and says to try again', async () => {
      const agent = await registerAndLogin(email);

      const result = await importStatement(agent, 'extractor-error');

      expect(result).toMatchObject({
        status: 'FAILED',
        failureReason: 'No pudimos leer el resumen. Probá otra vez en un rato.',
      });
      expect(await expensesOf(agent)).toEqual([]);
    });

    it('rejects an upload without a file, or with a file that is not a PDF', async () => {
      const agent = await registerAndLogin(email);

      await agent.post('/api/statement-imports').expect(400);
      await agent
        .post('/api/statement-imports')
        .attach('files', Buffer.from('hola'), { filename: 'notas.txt', contentType: 'text/plain' })
        .expect(400);
      expect(extractor.calls).toEqual([]);
    });

    it('requires a session', async () => {
      await request(app.getHttpServer())
        .post('/api/statement-imports')
        .attach('files', fixturePdf('visa-galicia-2026-11'), { filename: 'a.pdf', contentType: 'application/pdf' })
        .expect(401);
      await request(app.getHttpServer()).get('/api/statement-imports?active=true').expect(401);
    });
  });

  describe('Household scope', () => {
    const memberA = 'statement-imports-e2e-scope-a@example.com';
    const memberB = 'statement-imports-e2e-scope-b@example.com';
    const outsider = 'statement-imports-e2e-scope-out@example.com';

    it("shares an import and its Expenses with the Household and hides them from others", async () => {
      const agentA = await registerAndLogin(memberA);
      const agentB = await registerAndLogin(memberB);
      const agentOutsider = await registerAndLogin(outsider);
      await joinHousehold(memberB, memberA);

      const result = await importStatement(agentA, 'visa-galicia-2026-11');

      await agentB.get(`/api/statement-imports/${result.id}`).expect(200);
      const activeForB = await agentB.get('/api/statement-imports?active=true').expect(200);
      expect(activeForB.body.map((item: { id: string }) => item.id)).toEqual([result.id]);
      expect(await expensesOf(agentB)).toHaveLength(6);

      await agentOutsider.get(`/api/statement-imports/${result.id}`).expect(404);
      await agentOutsider.post(`/api/statement-imports/${result.id}/dismiss`).expect(404);
      const activeForOutsider = await agentOutsider.get('/api/statement-imports?active=true').expect(200);
      expect(activeForOutsider.body).toEqual([]);
      expect(await expensesOf(agentOutsider)).toEqual([]);
    });
  });
});
