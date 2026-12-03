// Screen/Settings, with W3-11's excluded rows omitted.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import * as WebBrowser from 'expo-web-browser';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { getProfile } from '@/api/profile';
import type { DmPrivacy, Profile } from '@/api/types';
import { BottomSheet } from '@/components/bottom-sheet';
import { ButtonOutline } from '@/components/button-outline';
import { Chip } from '@/components/chip';
import { Icon, type IconName } from '@/components/icon';
import { InitialsAvatar } from '@/components/initials-avatar';
import { useAccountValues, type AccountValues } from '@/features/settings/use-account-values';
import { useBlockedPlayers } from '@/features/settings/use-blocked-players';
import { DM_PRIVACY_LABELS, useDmPrivacy } from '@/features/settings/use-dm-privacy';
import { signOut } from '@/lib/auth';
import { initials } from '@/lib/initials';
import { colors, radius, space, typography } from '@/theme';

const AVATAR_SIZE = 48;

// Screen-local artwork; no additions to the shared icon library.
const rowPaths: Record<string, string> = {
  'Username': 'M6 8h12M6 16h12M10 4L8 20M16 4l-2 16',
  'Sports & levels': 'm12 7 5 4-2 6H9l-2-6 5-4ZM12 3v4M3.5 9l3.5 2M6.5 19l2.5-2M17.5 19 15 17M20.5 9 17 11',
  'Blocked players': 'M6 6l12 12',
  'Who can message me': 'M4 5h16v11H9l-5 4V5Z',
  'Help & feedback': 'M9 9a3 3 0 0 1 6 0c0 2-3 2-3 5M12 17v.1',
  'Report a problem': 'M6 21V3h12l-2 4 2 4H6',
  'Terms & Privacy Policy': 'M6 3h8l4 4v14H6V3ZM14 3v5h4M9 12h6M9 16h6',
};

type Row = { label: string; value?: string; icon?: IconName };

const DM_CHOICES: DmPrivacy[] = ['friends', 'everyone'];

// Every value shows once it has loaded.
const sectionsWith = (blockedCount: string | undefined, dmPrivacy: string | undefined, account: AccountValues): { title: string; rows: Row[] }[] => [
  { title: 'Account', rows: [{ label: 'Username' }, { label: 'Sports & levels', value: account.sports }, { label: 'Home campus', value: account.campus, icon: 'pin' }] },
  { title: 'Preferences', rows: [{ label: 'Notifications', value: account.notifications, icon: 'bell' }] },
  { title: 'Privacy & Safety', rows: [{ label: 'Who can message me', value: dmPrivacy }, { label: 'Blocked players', value: blockedCount }] },
  { title: 'Support', rows: [{ label: 'Help & feedback' }, { label: 'Report a problem' }, { label: 'Terms & Privacy Policy' }] },
];

const rowActions: Record<string, () => void> = {
  'Username': () => router.push('/settings/username'),
  // The onboarding Sports and Campus screens, in edit mode (W8-38).
  'Sports & levels': () => router.push('/settings/sports'),
  'Home campus': () => router.push('/settings/campus'),
  // There's no in-app notification preferences screen yet, so this opens the phone's settings for PantherPlay.
  'Notifications': () => { void Linking.openSettings(); },
  'Blocked players': () => router.push('/settings/blocked'),
  'Terms & Privacy Policy': () => { void WebBrowser.openBrowserAsync('https://example.com'); },
};

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { players } = useBlockedPlayers();
  const dm = useDmPrivacy();
  const [profile, setProfile] = useState<Profile | null>(null);

  // The profile card's name and photo. Loads again each time Settings regains focus,
  // so a name saved in Edit profile shows up when you come back.
  useFocusEffect(
    useCallback(() => {
      let current = true;
      getProfile().then(
        (value) => { if (current) setProfile(value); },
        () => {}, // keep what we had; the card still opens Edit profile, which has its own Try again
      );
      return () => { current = false; };
    }, []),
  );
  const [dmSheetOpen, setDmSheetOpen] = useState(false);
  const account = useAccountValues();
  const sections = sectionsWith(players ? String(players.length) : undefined, dm.value ? DM_PRIVACY_LABELS[dm.value] : undefined, account);
  const actions: Record<string, () => void> = { ...rowActions, 'Who can message me': () => setDmSheetOpen(true) };
  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.content, { paddingTop: insets.top + space[16], paddingBottom: insets.bottom + space[20] }]}>
      <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}>
        <Icon name="chevronLeft" color={colors.icon.active} size={24} />
      </Pressable>
      <Text style={styles.title}>Settings</Text>
      <Pressable
        onPress={() => router.push('/settings/profile')}
        accessibilityRole="button"
        accessibilityLabel={profile ? `${profile.fullName}, Edit profile` : 'Edit profile'}
        style={styles.profile}>
        <InitialsAvatar initials={profile ? initials(profile.fullName) || '?' : ''} imageUrl={profile?.avatarUrl} size={AVATAR_SIZE} />
        <View style={styles.profileText}>
          <Text style={styles.name} numberOfLines={1}>{profile?.fullName ?? ' '}</Text>
          <Text style={styles.caption}>Edit profile</Text>
        </View>
        <Icon name="chevronRight" color={colors.icon.muted} />
      </Pressable>
      {sections.map((section) => (
        <View key={section.title} style={styles.section}>
          <Text style={styles.sectionTitle}>{section.title}</Text>
          <View style={styles.card}>
            {section.rows.map((row, index) => (
              <Pressable
                key={row.label}
                accessibilityRole="button"
                accessibilityLabel={row.value ? `${row.label}, ${row.value}` : row.label}
                onPress={actions[row.label]}
                style={styles.row}>
                <View style={styles.iconBox}>
                  {row.icon ? <Icon name={row.icon} color={colors.icon.active} size={18} /> : (
                    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden>
                      {['Sports & levels', 'Blocked players', 'Help & feedback'].includes(row.label) ? <Circle cx={12} cy={12} r={9} stroke={colors.icon.active} strokeWidth={2} /> : null}
                      <Path d={rowPaths[row.label]} stroke={colors.icon.active} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                    </Svg>
                  )}
                </View>
                <View style={[styles.rowContent, index > 0 && styles.divider]}>
                  <Text style={styles.rowLabel}>{row.label}</Text>
                  {row.value ? <Text style={styles.value}>{row.value}</Text> : null}
                  <Icon name="chevronRight" color={colors.icon.muted} />
                </View>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
      {dm.saveFailed ? <Text style={styles.error}>{"Couldn't save who can message you. Try again."}</Text> : null}
      <BottomSheet visible={dmSheetOpen} closeLabel="Close" onClose={() => setDmSheetOpen(false)}>
        <Text style={styles.sheetTitle}>Who can message me</Text>
        <Text style={styles.caption}>Who can start a new chat with you. Chats you already have stay open.</Text>
        <View style={styles.choices}>
          {DM_CHOICES.map((choice) => (
            <Chip
              key={choice}
              label={DM_PRIVACY_LABELS[choice]}
              selected={dm.value === choice}
              onPress={() => {
                setDmSheetOpen(false);
                void dm.choose(choice);
              }}
            />
          ))}
        </View>
      </BottomSheet>
      <View style={styles.actions}>
        <ButtonOutline label="Sign out" onPress={() => void signOut()} />
        <Pressable onPress={() => router.push('/settings/delete-account')} accessibilityRole="button" accessibilityLabel="Delete account" style={styles.link}>
          <Text style={styles.danger}>Delete account</Text>
        </Pressable>
        <Text style={styles.footer}>PantherPlay 1.0 · Made at FIU</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg.screen },
  content: { paddingHorizontal: space[20] },
  back: { minHeight: 44, width: 44, justifyContent: 'center' },
  title: { ...typography['Title/Game'], color: colors.text.primary, marginBottom: space[20] },
  profile: { flexDirection: 'row', alignItems: 'center', gap: space[12], padding: space[16], backgroundColor: colors.bg.surface, borderWidth: 1, borderColor: colors.border.default, borderRadius: radius.card },
  profileText: { flex: 1, gap: space[4] },
  name: { ...typography['Body/Strong'], color: colors.text.primary },
  caption: { ...typography.Caption, color: colors.text.muted, lineHeight: 16 },
  section: { marginTop: space[20], gap: space[8] },
  sectionTitle: { ...typography.Label, color: colors.text.muted, textTransform: 'uppercase', letterSpacing: 0.8 },
  card: { backgroundColor: colors.bg.surface, borderWidth: 1, borderColor: colors.border.default, borderRadius: radius.card, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: space[16], gap: space[12] },
  iconBox: { width: 30, height: 30, borderRadius: space[8], backgroundColor: colors.bg.neutral, alignItems: 'center', justifyContent: 'center' },
  rowContent: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space[12], paddingVertical: space[12], paddingRight: space[12] },
  divider: { borderTopWidth: 1, borderTopColor: colors.border.default },
  rowLabel: { ...typography['Body/Medium'], color: colors.text.primary, flex: 1 },
  value: { ...typography['Body/Regular'], color: colors.text.muted },
  actions: { marginTop: space[20] },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  danger: { ...typography['Body/Medium'], color: colors.text.error },
  error: { ...typography.Caption, color: colors.text.error, marginTop: space[8] },
  sheetTitle: { ...typography['Body/Strong'], color: colors.text.primary },
  choices: { flexDirection: 'row', gap: space[8] },
  footer: { ...typography.Caption, color: colors.text.muted, textAlign: 'center', marginTop: space[8] },
});
