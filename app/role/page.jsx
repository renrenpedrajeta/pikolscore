import { redirect } from 'next/navigation';
import { buildQuerySuffix } from '@/lib/auth-session';

export default async function RolePage({ searchParams }) {
  redirect(`/umpire${buildQuerySuffix(await searchParams)}`);
}
