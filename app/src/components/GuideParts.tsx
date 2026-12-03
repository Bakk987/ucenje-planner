import { useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { GuideImage, GuideItem, GuideSection, SourceFile } from '@shared/guide';
import { colors, font, radius, space } from '@/theme';
import { formatSourceRef, formatSourceRefs, IMPORTANCE_LABELS, KIND_LABELS } from '@/lib/format';
import { isUserItem } from '@/lib/guideModel';
import { Checkbox } from './ui';

const KIND_STYLE: Partial<Record<GuideItem['kind'], { bg: string; border: string }>> = {
  definition: { bg: colors.definitionSoft, border: colors.definition },
  formula: { bg: colors.formulaSoft, border: colors.formula },
  example: { bg: colors.exampleSoft, border: colors.example },
};

const mathFont = Platform.select({ ios: 'Times New Roman', android: 'serif', default: 'serif' });

/** Renders text with simple "- " bullet lists preserved. */
export function RichText({ text, style }: { text: string; style?: object }) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  return (
    <View style={{ gap: 2 }}>
      {lines.map((line, i) => {
        const bullet = /^\s*(?:[-•*]|\d+[.)])\s+(.*)$/.exec(line);
        return bullet ? (
          <View key={i} style={{ flexDirection: 'row', gap: 6 }}>
            <Text style={[styles.body, style]}>•</Text>
            <Text style={[styles.body, style, { flex: 1 }]}>{bullet[1]}</Text>
          </View>
        ) : (
          <Text key={i} style={[styles.body, style]}>
            {line}
          </Text>
        );
      })}
    </View>
  );
}

export function ItemView({ item, sources }: { item: GuideItem; sources: SourceFile[] }) {
  const ks = KIND_STYLE[item.kind];
  const label = `${KIND_LABELS[item.kind]}${item.importance !== 'important' ? ` · ${IMPORTANCE_LABELS[item.importance]}` : ''}`;
  return (
    <View style={[styles.item, ks && { backgroundColor: ks.bg, borderLeftColor: ks.border }]}>
      <Text style={[styles.kind, ks && { color: ks.border }]}>{label.toUpperCase()}</Text>
      {item.term ? <Text style={styles.term}>{item.term}</Text> : null}
      {item.formula ? (
        <Text style={[styles.formula, { fontFamily: mathFont }]} selectable accessibilityLabel={`Formula: ${item.formula}`}>
          {item.formula}
        </Text>
      ) : null}
      {item.content ? <RichText text={item.content} /> : null}
      {item.sourceRefs.length ? <Text style={styles.src}>Izvor: {formatSourceRefs(item.sourceRefs, sources)}</Text> : null}
      {isUserItem(item) ? <Text style={styles.src}>Tvoja bilješka</Text> : null}
      {item.uncertain ? (
        <View style={styles.uncertain} accessible accessibilityLabel={`Upozorenje: provjeri u izvoru. ${item.uncertaintyNote}`}>
          <Text style={styles.uncertainText}>⚠ Provjeri u izvoru{item.uncertaintyNote ? `: ${item.uncertaintyNote}` : ''}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function GuideImageView({ image, uri, sources }: { image: GuideImage; uri: string | null; sources: SourceFile[] }) {
  if (!uri) return null;
  const ratio = image.width && image.height ? image.width / image.height : 4 / 3;
  return (
    <View style={styles.figure}>
      <Image
        source={{ uri }}
        style={[styles.image, { aspectRatio: Math.max(0.5, Math.min(ratio, 3)) }]}
        resizeMode="contain"
        accessible
        accessibilityLabel={image.caption || 'Slika iz materijala'}
      />
      {image.caption ? <Text style={styles.caption}>{image.caption}</Text> : null}
      {image.explanation ? <Text style={styles.body}>{image.explanation}</Text> : null}
      <Text style={styles.src}>Izvor: {formatSourceRef(image.sourceRef, sources)}</Text>
    </View>
  );
}

export function SectionView(props: {
  index: number;
  section: GuideSection;
  images: GuideImage[];
  sources: SourceFile[];
  learned: boolean;
  note: string | undefined;
  imageUri: (img: GuideImage) => string | null;
  onToggleLearned: () => void;
  onEdit: () => void;
  initiallyOpen?: boolean;
}) {
  const { index, section, sources, learned, note } = props;
  const [open, setOpen] = useState(props.initiallyOpen ?? index === 0);
  const sectionImages = section.imageIds.map((id) => props.images.find((i) => i.id === id)).filter((i): i is GuideImage => !!i);
  return (
    <View style={[styles.section, learned && styles.sectionLearned]}>
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${index + 1}. ${section.title}${learned ? ', naučeno' : ''}`}
        accessibilityHint={open ? 'Sakrij sadržaj' : 'Prikaži sadržaj'}
        style={styles.sectionHeader}
      >
        <Text style={styles.sectionTitle}>
          {index + 1}. {section.title}
        </Text>
        <Text style={styles.chevron}>{open ? '▲' : '▼'}</Text>
      </Pressable>
      <Text style={styles.meta}>
        {section.items.length} stavki{sectionImages.length ? ` · ${sectionImages.length} slika` : ''}
        {learned ? ' · ✓ naučeno' : ''}
      </Text>
      {open ? (
        <View style={{ gap: space.sm, marginTop: space.sm }}>
          {section.overview ? <RichText text={section.overview} style={{ color: colors.textMuted }} /> : null}
          {section.items.map((item) => (
            <ItemView key={item.id} item={item} sources={sources} />
          ))}
          {sectionImages.map((img) => (
            <GuideImageView key={img.id} image={img} uri={props.imageUri(img)} sources={sources} />
          ))}
          {note ? (
            <View style={styles.note}>
              <Text style={styles.kind}>MOJA BILJEŠKA</Text>
              <RichText text={note} />
            </View>
          ) : null}
          {section.sourceRefs.length ? <Text style={styles.src}>Izvori: {formatSourceRefs(section.sourceRefs, sources)}</Text> : null}
          <View style={styles.sectionActions}>
            <View style={{ flex: 1 }}>
              <Checkbox checked={learned} label="Naučeno" onToggle={props.onToggleLearned} hint="Označi ovaj dio kao naučen" />
            </View>
            <Pressable onPress={props.onEdit} accessibilityRole="button" accessibilityLabel={`Uredi dio ${section.title}`} style={styles.editBtn}>
              <Text style={styles.editText}>✎ Uredi</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: font.body, color: colors.text, lineHeight: 23 },
  item: {
    padding: space.md,
    borderRadius: radius.sm,
    borderLeftWidth: 4,
    borderLeftColor: colors.border,
    backgroundColor: colors.bg,
    gap: 4,
  },
  kind: { fontSize: 12, fontWeight: '700', letterSpacing: 0.5, color: colors.textMuted },
  term: { fontSize: font.body, fontWeight: '700', color: colors.text },
  formula: { fontSize: 20, color: colors.text, paddingVertical: space.xs },
  src: { fontSize: 13, color: colors.textMuted },
  uncertain: { backgroundColor: colors.warningSoft, borderRadius: 6, padding: space.sm, marginTop: 2 },
  uncertainText: { color: colors.warning, fontSize: font.small, fontWeight: '600' },
  figure: { gap: 4, paddingVertical: space.sm },
  image: { width: '100%', borderRadius: radius.sm, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border },
  caption: { fontSize: font.small, fontWeight: '600', color: colors.text },
  section: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: space.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  sectionLearned: { borderColor: colors.success, borderWidth: 1.5 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: space.sm },
  sectionTitle: { flex: 1, fontSize: font.h3, fontWeight: '700', color: colors.text },
  chevron: { fontSize: 14, color: colors.textMuted },
  meta: { fontSize: 13, color: colors.textMuted },
  note: { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.textMuted, borderRadius: radius.sm, padding: space.md, gap: 4 },
  sectionActions: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.xs },
  editBtn: { minHeight: 44, paddingHorizontal: space.md, justifyContent: 'center' },
  editText: { color: colors.primary, fontWeight: '600', fontSize: font.body },
});
