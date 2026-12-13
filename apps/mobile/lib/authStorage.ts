import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { persistentStorage } from './storage';

const KEY = 'biopulse_auth_session';
const REFRESH_KEY = 'biopulse_refresh_token';

// Native disk persistence contains only the refresh token, protected by the
// platform credential store. Browser sessions live only in the current tab.
export const authStorage = {
  async getItem(_key: string): Promise<string | null> {
    if (Platform.OS === 'web') {
      await persistentStorage.removeItem(KEY, true);
      return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(KEY) : null;
    }
    const legacy = await persistentStorage.getItem(KEY, true);
    if (legacy) {
      try {
        let token: unknown;
        try { token = JSON.parse(legacy).refresh_token; } catch { /* Discard malformed legacy credentials. */ }
        if (typeof token === 'string' && token) {
          await SecureStore.setItemAsync(REFRESH_KEY, token);
        }
      } finally {
        await persistentStorage.removeItem(KEY, true);
      }
    }
    const refresh_token = await SecureStore.getItemAsync(REFRESH_KEY);
    return refresh_token ? JSON.stringify({ refresh_token }) : null;
  },
  async setItem(_key: string, value: string): Promise<void> {
    await persistentStorage.removeItem(KEY, true);
    if (Platform.OS === 'web') {
      if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(KEY, value);
      return;
    }
    const token = JSON.parse(value).refresh_token;
    if (typeof token !== 'string' || !token) throw new Error('A refresh token is required to remember this session.');
    await SecureStore.setItemAsync(REFRESH_KEY, token);
  },
  async removeItem(_key: string): Promise<void> {
    await persistentStorage.removeItem(KEY, true);
    if (Platform.OS === 'web') {
      if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(KEY);
    } else {
      await SecureStore.deleteItemAsync(REFRESH_KEY);
    }
  },
};
