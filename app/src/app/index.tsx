import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, Stack, useFocusEffect } from 'expo-router';
import { colors, font, space } from '@/theme';
import { Button, Card, EmptyState, ProgressBar } from '@/components/ui';
import type { GuideSummary } from '@/lib/guideModel';
import { deleteGuide, listGuides } from '@/lib/storage';
import { formatDate } from '@/lib/format';

export default function Home() {
  const [guides, setGuides] = useState<GuideSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    listGuides()
      .then((g) => {
        setGuides(g);
        setError(null);
      })
      .catch((e) => setError(`Vodiči se ne mogu učitati: ${(e as Error).message}`));
  }, []);

  useFocusEffect(reload);

  const confirmDelete = (g: GuideSummary) => {
    Alert.alert('Obrisati vodič?', `„${g.title}“ će biti trajno obrisan s ovog uređaja, uključujući slike i bilješke.`, [
      { text: 'Odustani', style: 'cancel' },
      {
        text: 'Obriši',
        style: 'destructive',
        onPress: () => {
          try {
            deleteGuide(g.id);
          } catch (e) {
            Alert.alert('Greška', (e as Error).message);
          }
          reload();
        },
      },
    ]);
  };

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={() => router.push('/privacy')} accessibilityRole="button" accessibilityLabel="Privatnost i podaci" hitSlop={10}>
              <Text style={styles.headerLink}>Privatnost</Text>
            </Pressable>
          ),
        }}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <FlatList
        data={guides ?? []}
        keyExtractor={(g) => g.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          guides && guides.length > 0 ? (
            <Button title="Novi vodič za učenje" icon="＋" onPress={() => router.push('/new')} style={{ marginBottom: space.md }} />
          ) : undefined
        }
        ListEmptyComponent={
          guides ? (
            <EmptyState
              icon="📚"
              title="Još nemaš nijedan vodič"
              text="Učitaj skripte, prezentacije, PDF-ove ili fotografije bilješki, odaberi ciljanu ocjenu i dobićeš sažet vodič s onim što trebaš naučiti."
            >
              <Button title="Napravi prvi vodič" icon="＋" onPress={() => router.push('/new')} style={{ marginTop: space.md, alignSelf: 'stretch' }} />
            </EmptyState>
          ) : (
            <Text style={styles.muted}>Učitavam…</Text>
          )
        }
        renderItem={({ item: g }) => {
          const fraction = g.sectionCount ? g.learnedCount / g.sectionCount : 0;
          return (
            <Pressable
              onPress={() => router.push({ pathname: '/guide/[id]', params: { id: g.id } })}
              onLongPress={() => confirmDelete(g)}
              accessibilityRole="button"
              accessibilityLabel={`${g.title}, ${g.subject}, cilj ${g.targetLabel}, naučeno ${g.learnedCount} od ${g.sectionCount}`}
              accessibilityHint="Otvori vodič. Dugi pritisak za brisanje."
            >
              <Card style={{ gap: space.sm }}>
                <Text style={styles.title}>{g.title}</Text>
                <Text style={styles.muted}>
                  {g.subject} · cilj: {g.targetLabel}
                </Text>
                <ProgressBar value={fraction} label="Napredak učenja" />
                <View style={styles.row}>
                  <Text style={styles.muted}>
                    Naučeno {g.learnedCount}/{g.sectionCount} · {formatDate(g.updatedAt)}
                  </Text>
                  <Pressable onPress={() => confirmDelete(g)} accessibilityRole="button" accessibilityLabel={`Obriši vodič ${g.title}`} hitSlop={10}>
                    <Text style={styles.delete}>Obriši</Text>
                  </Pressable>
                </View>
              </Card>
            </Pressable>
          );
        }}
        ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  list: { padding: space.lg, flexGrow: 1 },
  title: { fontSize: font.h3, fontWeight: '700', color: colors.text },
  muted: { fontSize: font.small, color: colors.textMuted },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  delete: { color: colors.danger, fontWeight: '600', fontSize: font.small, padding: space.xs },
  headerLink: { color: colors.primary, fontWeight: '600', fontSize: font.body },
  error: { color: colors.danger, padding: space.lg },
});
