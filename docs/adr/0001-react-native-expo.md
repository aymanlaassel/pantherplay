# 0001: React Native + Expo for the app

**Date:** not recorded (the Expo app was added to the repo on 2026-10-02)
**Status:** Accepted
**Decided by:** not recorded

## Context
PantherPlay is a phone app for FIU students, and the team needs one codebase that runs on both iPhone and Android.

## Decision
Build the app with **React Native + Expo**, in TypeScript. The Expo project lives in `app/` and is started with `npx expo start`.

## Why
- One TypeScript codebase for iOS and Android.
- Teammates can run the app on their own phone with Expo Go, without Xcode or Android Studio.
- Expo's own libraries cover what the app needs: navigation (Expo Router, ADR 0005), Apple sign-in and push notifications. The map uses `react-native-maps`, which works with Expo (ADR 0004).

## Trade-offs
- Libraries must work with Expo; some need a custom build instead of Expo Go (for example, production Android maps need a Google Maps API key, ADR 0004).
- We follow Expo's SDK upgrades (the app moved to SDK 58 in #30).
