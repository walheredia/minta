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

/** "03/12": the day an import was started, as Argentina sees it. */
function dayAndMonthInArgentina(isoDateTime: string): string {
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit',
    month: '2-digit',
  }).format(new Date(isoDateTime));
}

describe('Statement Import safety nets (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let extractor: FakeStatementExtractor;
  const password = 'correct-horse-battery';
  const email = 'statement-safety-e2e-ana@example.com';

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
    await deleteTestUsers(prisma, 'statement-safety-e2e');
    await app.close();
  });

  async function registerAndLogin(userEmail: string) {
    await request(app.getHttpServer()).post('/api/auth/register').send({ email: userEmail, password }).expect(201);
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ email: userEmail, password }).expect(200);
    return agent;
  }

  function upload(agent: Agent, fixture: string, nonce = '') {
    return agent
      .post('/api/statement-imports')
      .attach('files', fixturePdf(fixture, nonce), { filename: `${fixture}.pdf`, contentType: 'application/pdf' });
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

  async function importStatement(agent: Agent, fixture: string, nonce = '') {
    const created = await upload(agent, fixture, nonce).expect(202);
    return settled(agent, created.body[0].id as string);
  }

  describe('the same file twice', () => {
    it('is refused before the extractor is called, naming the day of the earlier import', async () => {
      const agent = await registerAndLogin(email);
      const first = await importStatement(agent, 'visa-galicia-2026-11');
      expect(extractor.calls).toHaveLength(1);

      const again = await upload(agent, 'visa-galicia-2026-11').expect(409);

      expect(again.body.message).toBe(
        `Este resumen ya lo importaste el ${dayAndMonthInArgentina(first.createdAt as string)}.`,
      );
      expect(extractor.calls).toHaveLength(1);
      const recent = await agent.get('/api/statement-imports').expect(200);
      expect(recent.body).toHaveLength(1);
    });
  });

  describe('the same Statement from another file', () => {
    it('fails after extraction, naming the earlier import, and records nothing new', async () => {
      const agent = await registerAndLogin(email);
      const first = await importStatement(agent, 'visa-galicia-2026-11');

      const second = await importStatement(agent, 'visa-galicia-2026-11', 'downloaded-again');

      expect(second).toMatchObject({
        status: 'FAILED',
        failureReason: `Este resumen ya lo importaste el ${dayAndMonthInArgentina(first.createdAt as string)}.`,
        statement: null,
      });
      const expenses = await agent.get('/api/expenses').expect(200);
      expect(expenses.body.items).toHaveLength(6);
    });
  });

  describe('totals check', () => {
    it("reports that the extracted lines add up to the Statement's period charges", async () => {
      const agent = await registerAndLogin(email);

      const result = await importStatement(agent, 'visa-galicia-2026-11');

      // ARS: 45200 + 38000 + 850.50 + 12000 + 3750 - 3000 (refund); payments excluded.
      expect(result.totalsCheck).toEqual({
        status: 'MATCHES',
        currencies: [
          { currency: 'ARS', declared: '96800.50', extracted: '96800.50', difference: '0.00' },
          { currency: 'USD', declared: '1.99', extracted: '1.99', difference: '0.00' },
        ],
      });
    });

    it('warns with the difference per Currency when the lines fall short', async () => {
      const agent = await registerAndLogin(email);

      const result = await importStatement(agent, 'visa-galicia-2026-12-short');

      expect(result.status).toBe('COMPLETED');
      expect(result.totalsCheck).toEqual({
        status: 'MISMATCH',
        currencies: [
          { currency: 'ARS', declared: '61000.00', extracted: '60000.00', difference: '1000.00' },
          { currency: 'USD', declared: '5.00', extracted: '4.99', difference: '0.01' },
        ],
      });
      const active = await agent.get('/api/statement-imports?active=true').expect(200);
      expect(active.body[0].totalsCheck.status).toBe('MISMATCH');
    });

    it("leaves out a Currency whose period charges the Statement doesn't let us know", async () => {
      const agent = await registerAndLogin(email);

      // Naranja X prints a USD total but no USD previous balance or payments.
      const result = await importStatement(agent, 'naranja-x-unified-2026-10');

      expect(result.totalsCheck.currencies.map((check: { currency: string }) => check.currency)).toEqual(['ARS']);
    });

    it('leaves balance adjustments such as a debt transfer out of both sides', async () => {
      const agent = await registerAndLogin(email);

      // No subtotal printed: 28540 balance due includes a 1540 debt transfer
      // that is neither a charge nor a payment.
      const result = await importStatement(agent, 'bbva-two-cardholders-2026-10');

      expect(result.totalsCheck).toEqual({
        status: 'MATCHES',
        currencies: [{ currency: 'ARS', declared: '27000.00', extracted: '27000.00', difference: '0.00' }],
      });
    });

    it('has nothing to check before the Statement is read', async () => {
      const agent = await registerAndLogin(email);

      const result = await importStatement(agent, 'not-a-statement');

      expect(result.totalsCheck).toBeNull();
    });
  });

  describe('undoing an import', () => {
    it('deletes its Expenses and takes it off the status cards', async () => {
      const agent = await registerAndLogin(email);
      await agent
        .post('/api/expenses')
        .send({ amount: 100, currency: 'ARS', category: { source: 'NEW', name: 'Kiosco' }, occurredAt: '2026-11-01' })
        .expect(201);
      const result = await importStatement(agent, 'visa-galicia-2026-11');

      await agent.delete(`/api/statement-imports/${result.id}`).expect(204);

      const expenses = await agent.get('/api/expenses').expect(200);
      expect(expenses.body.items.map((expense: { amount: string }) => expense.amount)).toEqual(['100']);
      const active = await agent.get('/api/statement-imports?active=true').expect(200);
      expect(active.body).toEqual([]);
      const undone = await agent.get(`/api/statement-imports/${result.id}`).expect(200);
      expect(undone.body.undoneAt).toEqual(expect.any(String));
      expect(undone.body.summary.expenseCount).toBe(0);
    });

    it('lets the same file and Statement be imported again, keeping its Card Account and Cardholders', async () => {
      const agent = await registerAndLogin(email);
      const first = await importStatement(agent, 'visa-galicia-2026-11');
      await agent.delete(`/api/statement-imports/${first.id}`).expect(204);

      const again = await importStatement(agent, 'visa-galicia-2026-11');

      expect(again.status).toBe('COMPLETED');
      expect(again.statement.cardAccount.id).toBe(first.statement.cardAccount.id);
      expect(again.created).toMatchObject({ cardAccounts: [], cards: [], cardholders: [] });
      const expenses = await agent.get('/api/expenses').expect(200);
      expect(expenses.body.items).toHaveLength(6);

      const fromAnotherFile = await importStatement(agent, 'visa-galicia-2026-11', 'downloaded-again');
      expect(fromAnotherFile.status).toBe('FAILED');
    });

    it('keeps the Merchant Rules its review taught, so the next Statement still uses them', async () => {
      const agent = await registerAndLogin(email);
      const result = await importStatement(agent, 'review-visa-macro-2026-11');
      const mercadoLibre = (result.review.groups as { merchantKey: string; merchantName: string }[]).find(
        (group) => group.merchantName === 'MercadoLibre',
      )!;
      const electronica = await prisma.systemExpenseCategory.findFirstOrThrow({ where: { name: 'Electrónica' } });
      await agent
        .post(`/api/statement-imports/${result.id}/review`)
        .send({
          groups: [
            {
              merchantKey: mercadoLibre.merchantKey,
              category: { source: 'SYSTEM', id: electronica.id },
              remember: true,
              overrides: [],
            },
          ],
        })
        .expect(200);

      await agent.delete(`/api/statement-imports/${result.id}`).expect(204);

      const expenses = await agent.get('/api/expenses').expect(200);
      expect(expenses.body.items).toHaveLength(0);
      const next = await importStatement(agent, 'review-visa-macro-2026-12');
      const nextPending = (next.review.groups as { merchantName: string }[]).map((group) => group.merchantName);
      expect(nextPending).toEqual(['Kiosco El Pato']);
    });

    it('shows an undone import as undone, with nothing left to review', async () => {
      const agent = await registerAndLogin(email);
      const result = await importStatement(agent, 'review-visa-macro-2026-11');

      await agent.delete(`/api/statement-imports/${result.id}`).expect(204);

      const undone = await agent.get(`/api/statement-imports/${result.id}`).expect(200);
      expect(undone.body.undoneAt).not.toBeNull();
      expect(undone.body.review.groups).toEqual([]);
      await agent.post(`/api/statement-imports/${result.id}/review`).send({ groups: [] }).expect(404);
    });

    // Upcoming Installments (ticket 05) have no API to create them, so these
    // two tests seed them in the database as imports would leave them and
    // read them back there.
    async function seedingContext(importId: string) {
      const { householdId, cardAccountId, startedByUserId } = await prisma.statementImport.findUniqueOrThrow({
        where: { id: importId },
      });
      const upcoming = {
        householdId,
        cardAccountId: cardAccountId!,
        merchantName: 'Sport 78',
        purchaseDate: new Date('2026-10-02'),
        count: 6,
        amount: 10000,
        currency: 'ARS' as const,
        expectedBillingMonth: new Date('2026-12-01'),
      };
      return { householdId, startedByUserId, upcoming };
    }

    it('drops the Upcoming Installments it created', async () => {
      const agent = await registerAndLogin(email);
      const result = await importStatement(agent, 'visa-galicia-2026-11');
      const { householdId, upcoming } = await seedingContext(result.id as string);
      await prisma.upcomingInstallment.create({ data: { ...upcoming, number: 3, sourceStatementImportId: result.id } });

      await agent.delete(`/api/statement-imports/${result.id}`).expect(204);

      expect(await prisma.upcomingInstallment.count({ where: { householdId } })).toBe(0);
    });

    it('restores to PENDING the Upcoming Installments it consumed', async () => {
      const agent = await registerAndLogin(email);
      const result = await importStatement(agent, 'visa-galicia-2026-11');
      const { householdId, startedByUserId, upcoming } = await seedingContext(result.id as string);
      const earlierImport = await prisma.statementImport.create({
        data: { householdId, startedByUserId, kind: 'PDF', fileName: 'oct.pdf', fileHash: 'f'.repeat(64), status: 'COMPLETED' },
      });
      const consumed = await prisma.upcomingInstallment.create({
        data: { ...upcoming, number: 2, sourceStatementImportId: earlierImport.id, consumedByStatementImportId: result.id },
      });

      await agent.delete(`/api/statement-imports/${result.id}`).expect(204);

      const restored = await prisma.upcomingInstallment.findUniqueOrThrow({ where: { id: consumed.id } });
      expect(restored).toMatchObject({ status: 'PENDING', consumedByStatementImportId: null });
    });

    it('refuses to undo twice, or an import that has nothing to undo', async () => {
      const agent = await registerAndLogin(email);
      const result = await importStatement(agent, 'visa-galicia-2026-11');
      const failed = await importStatement(agent, 'not-a-statement');
      await agent.delete(`/api/statement-imports/${result.id}`).expect(204);

      await agent.delete(`/api/statement-imports/${result.id}`).expect(409);
      await agent.delete(`/api/statement-imports/${failed.id}`).expect(409);
    });

    it("is a 404 for another Household's import", async () => {
      const agent = await registerAndLogin(email);
      const outsider = await registerAndLogin('statement-safety-e2e-out@example.com');
      const result = await importStatement(agent, 'visa-galicia-2026-11');

      await outsider.delete(`/api/statement-imports/${result.id}`).expect(404);

      const expenses = await agent.get('/api/expenses').expect(200);
      expect(expenses.body.items).toHaveLength(6);
    });
  });
});
