import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }),
});

/** Asks for permission and returns this phone's Expo push token, or a reason it could not. */
export async function getPushToken(): Promise<{ token?: string; reason?: string }> {
  if (Platform.OS === 'web') return { reason: 'Alerts need the Android or iPhone app.' };
  if (!Device.isDevice) return { reason: 'Alerts need a real phone, not an emulator.' };
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('queue', { name: 'Token alerts', importance: Notifications.AndroidImportance.HIGH, sound: 'default' });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return { reason: 'Notifications are turned off for this app.' };
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return { reason: 'The app is not linked to an Expo project yet.' };
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  return { token: data };
}
