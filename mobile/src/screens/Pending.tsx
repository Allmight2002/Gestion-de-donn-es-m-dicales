import { FlatList, Text } from 'react-native';
import { isPendingExpired, type PendingPatient } from '../../../src/domain/newPatient';
import { messages, type MessageKey } from '../../../src/i18n/messages.fr';
import { Row, Screen, styles } from '../ui';

function status(entry: PendingPatient): string {
  if (entry.rejected) return 'Refusé';
  if (isPendingExpired(entry, Date.now())) return 'Plus de 24 h';
  return 'En attente';
}

/** Pourquoi la saisie n'est pas partie, dans les mots du site. */
export const reason = (entry: PendingPatient): string =>
  (entry.error ? messages[`intake.error.${entry.error}` as MessageKey] ?? '' : '');

export function Pending({ entries, onBack, onOpen }: {
  entries: PendingPatient[];
  onBack: () => void;
  onOpen: (entry: PendingPatient) => void;
}) {
  return (
    <Screen title="À envoyer" onBack={onBack}>
      <FlatList
        data={entries}
        keyExtractor={(entry) => entry.operationId}
        ListEmptyComponent={<Text style={styles.note}>Tout est envoyé</Text>}
        renderItem={({ item }) => (
          <Row title={item.payload.fullName ?? item.payload.code} detail={status(item)} onPress={() => onOpen(item)} />
        )}
      />
    </Screen>
  );
}
