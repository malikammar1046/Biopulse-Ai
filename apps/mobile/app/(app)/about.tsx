import React from 'react';
import { Text, Pressable } from 'react-native';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { SettingsPage, settingsPageStyles as styles } from '../../components/common/SettingsPage';

export default function AboutScreen() {
  const router = useRouter();
  return <SettingsPage title="About BioPulse AI">
    <Text style={styles.text}>Version {Constants.expoConfig?.version ?? 'Unavailable'}</Text>
    <Text style={styles.text}>BioPulse supports female PCOS and male hormonal-health screening, health tracking, and educational guidance. Screening results are not diagnoses or prescriptions. Discuss results with a qualified clinician.</Text>
    <Pressable accessibilityRole="button" onPress={() => router.push('/(auth)/privacy')} style={styles.button}><Text>Privacy information</Text></Pressable>
    <Pressable accessibilityRole="button" onPress={() => router.push('/(auth)/terms')} style={styles.button}><Text>Terms of use</Text></Pressable>
  </SettingsPage>;
}
