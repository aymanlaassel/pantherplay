import { StyleSheet, Text, View } from 'react-native';

import { SPORTS } from '@/api/sports';
import type { SportCode } from '@/api/types';
import { Chip } from '@/components/chip';
import { colors, space, typography } from '@/theme';

type SportPickerProps = {
  sport: SportCode | null;
  // Left out when editing: a game keeps its sport, since players joined for it (W8-35).
  onSport?: (sport: SportCode) => void;
  error?: string;
};

// No "Other" chip until the team decides on custom sports: the database only takes these codes.
export function SportPicker({ sport, onSport, error }: SportPickerProps) {
  if (!onSport) {
    return (
      <View style={styles.group}>
        <Text style={styles.label}>Sport</Text>
        <Text style={styles.value}>{SPORTS.find((s) => s.code === sport)?.name}</Text>
        <Text style={styles.hint}>{"The sport can't be changed."}</Text>
      </View>
    );
  }
  return (
    <View style={styles.group}>
      <Text style={styles.label}>Sport *</Text>
      <View style={styles.chips}>
        {SPORTS.map(({ code, name }) => (
          <Chip key={code} label={name} selected={sport === code} onPress={() => onSport(code)} />
        ))}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[8] },
  label: { ...typography.Label, color: colors.text.primary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  value: { ...typography['Body/Strong'], color: colors.text.primary },
  hint: { ...typography.Caption, color: colors.text.muted },
  error: { ...typography.Caption, color: colors.text.error },
});
