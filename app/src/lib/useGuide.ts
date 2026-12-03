import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { useFocusEffect } from 'expo-router';
import type { SavedGuide } from './guideModel';
import { loadGuide, saveGuide } from './storage';

/** Loads a guide whenever the screen gains focus and persists every change. */
export function useGuide(id: string | undefined) {
  const [guide, setGuide] = useState<SavedGuide | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading');
  const latest = useRef<SavedGuide | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!id) {
        setState('missing');
        return;
      }
      loadGuide(id)
        .then((g) => {
          if (!active) return;
          latest.current = g;
          setGuide(g);
          setState(g ? 'ready' : 'missing');
        })
        .catch(() => active && setState('missing'));
      return () => {
        active = false;
      };
    }, [id]),
  );

  const update = useCallback(async (fn: (g: SavedGuide) => SavedGuide): Promise<boolean> => {
    const current = latest.current;
    if (!current) return false;
    let next: SavedGuide;
    try {
      next = fn(current);
    } catch (e) {
      Alert.alert('Nije moguće sačuvati', (e as Error).message);
      return false;
    }
    latest.current = next;
    setGuide(next);
    try {
      await saveGuide(next);
      return true;
    } catch (e) {
      Alert.alert('Greška pri spremanju', `Promjena nije sačuvana na uređaju. ${(e as Error).message}`);
      return false;
    }
  }, []);

  return { guide, state, update };
}
