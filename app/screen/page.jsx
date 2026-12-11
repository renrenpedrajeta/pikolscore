import ScreenView from '@/components/screen/ScreenView';
import { redirect } from 'next/navigation';
import { TV_PAIRING_ENABLED } from '@/config/features';

export default async function ScreenPage({ searchParams }) {
  const params = await searchParams;
  // Retain direct court displays and VS previews for the future integration.
  if (!TV_PAIRING_ENABLED && !params?.court && !params?.fixture) redirect('/umpire');
  return <ScreenView />;
}
