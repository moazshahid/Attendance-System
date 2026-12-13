// Shown when the build has no Supabase URL/key (for example a Vercel preview
// before the environment variables are added).
export default function Setup() {
  return (
    <div className="auth">
      <header className="auth-top"><div className="auth-brand"><span className="auth-mark" aria-hidden="true">N</span>NEC Attendance</div></header>
      <main className="auth-card" style={{ maxWidth: 560 }}>
        <div className="auth-form">
          <div><h1>Connect the database</h1><p className="auth-sub">This build has no Supabase connection yet. Add two environment variables and deploy again.</p></div>
          <ol className="small" style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <li>In Supabase, open <b>Project Settings → API</b> and copy the <b>Project URL</b> and the <b>anon / publishable key</b>.</li>
            <li>In Vercel, open the project → <b>Settings → Environment Variables</b> and add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> for Preview and Production.</li>
            <li>Redeploy. For local development put the same two lines in <code>.env.local</code>.</li>
          </ol>
          <div className="note">Never use the <b>service_role</b> (secret) key here. The anon key is safe in the browser because Row Level Security protects every table.</div>
        </div>
      </main>
    </div>
  );
}
