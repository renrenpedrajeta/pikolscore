import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
const { error: schemaError } = await admin.from('profiles').select('id,role').limit(0);
if (schemaError) throw new Error(`Apply the baseline migration first: ${schemaError.message}`);

mkdirSync('.local', { recursive: true });
const path = '.local/sample-accounts.json';
const saved = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : { projectUrl: url, accounts: [] };
if (saved.projectUrl !== url) throw new Error('Saved accounts belong to another project.');
const definitions = [
  ['umpire', 'referee', 'Sample Umpire'],
  ...[1, 2, 3, 4].map(n => [`player${n}`, 'player', `Sample Player ${n}`]),
];

for (const [label, role, name] of definitions) {
  let account = saved.accounts.find(a => a.label === label);
  if (!account) {
    account = { label, role, name, email: `pikolscore.${label}.${randomBytes(4).toString('hex')}@example.com`, password: `Ps!${randomBytes(18).toString('base64url')}9a` };
    const { data, error } = await admin.auth.admin.createUser({
      email: account.email, password: account.password, email_confirm: true,
      user_metadata: { full_name: name, role },
      app_metadata: { sample_account: true },
    });
    if (error) throw new Error(`${label}: ${error.message}`);
    account.id = data.user.id;
    saved.accounts.push(account);
    writeFileSync(path, JSON.stringify(saved, null, 2));
  }
  const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, options);
  const { error: loginError } = await client.auth.signInWithPassword({ email: account.email, password: account.password });
  if (loginError) throw new Error(`${label} login: ${loginError.message}`);
  const { data: profile, error } = await client.from('profiles').select('id,role,full_name').eq('id', account.id).single();
  if (error || profile.role !== role) throw new Error(`${label}: profile verification failed (${error?.message || profile?.role})`);
  await client.auth.signOut();
  console.log(`${label}: login and ${role} profile verified`);
}
console.log(`Credentials saved to ${path} (excluded from Git).`);
