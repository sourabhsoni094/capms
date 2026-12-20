import { toast } from 'sonner';
import { errorMessage } from '@/lib/api';

/** Opens the address that `getUrl()` fetches in a new tab. */
export async function openLink(getUrl) {
  // Opened before the request, or the browser would block it as a pop-up.
  const tab = window.open('', '_blank');
  try {
    const url = await getUrl();
    if (tab) {
      tab.opener = null;
      tab.location = url;
    } else window.location.assign(url);
  } catch (err) {
    tab?.close();
    toast.error(errorMessage(err));
  }
}
