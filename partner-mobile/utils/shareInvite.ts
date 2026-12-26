import { Share } from 'react-native';
import { Asset } from 'expo-asset';

/**
 * Opens the share sheet with the team invite image attached and the message as its caption.
 * React Native's own Share cannot attach an image on Android, so react-native-share does it.
 * If the image cannot be shared (e.g. an old build without the native module), the text is still sent.
 */
export async function shareInvite(message: string) {
  try {
    // Loaded here, not at the top: it throws in builds made before the library was added
    const RNShare = require('react-native-share').default;
    const image = await Asset.fromModule(require('../assets/images/team-invite.jpg')).downloadAsync();
    if (!image.localUri) throw new Error('Invite image not available');
    await RNShare.open({ url: image.localUri, type: 'image/jpeg', message, title: 'Join my team on GharKaPaisa', failOnCancel: false });
  } catch (e: any) {
    console.warn('[shareInvite] Sharing text only:', e?.message);
    await Share.share({ message });
  }
}
