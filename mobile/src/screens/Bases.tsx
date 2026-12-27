import { FlatList, RefreshControl, Text } from 'react-native';
import type { BaseSummary } from '../../../src/domain/offlineAccess';
import { Row, Screen, styles } from '../ui';

const patients = (count: number) => `${count} patient${count > 1 ? 's' : ''}`;

export function Bases({ bases, notice, refreshing, onRefresh, onOpen, onSignOut }: {
  bases: BaseSummary[];
  notice: string | null;
  refreshing: boolean;
  onRefresh: () => void;
  onOpen: (base: BaseSummary) => void;
  onSignOut: () => void;
}) {
  return (
    <Screen title="Bases" action={{ label: 'Quitter', onPress: onSignOut }}>
      {notice && <Text style={styles.note}>{notice}</Text>}
      <FlatList
        data={bases}
        keyExtractor={(base) => base.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListEmptyComponent={refreshing ? undefined : <Text style={styles.note}>Aucune base</Text>}
        renderItem={({ item }) => (
          <Row
            title={item.name}
            detail={patients(item.patientCount)}
            onPress={item.keepsCopy ? () => onOpen(item) : undefined}
          />
        )}
      />
    </Screen>
  );
}
