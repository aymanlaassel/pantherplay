// Loads the other person of a direct chat for the header (W8-57). `undefined` while loading or if
// it failed (the header then shows the chat's title with initials), `null` for a hidden player.
import { useEffect, useState } from 'react';

import { getChatPartner } from '@/api/chat-partner';
import type { Profile } from '@/api/types';

export function useChatPartner(conversationId: string, direct: boolean): Profile | null | undefined {
  const [partner, setPartner] = useState<Profile | null | undefined>(undefined);

  useEffect(() => {
    if (!direct) return;
    let current = true;
    getChatPartner(conversationId).then(
      (profile) => current && setPartner(profile),
      () => undefined,  // keep the title-only header
    );
    return () => {
      current = false;
    };
  }, [conversationId, direct]);

  return direct ? partner : undefined;
}
