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
        devenv.shells.default = {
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
          treefmt = {
            enable = true;
            config = {
              pkgs = {
                alejandra.enable = true;
                deadnix.enable = true;
                statix.enable = true;
                oxfmt.enable = true;
              };
              programs = {
                alejandra.enable = true;
                deadnix.enable = true;
                statix.enable = true;
                oxfmt.enable = true;
              };
            };
          };
        };
      };
    };
}
