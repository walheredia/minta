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
  detail: string | null;
  category: { id: string; name: string; source: 'SYSTEM' | 'HOUSEHOLD' };
  merchant: { key: string | null; name: string } | null;
  statementImportId: string | null;
  pendingReview: boolean;
}

interface ReviewGroupBody {
  merchantKey: string | null;
  merchantName: string;
  total: { ARS: string; USD: string };
  category: { id: string; name: string; source: 'SYSTEM' | 'HOUSEHOLD' };
  expenses: {
    id: string;
    amount: string;
    currency: 'ARS' | 'USD';
    occurredAt: string;
    detail: string | null;
    category: { id: string; name: string; source: string };
  }[];
}

const EMAIL_FRAGMENT = 'statement-review-e2e';

/**
 * Ticket 04: Pending Review, the review of an import grouped by Merchant,
 * and the Merchant Rules it teaches.
 */
describe('Statement Import review and Merchant Rules (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const password = 'correct-horse-battery';
  let categoryIds: Map<string, string>;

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
    const system = await prisma.systemExpenseCategory.findMany({ select: { id: true, name: true } });
    categoryIds = new Map(system.map((category) => [category.name, category.id]));
  });

  afterEach(async () => {
    await deleteTestUsers(prisma, EMAIL_FRAGMENT);
    await app.close();
  });

  function system(name: string) {
    const id = categoryIds.get(name);
    if (!id) throw new Error(`No System Category "${name}"`);
    return { source: 'SYSTEM' as const, id };
  }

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

  async function importStatement(agent: Agent, fixture: string) {
    const created = await agent
      .post('/api/statement-imports')
      .attach('files', fixturePdf(fixture), { filename: `${fixture}.pdf`, contentType: 'application/pdf' })
      .expect(202);
    return settled(agent, created.body[0].id as string);
  }

  async function expensesOf(agent: Agent, query = ''): Promise<ExpenseBody[]> {
    const response = await agent.get(`/api/expenses${query}`).expect(200);
    return response.body.items as ExpenseBody[];
  }

  function groupNamed(groups: ReviewGroupBody[], merchantName: string): ReviewGroupBody {
    const group = groups.find((candidate) => candidate.merchantName === merchantName);
    if (!group) throw new Error(`No review group "${merchantName}"`);
    return group;
  }

  describe('classifying an import', () => {
    it('records unsure lines with the best guess, marked Pending Review, and ends ready for review', async () => {
      const agent = await registerAndLogin('unsure');

      const result = await importStatement(agent, 'review-visa-macro-2026-11');

      expect(result).toMatchObject({
        status: 'READY_FOR_REVIEW',
        summary: { expenseCount: 5, pendingReviewCount: 4 },
      });
      const expenses = await expensesOf(agent);
      const coto = expenses.find((expense) => expense.detail === 'Coto')!;
      expect(coto).toMatchObject({ pendingReview: false, category: { name: 'Supermercado' } });
      const pending = expenses.filter((expense) => expense.pendingReview);
      expect(pending.map((expense) => expense.detail).sort((a, b) => a!.localeCompare(b!))).toEqual([
        'Kiosco El Pato',
        'MercadoLibre',
        'MercadoLibre',
        'MercadoLibre',
      ]);
      expect(pending.every((expense) => expense.category.name === 'Otros')).toBe(true);
    });

    it('groups the pending Expenses by Merchant, with their count, total and best guess', async () => {
      const agent = await registerAndLogin('groups');

      const result = await importStatement(agent, 'review-visa-macro-2026-11');

      const groups = result.review.groups as ReviewGroupBody[];
      expect(groups.map((group) => group.merchantName)).toEqual(['MercadoLibre', 'Kiosco El Pato']);
      const mercadoLibre = groupNamed(groups, 'MercadoLibre');
      expect(mercadoLibre).toMatchObject({
        merchantKey: 'MERCADOLIBRE',
        total: { ARS: '45000.00', USD: '0.00' },
        category: { name: 'Otros', source: 'SYSTEM' },
      });
      expect(mercadoLibre.expenses).toHaveLength(3);
    });

    it('completes an import where Claude was sure of every line', async () => {
      const agent = await registerAndLogin('sure');

      const result = await importStatement(agent, 'visa-galicia-2026-11');

      expect(result.status).toBe('COMPLETED');
      expect(result.review.groups).toEqual([]);
    });
  });

  describe('reviewing an import', () => {
    async function readyForReview(name: string) {
      const agent = await registerAndLogin(name);
      const result = await importStatement(agent, 'review-visa-macro-2026-11');
      const groups = result.review.groups as ReviewGroupBody[];
      return {
        agent,
        id: result.id as string,
        mercadoLibre: groupNamed(groups, 'MercadoLibre'),
        kiosco: groupNamed(groups, 'Kiosco El Pato'),
      };
    }

    it('classifies every Expense of a group at once and stops them being pending', async () => {
      const { agent, id, mercadoLibre, kiosco } = await readyForReview('classify');

      const reviewed = await agent
        .post(`/api/statement-imports/${id}/review`)
        .send({
          groups: [
            { merchantKey: mercadoLibre.merchantKey, category: system('Electrónica'), remember: false, overrides: [] },
            { merchantKey: kiosco.merchantKey, category: system('Kiosco'), remember: false, overrides: [] },
          ],
        })
        .expect(200);

      expect(reviewed.body).toMatchObject({
        status: 'COMPLETED',
        summary: { pendingReviewCount: 0 },
        review: { groups: [] },
      });
      const expenses = await expensesOf(agent);
      const mercadoLibreExpenses = expenses.filter((expense) => expense.detail === 'MercadoLibre');
      expect(mercadoLibreExpenses.map((expense) => expense.category.name)).toEqual([
        'Electrónica',
        'Electrónica',
        'Electrónica',
      ]);
      expect(expenses.every((expense) => !expense.pendingReview)).toBe(true);
    });

    it('applies an override to one line of a group', async () => {
      const { agent, id, mercadoLibre } = await readyForReview('override');
      const [first, second] = mercadoLibre.expenses;

      await agent
        .post(`/api/statement-imports/${id}/review`)
        .send({
          groups: [
            {
              merchantKey: mercadoLibre.merchantKey,
              category: system('Electrónica'),
              remember: false,
              overrides: [{ expenseId: second.id, category: system('Libros') }],
            },
          ],
        })
        .expect(200);

      const expenses = await expensesOf(agent);
      expect(expenses.find((expense) => expense.id === first.id)!.category.name).toBe('Electrónica');
      expect(expenses.find((expense) => expense.id === second.id)).toMatchObject({
        category: { name: 'Libros' },
        pendingReview: false,
      });
    });

    it('leaves the groups not sent pending, and the import ready for review', async () => {
      const { agent, id, mercadoLibre } = await readyForReview('partial');

      const reviewed = await agent
        .post(`/api/statement-imports/${id}/review`)
        .send({
          groups: [{ merchantKey: mercadoLibre.merchantKey, category: system('Electrónica'), remember: true, overrides: [] }],
        })
        .expect(200);

      expect(reviewed.body.status).toBe('READY_FOR_REVIEW');
      expect((reviewed.body.review.groups as ReviewGroupBody[]).map((group) => group.merchantName)).toEqual([
        'Kiosco El Pato',
      ]);
    });

    it('creates a new category through review', async () => {
      const { agent, id, kiosco } = await readyForReview('new-category');

      await agent
        .post(`/api/statement-imports/${id}/review`)
        .send({
          groups: [
            { merchantKey: kiosco.merchantKey, category: { source: 'NEW', name: 'golosinas' }, remember: true, overrides: [] },
          ],
        })
        .expect(200);

      const expenses = await expensesOf(agent);
      expect(expenses.find((expense) => expense.detail === 'Kiosco El Pato')!.category).toMatchObject({
        name: 'Golosinas',
        source: 'HOUSEHOLD',
      });
    });

    it('rejects an override of an Expense outside the import', async () => {
      const { agent, id, mercadoLibre } = await readyForReview('foreign-override');
      const manual = await agent
        .post('/api/expenses')
        .send({ amount: 100, currency: 'ARS', category: system('Kiosco'), detail: null, occurredAt: '2026-11-01' })
        .expect(201);

      await agent
        .post(`/api/statement-imports/${id}/review`)
        .send({
          groups: [
            {
              merchantKey: mercadoLibre.merchantKey,
              category: system('Electrónica'),
              remember: false,
              overrides: [{ expenseId: manual.body.id, category: system('Libros') }],
            },
          ],
        })
        .expect(400);
    });
  });

  describe('Merchant Rules', () => {
    it('classifies the same Merchant on the next import with the remembered rule, not pending', async () => {
      const agent = await registerAndLogin('learn');
      const first = await importStatement(agent, 'review-visa-macro-2026-11');
      const groups = first.review.groups as ReviewGroupBody[];
      await agent
        .post(`/api/statement-imports/${first.id}/review`)
        .send({
          groups: [
            { merchantKey: groupNamed(groups, 'MercadoLibre').merchantKey, category: system('Electrónica'), remember: true, overrides: [] },
            { merchantKey: groupNamed(groups, 'Kiosco El Pato').merchantKey, category: system('Kiosco'), remember: false, overrides: [] },
          ],
        })
        .expect(200);

      const second = await importStatement(agent, 'review-visa-macro-2026-12');

      expect(second).toMatchObject({ status: 'READY_FOR_REVIEW', summary: { pendingReviewCount: 1 } });
      expect((second.review.groups as ReviewGroupBody[]).map((group) => group.merchantName)).toEqual(['Kiosco El Pato']);
      const learnt = (await expensesOf(agent)).find(
        (expense) => expense.statementImportId === second.id && expense.detail === 'MercadoLibre',
      )!;
      expect(learnt).toMatchObject({ pendingReview: false, category: { name: 'Electrónica' } });
    });

    it('updates a remembered rule when the Merchant is classified again', async () => {
      const agent = await registerAndLogin('relearn');
      const first = await importStatement(agent, 'review-visa-macro-2026-11');
      const key = groupNamed(first.review.groups, 'Kiosco El Pato').merchantKey;
      await agent
        .post(`/api/statement-imports/${first.id}/review`)
        .send({ groups: [{ merchantKey: key, category: system('Otros'), remember: true, overrides: [] }] })
        .expect(200);
      const [kioscoExpense] = (await expensesOf(agent)).filter((expense) => expense.detail === 'Kiosco El Pato');

      await agent
        .patch(`/api/expenses/${kioscoExpense.id}`)
        .send({ category: system('Kiosco'), rememberForMerchant: true })
        .expect(200);

      const second = await importStatement(agent, 'review-visa-macro-2026-12');
      const kiosco = (await expensesOf(agent)).find(
        (expense) => expense.statementImportId === second.id && expense.detail === 'Kiosco El Pato',
      )!;
      expect(kiosco).toMatchObject({ pendingReview: false, category: { name: 'Kiosco' } });
    });

    it("never applies another Household's rules", async () => {
      const agentA = await registerAndLogin('rules-a');
      const first = await importStatement(agentA, 'review-visa-macro-2026-11');
      await agentA
        .post(`/api/statement-imports/${first.id}/review`)
        .send({
          groups: [
            { merchantKey: groupNamed(first.review.groups, 'MercadoLibre').merchantKey, category: system('Electrónica'), remember: true, overrides: [] },
          ],
        })
        .expect(200);
      const agentB = await registerAndLogin('rules-b');

      const imported = await importStatement(agentB, 'review-visa-macro-2026-12');

      expect((imported.review.groups as ReviewGroupBody[]).map((group) => group.merchantName)).toEqual([
        'MercadoLibre',
        'Kiosco El Pato',
      ]);
    });

    it("keeps another Household's import and categories out of reach", async () => {
      const agentA = await registerAndLogin('scope-a');
      const imported = await importStatement(agentA, 'review-visa-macro-2026-11');
      const key = groupNamed(imported.review.groups, 'MercadoLibre').merchantKey;
      const agentB = await registerAndLogin('scope-b');
      const created = await agentB
        .post('/api/expenses')
        .send({ amount: 1, currency: 'ARS', category: { source: 'NEW', name: 'Secreto de B' }, detail: null, occurredAt: '2026-11-01' })
        .expect(201);

      await agentB
        .post(`/api/statement-imports/${imported.id}/review`)
        .send({ groups: [{ merchantKey: key, category: system('Electrónica'), remember: true, overrides: [] }] })
        .expect(404);
      await agentA
        .post(`/api/statement-imports/${imported.id}/review`)
        .send({ groups: [{ merchantKey: key, category: created.body.category, remember: true, overrides: [] }] })
        .expect(400);
      expect((await agentA.get(`/api/statement-imports/${imported.id}`).expect(200)).body.status).toBe(
        'READY_FOR_REVIEW',
      );
    });
  });

  describe('pending Expenses on Gastos', () => {
    it('lists only the pending Expenses and counts them, pointing at the oldest import to review', async () => {
      const agent = await registerAndLogin('pending');
      const imported = await importStatement(agent, 'review-visa-macro-2026-11');

      const pending = await expensesOf(agent, '?pendingReview=true');
      const count = await agent.get('/api/expenses/pending-review/count').expect(200);

      expect(pending).toHaveLength(4);
      expect(pending.every((expense) => expense.pendingReview)).toBe(true);
      expect(count.body).toEqual({ count: 4, statementImportId: imported.id });
    });

    it('counts nothing for a Household with nothing to review', async () => {
      const agent = await registerAndLogin('nothing-pending');

      const count = await agent.get('/api/expenses/pending-review/count').expect(200);

      expect(count.body).toEqual({ count: 0, statementImportId: null });
    });

    it('editing the category of a pending Expense reviews it, and can remember it for its Merchant', async () => {
      const agent = await registerAndLogin('patch');
      const imported = await importStatement(agent, 'review-visa-macro-2026-11');
      const [kiosco] = groupNamed(imported.review.groups, 'Kiosco El Pato').expenses;

      const updated = await agent
        .patch(`/api/expenses/${kiosco.id}`)
        .send({ category: system('Kiosco'), rememberForMerchant: true })
        .expect(200);

      expect(updated.body).toMatchObject({ pendingReview: false, category: { name: 'Kiosco' } });
      const count = await agent.get('/api/expenses/pending-review/count').expect(200);
      expect(count.body.count).toBe(3);
      const next = await importStatement(agent, 'review-visa-macro-2026-12');
      expect((next.review.groups as ReviewGroupBody[]).map((group) => group.merchantName)).toEqual(['MercadoLibre']);
    });

    it('completes the import when its last pending Expense is edited', async () => {
      const agent = await registerAndLogin('patch-last');
      const imported = await importStatement(agent, 'review-visa-macro-2026-11');
      const key = groupNamed(imported.review.groups, 'MercadoLibre').merchantKey;
      await agent
        .post(`/api/statement-imports/${imported.id}/review`)
        .send({ groups: [{ merchantKey: key, category: system('Electrónica'), remember: false, overrides: [] }] })
        .expect(200);
      const [kiosco] = groupNamed(imported.review.groups, 'Kiosco El Pato').expenses;

      await agent.patch(`/api/expenses/${kiosco.id}`).send({ category: system('Kiosco') }).expect(200);

      expect((await agent.get(`/api/statement-imports/${imported.id}`).expect(200)).body.status).toBe('COMPLETED');
    });

    it('refuses to remember a rule for a hand-entered Expense', async () => {
      const agent = await registerAndLogin('patch-manual');
      const manual = await agent
        .post('/api/expenses')
        .send({ amount: 100, currency: 'ARS', category: system('Kiosco'), detail: null, occurredAt: '2026-11-01' })
        .expect(201);

      await agent
        .patch(`/api/expenses/${manual.body.id}`)
        .send({ category: system('Otros'), rememberForMerchant: true })
        .expect(400);
    });
  });
});
