import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./android/app/src/main/', import.meta.url));
const manifestPath = join(root, 'AndroidManifest.xml');
let manifest = await readFile(manifestPath, 'utf8');
manifest = manifest.replace('android:allowBackup="true"', 'android:allowBackup="false" android:usesCleartextTraffic="false"');
manifest = manifest.replace('android:icon="@mipmap/ic_launcher"', 'android:icon="@drawable/quranos_icon"');
manifest = manifest.replace('android:roundIcon="@mipmap/ic_launcher_round"', 'android:roundIcon="@drawable/quranos_icon"');
manifest = manifest.replace(/android:launchMode="singleTask"(?: android:windowSoftInputMode="adjustResize")*/, 'android:launchMode="singleTask" android:windowSoftInputMode="adjustResize"');
const linkFilter = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" android:host="quranosdz.com" />
                <data android:scheme="https" android:host="www.quranosdz.com" />
                <data android:scheme="https" android:host="quran-school-platform-livid.vercel.app" />
            </intent-filter>
`;
if (!manifest.includes('android:host="quranosdz.com"')) {
  manifest = manifest.replace('        </activity>', `${linkFilter}        </activity>`);
}
await writeFile(manifestPath, manifest);
const gradlePath = fileURLToPath(new URL('./android/app/build.gradle', import.meta.url));
let gradle = await readFile(gradlePath, 'utf8');
gradle = gradle.replace(/versionCode \d+/, 'versionCode 2').replace(/versionName "[^"]+"/, 'versionName "1.1.0-beta"');
await writeFile(gradlePath, gradle);

const drawable = join(root, 'res/drawable-nodpi');
const raw = join(root, 'res/raw');
await mkdir(drawable, { recursive: true });
await mkdir(raw, { recursive: true });
await copyFile(fileURLToPath(new URL('./resources/icon.png', import.meta.url)), join(drawable, 'quranos_icon.png'));

function sound(frequencies) {
  const sampleRate = 22050;
  const duration = frequencies.length * 0.18;
  const samples = Math.ceil(duration * sampleRate);
  const data = Buffer.alloc(44 + samples * 2);
  data.write('RIFF', 0); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(sampleRate, 24); data.writeUInt32LE(sampleRate * 2, 28);
  data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34); data.write('data', 36);
  data.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index++) {
    const segment = Math.min(frequencies.length - 1, Math.floor(index / (sampleRate * 0.18)));
    const within = (index / sampleRate) % 0.18;
    const envelope = Math.max(0, Math.min(1, within * 30, (0.18 - within) * 20));
    const value = frequencies[segment] ? Math.sin(2 * Math.PI * frequencies[segment] * index / sampleRate) * envelope * 9000 : 0;
    data.writeInt16LE(Math.round(value), 44 + index * 2);
  }
  return data;
}
await Promise.all([
  writeFile(join(raw, 'absence.wav'), sound([660, 0, 520, 0, 660])),
  writeFile(join(raw, 'learning.wav'), sound([440, 550, 660])),
  writeFile(join(raw, 'message.wav'), sound([660, 880])),
  writeFile(join(raw, 'silence.wav'), sound([0])),
]);
console.log('Native Android manifest, icon and notification sounds configured.');
