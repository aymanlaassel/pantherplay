import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ButtonOutline } from '@/components/button-outline';
import { CampusToggle, type Campus } from '@/components/campus-toggle';
import { DateChips } from '@/features/home/date-chips';
import { FilterModal } from '@/features/home/filter-modal';
import { applyFilters, countActive, EMPTY_FILTERS } from '@/features/home/filters';
import { GameCard } from '@/features/home/game-card';
import { greetingName, HomeHeader } from '@/features/home/home-header';
import { applySearchAndDay, DAYS, dayStart } from '@/features/home/search-and-day';
import { useTabBarSpace } from '@/components/tab-bar';
import { SearchBar } from '@/features/home/search-bar';
import { useGames } from '@/features/home/use-games';
import { useHasUnread } from '@/features/home/use-has-unread';
import { useMyAvatar } from '@/features/home/use-my-avatar';
import { useToday } from '@/features/home/use-today';
import { colors, space, typography } from '@/theme';

export default function DiscoverScreen() {
  const insets = useSafeAreaInsets();
  const tabBarSpace = useTabBarSpace();
  const [campus, setCampus] = useState<Campus>('MMC');
  const { games: campusGames, status, retry } = useGames(campus);
  const hasUnread = useHasUnread();
  const me = useMyAvatar();
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [filtering, setFiltering] = useState(false);
  const [search, setSearch] = useState('');
  const today = useToday();
  // The picked date (its midnight), or null for Today. A date, not "3 days from now", so it stays the
  // same day when midnight passes. Once it's in the past, Today is picked again.
  const [pickedDate, setPickedDate] = useState<number | null>(null);
  const days = Array.from({ length: DAYS }, (_, offset) => dayStart(offset, today).getTime());
  const day = Math.max(0, pickedDate === null ? 0 : days.indexOf(pickedDate));  // days from today
  const active = countActive(filters);
  // The filter modal, then the day chip and the search text: all three combine (W8-41).
  const games = applySearchAndDay(applyFilters(campusGames, filters), search, day, today);
  const searching = search.trim() !== '';

  const top = (
    <View style={styles.top}>
      <HomeHeader
        name={greetingName(me)}
        hasUnread={hasUnread}
        onBellPress={() => router.push('/notifications')}
        me={me}
        onAvatarPress={() => router.navigate('/profile')}
      />
      <CampusToggle value={campus} onChange={setCampus} style={styles.campus} />
      <SearchBar activeFilters={active} onFilterPress={() => setFiltering(true)} value={search} onChangeText={setSearch} />
      <DateChips today={today} selected={day} onSelect={(offset) => setPickedDate(offset === 0 ? null : days[offset])} />
    </View>
  );

  return (
    <>
      <FlatList
        style={styles.screen}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.list, { paddingTop: insets.top + space[16], paddingBottom: tabBarSpace }]}
        data={games}
        keyExtractor={(game) => game.id}
        ListHeaderComponent={top}
        ListEmptyComponent={
          status === 'loading' ? (
            <ActivityIndicator accessibilityLabel="Loading games" color={colors.icon.active} />
          ) : status === 'error' ? (
            <View style={styles.error}>
              <Text style={styles.empty}>{"Couldn't load games."}</Text>
              <ButtonOutline label="Try again" onPress={retry} />
            </View>
          ) : (
            <Text style={styles.empty}>
              {searching
                ? 'No games match your search on this day.'
                : active
                  ? 'No games match your filters.'
                  : day === 0
                    ? 'No games today. Be the first to post one.'
                    : 'No games on this day. Be the first to post one.'}
            </Text>
          )
        }
        renderItem={({ item }) => <GameCard game={item} onPress={() => router.push(`/game/${item.id}`)} />}
      />
      <FilterModal
        visible={filtering}
        filters={filters}
        // Its "Show N games" counts what the list will show, so the search and day apply here too.
        games={applySearchAndDay(campusGames, search, day, today)}
        onApply={(next) => {
          setFilters(next);
          setFiltering(false);
        }}
        onClose={() => setFiltering(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg.screen },
  list: { paddingHorizontal: space[16], gap: space[16] },
  top: { gap: space[16] },
  campus: { alignSelf: 'flex-start' },
  error: { gap: space[12] },
  empty: { ...typography['Body/Regular'], color: colors.text.muted, textAlign: 'center' },
});
