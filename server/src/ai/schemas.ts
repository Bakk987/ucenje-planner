import { z } from 'zod';

/**
 * Schemas for the model's structured output. Every field is required (nullable where
 * optional) because structured outputs require `additionalProperties: false` objects
 * and we want predictable shapes. The same zod schema validates the response.
 */

export const LocationSchema = z.object({
  kind: z.enum(['page', 'slide', 'paragraph', 'image', 'unknown']),
  number: z.number().int().nullable(),
});

export const ItemKindSchema = z.enum(['concept', 'definition', 'formula', 'fact', 'example', 'process']);

// ---- Pass 1: faithful notes per source chunk ----

export const NotesSchema = z.object({
  detectedLanguage: z.string().describe('BCP-47 code of the main language of this source, e.g. "hr", "sr-Latn", "en"'),
  summary: z.string().describe('2-4 sentence summary of what this part of the material covers'),
  topics: z.array(
    z.object({
      title: z.string(),
      location: LocationSchema,
      points: z.array(
        z.object({
          kind: ItemKindSchema,
          term: z.string(),
          content: z.string(),
          formula: z.string(),
          location: LocationSchema,
          uncertain: z.boolean(),
          uncertaintyNote: z.string(),
        }),
      ),
    }),
  ),
  images: z.array(
    z.object({
      id: z.string(),
      useful: z.boolean().describe('false for decorative images (logos, stock photos, backgrounds, icons)'),
      caption: z.string(),
      explanation: z.string(),
    }),
  ),
  issues: z.array(z.object({ location: LocationSchema, description: z.string() })),
});
export type Notes = z.infer<typeof NotesSchema>;

// ---- Pass 2: the study guide ----

export const ModelSourceRefSchema = z.object({
  fileId: z.string(),
  kind: z.enum(['page', 'slide', 'paragraph', 'image', 'unknown']),
  number: z.number().int().nullable(),
});

export const ModelGuideSchema = z.object({
  title: z.string(),
  language: z.string(),
  summary: z.string(),
  coverageNote: z.string(),
  priorities: z.array(z.object({ text: z.string(), sectionId: z.string().nullable() })),
  sections: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      overview: z.string(),
      items: z.array(
        z.object({
          kind: ItemKindSchema,
          term: z.string(),
          content: z.string(),
          formula: z.string(),
          importance: z.enum(['core', 'important', 'extra']),
          sourceRefs: z.array(ModelSourceRefSchema),
          uncertain: z.boolean(),
          uncertaintyNote: z.string(),
        }),
      ),
      imageIds: z.array(z.string()),
      relatedSectionIds: z.array(z.string()),
      sourceRefs: z.array(ModelSourceRefSchema),
    }),
  ),
  images: z.array(z.object({ id: z.string(), caption: z.string(), explanation: z.string() })),
  selfCheck: z.array(z.object({ question: z.string(), hint: z.string(), sectionId: z.string().nullable() })),
  warnings: z.array(z.string()),
});
export type ModelGuide = z.infer<typeof ModelGuideSchema>;

const UNSUPPORTED_KEYS = new Set([
  '$schema',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minLength',
  'maxLength',
  'pattern',
  'minItems',
  'maxItems',
]);

/**
 * Converts a zod schema to the JSON-schema subset accepted by structured outputs:
 * strips numeric/string/array constraints and forces `additionalProperties: false`.
 */
export function toStructuredOutputSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { target: 'draft-2020-12', io: 'output' }) as Record<string, unknown>;
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== 'object') return node;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (UNSUPPORTED_KEYS.has(k)) continue;
      out[k] = walk(v);
    }
    if (out.type === 'object' || out.properties) {
      out.additionalProperties = false;
      if (out.properties && !out.required) out.required = Object.keys(out.properties as object);
    }
    return out;
  };
  return walk(json) as Record<string, unknown>;
}
