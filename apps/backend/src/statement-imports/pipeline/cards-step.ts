import type { Prisma } from '../../generated/prisma/client.js';
import { displayCardholderName, normalizeCardholderName } from '../cardholder-name.js';
import type { ExtractedCard, ExtractedLine } from '../extractor/statement-extraction.schema.js';
import type { ImportContext, ReadStatement } from './import-context.js';
import { ImportFailure, FAILURE_REASONS } from './import-failure.js';

/** Who a Statement Line belongs to, once Cards and Cardholders exist. */
export interface LineAttribution {
  cardId: string | null;
  cardholderId: string;
}

/** The Card Account of the Statement and how to attribute its lines. */
export interface CardDirectory {
  cardAccountId: string;
  primaryCardholderId: string;
  attribute(line: ExtractedLine): LineAttribution;
}

function normalizeLabel(label: string): string {
  return label.trim().replace(/\s+/g, ' ').toUpperCase();
}

/**
 * A Card's matching key. Statements often print no last four digits; then two
 * Cards with the same product label (a titular's and an additional's "Visa
 * Gold") are told apart by their Cardholder.
 */
function cardIdentityKey(card: ExtractedCard): string {
  const suffix = card.lastFour ?? `holder:${normalizeCardholderName(card.cardholderName)}`;
  return `${normalizeLabel(card.label)}|${suffix}`;
}

/**
 * The Card Account's matching key: its account number when printed, else its
 * primary Cardholder (Naranja X prints no account number).
 */
function cardAccountIdentityKey(accountSuffix: string | null, primaryCardholderId: string): string {
  return accountSuffix ? `acct:${accountSuffix}` : `holder:${primaryCardholderId}`;
}

/** The primary Cardholder: the titular card's, else the first one named. */
function primaryCardholderName(extraction: ReadStatement): string | null {
  const titular = extraction.cards.find((card) => !card.additional) ?? extraction.cards[0];
  return titular?.cardholderName ?? extraction.lines.find((line) => line.cardholderName)?.cardholderName ?? null;
}

/**
 * Pipeline step 7: upsert the Statement's Cardholders (matched by name in the
 * Household), its Card Account and its Cards. Records which ones this import
 * created, so its result can announce them.
 */
export async function upsertCards(
  tx: Prisma.TransactionClient,
  context: ImportContext,
  extraction: ReadStatement,
): Promise<CardDirectory> {
  const { householdId, importId } = context;

  const cardholderIds = new Map<string, string>();
  async function cardholderId(rawName: string): Promise<string> {
    const normalizedName = normalizeCardholderName(rawName);
    const known = cardholderIds.get(normalizedName);
    if (known) return known;

    const cardholder = await tx.cardholder.upsert({
      where: { householdId_normalizedName: { householdId, normalizedName } },
      create: {
        householdId,
        normalizedName,
        name: displayCardholderName(rawName),
        createdByStatementImportId: importId,
      },
      update: {},
      select: { id: true },
    });
    cardholderIds.set(normalizedName, cardholder.id);
    return cardholder.id;
  }

  const primaryName = primaryCardholderName(extraction);
  if (!primaryName) {
    throw new ImportFailure(FAILURE_REASONS.unreadable, false);
  }
  const primaryCardholderId = await cardholderId(primaryName);
  for (const card of extraction.cards) await cardholderId(card.cardholderName);
  for (const line of extraction.lines) {
    if (line.cardholderName) await cardholderId(line.cardholderName);
  }

  const { issuer, accountSuffix } = extraction.statement;
  const identityKey = cardAccountIdentityKey(accountSuffix, primaryCardholderId);
  const cardAccount = await tx.cardAccount.upsert({
    where: { householdId_issuer_identityKey: { householdId, issuer, identityKey } },
    create: {
      householdId,
      issuer,
      accountSuffix,
      identityKey,
      primaryCardholderId,
      createdByStatementImportId: importId,
    },
    update: {},
    select: { id: true },
  });

  const cards: { id: string; label: string; lastFour: string | null; cardholderId: string }[] = [];
  for (const card of extraction.cards) {
    const holderId = await cardholderId(card.cardholderName);
    const saved = await tx.card.upsert({
      where: {
        cardAccountId_identityKey: { cardAccountId: cardAccount.id, identityKey: cardIdentityKey(card) },
      },
      create: {
        cardAccountId: cardAccount.id,
        identityKey: cardIdentityKey(card),
        label: card.label.trim(),
        network: card.network,
        lastFour: card.lastFour,
        additional: card.additional,
        cardholderId: holderId,
        createdByStatementImportId: importId,
      },
      update: {},
      select: { id: true },
    });
    cards.push({ id: saved.id, label: normalizeLabel(card.label), lastFour: card.lastFour, cardholderId: holderId });
  }

  return {
    cardAccountId: cardAccount.id,
    primaryCardholderId,
    attribute(line) {
      const sectionHolderId = line.cardholderName
        ? cardholderIds.get(normalizeCardholderName(line.cardholderName))
        : undefined;
      const card = matchCard(cards, line, sectionHolderId);
      // The Statement section names the person; otherwise the Card's
      // Cardholder; lines without a card belong to the primary Cardholder.
      return {
        cardId: card?.id ?? null,
        cardholderId: sectionHolderId ?? card?.cardholderId ?? primaryCardholderId,
      };
    },
  };
}

function matchCard(
  cards: { id: string; label: string; lastFour: string | null; cardholderId: string }[],
  line: ExtractedLine,
  sectionHolderId: string | undefined,
) {
  if (line.cardLastFour) {
    const byDigits = cards.find((card) => card.lastFour === line.cardLastFour);
    if (byDigits) return byDigits;
  }
  let candidates = line.cardLabel
    ? cards.filter((card) => card.label === normalizeLabel(line.cardLabel!))
    : cards;
  if (sectionHolderId) {
    const ofHolder = candidates.filter((card) => card.cardholderId === sectionHolderId);
    if (ofHolder.length > 0) candidates = ofHolder;
  }
  return candidates.length === 1 ? candidates[0] : undefined;
}
