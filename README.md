# Family Hearth

A self-hosted family dashboard designed for a dedicated Android wall display with a companion Cloudflare Workers web app.

## Features

- **Today dashboard**: Customizable home widget layout with daily chores, school schedule, calendar agenda, notes, and kudos.
- **Shared household lists**: Shopping list, parent to-dos, and recurring home maintenance reminders with automatic sync.
- **Local photo screensaver**: Home-network photo upload page and automatic screensaver kept local to the display.
- **Calendar integration**: Server-side fetching and caching of private iCal feeds.
- **Trip & arrival cards**: Optional on-demand location snapshot and arrival status card via a dedicated write-only API token.
- **Signed updates & recovery**: Cryptographically verified Android updates paired with an independent recovery helper.

## Repository layout

- `work/app` — Android launcher, local dashboard, and LAN photo-upload web UI.
- `work/cloud` — Cloudflare Worker API, D1 database migrations, web management UI, and tests.
- `work/guardian` — Independent Android recovery helper.
- `work/tests` — Native Java policy tests.

## Requirements

- **Node.js 24** and **pnpm** (for the cloud Worker, UI build, and JavaScript tests)
- **JDK 17** (for native policy tests and Android builds)
- **Android SDK (API 34) & Build-Tools** (for building the Android APKs)

## Running tests

Build the cloud UI assets and run the test suites:

```sh
node work/cloud/build-ui.mjs
node --test work/cloud/tests/*.test.mjs
node work/test.cjs
node work/test-layout.cjs
node work/test-screensaver.cjs
node work/test-local-upload.cjs
node work/test-parent-todos.cjs
```

Run the native Java policy tests:

```sh
mkdir -p work/tests/classes
javac -d work/tests/classes \
  work/app/src/family/hearth/{LocalAccess,StatePolicy,FrameRotation}.java \
  work/tests/{LocalAccess,StatePolicy,TripPolicy,FrameRotation}Test.java
for test in LocalAccess StatePolicy TripPolicy FrameRotation; do
  java -cp work/tests/classes family.hearth.${test}Test
done
```

## Configuration & privacy

This repository contains source code only. No signing keys, passwords, API tokens, private calendar feeds, home coordinates, family data, or photos are committed here. Anyone self-hosting Family Hearth must supply their own Cloudflare account, environment secrets, and Android signing key.
