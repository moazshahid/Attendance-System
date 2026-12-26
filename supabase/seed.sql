-- LOCAL DEVELOPMENT ONLY. Never run this on the live Supabase project.
-- Creates one sign-in for the local Supabase stack (npx supabase start), so the app can be
-- opened on this computer:
--   owner@local.test, password LocalOwner-2026
-- There are no sample workers or attendance. Load NEC's real employees with the import
-- described in README.md (npm run nec:import), or add people in the app.

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new)
values ('00000000-0000-0000-0000-000000000000', '10000000-0000-4000-a000-000000000001', 'authenticated', 'authenticated',
        'owner@local.test', extensions.crypt('LocalOwner-2026', extensions.gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', '');

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, 'email',
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), now(), now(), now()
from auth.users u where u.email = 'owner@local.test';

select public.set_owner('owner@local.test', 'Owner');
