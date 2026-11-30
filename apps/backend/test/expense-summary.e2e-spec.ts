import 'dotenv/config';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { syncSystemCategories } from './../src/expense-categories/system-categories.sync.js';
import { deleteTestUsers } from './cleanup.js';

describe('GET /api/expenses/summary (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let supermercado: { source: 'SYSTEM'; id: string };
  const password = 'correct-horse-battery';

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.init();

    prisma = moduleFixture.get(PrismaService);
    await syncSystemCategories(prisma);
    const category = await prisma.systemExpenseCategory.findUniqueOrThrow({
      where: { normalizedKey: 'supermercado' },
    });
    supermercado = { source: 'SYSTEM', id: category.id };
  });

  afterEach(async () => {
    await deleteTestUsers(prisma, 'expense-summary-e2e');
    await app.close();
  });

  async function registerAndLogin(email: string) {
    await request(app.getHttpServer()).post('/api/auth/register').send({ email, password }).expect(201);
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ email, password }).expect(200);
    return agent;
  }

  async function record(
    agent: ReturnType<typeof request.agent>,
    amount: string,
    currency: 'ARS' | 'USD',
    occurredAt: string,
  ) {
    await agent
      .post('/api/expenses')
      .send({ amount, currency, category: supermercado, occurredAt })
      .expect(201);
  }

  it('totals and counts each Currency separately for the month, and counts every Expense of the Household', async () => {
    const agent = await registerAndLogin('expense-summary-e2e-totals@example.com');
    await record(agent, '1200.50', 'ARS', '2026-03-01');
    await record(agent, '800', 'ARS', '2026-03-31');
    await record(agent, '15.25', 'USD', '2026-03-15');
    // Outside March 2026: counted in totalCount only.
    await record(agent, '999', 'ARS', '2026-02-28');
    await record(agent, '999', 'USD', '2026-04-01');

    const response = await agent.get('/api/expenses/summary?month=2026-03').expect(200);

    expect(response.body).toEqual({
      month: '2026-03',
      totalCount: 5,
      currencies: {
        ARS: { total: '2000.50', count: 2 },
        USD: { total: '15.25', count: 1 },
      },
    });
  });

  it('reports zero for a Currency with no Expenses in the month', async () => {
    const agent = await registerAndLogin('expense-summary-e2e-zero@example.com');
    await record(agent, '100', 'ARS', '2026-03-10');

    const response = await agent.get('/api/expenses/summary?month=2026-03').expect(200);

    expect(response.body.currencies.USD).toEqual({ total: '0.00', count: 0 });
  });

  it('defaults to the current month (UTC)', async () => {
    const agent = await registerAndLogin('expense-summary-e2e-default@example.com');
    const now = new Date();
    const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    await record(agent, '300', 'ARS', `${month}-01`);

    const response = await agent.get('/api/expenses/summary').expect(200);

    expect(response.body).toMatchObject({ month, currencies: { ARS: { total: '300.00', count: 1 } } });
  });

  it("never includes another Household's Expenses", async () => {
    const agent = await registerAndLogin('expense-summary-e2e-mine@example.com');
    const outsider = await registerAndLogin('expense-summary-e2e-outsider@example.com');
    await record(agent, '100', 'ARS', '2026-03-10');
    await record(outsider, '5000', 'ARS', '2026-03-10');
    await record(outsider, '50', 'USD', '2026-03-11');

    const response = await agent.get('/api/expenses/summary?month=2026-03').expect(200);

    expect(response.body).toEqual({
      month: '2026-03',
      totalCount: 1,
      currencies: { ARS: { total: '100.00', count: 1 }, USD: { total: '0.00', count: 0 } },
    });
  });

  it('rejects a malformed month', async () => {
    const agent = await registerAndLogin('expense-summary-e2e-malformed@example.com');

    await agent.get('/api/expenses/summary?month=2026-13').expect(400);
    await agent.get('/api/expenses/summary?month=marzo').expect(400);
  });

  it('returns 401 without a valid session', async () => {
    await request(app.getHttpServer()).get('/api/expenses/summary').expect(401);
  });
});
