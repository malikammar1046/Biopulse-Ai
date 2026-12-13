import React from 'react';
import { ScrollView, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { ScreenContainer } from './ScreenContainer';

export function SettingsPage({ title, children }: { title: string; children: React.ReactNode }) {
  const router = useRouter();
  return <ScreenContainer contentContainerStyle={{ backgroundColor: '#F8FAFC' }} style={{ backgroundColor: '#F8FAFC' }}>
    <Pressable accessibilityRole="button" onPress={() => router.canGoBack() ? router.back() : router.replace('/(app)/settings')} style={settingsPageStyles.button}><Text>‹ Back to settings</Text></Pressable>
    <ScrollView contentContainerStyle={{ paddingVertical: 20, gap: 16 }}>
      <Text accessibilityRole="header" style={settingsPageStyles.title}>{title}</Text>
      {children}
    </ScrollView>
  </ScreenContainer>;
}

export const settingsPageStyles = StyleSheet.create({
  title: { fontSize: 26, fontWeight: '700', color: '#0F172A' },
  text: { fontSize: 16, lineHeight: 24, color: '#334155' },
  button: { minHeight: 48, padding: 14, backgroundColor: '#E0F2FE', borderRadius: 12 },
});
