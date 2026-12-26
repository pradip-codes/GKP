import { sharedLinkTarget } from '../services/sharedLink.service';

/** Sends links shared on WhatsApp/SMS (https://gharkapaisa.in/apply/...) to their screen in the app. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return sharedLinkTarget(path) ?? path;
}
