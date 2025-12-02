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
    treefmt-nix = {
      url = "github:numtide/treefmt-nix/main";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    nix2container = {
      url = "github:nlewo/nix2container/master";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    mk-shell-bin = {
      url = "github:rrbutani/nix-mk-shell-bin/main";
    };
    git-hooks-nix = {
      url = "github:cachix/git-hooks.nix/master";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    nixpkgs-python = {
      url = "github:cachix/nixpkgs-python/main";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs = inputs @ {flake-parts, ...}:
    flake-parts.lib.mkFlake {inherit inputs;} {
      imports = [
        inputs.devenv.flakeModule
        inputs.treefmt-nix.flakeModule
        inputs.git-hooks-nix.flakeModule
      ];
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
        "x86_64-darwin"
      ];
      perSystem = {pkgs, ...}: {
        devenv = {
          shells = {
            default = {
              name = "ambiance";
              packages = with pkgs; [duckdb];
              treefmt = {
                enable = true;
              };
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
        pre-commit = {
          check = {
            enable = true;
          };
          settings = {
            hooks = {
              check-added-large-files = {
                enable = true;
              };
              check-docstring-first = {
                enable = true;
              };
              check-merge-conflicts = {
                enable = true;
              };
              check-toml = {
                enable = true;
              };
              check-python = {
                enable = true;
              };
              flynt = {
                enable = true;
              };
              isort = {
                enable = true;
              };
              statix = {
                enable = true;
              };
              ruff = {
                enable = true;
              };
              uv-check = {
                enable = true;
              };
              uv-lock = {
                enable = true;
              };
              mdformat = {
                enable = true;
              };
              treefmt = {
                enable = true;
              };
            };
          };
        };
        treefmt = {
          programs = {
            ruff-check = {
              enable = true;
              includes = [
                "*.py"
                "*.pyi"
              ];
            };
            alejandra = {
              enable = true;
              includes = [
                "*.nix"
              ];
            };
            statix = {
              enable = true;
              includes = [
                "*.nix"
              ];
            };
            taplo = {
              enable = true;
              includes = [
                "*.toml"
              ];
            };
            ruff-format = {
              enable = true;
              includes = [
                "*.py"
                "*.pyi"
              ];
            };
          };
        };
      };
    };
}
