import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { TemplateField } from '../../../src/data/types';
import { selectableOptions } from '../../../src/domain/fieldOptions';
import {
  isoDate, patientData, patientEntryFields, type EntryInput, type NewPatientPayload,
} from '../../../src/domain/newPatient';
import type { EntryForm } from '../data';
import { colors, Screen, styles as ui } from '../ui';

// Cles reservees : une variable de formulaire ne peut pas commencer par « $ ».
const IDENTITY = [
  ['$fullName', 'Nom complet', undefined],
  ['$dob', 'Date de naissance', 'JJ/MM/AAAA'],
  ['$phone', 'Téléphone', undefined],
  ['$address', 'Adresse', undefined],
  ['$externalId', 'Identifiant externe', undefined],
] as const;

const PLACEHOLDERS: Record<string, string> = { date: 'JJ/MM/AAAA', time: 'HH:MM', datetime: 'AAAA-MM-JJTHH:MM' };

function Chips({ options, selected, onPress }: {
  options: { key: string; label: string }[];
  selected: string[];
  onPress: (key: string) => void;
}) {
  return (
    <View style={local.chips}>
      {options.map((option) => {
        const on = selected.includes(option.key);
        return (
          <Pressable
            key={option.key} onPress={() => onPress(option.key)} style={[local.chip, on && local.chipOn]}
            accessibilityRole="button" accessibilityState={{ selected: on }}
          >
            <Text style={on ? local.chipTextOn : local.chipText}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Widget({ field, value, onChange }: {
  field: TemplateField;
  value: EntryInput | undefined;
  onChange: (value: EntryInput | undefined) => void;
}) {
  if (field.type === 'boolean') {
    return (
      <Chips
        options={[{ key: 'yes', label: 'Oui' }, { key: 'no', label: 'Non' }]}
        selected={value === true ? ['yes'] : value === false ? ['no'] : []}
        onPress={(key) => onChange(value === (key === 'yes') ? undefined : key === 'yes')}
      />
    );
  }
  if (field.type === 'select' || field.type === 'multiselect') {
    const selected = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
    return (
      <Chips
        options={selectableOptions(field, value).map((option) => ({ key: option.valueKey, label: option.label }))}
        selected={selected}
        onPress={(key) => {
          if (field.type === 'select') onChange(value === key ? undefined : key);
          else onChange(selected.includes(key) ? selected.filter((item) => item !== key) : [...selected, key]);
        }}
      />
    );
  }
  return (
    <TextInput
      style={local.input} value={typeof value === 'string' ? value : ''} onChangeText={onChange}
      placeholder={PLACEHOLDERS[field.type]} placeholderTextColor={colors.muted}
      keyboardType={field.type === 'number' || field.type === 'integer' ? 'numbers-and-punctuation' : 'default'}
    />
  );
}

export function NewPatient({ form, initial, onBack, onSave }: {
  form: EntryForm;
  initial: Record<string, EntryInput>;
  onBack: () => void;
  onSave: (payload: NewPatientPayload, inputs: Record<string, EntryInput>) => Promise<void>;
}) {
  const [inputs, setInputs] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const { editable, onSite } = patientEntryFields(form.fields, form.sections);
  const { data, hidden, errors: found } = patientData(form.fields, form.sections, form.rules, inputs);

  const set = (key: string) => (value: EntryInput | undefined) => setInputs((current) => {
    const next = { ...current };
    if (value === undefined) delete next[key];
    else next[key] = value;
    return next;
  });
  const text = (key: string) => (typeof inputs[key] === 'string' ? (inputs[key] as string).trim() : '');

  async function persist() {
    setBusy(true);
    try {
      const identity = (key: string) => (form.identity && text(key)) || null;
      const dob = identity('$dob');
      await onSave({
        code: text('$code'),
        fullName: identity('$fullName'),
        dateOfBirth: dob ? isoDate(dob) : null,
        phone: identity('$phone'),
        address: identity('$address'),
        externalIdentifier: identity('$externalId'),
        permanentData: data,
      }, inputs);
    } catch {
      Alert.alert('Enregistrement impossible');
      setBusy(false);
    }
  }

  function submit() {
    const next: Record<string, string> = Object.fromEntries(found.map((error) => [error.fieldKey, error.message]));
    if (form.identity && text('$dob') && !isoDate(text('$dob'))) next.$dob = 'Date invalide';
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    // Une reponse masquee par une autre n'est jamais effacee en silence.
    const dropped = [...hidden].filter((key) => inputs[key] !== undefined && inputs[key] !== '').length;
    if (dropped === 0) {
      void persist();
      return;
    }
    Alert.alert('Réponses masquées', `${dropped} ne sera(ont) pas enregistrée(s).`, [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Enregistrer', onPress: () => void persist() },
    ]);
  }

  const label = (field: TemplateField) => (field.unit ? `${field.label} (${field.unit})` : field.label);

  return (
    <Screen title="Nouveau patient" onBack={onBack}>
      <KeyboardAvoidingView style={local.flex} behavior="padding">
        <ScrollView contentContainerStyle={local.content} keyboardShouldPersistTaps="handled">
          <TextInput
            style={local.input} value={typeof inputs.$code === 'string' ? inputs.$code : ''} onChangeText={set('$code')}
            placeholder="Code (automatique)" placeholderTextColor={colors.muted} autoCapitalize="characters"
          />
          {form.identity && IDENTITY.map(([key, title, placeholder]) => (
            <View key={key} style={local.field}>
              <Text style={local.label}>{title}</Text>
              <TextInput
                style={local.input} value={typeof inputs[key] === 'string' ? inputs[key] : ''} onChangeText={set(key)}
                placeholder={placeholder} placeholderTextColor={colors.muted}
              />
              {errors[key] && <Text style={local.error}>{errors[key]}</Text>}
            </View>
          ))}
          {editable.filter((field) => !hidden.has(field.fieldKey)).map((field) => (
            <View key={field.fieldKey} style={local.field}>
              <Text style={local.label}>{label(field)}</Text>
              <Widget field={field} value={inputs[field.fieldKey]} onChange={set(field.fieldKey)} />
              {errors[field.fieldKey] && <Text style={local.error}>{errors[field.fieldKey]}</Text>}
            </View>
          ))}
          {onSite.length > 0 && (
            <Text style={ui.muted}>À compléter sur le site : {onSite.map((field) => field.label).join(', ')}</Text>
          )}
          <Pressable style={[local.button, busy && local.disabled]} disabled={busy} onPress={submit} accessibilityRole="button">
            <Text style={local.buttonText}>Enregistrer</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const local = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, gap: 16 },
  field: { gap: 6 },
  label: { fontSize: 14, color: colors.muted },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 12, fontSize: 16, color: colors.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: colors.line, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 },
  chipOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  chipText: { fontSize: 15, color: colors.text },
  chipTextOn: { fontSize: 15, color: '#ffffff' },
  error: { fontSize: 13, color: colors.danger },
  button: { backgroundColor: colors.brand, borderRadius: 10, padding: 14, alignItems: 'center' },
  disabled: { opacity: 0.5 },
  buttonText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
});
