import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { BaseSummary } from '../src/domain/offlineAccess';
import type { PendingPatient } from '../src/domain/newPatient';
import {
  addPatient, discardPatient, endSession, localBases, localCopy, localForm, pendingPatients, refresh,
  SessionEnded, sendPending, signedInUser, signOut, type EntryForm, type Snapshot,
} from './src/data';
import { Bases } from './src/screens/Bases';
import { Login } from './src/screens/Login';
import { NewPatient } from './src/screens/NewPatient';
import { Patients } from './src/screens/Patients';
import { Pending, reason } from './src/screens/Pending';
import { PatientRecord } from './src/screens/PatientRecord';
import { Screen, styles } from './src/ui';

type Route =
  | { name: 'loading' }
  | { name: 'login' }
  | { name: 'bases' }
  | { name: 'new'; form: EntryForm; correcting?: PendingPatient }
  | { name: 'pending' }
  | { name: 'patients'; snapshot: Snapshot }
  | { name: 'record'; snapshot: Snapshot; patientId: string };

export default function App() {
  const [route, setRoute] = useState<Route>({ name: 'loading' });
  const [bases, setBases] = useState<BaseSummary[]>([]);
  const [pending, setPending] = useState<PendingPatient[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const syncing = useRef(false);
  const [refreshing, setRefreshing] = useState(false);

  const leave = useCallback(async (end: () => Promise<void>) => {
    await end();
    setBases([]);
    setPending([]);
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
        await leave(endSession);
        return;
      }
      // Sans reseau, le telephone garde ce qu'il a ; les copies expirent d'elles-memes.
      const offline = isAuthRetryableFetchError(error) || /network|fetch/i.test(String((error as Error)?.message));
      setNotice(offline ? 'Hors ligne' : 'Actualisation impossible');
      setBases(await localBases());
    } finally {
      setPending(await pendingPatients().catch(() => []));
      syncing.current = false;
      setRefreshing(false);
    }
  }, [leave]);

  const enter = useCallback(async () => {
    setBases(await localBases());
    setPending(await pendingPatients());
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
    const openBase = route.name === 'patients' || route.name === 'record' ? route.snapshot.base.id : null;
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

  const confirmLeaveForm = useCallback((correcting: boolean) => {
    Alert.alert('Abandonner la saisie ?', undefined, [
      { text: 'Continuer', style: 'cancel' },
      { text: 'Abandonner', style: 'destructive', onPress: () => setRoute(correcting ? { name: 'pending' } : { name: 'bases' }) },
    ]);
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (route.name === 'record') setRoute({ name: 'patients', snapshot: route.snapshot });
      else if (route.name === 'patients' || route.name === 'pending') setRoute({ name: 'bases' });
      else if (route.name === 'new') confirmLeaveForm(Boolean(route.correcting));
      else return false;
      return true;
    });
    return () => subscription.remove();
  }, [route, confirmLeaveForm]);

  async function open(base: BaseSummary) {
    const copy = await localCopy(base.id);
    if (copy) setRoute({ name: 'patients', snapshot: copy.snapshot });
    else Alert.alert('Copie absente', 'Connectez-vous à Internet puis actualisez.');
  }

  function confirmSignOut() {
    const lost = pending.length > 0 ? ` ${pending.length} saisie(s) non envoyée(s) seront perdues.` : '';
    Alert.alert('Quitter ?', `Les données gardées sur ce téléphone seront effacées.${lost}`, [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Quitter', style: 'destructive', onPress: () => void leave(signOut) },
    ]);
  }

  async function startPatient(baseId: string, correcting?: PendingPatient) {
    const form = await localForm(baseId);
    if (form) setRoute({ name: 'new', form, correcting });
    else Alert.alert('Formulaire absent', 'Connectez-vous à Internet puis actualisez.');
  }

  async function sendNow(operationId?: string) {
    await sendPending(operationId).catch(() => {});
    setPending(await pendingPatients());
  }

  function openPending(entry: PendingPatient) {
    Alert.alert(entry.payload.fullName ?? entry.payload.code, reason(entry) || undefined, [
      {
        text: 'Supprimer',
        style: 'destructive',
        onPress: () => Alert.alert('Supprimer cette saisie ?', undefined, [
          { text: 'Annuler', style: 'cancel' },
          {
            text: 'Supprimer',
            style: 'destructive',
            onPress: () => void discardPatient(entry.operationId).then(async () => setPending(await pendingPatients())),
          },
        ]),
      },
      { text: 'Corriger', onPress: () => void startPatient(entry.baseId, entry) },
      { text: 'Envoyer', onPress: () => void sendNow(entry.operationId) },
    ], { cancelable: true });
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {route.name === 'loading' && <Screen title="MedData"><ActivityIndicator style={styles.note} /></Screen>}
      {route.name === 'login' && <Login onSignedIn={() => void enter()} />}
      {route.name === 'bases' && (
        <Bases
          bases={bases} pending={pending.length} notice={notice} refreshing={refreshing}
          onRefresh={() => void sync()} onOpen={(base) => void open(base)} onSignOut={confirmSignOut}
          onAdd={(base) => void startPatient(base.id)} onPending={() => setRoute({ name: 'pending' })}
        />
      )}
      {route.name === 'pending' && (
        <Pending entries={pending} onBack={() => setRoute({ name: 'bases' })} onOpen={openPending} />
      )}
      {route.name === 'new' && (
        <NewPatient
          form={route.form}
          initial={route.correcting?.inputs ?? {}}
          onBack={() => confirmLeaveForm(Boolean(route.correcting))}
          onSave={async (payload, inputs) => {
            const result = await addPatient(route.form.baseId, payload, inputs, route.correcting?.operationId);
            setPending(await pendingPatients());
            setRoute({ name: 'bases' });
            Alert.alert(result.waiting ? 'Gardé, à envoyer' : 'Envoyé', result.code);
            if (!result.waiting) void sync();
          }}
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
