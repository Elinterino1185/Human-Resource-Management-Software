# Windows Desktop Installer Guide

The Windows setup (`Human-Resource-Management-Software-Setup-1.0.2.exe`) installs **Human Resource Management Software** with Desktop & Start Menu shortcuts. After installing, you can either run in **Local Offline** mode (and pull updates using **Sync Portal** on HR Overview) or switch to your **Live Cloud Portal** in **Settings → Desktop Window Portal Mode** so employee uploads appear instantly.

## Option A — Build Automatically on GitHub (Recommended, No Windows Setup Needed)
1. Push your project to GitHub using the **GitHub** button in AI Studio.
2. Open your repository on **github.com** and go to the **Actions** tab.
3. Wait ~2–4 minutes for **Build Windows One-Click Installer** to finish (or click **Run workflow**).
4. Download **Human-Resource-Management-Software-Windows-Installer** from the workflow summary (or the latest **Releases** page) and unzip it to get your `.exe` installer.

## Option B — Build on Your Windows PC (Double-Click)
1. Download/unzip the project on a Windows PC with Node.js 20+ installed (`nodejs.org`).
2. Double-click **`Build_Windows_Installer.bat`** in the main folder.
3. When finished, the `desktop\release\` folder opens automatically with your `.exe` installer inside.
