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
  amount: string;
  currency: 'ARS' | 'USD';
  detail: string | null;
  occurredAt: string;
  statementImportId: string | null;
  installment: { number: number; count: number } | null;
}

interface UpcomingBody {
  merchantName: string;
  number: number;
  count: number;
  amount: string;
  currency: 'ARS' | 'USD';
  expectedBillingMonth: string;
  status: 'PENDING' | 'MISSING' | 'DISMISSED';
}

const OCTOBER = 'bbva-installments-2026-10';
const NOVEMBER = 'bbva-installments-2026-11';

describe('Installments (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const email = 'installments-e2e-lucia@example.com';
  const password = 'correct-horse-battery';

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(STATEMENT_EXTRACTOR)
      .useValue(new FakeStatementExtractor())
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.init();

    prisma = moduleFixture.get(PrismaService);
    await syncSystemCategories(prisma);
  });

  afterEach(async () => {
    await deleteTestUsers(prisma, 'installments-e2e');
    await app.close();
  });

  async function registerAndLogin(userEmail = email) {
    await request(app.getHttpServer()).post('/api/auth/register').send({ email: userEmail, password }).expect(201);
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ email: userEmail, password }).expect(200);
    return agent;
  }

  async function importStatement(agent: Agent, fixture: string) {
    const created = await agent
      .post('/api/statement-imports')
      .attach('files', fixturePdf(fixture), { filename: `${fixture}.pdf`, contentType: 'application/pdf' })
      .expect(202);
    const id = created.body[0].id as string;
    for (let attempt = 0; attempt < 100; attempt++) {
      const response = await agent.get(`/api/statement-imports/${id}`).expect(200);
      if (response.body.status !== 'PROCESSING') return response.body;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`Import ${id} never left PROCESSING`);
  }

  async function expensesOf(agent: Agent): Promise<ExpenseBody[]> {
    const response = await agent.get('/api/expenses').expect(200);
    return response.body.items as ExpenseBody[];
  }

  /** The Household's Upcoming Installments, as "merchant n/m month status". */
  async function upcomingOf(agent: Agent): Promise<string[]> {
    const response = await agent.get('/api/upcoming-installments').expect(200);
    return (response.body as UpcomingBody[])
      .map((upcoming) => `${upcoming.merchantName} ${upcoming.number}/${upcoming.count} ${upcoming.expectedBillingMonth} ${upcoming.status}`)
      .sort();
  }

  describe('a first Statement with installments', () => {
    it('records each billed installment as an Expense, dated as ADR 0007 says, with a "cuota n/m" Detail', async () => {
      const agent = await registerAndLogin();

      const result = await importStatement(agent, OCTOBER);
      expect(result.status).toBe('COMPLETED');

      const expenses = (await expensesOf(agent)).map((expense) => ({
        detail: expense.detail,
        occurredAt: expense.occurredAt.slice(0, 10),
        amount: expense.amount,
        currency: expense.currency,
        installment: expense.installment,
      }));
      expect(expenses).toEqual(
        expect.arrayContaining([
          // 1/n: the purchase date.
          { detail: 'Sport 78 · cuota 1/6', occurredAt: '2026-10-13', amount: '10000', currency: 'ARS', installment: { number: 1, count: 6 } },
          { detail: 'Skillshare · cuota 1/3', occurredAt: '2026-10-05', amount: '12', currency: 'USD', installment: { number: 1, count: 3 } },
          // Later installments: the closing date.
          { detail: 'Zapatería Luis · cuota 3/4', occurredAt: '2026-10-29', amount: '5000', currency: 'ARS', installment: { number: 3, count: 4 } },
          { detail: 'Heladería Cadore · cuota 2/3', occurredAt: '2026-10-29', amount: '4000', currency: 'ARS', installment: { number: 2, count: 3 } },
        ]),
      );
      expect(expenses).toHaveLength(4);
    });

    it('turns the installments still to come into Upcoming Installments, in the line Currency, and announces them', async () => {
      const agent = await registerAndLogin();

      const result = await importStatement(agent, OCTOBER);

      const expected = [
        'Heladería Cadore 3/3 2026-11 PENDING',
        'Skillshare 2/3 2026-11 PENDING',
        'Skillshare 3/3 2026-12 PENDING',
        'Sport 78 2/6 2026-11 PENDING',
        'Sport 78 3/6 2026-12 PENDING',
        'Sport 78 4/6 2027-01 PENDING',
        'Sport 78 5/6 2027-02 PENDING',
        'Sport 78 6/6 2027-03 PENDING',
        'Zapatería Luis 4/4 2026-11 PENDING',
      ];
      expect(await upcomingOf(agent)).toEqual(expected);

      const created = result.created.upcomingInstallments as UpcomingBody[];
      expect(created).toHaveLength(9);
      expect(created).toContainEqual({
        id: expect.any(String),
        cardAccountId: result.statement.cardAccount.id,
        merchantName: 'Skillshare',
        purchaseDate: '2026-10-05',
        number: 2,
        count: 3,
        amount: '12',
        currency: 'USD',
        expectedBillingMonth: '2026-11',
        status: 'PENDING',
      });
    });

    it('stores the Statement\'s per-month "cuotas a vencer" figures with the import', async () => {
      const agent = await registerAndLogin();

      const result = await importStatement(agent, OCTOBER);

      expect(result.statement.upcomingInstallmentTotals).toEqual([
        { month: '2026-11', ARS: '19000.00', USD: '12.00', includesLaterMonths: false },
        { month: '2026-12', ARS: '10000.00', USD: '12.00', includesLaterMonths: false },
        { month: '2027-01', ARS: '10000.00', USD: null, includesLaterMonths: true },
      ]);
    });

    it('never counts Upcoming Installments as spending', async () => {
      const agent = await registerAndLogin();

      const result = await importStatement(agent, OCTOBER);

      expect(result.summary.totals).toEqual({ ARS: '19000.00', USD: '12.00' });
      expect(await expensesOf(agent)).toHaveLength(4);
    });
  });

  describe('the next Statement', () => {
    it('bills the Upcoming Installments it expected instead of duplicating them, and flags those that did not appear', async () => {
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);

      const november = await importStatement(agent, NOVEMBER);
      expect(november.status).toBe('COMPLETED');

      expect(await upcomingOf(agent)).toEqual([
        // Absent from November, which should have billed it.
        'Heladería Cadore 3/3 2026-11 MISSING',
        // A plan first seen mid-way (5/12) gets only the later installments.
        'Mercado Libre 10/12 2027-04 PENDING',
        'Mercado Libre 11/12 2027-05 PENDING',
        'Mercado Libre 12/12 2027-06 PENDING',
        'Mercado Libre 6/12 2026-12 PENDING',
        'Mercado Libre 7/12 2027-01 PENDING',
        'Mercado Libre 8/12 2027-02 PENDING',
        'Mercado Libre 9/12 2027-03 PENDING',
        // Skillshare 2/3, Sport 78 2/6 and Zapatería Luis 4/4 were billed.
        'Skillshare 3/3 2026-12 PENDING',
        'Sport 78 3/6 2026-12 PENDING',
        'Sport 78 4/6 2027-01 PENDING',
        'Sport 78 5/6 2027-02 PENDING',
        'Sport 78 6/6 2027-03 PENDING',
      ]);
      expect(november.created.upcomingInstallments.map((upcoming: UpcomingBody) => upcoming.merchantName)).toEqual(
        Array(7).fill('Mercado Libre'),
      );

      const novemberExpenses = (await expensesOf(agent))
        .filter((expense) => expense.statementImportId === november.id)
        .map((expense) => `${expense.detail} ${expense.occurredAt.slice(0, 10)}`)
        .sort();
      expect(novemberExpenses).toEqual([
        'Mercado Libre · cuota 5/12 2026-11-28',
        'Skillshare · cuota 2/3 2026-11-28',
        'Sport 78 · cuota 2/6 2026-11-28',
        'Zapatería Luis · cuota 4/4 2026-11-28',
      ]);
    });

    it('undoing it restores the Upcoming Installments it billed or flagged, and deletes those it created', async () => {
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);
      const afterOctober = await upcomingOf(agent);
      const november = await importStatement(agent, NOVEMBER);

      await agent.delete(`/api/statement-imports/${november.id}`).expect(204);

      expect(await upcomingOf(agent)).toEqual(afterOctober);
    });

    it('keeps the earlier import from being undone while a later one billed its installments', async () => {
      const agent = await registerAndLogin();
      const october = await importStatement(agent, OCTOBER);
      const november = await importStatement(agent, NOVEMBER);
      const afterNovember = await upcomingOf(agent);

      const refused = await agent.delete(`/api/statement-imports/${october.id}`).expect(409);

      expect(refused.body.message).toBe(
        'Primero deshacé la importación del resumen que cierra el 28/11: ya cobró cuotas de esta.',
      );
      expect(await upcomingOf(agent)).toEqual(afterNovember);
      expect(await expensesOf(agent)).toHaveLength(8);

      await agent.delete(`/api/statement-imports/${november.id}`).expect(204);
      await agent.delete(`/api/statement-imports/${october.id}`).expect(204);
      expect(await upcomingOf(agent)).toEqual([]);
    });

    it('keeps other Households out of its Upcoming Installments', async () => {
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);
      const stranger = await registerAndLogin('installments-e2e-stranger@example.com');

      expect(await upcomingOf(stranger)).toEqual([]);
      await request(app.getHttpServer()).get('/api/upcoming-installments').expect(401);
    });
  });
});
