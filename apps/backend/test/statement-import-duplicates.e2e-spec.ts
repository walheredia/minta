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

interface DuplicateSideBody {
  id: string;
  amount: string;
  currency: 'ARS' | 'USD';
  occurredAt: string;
  detail: string | null;
  category: { id: string; name: string; source: 'SYSTEM' | 'HOUSEHOLD' };
}

interface DuplicateBody {
  imported: DuplicateSideBody;
  manual: DuplicateSideBody & { recordedBy: { id: string; name: string } };
}

interface ExpenseBody {
  id: string;
  amount: string;
  detail: string | null;
}

const EMAIL_FRAGMENT = 'statement-duplicates-e2e';
const FIXTURE = 'duplicates-visa-macro-2026-10';

/**
 * Ticket 07: an imported Expense with the same amount and Currency as a
 * hand-entered Expense of the Household, dated within ±3 days, is a possible
 * duplicate the User resolves during review.
 */
describe('Possible duplicates of hand-entered Expenses (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const password = 'correct-horse-battery';
  let otrosId: string;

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
    const otros = await prisma.systemExpenseCategory.findFirstOrThrow({ where: { name: 'Otros' } });
    otrosId = otros.id;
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

  async function importStatement(agent: Agent, fixture = FIXTURE) {
    const created = await agent
      .post('/api/statement-imports')
      .attach('files', fixturePdf(fixture), { filename: `${fixture}.pdf`, contentType: 'application/pdf' })
      .expect(202);
    return settled(agent, created.body[0].id as string);
  }

  async function enterByHand(
    agent: Agent,
    expense: { amount: string; currency?: 'ARS' | 'USD'; occurredAt: string; detail: string },
  ): Promise<ExpenseBody> {
    const response = await agent
      .post('/api/expenses')
      .send({ currency: 'ARS', category: { source: 'SYSTEM', id: otrosId }, ...expense })
      .expect(201);
    return response.body as ExpenseBody;
  }

  async function expenseDetails(agent: Agent): Promise<string[]> {
    const response = await agent.get('/api/expenses').expect(200);
    return (response.body.items as ExpenseBody[]).map((expense) => expense.detail ?? '').sort();
  }

  describe('flagging possible duplicates', () => {
    it('pairs each imported Expense with the hand-entered ones of equal amount and Currency within 3 days', async () => {
      const agent = await registerAndLogin('flag');
      const coto = await enterByHand(agent, { amount: '40000', occurredAt: '2026-10-08', detail: 'Súper' });
      const nafta = await enterByHand(agent, { amount: '30000', occurredAt: '2026-10-15', detail: 'Nafta' });
      await enterByHand(agent, { amount: '40000', occurredAt: '2026-10-10', detail: 'Cuatro días después' });
      await enterByHand(agent, { amount: '40000', currency: 'USD', occurredAt: '2026-10-06', detail: 'En dólares' });
      await enterByHand(agent, { amount: '39999', occurredAt: '2026-10-06', detail: 'Otro monto' });

      const result = await importStatement(agent);

      expect(result).toMatchObject({ status: 'READY_FOR_REVIEW', summary: { pendingReviewCount: 0 } });
      const duplicates = result.review.duplicates as DuplicateBody[];
      expect(duplicates).toHaveLength(2);
      const [first, second] = duplicates;
      expect(first).toMatchObject({
        imported: { amount: '40000', currency: 'ARS', occurredAt: '2026-10-06T00:00:00.000Z', detail: 'Coto' },
        manual: {
          id: coto.id,
          amount: '40000',
          currency: 'ARS',
          occurredAt: '2026-10-08T00:00:00.000Z',
          detail: 'Súper',
          category: { name: 'Otros', source: 'SYSTEM' },
          recordedBy: { name: `${EMAIL_FRAGMENT}-flag` },
        },
      });
      expect(first.imported.category).toMatchObject({ name: 'Supermercado' });
      expect(second).toMatchObject({ imported: { detail: 'YPF' }, manual: { id: nafta.id, detail: 'Nafta' } });
    });

    it('completes the import when no hand-entered Expense matches', async () => {
      const agent = await registerAndLogin('none');
      await enterByHand(agent, { amount: '40000', occurredAt: '2026-10-20', detail: 'Mucho después' });

      const result = await importStatement(agent);

      expect(result.status).toBe('COMPLETED');
      expect(result.review.duplicates).toEqual([]);
    });

    it('never pairs Expenses recorded by an import, nor another Household’s', async () => {
      const agent = await registerAndLogin('scope');
      const outsider = await registerAndLogin('scope-outsider');
      await enterByHand(outsider, { amount: '40000', occurredAt: '2026-10-06', detail: 'Ajeno' });
      const earlier = await importStatement(agent, 'review-visa-macro-2026-11');
      expect(earlier.review.duplicates).toEqual([]);

      const result = await importStatement(agent);

      expect(result.status).toBe('COMPLETED');
      expect(result.review.duplicates).toEqual([]);
    });
  });

  describe('resolving possible duplicates', () => {
    async function withDuplicates(name: string) {
      const agent = await registerAndLogin(name);
      await enterByHand(agent, { amount: '40000', occurredAt: '2026-10-08', detail: 'Súper' });
      await enterByHand(agent, { amount: '30000', occurredAt: '2026-10-15', detail: 'Nafta' });
      const result = await importStatement(agent);
      const [coto, nafta] = result.review.duplicates as DuplicateBody[];
      return { agent, id: result.id as string, coto, nafta };
    }

    function decision(pair: DuplicateBody, keep: 'IMPORTED' | 'BOTH') {
      return { importedExpenseId: pair.imported.id, manualExpenseId: pair.manual.id, keep };
    }

    it('keeping the imported one deletes the hand-entered Expense; keeping both leaves both', async () => {
      const { agent, id, coto, nafta } = await withDuplicates('resolve');

      const reviewed = await agent
        .post(`/api/statement-imports/${id}/review`)
        .send({ duplicates: [decision(coto, 'IMPORTED'), decision(nafta, 'BOTH')] })
        .expect(200);

      expect(reviewed.body).toMatchObject({ status: 'COMPLETED', review: { groups: [], duplicates: [] } });
      expect(await expenseDetails(agent)).toEqual(['Coto', 'Nafta', 'YPF']);
    });

    it('stays in review while a pair is left for later', async () => {
      const { agent, id, coto } = await withDuplicates('later');

      const reviewed = await agent
        .post(`/api/statement-imports/${id}/review`)
        .send({ duplicates: [decision(coto, 'BOTH')] })
        .expect(200);

      expect(reviewed.body.status).toBe('READY_FOR_REVIEW');
      expect((reviewed.body.review.duplicates as DuplicateBody[]).map((pair) => pair.manual.detail)).toEqual(['Nafta']);
      expect(await expenseDetails(agent)).toEqual(['Coto', 'Nafta', 'Súper', 'YPF']);
    });

    it('rejects a pair that is not a possible duplicate of this import', async () => {
      const { agent, id, coto, nafta } = await withDuplicates('unknown');

      await agent
        .post(`/api/statement-imports/${id}/review`)
        .send({
          duplicates: [{ importedExpenseId: coto.imported.id, manualExpenseId: nafta.manual.id, keep: 'IMPORTED' }],
        })
        .expect(400);

      expect(await expenseDetails(agent)).toEqual(['Coto', 'Nafta', 'Súper', 'YPF']);
    });

    it('undoing the import brings back the hand-entered Expense it replaced', async () => {
      const { agent, id, coto, nafta } = await withDuplicates('undo');
      await agent
        .post(`/api/statement-imports/${id}/review`)
        .send({ duplicates: [decision(coto, 'IMPORTED'), decision(nafta, 'BOTH')] })
        .expect(200);

      await agent.delete(`/api/statement-imports/${id}`).expect(204);

      const expenses = await agent.get('/api/expenses').expect(200);
      expect(expenses.body.items).toEqual([
        expect.objectContaining({ id: nafta.manual.id, detail: 'Nafta' }),
        expect.objectContaining({
          id: coto.manual.id,
          amount: '40000',
          currency: 'ARS',
          occurredAt: '2026-10-08T00:00:00.000Z',
          detail: 'Súper',
          category: expect.objectContaining({ name: 'Otros', source: 'SYSTEM' }),
        }),
      ]);
    });

    it('drops the pair when the hand-entered Expense is deleted from Gastos, completing the import', async () => {
      const { agent, id, coto, nafta } = await withDuplicates('deleted');

      await agent.delete(`/api/expenses/${coto.manual.id}`).expect(204);
      await agent.delete(`/api/expenses/${nafta.manual.id}`).expect(204);

      const result = await agent.get(`/api/statement-imports/${id}`).expect(200);
      expect(result.body).toMatchObject({ status: 'COMPLETED', review: { duplicates: [] } });
    });
  });
});
