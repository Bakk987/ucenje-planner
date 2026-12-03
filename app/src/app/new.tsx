import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, Stack } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { resolveTarget } from '@shared/grading';
import type { JobStatus } from '@shared/guide';
import { colors, font, radius, space, touch } from '@/theme';
import { Banner, Button, Card, ProgressBar, SectionTitle } from '@/components/ui';
import { GradePicker, describeSelection, type GradeSelection } from '@/components/GradePicker';
import { ACCEPTED_MIME_TYPES, checkFiles, formatBytes, mergePicked, type PickedFile } from '@/lib/files';
import { LIMITS } from '@/lib/config';
import { ApiError, deleteJob, getJobResult, getJobStatus, startJob } from '@/lib/api';
import { deleteTemporaryCopies, saveNewGuide } from '@/lib/storage';

type Phase =
  | { name: 'form' }
  | { name: 'uploading'; progress: number }
  | { name: 'analyzing'; status: JobStatus }
  | { name: 'saving' }
  | { name: 'error'; message: string; details: string[] };

let keyCounter = 0;
const key = () => `p${Date.now()}-${keyCounter++}`;

export default function NewGuide() {
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [subject, setSubject] = useState('');
  const [grade, setGrade] = useState<GradeSelection>({ scaleId: 'school-1-5', value: '' });
  const [phase, setPhase] = useState<Phase>({ name: 'form' });
  const [rejectedByServer, setRejectedByServer] = useState<{ name: string; reason: string }[]>([]);
  const jobRef = useRef<string | null>(null);
  const abortUpload = useRef<(() => void) | null>(null);
  const cancelled = useRef(false);

  const { checks, totalError } = useMemo(() => checkFiles(files, LIMITS), [files]);
  const validFiles = checks.filter((c) => !c.error);
  const gradeStatus = describeSelection(grade);
  const busy = phase.name === 'uploading' || phase.name === 'analyzing' || phase.name === 'saving';

  // If the student leaves mid-analysis, cancel it on the server and delete the uploaded data there.
  useEffect(
    () => () => {
      cancelled.current = true;
      abortUpload.current?.();
      if (jobRef.current) void deleteJob(jobRef.current);
    },
    [],
  );

  const pickDocuments = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: ACCEPTED_MIME_TYPES, multiple: true, copyToCacheDirectory: true });
      if (res.canceled) return;
      const picked = res.assets.map((a) => ({ key: key(), uri: a.uri, name: a.name, size: a.size ?? null, mimeType: a.mimeType ?? null }));
      setFiles((f) => mergePicked(f, picked));
    } catch (e) {
      Alert.alert('Datoteke nisu učitane', `Odabir datoteka nije uspio. ${(e as Error).message}`);
    }
  };

  const pickPhotos = async (camera: boolean) => {
    try {
      if (camera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert(
            'Nema pristupa kameri',
            'Za fotografisanje materijala dozvoli pristup kameri u postavkama telefona. Umjesto toga možeš izabrati postojeće slike.',
            [{ text: 'U redu', style: 'cancel' }, ...(perm.canAskAgain ? [] : [{ text: 'Otvori postavke', onPress: () => Linking.openSettings() }])],
          );
          return;
        }
      }
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        quality: 0.85,
        allowsMultipleSelection: !camera,
        selectionLimit: LIMITS.maxFiles,
        // Ask iOS for JPEG instead of HEIC.
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      };
      const res = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (res.canceled) return;
      const picked = res.assets.map((a, i) => {
        const fallbackExt = a.mimeType === 'image/png' ? 'png' : 'jpg';
        return {
          key: key(),
          uri: a.uri,
          name: a.fileName || `fotografija-${Date.now()}-${i + 1}.${fallbackExt}`,
          size: a.fileSize ?? null,
          mimeType: a.mimeType ?? null,
        };
      });
      setFiles((f) => mergePicked(f, picked));
    } catch (e) {
      Alert.alert('Slike nisu učitane', `Pristup slikama nije uspio. Provjeri dozvole u postavkama. (${(e as Error).message})`);
    }
  };

  const removeFile = (k: string) => setFiles((f) => f.filter((x) => x.key !== k));

  const formError = (() => {
    if (validFiles.length === 0) return 'Dodaj barem jedan podržani materijal.';
    if (totalError) return totalError;
    if (!subject.trim()) return 'Upiši predmet ili kurs.';
    if (!gradeStatus.ok) return gradeStatus.text;
    return null;
  })();

  const pollUntilDone = async (jobId: string) => {
    let failures = 0;
    while (!cancelled.current) {
      await new Promise((r) => setTimeout(r, 2000));
      if (cancelled.current) return null;
      try {
        const status = await getJobStatus(jobId);
        failures = 0;
        if (status.stage === 'error') throw new ApiError(status.error ?? 'Analiza nije uspjela.', 500);
        if (status.stage === 'done') return status;
        setPhase({ name: 'analyzing', status });
      } catch (e) {
        if (e instanceof ApiError && e.status !== null) throw e;
        // Temporary network problem: keep trying for a while.
        if (++failures >= 8) throw e;
      }
    }
    return null;
  };

  const start = async () => {
    if (formError) return;
    const target = resolveTarget(grade);
    cancelled.current = false;
    setRejectedByServer([]);
    setPhase({ name: 'uploading', progress: 0 });
    try {
      const upload = startJob(
        validFiles.map((c) => ({ file: c.file, kind: c.kind! })),
        { subject: subject.trim(), scaleId: grade.scaleId, value: grade.value, tier: grade.tier },
        (p) => setPhase({ name: 'uploading', progress: p }),
      );
      abortUpload.current = upload.abort;
      const { jobId, rejected } = await upload.promise;
      abortUpload.current = null;
      jobRef.current = jobId;
      setRejectedByServer(rejected);
      setPhase({ name: 'analyzing', status: { id: jobId, stage: 'queued', progress: 0, message: 'U redu čekanja…', fileWarnings: [] } });

      const done = await pollUntilDone(jobId);
      if (!done) return;
      setPhase({ name: 'saving' });
      const result = await getJobResult(jobId);
      const saved = await saveNewGuide(result, subject.trim(), target);
      // The guide is on the device now; remove the job and its data from the server immediately.
      await deleteJob(jobId);
      jobRef.current = null;
      deleteTemporaryCopies(files.map((f) => f.uri));
      router.replace({ pathname: '/guide/[id]', params: { id: saved.id } });
    } catch (e) {
      abortUpload.current = null;
      if (cancelled.current) return;
      if (jobRef.current) {
        void deleteJob(jobRef.current);
        jobRef.current = null;
      }
      const err = e as ApiError;
      setPhase({
        name: 'error',
        message: err.message || 'Nešto je pošlo po zlu.',
        details: (err.rejected ?? []).map((r) => `${r.name}: ${r.reason}`),
      });
    }
  };

  const cancel = () => {
    Alert.alert('Prekinuti analizu?', 'Materijali i djelimični rezultati bit će obrisani sa servera.', [
      { text: 'Nastavi analizu', style: 'cancel' },
      {
        text: 'Prekini',
        style: 'destructive',
        onPress: () => {
          cancelled.current = true;
          abortUpload.current?.();
          if (jobRef.current) void deleteJob(jobRef.current);
          jobRef.current = null;
          setPhase({ name: 'form' });
        },
      },
    ]);
  };

  if (busy) {
    const status = phase.name === 'analyzing' ? phase.status : null;
    const progress = phase.name === 'uploading' ? phase.progress * 0.1 : phase.name === 'saving' ? 0.98 : 0.1 + 0.88 * (status?.progress ?? 0);
    const message =
      phase.name === 'uploading'
        ? `Šaljem materijale… ${Math.round(phase.progress * 100)}%`
        : phase.name === 'saving'
          ? 'Spremam vodič na uređaj…'
          : status?.message ?? 'Analiziram…';
    const warnings = [...(status?.fileWarnings ?? []), ...rejectedByServer.map((r) => `${r.name}: ${r.reason}`)];
    return (
      <ScrollView contentContainerStyle={styles.progressScreen}>
        <Stack.Screen options={{ headerBackVisible: false, gestureEnabled: false, title: 'Izrada vodiča' }} />
        <Text style={styles.bigIcon} accessibilityElementsHidden importantForAccessibility="no">
          ⏳
        </Text>
        <Text style={styles.progressTitle} accessibilityRole="header">
          Pravim tvoj vodič
        </Text>
        <Text style={styles.progressMsg} accessibilityLiveRegion="polite">
          {message}
        </Text>
        <ProgressBar value={progress} label="Napredak izrade vodiča" />
        <Text style={styles.help}>
          Velike skripte i skenirani materijali mogu se obrađivati nekoliko minuta. Ostavi aplikaciju otvorenu – ako izađeš s ovog ekrana, analiza se
          prekida.
        </Text>
        {warnings.length > 0 ? (
          <Banner tone="warning" title="Napomene o datotekama">
            <View style={{ gap: 4 }}>
              {warnings.map((w, i) => (
                <Text key={i} style={styles.bannerText}>
                  • {w}
                </Text>
              ))}
            </View>
          </Banner>
        ) : null}
        <Button title="Prekini" variant="danger" onPress={cancel} disabled={phase.name === 'saving'} />
      </ScrollView>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        {phase.name === 'error' ? (
          <Banner tone="error" title="Vodič nije napravljen">
            <View style={{ gap: 4 }}>
              <Text style={styles.bannerText}>{phase.message}</Text>
              {phase.details.map((d, i) => (
                <Text key={i} style={styles.bannerText}>
                  • {d}
                </Text>
              ))}
              <Text style={styles.bannerText}>Tvoji odabiri su sačuvani – možeš pokušati ponovo.</Text>
            </View>
          </Banner>
        ) : null}

        <Card style={{ gap: space.md }}>
          <SectionTitle>1. Materijali</SectionTitle>
          <Text style={styles.help}>
            PDF, Word (.docx), PowerPoint (.pptx) ili slike (JPG, PNG) – do {LIMITS.maxFiles} datoteka, najviše {formatBytes(LIMITS.maxFileBytes)} po
            datoteci. Skenirane stranice i fotografije bilješki čitaju se automatski.
          </Text>
          <View style={styles.pickRow}>
            <Button title="Datoteke" icon="📄" variant="secondary" onPress={pickDocuments} style={styles.pickBtn} />
            <Button title="Fotografije" icon="🖼" variant="secondary" onPress={() => pickPhotos(false)} style={styles.pickBtn} />
          </View>
          <Button title="Fotografiši materijal" icon="📷" variant="secondary" onPress={() => pickPhotos(true)} />

          {checks.length === 0 ? (
            <Text style={styles.emptyFiles}>Još nisi dodao/la nijedan materijal.</Text>
          ) : (
            <View style={{ gap: space.sm }}>
              {checks.map(({ file, error }) => (
                <View key={file.key} style={[styles.fileRow, error && styles.fileRowError]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fileName} numberOfLines={2}>
                      {file.name}
                    </Text>
                    <Text style={[styles.fileMeta, error && { color: colors.danger }]}>{error ?? formatBytes(file.size)}</Text>
                  </View>
                  <Pressable
                    onPress={() => removeFile(file.key)}
                    accessibilityRole="button"
                    accessibilityLabel={`Ukloni ${file.name}`}
                    style={styles.removeBtn}
                  >
                    <Text style={styles.removeText}>✕</Text>
                  </Pressable>
                </View>
              ))}
              {totalError ? <Text style={styles.errorText}>{totalError}</Text> : null}
              {checks.some((c) => c.error) ? (
                <Text style={styles.help}>Datoteke označene crvenom neće biti poslane. Ukloni ih ili ih zamijeni podržanim formatom.</Text>
              ) : null}
            </View>
          )}
        </Card>

        <Card style={{ gap: space.md }}>
          <SectionTitle>2. Predmet</SectionTitle>
          <TextInput
            style={styles.input}
            value={subject}
            onChangeText={setSubject}
            placeholder="npr. Biologija, Matematička analiza 1"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Predmet ili kurs"
            maxLength={120}
            returnKeyType="done"
          />
        </Card>

        <Card style={{ gap: space.md }}>
          <SectionTitle>3. Ciljana ocjena</SectionTitle>
          <GradePicker value={grade} onChange={setGrade} />
          <Text style={styles.help}>
            Ocjena određuje koliko detaljan će biti vodič. To je procjena na osnovu tvojih materijala – ne garancija ocjene.
          </Text>
        </Card>

        <Banner tone="info" title="Kako se obrađuju materijali">
          Datoteke se šalju na naš server i AI servis (Anthropic Claude) samo radi izrade vodiča. Server ih ne sprema na disk i briše ih čim vodič
          stigne na tvoj telefon. Više u „Privatnost“.
        </Banner>

        {formError && files.length > 0 ? <Text style={styles.help}>{formError}</Text> : null}
        <Button title="Napravi vodič" onPress={start} disabled={!!formError} accessibilityHint={formError ?? undefined} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  form: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl * 2 },
  help: { fontSize: font.small, color: colors.textMuted, lineHeight: 20 },
  pickRow: { flexDirection: 'row', gap: space.sm },
  pickBtn: { flex: 1 },
  emptyFiles: { fontSize: font.small, color: colors.textMuted, fontStyle: 'italic' },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingLeft: space.md,
    gap: space.sm,
  },
  fileRowError: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  fileName: { fontSize: font.body, color: colors.text, fontWeight: '600', paddingTop: space.sm },
  fileMeta: { fontSize: 13, color: colors.textMuted, paddingBottom: space.sm },
  removeBtn: { width: touch, height: touch, alignItems: 'center', justifyContent: 'center' },
  removeText: { fontSize: 18, color: colors.textMuted },
  errorText: { color: colors.danger, fontSize: font.small },
  input: {
    minHeight: touch,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    fontSize: font.body,
    color: colors.text,
  },
  progressScreen: { padding: space.xl, gap: space.lg, flexGrow: 1, justifyContent: 'center' },
  bigIcon: { fontSize: 56, textAlign: 'center' },
  progressTitle: { fontSize: font.title, fontWeight: '800', textAlign: 'center', color: colors.text },
  progressMsg: { fontSize: font.body, textAlign: 'center', color: colors.text },
  bannerText: { fontSize: font.small, color: colors.text, lineHeight: 20 },
});
