import { StatementExtractionError } from '../extractor/statement-extractor.js';
import { describeExtractionFailure } from './extract-step.js';

describe('describeExtractionFailure', () => {
  it('keeps the API error type, status and message', () => {
    const cause = Object.assign(new Error('400 bad'), {
      status: 400,
      error: {
        type: 'error',
        error: {
          type: 'invalid_request_error',
          message: 'output_config.format.schema: nope',
        },
      },
    });

    expect(
      describeExtractionFailure(
        new StatementExtractionError('The Claude API request failed.', {
          cause,
        }),
      ),
    ).toBe(
      'The Claude API request failed. | 400 invalid_request_error: output_config.format.schema: nope',
    );
  });

  it('keeps schema issue paths and codes but never the values', () => {
    const cause = {
      name: 'ZodError',
      issues: [
        {
          path: ['lines', 3, 'amount'],
          code: 'invalid_type',
          input: 'ANA PEREZ 1234',
        },
      ],
    };

    const line = describeExtractionFailure(
      new StatementExtractionError('The extraction did not match the schema.', {
        cause,
      }),
    );

    expect(line).toBe(
      'The extraction did not match the schema. | lines.3.amount: invalid_type',
    );
    expect(line).not.toContain('ANA PEREZ');
  });
});
