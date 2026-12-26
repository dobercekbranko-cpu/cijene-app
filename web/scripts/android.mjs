// Makes the Android project in web/android from the finished web app (web/dist) and the files in
// android-res/. The project is made anew each time, so nothing in it is edited by hand.
//   npm run build:android      (web app for the phone: needs VITE_API_BASE_URL and VITE_PUBLIC_URL)
//   node scripts/android.mjs   (this)
//   cd android && ./gradlew assembleRelease
// To sign with a key: CIJENE_KEYSTORE=/path/to/file CIJENE_KEY_PASSWORD=... for gradlew.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

if (!existsSync('dist/index.html')) throw new Error('Build the web app first: npm run build:android')
if (existsSync('android')) throw new Error('web/android is already there. Move it away first.')
const cap = (...a) => execFileSync('npx', ['cap', ...a], { stdio: 'inherit' })
cap('add', 'android')

const res = 'android/app/src/main/res'
// The template's own pictures (Capacitor's logo) give way to ours.
for (const d of readdirSync(res)) {
  if (d.startsWith('drawable')) rmSync(join(res, d, 'splash.png'), { force: true })
  if (/^mipmap-.*dpi$/.test(d)) {
    rmSync(join(res, d, 'ic_launcher_foreground.png'), { force: true })
    for (const f of ['ic_launcher.png', 'ic_launcher_round.png']) cpSync('public/icons/icon-192.png', join(res, d, f))
  }
}
rmSync(join(res, 'drawable-v24/ic_launcher_foreground.xml'), { force: true })
rmSync(join(res, 'drawable/ic_launcher_background.xml'), { force: true })
rmSync(join(res, 'values/ic_launcher_background.xml'), { force: true })
cpSync('android-res', res, { recursive: true })
// Our own native part: the check of followed prices in the background.
cpSync('android-java', 'android/app/src/main/java', { recursive: true })

function edit(file, pairs) {
  let s = readFileSync(file, 'utf8')
  for (const [from, to] of pairs) {
    if (!s.includes(from)) throw new Error(`${file}: "${from}" not found; the template has changed`)
    s = s.replace(from, to)
  }
  writeFileSync(file, s)
}
// Notifications only after "Javi mi" on the followed products; the job then starts again after a restart.
// Position and camera only for "Koristi moju lokaciju" and the barcode scanner; the phone asks each time first.
const permission = (n) => `    <uses-permission android:name="android.permission.${n}" />\n`
edit('android/app/src/main/AndroidManifest.xml', [
  ['</manifest>', ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'CAMERA', 'POST_NOTIFICATIONS', 'RECEIVE_BOOT_COMPLETED', 'ACCESS_NETWORK_STATE'].map(permission).join('') +
    ['camera', 'camera.autofocus', 'location.gps'].map((f) => `    <uses-feature android:name="android.hardware.${f}" android:required="false" />\n`).join('') + '</manifest>'],
  ['    </application>', '        <service android:name=".PriceCheckService" android:permission="android.permission.BIND_JOB_SERVICE" android:exported="false" />\n    </application>'],
])
edit('android/app/src/main/java/hr/cijene/app/MainActivity.java', [
  ['import com.getcapacitor.BridgeActivity;', 'import android.os.Bundle;\nimport com.getcapacitor.BridgeActivity;'],
  ['extends BridgeActivity {}', `extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(PriceAlertsPlugin.class);
        super.onCreate(state);
    }
}`],
])
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
// Every build must have a higher number than the last, or a phone will not install it over the old one.
const code = Number(process.env.VERSION_CODE) || Math.floor(Date.now() / 600_000)
edit('android/app/build.gradle', [
  ['versionCode 1', `versionCode ${code}`],
  ['versionName "1.0"', `versionName "${version}"`],
  ['    buildTypes {\n        release {', `    signingConfigs {
        own {
            def key = System.getenv("CIJENE_KEYSTORE")
            if (key) {
                storeFile file(key)
                storePassword System.getenv("CIJENE_KEY_PASSWORD")
                keyAlias "cijene"
                keyPassword System.getenv("CIJENE_KEY_PASSWORD")
            }
        }
    }
    buildTypes {
        release {
            signingConfig System.getenv("CIJENE_KEYSTORE") ? signingConfigs.own : signingConfigs.debug`],
])
console.log(`Android project ready: version ${version} (${code})`)
