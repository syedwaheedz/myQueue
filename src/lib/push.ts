import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { getWebPushKeys } from './webpush';
import type { PushTarget } from './backend';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }),
  });
}

/** Asks for permission and returns this phone's Expo push token, or a reason it could not. */
async function getExpoToken(): Promise<{ token?: string; reason?: string }> {
  if (!Device.isDevice) return { reason: 'Alerts need a real phone, not an emulator.' };
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('queue', { name: 'Token alerts', importance: Notifications.AndroidImportance.HIGH, sound: 'default', vibrationPattern: [0, 300, 150, 300] });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return { reason: 'Notifications are turned off for this app.' };
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return { reason: 'The app is not linked to an Expo project yet.' };
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  return { token: data };
}

/** Where to send this visitor's alerts: the app's push token, or the browser's push keys. */
export async function getPushTarget(): Promise<{ target?: PushTarget; reason?: string }> {
  if (Platform.OS === 'web') {
    const r = await getWebPushKeys();
    return r.keys ? { target: { web: r.keys } } : { reason: r.reason };
  }
  const r = await getExpoToken();
  return r.token ? { target: { expoToken: r.token } } : { reason: r.reason };
}
