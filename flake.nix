{
  description = "Ambiance Next.js and Convex development environment";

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
            prettier.enable = true;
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
              packages = with pkgs; [];
              languages = {
                javascript = {
                  enable = true;
                  lsp = {
                    enable = true;
                  };
                  package = pkgs.nodejs_24;
                  npm.enable = true;
                };
              };
            };
          };
        };
      };
    };
}
