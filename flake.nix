{
  description = "Trevor's Python Development Environment";

  inputs = {
    nixpkgs = {
      url = "github:nixos/nixpkgs/nixpkgs-unstable";
    };
    flake-parts = {
      url = "github:hercules-ci/flake-parts";
    };
    devenv = {
      url = "github:cachix/devenv";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    treefmt-nix = {
      url = "github:numtide/treefmt-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs = inputs @ {flake-parts, ...}:
    flake-parts.lib.mkFlake {inherit inputs;} {
      imports = [
        inputs.devenv.flakeModule
        inputs.treefmt-nix.flakeModule
      ];
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
        "x86_64-darwin"
      ];
      perSystem = {pkgs, ...}: {
        treefmt = {
          enableDefaultExcludes = true;
          programs = {
            alejandra.enable = true;
            deadnix.enable = true;
            statix.enable = true;
            mdformat.enable = true;
            ruff-format.enable = true;
            ruff-check.enable = true;
            taplo.enable = true;
          };
        };
        devenv = {
          shells = {
            default = {
              name = "ambiance";
              cachix = {
                enable = true;
                pull = [
                  "devenv"
                  "nixpkgs"
                  "flake-parts"
                  "cachix"
                ];
              };
              packages = with pkgs; [duckdb];
              languages = {
                python = {
                  enable = true;
                  package = pkgs.python314;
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
