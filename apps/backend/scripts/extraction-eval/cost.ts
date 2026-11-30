import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';

/**
 * Prices one Messages API response from its `usage`, per model. First-party
 * list prices in USD per million tokens; update them when pricing changes.
 * Cache writes (5-minute) cost 1.25x input; cache reads use the listed rate.
 */
interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
}

const PRICES: Record<string, ModelPrice> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5 },
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2 },
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2 },
};

const CACHE_WRITE_MULTIPLIER = 1.25;

export interface TokenUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
}

export interface MessageCost {
  /** One entry per model that ran (a server-side fallback adds a second one). */
  usage: TokenUsage[];
  /** Null when a model has no known price: the run's cost is then incomplete. */
  usd: number | null;
}

function priceOf(usage: TokenUsage): number | null {
  const price = PRICES[usage.model];
  if (!price) return null;
  return (
    (usage.inputTokens * price.input +
      usage.cacheWriteTokens * price.input * CACHE_WRITE_MULTIPLIER +
      usage.cacheReadTokens * price.cacheRead +
      usage.outputTokens * price.output) /
    1_000_000
  );
}

/**
 * The token usage of a response, split by the model that produced it. With
 * a server-side fallback, `usage.iterations` lists each model's share.
 */
export function usageOf(
  message: Pick<BetaMessage, 'model' | 'usage'>,
): TokenUsage[] {
  const { usage } = message;
  if (usage.iterations && usage.iterations.length > 0) {
    return usage.iterations.flatMap((iteration) => {
      if (iteration.type !== 'message' && iteration.type !== 'fallback_message')
        return [];
      return [
        {
          model: iteration.model ?? message.model,
          inputTokens: iteration.input_tokens,
          outputTokens: iteration.output_tokens,
          cacheWriteTokens: iteration.cache_creation_input_tokens,
          cacheReadTokens: iteration.cache_read_input_tokens,
        },
      ];
    });
  }
  return [
    {
      model: message.model,
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
      cacheReadTokens: usage.cache_read_input_tokens ?? 0,
    },
  ];
}

export function costOf(
  message: Pick<BetaMessage, 'model' | 'usage'>,
): MessageCost {
  const usage = usageOf(message);
  let usd: number | null = 0;
  for (const entry of usage) {
    const price = priceOf(entry);
    usd = price === null || usd === null ? null : usd + price;
  }
  return { usage, usd };
}
