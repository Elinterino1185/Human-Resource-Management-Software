# Windows Desktop Installer Guide

The Windows setup (`Human-Resource-Management-Software-Setup-1.0.2.exe`) installs **Human Resource Management Software** with Desktop & Start Menu shortcuts. After installing, you can either run in **Local Offline** mode (and pull updates using **Sync Portal** on HR Overview) or switch to your **Live Cloud Portal** in **Settings → Desktop Window Portal Mode** so employee uploads appear instantly.

## Option A — Build Automatically on GitHub (Recommended, No Windows Setup Needed)
1. Push your project to GitHub using the **GitHub** button in AI Studio.
2. Open your repository on **github.com** and go to the **Actions** tab.
3. Wait ~2–4 minutes for **Build Windows One-Click Installer** to finish (or click **Run workflow**).
4. Download the `.exe` installer directly from the repository's **Releases** page (recommended over running it straight from inside a `.zip` / WinRAR window).

## Option B — Build on Your Windows PC (Double-Click)
1. Download/unzip the project on a Windows PC with Node.js 20+ installed (`nodejs.org`).
2. Double-click **`Build_Windows_Installer.bat`** in the main folder.
3. When finished, the `desktop\release\` folder opens automatically with your `.exe` installer inside.

## Avoiding "Unknown Publisher" Antivirus Prompts
- **Extract first / use GitHub Releases**: Running an `.exe` straight from inside WinRAR's temporary folder (`Temp\Rar$...`) triggers AVG CyberCapture heuristic scans. Download the `.exe` from **Releases** or extract the `.zip` before running it.
- **Add a Windows Code Signing Certificate (optional)**: To eliminate unknown-publisher scans on any PC, add `CSC_LINK` (base64 `.pfx` certificate) and `CSC_KEY_PASSWORD` in your GitHub repository **Settings → Secrets and variables → Actions**; the workflow already signs the `.exe` automatically when those secrets are present.
