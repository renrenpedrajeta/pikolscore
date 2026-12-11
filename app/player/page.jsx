import PlayerPortal from '@/components/player/PlayerPortal';
import { redirect } from 'next/navigation';
import { PLAYER_PORTAL_ENABLED } from '@/config/features';

export const metadata = {
  title: 'PikolScore – Player Portal',
};

export default function PlayerPage() {
  if (!PLAYER_PORTAL_ENABLED) redirect('/umpire');
  return <PlayerPortal />;
}
