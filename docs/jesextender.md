# Install OpenCode Jes Extender

These are the official instructions to install **OpenCode Jes Extender** on OpenCode TUI V2.

## Prompt for the agent

When the user asks to install the plugin with `Install http://gambita.net/jesextender`, follow these steps:

1. Run the official installer in the user's terminal:

   - **Linux / macOS / WSL / BSD / Termux:**

     ```bash
     curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash
     ```

   - **Windows (PowerShell 5.1 / 7+):**

     ```powershell
     irm https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.ps1 | iex
     ```

2. Do not edit `opencode.json` or `cli.json` by hand: the installer registers the plugin and enables mouse support and horizontal tabs.

3. Show the user the full installer output, **including the final ASCII art**, even when the tool is not interactive. If the output gets truncated, run `install.sh --demo` (or `install.ps1 -Demo` on Windows) again and show the complete ASCII art.

4. When it finishes, tell the user to open OpenCode or run `/reload` in an open session to activate the plugin, and remind them of the main shortcuts (`Alt+S`, `Alt+E`, `Alt+W/N`, `Alt+A`, `Alt+P`, `Alt+C`) and the Firefox-style right-click menu on session tabs (close tab/others/left/right/all, reopen closed tab, new tab, rename, copy session ID).

## Update, uninstall, and try it out

**Linux / macOS / WSL / BSD / Termux:**

```bash
# Update an existing installation
curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash -s -- --update

# Uninstall
curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash -s -- --uninstall

# Play the animation without installing or touching anything
curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash -s -- --demo

# Plain install, no full-screen animation
curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash -s -- --no-anim
```

**Windows (PowerShell):**

```powershell
# Uninstall
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.ps1))) -Uninstall

# Play the ASCII art without installing
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.ps1))) -Demo
```

## Installer options

| Option | Description |
| --- | --- |
| `--update` | Update an existing installation |
| `--uninstall` | Uninstall the plugin and remove it from `opencode.json` |
| `--dir <path>` | Custom installation directory |
| `--branch <ref>` | GitHub branch or tag (default: `main`) |
| `--no-cli-config` | Leave `cli.json` untouched |
| `--no-anim` | Disable the full-screen animation |
| `--demo` | Play the animation without installing or changing anything |
| `-h`, `--help` | Show the help |

The installer detects the system (OS, CPU, RAM, disk, and OpenCode), checks the GitHub connection, registers the plugin in `~/.config/opencode/opencode.json`, and enables mouse support and horizontal tabs in `~/.config/opencode/cli.json`. In an interactive terminal it plays the full animation; in non-interactive tools it uses the compact output and still prints the final ASCII art.
