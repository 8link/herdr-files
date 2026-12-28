// How to run the installer for an update, free of UI.

const SOURCE = "https://raw.githubusercontent.com/8link/herdr-files/main";

const quote = (s) => "'" + s.replace(/['‘’‚‛]/g, "$&$&") + "'";

/**
 * { shell, shown, argv }: what runs it, the command as people may read it, and what `hc run` gets.
 *   windows  the app runs on Windows
 *   wsl      and its terminals in WSL, from where Windows' own PowerShell is started
 *   home     the app's folder, as this may not be the usual one
 */
export function updateCommand({ windows, wsl, home }) {
  if (!windows)
    return {
      shell: "the shell (sh)", shown: `curl -fsSL ${SOURCE}/install.sh | sh -s -- --update`,
      // Not as a pipe: that would hide a failed download.
      argv: ["sh", "-c", `script=$(curl -fsSL "$1/install.sh") || { echo "Cannot download the installer. Is there an internet connection?" >&2; exit 1; }
printf '%s\\n' "$script" | HERDR_APP_HOME=$2 sh -s -- --update`, "herdr-files", SOURCE, home],
    };
  const run = `& ([scriptblock]::Create((irm ${SOURCE}/install.ps1))) -Update`;
  const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
    "$ErrorActionPreference = 'Stop'; [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12; " +
    `$env:HERDR_APP_HOME = ${quote(home)}; try { ${run} } catch { Write-Host $_.Exception.Message; exit 1 }`];
  return {
    shell: "PowerShell", shown: run,
    // PATH in WSL may be set to leave Windows' folders out.
    argv: wsl
      ? ["sh", "-c", 'p=$(command -v powershell.exe) || p=/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe; exec "$p" "$@"', "herdr-files", ...args]
      : ["powershell", ...args],
  };
}

/** What a finished run came to: "none" (no newer version), "updated" or "failed". */
export function outcome(exitCode, text) {
  if (exitCode !== 0) return "failed";
  return /^No update:/m.test(text) ? "none" : "updated";
}
