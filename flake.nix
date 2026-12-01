{
  description = "ambiance";

  inputs = {
    nixpkgs = {
      url = "github:nixos/nixpkgs/master";
    };
    flake-parts = {
      url = "github:hercules-ci/flake-parts/main";
    };
    treefmt-nix = {
      url = "github:numtide/treefmt-nix/main";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    devenv = {
      url = "github:cachix/devenv/main";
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
      perSystem = _: {
        devenv.shells.default = {config, ...}: {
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
          languages = {
            javascript = {
              enable = true;
              lsp = {
                enable = true;
              };
              bun = {
                enable = true;
                install = {
                  enable = true;
                };
              };
            };
          };
          # treefmt calls each formatter by its store path. They are put on PATH
          # as well, so an editor or a one-off `oxfmt` run uses the same version.
          packages = builtins.attrValues config.treefmt.config.build.programs;
          treefmt = {
            enable = true;
            config = {
              # One formatter per file type: oxfmt already formats JSON, and a
              # second JSON formatter rewrote the same files on every run.
              programs = {
                alejandra.enable = true;
                deadnix.enable = true;
                statix.enable = true;
                oxfmt.enable = true;
              };
              settings = {
                # Generated on every codegen or build; formatting them only makes churn.
                excludes = [
                  "convex/_generated/*"
                  "next-env.d.ts"
                ];
                # The linters rewrite first, then alejandra lays the file out.
                formatter = {
                  deadnix.priority = 1;
                  statix.priority = 2;
                  alejandra.priority = 3;
                };
              };
            };
          };
          # Entering the shell formats the tree. Print what treefmt did, which
          # the task runner otherwise hides behind a bare "Succeeded".
          tasks."devenv:treefmt:run".showOutput = true;
        };
      };
    };
}
