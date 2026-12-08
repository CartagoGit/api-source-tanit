# Installing the desktop app

Tanit (the desktop app, formerly "Export to Postman") can be used in
three ways, and this page covers the third one:

1. **As a CLI**, if you already have Bun or Node — see [INSTALL.md](INSTALL.md).
2. **As a standalone binary**, with no runtime — `bun run build:binary`.
3. **As a desktop app**, with its window and its icon. Here.

The app is the same web interface that `apisrc ui` brings up, put inside a
native window. It carries the CLI binary inside, so **you do not need Bun
or Node installed**.

---

## Linux

Two formats come out and they cover different things.

### `.deb` — Debian, Ubuntu, Mint, Pop!\_OS…

```bash
sudo apt install ./tanit_1.0.0_amd64.deb
```

It integrates with the package manager: it shows up in the applications
menu, and `sudo apt remove tanit` removes it whole.

It needs the system's WebKit libraries. In a normal desktop install they
are already there; if not:

```bash
sudo apt install libwebkit2gtk-4.1-0 libayatana-appindicator3-1
```

### `.AppImage` — any distribution

```bash
chmod +x Tanit_1.0.0_amd64.AppImage
./Tanit_1.0.0_amd64.AppImage
```

It is not installed: it is a file you run. Useful on Fedora, Arch,
openSUSE or wherever there is no `.deb`, and to try it without touching
the system.

> **It needs FUSE.** If it starts and nothing happens, try
> `sudo apt install libfuse2`. Without FUSE, an AppImage cannot mount
> itself and fails silently.

---

## macOS

### `.dmg`

Open it and drag the application to `Applications`. That is all.

> **The first time macOS will block it.** It is not signed with an
> Apple Developer certificate, so Gatekeeper will say that "it cannot be
> verified that it is free of malware". That is expected, not a symptom:
>
> ```
> System Settings → Privacy & Security → "Open Anyway"
> ```
>
> Or, from the terminal:
>
> ```bash
> xattr -dr com.apple.quarantine /Applications/Tanit.app
> ```
>
> Signing it requires a paid Apple Developer account. Until there is one,
> this step is unavoidable and **it is better to say it than to let it
> look like the application is broken**.

---

## Windows

### `Tanit.exe` — portable application

Open `dist/desktop/windows/Tanit.exe` with a double click. Keep
`apisrc.exe` in that folder so the window can talk to Tanit's engine. The
application uses the Windows WebView2 runtime.

If Explorer shows a generic icon on the `\\wsl.localhost` path, try both
executables together in a Windows folder. The logo is embedded in
`Tanit.exe` and Explorer can read it from that copy.

On a Windows machine with the Tauri toolchain, generate the portable
folder with `bun run desktop:portable:windows`. Run
`bun run ui:binary:windows` from Windows or WSL to open that window.
On Windows, the command builds the pair first if either of the
executables is missing. On WSL, both must be in `dist/desktop/windows/`.

The CLI script
`bun run build:binary:windows` generates `dist/apisrc-windows-x64.exe` to
use from PowerShell or a terminal.

### `.msi` — normal installation

Double click. It installs into `Program Files` and adds the entry to the
start menu.

### `.exe` (NSIS) — installer with options

The same, but it lets you choose the folder and whether to create a
shortcut. Useful to install without administrator permissions.

> **SmartScreen will warn** that it is from "an unknown publisher", for
> the same reason as on macOS: it is not signed with an Authenticode
> certificate. "More info" → "Run anyway".

---

## Checking that it works

Open the application. You should see the interface with a field for the
project folder.

1. Paste the absolute path of any API of yours.
2. Press **Open project** and check the detected endpoints.
3. In **Exports**, choose the format and press **Generate**.

The collection shows up in `<your-project>/tanit/`.

If Tanit does not recognize the framework, see
[FRAMEWORKS.md](FRAMEWORKS.md) for what each scanner looks for: almost
always the path points at a subfolder and not at the root of the
project.

---

## Building it yourself

You need Rust and the Tauri dependencies. If you do not have them, the
container brings them:

```bash
bun run docker:installers      # produces the .deb without installing anything
```

On a machine with Rust, install the pinned dependencies and run the
command for your platform. The script compiles Angular and the sidecar
before packaging them.

```bash
bun install --frozen-lockfile
bun run desktop:build:linux    # .deb + .AppImage
bun run desktop:build:mac      # .dmg + .app
bun run desktop:build:windows  # .msi + .exe
```

**Each platform can only build its own.** It is not a limitation of the
script: every installer demands the SDK of its system and its signature,
and Tauri links against the native libraries of the machine. Asking for
another one fails with the reason written down instead of producing
something that does not start.

All three come out of CI — see [DESKTOP-PUBLISH.md](DESKTOP-PUBLISH.md).

The desktop application is self-contained: its build does not need the
development MCP host to be running. The local checkout of the host is
only used for the MCP tools while the repository is being developed.
