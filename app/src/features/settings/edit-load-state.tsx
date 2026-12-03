// What Settings' edit screens show until the saved answer has loaded. Showing an empty form instead
// would let a save replace answers the player never saw.
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { ButtonOutline } from '@/components/button-outline';
import { colors, space, typography } from '@/theme';

type EditLoadStateProps = {
  what: string;  // "sports" or "campus"
  failed: boolean;
  onRetry: () => void;
};

export function EditLoadState({ what, failed, onRetry }: EditLoadStateProps) {
  return (
    <View style={styles.screen}>
      {failed ? (
        <>
          <Text role="alert" style={styles.message}>{`Couldn't load your ${what}.`}</Text>
          <ButtonOutline label="Try again" onPress={onRetry} />
        </>
      ) : (
        <ActivityIndicator accessibilityLabel={`Loading ${what}`} color={colors.icon.active} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg.screen, padding: space[20], gap: space[16] },
  message: { ...typography['Body/Regular'], color: colors.text.muted },
});
