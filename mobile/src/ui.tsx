// Briques communes. Regle du produit : des ecrans peu charges, le moins de mots possible.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export const colors = { brand: '#0f766e', text: '#0f172a', muted: '#64748b', line: '#e2e8f0', page: '#ffffff', danger: '#b91c1c' };

export function Screen({ title, onBack, action, children }: {
  title: string;
  onBack?: () => void;
  action?: { label: string; onPress: () => void };
  children: ReactNode;
}) {
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        {onBack && (
          <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Retour" hitSlop={12}>
            <Text style={styles.back}>‹</Text>
          </Pressable>
        )}
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        {action && (
          <Pressable onPress={action.onPress} accessibilityRole="button" hitSlop={12}>
            <Text style={styles.action}>{action.label}</Text>
          </Pressable>
        )}
      </View>
      {children}
    </SafeAreaView>
  );
}

export function Row({ title, detail, onPress, onAdd }: {
  title: string;
  detail?: string;
  onPress?: () => void;
  onAdd?: () => void;
}) {
  return (
    <View style={styles.row}>
      <Pressable style={styles.rowMain} onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : 'text'}>
        <Text style={styles.rowTitle}>{title}</Text>
        {detail ? <Text style={styles.muted}>{detail}</Text> : null}
        {onPress ? <Text style={styles.chevron}>›</Text> : null}
      </Pressable>
      {onAdd && (
        <Pressable style={styles.add} onPress={onAdd} accessibilityRole="button" accessibilityLabel={`Nouveau patient, ${title}`}>
          <Text style={styles.addText}>+</Text>
        </Pressable>
      )}
    </View>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  back: { fontSize: 32, lineHeight: 32, color: colors.brand },
  title: { flex: 1, fontSize: 22, fontWeight: '700', color: colors.text },
  action: { fontSize: 15, color: colors.brand },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line,
  },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16 },
  add: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
  addText: { color: '#ffffff', fontSize: 24, lineHeight: 28 },
  rowTitle: { flex: 1, fontSize: 17, color: colors.text },
  muted: { fontSize: 14, color: colors.muted },
  chevron: { fontSize: 22, color: colors.muted },
  note: { paddingHorizontal: 16, paddingVertical: 8, fontSize: 14, color: colors.muted },
});
