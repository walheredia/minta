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

interface UpcomingBody {
  id: string;
  merchantName: string;
  number: number;
  count: number;
  status: string;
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
  recentStatements: { id: string; closingDate: string; dueDate: string }[];
  nextStatement: { month: string; ARS: CurrencyCommitment | null; USD: CurrencyCommitment | null } | null;
  upcomingInstallments: UpcomingBody[];
}

interface CardAccountsBody {
  commitment: { ARS: string | null; USD: string | null };
  cardAccounts: CardAccountBody[];
  cardholders: { id: string; name: string; user: { id: string; name: string } | null }[];
  members: { id: string; name: string }[];
}

const OCTOBER = 'bbva-installments-2026-10';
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

  describe('GET /api/card-accounts', () => {
    it('is empty for a Household that never imported a Statement', async () => {
      const agent = await registerAndLogin();

      const body = await cardAccountsOf(agent);

      expect(body.cardAccounts).toEqual([]);
      expect(body.cardholders).toEqual([]);
      expect(body.commitment).toEqual({ ARS: null, USD: null });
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
        { id: imported.id, closingDate: '2026-10-29', dueDate: '2026-11-11' },
      ]);
      expect(body.cardholders).toEqual([{ id: account.cards[0].cardholder.id, name: 'Lucia Diaz', user: null }]);
    });

    it("commits the latest Statement's declared figure for the next month, per Currency", async () => {
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);

      const body = await cardAccountsOf(agent);

      // October declares Nov: ARS 19000, USD 12; its pending installments for Nov add up the same.
      expect(body.cardAccounts[0].nextStatement).toEqual({
        month: '2026-11',
        ARS: { amount: '19000', declared: '19000', fromInstallments: '19000' },
        USD: { amount: '12', declared: '12', fromInstallments: '12' },
      });
      expect(body.commitment).toEqual({ ARS: '19000', USD: '12' });
      expect(body.cardAccounts[0].upcomingInstallments.map((u) => `${u.merchantName} ${u.number}/${u.count}`)).toEqual(
        expect.arrayContaining(['Sport 78 2/6', 'Zapatería Luis 4/4', 'Skillshare 2/3', 'Heladería Cadore 3/3']),
      );
    });

    it('falls back to the pending Upcoming Installments when the Statement declares nothing', async () => {
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);
      await importStatement(agent, NOVEMBER);

      const body = await cardAccountsOf(agent);
      const [account] = body.cardAccounts;

      // December: Sport 78 3/6, Mercado Libre 6/12, Skillshare 3/3.
      expect(account.nextStatement).toEqual({
        month: '2026-12',
        ARS: { amount: '18000', declared: null, fromInstallments: '18000' },
        USD: { amount: '12', declared: null, fromInstallments: '12' },
      });
      expect(body.commitment).toEqual({ ARS: '18000', USD: '12' });
      expect(account.recentStatements.map((statement) => statement.closingDate)).toEqual(['2026-11-28', '2026-10-29']);
      // Heladería 3/3 didn't show up in November: it is listed as MISSING.
      expect(account.upcomingInstallments.find((u) => u.merchantName === 'Heladería Cadore')?.status).toBe('MISSING');
    });
  });

  describe('POST /api/upcoming-installments/:id/dismiss', () => {
    it('dismisses it: it leaves the list and the computed commitment, while the declared figure stays', async () => {
      const agent = await registerAndLogin();
      await importStatement(agent, OCTOBER);
      const before = await cardAccountsOf(agent);
      const zapateria = before.cardAccounts[0].upcomingInstallments.find((u) => u.merchantName === 'Zapatería Luis')!;

      const dismissed = await agent.post(`/api/upcoming-installments/${zapateria.id}/dismiss`).expect(200);
      expect(dismissed.body).toMatchObject({ id: zapateria.id, status: 'DISMISSED' });

      const after = await cardAccountsOf(agent);
      expect(after.cardAccounts[0].upcomingInstallments.map((u) => u.id)).not.toContain(zapateria.id);
      expect(after.cardAccounts[0].nextStatement?.ARS).toEqual({
        amount: '19000',
        declared: '19000',
        fromInstallments: '14000',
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
