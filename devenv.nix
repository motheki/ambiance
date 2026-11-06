{ pkgs, ... }:
{
  name = "ambiance";

  languages.javascript = {
    enable = true;
    package = pkgs.nodejs_24;
    bun.enable = true;
  };

  packages = with pkgs; [ git ];
  dotenv.disableHint = true;
  processes.web.exec = "bun run dev";

  tasks."app:install".exec = "bun install --frozen-lockfile";
  tasks."app:check".exec = "bun run lint && bun run typecheck && bun test && bun run build";

  # dotenvx handles .env.local (including encrypted values) in package scripts.
  # Entering the environment never installs packages or connects to MotherDuck.
  enterShell = ''
    echo "Ambiance: bun install --frozen-lockfile; bun run dev (or devenv up)"
  '';
}
