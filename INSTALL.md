# Installing Jammy on your iPhone

Jammy is the iPhone side of JARVIS. JARVIS keeps running on the PC (Nemotron, memory, tools,
George's voice); the phone is the microphone, the speaker and the screen. Everything here is free:
no paid Apple account and no Mac.

```
iPhone (Jammy)  ── Tailscale (private, encrypted) ──►  PC: tailscale serve ──► JARVIS on 127.0.0.1:8767
```

Nothing is opened to the internet. Only devices signed in to your Tailscale account can reach the PC.

---

## 1. Let the phone reach JARVIS (on the PC, once)

You already have Tailscale on the PC and the iPhone. Make sure both are **signed in** to the same
account (on the PC: the Tailscale icon in the tray › Log in).

1. In the Tailscale admin console (login.tailscale.com) › **DNS**: turn on **MagicDNS** and
   **HTTPS Certificates**.
2. Find the PC's full Tailscale name. In PowerShell:

   ```powershell
   (& "C:\Program Files\Tailscale\tailscale.exe" status --json | ConvertFrom-Json).Self.DNSName
   ```

   It looks like `laptop.tail1234.ts.net` (ignore the dot at the end).
3. Have Tailscale pass HTTPS on that name through to JARVIS, and keep doing it after restarts:

   ```powershell
   & "C:\Program Files\Tailscale\tailscale.exe" serve --bg http://127.0.0.1:8767
   ```

   This only serves inside your tailnet. Don't use `tailscale funnel`, which would make it public.
4. In JammyVoice's `config.yaml`, under `api:`, set your name:

   ```yaml
   api:
     host: 127.0.0.1
     port: 8767
     remote_host: "laptop.tail1234.ts.net"
   ```

   JARVIS still listens on 127.0.0.1 only; this is the one extra name it answers to. Restart JARVIS.

## 2. Build the app (GitHub, once per update)

The iPhone app is built on GitHub's Macs by `.github/workflows/ios.yml`.

1. The code lives at **github.com/JAMMYBOY6767/JVIPA** (public is fine: there are no keys or
   passwords in it; the pairing token only ever lives in the phone's Keychain).
2. Every push to `main` starts the **Build iOS** workflow (the repo's **Actions** tab); it takes
   about 15–25 minutes.
3. When it's green, open the run and download **Jammy-ipa** (a zip with `Jammy.ipa` inside).
   Or tag a version (`git tag v1.0.0 && git push --tags`) and the `.ipa` is attached to a GitHub
   Release, which is easy to download straight on the iPhone.

The `.ipa` is unsigned on purpose; SideStore signs it on the phone with your Apple ID.

## 3. Install with SideStore (once, then every 7 days it refreshes)

SideStore installs apps with a free Apple ID. Use your **spare** Apple ID. Free IDs have two limits:
apps must be refreshed every **7 days**, and at most **3** sideloaded apps at a time (SideStore is one).

1. Install SideStore by following the official guide at **docs.sidestore.io** (on Windows it uses
   their installer; the guide covers the Apple Devices driver and the pairing file). Follow it
   exactly; its steps change between versions, so they aren't copied here.
2. Get `Jammy.ipa` onto the phone (Files app, AirDrop from another device, or the Release link
   in Safari › Download).
3. SideStore › **My Apps** › **+** › choose `Jammy.ipa`.

**The one VPN rule.** iOS allows one VPN at a time. SideStore refreshes through its own on-device
VPN (LocalDevVPN), and Jammy reaches the PC through Tailscale, which is also a VPN. So:
- To **refresh or install** in SideStore: turn Tailscale **off**, refresh, turn Tailscale back **on**.
- To **use Jammy**: Tailscale **on**.

If you forget to refresh for 7 days, Jammy won't open until you refresh it; nothing is lost.

## 4. Pair the phone (once)

1. On the PC: "Jarvis, pair my phone". He asks first; say yes. A 6-digit code appears (and he reads
   it out), good for 5 minutes.
2. Open Jammy, type the PC's name (`laptop.tail1234.ts.net`) and the code, then **Pair**.
3. Allow the microphone the first time you hold **Hold to talk**.

To unpair: Jammy › Settings › **Unpair this phone**. To revoke every phone from the PC:
"Jarvis, forget my phones" (asks first).

## 5. Using it

- **Hold to talk**, let go to send. JARVIS answers in George's voice on the phone.
- Holding the button while he's talking interrupts him. **Stop** stops him.
- If JARVIS needs a yes (anything marked CONFIRM), it shows on the phone: say yes or tap.
  Only the phone that asked can answer it, and the laptop can't answer for the phone.
- **Music:** "play Chon" plays it in Spotify (see 6), or opens a search in Amazon Music or YouTube
  Music where you tap play (Settings › Music app). Pause and skip stay on your headphones and lock
  screen.
- **Microphone** (Settings): *Headphone mic* uses your Bluetooth headset's mic, which switches the
  headset to call quality while you hold the button. *Phone mic* uses the iPhone's mic and keeps
  music in full quality.

## 6. Songs that play by themselves: Spotify

Only Spotify lets JARVIS start a song on the phone. Amazon Music and YouTube Music don't let any
other app (or a Shortcut) play a song, so with those Jammy opens the search and you tap play.

Spotify needs **Premium** (Spotify's rule for apps that pick songs). Once:

1. On **developer.spotify.com/dashboard**, log in and **Create app**: any name, Redirect URI
   `http://127.0.0.1:8768/callback`, tick **Web API**, agree, **Save**. Copy its **Client ID**
   (never the client secret).
2. On the PC, in JARVIS › **Settings › Spotify**: paste the Client ID and press **Connect**. Your
   browser opens Spotify's sign-in; agree. The PC keeps the sign-in; the phone never sees it.
3. On the iPhone: the **Spotify** app installed and signed in, and Jammy › Settings › **Music app:
   Spotify**.

Now "play Chon" into Jammy: the PC finds it on your account and starts it in Spotify on the iPhone.
If Spotify isn't running on the phone, Jammy opens it first. JARVIS says "Playing…" only when
Spotify accepted it, and tells you why if not.

## 7. Updating

Change the code, push to `main` (or tag a version), wait for the build, install the new `.ipa` in
SideStore over the old one. Your pairing stays in the Keychain.

## What has and hasn't been tested

Tested on the PC: the phone protocol against the real JARVIS server (pairing, a recording sent and
the reply audio received byte for byte, music actions reporting what actually happened, stop,
refusals, being unpaired), the app's logic, the TypeScript, and that the iOS JavaScript bundles.

**Not tested yet, because it needs your iPhone:** the native audio module compiling in the cloud
build, recording and playback, Bluetooth routing, music ducking, whether YouTube Music / Amazon
Music links open their apps, SideStore install and refresh, and the connection over Tailscale.
Tell me what happens and I'll fix what doesn't work.
