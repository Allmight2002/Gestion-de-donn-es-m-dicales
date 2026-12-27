import { FlatList, RefreshControl, Text } from 'react-native';
import type { BaseSummary } from '../../../src/domain/offlineAccess';
import { Row, Screen, styles } from '../ui';

const patients = (count: number) => `${count} patient${count > 1 ? 's' : ''}`;

export function Bases({ bases, pending, notice, refreshing, onRefresh, onOpen, onAdd, onPending, onSignOut }: {
  bases: BaseSummary[];
  /** Saisies pas encore envoyees. */
  pending: number;
  notice: string | null;
  refreshing: boolean;
  onRefresh: () => void;
  onOpen: (base: BaseSummary) => void;
  onAdd: (base: BaseSummary) => void;
  onPending: () => void;
  onSignOut: () => void;
}) {
  return (
    <Screen title="Bases" action={{ label: 'Quitter', onPress: onSignOut }}>
      {notice && <Text style={styles.note}>{notice}</Text>}
      {pending > 0 && <Row title="À envoyer" detail={String(pending)} onPress={onPending} />}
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
            onAdd={item.canEnter ? () => onAdd(item) : undefined}
          />
        )}
      />
    </Screen>
  );
}
