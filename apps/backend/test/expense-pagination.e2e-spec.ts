import 'dotenv/config';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { syncSystemCategories } from './../src/expense-categories/system-categories.sync.js';
import { deleteTestUsers } from './cleanup.js';

type Agent = ReturnType<typeof request.agent>;
interface Page {
  items: { id: string; occurredAt: string; detail: string | null; pendingReview: boolean }[];
  nextCursor: string | null;
}

describe('GET /api/expenses pagination (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let supermercadoId: string;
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
    supermercadoId = category.id;
  });

  afterEach(async () => {
    await deleteTestUsers(prisma, 'expense-pagination-e2e');
    await app.close();
  });

  async function registerAndLogin(email: string) {
    await request(app.getHttpServer()).post('/api/auth/register').send({ email, password }).expect(201);
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ email, password }).expect(200);
    return agent;
  }

  /** Test setup only: bulk-inserts the User's Expenses, `detail` numbered from 0. */
  async function seedExpenses(email: string, dates: string[], extra: { pendingReview?: boolean } = {}) {
    const member = await prisma.householdMember.findFirstOrThrow({ where: { user: { email } } });
    await prisma.expense.createMany({
      data: dates.map((date, index) => ({
        amount: 100,
        currency: 'ARS' as const,
        detail: `#${index}`,
        occurredAt: new Date(`${date}T00:00:00.000Z`),
        householdId: member.householdId,
        userId: member.userId,
        systemCategoryId: supermercadoId,
        ...extra,
      })),
    });
  }

  /** `count` consecutive days going back from 2026-06-30. */
  function distinctDates(count: number): string[] {
    return Array.from({ length: count }, (_, index) =>
      new Date(Date.UTC(2026, 5, 30) - index * 86_400_000).toISOString().slice(0, 10),
    );
  }

  async function page(agent: Agent, query: string): Promise<Page> {
    return (await agent.get(`/api/expenses${query}`).expect(200)).body as Page;
  }

  async function allPages(agent: Agent, query = ''): Promise<Page[]> {
    const pages = [await page(agent, `?${query}`)];
    while (pages.at(-1)!.nextCursor) {
      const cursor = encodeURIComponent(pages.at(-1)!.nextCursor!);
      pages.push(await page(agent, `?${query}${query ? '&' : ''}cursor=${cursor}`));
    }
    return pages;
  }

  it('serves the newest 25 first, then the next pages until nextCursor is null', async () => {
    const email = 'expense-pagination-e2e-pages@example.com';
    const agent = await registerAndLogin(email);
    // #0 is the newest (2026-06-30), #59 the oldest.
    await seedExpenses(email, distinctDates(60));

    const pages = await allPages(agent);

    expect(pages.map((p) => p.items.length)).toEqual([25, 25, 10]);
    expect(pages.at(-1)!.nextCursor).toBeNull();
    const details = pages.flatMap((p) => p.items.map((item) => item.detail));
    expect(details).toEqual(Array.from({ length: 60 }, (_, index) => `#${index}`));
  });

  it('never repeats or skips an Expense when one is recorded between pages', async () => {
    const email = 'expense-pagination-e2e-concurrent@example.com';
    const agent = await registerAndLogin(email);
    await seedExpenses(email, distinctDates(30));

    const first = await page(agent, '');
    // One newer than everything loaded, one among the Expenses still to come.
    for (const [detail, occurredAt] of [
      ['newest', '2026-07-15'],
      ['older', '2026-06-03'],
    ]) {
      await agent
        .post('/api/expenses')
        .send({ amount: 1, currency: 'ARS', category: { source: 'SYSTEM', id: supermercadoId }, detail, occurredAt })
        .expect(201);
    }
    const second = await page(agent, `?cursor=${encodeURIComponent(first.nextCursor!)}`);

    expect(first.items.map((item) => item.detail)).toEqual(Array.from({ length: 25 }, (_, index) => `#${index}`));
    // 2026-06-03 is #27's date; ties go by id, so only its place among them varies.
    expect(second.items.map((item) => item.detail)).toHaveLength(6);
    expect(second.items.map((item) => item.detail)).toEqual(
      expect.arrayContaining(['#25', '#26', '#27', '#28', '#29', 'older']),
    );
    expect(second.items.map((item) => item.detail).slice(0, 2)).toEqual(['#25', '#26']);
    expect(second.nextCursor).toBeNull();
  });

  it('orders Expenses on the same date by id, across pages', async () => {
    const email = 'expense-pagination-e2e-ties@example.com';
    const agent = await registerAndLogin(email);
    await seedExpenses(email, Array.from({ length: 5 }, () => '2026-03-10'));

    const pages = await allPages(agent, 'limit=2');

    const ids = pages.flatMap((p) => p.items.map((item) => item.id));
    expect(pages.map((p) => p.items.length)).toEqual([2, 2, 1]);
    expect(ids).toEqual([...ids].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)));
    expect(new Set(ids).size).toBe(5);
  });

  it('defaults to 25 per page and serves at most 100', async () => {
    const email = 'expense-pagination-e2e-limit@example.com';
    const agent = await registerAndLogin(email);
    await seedExpenses(email, distinctDates(105));

    expect((await page(agent, '')).items).toHaveLength(25);
    expect((await page(agent, '?limit=500')).items).toHaveLength(100);
    expect((await page(agent, '?limit=3')).items).toHaveLength(3);
    expect((await page(agent, '?limit=0')).items).toHaveLength(1);
  });

  it('rejects a cursor it did not issue', async () => {
    const agent = await registerAndLogin('expense-pagination-e2e-cursor@example.com');
    const notOurs = Buffer.from(JSON.stringify({ hello: 'world' })).toString('base64url');

    await agent.get('/api/expenses?cursor=not-a-cursor').expect(400);
    await agent.get(`/api/expenses?cursor=${notOurs}`).expect(400);
    await agent.get('/api/expenses?limit=abc').expect(400);
  });

  it('paginates the Pending Review Expenses with the same shape', async () => {
    const email = 'expense-pagination-e2e-pending@example.com';
    const agent = await registerAndLogin(email);
    await seedExpenses(email, distinctDates(4));
    await seedExpenses(email, distinctDates(3), { pendingReview: true });

    const pages = await allPages(agent, 'pendingReview=true&limit=2');

    expect(pages.map((p) => p.items.length)).toEqual([2, 1]);
    expect(pages.flatMap((p) => p.items).every((item) => item.pendingReview)).toBe(true);
  });

  it("never serves another Household's Expenses", async () => {
    const email = 'expense-pagination-e2e-mine@example.com';
    await registerAndLogin(email);
    await seedExpenses(email, distinctDates(30));
    const outsider = await registerAndLogin('expense-pagination-e2e-outsider@example.com');

    expect(await page(outsider, '')).toEqual({ items: [], nextCursor: null });
  });
});
