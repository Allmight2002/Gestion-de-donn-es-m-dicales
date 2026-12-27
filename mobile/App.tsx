import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { BaseSummary } from '../src/domain/offlineAccess';
import { localBases, localCopy, refresh, SessionEnded, signedInUser, signOut, type Snapshot } from './src/data';
import { Bases } from './src/screens/Bases';
import { Login } from './src/screens/Login';
import { Patients } from './src/screens/Patients';
import { PatientRecord } from './src/screens/PatientRecord';
import { Screen, styles } from './src/ui';

type Route =
  | { name: 'loading' }
  | { name: 'login' }
  | { name: 'bases' }
  | { name: 'patients'; snapshot: Snapshot }
  | { name: 'record'; snapshot: Snapshot; patientId: string };

export default function App() {
  const [route, setRoute] = useState<Route>({ name: 'loading' });
  const [bases, setBases] = useState<BaseSummary[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const syncing = useRef(false);
  const [refreshing, setRefreshing] = useState(false);

  const leave = useCallback(async () => {
    await signOut();
    setBases([]);
    setNotice(null);
    setRoute({ name: 'login' });
  }, []);

  const sync = useCallback(async () => {
    if (syncing.current) return;
    syncing.current = true;
    setRefreshing(true);
    try {
      setBases(await refresh());
      setNotice(null);
    } catch (error) {
      if (error instanceof SessionEnded) {
        await leave();
        return;
      }
      // Sans reseau, le telephone garde ce qu'il a ; les copies expirent d'elles-memes.
      const offline = isAuthRetryableFetchError(error) || /network|fetch/i.test(String((error as Error)?.message));
      setNotice(offline ? 'Hors ligne' : 'Actualisation impossible');
      setBases(await localBases());
    } finally {
      syncing.current = false;
      setRefreshing(false);
    }
  }, [leave]);

  const enter = useCallback(async () => {
    setBases(await localBases());
    setRoute({ name: 'bases' });
    await sync();
  }, [sync]);

  useEffect(() => {
    signedInUser()
      .then((user) => (user ? enter() : setRoute({ name: 'login' })))
      .catch(() => setRoute({ name: 'login' }));
  }, [enter]);

  // Au retour dans l'application : droits relus si le reseau est la, et une copie retiree ou
  // expiree disparait de l'ecran comme du telephone.
  useEffect(() => {
    if (route.name === 'loading' || route.name === 'login') return undefined;
    const openBase = route.name === 'bases' ? null : route.snapshot.base.id;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void (async () => {
        if (openBase && !(await localCopy(openBase))) setRoute({ name: 'bases' });
        await sync();
        if (openBase && !(await localCopy(openBase))) setRoute({ name: 'bases' });
      })();
    });
    return () => subscription.remove();
  }, [route, sync]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (route.name === 'record') setRoute({ name: 'patients', snapshot: route.snapshot });
      else if (route.name === 'patients') setRoute({ name: 'bases' });
      else return false;
      return true;
    });
    return () => subscription.remove();
  }, [route]);

  async function open(base: BaseSummary) {
    const copy = await localCopy(base.id);
    if (copy) setRoute({ name: 'patients', snapshot: copy.snapshot });
    else Alert.alert('Copie absente', 'Connectez-vous à Internet puis actualisez.');
  }

  function confirmSignOut() {
    Alert.alert('Quitter ?', 'Les données gardées sur ce téléphone seront effacées.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Quitter', style: 'destructive', onPress: () => void leave() },
    ]);
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {route.name === 'loading' && <Screen title="MedData"><ActivityIndicator style={styles.note} /></Screen>}
      {route.name === 'login' && <Login onSignedIn={() => void enter()} />}
      {route.name === 'bases' && (
        <Bases
          bases={bases} notice={notice} refreshing={refreshing}
          onRefresh={() => void sync()} onOpen={(base) => void open(base)} onSignOut={confirmSignOut}
        />
      )}
      {route.name === 'patients' && (
        <Patients
          snapshot={route.snapshot}
          onBack={() => setRoute({ name: 'bases' })}
          onOpen={(patientId) => setRoute({ name: 'record', snapshot: route.snapshot, patientId })}
        />
      )}
      {route.name === 'record' && (
        <PatientRecord
          snapshot={route.snapshot} patientId={route.patientId}
          onBack={() => setRoute({ name: 'patients', snapshot: route.snapshot })}
        />
      )}
    </SafeAreaProvider>
  );
}
