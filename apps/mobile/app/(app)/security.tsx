import React, { useState } from 'react';
import { Text, Pressable } from 'react-native';
import { useAuth } from '../../features/authentication';
import { SettingsPage, settingsPageStyles as styles } from '../../components/common/SettingsPage';

export default function SecurityScreen() {
  const { user, resetPassword, logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function sendReset() {
    if (!user?.email || busy) return;
    setBusy(true);
    try {
      const result = await resetPassword(user.email);
      setMessage(result.message);
    } catch { setMessage('Unable to send a reset email. Please retry.'); }
    finally { setBusy(false); }
  }
  return <SettingsPage title="Account security">
    <Text style={styles.text}>Signed in as {user?.email}. Reset your password through a link sent to your registered email.</Text>
    <Pressable accessibilityRole="button" disabled={busy} onPress={sendReset} style={styles.button}><Text>{busy ? 'Sending…' : 'Send password reset email'}</Text></Pressable>
    {!!message && <Text accessibilityRole="alert" style={styles.text}>{message}</Text>}
    <Pressable accessibilityRole="button" onPress={() => { void logout(); }} style={styles.button}><Text>Sign out of this device</Text></Pressable>
  </SettingsPage>;
}
