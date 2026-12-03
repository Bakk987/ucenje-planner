import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text } from 'react-native';
import { router } from 'expo-router';
import { colors, font, space } from '@/theme';
import { Button, Card, SectionTitle } from '@/components/ui';
import { clearCache, deleteAllData } from '@/lib/storage';
import { API_URL } from '@/lib/config';
import { checkServer } from '@/lib/api';

function P({ children }: { children: string }) {
  return <Text style={styles.p}>{children}</Text>;
}

export default function Privacy() {
  const [serverState, setServerState] = useState<string | null>(null);

  const deleteAll = () =>
    Alert.alert('Obrisati sve podatke?', 'Svi vodiči, slike, bilješke i privremene datoteke bit će trajno obrisani s ovog uređaja.', [
      { text: 'Odustani', style: 'cancel' },
      {
        text: 'Obriši sve',
        style: 'destructive',
        onPress: () => {
          try {
            deleteAllData();
            Alert.alert('Obrisano', 'Svi podaci aplikacije na ovom uređaju su obrisani.');
            router.replace('/');
          } catch (e) {
            Alert.alert('Greška', (e as Error).message);
          }
        },
      },
    ]);

  const test = async () => {
    setServerState('Provjeravam…');
    try {
      const h = await checkServer();
      setServerState(h.aiConfigured ? 'Server je dostupan i spreman.' : 'Server je dostupan, ali AI ključ nije podešen.');
    } catch (e) {
      setServerState((e as Error).message);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Card style={styles.card}>
        <SectionTitle>Šta se dešava s tvojim materijalima</SectionTitle>
        <P>1. Kada pokreneš izradu vodiča, odabrane datoteke se šalju (HTTPS ako je server tako podešen) na server aplikacije.</P>
        <P>
          2. Server ih drži samo u radnoj memoriji – ne zapisuje ih na disk. Iz njih izdvaja tekst i slike i šalje sadržaj AI servisu Anthropic
          (model Claude) radi analize. Anthropic obrađuje te podatke prema svojim pravilima za API korisnike; ova aplikacija ne kontroliše njihovo
          zadržavanje.
        </P>
        <P>
          3. Kada je vodič gotov i preuzet na telefon, aplikacija odmah traži od servera da obriše posao i sve podatke. Ako se to ne desi (npr. prekid
          veze), server ih automatski briše nakon kratkog vremena (zadano 15 minuta) ili pri ponovnom pokretanju.
        </P>
        <P>4. Ako prekineš analizu ili izađeš s ekrana tokom obrade, analiza se otkazuje i podaci se brišu sa servera.</P>
        <P>
          5. Na telefonu se čuva samo gotov vodič (tekst i odabrane slike) u privatnom prostoru aplikacije. Originalne datoteke se ne čuvaju –
          privremene kopije se brišu nakon slanja. Podaci nisu dodatno šifrovani osim zaštite koju pruža operativni sistem.
        </P>
        <P>6. Aplikacija nema korisničke račune, reklame ni analitiku.</P>
      </Card>

      <Card style={styles.card}>
        <SectionTitle>Brisanje</SectionTitle>
        <P>Pojedinačni vodič možeš obrisati u samom vodiču ili dugim pritiskom na listi. Ovdje možeš obrisati sve odjednom.</P>
        <Button
          title="Očisti privremene datoteke"
          variant="secondary"
          onPress={() => {
            clearCache();
            Alert.alert('Gotovo', 'Privremene datoteke (kopije odabranih materijala, izvezeni PDF-ovi) su obrisane.');
          }}
        />
        <Button title="Obriši sve podatke aplikacije" variant="danger" onPress={deleteAll} />
      </Card>

      <Card style={styles.card}>
        <SectionTitle>Server</SectionTitle>
        <P>{`Adresa: ${API_URL}`}</P>
        <Button title="Provjeri vezu sa serverom" variant="secondary" onPress={test} />
        {serverState ? <Text style={styles.p}>{serverState}</Text> : null}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl * 2 },
  card: { gap: space.md },
  p: { fontSize: font.body, color: colors.text, lineHeight: 23 },
});
