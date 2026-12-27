import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { signIn } from '../data';
import { colors, Screen, styles as ui } from '../ui';

export function Login({ onSignedIn }: { onSignedIn: () => void }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await signIn(identifier, password);
      onSignedIn();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '';
      if (message === 'CHIFFREMENT_INDISPONIBLE') setError('Chiffrement indisponible');
      else if (message === 'NON_CONFIGUREE') setError('Application non configurée');
      else if (isAuthRetryableFetchError(cause)) setError('Pas de connexion');
      else setError('Connexion refusée');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen title="MedData">
      <View style={local.form}>
        <TextInput
          style={local.input} value={identifier} onChangeText={setIdentifier} placeholder="E-mail ou identifiant"
          placeholderTextColor={colors.muted} autoCapitalize="none" autoCorrect={false} keyboardType="email-address"
        />
        <TextInput
          style={local.input} value={password} onChangeText={setPassword} placeholder="Mot de passe"
          placeholderTextColor={colors.muted} secureTextEntry onSubmitEditing={() => void submit()}
        />
        {error && <Text style={local.error}>{error}</Text>}
        <Pressable
          style={[local.button, (busy || !identifier || !password) && local.disabled]}
          disabled={busy || !identifier || !password}
          onPress={() => void submit()}
          accessibilityRole="button"
        >
          {busy ? <ActivityIndicator color="#ffffff" /> : <Text style={local.buttonText}>Se connecter</Text>}
        </Pressable>
        <Text style={ui.muted}>Données fictives uniquement</Text>
      </View>
    </Screen>
  );
}

const local = StyleSheet.create({
  form: { padding: 16, gap: 12 },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 14, fontSize: 16, color: colors.text },
  button: { backgroundColor: colors.brand, borderRadius: 10, padding: 14, alignItems: 'center' },
  disabled: { opacity: 0.5 },
  buttonText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
  error: { color: colors.danger, fontSize: 14 },
});
