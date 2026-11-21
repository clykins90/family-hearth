# Hearth repository workflow

Commit and push every completed code change to this private repository. Never leave a deployed change only on the local PC. Confirm the GitHub Actions result after pushing. Report deployment failures accurately.

Cloud deployment is owned by `.github/workflows/cloud.yml`: tests on pull requests; tests, migrations, deployment, and smoke checks on main. Do not use a second automatic deployment integration.

Never commit credentials, signing private keys, family data, photos, home coordinates, or calendar URLs. The public signing certificate in work/ci is intentionally safe to commit.

Cloud builds must restore and verify the frame assets from work/ci/frame-assets.json. Before publishing a new Android OTA, publish a new private GitHub release containing the complete retained asset set and update that inventory in the same source change. Do not overwrite a published release asset. Keep the Android signing private key on the owner's protected signing machines. Cloud CI does not build or sign Android releases.

Migrations must remain compatible with the currently running frame and Worker. Do not modify applied migrations or run destructive migrations automatically. Cloud rollback does not undo database migrations. See CI-CD.txt.
