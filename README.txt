Family Hearth

Private source repository for the family's Frameo dashboard, Cloudflare management site, signed wireless updater, and independent recovery helper.

Directories
work/app: Android launcher and local dashboard/photo-upload page.
work/cloud: authenticated Worker, D1 migrations, management UI, and security tests.
work/guardian: independent Android recovery helper. No network permission or launcher icon.
work/tests: native policy tests.

Secrets and personal data are intentionally excluded. Do not add signing keys, passwords, Cloudflare credentials, device keys, private calendar URLs, family state, or uploaded photos. A private repository is not a secret vault.

Build requirements
JDK17 in work/jdk; Android build tools in work/sdk/android-14; android.jar API34 in work/sdk/android-34; Node 24 on PATH (or HEARTH_NODE pointing to node.exe); install work/cloud dependencies from pnpm-lock.yaml. Run work/build.ps1 for Hearth and work/build-guardian.ps1 for the helper. Build artifacts go to outputs.

Signing
The original signing key is kept separately in work/private-signing/hearth.p12. Its random password is protected by Windows CurrentUser DPAPI in password.dpapi. These files are not in Git. Builds fail closed if the original key is unavailable. Back up/export the key through a secure offline process before replacing this PC; DPAPI credentials cannot simply be copied to another Windows account.

Deployment
Push to main to run GitHub Actions tests and deploy to Cloudflare automatically. See CI-CD.txt for credentials, signed frame asset preservation, and recovery. AUTH_PEPPER remains a Cloudflare Worker secret; never rotate it without a password migration plan. The existing owner account is retained. Commit and push every completed source change, then verify the Actions result.

Releases
Normal releases require a tested known-good source directory and a recovery version higher than the candidate. Run work/publish-release.ps1 -KnownGoodDirectory PATH -RecoveryVersion NUMBER. Reserve both version codes; all future releases must exceed both. The recovery package contains the known-good code, re-signed with a higher Android version to avoid unsupported downgrades. Only use -Bootstrap when deliberately provisioning the initial updater.

Recovery limits
The watchdog requires a fresh successful app/render/state heartbeat sustained for 45 seconds. After 180 seconds without health it installs the verified recovery package. A separate guardian resumes pending work after reboot. It protects startup/crash recovery, not arbitrary application correctness or physical storage/firmware damage. It preserves family data; compatibility of data formats remains a release responsibility.

Tests
node --test work/cloud/tests/backend.test.mjs work/cloud/tests/ui.test.mjs work/cloud/tests/updates-ui.test.mjs work/cloud/tests/trip-ui.test.mjs
node work/test.cjs
node work/test-layout.cjs
node work/test-screensaver.cjs
node work/test-local-upload.cjs
Native policy tests need JDK only. Live frame tests require an authorized USB-forward or equivalent local diagnostic connection; they are not CI tests.

See SECURITY-REVIEW.txt for scope, findings, and residual risks.

Heading home: see HEADING-HOME.txt. The owner creates a dedicated write-only Shortcut key from Settings; no credentials are included in this repository. Live trip testing requires an empty tracking-key slot and never replaces an owner's existing key.
