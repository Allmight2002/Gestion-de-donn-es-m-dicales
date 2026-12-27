import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { recordRows, type RecordRow } from '../../../src/domain/offlineRecord';
import { messages, type MessageKey } from '../../../src/i18n/messages.fr';
import { formatStoredDate } from '../../../src/lib/formatValue';
import { fieldsFor, type Snapshot } from '../data';
import { colors, Screen } from '../ui';

const t = (key: MessageKey) => messages[key] ?? key;

function Rows({ rows }: { rows: RecordRow[] }) {
  return rows.map((row) => (
    <View key={row.key} style={local.field}>
      <Text style={local.label}>{row.label}</Text>
      <Text style={local.value}>{row.value}</Text>
    </View>
  ));
}

export function PatientRecord({ snapshot, patientId, onBack }: { snapshot: Snapshot; patientId: string; onBack: () => void }) {
  const patient = snapshot.patients.find((item) => item.id === patientId);
  if (!patient) return <Screen title="" onBack={onBack}>{null}</Screen>;
  return (
    <Screen title={patient.code} onBack={onBack}>
      <ScrollView contentContainerStyle={local.content}>
        <Rows rows={recordRows(fieldsFor(snapshot, patient.templateVersionId), patient.data, 'patient', 'fr', t)} />
        {patient.encounters.map((encounter) => {
          const type = messages[`encountertype.${encounter.encounterType}` as MessageKey] ?? encounter.encounterType;
          const date = encounter.encounterDate ? ` · ${formatStoredDate(encounter.encounterDate, 'fr')}` : '';
          const fields = fieldsFor(snapshot, encounter.templateVersionId ?? patient.templateVersionId);
          return (
            <View key={encounter.id} style={local.visit}>
              <Text style={local.visitTitle}>{type}{date}</Text>
              <Rows rows={recordRows(fields, encounter.data, 'encounter', 'fr', t)} />
            </View>
          );
        })}
      </ScrollView>
    </Screen>
  );
}

const local = StyleSheet.create({
  content: { padding: 16, gap: 12 },
  field: { gap: 2 },
  label: { fontSize: 13, color: colors.muted },
  value: { fontSize: 16, color: colors.text },
  visit: { gap: 12, paddingTop: 16, borderTopWidth: 1, borderTopColor: colors.line },
  visitTitle: { fontSize: 17, fontWeight: '700', color: colors.text },
});
