{
  description = "Trevor's Python Development Environment";

  inputs = {
    nixpkgs = {
      url = "github:NixOS/nixpkgs/master";
    };
    flake-parts = {
      url = "github:hercules-ci/flake-parts/main";
    };
    devenv = {
      url = "github:cachix/devenv/main";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    inputs@{ flake-parts, ... }:
    flake-parts.lib.mkFlake { inherit inputs; } {
      imports = [
        inputs.devenv.flakeModule
      ];
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
        "x86_64-darwin"
      ];
      perSystem =
        { pkgs, ... }:
        {
          devenv = {
            shells = {
              default = {
                name = "ambiance";
                packages = with pkgs; [ duckdb ];
                languages = {
                  python = {
                    enable = true;
                    package = pkgs.python313;
                    venv = {
                      enable = true;
                      quiet = {
                        enable = true;
                      };
                    };
                    uv = {
                      enable = true;
                      sync = {
                        enable = true;
                        allExtras = true;
                        allGroups = true;
                        allPackages = true;
                      };
                    };
                  };
                };
              };
            };
          };
        };
    };
}
