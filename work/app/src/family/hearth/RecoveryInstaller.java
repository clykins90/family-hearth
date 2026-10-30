package family.hearth;

/** Fixed-path root watchdog. Recovery is a signed forward-version build of known-good code. */
final class RecoveryInstaller {
 static String script(int uid,int candidate,String candidateHash,String recoveryHash,String nonce){
  if(uid<0||candidate<1||!candidateHash.matches("[a-f0-9]{64}")||!recoveryHash.matches("[a-f0-9]{64}")||!nonce.matches("[a-f0-9]{64}"))throw new IllegalArgumentException("Invalid watchdog parameters");
  return "#!/system/bin/sh\n"
   +"PATH=/system/bin:/system/xbin\nexport PATH\n"
   +"stage=/data/local/tmp/hearth-ota\nprivate=/data/user/0/family.hearth/files/ota\n"
   +"test ! -L \"$stage/watchdog.lock\" || exit 1\nexec 0> \"$stage/watchdog.lock\"\n/system/bin/flock 0 || exit 1\n[ -f \"$stage/pending\" ] || exit 0\n"
   +"echo \"$(date +%s)000\" > \"$private/watchdog-started\"\nchown "+uid+":"+uid+" \"$private/watchdog-started\"\nchmod 600 \"$private/watchdog-started\"\n"
   +"phase() { echo \"$1\" > \"$stage/pending.new\" && mv \"$stage/pending.new\" \"$stage/pending\" && sync; }\n"
   +"finish() {\n echo \"$1\" > \"$private/result\"\n chown "+uid+":"+uid+" \"$private/result\"\n chmod 600 \"$private/result\"\n rm -f \"$private/pending-health\" \"$stage/pending\"\n sync\n am start -n family.hearth/.MainActivity > /dev/null 2>&1\n}\n"
   +"hash_ok() { [ \"$(sha256sum \"$1\" | cut -d ' ' -f 1)\" = \"$2\" ]; }\n"
   +"sleep 2\n"
   +"current=$(cat \"$stage/pending\")\ncase \"$current\" in prepared|installing|watching|recovering) ;; *) finish recovery_failed; exit 1;; esac\n"
   +"if ! hash_ok \"$stage/recovery.apk\" "+recoveryHash+"; then finish recovery_failed; exit 1; fi\n"
   +"if [ \"$current\" = prepared ] || [ \"$current\" = installing ]; then if ! hash_ok \"$stage/update.apk\" "+candidateHash+"; then finish failed; exit 1; fi; fi\n"
   +"if [ \"$current\" = prepared ]; then\ninstalled_apk=$(pm path family.hearth | head -n 1 | cut -c 9-)\n"
   +"case \"$installed_apk\" in /data/app/*/base.apk) ;; *) finish failed; exit 1;; esac\n"
   +"known_hash=$(sha256sum \"$installed_apk\" | cut -d ' ' -f 1)\n"
   +"if ! cp \"$installed_apk\" \"$stage/known-good.apk\" || ! hash_ok \"$stage/known-good.apk\" \"$known_hash\"; then finish failed; exit 1; fi\n"
   +"echo \"$known_hash\" > \"$stage/known-good.sha256\"\nchmod 600 \"$stage/known-good.apk\" \"$stage/known-good.sha256\"\n"
   +"phase installing || exit 1\ncurrent=installing\nfi\n"
   +"if ! hash_ok \"$stage/known-good.apk\" \"$(cat \"$stage/known-good.sha256\")\"; then finish recovery_failed; exit 1; fi\n"
   +"if [ \"$current\" = installing ]; then\nif pm install -r \"$stage/update.apk\" > \"$stage/install.log\" 2>&1; then phase watching || exit 1; current=watching; else phase recovering || exit 1; current=recovering; fi\nfi\n"
   +"if [ \"$current\" = watching ]; then\n"
   +"rm -f \"$private/health\"\necho '"+candidate+" "+nonce+"' > \"$private/pending-health\"\nchown "+uid+":"+uid+" \"$private/pending-health\"\nchmod 600 \"$private/pending-health\"\n"
   +"am start -n family.hearth/.MainActivity > /dev/null 2>&1\n"
   +"elapsed=0\nstable=0\nlast=''\n"
   +"while [ \"$elapsed\" -lt 180 ]; do\n sleep 5\n elapsed=$((elapsed + 5))\n heartbeat=$(cat \"$private/health\" 2>/dev/null)\n modified=$(stat -c %Y \"$private/health\" 2>/dev/null)\n now=$(date +%s)\n valid=0\n"
   +" case \"$modified\" in ''|*[!0-9]*) ;; *) age=$((now - modified)); if [ \"$age\" -ge 0 ] && [ \"$age\" -le 15 ]; then case \"$heartbeat\" in '"+nonce+" '*) valid=1;; esac; fi;; esac\n"
   +" if [ \"$valid\" -eq 1 ]; then\n  if [ \"$last\" = \"$heartbeat\" ]; then stable=$((stable + 5)); else stable=0; last=$heartbeat; fi\n else stable=0; last=''; fi\n"
   +" if [ \"$stable\" -ge 45 ]; then finish installed; exit 0; fi\ndone\n"
   +"phase recovering || exit 1\nfi\n"
   +"rm -f \"$private/pending-health\"\n"
   +"if ! hash_ok \"$stage/recovery.apk\" "+recoveryHash+"; then finish recovery_failed; exit 1; fi\n"
   +"if pm install -r \"$stage/recovery.apk\" > \"$stage/recovery.log\" 2>&1; then finish recovered; exit 0; else finish recovery_failed; exit 1; fi\n";
 }
 private RecoveryInstaller(){}
}

