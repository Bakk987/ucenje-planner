/**
 * Flexible grading model shared by the mobile app and the server.
 *
 * Different countries and institutions use very different scales, so the app
 * never assumes a single one. Every concrete grade is mapped onto one of five
 * neutral "mastery tiers"; the analysis only ever sees the tier (plus the
 * original label for context). The mapping is an approximation and is shown to
 * the student as such.
 */

export const MASTERY_TIERS = ['pass', 'satisfactory', 'good', 'very_good', 'excellent'] as const;
export type MasteryTier = (typeof MASTERY_TIERS)[number];

export interface GradeOption {
  /** Value stored/sent, e.g. "5", "A", "2:1". */
  value: string;
  /** Human label shown in the picker. */
  label: string;
  tier: MasteryTier;
}

export interface GradeScale {
  id: string;
  name: string;
  description: string;
  /** Discrete options. Empty for numeric/custom scales. */
  options: GradeOption[];
  /** For numeric scales (e.g. percentage) the accepted range. */
  numericRange?: { min: number; max: number };
}

export const GRADE_SCALES: GradeScale[] = [
  {
    id: 'school-1-5',
    name: 'Ocjene 1–5',
    description: 'Osnovna i srednja škola (BiH, Hrvatska, Srbija, Crna Gora…)',
    options: [
      { value: '2', label: '2 – dovoljan', tier: 'pass' },
      { value: '3', label: '3 – dobar', tier: 'good' },
      { value: '4', label: '4 – vrlo dobar', tier: 'very_good' },
      { value: '5', label: '5 – odličan', tier: 'excellent' },
    ],
  },
  {
    id: 'uni-6-10',
    name: 'Ocjene 6–10',
    description: 'Fakulteti (BiH, Srbija, Crna Gora, Sjeverna Makedonija…)',
    options: [
      { value: '6', label: '6 – dovoljan', tier: 'pass' },
      { value: '7', label: '7 – dobar', tier: 'satisfactory' },
      { value: '8', label: '8 – vrlo dobar', tier: 'good' },
      { value: '9', label: '9 – izuzetno dobar', tier: 'very_good' },
      { value: '10', label: '10 – odličan', tier: 'excellent' },
    ],
  },
  {
    id: 'letter-a-f',
    name: 'Slovne ocjene A–F',
    description: 'ECTS, SAD i slični sistemi',
    options: [
      { value: 'E', label: 'E / D- (prolaz)', tier: 'pass' },
      { value: 'D', label: 'D', tier: 'satisfactory' },
      { value: 'C', label: 'C', tier: 'good' },
      { value: 'B', label: 'B', tier: 'very_good' },
      { value: 'A', label: 'A', tier: 'excellent' },
    ],
  },
  {
    id: 'de-1-6',
    name: 'Ocjene 1–6 (1 je najbolja)',
    description: 'Njemačka, Švicarska (obrnuto) i slično – 1 = najbolja',
    options: [
      { value: '4', label: '4 – ausreichend', tier: 'pass' },
      { value: '3', label: '3 – befriedigend', tier: 'good' },
      { value: '2', label: '2 – gut', tier: 'very_good' },
      { value: '1', label: '1 – sehr gut', tier: 'excellent' },
    ],
  },
  {
    id: 'uk-classes',
    name: 'UK klasifikacija',
    description: 'First, 2:1, 2:2, Third',
    options: [
      { value: 'Third', label: 'Third', tier: 'pass' },
      { value: '2:2', label: '2:2 (Lower second)', tier: 'good' },
      { value: '2:1', label: '2:1 (Upper second)', tier: 'very_good' },
      { value: 'First', label: 'First', tier: 'excellent' },
    ],
  },
  {
    id: 'percent',
    name: 'Postotak / bodovi (0–100)',
    description: 'Unesi ciljani broj bodova ili postotak',
    options: [],
    numericRange: { min: 0, max: 100 },
  },
  {
    id: 'pass-fail',
    name: 'Položio / nije položio',
    description: 'Samo prolaz',
    options: [{ value: 'pass', label: 'Prolaz', tier: 'pass' }],
  },
  {
    id: 'custom',
    name: 'Drugi sistem',
    description: 'Upiši svoju ocjenu i odaberi koliko duboko želiš znati gradivo',
    options: [],
  },
];

export const TIER_LABELS: Record<MasteryTier, string> = {
  pass: 'Prolaz – samo osnove',
  satisfactory: 'Dovoljno – osnove uz razumijevanje',
  good: 'Dobro – glavni pojmovi i primjena',
  very_good: 'Vrlo dobro – detaljno i povezano',
  excellent: 'Odlično – kompletno, uključujući detalje i izuzetke',
};

/** Percentage thresholds. Deliberately conservative and documented as an estimate. */
export function tierFromPercent(percent: number): MasteryTier {
  if (!Number.isFinite(percent)) throw new Error('Postotak mora biti broj.');
  if (percent >= 90) return 'excellent';
  if (percent >= 80) return 'very_good';
  if (percent >= 70) return 'good';
  if (percent >= 60) return 'satisfactory';
  return 'pass';
}

export interface GradeTarget {
  scaleId: string;
  /** The grade as the student would write it ("5", "A", "85", "magna cum laude"). */
  value: string;
  /** Required for the custom scale, derived otherwise. */
  tier?: MasteryTier;
}

export interface ResolvedTarget {
  scaleId: string;
  scaleName: string;
  value: string;
  label: string;
  tier: MasteryTier;
}

export function isMasteryTier(v: unknown): v is MasteryTier {
  return typeof v === 'string' && (MASTERY_TIERS as readonly string[]).includes(v);
}

/** Validates a target and resolves it to a mastery tier. Throws with a user-readable message. */
export function resolveTarget(target: GradeTarget): ResolvedTarget {
  const scale = GRADE_SCALES.find((s) => s.id === target.scaleId);
  if (!scale) throw new Error('Nepoznat sistem ocjenjivanja.');
  const value = (target.value ?? '').trim();
  if (!value) throw new Error('Odaberi ili upiši ciljanu ocjenu.');
  if (value.length > 60) throw new Error('Ocjena je preduga.');

  if (scale.id === 'custom') {
    if (!isMasteryTier(target.tier)) throw new Error('Odaberi željenu dubinu znanja.');
    return { scaleId: scale.id, scaleName: scale.name, value, label: value, tier: target.tier };
  }

  if (scale.numericRange) {
    const n = Number(value.replace(',', '.').replace('%', ''));
    const { min, max } = scale.numericRange;
    if (!Number.isFinite(n) || n < min || n > max) {
      throw new Error(`Unesi broj od ${min} do ${max}.`);
    }
    return { scaleId: scale.id, scaleName: scale.name, value: String(n), label: `${n}%`, tier: tierFromPercent(n) };
  }

  const option = scale.options.find((o) => o.value.toLowerCase() === value.toLowerCase());
  if (!option) throw new Error('Ta ocjena ne postoji u odabranom sistemu.');
  return { scaleId: scale.id, scaleName: scale.name, value: option.value, label: option.label, tier: option.tier };
}

/** Instructions given to the analysis model for each tier (English for the model). */
export function depthInstructions(tier: MasteryTier): string {
  switch (tier) {
    case 'pass':
      return 'Target: a passing grade. Keep only the essential core: the central concepts, the must-know definitions and formulas, and the facts most likely to be required. Mark everything you include as "core" unless it is clearly secondary. Omit edge cases, long derivations and peripheral details, but do not drop anything the material presents as fundamental.';
    case 'satisfactory':
      return 'Target: a satisfactory grade. Cover the essential core plus enough explanation to understand it, one representative example per key topic, and the main formulas with what each symbol means.';
    case 'good':
      return 'Target: a good grade. Cover all main topics with their key concepts, definitions, formulas and typical examples, plus the relationships between concepts. Omit only clearly peripheral detail.';
    case 'very_good':
      return 'Target: a very good grade. Cover all topics in detail: concepts, definitions, formulas (with conditions of validity), worked examples, relationships, comparisons and common pitfalls that appear in the material.';
    case 'excellent':
      return 'Target: the top grade. Be comprehensive: include every topic in the material, details, exceptions, derivations or reasoning steps present in the source, nuanced distinctions, and connections across documents. Still keep the explanations concise.';
  }
}
