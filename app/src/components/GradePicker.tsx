import { StyleSheet, Text, TextInput, View } from 'react-native';
import { GRADE_SCALES, MASTERY_TIERS, TIER_LABELS, resolveTarget, type MasteryTier } from '@shared/grading';
import { colors, font, radius, space, touch } from '@/theme';
import { Chip } from './ui';

export interface GradeSelection {
  scaleId: string;
  value: string;
  tier?: MasteryTier;
}

/** Returns the resolved tier label, or the validation message, for the current selection. */
export function describeSelection(sel: GradeSelection): { ok: true; text: string } | { ok: false; text: string } {
  try {
    const r = resolveTarget(sel);
    return { ok: true, text: TIER_LABELS[r.tier] };
  } catch (e) {
    return { ok: false, text: (e as Error).message };
  }
}

export function GradePicker({ value, onChange }: { value: GradeSelection; onChange: (v: GradeSelection) => void }) {
  const scale = GRADE_SCALES.find((s) => s.id === value.scaleId) ?? GRADE_SCALES[0];
  const status = describeSelection(value);

  return (
    <View style={{ gap: space.md }}>
      <Text style={styles.label}>Sistem ocjenjivanja</Text>
      <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Sistem ocjenjivanja">
        {GRADE_SCALES.map((s) => (
          <Chip key={s.id} label={s.name} selected={s.id === scale.id} onPress={() => onChange({ scaleId: s.id, value: '', tier: undefined })} />
        ))}
      </View>
      <Text style={styles.help}>{scale.description}</Text>

      <Text style={styles.label}>Ciljana ocjena</Text>
      {scale.options.length > 0 ? (
        <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Ciljana ocjena">
          {scale.options.map((o) => (
            <Chip key={o.value} label={o.label} selected={value.value === o.value} onPress={() => onChange({ ...value, value: o.value })} />
          ))}
        </View>
      ) : (
        <TextInput
          style={styles.input}
          value={value.value}
          onChangeText={(t) => onChange({ ...value, value: t })}
          placeholder={scale.numericRange ? 'npr. 85' : 'npr. magna cum laude, 4+, Sehr gut'}
          keyboardType={scale.numericRange ? 'decimal-pad' : 'default'}
          accessibilityLabel="Ciljana ocjena"
          maxLength={60}
          placeholderTextColor={colors.textMuted}
        />
      )}

      {scale.id === 'custom' ? (
        <>
          <Text style={styles.label}>Koliko detaljno želiš znati gradivo?</Text>
          <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Dubina znanja">
            {MASTERY_TIERS.map((t) => (
              <Chip key={t} label={TIER_LABELS[t]} selected={value.tier === t} onPress={() => onChange({ ...value, tier: t })} />
            ))}
          </View>
        </>
      ) : null}

      {value.value || value.tier ? (
        <Text style={[styles.help, { color: status.ok ? colors.success : colors.danger }]} accessibilityLiveRegion="polite">
          {status.ok ? `Dubina vodiča: ${status.text}` : status.text}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: font.body, fontWeight: '600', color: colors.text },
  help: { fontSize: font.small, color: colors.textMuted, lineHeight: 20 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  input: {
    minHeight: touch,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    fontSize: font.body,
    color: colors.text,
    backgroundColor: colors.card,
  },
});
