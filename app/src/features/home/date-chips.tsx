// Figma: Screen/Home day filter. A row of days; the selected one gets the split border.
// Discover keeps which day is picked and filters the games by it (W8-41).
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { Chip } from '@/components/chip';
import { SplitBorder } from '@/components/split-border';
import { colors, space, typography } from '@/theme';

import { DAYS, dayStart } from './search-and-day';

function dayLabel(offset: number, today: Date): string {
  if (offset === 0) return 'Today';
  const date = dayStart(offset, today);
  return `${date.toLocaleDateString(undefined, { weekday: 'short' })} ${date.getDate()}`;
}

type DateChipsProps = {
  today: Date;  // from useToday, the same one the filter uses
  selected: number;  // days from today: 0 is Today
  onSelect: (offset: number) => void;
};

export function DateChips({ today, selected, onSelect }: DateChipsProps) {
  return (
    <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {Array.from({ length: DAYS }, (_, offset) =>
        offset === selected ? (
          <Pressable key={offset} accessibilityRole="button" accessibilityState={{ selected: true }}>
            <SplitBorder backgroundColor={colors.bg.surface} style={styles.selected}>
              <Text style={styles.label}>{dayLabel(offset, today)}</Text>
            </SplitBorder>
          </Pressable>
        ) : (
          <Chip key={offset} label={dayLabel(offset, today)} selected={false} onPress={() => onSelect(offset)} />
        ),
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: space[8] },
  selected: { minHeight: 44, paddingHorizontal: space[16], alignItems: 'center', justifyContent: 'center' },
  label: { ...typography['Body/Strong'], color: colors.text.primary },
});
