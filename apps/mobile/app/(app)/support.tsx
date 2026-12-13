import React from 'react';
import { Text, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { SettingsPage, settingsPageStyles as styles } from '../../components/common/SettingsPage';

export default function SupportScreen() {
  const router = useRouter();
  return <SettingsPage title="Help & support">
    <Text style={styles.text}>For connection errors, check your internet connection and retry. For an expired session, sign out and sign in again. Keep uploaded lab results unverified until you have checked each value against the original report.</Text>
    <Text style={styles.text}>Use Clinical Summary to download or share a PDF. Remote push notifications are not available in this build. No support ticket is submitted from this page.</Text>
    <Pressable accessibilityRole="button" onPress={() => router.push('/(app)/health-education')} style={styles.button}><Text>Read health information</Text></Pressable>
    <Pressable accessibilityRole="button" onPress={() => router.push('/(app)/security')} style={styles.button}><Text>Account and sign-in help</Text></Pressable>
    <Text style={styles.text}>For medical questions, contact a qualified healthcare professional. BioPulse does not provide emergency care.</Text>
  </SettingsPage>;
}
