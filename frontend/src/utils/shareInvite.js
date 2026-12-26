const INVITE_IMAGE_URL = '/team-invite.jpg';

let imageFile = null;
let loading = null;

/**
 * Fetches the invite image ahead of time. Browsers only allow navigator.share()
 * right after a tap, so the file has to be ready before the button is pressed.
 */
export function preloadInviteImage() {
  if (imageFile || loading) return;
  loading = fetch(INVITE_IMAGE_URL)
    .then((res) => {
      // A missing file comes back as index.html with status 200
      if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) throw new Error('Invite image not available');
      return res.blob();
    })
    .then((blob) => { imageFile = new File([blob], 'gharkapaisa-team-invite.jpg', { type: 'image/jpeg' }); })
    .catch((err) => console.warn('[shareInvite]', err.message))
    .finally(() => { loading = null; });
}

/**
 * Opens the device share sheet with the invite image attached and the message + link as its caption.
 * Falls back to sharing only the text when files are not supported.
 * Returns false if the share sheet could not be opened, so the caller can use another way.
 */
export async function shareInvite({ title, message, link }) {
  if (!navigator.share) return false;
  // The link goes inside the text: many apps drop `url` when a file is attached
  const data = { title, text: `${message}\n${link}` };
  const withImage = imageFile ? { ...data, files: [imageFile] } : null;
  try {
    await navigator.share(withImage && navigator.canShare?.(withImage) ? withImage : data);
    return true;
  } catch (err) {
    return err.name === 'AbortError'; // closed by the user
  }
}

/** wa.me links cannot carry an image, so phones use the share sheet for WhatsApp. */
export const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
