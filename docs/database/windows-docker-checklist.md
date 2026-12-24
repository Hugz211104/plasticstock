# Windows WSL 2 & Docker Desktop Installation Checklist

> **Safety**: Do **not** silently install system software or bypass Windows UAC/security policies. Complete the steps below manually in an **elevated PowerShell** window (Run as Administrator).

---

## 1. Pre-Checks

- [ ] Confirm Windows 10 (build `19041+`) or Windows 11 64-bit:
  ```powershell
  [System.Environment]::OSVersion.Version
  ```
- [ ] Confirm hardware virtualization is **Enabled** (Task Manager -> Performance -> CPU -> *Virtualization: Enabled*). If disabled, enable Intel VT-x / AMD-V in BIOS/UEFI.
- [ ] Ensure at least **8 GB RAM** free (16 GB recommended) and **10+ GB** free disk space for Docker images.

## 2. Install WSL 2

- [ ] Run in elevated PowerShell:
  ```powershell
  wsl.exe --install
  ```
- [ ] Reboot Windows when prompted.
- [ ] Verify WSL 2 is active:
  ```powershell
  wsl.exe --status
  wsl.exe --version
  ```

## 3. Install Docker Desktop

- [ ] Install via `winget` (or download from https://www.docker.com/products/docker-desktop/):
  ```powershell
  winget install --id Docker.DockerDesktop -e
  ```
- [ ] Reboot if prompted, then launch **Docker Desktop** from the Start menu.
- [ ] Accept Docker Desktop terms and confirm **Settings -> General -> Use the WSL 2 based engine** is enabled.
- [ ] Wait until the bottom-left engine indicator turns green (**Engine running**).

## 4. Verification Commands

Run in a normal PowerShell terminal inside the repository root:

```powershell
# 1. Verify Docker CLI & daemon
docker --version
docker info --format "{{.ServerVersion}}"

# 2. Verify Supabase CLI (project devDependency)
npx.cmd supabase --version

# 3. Verify local Supabase stack starts (once ready for Phase 2)
npx.cmd supabase start
npx.cmd supabase status
```

Expected:
- `docker info` prints a server version with exit code `0`.
- `npx.cmd supabase start` brings up PostgreSQL (`127.0.0.1:54322`), API (`127.0.0.1:54321`), and Studio (`127.0.0.1:54323`).

## 5. Common Troubleshooting

| Symptom | Fix |
| :--- | :--- |
| `docker` not recognized after install | Close and reopen PowerShell so `PATH` reloads. |
| `WSL 2 installation is incomplete` | Run `wsl.exe --update` in elevated PowerShell and restart Docker Desktop. |
| Port `54321`/`54322`/`54323` already in use | Check `netstat -ano | findstr 54322` or adjust ports in `supabase/config.toml`. |
| Virtualization disabled error | Enable VT-x / AMD-V in BIOS/UEFI (and *Virtual Machine Platform* in Windows Features). |

## 6. Alternative (If Docker Cannot Be Installed Locally)

If local Docker is blocked by hardware/policy:
1. Create a dedicated **staging** Supabase project (never production).
2. Store its URL & public anon key in `.env.local` (gitignored).
3. Link explicitly via `npx.cmd supabase link --project-ref <STAGING_PROJECT_REF>` **only after** customer decisions **D-01**–**D-07** are approved.
4. Run SQL migrations & the integration suite against **staging**, then verify clean teardown of test records.
