import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import type { GuideImage } from '@shared/guide';
import { colors, font, radius, space } from '@/theme';
import { Banner, Button, Card, Checkbox, EmptyState, ProgressBar, SectionTitle } from '@/components/ui';
import { SectionView } from '@/components/GuideParts';
import { useGuide } from '@/lib/useGuide';
import { progress, toggleLearned, toggleSelfCheck } from '@/lib/guideModel';
import { deleteGuide, imageUri } from '@/lib/storage';
import { COVERAGE_DISCLAIMER, formatDate } from '@/lib/format';
import { createPdf, HEAVY_IMAGE_BYTES, sharePdf, totalImageBytes } from '@/lib/pdf';

export default function GuideScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { guide, state, update } = useGuide(id);
  const [exporting, setExporting] = useState(false);
  const [includeImages, setIncludeImages] = useState(true);
  const [showWarnings, setShowWarnings] = useState(false);

  const uriFor = useCallback((img: GuideImage) => (id ? imageUri(id, img) : null), [id]);

  if (state === 'loading') return <Text style={styles.loading}>Učitavam…</Text>;
  if (state === 'missing' || !guide) {
    return (
      <EmptyState icon="🔍" title="Vodič nije pronađen" text="Možda je obrisan.">
        <Button title="Nazad na moje vodiče" onPress={() => router.replace('/')} />
      </EmptyState>
    );
  }

  const c = guide.content;
  const p = progress(guide);

  const exportPdf = async () => {
    setExporting(true);
    try {
      if (includeImages && c.images.length > 0) {
        const bytes = await totalImageBytes(guide);
        if (bytes > HEAVY_IMAGE_BYTES) {
          const proceed = await new Promise<boolean>((resolve) =>
            Alert.alert('Puno slika', 'Vodič ima mnogo velikih slika pa izrada PDF-a može potrajati ili ne uspjeti na starijim telefonima.', [
              { text: 'Bez slika', onPress: () => resolve(false) },
              { text: 'Nastavi sa slikama', onPress: () => resolve(true) },
            ]),
          );
          if (!proceed) setIncludeImages(false);
          const uri = await createPdf(guide, proceed);
          await sharePdf(uri);
          return;
        }
      }
      const uri = await createPdf(guide, includeImages);
      await sharePdf(uri);
    } catch (e) {
      Alert.alert(
        'PDF nije napravljen',
        `${(e as Error).message || 'Nepoznata greška.'}${includeImages ? ' Pokušaj isključiti slike i izvesti ponovo.' : ''}`,
      );
    } finally {
      setExporting(false);
    }
  };

  const confirmDelete = () =>
    Alert.alert('Obrisati vodič?', 'Vodič, njegove slike i tvoje bilješke bit će trajno obrisani s ovog uređaja.', [
      { text: 'Odustani', style: 'cancel' },
      {
        text: 'Obriši',
        style: 'destructive',
        onPress: () => {
          deleteGuide(guide.id);
          router.replace('/');
        },
      },
    ]);

  const sectionIndex = (sid: string | null) => c.sections.findIndex((s) => s.id === sid);

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: guide.subject }} />

      <View style={{ gap: space.xs }}>
        <Text style={styles.title} accessibilityRole="header">
          {c.title}
        </Text>
        <Text style={styles.meta}>
          {guide.subject} · cilj: {guide.target.label} ({guide.target.scaleName}) · {formatDate(guide.createdAt)}
        </Text>
      </View>

      <Card style={{ gap: space.sm }}>
        <Text style={styles.label}>
          Naučeno {p.learned} od {p.total} dijelova
        </Text>
        <ProgressBar value={p.fraction} label="Napredak učenja" />
      </Card>

      {c.summary ? <Text style={styles.body}>{c.summary}</Text> : null}

      <Banner tone="warning" title="Procjena, ne garancija">
        {`${c.coverageNote ? `${c.coverageNote} ` : ''}${COVERAGE_DISCLAIMER}`}
      </Banner>

      {c.warnings.length > 0 ? (
        <Pressable onPress={() => setShowWarnings(!showWarnings)} accessibilityRole="button" accessibilityState={{ expanded: showWarnings }}>
          <Banner tone="error" title={`Napomene o obradi materijala (${c.warnings.length}) ${showWarnings ? '▲' : '▼'}`}>
            {showWarnings ? (
              <View style={{ gap: 4 }}>
                {c.warnings.map((w, i) => (
                  <Text key={i} style={styles.small}>
                    • {w}
                  </Text>
                ))}
              </View>
            ) : (
              <Text style={styles.small}>Neki dijelovi možda nisu pročitani pouzdano. Dodirni za detalje.</Text>
            )}
          </Banner>
        </Pressable>
      ) : null}

      {c.priorities.length > 0 ? (
        <Card style={[styles.priority, { gap: space.sm }]}>
          <SectionTitle>⭐ Prvo nauči ovo</SectionTitle>
          {c.priorities.map((pr, i) => {
            const si = sectionIndex(pr.sectionId);
            return (
              <Text key={i} style={styles.body}>
                {i + 1}. {pr.text}
                {si >= 0 ? <Text style={styles.small}>{`  → ${si + 1}. ${c.sections[si].title}`}</Text> : null}
              </Text>
            );
          })}
        </Card>
      ) : null}

      <SectionTitle>Gradivo</SectionTitle>
      {c.sections.map((s, i) => (
        <SectionView
          key={s.id}
          index={i}
          section={s}
          images={c.images}
          sources={guide.sources}
          learned={guide.learnedSectionIds.includes(s.id)}
          note={guide.notes[s.id]}
          imageUri={uriFor}
          onToggleLearned={() => update((g) => toggleLearned(g, s.id))}
          onEdit={() => router.push({ pathname: '/edit/[id]', params: { id: guide.id, section: s.id } })}
        />
      ))}

      {c.selfCheck.length > 0 ? (
        <Card style={{ gap: space.xs }}>
          <SectionTitle>✅ Provjeri svoje znanje</SectionTitle>
          <Text style={styles.small}>Odgovori bez gledanja, pa označi pitanja koja znaš.</Text>
          {c.selfCheck.map((q, i) => (
            <View key={i}>
              <Checkbox checked={guide.checkedSelfCheck.includes(i)} label={q.question} onToggle={() => update((g) => toggleSelfCheck(g, i))} />
              {q.hint ? <Text style={[styles.small, { marginLeft: 38 }]}>Pomoć: {q.hint}</Text> : null}
            </View>
          ))}
        </Card>
      ) : null}

      <Card style={{ gap: space.xs }}>
        <SectionTitle>Izvori</SectionTitle>
        {guide.sources.map((s) => (
          <Text key={s.id} style={styles.small}>
            • {s.name}
            {s.pageCount ? ` (${s.pageCount} ${s.kind === 'pptx' ? 'slajdova' : 'str.'})` : ''}
          </Text>
        ))}
      </Card>

      <Card style={{ gap: space.md }}>
        <SectionTitle>Izvoz</SectionTitle>
        <View style={styles.switchRow}>
          <Text style={[styles.body, { flex: 1 }]}>Uključi slike u PDF</Text>
          <Switch value={includeImages} onValueChange={setIncludeImages} accessibilityLabel="Uključi slike u PDF" />
        </View>
        <Button title="Izvezi i podijeli PDF" icon="⬇" onPress={exportPdf} loading={exporting} />
        <Button title="Obriši vodič" variant="danger" onPress={confirmDelete} />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl * 2 },
  loading: { padding: space.xl, color: colors.textMuted, fontSize: font.body },
  title: { fontSize: font.title, fontWeight: '800', color: colors.text },
  meta: { fontSize: font.small, color: colors.textMuted },
  label: { fontSize: font.body, fontWeight: '600', color: colors.text },
  body: { fontSize: font.body, color: colors.text, lineHeight: 23 },
  small: { fontSize: font.small, color: colors.textMuted, lineHeight: 20 },
  priority: { backgroundColor: colors.primarySoft, borderColor: colors.primary, borderRadius: radius.lg },
  switchRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
});
