import { FlatList, Text } from 'react-native';
import type { Snapshot } from '../data';
import { Row, Screen, styles } from '../ui';

export function Patients({ snapshot, onBack, onOpen }: {
  snapshot: Snapshot;
  onBack: () => void;
  onOpen: (patientId: string) => void;
}) {
  return (
    <Screen title={snapshot.base.name} onBack={onBack}>
      <FlatList
        data={snapshot.patients}
        keyExtractor={(patient) => patient.id}
        ListEmptyComponent={<Text style={styles.note}>Aucun patient</Text>}
        renderItem={({ item }) => <Row title={item.code} onPress={() => onOpen(item.id)} />}
      />
    </Screen>
  );
}
