import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import type { GuideItem, GuideSection, ItemKind } from '@shared/guide';
import { colors, font, radius, space, touch } from '@/theme';
import { Banner, Button, Card, Chip, EmptyState, SectionTitle } from '@/components/ui';
import { useGuide } from '@/lib/useGuide';
import { addItem, deleteItem, removeImage, setNote, updateItem, updateSectionText, type SavedGuide } from '@/lib/guideModel';
import { KIND_LABELS } from '@/lib/format';

type Draft = Pick<GuideItem, 'id' | 'kind' | 'term' | 'content' | 'formula'>;

function Field(props: { label: string; value: string; onChange: (t: string) => void; multiline?: boolean; mono?: boolean }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.fieldLabel}>{props.label}</Text>
      <TextInput
        value={props.value}
        onChangeText={props.onChange}
        multiline={props.multiline}
        accessibilityLabel={props.label}
        style={[styles.input, props.multiline && styles.multiline, props.mono && styles.mono]}
        placeholderTextColor={colors.textMuted}
      />
    </View>
  );
}

export default function EditSection() {
  const { id, section } = useLocalSearchParams<{ id: string; section: string }>();
  const { guide, state, update } = useGuide(id);
  const s = guide?.content.sections.find((x) => x.id === section);

  if (state === 'loading') return <Text style={{ padding: space.xl }}>Učitavam…</Text>;
  if (!guide || !s) return <EmptyState icon="🔍" title="Dio nije pronađen" text="Možda je vodič obrisan." />;
  return <EditForm key={`${guide.id}:${s.id}`} guide={guide} s={s} update={update} />;
}

function EditForm({ guide, s, update }: { guide: SavedGuide; s: GuideSection; update: ReturnType<typeof useGuide>['update'] }) {
  const [title, setTitle] = useState(s.title);
  const [overview, setOverview] = useState(s.overview);
  const [note, setNoteText] = useState(guide.notes[s.id] ?? '');
  const [items, setItems] = useState<Draft[]>(() => s.items.map(({ id: iid, kind, term, content, formula }) => ({ id: iid, kind, term, content, formula })));
  const [newItem, setNewItem] = useState<Omit<Draft, 'id'>>({ kind: 'concept', term: '', content: '', formula: '' });

  const save = async () => {
    const ok = await update((g) => {
      let next = updateSectionText(g, s.id, { title, overview });
      for (const d of items) {
        const orig = s.items.find((i) => i.id === d.id);
        if (orig && (orig.term !== d.term || orig.content !== d.content || orig.formula !== d.formula)) {
          next = updateItem(next, s.id, d.id, { term: d.term, content: d.content, formula: d.formula });
        }
      }
      for (const orig of s.items) if (!items.some((d) => d.id === orig.id)) next = deleteItem(next, s.id, orig.id);
      if (newItem.content.trim() || newItem.formula.trim()) next = addItem(next, s.id, newItem);
      return setNote(next, s.id, note);
    });
    if (ok) router.back();
  };

  const removeItem = (iid: string) =>
    Alert.alert('Ukloniti stavku?', 'Stavka će biti uklonjena kada sačuvaš promjene.', [
      { text: 'Odustani', style: 'cancel' },
      { text: 'Ukloni', style: 'destructive', onPress: () => setItems((xs) => xs.filter((x) => x.id !== iid)) },
    ]);

  const dropImage = (imageId: string) =>
    Alert.alert('Ukloniti sliku iz ovog dijela?', undefined, [
      { text: 'Odustani', style: 'cancel' },
      { text: 'Ukloni', style: 'destructive', onPress: () => update((g) => removeImage(g, s.id, imageId)) },
    ]);

  const patch = (iid: string, p: Partial<Draft>) => setItems((xs) => xs.map((x) => (x.id === iid ? { ...x, ...p } : x)));

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Banner tone="info">
          Izmjene se čuvaju samo na ovom uređaju. Stavke koje sam/a dodaš označene su kao tvoje bilješke jer nemaju izvor u materijalima.
        </Banner>
        <Card style={{ gap: space.md }}>
          <Field label="Naslov dijela" value={title} onChange={setTitle} />
          <Field label="Kratki uvod" value={overview} onChange={setOverview} multiline />
          <Field label="Moja bilješka" value={note} onChange={setNoteText} multiline />
        </Card>

        <SectionTitle>Stavke ({items.length})</SectionTitle>
        {items.map((d) => (
          <Card key={d.id} style={{ gap: space.sm }}>
            <Text style={styles.kind}>{KIND_LABELS[d.kind].toUpperCase()}</Text>
            <Field label="Pojam / naziv" value={d.term} onChange={(t) => patch(d.id, { term: t })} />
            {d.kind === 'formula' || d.formula ? (
              <Field label="Formula" value={d.formula} onChange={(t) => patch(d.id, { formula: t })} mono />
            ) : null}
            <Field label="Objašnjenje" value={d.content} onChange={(t) => patch(d.id, { content: t })} multiline />
            <Button title="Ukloni stavku" variant="ghost" onPress={() => removeItem(d.id)} />
          </Card>
        ))}

        {s.imageIds.length > 0 ? (
          <Card style={{ gap: space.sm }}>
            <SectionTitle>Slike</SectionTitle>
            {s.imageIds.map((imgId) => {
              const meta = guide.content.images.find((i) => i.id === imgId);
              return (
                <View key={imgId} style={styles.imageRow}>
                  <Text style={[styles.fieldLabel, { flex: 1 }]} numberOfLines={2}>
                    {meta?.caption || imgId}
                  </Text>
                  <Pressable onPress={() => dropImage(imgId)} accessibilityRole="button" accessibilityLabel="Ukloni sliku" style={styles.smallBtn}>
                    <Text style={{ color: colors.danger, fontWeight: '600' }}>Ukloni</Text>
                  </Pressable>
                </View>
              );
            })}
          </Card>
        ) : null}

        <Card style={{ gap: space.sm }}>
          <SectionTitle>Dodaj svoju stavku</SectionTitle>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {(Object.keys(KIND_LABELS) as ItemKind[]).map((k) => (
              <Chip key={k} label={KIND_LABELS[k]} selected={newItem.kind === k} onPress={() => setNewItem({ ...newItem, kind: k })} />
            ))}
          </View>
          <Field label="Pojam / naziv" value={newItem.term} onChange={(t) => setNewItem({ ...newItem, term: t })} />
          {newItem.kind === 'formula' ? (
            <Field label="Formula" value={newItem.formula} onChange={(t) => setNewItem({ ...newItem, formula: t })} mono />
          ) : null}
          <Field label="Objašnjenje" value={newItem.content} onChange={(t) => setNewItem({ ...newItem, content: t })} multiline />
        </Card>

        <Button title="Sačuvaj promjene" onPress={save} />
        <Button title="Odustani" variant="ghost" onPress={() => router.back()} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl * 2 },
  fieldLabel: { fontSize: font.small, fontWeight: '600', color: colors.text },
  input: {
    minHeight: touch,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    fontSize: font.body,
    color: colors.text,
    backgroundColor: colors.card,
  },
  multiline: { minHeight: 100, textAlignVertical: 'top' },
  mono: { fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace' }), fontSize: 17 },
  kind: { fontSize: 12, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.5 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  imageRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  smallBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.sm },
});
