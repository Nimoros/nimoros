# Workspace accounts and teams

Leave `NIMOROS_SITE_URL` blank to start with guest access. An existing public `FLOWMEAD_SITE_URL` remains a fallback. A guest workspace belongs to the browser that holds its access cookie. Clearing browser data before linking a workspace can permanently disconnect you from it. Export important reports as JSON before changing devices or domains.

## Connect Supabase Auth

1. Apply the workspace migration with `npm run db:migrate` after backing up the database. Check it with `npm run db:check`. The account, session and team tables belong to the private `nimoros` schema. They are accessed by the server through PostgreSQL.
2. Set `NIMOROS_SITE_URL` to the canonical HTTPS origin, for example `https://inspect.example.com`. The legacy `FLOWMEAD_SITE_URL` is a fallback. Set `NEXT_PUBLIC_SUPABASE_URL` and the project's public `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the runtime environment. The server checks the configured origin against the request host and protocol. Preserve the public host and overwrite the forwarded protocol at your trusted proxy. Plain HTTP is supported on loopback for development.
3. In Supabase Authentication → URL Configuration, set the Site URL to the same origin. Allow the exact application redirect URL `https://inspect.example.com/api/auth/callback`. Use the matching port for local development, for example `http://localhost:3000/api/auth/callback`. See [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls).
4. Enable the desired sign-in providers in Supabase Authentication. The Settings page reads the project's enabled email and GitHub providers. An unconfigured site remains guest-only.
   - For [passwordless email](https://supabase.com/docs/guides/auth/auth-email-passwordless), keep the Supabase verification link `{{ .ConfirmationURL }}` in the sign-up confirmation and magic link templates. This integration follows the provider confirmation link and exchanges a PKCE authorization code. A template sending only a numeric OTP or a token hash to a custom handler requires a different flow. Configure production email delivery and test sign-up and returning sign-in with a staging mailbox.
   - For [GitHub OAuth](https://supabase.com/docs/guides/auth/social-login/auth-github), create an OAuth application in GitHub and use the provider callback shown by Supabase, typically `https://<project-ref>.supabase.co/auth/v1/callback`. Put its client ID and secret in the Supabase GitHub provider settings. The separate server-side `GITHUB_TOKEN` used for inspection quotas does not enable user sign-in.
5. Open **Settings → Workspace access**. Start sign-in from the guest workspace to keep. Complete the latest attempt in the same browser within 15 minutes. The callback returns to Settings. Do not log callback query strings or cookie headers.

## Ownership and recovery

- The first verified sign-in claims the open guest workspace and retires its guest credential. A returning account reopens its own workspace. Any separate guest workspace on that device remains isolated and available again after signing out.
- The provider receives a [PKCE challenge](https://supabase.com/docs/guides/auth/sessions/pkce-flow). The server verifies the authorization code using a browser secret and the initiating guest workspace. A different browser or guest workspace cannot finish that attempt.
- NIMOROS keeps a hash of the Supabase issuer and user ID for ownership. Switching Supabase projects or changing issuer origins requires a planned identity migration. Provider access tokens, refresh tokens and email addresses are discarded after verification.
- NIMOROS issues a separate 30-day session. The host-only cookie is HTTP-only and SameSite Lax, with Secure and the host prefix on HTTPS. Only a digest is stored in the workspace database. **Sign out** revokes the current session. **Sign out on all devices** revokes every NIMOROS session for that account. Provider-side sign-out or deactivation alone does not revoke existing app sessions. An administrator disabling an account should also revoke its NIMOROS sessions.
- Deleting the workspace removes its app ownership, sessions and team relationships. Supabase manages the external login identity separately.

## Invite a reviewer

Open **Settings → Workspace access → Team access** while signed in. Enter a recognizable label, choose a role, and confirm the sharing scope. Send the generated code privately to the intended person. Anyone with that code and a signed-in account can redeem it once within 15 minutes. The invited reviewer signs in to their own account and chooses **Accept invitation** in Team access. The label is supplied by the owner and does not verify a person's identity.

| Role | Access |
| --- | --- |
| Owner | Invite reviewers, cancel outstanding codes, change roles, remove members and make final report decisions |
| Viewer | See shared GitHub inspection summaries, file locations, finding outcomes and finding review notes |
| Editor | Viewer access plus the ability to acknowledge, request changes or defer individual findings |

The team view includes existing and future inspections of public GitHub repositories in the owner's workspace. ZIP uploads, imported reports, source excerpts, credential mappings, private policies, device data and integration settings remain outside the team view. Keep sensitive data out of review notes and labels. Sharing with a team does not publish any report to Explore. Members can leave at any time. Removing access prevents subsequent requests, though a reviewer may retain information previously viewed.

## Release checks

- Run `npm test` for provider fixtures, session ownership and revocation, scoped team history, invitation expiry and role checks.
- Use two separate browser profiles in staging. Sign in from a populated guest workspace, then sign in as the same account on a second device with different guest data. Confirm the original reports return and signing out restores the second guest workspace.
- Verify both enabled providers, failed and expired links, sign-out on all devices and invitation cancellation. Verify a viewer cannot save a decision, a removed editor loses access, and the editor's review appears in the owner's report. Use staging identities and non-sensitive reports.
