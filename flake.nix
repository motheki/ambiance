{
  description = "Trevor's Python Development Environment";

  inputs = {
    flake-parts.url = "github:hercules-ci/flake-parts/main";
    nixpkgs.url = "github:NixOS/nixpkgs/master";
    devenv.url = "github:cachix/devenv/main";
    git-hooks-nix.url = "github:cachix/git-hooks.nix/master";
  };

  outputs = inputs @ {flake-parts, ...}:
    flake-parts.lib.mkFlake {inherit inputs;} {
      imports = [
        inputs.devenv.flakeModule
        inputs.git-hooks-nix.flakeModule
      ];
      systems = ["x86_64-linux" "aarch64-linux" "aarch64-darwin" "x86_64-darwin"];
      perSystem = {
        config,
        self',
        inputs',
        pkgs,
        system,
        ...
      }: {
        pre-commit = {
          check = {
            enable = true;
          };
          settings = {
            hooks = {
              check-python = {
                enable = true;
              };
              check-added-large-files = {
                enable = true;
              };
              check-builtin-literals = {
                enable = true;
              };
              check-docstring-first = {
                enable = true;
              };
              check-merge-conflicts = {
                enable = true;
              };
              alejandra = {
                enable = true;
              };
              ruff = {
                enable = true;
              };
              ruff-fmt = {
                enable = true;
              };
            };
          };
        };
        devenv = {
          shells = {
            default = {
              name = "ambiance";
              packages = [pkgs.duckdb];
              secretspec = {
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
