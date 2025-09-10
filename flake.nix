{
  description = "Trevor's Python Development Environment";

  inputs = {
    flake-parts.url = "github:hercules-ci/flake-parts/main";
    nixpkgs.url = "github:NixOS/nixpkgs/main";
    devenv.url = "github:cachix/devenv/main";
    git-hooks-nix.url = "github:cachix/git-hooks.nix/main";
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
              treefmt = {
                enable = true;
                settings = {
                  formatters = [
                    "ruff"
                    "alejandra"
                  ];
                };
              };
            };
          };
        };
        devenv = {
          shells = {
            default = {
              languages = {
                python = {
                  enable = true;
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
                      allExtras = {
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
      flake = {
        # The usual flake attributes can be defined here, including system-
        # agnostic ones like nixosModule and system-enumerating ones, although
        # those are more easily expressed in perSystem.
      };
    };
}
