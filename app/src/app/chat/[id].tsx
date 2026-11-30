import { Stack } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { colors, space, typography } from '@/theme';

export default function ChatPlaceholder() {
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: 'Chat' }} />
      <Text style={styles.message}>This chat is currently unavailable.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg.screen, padding: space[16] },
  message: { ...typography['Body/Regular'], color: colors.text.muted, textAlign: 'center' },
});
