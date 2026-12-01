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

interface CurrencyCommitment {
  amount: string;
  declared: string | null;
  fromInstallments: string | null;
}

interface AccountMonthCommitment {
  month: string;
  kind: 'paid' | 'due' | 'floor';
  statementId: string | null;
  ARS: CurrencyCommitment | null;
  USD: CurrencyCommitment | null;
}

type Subtotals = { paid: string | null; due: string | null; floor: string | null } | null;

interface UpcomingBody {
  id: string;
  merchantName: string;
  number: number;
  count: number;
  status: string;
}

interface PaymentBody {
  amountArs: string | null;
  amountUsd: string | null;
  kind: 'FULL' | 'PARTIAL';
  paidOn: string;
}

interface CardAccountBody {
  id: string;
  alias: string | null;
  displayName: string;
  issuer: string;
  accountSuffix: string | null;
  cards: {
    label: string;
    network: string | null;
    lastFour: string | null;
    additional: boolean;
    cardholder: { id: string; name: string };
  }[];
  recentStatements: {
    id: string;
    closingDate: string;
    dueDate: string;
    balanceDue: { ARS: string | null; USD: string | null };
    payment: PaymentBody | null;
  }[];
  commitments: AccountMonthCommitment[];
  missingStatementMonth: string | null;
  upcomingInstallments: UpcomingBody[];
}

interface CardAccountsBody {
  commitment: { currentMonth: string; months: { month: string; ARS: Subtotals; USD: Subtotals }[] };
  cardAccounts: CardAccountBody[];
  cardholders: { id: string; name: string; user: { id: string; name: string } | null }[];
  members: { id: string; name: string }[];
}

const OCTOBER = 'bbva-installments-2026-10';
const GALICIA = 'visa-galicia-2026-11';
const NOVEMBER = 'bbva-installments-2026-11';

describe('Card Accounts (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const fragment = 'card-accounts-e2e';
  const email = `${fragment}-lucia@example.com`;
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
    vi.useRealTimers();
    await deleteTestUsers(prisma, fragment);
    await app.close();
  });

  async function registerAndLogin(userEmail = email) {
    await request(app.getHttpServer()).post('/api/auth/register').send({ email: userEmail, password }).expect(201);
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ email: userEmail, password }).expect(200);
    return agent;
  }

  /** Moves `memberEmail` into `ownerEmail`'s Household. */
  async function joinHousehold(memberEmail: string, ownerEmail: string) {
    const owner = await prisma.householdMember.findFirstOrThrow({ where: { user: { email: ownerEmail } } });
    const member = await prisma.householdMember.findFirstOrThrow({ where: { user: { email: memberEmail } } });
    await prisma.householdMember.update({ where: { id: member.id }, data: { householdId: owner.householdId } });
    await prisma.household.delete({ where: { id: member.householdId } });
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

  async function cardAccountsOf(agent: Agent): Promise<CardAccountsBody> {
    const response = await agent.get('/api/card-accounts').expect(200);
    return response.body as CardAccountsBody;
  }

  /** Freezes "today" (only `Date`; timers stay real so imports still poll). */
  function today(isoDate: string) {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${isoDate}T12:00:00-03:00`));
  }

  describe('GET /api/card-accounts: Commitment', () => {
    it('counts an imported Statement with its balance due in the month it is due, from today on', async () => {
      today('2026-12-01');
      const agent = await registerAndLogin();
      const imported = await importStatement(agent, GALICIA);

      const body = await cardAccountsOf(agent);

      // Galicia closes 2026-11-28 and is due 2026-12-10: $ 96.800,50 and US$ 1,99.
      expect(body.commitment.currentMonth).toBe('2026-12');
      expect(body.commitment.months).toEqual([
        { month: '2026-12', ARS: { paid: null, due: '96800.50', floor: null }, USD: { paid: null, due: '1.99', floor: null } },
        { month: '2027-01', ARS: null, USD: null },
        { month: '2027-02', ARS: null, USD: null },
      ]);
      expect(body.cardAccounts[0].commitments).toEqual([
        {
          month: '2026-12',
          kind: 'due',
          statementId: imported.id,
          ARS: { amount: '96800.50', declared: null, fromInstallments: null },
          USD: { amount: '1.99', declared: null, fromInstallments: null },
        },
      ]);
    });

    it("counts Statements not imported yet with their floor, a month after they close, until the last known installment", async () => {
      today('2026-12-01');
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);

      const body = await cardAccountsOf(agent);

      // October (closes 10-29, due 11-11) is due before December: it doesn't count.
      // Its "cuotas a vencer": Nov ARS 19000 / USD 12, Dec ARS 10000 / USD 12, then Jan grouped with later months.
      // Sport 78 (6 installments from October) still has 4/6, 5/6 and 6/6 for Jan, Feb and Mar closings.
      expect(body.cardAccounts[0].commitments).toEqual([
        {
          month: '2026-12',
          kind: 'floor',
          statementId: null,
          ARS: { amount: '19000.00', declared: '19000.00', fromInstallments: '19000.00' },
          USD: { amount: '12.00', declared: '12.00', fromInstallments: '12.00' },
        },
        {
          month: '2027-01',
          kind: 'floor',
          statementId: null,
          ARS: { amount: '10000.00', declared: '10000.00', fromInstallments: '10000.00' },
          USD: { amount: '12.00', declared: '12.00', fromInstallments: '12.00' },
        },
        {
          month: '2027-02',
          kind: 'floor',
          statementId: null,
          ARS: { amount: '10000.00', declared: null, fromInstallments: '10000.00' },
          USD: null,
        },
        {
          month: '2027-03',
          kind: 'floor',
          statementId: null,
          ARS: { amount: '10000.00', declared: null, fromInstallments: '10000.00' },
          USD: null,
        },
        {
          month: '2027-04',
          kind: 'floor',
          statementId: null,
          ARS: { amount: '10000.00', declared: null, fromInstallments: '10000.00' },
          USD: null,
        },
      ]);
      expect(body.commitment.months.map((month) => [month.month, month.ARS?.floor ?? null, month.USD?.floor ?? null])).toEqual([
        ['2026-12', '19000.00', '12.00'],
        ['2027-01', '10000.00', '12.00'],
        ['2027-02', '10000.00', null],
        ['2027-03', '10000.00', null],
        ['2027-04', '10000.00', null],
      ]);
    });

    it('derives the balance due from the extracted charges when the Statement prints none', async () => {
      today('2026-12-01');
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);
      const november = await importStatement(agent, NOVEMBER);

      const body = await cardAccountsOf(agent);

      // November (due 12-10) charged Sport 78 2/6, Zapatería 4/4, Mercado Libre 5/12 and Skillshare 2/3.
      // December's closing carries Sport 78 3/6, Mercado Libre 6/12 and Skillshare 3/3.
      expect(body.cardAccounts[0].commitments.slice(0, 2)).toEqual([
        {
          month: '2026-12',
          kind: 'due',
          statementId: november.id,
          ARS: { amount: '23000.00', declared: null, fromInstallments: null },
          USD: { amount: '12.00', declared: null, fromInstallments: null },
        },
        {
          month: '2027-01',
          kind: 'floor',
          statementId: null,
          ARS: { amount: '18000.00', declared: null, fromInstallments: '18000.00' },
          USD: { amount: '12.00', declared: null, fromInstallments: '12.00' },
        },
      ]);
      expect(body.commitment.months[0]).toEqual({
        month: '2026-12',
        ARS: { paid: null, due: '23000.00', floor: null },
        USD: { paid: null, due: '12.00', floor: null },
      });
    });

    it('keeps a future Statement in its closing month when the Card Account closes and is due in the same month', async () => {
      today('2026-12-01');
      const agent = await registerAndLogin();
      const october = await importStatement(agent, OCTOBER);
      await prisma.statementImport.update({
        where: { id: october.id },
        data: { closingDate: new Date('2026-10-05'), dueDate: new Date('2026-10-15') },
      });

      const body = await cardAccountsOf(agent);

      // The November closing was due in November; December's closing is due in December.
      expect(body.cardAccounts[0].commitments[0]).toMatchObject({
        month: '2026-12',
        kind: 'floor',
        ARS: { amount: '10000.00' },
        USD: { amount: '12.00' },
      });
    });

    it('flags a Card Account whose next Statement should have closed and was not imported', async () => {
      today('2026-12-01');
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);
      expect((await cardAccountsOf(agent)).cardAccounts[0].missingStatementMonth).toBe('2026-11');

      await importStatement(agent, NOVEMBER);
      expect((await cardAccountsOf(agent)).cardAccounts[0].missingStatementMonth).toBeNull();
    });

    it('does not flag a Statement that has not closed yet', async () => {
      today('2026-11-20');
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);

      expect((await cardAccountsOf(agent)).cardAccounts[0].missingStatementMonth).toBeNull();
    });
  });

  describe('GET /api/card-accounts', () => {
    it('is empty for a Household that never imported a Statement', async () => {
      const agent = await registerAndLogin();

      const body = await cardAccountsOf(agent);

      expect(body.cardAccounts).toEqual([]);
      expect(body.cardholders).toEqual([]);
      expect(body.commitment).toEqual({
        currentMonth: expect.any(String),
        months: [expect.anything(), expect.anything(), expect.anything()],
      });
      expect(body.members).toEqual([{ id: expect.any(String), name: `${fragment}-lucia` }]);
    });

    it('lists the Card Account with its Cards, Cardholders and Statements', async () => {
      const agent = await registerAndLogin();
      const imported = await importStatement(agent, OCTOBER);

      const body = await cardAccountsOf(agent);

      expect(body.cardAccounts).toHaveLength(1);
      const [account] = body.cardAccounts;
      expect(account).toMatchObject({ alias: null, displayName: 'Visa BBVA', issuer: 'BBVA', accountSuffix: '5150' });
      expect(account.cards).toEqual([
        {
          id: expect.any(String),
          label: 'Visa Gold',
          network: 'Visa',
          lastFour: null,
          additional: false,
          cardholder: { id: expect.any(String), name: 'Lucia Diaz' },
        },
      ]);
      expect(account.recentStatements).toEqual([
        {
          id: imported.id,
          closingDate: '2026-10-29',
          dueDate: '2026-11-11',
          // Printed nowhere: derived from what October charged.
          balanceDue: { ARS: '19000.00', USD: '12.00' },
          payment: null,
        },
      ]);
      expect(body.cardholders).toEqual([{ id: account.cards[0].cardholder.id, name: 'Lucia Diaz', user: null }]);
    });

    it('lists Cuotas pendientes, and flags the ones a later Statement left out', async () => {
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);
      await importStatement(agent, NOVEMBER);

      const [account] = (await cardAccountsOf(agent)).cardAccounts;

      expect(account.recentStatements.map((statement) => statement.closingDate)).toEqual(['2026-11-28', '2026-10-29']);
      // Heladería 3/3 didn't show up in November: it is listed as MISSING.
      expect(account.upcomingInstallments.find((u) => u.merchantName === 'Heladería Cadore')?.status).toBe('MISSING');
    });
  });

  describe('PUT/DELETE /api/statement-imports/:id/payment', () => {
    it('records a Statement Payment: the Statement counts what was paid, in the Currency it was paid in', async () => {
      today('2026-12-05');
      const agent = await registerAndLogin();
      const galicia = await importStatement(agent, GALICIA);

      // The US$ 1,99 balance was paid in pesos along with the rest.
      const saved = await agent
        .put(`/api/statement-imports/${galicia.id}/payment`)
        .send({ amountArs: '99000', amountUsd: null, kind: 'FULL', paidOn: '2026-12-05' })
        .expect(200);
      expect(saved.body).toEqual({ amountArs: '99000.00', amountUsd: null, kind: 'FULL', paidOn: '2026-12-05' });

      const body = await cardAccountsOf(agent);
      const [account] = body.cardAccounts;
      expect(account.recentStatements[0].payment).toEqual(saved.body);
      // What it asked for stays known, to prefill a full payment.
      expect(account.recentStatements[0].balanceDue).toEqual({ ARS: '96800.50', USD: '1.99' });
      expect(account.commitments).toEqual([
        {
          month: '2026-12',
          kind: 'paid',
          statementId: galicia.id,
          ARS: { amount: '99000.00', declared: null, fromInstallments: null },
          USD: null,
        },
      ]);
      expect(body.commitment.months[0]).toEqual({
        month: '2026-12',
        ARS: { paid: '99000.00', due: null, floor: null },
        USD: null,
      });
    });

    it('replaces the payment, and removing it brings the balance due back', async () => {
      today('2026-12-05');
      const agent = await registerAndLogin();
      const galicia = await importStatement(agent, GALICIA);
      await agent
        .put(`/api/statement-imports/${galicia.id}/payment`)
        .send({ amountArs: '99000', kind: 'FULL', paidOn: '2026-12-05' })
        .expect(200);

      // Pesos and saved dollars, and part of it left for later: the rest isn't projected.
      await agent
        .put(`/api/statement-imports/${galicia.id}/payment`)
        .send({ amountArs: '50000.50', amountUsd: '1.99', kind: 'PARTIAL', paidOn: '2026-12-04' })
        .expect(200);
      let body = await cardAccountsOf(agent);
      expect(body.cardAccounts[0].recentStatements[0].payment).toEqual({
        amountArs: '50000.50',
        amountUsd: '1.99',
        kind: 'PARTIAL',
        paidOn: '2026-12-04',
      });
      expect(body.commitment.months.map((month) => [month.ARS, month.USD])).toEqual([
        [
          { paid: '50000.50', due: null, floor: null },
          { paid: '1.99', due: null, floor: null },
        ],
        [null, null],
        [null, null],
      ]);

      await agent.delete(`/api/statement-imports/${galicia.id}/payment`).expect(204);
      body = await cardAccountsOf(agent);
      expect(body.cardAccounts[0].recentStatements[0].payment).toBeNull();
      expect(body.commitment.months[0].ARS).toEqual({ paid: null, due: '96800.50', floor: null });
    });

    it.each([
      ['no amount', { amountArs: null, amountUsd: null, kind: 'FULL', paidOn: '2026-12-05' }],
      ['a zero amount', { amountArs: '0', kind: 'FULL', paidOn: '2026-12-05' }],
      ['a negative amount', { amountArs: '-10', kind: 'FULL', paidOn: '2026-12-05' }],
      ['more than two decimals', { amountArs: '10.001', kind: 'FULL', paidOn: '2026-12-05' }],
      ['an unknown kind', { amountArs: '10', kind: 'SOME', paidOn: '2026-12-05' }],
      ['a date in the future', { amountArs: '10', kind: 'FULL', paidOn: '2026-12-06' }],
      ['an amount too large to store', { amountArs: '1000000000000', kind: 'FULL', paidOn: '2026-12-05' }],
    ])('rejects a payment with %s', async (_, payment) => {
      today('2026-12-05');
      const agent = await registerAndLogin();
      const galicia = await importStatement(agent, GALICIA);

      await agent.put(`/api/statement-imports/${galicia.id}/payment`).send(payment).expect(400);
    });

    it('is a 404 for a Statement still waiting for its review', async () => {
      today('2026-12-05');
      const agent = await registerAndLogin();
      const galicia = await importStatement(agent, GALICIA);
      await prisma.statementImport.update({ where: { id: galicia.id }, data: { status: 'READY_FOR_REVIEW' } });

      await agent
        .put(`/api/statement-imports/${galicia.id}/payment`)
        .send({ amountArs: '10', kind: 'FULL', paidOn: '2026-12-05' })
        .expect(404);
    });

    it("is a 404 for another Household's Statement", async () => {
      const agent = await registerAndLogin();
      const galicia = await importStatement(agent, GALICIA);
      const outsider = await registerAndLogin(`${fragment}-outsider@example.com`);

      await outsider
        .put(`/api/statement-imports/${galicia.id}/payment`)
        .send({ amountArs: '10', kind: 'FULL', paidOn: '2026-11-30' })
        .expect(404);
      await outsider.delete(`/api/statement-imports/${galicia.id}/payment`).expect(404);
    });

    it("lets another member of the Household record it, and never changes the Gastos totals", async () => {
      today('2026-12-05');
      const agent = await registerAndLogin();
      const galicia = await importStatement(agent, GALICIA);
      const memberEmail = `${fragment}-ana@example.com`;
      const member = await registerAndLogin(memberEmail);
      await joinHousehold(memberEmail, email);
      const before = (await agent.get('/api/expenses/summary?month=2026-11').expect(200)).body;

      await member
        .put(`/api/statement-imports/${galicia.id}/payment`)
        .send({ amountArs: '99000', kind: 'FULL', paidOn: '2026-12-05' })
        .expect(200);

      expect((await agent.get('/api/expenses/summary?month=2026-11').expect(200)).body).toEqual(before);
      expect((await cardAccountsOf(agent)).cardAccounts[0].recentStatements[0].payment?.kind).toBe('FULL');
    });

    it('goes away when the import is undone', async () => {
      today('2026-12-05');
      const agent = await registerAndLogin();
      const galicia = await importStatement(agent, GALICIA);
      await agent
        .put(`/api/statement-imports/${galicia.id}/payment`)
        .send({ amountArs: '99000', kind: 'FULL', paidOn: '2026-12-05' })
        .expect(200);
      expect((await agent.get(`/api/statement-imports/${galicia.id}`).expect(200)).body.hasPayment).toBe(true);

      await agent.delete(`/api/statement-imports/${galicia.id}`).expect(204);

      expect((await agent.get(`/api/statement-imports/${galicia.id}`).expect(200)).body.hasPayment).toBe(false);
      await agent
        .put(`/api/statement-imports/${galicia.id}/payment`)
        .send({ amountArs: '99000', kind: 'FULL', paidOn: '2026-12-05' })
        .expect(404);
    });
  });

  describe('POST /api/upcoming-installments/:id/dismiss', () => {
    it('dismisses it: it leaves the list and the computed commitment, while the declared figure stays', async () => {
      today('2026-12-01');
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);
      const before = await cardAccountsOf(agent);
      const zapateria = before.cardAccounts[0].upcomingInstallments.find((u) => u.merchantName === 'Zapatería Luis')!;

      const dismissed = await agent.post(`/api/upcoming-installments/${zapateria.id}/dismiss`).expect(200);
      expect(dismissed.body).toMatchObject({ id: zapateria.id, status: 'DISMISSED' });

      const after = await cardAccountsOf(agent);
      expect(after.cardAccounts[0].upcomingInstallments.map((u) => u.id)).not.toContain(zapateria.id);
      // October's next Statement (closing in November) is due in December.
      expect(after.cardAccounts[0].commitments.find((c) => c.month === '2026-12')?.ARS).toEqual({
        amount: '19000.00',
        declared: '19000.00',
        fromInstallments: '14000.00',
      });
    });

    it("is a 404 for another Household's Upcoming Installment", async () => {
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);
      const [upcoming] = (await cardAccountsOf(agent)).cardAccounts[0].upcomingInstallments;
      const outsider = await registerAndLogin(`${fragment}-outsider@example.com`);

      await outsider.post(`/api/upcoming-installments/${upcoming.id}/dismiss`).expect(404);
    });
  });

  describe('PATCH /api/card-accounts/:id', () => {
    it('sets and clears the alias', async () => {
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);
      const [account] = (await cardAccountsOf(agent)).cardAccounts;

      const renamed = await agent.patch(`/api/card-accounts/${account.id}`).send({ alias: '  Visa de Lucía ' }).expect(200);
      expect(renamed.body).toEqual({ id: account.id, alias: 'Visa de Lucía' });
      expect((await cardAccountsOf(agent)).cardAccounts[0]).toMatchObject({ alias: 'Visa de Lucía', displayName: 'Visa de Lucía' });

      await agent.patch(`/api/card-accounts/${account.id}`).send({ alias: '' }).expect(200);
      expect((await cardAccountsOf(agent)).cardAccounts[0].alias).toBeNull();
    });

    it('rejects an alias that is too long', async () => {
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);
      const [account] = (await cardAccountsOf(agent)).cardAccounts;

      await agent.patch(`/api/card-accounts/${account.id}`).send({ alias: 'x'.repeat(81) }).expect(400);
    });

    it("is a 404 for another Household's Card Account, which it never sees", async () => {
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);
      const [account] = (await cardAccountsOf(agent)).cardAccounts;
      const outsider = await registerAndLogin(`${fragment}-outsider@example.com`);

      expect((await cardAccountsOf(outsider)).cardAccounts).toEqual([]);
      await outsider.patch(`/api/card-accounts/${account.id}`).send({ alias: 'Mía' }).expect(404);
    });
  });

  describe('PATCH /api/cardholders/:id', () => {
    const member = `${fragment}-member@example.com`;

    it('renames a Cardholder, and the next Statement still finds it by its printed name', async () => {
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);
      const [holder] = (await cardAccountsOf(agent)).cardholders;

      const renamed = await agent.patch(`/api/cardholders/${holder.id}`).send({ name: 'Lu' }).expect(200);
      expect(renamed.body).toEqual({ id: holder.id, name: 'Lu', user: null });

      await importStatement(agent, NOVEMBER);
      expect((await cardAccountsOf(agent)).cardholders).toEqual([{ id: holder.id, name: 'Lu', user: null }]);
    });

    it('rejects a blank name', async () => {
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);
      const [holder] = (await cardAccountsOf(agent)).cardholders;

      await agent.patch(`/api/cardholders/${holder.id}`).send({ name: '   ' }).expect(400);
    });

    it('links a Cardholder to a User of the Household, and unlinks it', async () => {
      const agent = await registerAndLogin();
      await registerAndLogin(member);
      await joinHousehold(member, email);
      await importStatement(agent, OCTOBER);
      const body = await cardAccountsOf(agent);
      const [holder] = body.cardholders;
      const memberUser = body.members.find((user) => user.name === `${fragment}-member`)!;

      const linked = await agent.patch(`/api/cardholders/${holder.id}`).send({ userId: memberUser.id }).expect(200);
      expect(linked.body.user).toEqual({ id: memberUser.id, name: `${fragment}-member` });

      await agent.patch(`/api/cardholders/${holder.id}`).send({ userId: null }).expect(200);
      expect((await cardAccountsOf(agent)).cardholders[0].user).toBeNull();
    });

    it("refuses to link a User of another Household", async () => {
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);
      const [holder] = (await cardAccountsOf(agent)).cardholders;
      const outsider = await registerAndLogin(`${fragment}-outsider@example.com`);
      const [outsiderUser] = (await cardAccountsOf(outsider)).members;

      await agent.patch(`/api/cardholders/${holder.id}`).send({ userId: outsiderUser.id }).expect(400);
    });

    it("is a 404 for another Household's Cardholder", async () => {
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);
      const [holder] = (await cardAccountsOf(agent)).cardholders;
      const outsider = await registerAndLogin(`${fragment}-outsider@example.com`);

      await outsider.patch(`/api/cardholders/${holder.id}`).send({ name: 'Mía' }).expect(404);
    });
  });
});
