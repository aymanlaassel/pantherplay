# 0011: Floating glass tab bar: native tabs or our own?

**Date:** 2026-12-04
**Status:** Proposed
**Decided by:** Felipe (waiting for his answer)

## Context
W8-55 (#180) made the tab bar a Liquid Glass pill on iOS 26: our own component, `app/src/components/tab-bar.tsx`, drawn with `expo-glass-effect`'s `GlassView`, with the raised navy [+] inside the pill. Liquid Glass is Apple's see-through, light-bending material in iOS 26.

Felipe wants the newer iOS 26 floating style, like the Handshake app:
- a glass pill floating about 16 pt in from the screen edges, above the home indicator
- the selected tab inside its own glass "lens", which slides and morphs to the next tab when you tap or drag
- an icon over a label on each tab, with red count badges
- Create (+) out of the bar, as a separate round glass button to its right, like the detached search button in iOS 26 apps

There are two ways to build it, and W8-65 (#198) builds whichever this ADR picks:

- **(a) Expo Router native tabs** (`NativeTabs`): the real iOS tab bar (`UITabBarController`), drawn by the system.
- **(b) Our own tab bar**, as today, with `GlassView` (and `GlassContainer`, which lets glass shapes that are close together melt into one).

### What we checked
Our versions: Expo SDK 58, `expo-router` 58.0.25, `expo-glass-effect` 58.0.4, `react-native-screens` 4.30.0, `react-native-reanimated` 4.7.1, `react-native-gesture-handler` 3.3.0.

Expo docs, read on 2026-12-04:
- Native tabs guide: https://docs.expo.dev/router/advanced/native-tabs/ (updated November 10, 2026)
- Native tabs API reference for SDK 58: https://docs.expo.dev/versions/v58.0.0/sdk/router/native-tabs/
- Glass effect for SDK 58: https://docs.expo.dev/versions/v58.0.0/sdk/glass-effect/

We also read the installed source (`node_modules/expo-router/build/native-tabs/`, `react-native-screens/ios/tabs/`), and rendered `NativeTabs` in a throwaway Jest test, to answer what the docs don't say.

**Native tabs are no longer "unstable" in SDK 58.** They're imported from `expo-router/native-tabs` (SDK 54–57 used `expo-router/unstable-native-tabs`). Only the `unstable_*` props are still marked unstable.

### The comparison

| Question | (a) Native tabs | (b) Our own bar |
|---|---|---|
| **Create as a detached round button that opens the Create game modal, never selected** | **Possible, with a workaround.** Only the iOS 26 *search* tab (`role="search"`) is drawn detached, and only on **iOS 26.1+**. It's a system "Search" tab, so its title can't be changed (we'd set `accessibilityLabel="Create game"` and our own icon). Native tabs can't cancel a tab press (`canPreventDefault: false`). Instead, mark the tab `disabled`: a tap then sends a `tabPress` event without switching tabs, and our listener opens `/game/create`. This uses the search slot for something that isn't search: it works in today's code, but the docs only describe it for search, and they already note that a search option changes the separate placement on iOS 27. On iOS 26.0, older iOS and Android it would be an ordinary fifth tab. | **Yes.** It's just a `Pressable` next to the pill, as the [+] is today. It never becomes a tab. |
| **Badges with a count** | **Yes, built in:** `<NativeTabs.Trigger.Badge>3</NativeTabs.Trigger.Badge>`; hidden when empty. The background color can be set; on iOS the text color can't. | **Yes, we draw it:** a small red circle with the count, using theme colors. A few lines. |
| **Our own icons** (`app/src/components/icon.tsx`, SVG) | **No.** The tab bar takes SF Symbols (iOS), Material icons or drawables (Android), image files, or `@expo/vector-icons`. Our SVG icons would have to become SF Symbols (`magnifyingglass`, `mappin`, `person.2`, `person.crop.circle`, `plus`) or exported PNGs. | **Yes**, the same `Icon` component as everywhere else. |
| **The sliding, morphing lens** | **Free** on iOS 26: the system draws it, including dragging between tabs. | **We write it:** a glass lens that slides under the tabs with Reanimated (installed), and melts into the bar with `GlassContainer`. Dragging needs a pan gesture (`react-native-gesture-handler`, installed). Roughly 150–250 lines plus tests. It will look close to Apple's, but not identical: Apple's lens also magnifies what's under it while you drag. |
| **Android** | Android's own Material bottom bar: full width, not floating, no glass, Create as a normal fifth tab. Android allows at most 5 tabs (we'd have exactly 5). | **Our fallback, in the same layout:** a solid white pill and a separate round Create button. `GlassView` already turns into a plain `View` off iOS 26. |
| **iPhones before iOS 26** | The classic full-width iOS tab bar, not floating, and Create as a normal tab labeled "Search". | Same layout as Android: the solid pill. |
| **Reduce Transparency on** | iOS handles it by itself. | We handle it, as today: `tab-bar.tsx` already listens to `AccessibilityInfo.isReduceTransparencyEnabled()` and switches to the solid pill. The docs warn that `isLiquidGlassAvailable()` can still be `true` with that setting on, so this check stays. |
| **Navy/gold split ring on Create** (`SplitBorder`) | **No.** The system draws the round button; we only choose its icon. | **Yes**, the same `SplitBorder` the app uses elsewhere. |
| **Jest tests** | **Partly.** `NativeTabs` renders in Jest as native placeholders, so a test can check each tab's title, badge, `role` and `disabled`. It can't tap the real bar or see the lens; that needs a device. | **Yes**, like today's `__tests__/tab-bar.test.tsx`: press tabs and Create, check the badge, and mock glass and Reduce Transparency. |
| **Screens' bottom padding** (`useTabBarSpace()`) | **Changes the screens.** iOS pads the first scroll view by itself, and the docs say the bar's height can't be measured. Discover, Map, Social and Profile would have to drop `useTabBarSpace()`, and W8-65 says not to change the screens. | **No change.** Keep `useTabBarSpace()` and update `TAB_BAR_HEIGHT`. |
| **Expo Go** | Works; the real look needs an iOS 26 phone. | Works the same as today. |

### The badge
Show it on **Social**: the number of chats with `unread: true`, from `getConversations()` in `app/src/api/chat.ts` (each `Conversation` already has `unread`). Hide it at 0, and show "9+" above 9. Screen readers read it with the tab, for example "Social, 3 unread". It refreshes when the app opens and when you leave a chat. Live updates aren't part of W8-65.

## Decision
**(b) Keep our own tab bar** and rebuild it in the new style: a floating `GlassView` pill with 4 tabs, a glass lens that slides and melts between tabs (Reanimated, inside a `GlassContainer`), and Create as a separate round glass button with the split ring. Android, iOS before 26, and Reduce Transparency get the same layout as a solid pill.

## Why
- **It's the only option that does everything W8-65 asks.** Native tabs can't keep the split ring, our icons, the same layout on Android and older iPhones, or the screens' padding, and W8-65 asks for all four.
- **Native tabs' detached Create relies on a workaround.** It reuses the system *search* tab with `disabled` to open a modal. That's fragile: it only works on iOS 26.1+, the button would be labeled "Search" on older iOS, and the docs already say that slot behaves differently on iOS 27.
- **We already have the pieces.** `tab-bar.tsx` already handles glass, Reduce Transparency and the floating layout, and Reanimated and Gesture Handler are installed. The new work is the lens animation and moving Create out.
- **Testing stays simple:** every part runs in Jest the way today's tab bar tests do.

## Trade-offs
- **The lens is ours, not Apple's.** It will slide and melt, but won't magnify what's under it the way Apple's does, and we have to keep its animation working. That's about 150–250 lines more than native tabs would need.
- **More work in W8-65:** roughly 1–2 days instead of about half a day for native tabs.
- **We don't get system behavior for free**, such as the bar shrinking while you scroll (`minimizeBehavior`), or VoiceOver and Dynamic Type handled the way UIKit does. We keep doing those by hand, as today.
- **Revisit** if a later Expo SDK lets native tabs show a detached action button that isn't the search tab, or a custom view in the bar. We'd also revisit if we stop needing the split ring and the same layout on Android, or if our lens can't be made smooth on a real iPhone.

### If Felipe picks (a) instead
W8-65 would:
- swap `Tabs` for `NativeTabs` in `app/src/app/(tabs)/_layout.tsx`
- delete most of `tab-bar.tsx`
- use SF Symbols and Material icons
- make Create a disabled `role="search"` tab that opens `/game/create`, on iOS 26.1+ only
- remove `useTabBarSpace()` from the four tab screens

That last step needs Felipe's OK, because W8-65 says not to change the screens. The split ring and the same layout on Android and older iPhones would go.
