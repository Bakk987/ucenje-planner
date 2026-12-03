import Anthropic from '@anthropic-ai/sdk';
import type { z } from 'zod';
import { toStructuredOutputSchema } from './schemas';

export type ContentBlock = Anthropic.Beta.BetaContentBlockParam;

export class AnalysisError extends Error {
  constructor(
    message: string,
    /** Message safe to show to the student. */
    public readonly userMessage: string,
  ) {
    super(message);
  }
}

export interface StructuredRequest<T> {
  system: string;
  content: ContentBlock[];
  schema: z.ZodType<T>;
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  maxTokens: number;
  signal?: AbortSignal;
}

/** Abstraction so the pipeline can be tested without network access. */
export type StructuredCaller = <T>(req: StructuredRequest<T>) => Promise<T>;

const schemaCache = new WeakMap<object, Record<string, unknown>>();
function jsonSchemaFor(schema: z.ZodType): Record<string, unknown> {
  let s = schemaCache.get(schema);
  if (!s) {
    s = toStructuredOutputSchema(schema);
    schemaCache.set(schema, s);
  }
  return s;
}

export function createClaudeCaller(model: string): StructuredCaller {
  // Credentials come from ANTHROPIC_API_KEY (or another SDK-supported source) on the server only.
  const client = new Anthropic({ maxRetries: 3, timeout: 15 * 60 * 1000 });

  return async function call<T>(req: StructuredRequest<T>): Promise<T> {
    for (let attempt = 1; attempt <= 2; attempt++) {
      let message: Anthropic.Beta.BetaMessage;
      try {
        const stream = client.beta.messages.stream(
          {
            model,
            max_tokens: req.maxTokens,
            // If the model declines a request, the API retries it on Anthropic's recommended fallback model.
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
            system: req.system,
            output_config: { effort: req.effort, format: { type: 'json_schema', schema: jsonSchemaFor(req.schema) } },
            messages: [{ role: 'user', content: req.content }],
          },
          { signal: req.signal },
        );
        message = await stream.finalMessage();
      } catch (err) {
        if (err instanceof Anthropic.APIUserAbortError) throw new AnalysisError('aborted', 'Analiza je otkazana.');
        if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
          throw new AnalysisError(`auth: ${err.status}`, 'Server nije ispravno podešen (AI ključ). Obavijesti administratora.');
        }
        if (err instanceof Anthropic.RateLimitError) {
          throw new AnalysisError('rate limited', 'AI servis je trenutno preopterećen. Pokušaj ponovo za nekoliko minuta.');
        }
        if (err instanceof Anthropic.BadRequestError) {
          throw new AnalysisError(`bad request: ${err.message}`, 'Materijal nije moguće analizirati (možda je prevelik ili neispravan).');
        }
        if (err instanceof Anthropic.APIError) {
          throw new AnalysisError(`api error ${err.status}`, 'AI servis trenutno nije dostupan. Pokušaj ponovo kasnije.');
        }
        throw new AnalysisError(String(err), 'Veza s AI servisom nije uspjela. Pokušaj ponovo.');
      }

      if (message.stop_reason === 'refusal') {
        throw new AnalysisError('refusal', 'AI je odbio obraditi dio materijala. Provjeri sadržaj datoteka.');
      }
      if (message.stop_reason === 'max_tokens') {
        throw new AnalysisError(
          'max_tokens',
          'Materijala je previše za jedan vodič. Podijeli ga u više manjih vodiča (npr. po poglavljima).',
        );
      }
      const text = message.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('');
      try {
        const parsed = req.schema.safeParse(JSON.parse(text));
        if (parsed.success) return parsed.data;
      } catch {
        // fall through to retry
      }
      if (attempt === 2) throw new AnalysisError('invalid output', 'AI je vratio neispravan odgovor. Pokušaj ponovo.');
    }
    throw new AnalysisError('unreachable', 'Greška u analizi.');
  };
}
