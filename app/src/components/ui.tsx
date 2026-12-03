import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, font, radius, space, touch } from '@/theme';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

export function Button(props: {
  title: string;
  onPress: () => void;
  variant?: Variant;
  disabled?: boolean;
  loading?: boolean;
  icon?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { title, onPress, variant = 'primary', disabled, loading, icon, accessibilityHint, style } = props;
  const v = variantStyles[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled || !!loading, busy: !!loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [styles.button, v.container, (disabled || loading) && styles.disabled, pressed && styles.pressed, style]}
    >
      {loading ? <ActivityIndicator color={v.text.color} /> : null}
      <Text style={[styles.buttonText, v.text]}>
        {icon ? `${icon}  ` : ''}
        {title}
      </Text>
    </Pressable>
  );
}

const variantStyles: Record<Variant, { container: ViewStyle; text: { color: string } }> = {
  primary: { container: { backgroundColor: colors.primary }, text: { color: colors.primaryText } },
  secondary: { container: { backgroundColor: colors.primarySoft }, text: { color: colors.primary } },
  danger: { container: { backgroundColor: colors.dangerSoft }, text: { color: colors.danger } },
  ghost: { container: { backgroundColor: 'transparent' }, text: { color: colors.primary } },
};

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Banner({ tone, title, children }: { tone: 'info' | 'warning' | 'error' | 'success'; title?: string; children: ReactNode }) {
  const map = {
    info: [colors.primarySoft, colors.primary],
    warning: [colors.warningSoft, colors.warning],
    error: [colors.dangerSoft, colors.danger],
    success: [colors.successSoft, colors.success],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View
      style={[styles.banner, { backgroundColor: bg, borderLeftColor: fg }]}
      accessibilityRole={tone === 'error' ? 'alert' : undefined}
      accessibilityLiveRegion={tone === 'error' ? 'assertive' : 'polite'}
    >
      {title ? <Text style={[styles.bannerTitle, { color: fg }]}>{title}</Text> : null}
      {typeof children === 'string' ? <Text style={styles.bannerText}>{children}</Text> : children}
    </View>
  );
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: pct }}>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct}%` }]} />
      </View>
    </View>
  );
}

export function Checkbox({ checked, label, onToggle, hint }: { checked: boolean; label: string; onToggle: () => void; hint?: string }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onToggle}
      style={styles.checkRow}
      hitSlop={6}
    >
      <View style={[styles.box, checked && styles.boxChecked]}>{checked ? <Text style={styles.tick}>✓</Text> : null}</View>
      <Text style={styles.checkLabel}>{label}</Text>
    </Pressable>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

export function EmptyState({ icon, title, text, children }: { icon: string; title: string; text: string; children?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyIcon} accessibilityElementsHidden importantForAccessibility="no">
        {icon}
      </Text>
      <Text style={styles.emptyTitle} accessibilityRole="header">
        {title}
      </Text>
      <Text style={styles.emptyText}>{text}</Text>
      {children}
    </View>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <Text style={styles.sectionTitle} accessibilityRole="header">
      {children}
    </Text>
  );
}

export const styles = StyleSheet.create({
  button: {
    minHeight: touch,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: space.sm,
  },
  buttonText: { fontSize: font.body, fontWeight: '600' },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.8 },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: space.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  banner: { borderLeftWidth: 4, borderRadius: radius.sm, padding: space.md, gap: space.xs },
  bannerTitle: { fontWeight: '700', fontSize: font.small },
  bannerText: { color: colors.text, fontSize: font.small, lineHeight: 20 },
  track: { height: 10, backgroundColor: colors.border, borderRadius: 5, overflow: 'hidden' },
  fill: { height: 10, backgroundColor: colors.primary, borderRadius: 5 },
  checkRow: { flexDirection: 'row', alignItems: 'center', minHeight: touch, gap: space.md },
  box: {
    width: 26,
    height: 26,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxChecked: { backgroundColor: colors.success, borderColor: colors.success },
  tick: { color: '#fff', fontWeight: '800', fontSize: 16 },
  checkLabel: { flex: 1, fontSize: font.body, color: colors.text },
  chip: {
    minHeight: 40,
    paddingHorizontal: space.md,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.card,
    justifyContent: 'center',
  },
  chipSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  chipText: { color: colors.text, fontSize: font.small },
  chipTextSelected: { color: colors.primary, fontWeight: '700' },
  empty: { alignItems: 'center', padding: space.xl, gap: space.sm },
  emptyIcon: { fontSize: 48 },
  emptyTitle: { fontSize: font.h2, fontWeight: '700', color: colors.text, textAlign: 'center' },
  emptyText: { fontSize: font.body, color: colors.textMuted, textAlign: 'center', lineHeight: 22 },
  sectionTitle: { fontSize: font.h3, fontWeight: '700', color: colors.text, marginBottom: space.sm },
});
